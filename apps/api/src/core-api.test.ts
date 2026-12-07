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
});
