import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createVet360App } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const usvkblDir = path.resolve(__dirname, '..', '..', '..', 'data', 'usvkbl-vetmeds');

async function jsonReq(
  baseUrl: string,
  method: string,
  reqPath: string,
  token?: string,
  body?: unknown
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

describe('apps/api Core REST API + multi-tenant + USKVBL', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const { handler } = createVet360App({ dbPath: ':memory:', usvkblDir });
    server = http.createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('authenticates vet_admin, isolates multi-tenant practices, and enforces client_portal scope', async () => {
    const janaLogin = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    expect(janaLogin.status).toBe(200);
    const janaToken = janaLogin.data.token as string;

    const brnoLogin = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'brno@vet360.cz',
      password: 'vet360-demo',
    });
    expect(brnoLogin.status).toBe(200);
    const brnoToken = brnoLogin.data.token as string;

    const janaPatients = await jsonReq(baseUrl, 'GET', '/api/v1/patients', janaToken);
    expect(janaPatients.data.patients.length).toBe(8);

    // Brno practice sees 0 patients from Jana's practice
    const brnoPatients = await jsonReq(baseUrl, 'GET', '/api/v1/patients', brnoToken);
    expect(brnoPatients.data.patients.length).toBe(0);

    // Client portal user (cli_1) sees only her 2 pets (Rex, Míca)
    const clientLogin = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'klient@vet360.cz',
      password: 'vet360-demo',
    });
    const clientPatients = await jsonReq(
      baseUrl,
      'GET',
      '/api/v1/patients',
      clientLogin.data.token
    );
    expect(clientPatients.data.patients).toHaveLength(2);
    expect(clientPatients.data.patients.every((p: any) => p.clientId === 'cli_1')).toBe(true);
  });

  it('searches real seeded Czech USKVBL registry (2,269+ preparations)', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const res = await jsonReq(baseUrl, 'GET', '/api/v1/uskvbl/search?q=Melox', login.data.token);
    expect(res.status).toBe(200);
    expect(res.data.preparations.length).toBeGreaterThan(0);
    expect(res.data.preparations[0].name.toLowerCase()).toContain('melox');
  });

  it('exports full practice backup with standalone offline prohlizec.html', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const backup = await jsonReq(baseUrl, 'GET', '/api/v1/backup/export', login.data.token);
    expect(backup.status).toBe(200);
    expect(backup.data.payload.patients.length).toBe(8);
    expect(backup.data.prohlizecHtml).toContain('Vet360 – Nouzový offline prohlížeč archivu');
    expect(backup.data.prohlizecHtml).toContain('VET-KON-2600003');
  });

  it('revokes all sessions on lost device', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'sestra@vet360.cz',
      password: 'vet360-demo',
      deviceLabel: 'lost-phone',
    });
    const token = login.data.token as string;
    const rev = await jsonReq(baseUrl, 'POST', '/api/v1/auth/revoke-all', token);
    expect(rev.status).toBe(200);
    const after = await jsonReq(baseUrl, 'GET', '/api/v1/auth/me', token);
    expect(after.status).toBe(401);
  });
});
