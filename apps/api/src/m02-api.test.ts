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

    // 2. Client portal sees only own visit requests
    const portalReqs = await jsonReq(baseUrl, 'GET', '/api/v1/m02/visit-requests', clientToken);
    expect(portalReqs.status).toBe(200);
    expect(Array.isArray(portalReqs.data.requests)).toBe(true);
    expect(portalReqs.data.requests.every((r: any) => r.clientId === 'cli_1')).toBe(true);

    // 3. Vet approves seeded urgent request vreq_1 -> creates vet_work calendar event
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

  it('supports private events in route calculation, per-animal ICS, live feed, and ICS import deduplication', async () => {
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

    // Create private event included in route
    const priv = await jsonReq(baseUrl, 'POST', '/api/v1/calendar', vetToken, {
      layer: 'personal',
      eventKind: 'private',
      title: 'Soukromé: Servis auta',
      address: 'Benešov – Táborská',
      startAt: '2026-12-06T14:00:00.000Z',
      endAt: '2026-12-06T15:00:00.000Z',
      includeInRoute: true,
      gpsLat: 49.784,
      gpsLng: 14.691,
    });
    expect(priv.status).toBe(201);
    expect(priv.data.event.isPrivate).toBe(true);
    expect(priv.data.event.includeInRoute).toBe(true);
    const privId = priv.data.event.id as string;

    // Portal user must NOT see private events
    const portalCal = await jsonReq(baseUrl, 'GET', '/api/v1/calendar', clientToken);
    expect(portalCal.status).toBe(200);
    expect(portalCal.data.events.some((e: any) => e.id === privId)).toBe(false);

    // Offline route optimization must now include the private stop alongside client stops
    const route = await jsonReq(baseUrl, 'POST', '/api/v1/m02/optimize-route', vetToken, {
      offline: true,
      includePrivate: true,
    });
    expect(route.status).toBe(200);
    expect(route.data.stops.some((s: any) => s.stopType === 'private' && s.label.includes('Servis auta'))).toBe(true);

    // Update private event completed state
    const patched = await jsonReq(baseUrl, 'PATCH', `/api/v1/calendar/${privId}`, vetToken, {
      isCompleted: true,
    });
    expect(patched.status).toBe(200);
    expect(patched.data.event.isCompleted).toBe(true);

    // Google sync config & live Webcal feed (with work scope masking private summary)
    const syncCfg = await jsonReq(baseUrl, 'GET', '/api/v1/m02/google-sync', vetToken);
    expect(syncCfg.status).toBe(200);
    expect(syncCfg.data.feedBasePath).toContain('/api/v1/m02/feed/');

    const rawFeedRes = await fetch(`${baseUrl}${syncCfg.data.feedBasePath}?scope=work`);
    expect(rawFeedRes.status).toBe(200);
    const rawFeedText = await rawFeedRes.text();
    expect(rawFeedText).toContain('BEGIN:VCALENDAR');
    expect(rawFeedText).toContain('Obsazeno (soukromé)');
    expect(rawFeedText).not.toContain('Servis auta');

    // Per-animal ICS export (Klisna Bety = pat_3)
    const petIcs = await jsonReq(baseUrl, 'GET', '/api/v1/m02/calendar.ics?patientId=pat_3', vetToken);
    expect(petIcs.status).toBe(200);
    expect(petIcs.data.ics).toContain('X-WR-CALNAME:Vet360 – Bety');

    // Import .ics + duplicate skip
    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:ext-google-1@google.com',
      'DTSTART:20261208T083000Z',
      'DTEND:20261208T093000Z',
      'SUMMARY:Schůzka účetní',
      'LOCATION:Praha 4',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const imp1 = await jsonReq(baseUrl, 'POST', '/api/v1/m02/ics/import', vetToken, {
      ics: sampleIcs,
      targetLayer: 'personal',
    });
    expect(imp1.status).toBe(201);
    expect(imp1.data.importedCount).toBe(1);

    const imp2 = await jsonReq(baseUrl, 'POST', '/api/v1/m02/ics/import', vetToken, {
      ics: sampleIcs,
      targetLayer: 'personal',
    });
    expect(imp2.status).toBe(201);
    expect(imp2.data.importedCount).toBe(0);
    expect(imp2.data.skippedCount).toBe(1);

    // Delete created private event cleanly
    const del = await jsonReq(baseUrl, 'DELETE', `/api/v1/calendar/${privId}`, vetToken);
    expect(del.status).toBe(200);
  });

  it('manages custom calendars, weekly business hours, unavailability override, and route waypoints/exclusions', async () => {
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

    // Custom calendar CRUD
    const createdCal = await jsonReq(baseUrl, 'POST', '/api/v1/m02/calendars', vetToken, {
      name: 'Chirurgie & RTG',
      color: '#0b996f',
    });
    expect(createdCal.status).toBe(201);
    const calId = createdCal.data.calendar.id as string;

    const renamedCal = await jsonReq(baseUrl, 'PATCH', `/api/v1/m02/calendars/${calId}`, vetToken, {
      name: 'RTG a sono',
      hidden: true,
    });
    expect(renamedCal.status).toBe(200);
    expect(renamedCal.data.calendar.name).toBe('RTG a sono');
    expect(renamedCal.data.calendar.hidden).toBe(true);

    // System calendar cannot be deleted -> 400
    const delSys = await jsonReq(baseUrl, 'DELETE', '/api/v1/m02/calendars/vet_work', vetToken);
    expect(delSys.status).toBe(400);

    const delCustom = await jsonReq(baseUrl, 'DELETE', `/api/v1/m02/calendars/${calId}`, vetToken);
    expect(delCustom.status).toBe(200);

    // Business hours GET / PUT + Saturday block check
    const bhGet = await jsonReq(baseUrl, 'GET', '/api/v1/m02/business-hours', vetToken);
    expect(bhGet.status).toBe(200);
    expect(bhGet.data.hours).toHaveLength(7);

    // Close Wednesday (dayOfWeek = 3)
    const updatedHours = bhGet.data.hours.map((h: any) =>
      h.dayOfWeek === 3 ? { ...h, isOpen: false } : h
    );
    const bhPut = await jsonReq(baseUrl, 'PUT', '/api/v1/m02/business-hours', vetToken, {
      hours: updatedHours,
    });
    expect(bhPut.status).toBe(200);

    // 2026-12-09 is a Wednesday -> closed day returns 409 for normal request
    const closedReq = await jsonReq(baseUrl, 'POST', '/api/v1/m02/visit-requests', clientToken, {
      patientId: 'pat_1',
      preferredDate: '2026-12-09',
      priority: 'normal',
      reason: 'Kontrola',
    });
    expect(closedReq.status).toBe(409);

    // Open Monday (1), then add unavailable block on Monday 2026-12-14 -> unavailability overrides open day
    const unav = await jsonReq(baseUrl, 'POST', '/api/v1/m02/unavailable', vetToken, {
      startDate: '2026-12-14',
      endDate: '2026-12-14',
      reason: 'Školení KVL',
    });
    expect(unav.status).toBe(201);
    const unavBlock = await jsonReq(baseUrl, 'POST', '/api/v1/m02/visit-requests', clientToken, {
      patientId: 'pat_1',
      preferredDate: '2026-12-14',
      priority: 'normal',
      reason: 'Očkování',
    });
    expect(unavBlock.status).toBe(409);

    const delUnav = await jsonReq(baseUrl, 'DELETE', `/api/v1/m02/unavailable/${unav.data.id}`, vetToken);
    expect(delUnav.status).toBe(200);

    // Route exclusions & traffic estimation + geometry + visit duration & scheduled patients
    const routeFiltered = await jsonReq(baseUrl, 'POST', '/api/v1/m02/optimize-route', vetToken, {
      offline: true,
      excludedClientIds: ['cli_1', 'cli_2'],
      waypoints: [{ lat: 49.8, lng: 14.7 }],
      departureHour: 8,
      defaultVisitMinutes: 25,
    });
    expect(routeFiltered.status).toBe(200);
    expect(routeFiltered.data.stops.length).toBe(3);
    expect(routeFiltered.data.trafficMinutes).toBeGreaterThan(0);
    expect(Array.isArray(routeFiltered.data.geometry)).toBe(true);
    for (const st of routeFiltered.data.stops) {
      expect(typeof st.visitDurationMinutes).toBe('number');
      expect(st.visitDurationMinutes).toBeGreaterThan(0);
      expect(Array.isArray(st.scheduledPatientIds)).toBe(true);
    }

    const routeScheduled = await jsonReq(baseUrl, 'POST', '/api/v1/m02/optimize-route', vetToken, {
      offline: true,
      departureHour: 8,
    });
    expect(routeScheduled.status).toBe(200);
    const evaStop = routeScheduled.data.stops.find((st: any) => st.clientId === 'cli_1');
    expect(evaStop).toBeDefined();
    expect(evaStop.visitDurationMinutes).toBe(45);
    expect(evaStop.scheduledPatientIds).toEqual(['pat_1', 'pat_2']);
    expect(typeof evaStop.distanceFromBaseKm).toBe('number');
    expect(evaStop.distanceFromBaseKm).toBeGreaterThanOrEqual(0);

    const routeCustomOrder = await jsonReq(baseUrl, 'POST', '/api/v1/m02/optimize-route', vetToken, {
      offline: true,
      departureHour: 8,
      orderedStopIds: ['cli_2', 'cli_1'],
    });
    expect(routeCustomOrder.status).toBe(200);
    expect(routeCustomOrder.data.stops[0].id).toBe('cli_2');
    expect(routeCustomOrder.data.stops[0].order).toBe(1);
    expect(routeCustomOrder.data.stops[1].id).toBe('cli_1');
    expect(routeCustomOrder.data.stops[1].order).toBe(2);
    expect(typeof routeCustomOrder.data.stops[1].distanceFromBaseKm).toBe('number');
  });
});
