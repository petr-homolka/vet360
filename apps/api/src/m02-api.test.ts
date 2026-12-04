import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createVet360App } from './app.js';
import { registerM02Module } from './modules/m02Calendars.js';

async function jsonReq(baseUrl: string, method: string, p: string, token?: string, body?: unknown) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${p}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

describe('M02 Calendars, availability blocking, visit requests, and route optimization', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const { handler } = createVet360App({
      dbPath: ':memory:',
      registerModules: (db, bus, router) => {
        registerM02Module(db, bus, router);
      },
    });
    server = http.createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  });

  it('blocks non-urgent requests on unavailable dates, approves urgent requests into calendar, and optimizes route', async () => {
    const vet = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const vetToken = vet.data.token as string;

    const client = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'klient@vet360.cz',
      password: 'vet360-demo',
    });
    const clientToken = client.data.token as string;

    // 1. Client tries normal request during Christmas block (2026-12-25) -> 409 Conflict
    const blocked = await jsonReq(baseUrl, 'POST', '/api/v1/m02/visit-requests', clientToken, {
      patientId: 'pat_1',
      preferredDate: '2026-12-25',
      priority: 'normal',
      reason: 'Kontrola drápků',
    });
    expect(blocked.status).toBe(409);

    // 2. Vet approves seeded urgent request vreq_1 -> creates vet_work calendar event
    const approved = await jsonReq(baseUrl, 'PATCH', '/api/v1/m02/visit-requests/vreq_1', vetToken, {
      status: 'approved',
    });
    expect(approved.status).toBe(200);

    // 3. Route optimization (offline deterministic mode) & ICS feed
    const route = await jsonReq(baseUrl, 'POST', '/api/v1/m02/optimize-route', vetToken, { offline: true });
    expect(route.status).toBe(200);
    expect(route.data.stops.length).toBe(5);

    const ics = await jsonReq(baseUrl, 'GET', '/api/v1/m02/calendar.ics', vetToken);
    expect(ics.status).toBe(200);
    expect(ics.data.ics).toContain('BEGIN:VCALENDAR');
  });
});
