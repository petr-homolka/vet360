import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createVet360App } from './app.js';
import { registerM01Module } from './modules/m01Visits.js';
import { registerM03Module } from './modules/m03Inventory.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const usvkblDir = path.resolve(__dirname, '..', '..', '..', 'data', 'usvkbl-vetmeds');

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
      usvkblDir,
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

    const controlled = await jsonReq(baseUrl, 'GET', '/api/v1/m03/controlled-book', token);
    expect(controlled.status).toBe(200);
    expect(controlled.data.batches.some((b: any) => b.isControlledSubstance === true)).toBe(true);

    const prep = await jsonReq(baseUrl, 'GET', '/api/v1/m03/van-prep', token);
    expect(prep.status).toBe(200);
    expect(Array.isArray(prep.data.scheduledVisits)).toBe(true);
    expect(Array.isArray(prep.data.expiringSoonBatches)).toBe(true);

    // 4. Disable M01 -> M03 standalone dispensation still works!
    await jsonReq(baseUrl, 'PATCH', '/api/v1/modules', token, { M01: false });
    const standalone = await jsonReq(baseUrl, 'POST', '/api/v1/m03/dispense', token, {
      batchId: 'bat_1',
      patientId: 'pat_3',
      quantity: 5,
    });
    expect(standalone.status).toBe(201);
  });

  it('enriches USKVBL metadata, syncs purchase prices to catalog, supports CRUD/write-off/movements, and imports delivery notes', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;

    // 1. USKVBL enrichment + demo MATERIAL / OTHER batches
    const initial = await jsonReq(baseUrl, 'GET', '/api/v1/m03/batches', token);
    expect(initial.status).toBe(200);
    const bus = initial.data.batches.find((b: any) => b.id === 'bat_1');
    expect(bus.targetSpecies).toEqual(['koně', 'telata']);
    expect(bus.substances).toContain('Butylscopolaminii bromidum');
    expect(bus.uskvblSpcUrl).toBe('https://www.uskvbl.cz/attachments/spc/0910f7c78008e84c.docx');

    const mat = initial.data.batches.find((b: any) => b.itemCategory === 'MATERIAL');
    const oth = initial.data.batches.find((b: any) => b.itemCategory === 'OTHER');
    expect(mat).toBeDefined();
    expect(oth).toBeDefined();

    // 2. Receive new batch with purchasePriceNet + syncToCatalog -> logs movement & updates catalog_price_history
    const createRes = await jsonReq(baseUrl, 'POST', '/api/v1/m03/batches', token, {
      locationId: 'loc_home',
      itemCategory: 'MEDICATION',
      catalogItemId: 'cat_med1',
      medicationName: 'Buscopan compositum inj.',
      batchNumber: '26Z99',
      expirationDate: '2028-11-30',
      stockQty: 40,
      minStockQty: 10,
      unit: 'ml',
      purchasePriceNet: 29,
      supplierName: 'Cymedica CZ',
      documentRef: 'DL-2026-NEW',
      receivedDate: '2026-12-05',
      syncToCatalog: true,
      recalculateSalePrice: true,
    });
    expect(createRes.status).toBe(201);
    expect(createRes.data.catalogSynced).toBe(true);
    const newBatchId = createRes.data.batch.id as string;

    const catPrices = await jsonReq(baseUrl, 'GET', '/api/v1/catalog/cat_med1/prices', token);
    expect(catPrices.status).toBe(200);
    expect(catPrices.data.history.some((h: any) => h.documentRef === 'DL-2026-NEW' && h.unitPriceNet === 29)).toBe(true);

    // 3. PATCH batch (open vial) + write-off expired batch + delete temporary batch
    const patchRes = await jsonReq(baseUrl, 'PATCH', `/api/v1/m03/batches/${newBatchId}`, token, {
      openedAt: '2026-12-06',
      openedShelfLifeDays: 28,
      notes: 'Otevřeno v ordinaci',
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.data.batch.openedAt).toBe('2026-12-06');

    const writeOffRes = await jsonReq(baseUrl, 'POST', '/api/v1/m03/write-off', token, {
      batchId: 'bat_3_exp',
      reason: 'Likvidace expirované šarže',
      note: 'Předáno k likvidaci – protokol č. 42',
    });
    expect(writeOffRes.status).toBe(200);
    expect(writeOffRes.data.batch.stockQty).toBe(0);

    const delRes = await jsonReq(baseUrl, 'DELETE', `/api/v1/m03/batches/${newBatchId}`, token);
    expect(delRes.status).toBe(200);

    // 4. Parse & commit delivery-note import directly into inventory (+ sync to catalog)
    const parseRes = await jsonReq(baseUrl, 'POST', '/api/v1/m03/import/parse', token, {
      rawText: [
        'Kód;Název;Skupina;Šarže;Expirace;Množství;Jednotka;Nákupní cena;DPH',
        'MAT-01;Jednorázová stříkačka + jehla;Materiál;BB-2699;2030-05-01;120;ks;6,00;21',
      ].join('\n'),
    });
    expect(parseRes.status).toBe(200);
    expect(parseRes.data.rows.length).toBe(1);
    expect(parseRes.data.rows[0].batchNumber).toBe('BB-2699');
    expect(parseRes.data.rows[0].expirationDate).toBe('2030-05-01');

    const commitRes = await jsonReq(baseUrl, 'POST', '/api/v1/m03/import/commit', token, {
      locationId: 'loc_home',
      effectiveDate: '2026-12-07',
      supplierName: 'B. Braun Medical',
      documentRef: 'DL-BB-999',
      syncToCatalog: true,
      recalculateSalePrices: false,
      rows: parseRes.data.rows,
    });
    expect(commitRes.status).toBe(200);
    expect(commitRes.data.createdBatches).toBe(1);
    expect(commitRes.data.syncedCatalogCount).toBe(1);

    const movRes = await jsonReq(baseUrl, 'GET', '/api/v1/m03/movements', token);
    expect(movRes.status).toBe(200);
    const writeOffMov = movRes.data.movements.find((m: any) => m.movementType === 'write_off');
    expect(writeOffMov).toBeDefined();
    expect(writeOffMov.actorName).toContain('Jana');
    expect(writeOffMov.note).toContain('protokol č. 42');
    expect(writeOffMov.createdAt).toBeTruthy();
    expect(movRes.data.movements.some((m: any) => m.documentRef === 'DL-BB-999')).toBe(true);

    const auditRes = await jsonReq(baseUrl, 'GET', '/api/v1/audit-logs', token);
    expect(auditRes.status).toBe(200);
    const writeOffAudit = auditRes.data.logs.find((a: any) => a.action === 'WRITE_OFF_BATCH');
    expect(writeOffAudit).toBeDefined();
    expect(writeOffAudit.actor_name).toContain('Jana');
    expect(writeOffAudit.summary).toContain('protokol č. 42');
  });
});
