import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVet360App } from './app.js';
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

const { handler } = createVet360App({
  dbPath,
  usvkblDir,
  registerModules: (db, bus, router) => {
    registerM01Module(db, bus, router);
    registerM02Module(db, bus, router);
    registerM03Module(db, bus, router);
    registerM04Module(db, bus, router);
    registerM11Module(db, bus, router);
  },
});
const server = http.createServer(handler);

server.listen(port, () => {
  console.log(`Vet360 Core API běží na http://localhost:${port}`);
});
