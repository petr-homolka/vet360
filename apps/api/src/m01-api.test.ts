import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createVet360App } from './app.js';
import { registerM01Module } from './modules/m01Visits.js';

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

describe('M01 Visits API & strict module independence', () => {
  let server: http.Server;
  let baseUrl: string;
  let emittedEvents: string[] = [];

  beforeAll(async () => {
    const { bus, handler } = createVet360App({
      dbPath: ':memory:',
      registerModules: (db, b, router) => {
        registerM01Module(db, b, router);
        b.on('visit.confirmed', (payload) => {
          emittedEvents.push(payload.visitId);
        });
      },
    });
    expect(bus).toBeDefined();
    server = http.createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  });

  it('strips privateNotes for client_portal, tracks overdue reviews, emits event, and respects M01 toggle', async () => {
    const vet = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const vetToken = vet.data.token as string;

    const client = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'klient@vet360.cz',
      password: 'vet360-demo',
    });

    const clientVisits = await jsonReq(baseUrl, 'GET', '/api/v1/m01/visits', client.data.token);
    expect(clientVisits.status).toBe(200);
    expect(clientVisits.data.visits[0].privateNotes).toBeUndefined();

    const overdue = await jsonReq(baseUrl, 'GET', '/api/v1/m01/overdue-reviews', vetToken);
    expect(overdue.data.overdue.length).toBeGreaterThanOrEqual(1);

    const created = await jsonReq(baseUrl, 'POST', '/api/v1/m01/visits', vetToken, {
      patientId: 'pat_3',
      caseId: 'case_1',
      diagnosisText: 'Akutní spazmus',
      clientInstructions: 'Klid v boxe.',
      privateNotes: 'Interní poznámka',
      prescriptions: [
        { medicineName: 'Buscopan', dosage: '10 ml', frequency: '1x', duration: '1 den' },
      ],
    });
    expect(created.status).toBe(201);
    expect(emittedEvents).toContain(created.data.visit.id);

    const pat3Visits = await jsonReq(baseUrl, 'GET', '/api/v1/m01/visits?patientId=pat_3', vetToken);
    expect(pat3Visits.status).toBe(200);
    expect(pat3Visits.data.visits.length).toBeGreaterThanOrEqual(1);
    expect(pat3Visits.data.visits.every((v: any) => v.patientId === 'pat_3')).toBe(true);

    // Disable M01 -> M01 routes return 403, Core /patients still works!
    await jsonReq(baseUrl, 'PATCH', '/api/v1/modules', vetToken, { M01: false });
    const disabledM01 = await jsonReq(baseUrl, 'GET', '/api/v1/m01/visits', vetToken);
    expect(disabledM01.status).toBe(403);
    const coreStillWorks = await jsonReq(baseUrl, 'GET', '/api/v1/patients', vetToken);
    expect(coreStillWorks.status).toBe(200);
  });

  it('uploads, lists, enforces client scope, and deletes patient photos', async () => {
    const vet = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const vetToken = vet.data.token as string;
    await jsonReq(baseUrl, 'PATCH', '/api/v1/modules', vetToken, { M01: true });

    const client = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'klient@vet360.cz',
      password: 'vet360-demo',
    });

    const bad = await jsonReq(baseUrl, 'POST', '/api/v1/m01/patients/pat_3/photos', vetToken, {
      caption: 'Chybný soubor',
      dataUrl: 'https://example.com/not-data-url.jpg',
    });
    expect(bad.status).toBe(400);

    const badSvg = await jsonReq(baseUrl, 'POST', '/api/v1/m01/patients/pat_3/photos', vetToken, {
      caption: 'Nepovolené SVG',
      dataUrl: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg==',
    });
    expect(badSvg.status).toBe(400);

    const samplePng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const badVisit = await jsonReq(baseUrl, 'POST', '/api/v1/m01/patients/pat_3/photos', vetToken, {
      caption: 'Cizí návštěva',
      dataUrl: samplePng,
      visitId: 'vis_1', // patří pat_1, nikoliv pat_3
    });
    expect(badVisit.status).toBe(400);
    const uploaded = await jsonReq(baseUrl, 'POST', '/api/v1/m01/patients/pat_3/photos', vetToken, {
      caption: 'Rána po sutuře',
      dataUrl: samplePng,
    });
    expect(uploaded.status).toBe(201);
    const photoId = uploaded.data.photo.id as string;

    const listVet = await jsonReq(baseUrl, 'GET', '/api/v1/m01/patients/pat_3/photos', vetToken);
    expect(listVet.status).toBe(200);
    expect(listVet.data.photos.some((p: any) => p.id === photoId)).toBe(true);

    // client_portal owns cli_1 (pat_1), must NOT see pat_3 (owned by cli_2)
    const forbidden = await jsonReq(
      baseUrl,
      'GET',
      '/api/v1/m01/patients/pat_3/photos',
      client.data.token
    );
    expect(forbidden.status).toBe(403);

    const del = await jsonReq(baseUrl, 'DELETE', `/api/v1/m01/photos/${photoId}`, vetToken);
    expect(del.status).toBe(200);

    const listAfter = await jsonReq(baseUrl, 'GET', '/api/v1/m01/patients/pat_3/photos', vetToken);
    expect(listAfter.data.photos.some((p: any) => p.id === photoId)).toBe(false);
  });

  it('provides species-targeted advice templates without legacy pill-to-cat wording and supports create/delete', async () => {
    const vet = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const vetToken = vet.data.token as string;
    await jsonReq(baseUrl, 'PATCH', '/api/v1/modules', vetToken, { M01: true });

    const listRes = await jsonReq(baseUrl, 'GET', '/api/v1/m01/advice-templates', vetToken);
    expect(listRes.status).toBe(200);
    const tpls = listRes.data.templates as Array<{
      id: string;
      title: string;
      targetCategories: string[];
      targetSpeciesCodes: string[];
    }>;
    expect(tpls.some((t) => t.title.toLowerCase().includes('aplikace tablet kočce'))).toBe(false);
    expect(tpls.some((t) => t.targetSpeciesCodes.includes('PES'))).toBe(true);
    expect(tpls.some((t) => t.targetSpeciesCodes.includes('KOC'))).toBe(true);
    expect(tpls.some((t) => t.targetSpeciesCodes.includes('KON'))).toBe(true);

    const created = await jsonReq(baseUrl, 'POST', '/api/v1/m01/advice-templates', vetToken, {
      title: 'Testovací šablona pro morče',
      category: 'Prevence',
      body: 'Zajistit dostatek sena a vitamínu C.',
      targetCategories: ['COMPANION'],
      targetSpeciesCodes: ['MOR'],
    });
    expect(created.status).toBe(201);
    expect(created.data.targetSpeciesCodes).toEqual(['MOR']);

    // Non-superadmin cannot delete platform template
    const platDel = await jsonReq(baseUrl, 'DELETE', '/api/v1/m01/advice-templates/tpl_plat_1', vetToken);
    expect(platDel.status).toBe(403);

    // Practice can delete its own custom template
    const delOwn = await jsonReq(
      baseUrl,
      'DELETE',
      `/api/v1/m01/advice-templates/${created.data.id}`,
      vetToken
    );
    expect(delOwn.status).toBe(200);
    expect(delOwn.data.deleted).toBe(true);
  });

  it('records and deletes patient weights and manages vaccinations with reminders', async () => {
    const vet = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const vetToken = vet.data.token as string;
    await jsonReq(baseUrl, 'PATCH', '/api/v1/modules', vetToken, { M01: true });

    const wPost = await jsonReq(baseUrl, 'POST', '/api/v1/m01/patients/pat_1/weights', vetToken, {
      weightKg: 37.2,
      note: 'Kontrola hmotnosti',
    });
    expect(wPost.status).toBe(201);
    const weightId = wPost.data.weight.id as string;

    const wList = await jsonReq(baseUrl, 'GET', '/api/v1/m01/patients/pat_1/weights', vetToken);
    expect(wList.status).toBe(200);
    expect(wList.data.weights.some((w: any) => w.id === weightId && w.weightKg === 37.2)).toBe(true);

    const wDel = await jsonReq(baseUrl, 'DELETE', `/api/v1/m01/weights/${weightId}`, vetToken);
    expect(wDel.status).toBe(200);

    const vacPost = await jsonReq(baseUrl, 'POST', '/api/v1/m01/vaccinations', vetToken, {
      patientId: 'pat_1',
      vaccineName: 'Biocan Novel DHPPi/L4R',
      batchNumber: 'B-2026-9',
      nextDueDate: '2027-12-13',
    });
    expect(vacPost.status).toBe(201);
    const vacId = vacPost.data.vaccination.id as string;

    const remind = await jsonReq(baseUrl, 'PATCH', `/api/v1/m01/vaccinations/${vacId}/remind`, vetToken, {});
    expect(remind.status).toBe(200);
    expect(typeof remind.data.reminderSentAt).toBe('string');
  });
});
