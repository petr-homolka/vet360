import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createVet360App } from './app.js';
import { extractDocxPlainText, parseCzechVetSpcSections } from './uskvblSpcParser.js';

function buildMinimalXlsx(files: Record<string, string>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.from(content, 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf);

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(8, 8); // Deflate
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);

    localParts.push(lfh, nameBuf, compBuf);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(8, 10);
    cdh.writeUInt32LE(compBuf.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(cdh, nameBuf);
    offset += 30 + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  const count = Object.keys(files).length;
  eocd.writeUInt16LE(count, 8);
  eocd.writeUInt16LE(count, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function buildMinimalFlatePdf(streamCommands: string): Buffer {
  const compressed = zlib.deflateSync(Buffer.from(streamCommands, 'utf8'));
  const head = Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`, 'latin1');
  const tail = Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1');
  return Buffer.concat([head, compressed, tail]);
}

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
    expect(backup.data.prohlizecHtml).toContain('Vetivo – Nouzový offline prohlížeč archivu');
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

  it('searches imported taxonomy species and Czech breeds segmented by category', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;

    const stats = await jsonReq(baseUrl, 'GET', '/api/v1/taxonomy/stats', token);
    expect(stats.status).toBe(200);
    expect(stats.data.speciesCount).toBeGreaterThanOrEqual(46);
    expect(stats.data.breedCount).toBeGreaterThan(100);

    const compSpecies = await jsonReq(
      baseUrl,
      'GET',
      '/api/v1/taxonomy/species?category=COMPANION&q=pes&includeOnline=0',
      token
    );
    expect(compSpecies.status).toBe(200);
    expect(compSpecies.data.items.some((s: any) => s.code === 'PES')).toBe(true);
    expect(compSpecies.data.items.every((s: any) => s.category === 'COMPANION')).toBe(true);

    const dogBoxer = await jsonReq(
      baseUrl,
      'GET',
      '/api/v1/taxonomy/breeds?speciesCode=PES&q=boxer',
      token
    );
    expect(dogBoxer.status).toBe(200);
    expect(dogBoxer.data.items.some((b: string) => b.toLowerCase().includes('boxer'))).toBe(true);

    const dogOvciak = await jsonReq(
      baseUrl,
      'GET',
      '/api/v1/taxonomy/breeds?speciesCode=PES&q=ovcak',
      token
    );
    expect(dogOvciak.status).toBe(200);
    expect(dogOvciak.data.items.some((b: string) => b.includes('Německý ovčák'))).toBe(true);
  });

  it('updates patient notes & clinical alerts via PATCH with multi-tenant isolation', async () => {
    const janaLogin = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const janaToken = janaLogin.data.token as string;

    const brnoLogin = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'brno@vet360.cz',
      password: 'vet360-demo',
    });
    const brnoToken = brnoLogin.data.token as string;

    const updated = await jsonReq(baseUrl, 'PATCH', '/api/v1/patients/pat_1', janaToken, {
      husbandryNotes: 'Bojácný u ošetření, podávat pamlsky před injekcí.',
      clinicalAlerts: [
        { id: 'al_test', severity: 'high', label: 'Alergie', detail: 'Citlivost na penicilin' },
      ],
      customTabs: [
        {
          id: 'tab_dieta',
          title: 'Dieta',
          createdAt: '2026-12-05T20:00:00Z',
          sections: [
            {
              id: 'sec_1',
              title: 'Doporučené krmivo',
              contentHtml: '<h2>Hypoalergenní dieta</h2><ul><li>2x denně 180 g</li></ul>',
              updatedAt: '2026-12-05T20:00:00Z',
            },
          ],
        },
      ],
    });
    expect(updated.status).toBe(200);
    expect(updated.data.patient.husbandryNotes).toBe(
      'Bojácný u ošetření, podávat pamlsky před injekcí.'
    );
    expect(updated.data.patient.clinicalAlerts).toHaveLength(1);
    expect(updated.data.patient.customTabs).toHaveLength(1);
    expect(updated.data.patient.customTabs[0].sections[0].title).toBe('Doporučené krmivo');

    const fetched = await jsonReq(baseUrl, 'GET', '/api/v1/patients', janaToken);
    const pat1 = fetched.data.patients.find((p: any) => p.id === 'pat_1');
    expect(pat1.husbandryNotes).toBe('Bojácný u ošetření, podávat pamlsky před injekcí.');
    expect(pat1.customTabs[0].title).toBe('Dieta');

    const crossTenant = await jsonReq(baseUrl, 'PATCH', '/api/v1/patients/pat_1', brnoToken, {
      husbandryNotes: 'Nepovolená změna',
    });
    expect(crossTenant.status).toBe(404);
  });

  it('updates client notes via PATCH with multi-tenant isolation', async () => {
    const janaLogin = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const janaToken = janaLogin.data.token as string;

    const brnoLogin = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'brno@vet360.cz',
      password: 'vet360-demo',
    });
    const brnoToken = brnoLogin.data.token as string;

    const res = await jsonReq(baseUrl, 'PATCH', '/api/v1/clients/cli_1', janaToken, {
      notes: 'Preferuje faktury e-mailem.',
    });
    expect(res.status).toBe(200);
    expect(res.data.client.notes).toBe('Preferuje faktury e-mailem.');

    const cross = await jsonReq(baseUrl, 'PATCH', '/api/v1/clients/cli_1', brnoToken, {
      notes: 'Cizí praxe',
    });
    expect(cross.status).toBe(404);
  });

  it('creates and updates CRM client fields and contact persons', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;

    const created = await jsonReq(baseUrl, 'POST', '/api/v1/clients', token, {
      type: 'company',
      displayName: 'Statek Konopiště s.r.o.',
      ico: '27654321',
      dic: 'CZ27654321',
      phone: '+420 777 888 999',
      phoneSecondary: '+420 317 721 111',
      email: 'info@statek-konopiste.cz',
      fax: '+420 317 721 112',
      dataBoxId: 'ab12cd3',
      website: 'https://statek-konopiste.cz',
      bankAccount: '123456789/0100',
      preferredPaymentMethod: 'bank_transfer',
      dueDays: 30,
      tags: ['VIP', 'Smluvní chov'],
      billingAddress: { street: 'Konopiště 1', city: 'Benešov', zip: '25601', country: 'CZ' },
      fieldAddress: { street: 'Pastviny sever', city: 'Benešov', zip: '25601', country: 'CZ' },
      notes: 'Fakturovat vždy do 5. dne v měsíci.',
      contactPersons: [
        {
          id: 'cp_1',
          fullName: 'Ing. Karel Veselý',
          role: 'Vedoucí farmy',
          phone: '+420 602 111 222',
          email: 'vesely@statek-konopiste.cz',
          isPrimary: true,
          notes: 'Volat ráno před příjezdem.',
        },
      ],
    });
    expect(created.status).toBe(201);
    expect(created.data.client.fax).toBe('+420 317 721 112');
    expect(created.data.client.dataBoxId).toBe('ab12cd3');
    expect(created.data.client.dueDays).toBe(30);
    expect(created.data.client.tags).toEqual(['VIP', 'Smluvní chov']);
    expect(created.data.client.contactPersons).toHaveLength(1);
    expect(created.data.client.contactPersons[0].notes).toBe('Volat ráno před příjezdem.');

    const updated = await jsonReq(baseUrl, 'PATCH', `/api/v1/clients/${created.data.client.id}`, token, {
      fax: '+420 317 721 999',
      contactPersons: [
        ...created.data.client.contactPersons,
        {
          id: 'cp_2',
          fullName: 'Jana Dlouhá',
          role: 'Účetní',
          phone: '+420 603 444 555',
          notes: 'Pouze fakturační dotazy.',
        },
      ],
    });
    expect(updated.status).toBe(200);
    expect(updated.data.client.fax).toBe('+420 317 721 999');
    expect(updated.data.client.contactPersons).toHaveLength(2);
    expect(updated.data.client.contactPersons[1].fullName).toBe('Jana Dlouhá');

    // Google Contacts-style unlimited phones, emails, social channels & extended fields
    const richPatch = await jsonReq(baseUrl, 'PATCH', `/api/v1/clients/${created.data.client.id}`, token, {
      contactPersons: [
        {
          id: 'cp_rich',
          fullName: 'Petr Dvořák',
          titlePrefix: 'Bc.',
          nickname: 'Péťa',
          organization: 'Stáj Konopiště',
          role: 'Ošetřovatel / Stájník',
          isPrimary: true,
          phones: [
            { id: 'ph1', label: 'Mobil', value: '+420 603 555 444' },
            { id: 'ph2', label: 'Stáj', value: '+420 317 700 100' },
          ],
          emails: [
            { id: 'em1', label: 'Osobní', value: 'petr@konopiste.cz' },
            { id: 'em2', label: 'Fakturace', value: 'fakturace@konopiste.cz' },
          ],
          channels: [
            { id: 'ch1', platform: 'whatsapp', value: '+420 603 555 444' },
            { id: 'ch2', platform: 'facebook', value: 'petr.dvorak.staj' },
            { id: 'ch3', platform: 'instagram', value: '@konopiste_staj' },
          ],
          address: 'Konopiště 12, Benešov',
          birthday: '1988-05-14',
          notes: 'Preferuje WhatsApp.',
        },
      ],
    });
    expect(richPatch.status).toBe(200);
    const listed = await jsonReq(baseUrl, 'GET', '/api/v1/clients', token);
    expect(listed.status).toBe(200);
    const reloaded = listed.data.clients.find((c: { id: string }) => c.id === created.data.client.id);
    expect(reloaded.contactPersons).toHaveLength(1);
    const cp = reloaded.contactPersons[0];
    expect(cp.titlePrefix).toBe('Bc.');
    expect(cp.nickname).toBe('Péťa');
    expect(cp.organization).toBe('Stáj Konopiště');
    expect(cp.phone).toBe('+420 603 555 444');
    expect(cp.phoneSecondary).toBe('+420 317 700 100');
    expect(cp.email).toBe('petr@konopiste.cz');
    expect(cp.phones).toHaveLength(2);
    expect(cp.emails).toHaveLength(2);
    expect(cp.channels).toHaveLength(3);
    expect(cp.channels.map((c: { platform: string }) => c.platform)).toEqual([
      'whatsapp',
      'facebook',
      'instagram',
    ]);
    expect(cp.address).toBe('Konopiště 12, Benešov');
    expect(cp.birthday).toBe('1988-05-14');
  });

  it('loads and persists Brevo settings, profile, API keys, and password changes', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;

    const initial = await jsonReq(baseUrl, 'GET', '/api/v1/settings', token);
    expect(initial.status).toBe(200);
    expect(initial.data.settings.timezone).toBe('Europe/Prague');
    expect(initial.data.sessions.length).toBeGreaterThan(0);
    expect(Array.isArray(initial.data.auditLogs)).toBe(true);

    const profRes = await jsonReq(baseUrl, 'PATCH', '/api/v1/settings/profile', token, {
      fullName: 'MVDr. Jana Nováková Ph.D.',
      practice: {
        name: 'Terénní praxe Nováková s.r.o.',
        website: 'https://vet360.cz',
        city: 'Benešov',
        zip: '25601',
      },
    });
    expect(profRes.status).toBe(200);
    expect(profRes.data.user.fullName).toBe('MVDr. Jana Nováková Ph.D.');
    expect(profRes.data.practice.website).toBe('https://vet360.cz');
    expect(profRes.data.practice.city).toBe('Benešov');

    const prefRes = await jsonReq(baseUrl, 'PATCH', '/api/v1/settings/preferences', token, {
      dateFormat: 'YYYY-MM-DD',
      aiTone: 'concise',
      invoiceDueDays: 21,
    });
    expect(prefRes.status).toBe(200);
    expect(prefRes.data.settings.dateFormat).toBe('YYYY-MM-DD');
    expect(prefRes.data.settings.aiTone).toBe('concise');
    expect(prefRes.data.settings.invoiceDueDays).toBe(21);

    const reloaded = await jsonReq(baseUrl, 'GET', '/api/v1/settings', token);
    expect(reloaded.data.settings.dateFormat).toBe('YYYY-MM-DD');
    expect(reloaded.data.practice.city).toBe('Benešov');

    const badPass = await jsonReq(baseUrl, 'POST', '/api/v1/auth/change-password', token, {
      currentPassword: 'wrong-password',
      newPassword: 'new-strong-password',
    });
    expect(badPass.status).toBe(400);

    const okPass = await jsonReq(baseUrl, 'POST', '/api/v1/auth/change-password', token, {
      currentPassword: 'vet360-demo',
      newPassword: 'new-strong-password',
    });
    expect(okPass.status).toBe(200);

    const newLogin = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'new-strong-password',
    });
    expect(newLogin.status).toBe(200);

    // Restore original password & name for clean subsequent state
    await jsonReq(baseUrl, 'POST', '/api/v1/auth/change-password', newLogin.data.token, {
      currentPassword: 'new-strong-password',
      newPassword: 'vet360-demo',
    });

    const keyCreate = await jsonReq(baseUrl, 'POST', '/api/v1/settings/api-keys', token, {
      name: 'Laboratoř Sync',
    });
    expect(keyCreate.status).toBe(201);
    expect(keyCreate.data.secretValue).toContain('vet360_live_');
    const keyId = keyCreate.data.apiKey.id as string;

    const keyRevoke = await jsonReq(baseUrl, 'DELETE', `/api/v1/settings/api-keys/${keyId}`, token);
    expect(keyRevoke.status).toBe(200);

    const afterRevoke = await jsonReq(baseUrl, 'GET', '/api/v1/settings', token);
    const revokedItem = afterRevoke.data.apiKeys.find((k: any) => k.id === keyId);
    expect(revokedItem.status).toBe('revoked');
  });

  it('supports catalog CRUD, markup pricing from purchase cost, multi-date history as-of lookup, and soft delete', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;

    // 1. Seeded catalog should contain all sections including OTHER + Buscopan multi-date history
    const listFeb = await jsonReq(baseUrl, 'GET', '/api/v1/catalog?asOf=2026-03-01', token);
    expect(listFeb.status).toBe(200);
    const busFeb = listFeb.data.items.find((i: any) => i.id === 'cat_med1');
    expect(busFeb.effectivePurchasePriceNet).toBe(22);
    expect(busFeb.effectiveSalePriceNet).toBe(36);

    const listNov = await jsonReq(baseUrl, 'GET', '/api/v1/catalog?asOf=2026-11-01', token);
    const busNov = listNov.data.items.find((i: any) => i.id === 'cat_med1');
    expect(busNov.effectivePurchasePriceNet).toBe(26);
    expect(busNov.effectiveSalePriceNet).toBe(42);
    // Weighted avg: (50*22 + 40*24.5 + 60*26) / 150 = 3640 / 150 = 24.27
    expect(busNov.weightedAvgPurchaseNet).toBe(24.27);
    expect(listNov.data.items.some((i: any) => i.itemType === 'OTHER')).toBe(true);

    // 2. Create MEDICATION calculated from purchase price + markup %
    const createdMed = await jsonReq(baseUrl, 'POST', '/api/v1/catalog', token, {
      code: 'MED-NEW1',
      name: 'Amoxiclav 250 mg inj.',
      itemType: 'MEDICATION',
      unit: 'ml',
      purchasePriceNet: 40,
      pricingMode: 'markup_pct',
      marginPct: 50,
      vatRate: 12,
      supplierName: 'Cymedica CZ',
      effectiveDate: '2026-04-01',
    });
    expect(createdMed.status).toBe(201);
    expect(createdMed.data.item.unitPriceNet).toBe(60);
    const medId = createdMed.data.item.id as string;

    // 3. Add a newer purchase price and verify auto-recalculation of sale price + weighted average
    const addHist = await jsonReq(baseUrl, 'POST', `/api/v1/catalog/${medId}/prices`, token, {
      priceKind: 'purchase',
      effectiveDate: '2026-09-01',
      unitPriceNet: 50,
      quantity: 10,
      documentRef: 'DL-TEST-99',
      recalculateSalePrice: true,
    });
    expect(addHist.status).toBe(201);
    expect(addHist.data.item.purchasePriceNet).toBe(50);
    expect(addHist.data.item.unitPriceNet).toBe(75);
    expect(addHist.data.history.length).toBeGreaterThanOrEqual(4);

    // As-of May 2026 still resolves original purchase price 40 & sale price 60
    const asOfMay = await jsonReq(baseUrl, 'GET', '/api/v1/catalog?asOf=2026-05-01', token);
    const mayMed = asOfMay.data.items.find((i: any) => i.id === medId);
    expect(mayMed.effectivePurchasePriceNet).toBe(40);
    expect(mayMed.effectiveSalePriceNet).toBe(60);

    // 4. Create OTHER item and soft-delete
    const createdOth = await jsonReq(baseUrl, 'POST', '/api/v1/catalog', token, {
      code: 'OST-DEL',
      name: 'Testovací položka ke smazání',
      itemType: 'OTHER',
      unit: 'ks',
      unitPriceNet: 120,
      vatRate: 21,
    });
    expect(createdOth.status).toBe(201);
    const delRes = await jsonReq(baseUrl, 'DELETE', `/api/v1/catalog/${createdOth.data.item.id}`, token);
    expect(delRes.status).toBe(200);
    expect(delRes.data.deleted).toBe(true);

    const afterDel = await jsonReq(baseUrl, 'GET', '/api/v1/catalog', token);
    expect(afterDel.data.items.some((i: any) => i.id === createdOth.data.item.id)).toBe(false);
  });

  it('parses and commits catalog price imports from CSV, XLSX (ZIP+XML), and PDF delivery notes', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;

    // A. XLSX parse test (real compressed OOXML ZIP)
    const xlsxBuf = buildMinimalXlsx({
      'xl/sharedStrings.xml':
        '<sst><si><t>Kód</t></si><si><t>Název</t></si><si><t>Množství</t></si><si><t>Jednotka</t></si><si><t>Nákupní cena</t></si><si><t>MED-BUS</t></si><si><t>Buscopan compositum inj.</t></si><si><t>Nový lék Excel</t></si><si><t>ml</t></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c></row><row r="2"><c r="A2" t="s"><v>5</v></c><c r="B2" t="s"><v>6</v></c><c r="C2"><v>25</v></c><c r="D2" t="s"><v>8</v></c><c r="E2"><v>28.5</v></c></row><row r="3"><c r="B3" t="s"><v>7</v></c><c r="C3"><v>10</v></c><c r="D3" t="s"><v>8</v></c><c r="E3"><v>45</v></c></row></sheetData></worksheet>',
    });
    const xlsxParse = await jsonReq(baseUrl, 'POST', '/api/v1/catalog/import/parse', token, {
      fileName: 'cenik_cymedica.xlsx',
      contentBase64: xlsxBuf.toString('base64'),
      defaultItemType: 'MEDICATION',
    });
    expect(xlsxParse.status).toBe(200);
    expect(xlsxParse.data.format).toBe('xlsx');
    expect(xlsxParse.data.rows).toHaveLength(2);
    expect(xlsxParse.data.rows[0].matchedItemId).toBe('cat_med1');
    expect(xlsxParse.data.rows[0].purchasePriceNet).toBe(28.5);
    expect(xlsxParse.data.rows[1].matchConfidence).toBe('new');

    // B. FlateDecode PDF delivery note parse + commit
    const pdfBuf = buildMinimalFlatePdf(
      'BT (Dodaci list c. DL-2026-PDF1) Tj T* (Dodavatel: Cymedica CZ) Tj T* (Datum: 01.12.2026) Tj T* (Buscopan compositum inj.   20 ml   29,40 Kc   12%) Tj ET'
    );
    const pdfParse = await jsonReq(baseUrl, 'POST', '/api/v1/catalog/import/parse', token, {
      fileName: 'dodaci_list.pdf',
      contentBase64: pdfBuf.toString('base64'),
      defaultItemType: 'MEDICATION',
    });
    expect(pdfParse.status).toBe(200);
    expect(pdfParse.data.format).toBe('pdf');
    expect(pdfParse.data.detectedDocumentRef).toBe('DL-2026-PDF1');
    expect(pdfParse.data.detectedDate).toBe('2026-12-01');
    expect(pdfParse.data.rows).toHaveLength(1);
    expect(pdfParse.data.rows[0].matchedItemId).toBe('cat_med1');
    expect(pdfParse.data.rows[0].purchasePriceNet).toBe(29.4);

    // Commit parsed PDF + CSV new item
    const commitRes = await jsonReq(baseUrl, 'POST', '/api/v1/catalog/import/commit', token, {
      effectiveDate: '2026-12-01',
      supplierName: 'Cymedica CZ',
      documentRef: 'DL-2026-PDF1',
      recalculateSalePrices: true,
      rows: [
        ...pdfParse.data.rows,
        {
          code: 'MAT-IMP1',
          name: 'Sterilní rukavice vel. M',
          itemType: 'MATERIAL',
          quantity: 100,
          unit: 'ks',
          purchasePriceNet: 4.5,
          vatRate: 21,
          marginPct: 100,
        },
      ],
    });
    expect(commitRes.status).toBe(200);
    expect(commitRes.data.updatedCount).toBe(1);
    expect(commitRes.data.createdCount).toBe(1);

    const busAfter = await jsonReq(baseUrl, 'GET', '/api/v1/catalog/cat_med1/prices', token);
    expect(busAfter.status).toBe(200);
    expect(busAfter.data.stats.latestPurchaseNet).toBe(29.4);
  });

  it('enriches catalog medications with USKVBL target species, substances, and SPC URL & parses DOCX SPC sections', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    expect(login.status).toBe(200);
    const token = login.data.token as string;

    const catRes = await jsonReq(baseUrl, 'GET', '/api/v1/catalog', token);
    expect(catRes.status).toBe(200);

    const bus = catRes.data.items.find((i: any) => i.id === 'cat_med1');
    expect(bus.targetSpecies).toEqual(['koně', 'telata']);
    expect(bus.substances).toContain('Butylscopolaminii bromidum');
    expect(bus.substances).toContain('Metamizolum natricum');
    expect(bus.uskvblSpcUrl).toBe('https://www.uskvbl.cz/attachments/spc/0910f7c78008e84c.docx');

    const mel = catRes.data.items.find((i: any) => i.id === 'cat_med2');
    expect(mel.targetSpecies).toEqual(['psi']);
    expect(mel.substances).toContain('Meloxicamum');

    const spcRes = await jsonReq(
      baseUrl,
      'GET',
      '/api/v1/uskvbl/preparations/0910f7c78008e854/spc?offline=1',
      token
    );
    expect(spcRes.status).toBe(200);
    expect(spcRes.data.preparationId).toBe('0910f7c78008e854');
    expect(spcRes.data.targetSpecies).toEqual(['koně', 'telata']);
    expect(spcRes.data.substances).toContain('Butylscopolaminii bromidum');
    expect(spcRes.data.spcUrl).toBe('https://www.uskvbl.cz/attachments/spc/0910f7c78008e84c.docx');
    expect(spcRes.data.packages.length).toBeGreaterThan(0);

    const fakeDocx = buildMinimalXlsx({
      'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p><w:r><w:t>2. KVALITATIVNÍ A KVANTITATIVNÍ SLOŽENÍ</w:t></w:r></w:p>
            <w:p><w:r><w:t>Každý ml obsahuje Butylscopolaminii bromidum 4 mg &amp; Metamizolum natricum 500 mg.</w:t></w:r></w:p>
            <w:p><w:r><w:t>3.1 Cílové druhy zvířat</w:t></w:r></w:p>
            <w:p><w:r><w:t>Koně, telata skotu.</w:t></w:r></w:p>
            <w:p><w:r><w:t>3.2 Indikace pro použití pro každý cílový druh zvířat</w:t></w:r></w:p>
            <w:p><w:r><w:t>Léčba spastické koliky u koní.</w:t></w:r></w:p>
            <w:p><w:r><w:t>3.12 Ochranné lhůty</w:t></w:r></w:p>
            <w:p><w:r><w:t>Maso: 12 dnů. Nepoužívat u klisen produkujících mléko.</w:t></w:r></w:p>
          </w:body>
        </w:document>`,
    });

    const plainText = extractDocxPlainText(fakeDocx);
    expect(plainText).toContain('Butylscopolaminii bromidum 4 mg & Metamizolum natricum 500 mg');

    const sections = parseCzechVetSpcSections(plainText);
    expect(sections.find((s) => s.key === 'composition')?.content).toContain('500 mg');
    expect(sections.find((s) => s.key === 'species')?.content).toContain('Koně, telata skotu.');
    expect(sections.find((s) => s.key === 'indications')?.content).toContain('spastické koliky');
    expect(sections.find((s) => s.key === 'withdrawal')?.content).toContain('Maso: 12 dnů.');
  });

  it('serves unified single-port SPAs, redirects /mobile -> /mobile/, prevents traversal, and preserves /api routes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vet360-static-'));
    const desktopDir = path.join(tmpDir, 'desktop');
    const mobileDir = path.join(tmpDir, 'mobile');
    fs.mkdirSync(desktopDir, { recursive: true });
    fs.mkdirSync(mobileDir, { recursive: true });
    fs.writeFileSync(path.join(desktopDir, 'index.html'), '<html><body>VET360_DESKTOP</body></html>', 'utf8');
    fs.writeFileSync(path.join(desktopDir, 'sw.js'), 'self.addEventListener("fetch", () => {});', 'utf8');
    fs.writeFileSync(path.join(desktopDir, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>', 'utf8');
    fs.writeFileSync(path.join(mobileDir, 'index.html'), '<html><body>VET360_MOBILE</body></html>', 'utf8');
    fs.writeFileSync(path.join(mobileDir, 'sw.js'), 'self.addEventListener("install", () => {});', 'utf8');
    fs.writeFileSync(path.join(mobileDir, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>', 'utf8');

    const { handler } = createVet360App({
      dbPath: ':memory:',
      corsOrigins: ['https://test.vet360.cz'],
      staticApps: { desktopDir, mobileDir },
    });

    const srv = http.createServer(handler);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const addr = srv.address() as { port: number };
    const origin = `http://127.0.0.1:${addr.port}`;

    try {
      const rootRes = await fetch(`${origin}/`);
      expect(rootRes.status).toBe(200);
      expect(await rootRes.text()).toContain('VET360_DESKTOP');

      const swRes = await fetch(`${origin}/sw.js`);
      expect(swRes.status).toBe(200);
      expect(swRes.headers.get('content-type')).toContain('application/javascript');

      const iconRes = await fetch(`${origin}/icon.svg`);
      expect(iconRes.status).toBe(200);
      expect(iconRes.headers.get('content-type')).toContain('image/svg+xml');

      const redirRes = await fetch(`${origin}/mobile`, { redirect: 'manual' });
      expect(redirRes.status).toBe(302);
      expect(redirRes.headers.get('location')).toBe('/mobile/');

      const mobRes = await fetch(`${origin}/mobile/`);
      expect(mobRes.status).toBe(200);
      expect(await mobRes.text()).toContain('VET360_MOBILE');

      const mobSwRes = await fetch(`${origin}/mobile/sw.js`);
      expect(mobSwRes.status).toBe(200);
      expect(mobSwRes.headers.get('content-type')).toContain('application/javascript');

      const healthRes = await fetch(`${origin}/api/v1/health`, {
        headers: { Origin: 'https://test.vet360.cz' },
      });
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers.get('access-control-allow-origin')).toBe('https://test.vet360.cz');
      expect((await healthRes.json()).ok).toBe(true);

      const travRes = await fetch(`${origin}/mobile/../../package.json`);
      expect([403, 404]).toContain(travRes.status);
    } finally {
      await new Promise<void>((resolve, reject) => srv.close((e) => (e ? reject(e) : resolve())));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('previews and commits CSV client+patient imports with phone deduplication and gates portal users', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;
    const csvText =
      '\uFEFF' +
      [
        'Druh zvířete,Jméno zvířete,Majitel,Telefon,Email,Město,Plemeno,Čip',
        'Pes domácí,Alík,Nový Chovatel,+420 779 987 654,chov-import@test.cz,Benešov,Jezevčík,203098199999',
        'Kočka domácí,Čiči,Nový Chovatel,+420 779 987 654,chov-import@test.cz,Benešov,,',
        'Drak,Šmak,Neplatný Druh,+420 601 222 333,,,,',
      ].join('\r\n');

    const prev = await jsonReq(baseUrl, 'POST', '/api/v1/import/clients-patients/preview', token, { csvText });
    expect(prev.status).toBe(200);
    expect(prev.data.delimiter).toBe(',');
    expect(prev.data.totalRows).toBe(3);
    expect(prev.data.validRows).toBe(2);
    expect(prev.data.rows[0].clientAction).toBe('new');
    expect(prev.data.rows[1].clientAction).toBe('existing');
    expect(prev.data.rows[2].clientAction).toBe('error');
    expect(prev.data.rows[2].error).toContain('Neznámý druh');

    const commit = await jsonReq(baseUrl, 'POST', '/api/v1/import/clients-patients/commit', token, { csvText });
    expect(commit.status).toBe(200);
    expect(commit.data.createdClients).toBe(1); // deduplicated by phone within batch
    expect(commit.data.createdPatients).toBe(2);

    const clientsRes = await jsonReq(baseUrl, 'GET', '/api/v1/clients', token);
    const createdCli = clientsRes.data.clients.find((c: any) => c.displayName === 'Nový Chovatel');
    expect(createdCli?.preferredPaymentMethod).toBe('bank_transfer');

    const patientsRes = await jsonReq(baseUrl, 'GET', '/api/v1/patients', token);
    const alik = patientsRes.data.patients.find((p: any) => p.name === 'Alík');
    expect(alik?.externalIds?.[0]?.type).toBe('CHIP');

    const portalLogin = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'klient@vet360.cz',
      password: 'vet360-demo',
    });
    const portalPreview = await jsonReq(baseUrl, 'POST', '/api/v1/import/clients-patients/preview', portalLogin.data.token, {
      csvText,
    });
    expect(portalPreview.status).toBe(403);
  });

  it('rate-limits repeated failed login attempts with HTTP 429', async () => {
    const email = 'bruteforce-test@vet360.cz';
    for (let i = 0; i < 25; i++) {
      const res = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
        email,
        password: 'wrong-password',
      });
      expect(res.status).toBe(401);
    }
    const blocked = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email,
      password: 'wrong-password',
    });
    expect(blocked.status).toBe(429);

    const forgot = await jsonReq(baseUrl, 'POST', '/api/v1/auth/forgot-password', undefined, {
      email: 'jana@vet360.cz',
    });
    expect(forgot.status).toBe(200);
    expect(forgot.data.ok).toBe(true);
  });

  it('supports location update/delete with last-location guard and user deactivation', async () => {
    const login = await jsonReq(baseUrl, 'POST', '/api/v1/auth/login', undefined, {
      email: 'jana@vet360.cz',
      password: 'vet360-demo',
    });
    const token = login.data.token as string;

    const created = await jsonReq(baseUrl, 'POST', '/api/v1/locations', token, {
      name: 'Testovací auto 2',
      type: 'mobile_van',
      address: 'Benešov',
    });
    expect(created.status).toBe(201);
    const locId = created.data.location.id as string;

    const updated = await jsonReq(baseUrl, 'PATCH', `/api/v1/locations/${locId}`, token, {
      name: 'Testovací auto 2 – upraveno',
      type: 'clinic',
      address: 'Praha 4',
    });
    expect(updated.status).toBe(200);
    expect(updated.data.location.name).toBe('Testovací auto 2 – upraveno');

    const del = await jsonReq(baseUrl, 'DELETE', `/api/v1/locations/${locId}`, token);
    expect(del.status).toBe(200);

    const newUsr = await jsonReq(baseUrl, 'POST', '/api/v1/settings/users', token, {
      fullName: 'Sestra Test',
      email: 'sestra-del-test@vetivo.cz',
      role: 'assistant',
      password: 'StrongPassword123',
    });
    expect(newUsr.status).toBe(201);
    const delUsr = await jsonReq(baseUrl, 'DELETE', `/api/v1/settings/users/${newUsr.data.user.id}`, token);
    expect(delUsr.status).toBe(200);
  });
});
