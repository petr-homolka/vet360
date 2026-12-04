import http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { EventBus } from '@vet360/module-sdk';
import { authenticateToken } from './auth.js';
import { openDatabase } from './db/connection.js';
import { seedCoreDemoData, seedUskvblRegistry } from './db/seed.js';
import { ApiRouter, sendJson } from './router.js';
import { registerCoreRoutes } from './routes/coreRoutes.js';

export interface AppInstance {
  db: DatabaseSync;
  bus: EventBus;
  router: ApiRouter;
  handler: http.RequestListener;
}

export function createVet360App(options: {
  dbPath?: string;
  usvkblDir?: string;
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
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', 'http://localhost');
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
