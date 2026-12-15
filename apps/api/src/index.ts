import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVet360App, type StaticAppsConfig } from './app.js';
import { registerM01Module } from './modules/m01Visits.js';
import { registerM02Module } from './modules/m02Calendars.js';
import { registerM03Module } from './modules/m03Inventory.js';
import { registerM04Module } from './modules/m04Billing.js';
import { registerM11Module } from './modules/m11Ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const dbPath = process.env.VET360_DB_PATH ?? path.join(repoRoot, '.local-data', 'vet360.sqlite');
const usvkblDir = path.join(repoRoot, 'data', 'usvkbl-vetmeds');
const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? '0.0.0.0';

function existingDistDir(appName: string): string | undefined {
  const dir = path.join(repoRoot, 'apps', appName, 'dist');
  return fs.existsSync(path.join(dir, 'index.html')) ? dir : undefined;
}

const staticApps: StaticAppsConfig | undefined =
  process.env.SERVE_STATIC === '0'
    ? undefined
    : {
        desktopDir: existingDistDir('desktop'),
        mobileDir: existingDistDir('mobile'),
        tabletDir: existingDistDir('tablet'),
        portalDir: existingDistDir('portal'),
      };

const corsOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  : undefined;

const { handler } = createVet360App({
  dbPath,
  usvkblDir,
  staticApps,
  corsOrigins,
  registerModules: (db, bus, router) => {
    registerM01Module(db, bus, router);
    registerM02Module(db, bus, router);
    registerM03Module(db, bus, router);
    registerM04Module(db, bus, router);
    registerM11Module(db, bus, router);
  },
});
const server = http.createServer(handler);

server.listen(port, host, () => {
  const base = `http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`;
  console.log(`Vet360 server běží na ${base}`);
  if (staticApps?.desktopDir) console.log(`  Desktop: ${base}/`);
  if (staticApps?.mobileDir) console.log(`  Mobil:   ${base}/mobile/`);
  if (staticApps?.tabletDir) console.log(`  Tablet:  ${base}/tablet/`);
  if (staticApps?.portalDir) console.log(`  Portál:  ${base}/portal/`);
  console.log(`  API:     ${base}/api/v1/health`);
});
