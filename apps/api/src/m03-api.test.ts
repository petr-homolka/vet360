import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createVet360App } from './app.js';
import { registerM01Module } from './modules/m01Visits.js';
import { registerM03Module } from './modules/m03Inventory.js';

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

describe('M03 Inventory API + EventBus integration + strict independence', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const { handler } = createVet360App({
      dbPath: ':memory:',
      registerModules: (db, bus, router) => {
        registerM01Module(db, bus, router);
        registerM03Module(db, bus, router);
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

  it('blocks expired batches, transfers stock to Auto, and auto-deducts via EventBus when visit confirms', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;

    // 1. Expired batch is blocked
    const expRes = await jsonReq(baseUrl, 'POST', '/api/v1/m03/dispense', token, {
      batchId: 'bat_3_exp',
      patientId: 'pat_1',
      quantity: 1,
    });
    expect(expRes.status).toBe(400);
    expect(expRes.data.error).toContain('expirovala');

    // 2. Transfer 10 ml from Home to Auto
    const tr = await jsonReq(baseUrl, 'POST', '/api/v1/m03/transfer', token, {
      batchId: 'bat_2',
      toLocationId: 'loc_van',
      quantity: 10,
    });
    expect(tr.status).toBe(200);

    // 3. Confirm visit in M01 -> EventBus triggers deduction in M03 + creates ledger entry
    const vis = await jsonReq(baseUrl, 'POST', '/api/v1/m01/visits', token, {
      patientId: 'pat_3',
      diagnosisText: 'Kolika – podán Buscopan',
      prescriptions: [
        {
          medicineName: 'Buscopan compositum inj.',
          dosage: '10 ml',
          frequency: '1x',
          duration: '1 den',
          batchId: 'bat_1',
          quantity: 10,
        },
      ],
    });
    expect(vis.status).toBe(201);

    const batches = await jsonReq(baseUrl, 'GET', '/api/v1/m03/batches', token);
    const buscopan = batches.data.batches.find((b: any) => b.id === 'bat_1');
    expect(buscopan.stockQty).toBe(70); // 80 - 10

    const ledger = await jsonReq(baseUrl, 'GET', '/api/v1/m03/ledger', token);
    expect(ledger.data.ledger.length).toBe(1);
    expect(ledger.data.ledger[0].withdrawalEndMeat).toBeDefined();

    // 4. Disable M01 -> M03 standalone dispensation still works!
    await jsonReq(baseUrl, 'PATCH', '/api/v1/modules', token, { M01: false });
    const standalone = await jsonReq(baseUrl, 'POST', '/api/v1/m03/dispense', token, {
      batchId: 'bat_1',
      patientId: 'pat_3',
      quantity: 5,
    });
    expect(standalone.status).toBe(201);
  });
});
