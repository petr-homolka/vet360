import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createVet360App } from './app.js';
import { registerM11Module } from './modules/m11Ai.js';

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

describe('M11 Optional AI Assistant (strictly gated, USKVBL box scan)', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const { handler } = createVet360App({
      dbPath: ':memory:',
      usvkblDir,
      registerModules: (db, bus, router) => {
        registerM11Module(db, bus, router);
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

  it('is disabled by default (403) without breaking Core, and when enabled matches USKVBL stock intake', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;

    // Default M11 is OFF -> 403
    const offRes = await jsonReq(baseUrl, 'POST', '/api/v1/m11/extract-dictation', token, {
      transcript: 'Kontrola psa.',
    });
    expect(offRes.status).toBe(403);

    // Enable M11
    await jsonReq(baseUrl, 'PATCH', '/api/v1/modules', token, { M11: true });

    const scan = await jsonReq(baseUrl, 'POST', '/api/v1/m11/scan-stock-intake', token, {
      rawText: 'Meloxidyl 1,5 mg/ml šarže MEL-991 exp. 2028-04-30 5 bal',
    });
    expect(scan.status).toBe(200);
    expect(scan.data.items[0].batchNumber).toBe('MEL-991');
    expect(scan.data.items[0].matchedUskvblName).toBeDefined();

    const polish = await jsonReq(baseUrl, 'POST', '/api/v1/m11/polish-text', token, {
      text: 'pes kulhá čárka teplota 38,5 tečka',
      fieldLabel: 'Anamnéza',
    });
    expect(polish.status).toBe(200);
    expect(polish.data.polishedText).toContain('38,5 °C.');
  });

  it('blocks /polish-text with 403 when M11 is disabled', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;
    await jsonReq(baseUrl, 'PATCH', '/api/v1/modules', token, { M11: false });
    const res = await jsonReq(baseUrl, 'POST', '/api/v1/m11/polish-text', token, {
      text: 'test',
    });
    expect(res.status).toBe(403);
  });

  it('gates /copilot as paid module (403 when M11 off) and supports GPS + visit extraction + calendar scheduling when enabled', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;
    await jsonReq(baseUrl, 'PATCH', '/api/v1/modules', token, { M11: false });

    const locked = await jsonReq(baseUrl, 'POST', '/api/v1/m11/copilot', token, {
      message: 'Najdi psa Rexe',
    });
    expect(locked.status).toBe(403);

    await jsonReq(baseUrl, 'PATCH', '/api/v1/modules', token, { M11: true });

    // GPS lookup + implausible temperature alert + visit prefill
    const gpsCopilot = await jsonReq(baseUrl, 'POST', '/api/v1/m11/copilot', token, {
      message: 'Koukám na psa Rexe, má podlité oči, teplota 48 stupňů, doporuč další postup.',
      gpsLat: 49.7815,
      gpsLng: 14.6869,
    });
    expect(gpsCopilot.status).toBe(200);
    expect(gpsCopilot.data.matchedPatient.id).toBe('pat_1');
    expect(gpsCopilot.data.alerts.some((a: any) => a.title.includes('48'))).toBe(true);
    expect(gpsCopilot.data.clinicalGuidance.possibleCauses.length).toBeGreaterThanOrEqual(2);
    expect(gpsCopilot.data.visitPrefill.patientId).toBe('pat_1');

    // Natural language calendar scheduling
    const calCopilot = await jsonReq(baseUrl, 'POST', '/api/v1/m11/copilot', token, {
      message: 'Zítra pojedu do Kořenova v 9:30, je tam nemocný pes Rex, kašle a je unavený.',
      executeCalendar: true,
    });
    expect(calCopilot.status).toBe(200);
    expect(calCopilot.data.calendarDraft.savedEventId).toBeDefined();
    expect(calCopilot.data.calendarDraft.address).toContain('Kořenov');
    expect(calCopilot.data.calendarDraft.priority).toBe('urgent');

    // Grounded Lab Report Reader (M11 gated)
    const lab = await jsonReq(baseUrl, 'POST', '/api/v1/m11/parse-lab-report', token, {
      rawText: 'ALT 184 U/l (10 - 100) H\nGlukoza 5.1 mmol/l (3.9 - 6.7)',
    });
    expect(lab.status).toBe(200);
    expect(lab.data.abnormalCount).toBe(1);
    expect(lab.data.parameters[0].sourceQuote).toContain('ALT 184');

    await jsonReq(baseUrl, 'PATCH', '/api/v1/modules', token, { M11: false });
    const labLocked = await jsonReq(baseUrl, 'POST', '/api/v1/m11/parse-lab-report', token, {
      rawText: 'ALT 184 U/l',
    });
    expect(labLocked.status).toBe(403);
  });
});
