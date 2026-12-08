import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { EventBus } from '@vet360/module-sdk';
import { authenticateToken } from './auth.js';
import { openDatabase } from './db/connection.js';
import { seedCoreDemoData, seedUskvblRegistry } from './db/seed.js';
import { ApiRouter, sendJson } from './router.js';
import { registerCoreRoutes } from './routes/coreRoutes.js';

export interface StaticAppsConfig {
  desktopDir?: string;
  mobileDir?: string;
  tabletDir?: string;
  portalDir?: string;
}

export interface AppInstance {
  db: DatabaseSync;
  bus: EventBus;
  router: ApiRouter;
  handler: http.RequestListener;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function sendStaticFile(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  filePath: string
): void {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
  const stat = fs.statSync(filePath);
  const isImmutableAsset =
    filePath.includes(`${path.sep}assets${path.sep}`) && ext !== '.html';

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Cache-Control': isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

function tryServeStaticSpa(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  staticApps?: StaticAppsConfig
): boolean {
  if (!staticApps) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (url.pathname.startsWith('/api/')) return false;

  const prefixMounts: Array<{ prefix: string; dir?: string }> = [
    { prefix: '/mobile', dir: staticApps.mobileDir },
    { prefix: '/tablet', dir: staticApps.tabletDir },
    { prefix: '/portal', dir: staticApps.portalDir },
    { prefix: '/desktop', dir: staticApps.desktopDir },
  ];

  let rootDir: string | undefined;
  let relUrlPath = url.pathname;

  for (const mount of prefixMounts) {
    if (!mount.dir) continue;
    if (url.pathname === mount.prefix) {
      res.writeHead(302, { Location: `${mount.prefix}/${url.search}` });
      res.end();
      return true;
    }
    if (url.pathname.startsWith(`${mount.prefix}/`)) {
      rootDir = mount.dir;
      relUrlPath = url.pathname.slice(mount.prefix.length + 1);
      break;
    }
  }

  if (!rootDir) {
    rootDir = staticApps.desktopDir;
  }
  if (!rootDir) return false;

  let decoded = '';
  try {
    decoded = decodeURIComponent(relUrlPath).replace(/^\/+/, '');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Neplatná URL.');
    return true;
  }

  if (decoded.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Neplatná cesta.');
    return true;
  }

  const resolvedRoot = path.resolve(rootDir);
  const candidate = decoded ? path.resolve(resolvedRoot, decoded) : path.join(resolvedRoot, 'index.html');
  if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Přístup zamítnut.');
    return true;
  }

  if (fs.existsSync(candidate)) {
    const stat = fs.statSync(candidate);
    if (stat.isFile()) {
      sendStaticFile(req, res, candidate);
      return true;
    }
  }

  if (!path.extname(decoded)) {
    const indexHtml = path.join(resolvedRoot, 'index.html');
    if (fs.existsSync(indexHtml)) {
      sendStaticFile(req, res, indexHtml);
      return true;
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Soubor nenalezen.');
  return true;
}

export function createVet360App(options: {
  dbPath?: string;
  usvkblDir?: string;
  staticApps?: StaticAppsConfig;
  corsOrigins?: string[];
  registerModules?: (db: DatabaseSync, bus: EventBus, router: ApiRouter) => void;
} = {}): AppInstance {
  const db = openDatabase(options.dbPath ?? ':memory:');
  const bus = new EventBus();
  const router = new ApiRouter();

  registerCoreRoutes(router);
  if (options.registerModules) {
    options.registerModules(db, bus, router);
  }

  seedCoreDemoData(db);
  if (options.usvkblDir) {
    seedUskvblRegistry(db, options.usvkblDir);
  }

  const handler: http.RequestListener = async (req, res) => {
    const reqOrigin = req.headers.origin;
    if (options.corsOrigins && options.corsOrigins.length > 0) {
      if (reqOrigin && options.corsOrigins.includes(reqOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Vary', 'Origin');
      } else if (!reqOrigin) {
        res.setHeader('Access-Control-Allow-Origin', options.corsOrigins[0]);
      }
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', 'http://localhost');
    if (tryServeStaticSpa(req, res, url, options.staticApps)) {
      return;
    }

    const matched = router.match(req.method ?? 'GET', url.pathname);
    if (!matched) {
      return sendJson(res, 404, { error: 'Koncový bod nebyl nalezen.' });
    }

    let body: unknown = undefined;
    if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'PUT') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          return sendJson(res, 400, { error: 'Neplatný JSON v těle požadavku.' });
        }
      }
    }

    const authHeader = req.headers.authorization ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const session = token ? authenticateToken(db, token) : null;

    try {
      await matched.handler({
        req,
        res,
        db,
        bus,
        params: matched.params,
        query: url.searchParams,
        body,
        session,
      });
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Interní chyba serveru.',
      });
    }
  };

  return { db, bus, router, handler };
}
