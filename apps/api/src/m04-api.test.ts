import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createVet360App } from './app.js';
import { registerM04Module } from './modules/m04Billing.js';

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

describe('M04 Billing API, EET 2.0, SPAYD QR, and Bank matching', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const { handler } = createVet360App({
      dbPath: ':memory:',
      registerModules: (db, bus, router) => {
        registerM04Module(db, bus, router);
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

  it('issues receipt with EET 2.0 + SPAYD, flushes offline EET queue, matches bank invoice, and exports Pohoda XML', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;

    // 1. Offline contact cash receipt -> eetStatus = 'pending', then flush -> 'sent'
    const offlineReceipt = await jsonReq(baseUrl, 'POST', '/api/v1/m04/documents', token, {
      docType: 'receipt',
      clientId: 'cli_1',
      paymentMethod: 'cash',
      isContactPayment: true,
      offline: true,
      items: [
        { code: 'VYJ-P1', name: 'Výjezd', itemType: 'VISIT_FEE', quantity: 1, unit: 'výjezd', unitPriceNet: 450, vatRate: 21 },
      ],
    });
    expect(offlineReceipt.status).toBe(201);
    expect(offlineReceipt.data.document.eetStatus).toBe('pending');
    expect(offlineReceipt.data.document.spaydQr).toContain('SPD*1.0*');

    const flushed = await jsonReq(baseUrl, 'POST', '/api/v1/m04/eet-flush', token, {});
    expect(flushed.data.sentCount).toBe(1);

    // 2. Match seeded bank invoice FAK-2026-00001 (VS 202600001, 1210.00 CZK)
    const match = await jsonReq(baseUrl, 'POST', '/api/v1/m04/bank-match', token, {
      transactions: [{ variableSymbol: '202600001', amountCzk: 1210, counterpartyName: 'Eva Dvořáková' }],
    });
    expect(match.data.matchedCount).toBe(1);

    // 3. Pohoda XML export
    const pohoda = await jsonReq(baseUrl, 'GET', '/api/v1/m04/export?format=pohoda', token);
    expect(pohoda.status).toBe(200);
    expect(pohoda.data.content).toContain('<dat:dataPack');
    expect(pohoda.data.content).toContain('FAK-2026-00001');

    // 4. Filter documents by clientId
    const byClient = await jsonReq(baseUrl, 'GET', '/api/v1/m04/documents?clientId=cli_1', token);
    expect(byClient.status).toBe(200);
    expect(byClient.data.documents.length).toBeGreaterThanOrEqual(1);
    expect(byClient.data.documents.every((d: any) => d.clientId === 'cli_1')).toBe(true);

    // 5. ISDOC 6.0.2 export & explicit 404 for unknown documentId
    const isdoc = await jsonReq(baseUrl, 'GET', '/api/v1/m04/export?format=isdoc', token);
    expect(isdoc.status).toBe(200);
    expect(isdoc.data.filename).toContain('.isdoc');
    expect(isdoc.data.content).toContain('version="6.0.2"');

    const missingIsdoc = await jsonReq(
      baseUrl,
      'GET',
      '/api/v1/m04/export?format=isdoc&documentId=does_not_exist',
      token
    );
    expect(missingIsdoc.status).toBe(404);
  });
});
