import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  buildPatientQrUrl,
  buildPatientUid,
  computeSaleFromMarkup,
  computeWeightedAvgPurchasePrice,
  DEFAULT_PRACTICE_SETTINGS,
  isValidSocialPlatform,
  resolvePriceAtDate,
  roundMoney,
  type CatalogItem,
  type CatalogItemType,
  type CatalogPriceHistoryEntry,
  type CatalogPriceKind,
  type CatalogPricingMode,
  type Client,
  type ClientContactPerson,
  type ClinicalAlert,
  type LabeledContactValue,
  type ModuleId,
  type Patient,
  type PatientCategory,
  type PatientCustomTab,
  type Practice,
  type PracticeModuleFlags,
  type PracticeSettings,
  type SocialContactEntry,
  type UskvblSpcDetail,
  type UskvblSpcSection,
} from '@vet360/shared-domain';
import {
  getTaxonomyStats,
  searchGbifOnlineFallback,
  searchTaxonomyBreeds,
  searchTaxonomySpecies,
} from '../taxonomyStore.js';
import { DEFAULT_MODULE_FLAGS } from '@vet360/module-sdk';
import {
  createSession,
  hashPassword,
  revokeAllUserSessions,
  verifyPassword,
} from '../auth.js';
import { writeAuditLog } from '../db/connection.js';
import {
  isPracticeAdminRole,
  requireAuth,
  requireClinicalStaff,
  requireStaff,
  sendJson,
  type ApiRouter,
} from '../router.js';
import { buildStandaloneProhlizecHtml } from '../backupViewer.js';
import { parseCatalogImportInput } from '../catalogImportParser.js';
import { parseClientsPatientsCsv } from '../clientImportParser.js';
import { buildUskvblSpcUrl, fetchAndParseUskvblSpc } from '../uskvblSpcParser.js';

function safeJsonArray<T>(raw: unknown): T[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(String(raw));
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as T[]) : undefined;
  } catch {
    return undefined;
  }
}

function cleanOptStr(val: string | null | undefined, existing?: unknown): string | null {
  if (val !== undefined) {
    return val && val.trim() ? val.trim() : null;
  }
  return existing ? String(existing) : null;
}

function sanitizeContactPersons(raw: unknown): ClientContactPerson[] {
  if (!Array.isArray(raw)) return [];
  const now = Date.now();
  return raw
    .filter(
      (cp): cp is Partial<ClientContactPerson> =>
        Boolean(cp && typeof cp === 'object' && typeof cp.fullName === 'string' && cp.fullName.trim())
    )
    .map((cp, idx) => {
      const id = cp.id?.trim() || `cp_${now}_${idx}`;
      const phones: LabeledContactValue[] | undefined = Array.isArray(cp.phones)
        ? cp.phones
            .filter((p) => p && typeof p.value === 'string' && p.value.trim())
            .map((p, pIdx) => ({
              id: p.id?.trim() || `${id}_ph_${pIdx}`,
              label: p.label?.trim() || 'Mobil',
              value: p.value.trim(),
            }))
        : undefined;
      const emails: LabeledContactValue[] | undefined = Array.isArray(cp.emails)
        ? cp.emails
            .filter((em) => em && typeof em.value === 'string' && em.value.trim())
            .map((em, eIdx) => ({
              id: em.id?.trim() || `${id}_em_${eIdx}`,
              label: em.label?.trim() || 'Osobní',
              value: em.value.trim(),
            }))
        : undefined;
      const channels: SocialContactEntry[] | undefined = Array.isArray(cp.channels)
        ? cp.channels
            .filter((ch) => ch && typeof ch.value === 'string' && ch.value.trim())
            .map((ch, cIdx) => ({
              id: ch.id?.trim() || `${id}_ch_${cIdx}`,
              platform: isValidSocialPlatform(ch.platform) ? ch.platform : 'other',
              label: ch.label?.trim() || undefined,
              value: ch.value.trim(),
            }))
        : undefined;

      const phonePrimary = phones && phones.length > 0 ? phones[0].value : cp.phone?.trim() || undefined;
      const phoneSecondary =
        phones && phones.length > 1
          ? phones[1].value
          : phones && phones.length > 0
            ? undefined
            : cp.phoneSecondary?.trim() || undefined;
      const emailPrimary = emails && emails.length > 0 ? emails[0].value : cp.email?.trim() || undefined;

      return {
        id,
        fullName: cp.fullName!.trim(),
        titlePrefix: cp.titlePrefix?.trim() || undefined,
        nickname: cp.nickname?.trim() || undefined,
        organization: cp.organization?.trim() || undefined,
        role: cp.role?.trim() || undefined,
        phone: phonePrimary,
        phoneSecondary,
        email: emailPrimary,
        phones: phones && phones.length > 0 ? phones : undefined,
        emails: emails && emails.length > 0 ? emails : undefined,
        channels: channels && channels.length > 0 ? channels : undefined,
        address: cp.address?.trim() || undefined,
        birthday: cp.birthday?.trim() || undefined,
        isPrimary: Boolean(cp.isPrimary),
        notes: cp.notes?.trim() || undefined,
      };
    });
}

function mapClientRow(row: Record<string, unknown>): Client {
  return {
    id: String(row.id),
    practiceId: String(row.practice_id),
    type: row.type as Client['type'],
    displayName: String(row.display_name),
    ico: row.ico ? String(row.ico) : undefined,
    dic: row.dic ? String(row.dic) : undefined,
    farmNumber: row.farm_number ? String(row.farm_number) : undefined,
    billingAddress: JSON.parse(String(row.billing_address_json)),
    fieldAddress: row.field_address_json ? JSON.parse(String(row.field_address_json)) : undefined,
    gpsLat: row.gps_lat !== null && row.gps_lat !== undefined ? Number(row.gps_lat) : undefined,
    gpsLng: row.gps_lng !== null && row.gps_lng !== undefined ? Number(row.gps_lng) : undefined,
    arrivalNote: row.arrival_note ? String(row.arrival_note) : undefined,
    phone: String(row.phone),
    phoneSecondary: row.phone_secondary ? String(row.phone_secondary) : undefined,
    email: row.email ? String(row.email) : undefined,
    fax: row.fax ? String(row.fax) : undefined,
    dataBoxId: row.data_box_id ? String(row.data_box_id) : undefined,
    website: row.website ? String(row.website) : undefined,
    bankAccount: row.bank_account ? String(row.bank_account) : undefined,
    preferredPaymentMethod: row.preferred_payment_method
      ? (String(row.preferred_payment_method) as Client['preferredPaymentMethod'])
      : undefined,
    dueDays: row.due_days !== null && row.due_days !== undefined ? Number(row.due_days) : undefined,
    tags: safeJsonArray<string>(row.tags_json),
    contactPersons: safeJsonArray(row.contacts_json),
    notes: row.notes ? String(row.notes) : undefined,
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapPatientRow(row: Record<string, unknown>): Patient {
  return {
    id: String(row.id),
    practiceId: String(row.practice_id),
    uid: String(row.uid),
    qrPayloadUrl: String(row.qr_payload_url),
    clientId: String(row.client_id),
    name: String(row.name),
    category: row.category as Patient['category'],
    isFoodProducing: Boolean(row.is_food_producing),
    equinePassportStatus: row.equine_passport_status as Patient['equinePassportStatus'],
    speciesCode: String(row.species_code),
    speciesName: String(row.species_name),
    latinName: row.latin_name ? String(row.latin_name) : undefined,
    familyName: row.family_name ? String(row.family_name) : undefined,
    itisTsn: row.itis_tsn ? String(row.itis_tsn) : undefined,
    breed: row.breed ? String(row.breed) : undefined,
    sex: row.sex as Patient['sex'],
    birthDate: row.birth_date ? String(row.birth_date) : undefined,
    isBirthDateApprox: Boolean(row.is_birth_date_approx),
    isGroup: Boolean(row.is_group),
    animalCount: Number(row.animal_count),
    groupOrLocationTag: row.group_or_location_tag ? String(row.group_or_location_tag) : undefined,
    externalIds: JSON.parse(String(row.external_ids_json)),
    clinicalAlerts: JSON.parse(String(row.clinical_alerts_json)),
    tags: JSON.parse(String(row.tags_json)),
    husbandryNotes: row.husbandry_notes ? String(row.husbandry_notes) : undefined,
    wildlifeOriginNote: row.wildlife_origin_note ? String(row.wildlife_origin_note) : undefined,
    wildlifeOutcome: row.wildlife_outcome ? String(row.wildlife_outcome) : undefined,
    ownerHistory: JSON.parse(String(row.owner_history_json)),
    customTabs: row.custom_tabs_json ? JSON.parse(String(row.custom_tabs_json)) : [],
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function getPracticeModules(db: DatabaseSync, practiceId: string): PracticeModuleFlags {
  const rows = db
    .prepare('SELECT module_id, enabled FROM practice_modules WHERE practice_id = ?')
    .all(practiceId) as Array<{ module_id: ModuleId; enabled: number }>;
  const flags: PracticeModuleFlags = { ...DEFAULT_MODULE_FLAGS };
  for (const r of rows) {
    flags[r.module_id] = Boolean(r.enabled);
  }
  return flags;
}

function mapPracticeRow(row: Record<string, unknown> | undefined): Practice | undefined {
  if (!row) return undefined;
  return {
    id: String(row.id),
    name: String(row.name),
    ico: row.ico ? String(row.ico) : undefined,
    dic: row.dic ? String(row.dic) : undefined,
    isVatPayer: Boolean(row.is_vat_payer),
    iban: row.iban ? String(row.iban) : undefined,
    phone: row.phone ? String(row.phone) : undefined,
    email: row.email ? String(row.email) : undefined,
    website: row.website ? String(row.website) : undefined,
    street: row.street ? String(row.street) : undefined,
    city: row.city ? String(row.city) : undefined,
    zip: row.zip ? String(row.zip) : undefined,
    country: row.country ? String(row.country) : 'Česká republika',
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
  };
}

function getPracticeSettings(db: DatabaseSync, practiceId: string): PracticeSettings {
  const row = db
    .prepare('SELECT settings_json FROM practice_settings WHERE practice_id = ?')
    .get(practiceId) as { settings_json?: string } | undefined;
  if (!row?.settings_json) {
    return {
      ...DEFAULT_PRACTICE_SETTINGS,
      communicationChannels: { ...DEFAULT_PRACTICE_SETTINGS.communicationChannels },
      crmNotifications: { ...DEFAULT_PRACTICE_SETTINGS.crmNotifications },
      kanbanStages: DEFAULT_PRACTICE_SETTINGS.kanbanStages.map((s) => ({ ...s })),
      customAttributes: DEFAULT_PRACTICE_SETTINGS.customAttributes.map((a) => ({ ...a })),
      consentGroups: DEFAULT_PRACTICE_SETTINGS.consentGroups.map((g) => ({ ...g })),
      authorizedIps: [...DEFAULT_PRACTICE_SETTINGS.authorizedIps],
    };
  }
  try {
    const parsed = JSON.parse(row.settings_json) as Partial<PracticeSettings>;
    return {
      ...DEFAULT_PRACTICE_SETTINGS,
      ...parsed,
      communicationChannels: {
        ...DEFAULT_PRACTICE_SETTINGS.communicationChannels,
        ...(parsed.communicationChannels ?? {}),
      },
      crmNotifications: {
        ...DEFAULT_PRACTICE_SETTINGS.crmNotifications,
        ...(parsed.crmNotifications ?? {}),
      },
      kanbanStages: parsed.kanbanStages ?? DEFAULT_PRACTICE_SETTINGS.kanbanStages,
      customAttributes: parsed.customAttributes ?? DEFAULT_PRACTICE_SETTINGS.customAttributes,
      consentGroups: parsed.consentGroups ?? DEFAULT_PRACTICE_SETTINGS.consentGroups,
      authorizedIps: parsed.authorizedIps ?? DEFAULT_PRACTICE_SETTINGS.authorizedIps,
    };
  } catch {
    return { ...DEFAULT_PRACTICE_SETTINGS };
  }
}

export function registerCoreRoutes(router: ApiRouter): void {
  const LOGIN_WINDOW_MS = 5 * 60 * 1000;
  const LOGIN_MAX_FAILS = 25;
  const failedLogins = new Map<string, { count: number; resetAt: number }>();

  // Health
  router.add('GET', '/api/v1/health', ({ res }) => {
    sendJson(res, 200, { ok: true, service: 'vet360-api', version: '0.1.0' });
  });

  // Auth
  router.add('POST', '/api/v1/auth/login', ({ db, req, body, res }) => {
    const payload = (body ?? {}) as { email?: string; password?: string; deviceLabel?: string };
    const email = payload.email?.trim().toLowerCase();
    const password = payload.password ?? '';
    if (!email || !password) {
      return sendJson(res, 400, { error: 'Zadejte e-mail a heslo.' });
    }

    const clientIp = req.socket?.remoteAddress || 'unknown';
    const rateKey = `${clientIp}:${email}`;
    const nowMs = Date.now();
    const existingLimit = failedLogins.get(rateKey);
    if (existingLimit && existingLimit.resetAt > nowMs && existingLimit.count >= LOGIN_MAX_FAILS) {
      const retryAfterSec = Math.max(1, Math.ceil((existingLimit.resetAt - nowMs) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return sendJson(res, 429, {
        error: `Příliš mnoho neúspěšných pokusů o přihlášení. Zkuste to znovu za ${retryAfterSec} s.`,
      });
    }

    const user = db
      .prepare('SELECT * FROM users WHERE LOWER(email) = ? AND is_active = 1')
      .get(email) as
      | {
          id: string;
          practice_id: string;
          client_id: string | null;
          email: string;
          password_hash: string;
          full_name: string;
          role: string;
        }
      | undefined;

    if (!user || !verifyPassword(password, user.password_hash)) {
      const prev = existingLimit && existingLimit.resetAt > nowMs
        ? existingLimit
        : { count: 0, resetAt: nowMs + LOGIN_WINDOW_MS };
      prev.count += 1;
      failedLogins.set(rateKey, prev);
      return sendJson(res, 401, { error: 'Neplatný e-mail nebo heslo.' });
    }

    failedLogins.delete(rateKey);

    const token = createSession(db, user, payload.deviceLabel ?? 'web');
    const modules = getPracticeModules(db, user.practice_id);
    const practiceRow = db
      .prepare('SELECT * FROM practices WHERE id = ?')
      .get(user.practice_id) as Record<string, unknown> | undefined;

    sendJson(res, 200, {
      token,
      user: {
        id: user.id,
        practiceId: user.practice_id,
        clientId: user.client_id ?? undefined,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
      },
      practice: mapPracticeRow(practiceRow),
      modules,
    });
  });

  router.add('POST', '/api/v1/auth/forgot-password', ({ body, res }) => {
    const payload = (body ?? {}) as { email?: unknown };
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!email || !email.includes('@')) {
      return sendJson(res, 400, { error: 'Zadejte prosím platný e-mail.' });
    }
    sendJson(res, 200, {
      ok: true,
      message:
        'Pokud účet s tímto e-mailem existuje, byly připraveny instrukce k obnovení hesla. Správce praxe může heslo také ihned změnit v Nastavení → Uživatelé.',
    });
  });

  router.add('GET', '/api/v1/auth/me', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    const modules = getPracticeModules(ctx.db, s.practiceId);
    const practiceRow = ctx.db
      .prepare('SELECT * FROM practices WHERE id = ?')
      .get(s.practiceId) as Record<string, unknown> | undefined;
    sendJson(ctx.res, 200, { user: s, practice: mapPracticeRow(practiceRow), modules });
  });

  router.add('POST', '/api/v1/auth/logout', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    ctx.db.prepare('DELETE FROM sessions WHERE token = ?').run(s.token);
    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('POST', '/api/v1/auth/revoke-all', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    const revoked = revokeAllUserSessions(ctx.db, s.userId);
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'session',
      entityId: s.userId,
      action: 'REVOKE_ALL_SESSIONS',
      summary: `Vzdáleně odhlášena všechna zařízení (${revoked} relací).`,
    });
    sendJson(ctx.res, 200, { ok: true, revokedCount: revoked });
  });

  // Modules & Locations
  router.add('GET', '/api/v1/modules', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    sendJson(ctx.res, 200, { modules: getPracticeModules(ctx.db, s.practiceId) });
  });

  router.add('PATCH', '/api/v1/modules', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    if (!isPracticeAdminRole(s.role)) {
      return sendJson(ctx.res, 403, { error: 'Pouze správce praxe nebo Superadmin může měnit moduly.' });
    }
    const patch = (ctx.body ?? {}) as Partial<Record<ModuleId, boolean>>;
    const now = new Date().toISOString();
    const stmt = ctx.db.prepare(
      `INSERT INTO practice_modules (practice_id, module_id, enabled, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(practice_id, module_id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`
    );
    for (const [modId, val] of Object.entries(patch)) {
      if (typeof val === 'boolean') {
        stmt.run(s.practiceId, modId, val ? 1 : 0, now);
      }
    }
    const updated = getPracticeModules(ctx.db, s.practiceId);
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'practice_modules',
      entityId: s.practiceId,
      action: 'UPDATE_MODULES',
      summary: `Upraveno nastavení modulů: ${JSON.stringify(patch)}`,
    });
    sendJson(ctx.res, 200, { modules: updated });
  });

  router.add('GET', '/api/v1/locations', (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const rows = ctx.db
      .prepare('SELECT * FROM locations WHERE practice_id = ? AND is_active = 1')
      .all(s.practiceId);
    sendJson(ctx.res, 200, { locations: rows });
  });

  router.add('POST', '/api/v1/locations', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    if (!isPracticeAdminRole(s.role)) {
      return sendJson(ctx.res, 403, { error: 'Pouze správce praxe může přidávat provozovny.' });
    }
    const b = (ctx.body ?? {}) as { name?: string; type?: string; address?: string };
    const name = b.name?.trim();
    const type = b.type?.trim() ?? '';
    if (!name || !type || type.length > 64) {
      return sendJson(ctx.res, 400, {
        error: 'Název a typ pracoviště jsou povinné.',
      });
    }
    const id = `loc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    ctx.db
      .prepare(
        `INSERT INTO locations (id, practice_id, name, type, address, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`
      )
      .run(id, s.practiceId, name, type, b.address?.trim() ?? null);
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'location',
      entityId: id,
      action: 'CREATE_LOCATION',
      summary: `Přidána provozovna / vůz: ${name} (${type}).`,
    });
    const created = ctx.db.prepare('SELECT * FROM locations WHERE id = ?').get(id);
    sendJson(ctx.res, 201, { location: created });
  });

  router.add('PATCH', '/api/v1/locations/:id', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    if (!isPracticeAdminRole(s.role)) {
      return sendJson(ctx.res, 403, { error: 'Pouze správce praxe může upravovat provozovny.' });
    }
    const existing = ctx.db
      .prepare('SELECT * FROM locations WHERE id = ? AND practice_id = ? AND is_active = 1')
      .get(ctx.params.id, s.practiceId) as { id: string; name: string; type: string; address: string | null } | undefined;
    if (!existing) {
      return sendJson(ctx.res, 404, { error: 'Provozovna nebyla nalezena.' });
    }
    const b = (ctx.body ?? {}) as { name?: string; type?: string; address?: string | null };
    const name = b.name !== undefined ? b.name.trim() : existing.name;
    const type = b.type !== undefined ? b.type.trim() : existing.type;
    if (!name || !type || type.length > 64) {
      return sendJson(ctx.res, 400, { error: 'Zadejte platný název a typ pracoviště.' });
    }
    const address = b.address !== undefined ? (b.address?.trim() || null) : existing.address;
    ctx.db
      .prepare('UPDATE locations SET name = ?, type = ?, address = ? WHERE id = ? AND practice_id = ?')
      .run(name, type, address, ctx.params.id, s.practiceId);
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'location',
      entityId: ctx.params.id,
      action: 'UPDATE_LOCATION',
      summary: `Upravena provozovna / vůz: ${name} (${type}).`,
    });
    const updated = ctx.db.prepare('SELECT * FROM locations WHERE id = ?').get(ctx.params.id);
    sendJson(ctx.res, 200, { location: updated });
  });

  router.add('DELETE', '/api/v1/locations/:id', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    if (!isPracticeAdminRole(s.role)) {
      return sendJson(ctx.res, 403, { error: 'Pouze správce praxe může mazat provozovny.' });
    }
    const existing = ctx.db
      .prepare('SELECT id, name FROM locations WHERE id = ? AND practice_id = ? AND is_active = 1')
      .get(ctx.params.id, s.practiceId) as { id: string; name: string } | undefined;
    if (!existing) {
      return sendJson(ctx.res, 404, { error: 'Provozovna nebyla nalezena.' });
    }
    const activeCount = (
      ctx.db
        .prepare('SELECT COUNT(*) AS cnt FROM locations WHERE practice_id = ? AND is_active = 1')
        .get(s.practiceId) as { cnt: number }
    ).cnt;
    if (activeCount <= 1) {
      return sendJson(ctx.res, 400, {
        error: 'Praxe musí mít alespoň jednu aktivní provozovnu nebo výjezdní vůz.',
      });
    }
    ctx.db
      .prepare('UPDATE locations SET is_active = 0 WHERE id = ? AND practice_id = ?')
      .run(ctx.params.id, s.practiceId);
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'location',
      entityId: ctx.params.id,
      action: 'DELETE_LOCATION',
      summary: `Odstraněna provozovna / vůz: ${existing.name}.`,
    });
    sendJson(ctx.res, 200, { ok: true });
  });

  // Complete Settings & Profile Suite endpoints (Brevo architecture)
  router.add('GET', '/api/v1/settings', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    const practiceRow = ctx.db
      .prepare('SELECT * FROM practices WHERE id = ?')
      .get(s.practiceId) as Record<string, unknown> | undefined;
    const userRow = ctx.db
      .prepare(
        'SELECT id, practice_id, client_id, email, full_name, role, is_active, created_at FROM users WHERE id = ?'
      )
      .get(s.userId) as Record<string, unknown> | undefined;
    const settings = getPracticeSettings(ctx.db, s.practiceId);
    const modules = getPracticeModules(ctx.db, s.practiceId);
    const locations = ctx.db
      .prepare('SELECT * FROM locations WHERE practice_id = ? AND is_active = 1 ORDER BY name')
      .all(s.practiceId);

    const isStaff = s.role !== 'client_portal';
    const users = isStaff
      ? (
          ctx.db
            .prepare(
              'SELECT id, practice_id, client_id, email, full_name, role, is_active, created_at FROM users WHERE practice_id = ? ORDER BY full_name'
            )
            .all(s.practiceId) as Record<string, unknown>[]
        ).map((u) => ({
          id: String(u.id),
          practiceId: String(u.practice_id),
          clientId: u.client_id ? String(u.client_id) : undefined,
          email: String(u.email),
          fullName: String(u.full_name),
          role: String(u.role),
          isActive: Boolean(u.is_active),
          createdAt: String(u.created_at),
        }))
      : [];

    const sessionRows = ctx.db
      .prepare(
        'SELECT token, device_label, created_at, expires_at FROM sessions WHERE user_id = ? ORDER BY created_at DESC'
      )
      .all(s.userId) as Array<{
      token: string;
      device_label: string | null;
      created_at: string;
      expires_at: string;
    }>;
    const sessions = sessionRows.map((sess) => ({
      tokenPrefix: `${sess.token.slice(0, 12)}…${sess.token.slice(-4)}`,
      deviceLabel: sess.device_label ?? 'web',
      createdAt: sess.created_at,
      expiresAt: sess.expires_at,
      isCurrent: sess.token === s.token,
    }));

    const apiKeyRows = isStaff
      ? (
          ctx.db
            .prepare(
              'SELECT id, name, key_prefix, status, created_by, created_at, last_used_at FROM api_keys WHERE practice_id = ? ORDER BY created_at DESC'
            )
            .all(s.practiceId) as Array<{
            id: string;
            name: string;
            key_prefix: string;
            status: string;
            created_by: string;
            created_at: string;
            last_used_at: string | null;
          }>
        ).map((k) => ({
          id: k.id,
          name: k.name,
          keyPrefix: k.key_prefix,
          status: k.status,
          createdBy: k.created_by,
          createdAt: k.created_at,
          lastUsedAt: k.last_used_at ?? undefined,
        }))
      : [];

    const auditRows = isStaff
      ? (
          ctx.db
            .prepare(
              'SELECT id, practice_id, actor_user_id, actor_name, entity_type, entity_id, action, summary, created_at FROM audit_logs WHERE practice_id = ? ORDER BY created_at DESC LIMIT 30'
            )
            .all(s.practiceId) as Record<string, unknown>[]
        ).map((a) => ({
          id: String(a.id),
          practiceId: String(a.practice_id),
          actorUserId: String(a.actor_user_id),
          actorName: String(a.actor_name),
          entityType: String(a.entity_type),
          entityId: String(a.entity_id),
          action: String(a.action),
          summary: String(a.summary),
          createdAt: String(a.created_at),
        }))
      : [];

    sendJson(ctx.res, 200, {
      practice: mapPracticeRow(practiceRow),
      user: userRow
        ? {
            id: String(userRow.id),
            practiceId: String(userRow.practice_id),
            clientId: userRow.client_id ? String(userRow.client_id) : undefined,
            email: String(userRow.email),
            fullName: String(userRow.full_name),
            role: String(userRow.role),
            isActive: Boolean(userRow.is_active),
            createdAt: String(userRow.created_at),
          }
        : undefined,
      settings,
      modules,
      locations,
      users,
      sessions,
      apiKeys: apiKeyRows,
      auditLogs: auditRows,
    });
  });

  router.add('PATCH', '/api/v1/settings/profile', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    const b = (ctx.body ?? {}) as {
      fullName?: string;
      email?: string;
      practice?: Partial<Practice>;
    };

    const nextName = b.fullName?.trim();
    const nextEmail = b.email?.trim().toLowerCase();
    if (nextEmail) {
      const conflict = ctx.db
        .prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?')
        .get(nextEmail, s.userId);
      if (conflict) {
        return sendJson(ctx.res, 409, { error: 'Tento e-mail již používá jiný účet.' });
      }
    }

    if (nextName || nextEmail) {
      const current = ctx.db
        .prepare('SELECT full_name, email FROM users WHERE id = ?')
        .get(s.userId) as { full_name: string; email: string };
      ctx.db
        .prepare('UPDATE users SET full_name = ?, email = ? WHERE id = ?')
        .run(nextName || current.full_name, nextEmail || current.email, s.userId);
    }

    if (b.practice && isPracticeAdminRole(s.role)) {
      const p = b.practice;
      const currentP = ctx.db
        .prepare('SELECT * FROM practices WHERE id = ?')
        .get(s.practiceId) as Record<string, unknown>;
      ctx.db
        .prepare(
          `UPDATE practices
           SET name = ?, ico = ?, dic = ?, is_vat_payer = ?, iban = ?, phone = ?, email = ?,
               website = ?, street = ?, city = ?, zip = ?, country = ?
           WHERE id = ?`
        )
        .run(
          p.name?.trim() || String(currentP.name),
          p.ico !== undefined ? p.ico.trim() || null : (currentP.ico as string | null) ?? null,
          p.dic !== undefined ? p.dic.trim() || null : (currentP.dic as string | null) ?? null,
          p.isVatPayer !== undefined ? (p.isVatPayer ? 1 : 0) : Number(currentP.is_vat_payer),
          p.iban !== undefined ? p.iban.trim() || null : (currentP.iban as string | null) ?? null,
          p.phone !== undefined ? p.phone.trim() || null : (currentP.phone as string | null) ?? null,
          p.email !== undefined ? p.email.trim() || null : (currentP.email as string | null) ?? null,
          p.website !== undefined ? p.website.trim() || null : (currentP.website as string | null) ?? null,
          p.street !== undefined ? p.street.trim() || null : (currentP.street as string | null) ?? null,
          p.city !== undefined ? p.city.trim() || null : (currentP.city as string | null) ?? null,
          p.zip !== undefined ? p.zip.trim() || null : (currentP.zip as string | null) ?? null,
          p.country !== undefined
            ? p.country.trim() || 'Česká republika'
            : (currentP.country as string | null) ?? 'Česká republika',
          s.practiceId
        );
    }

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: nextName || s.fullName,
      entityType: 'profile',
      entityId: s.userId,
      action: 'UPDATE_PROFILE',
      summary: 'Aktualizován profil uživatele a údaje praxe.',
    });

    const userRow = ctx.db
      .prepare(
        'SELECT id, practice_id, client_id, email, full_name, role, is_active, created_at FROM users WHERE id = ?'
      )
      .get(s.userId) as Record<string, unknown>;
    const practiceRow = ctx.db
      .prepare('SELECT * FROM practices WHERE id = ?')
      .get(s.practiceId) as Record<string, unknown>;

    sendJson(ctx.res, 200, {
      user: {
        id: String(userRow.id),
        practiceId: String(userRow.practice_id),
        clientId: userRow.client_id ? String(userRow.client_id) : undefined,
        email: String(userRow.email),
        fullName: String(userRow.full_name),
        role: String(userRow.role),
        isActive: Boolean(userRow.is_active),
        createdAt: String(userRow.created_at),
      },
      practice: mapPracticeRow(practiceRow),
    });
  });

  router.add('PATCH', '/api/v1/settings/preferences', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    const patch = (ctx.body ?? {}) as Partial<PracticeSettings>;
    const current = getPracticeSettings(ctx.db, s.practiceId);
    const merged: PracticeSettings = {
      ...current,
      ...patch,
      communicationChannels: {
        ...current.communicationChannels,
        ...(patch.communicationChannels ?? {}),
      },
      crmNotifications: {
        ...current.crmNotifications,
        ...(patch.crmNotifications ?? {}),
      },
      kanbanStages: patch.kanbanStages ?? current.kanbanStages,
      customAttributes: patch.customAttributes ?? current.customAttributes,
      consentGroups: patch.consentGroups ?? current.consentGroups,
      authorizedIps: patch.authorizedIps ?? current.authorizedIps,
    };
    const now = new Date().toISOString();
    ctx.db
      .prepare(
        `INSERT INTO practice_settings (practice_id, settings_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(practice_id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at`
      )
      .run(s.practiceId, JSON.stringify(merged), now);

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'practice_settings',
      entityId: s.practiceId,
      action: 'UPDATE_SETTINGS',
      summary: 'Aktualizováno nastavení praxe a předvoleb.',
    });

    sendJson(ctx.res, 200, { settings: merged });
  });

  router.add('POST', '/api/v1/auth/change-password', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    const b = (ctx.body ?? {}) as { currentPassword?: string; newPassword?: string };
    const currentPassword = b.currentPassword ?? '';
    const newPassword = b.newPassword ?? '';
    if (newPassword.length < 8) {
      return sendJson(ctx.res, 400, { error: 'Nové heslo musí mít alespoň 8 znaků.' });
    }
    const row = ctx.db
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .get(s.userId) as { password_hash: string } | undefined;
    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      return sendJson(ctx.res, 400, { error: 'Současné heslo není správné.' });
    }
    ctx.db
      .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .run(hashPassword(newPassword), s.userId);
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'user',
      entityId: s.userId,
      action: 'CHANGE_PASSWORD',
      summary: 'Uživatel změnil své přihlašovací heslo.',
    });
    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('POST', '/api/v1/settings/api-keys', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    if (!isPracticeAdminRole(s.role)) {
      return sendJson(ctx.res, 403, { error: 'Pouze správce praxe může vytvářet API klíče.' });
    }
    const b = (ctx.body ?? {}) as { name?: string };
    const name = b.name?.trim();
    if (!name) {
      return sendJson(ctx.res, 400, { error: 'Zadejte název API klíče.' });
    }
    const rawSecret = `vet360_live_${crypto.randomBytes(20).toString('hex')}`;
    const keyPrefix = `vet360_live_…${rawSecret.slice(-4)}`;
    const keyHash = crypto.createHash('sha256').update(rawSecret).digest('hex');
    const id = `key_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();

    ctx.db
      .prepare(
        `INSERT INTO api_keys (id, practice_id, name, key_prefix, key_hash, status, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`
      )
      .run(id, s.practiceId, name, keyPrefix, keyHash, s.fullName, now);

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'api_key',
      entityId: id,
      action: 'CREATE_API_KEY',
      summary: `Vygenerován nový API klíč „${name}“.`,
    });

    sendJson(ctx.res, 201, {
      apiKey: {
        id,
        name,
        keyPrefix,
        status: 'active',
        createdBy: s.fullName,
        createdAt: now,
      },
      secretValue: rawSecret,
    });
  });

  router.add('DELETE', '/api/v1/settings/api-keys/:id', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    if (!isPracticeAdminRole(s.role)) {
      return sendJson(ctx.res, 403, { error: 'Pouze správce praxe může rušit API klíče.' });
    }
    const result = ctx.db
      .prepare("UPDATE api_keys SET status = 'revoked' WHERE id = ? AND practice_id = ?")
      .run(ctx.params.id, s.practiceId);
    if (result.changes === 0) {
      return sendJson(ctx.res, 404, { error: 'API klíč nenalezen.' });
    }
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'api_key',
      entityId: ctx.params.id,
      action: 'REVOKE_API_KEY',
      summary: 'API klíč byl zneplatněn.',
    });
    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('POST', '/api/v1/settings/users', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    if (!isPracticeAdminRole(s.role)) {
      return sendJson(ctx.res, 403, { error: 'Pouze správce praxe může přidávat uživatele.' });
    }
    const b = (ctx.body ?? {}) as {
      fullName?: string;
      email?: string;
      role?: string;
      password?: string;
    };
    const fullName = b.fullName?.trim();
    const email = b.email?.trim().toLowerCase();
    const role = b.role?.trim() ?? '';
    const password = b.password ?? '';
    if (
      !fullName ||
      !email ||
      !['practice_admin', 'vet_doctor', 'vet_admin', 'assistant', 'accountant_readonly'].includes(role)
    ) {
      return sendJson(ctx.res, 400, {
        error: 'Jméno, e-mail a platná role jsou povinné.',
      });
    }
    if (password.length < 8) {
      return sendJson(ctx.res, 400, { error: 'Heslo nového uživatele musí mít alespoň 8 znaků.' });
    }
    const exists = ctx.db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
    if (exists) {
      return sendJson(ctx.res, 409, { error: 'Uživatel s tímto e-mailem již existuje.' });
    }
    const id = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    ctx.db
      .prepare(
        `INSERT INTO users (id, practice_id, email, password_hash, full_name, role, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(id, s.practiceId, email, hashPassword(password), fullName, role, now);

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'user',
      entityId: id,
      action: 'CREATE_USER',
      summary: `Přidán nový člen týmu: ${fullName} (${role}).`,
    });

    sendJson(ctx.res, 201, {
      user: {
        id,
        practiceId: s.practiceId,
        email,
        fullName,
        role,
        isActive: true,
        createdAt: now,
      },
    });
  });

  router.add('DELETE', '/api/v1/settings/users/:id', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    if (!isPracticeAdminRole(s.role)) {
      return sendJson(ctx.res, 403, { error: 'Pouze správce praxe může deaktivovat uživatele.' });
    }
    if (ctx.params.id === s.userId) {
      return sendJson(ctx.res, 400, { error: 'Nemůžete deaktivovat vlastní přihlášený účet.' });
    }
    const target = ctx.db
      .prepare('SELECT id, full_name FROM users WHERE id = ? AND practice_id = ?')
      .get(ctx.params.id, s.practiceId) as { id: string; full_name: string } | undefined;
    if (!target) {
      return sendJson(ctx.res, 404, { error: 'Uživatel nebyl nalezen.' });
    }
    ctx.db.prepare('UPDATE users SET is_active = 0 WHERE id = ? AND practice_id = ?').run(ctx.params.id, s.practiceId);
    ctx.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(ctx.params.id);
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'user',
      entityId: ctx.params.id,
      action: 'DEACTIVATE_USER',
      summary: `Deaktivován uživatel: ${target.full_name}.`,
    });
    sendJson(ctx.res, 200, { ok: true });
  });

  // Clients
  router.add('GET', '/api/v1/clients', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    if (s.role === 'client_portal') {
      const row = ctx.db
        .prepare('SELECT * FROM clients WHERE practice_id = ? AND id = ? AND is_active = 1')
        .get(s.practiceId, s.clientId ?? '') as Record<string, unknown> | undefined;
      return sendJson(ctx.res, 200, { clients: row ? [mapClientRow(row)] : [] });
    }
    const rows = ctx.db
      .prepare('SELECT * FROM clients WHERE practice_id = ? AND is_active = 1 ORDER BY display_name')
      .all(s.practiceId) as Record<string, unknown>[];
    sendJson(ctx.res, 200, { clients: rows.map(mapClientRow) });
  });

  router.add('POST', '/api/v1/clients', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const b = (ctx.body ?? {}) as Partial<Client>;
    if (!b.displayName?.trim() || !b.phone?.trim()) {
      return sendJson(resOr400(ctx.res), 400, { error: 'Jméno/název klienta a telefon jsou povinné.' });
    }
    const id = `cli_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    const billing = b.billingAddress ?? { street: '', city: '', zip: '', country: 'CZ' };
    const cleanContacts = sanitizeContactPersons(b.contactPersons);
    const cleanTags = Array.isArray(b.tags)
      ? Array.from(new Set(b.tags.map((t) => String(t).trim()).filter(Boolean)))
      : [];

    ctx.db
      .prepare(
        `INSERT INTO clients (
           id, practice_id, type, display_name, ico, dic, farm_number,
           billing_address_json, field_address_json, gps_lat, gps_lng, arrival_note,
           phone, phone_secondary, email, fax, data_box_id, website,
           bank_account, preferred_payment_method, due_days, tags_json, contacts_json,
           notes, is_active, created_at, updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(
        id,
        s.practiceId,
        b.type ?? 'person',
        b.displayName.trim(),
        cleanOptStr(b.ico),
        cleanOptStr(b.dic),
        cleanOptStr(b.farmNumber),
        JSON.stringify(billing),
        b.fieldAddress ? JSON.stringify(b.fieldAddress) : null,
        b.gpsLat ?? null,
        b.gpsLng ?? null,
        cleanOptStr(b.arrivalNote),
        b.phone.trim(),
        cleanOptStr(b.phoneSecondary),
        cleanOptStr(b.email),
        cleanOptStr(b.fax),
        cleanOptStr(b.dataBoxId),
        cleanOptStr(b.website),
        cleanOptStr(b.bankAccount),
        b.preferredPaymentMethod ?? null,
        b.dueDays !== undefined && b.dueDays !== null ? Number(b.dueDays) : null,
        JSON.stringify(cleanTags),
        JSON.stringify(cleanContacts),
        cleanOptStr(b.notes),
        now,
        now
      );

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'client',
      entityId: id,
      action: 'CREATE_CLIENT',
      summary: `Založen klient ${b.displayName.trim()}`,
    });

    const created = ctx.db.prepare('SELECT * FROM clients WHERE id = ?').get(id) as Record<string, unknown>;
    sendJson(ctx.res, 201, { client: mapClientRow(created) });
  });

  router.add('PATCH', '/api/v1/clients/:id', (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const existing = ctx.db
      .prepare('SELECT * FROM clients WHERE id = ? AND practice_id = ?')
      .get(ctx.params.id, s.practiceId) as Record<string, unknown> | undefined;
    if (!existing) {
      return sendJson(ctx.res, 404, { error: 'Klient nebyl nalezen.' });
    }

    const b = (ctx.body ?? {}) as Partial<Client> & {
      ico?: string | null;
      dic?: string | null;
      farmNumber?: string | null;
      fieldAddress?: Client['fieldAddress'] | null;
      gpsLat?: number | null;
      gpsLng?: number | null;
      arrivalNote?: string | null;
      phoneSecondary?: string | null;
      email?: string | null;
      fax?: string | null;
      dataBoxId?: string | null;
      website?: string | null;
      bankAccount?: string | null;
      preferredPaymentMethod?: Client['preferredPaymentMethod'] | null;
      dueDays?: number | null;
      notes?: string | null;
    };

    const nextType = b.type ?? (existing.type as Client['type']);
    const nextDisplayName =
      typeof b.displayName === 'string' && b.displayName.trim()
        ? b.displayName.trim()
        : String(existing.display_name);
    const nextIco = cleanOptStr(b.ico, existing.ico);
    const nextDic = cleanOptStr(b.dic, existing.dic);
    const nextFarm = cleanOptStr(b.farmNumber, existing.farm_number);
    const nextBillingJson =
      b.billingAddress !== undefined
        ? JSON.stringify(b.billingAddress)
        : String(existing.billing_address_json);
    const nextFieldJson: string | null =
      b.fieldAddress !== undefined
        ? b.fieldAddress
          ? JSON.stringify(b.fieldAddress)
          : null
        : existing.field_address_json
          ? String(existing.field_address_json)
          : null;
    const nextGpsLat =
      b.gpsLat !== undefined
        ? b.gpsLat
        : existing.gps_lat !== null && existing.gps_lat !== undefined
          ? Number(existing.gps_lat)
          : null;
    const nextGpsLng =
      b.gpsLng !== undefined
        ? b.gpsLng
        : existing.gps_lng !== null && existing.gps_lng !== undefined
          ? Number(existing.gps_lng)
          : null;
    const nextArrival = cleanOptStr(b.arrivalNote, existing.arrival_note);
    const nextPhone =
      typeof b.phone === 'string' && b.phone.trim() ? b.phone.trim() : String(existing.phone);
    const nextPhoneSecondary = cleanOptStr(b.phoneSecondary, existing.phone_secondary);
    const nextEmail = cleanOptStr(b.email, existing.email);
    const nextFax = cleanOptStr(b.fax, existing.fax);
    const nextDataBox = cleanOptStr(b.dataBoxId, existing.data_box_id);
    const nextWebsite = cleanOptStr(b.website, existing.website);
    const nextBank = cleanOptStr(b.bankAccount, existing.bank_account);
    const nextPayMethod =
      b.preferredPaymentMethod !== undefined
        ? b.preferredPaymentMethod || null
        : existing.preferred_payment_method
          ? String(existing.preferred_payment_method)
          : null;
    const nextDueDays =
      b.dueDays !== undefined
        ? b.dueDays
        : existing.due_days !== null && existing.due_days !== undefined
          ? Number(existing.due_days)
          : null;
    const nextTagsJson =
      b.tags !== undefined
        ? JSON.stringify(
            Array.from(new Set(b.tags.map((t) => String(t).trim()).filter(Boolean)))
          )
        : String(existing.tags_json ?? '[]');
    const nextContactsJson =
      b.contactPersons !== undefined
        ? JSON.stringify(sanitizeContactPersons(b.contactPersons))
        : String(existing.contacts_json ?? '[]');
    const nextNotes = cleanOptStr(b.notes, existing.notes);
    const now = new Date().toISOString();

    ctx.db
      .prepare(
        `UPDATE clients
         SET type = ?, display_name = ?, ico = ?, dic = ?, farm_number = ?,
             billing_address_json = ?, field_address_json = ?, gps_lat = ?, gps_lng = ?,
             arrival_note = ?, phone = ?, phone_secondary = ?, email = ?, fax = ?,
             data_box_id = ?, website = ?, bank_account = ?, preferred_payment_method = ?,
             due_days = ?, tags_json = ?, contacts_json = ?, notes = ?, updated_at = ?
         WHERE id = ? AND practice_id = ?`
      )
      .run(
        nextType,
        nextDisplayName,
        nextIco,
        nextDic,
        nextFarm,
        nextBillingJson,
        nextFieldJson,
        nextGpsLat,
        nextGpsLng,
        nextArrival,
        nextPhone,
        nextPhoneSecondary,
        nextEmail,
        nextFax,
        nextDataBox,
        nextWebsite,
        nextBank,
        nextPayMethod,
        nextDueDays,
        nextTagsJson,
        nextContactsJson,
        nextNotes,
        now,
        ctx.params.id,
        s.practiceId
      );

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'client',
      entityId: ctx.params.id,
      action: 'UPDATE_CLIENT',
      summary: `Upravena karta klienta ${nextDisplayName}`,
    });

    const updated = ctx.db
      .prepare('SELECT * FROM clients WHERE id = ? AND practice_id = ?')
      .get(ctx.params.id, s.practiceId) as Record<string, unknown>;
    sendJson(ctx.res, 200, { client: mapClientRow(updated) });
  });

  // ARES 2 lookup (real Czech Ministry of Finance endpoint with safe offline fallback)
  router.add('GET', '/api/v1/ares/:ico', async (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const ico = (ctx.params.ico ?? '').replace(/\D/g, '');
    if (ico.length !== 8) {
      return sendJson(ctx.res, 400, { error: 'IČO musí mít přesně 8 číslic.' });
    }
    try {
      const resp = await fetch(
        `https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/${ico}`,
        { signal: AbortSignal.timeout(4000) }
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          obchodniJmeno?: string;
          dic?: string;
          sidlo?: { nazevUlice?: string; cisloDomovni?: number; nazevObce?: string; psc?: number };
        };
        return sendJson(ctx.res, 200, {
          source: 'ares2-live',
          ico,
          displayName: data.obchodniJmeno ?? '',
          dic: data.dic,
          address: {
            street: [data.sidlo?.nazevUlice, data.sidlo?.cisloDomovni].filter(Boolean).join(' '),
            city: data.sidlo?.nazevObce ?? '',
            zip: data.sidlo?.psc ? String(data.sidlo.psc) : '',
            country: 'CZ',
          },
        });
      }
    } catch {
      // Fallback when offline
    }
    sendJson(ctx.res, 200, {
      source: 'offline-fallback',
      ico,
      displayName: `Subjekt IČO ${ico} (doplnit ručně – offline)`,
      address: { street: '', city: '', zip: '', country: 'CZ' },
    });
  });

  // Patients
  router.add('GET', '/api/v1/patients', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    const q = (ctx.query.get('q') ?? '').trim().toLowerCase();
    let rows: Record<string, unknown>[];
    if (s.role === 'client_portal') {
      rows = ctx.db
        .prepare('SELECT * FROM patients WHERE practice_id = ? AND client_id = ? AND is_active = 1 ORDER BY name')
        .all(s.practiceId, s.clientId ?? '') as Record<string, unknown>[];
    } else {
      rows = ctx.db
        .prepare('SELECT * FROM patients WHERE practice_id = ? AND is_active = 1 ORDER BY name')
        .all(s.practiceId) as Record<string, unknown>[];
    }
    let patients = rows.map(mapPatientRow);
    if (q) {
      patients = patients.filter((p) =>
        [p.uid, p.name, p.speciesName, p.latinName ?? '', JSON.stringify(p.externalIds)]
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
    }
    sendJson(ctx.res, 200, { patients });
  });

  router.add('GET', '/api/v1/patients/by-uid/:uid', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    const row = ctx.db
      .prepare('SELECT * FROM patients WHERE practice_id = ? AND uid = ?')
      .get(s.practiceId, ctx.params.uid) as Record<string, unknown> | undefined;
    if (!row) return sendJson(ctx.res, 404, { error: 'Pacient s tímto UID nebyl nalezen.' });
    const patient = mapPatientRow(row);
    if (s.role === 'client_portal' && patient.clientId !== s.clientId) {
      return sendJson(ctx.res, 403, { error: 'Přístup k cizímu zvířeti je zakázán.' });
    }
    sendJson(ctx.res, 200, { patient });
  });

  router.add('POST', '/api/v1/patients', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    const b = (ctx.body ?? {}) as Partial<Patient>;
    const effectiveClientId = s.role === 'client_portal' ? s.clientId : b.clientId;
    if (!effectiveClientId || !b.name?.trim() || !b.speciesCode || !b.speciesName) {
      return sendJson(ctx.res, 400, { error: 'Chybí majitel, jméno nebo druh zvířete.' });
    }

    const clientRow = ctx.db
      .prepare('SELECT id, display_name FROM clients WHERE id = ? AND practice_id = ?')
      .get(effectiveClientId, s.practiceId) as { id: string; display_name: string } | undefined;
    if (!clientRow) {
      return sendJson(ctx.res, 404, { error: 'Majitel v této praxi neexistuje.' });
    }

    const countRow = ctx.db
      .prepare('SELECT COUNT(*) AS cnt FROM patients WHERE practice_id = ?')
      .get(s.practiceId) as { cnt: number };

    const seq = countRow.cnt + 1;
    const year = new Date().getUTCFullYear();
    const uid = buildPatientUid(b.speciesCode, year, seq);
    const qrPayloadUrl = buildPatientQrUrl('https://vet360.cz', uid);
    const id = `pat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();

    ctx.db
      .prepare(
        `INSERT INTO patients
         (id, practice_id, uid, qr_payload_url, client_id, name, category, is_food_producing, equine_passport_status, species_code, species_name, latin_name, family_name, itis_tsn, breed, sex, birth_date, is_birth_date_approx, is_group, animal_count, group_or_location_tag, external_ids_json, clinical_alerts_json, tags_json, husbandry_notes, wildlife_origin_note, wildlife_outcome, owner_history_json, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(
        id,
        s.practiceId,
        uid,
        qrPayloadUrl,
        effectiveClientId,
        b.name.trim(),
        b.category ?? 'COMPANION',
        b.isFoodProducing ? 1 : 0,
        b.equinePassportStatus ?? 'NOT_APPLICABLE',
        b.speciesCode.toUpperCase(),
        b.speciesName,
        b.latinName ?? null,
        b.familyName ?? null,
        b.itisTsn ?? null,
        b.breed ?? null,
        b.sex ?? 'UNKNOWN',
        b.birthDate ?? null,
        b.isBirthDateApprox ? 1 : 0,
        b.isGroup ? 1 : 0,
        b.animalCount ?? 1,
        b.groupOrLocationTag ?? null,
        JSON.stringify(b.externalIds ?? []),
        JSON.stringify(b.clinicalAlerts ?? []),
        JSON.stringify(b.tags ?? []),
        b.husbandryNotes ?? null,
        b.wildlifeOriginNote ?? null,
        b.wildlifeOutcome ?? null,
        JSON.stringify([{ clientId: effectiveClientId, clientName: clientRow.display_name, fromDate: now.slice(0, 10) }]),
        now,
        now
      );

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'patient',
      entityId: id,
      action: s.role === 'client_portal' ? 'CLIENT_PREFILL_PATIENT' : 'CREATE_PATIENT',
      summary: `Založen pacient ${b.name.trim()} (${uid})`,
    });

    const created = ctx.db.prepare('SELECT * FROM patients WHERE id = ?').get(id) as Record<string, unknown>;
    sendJson(ctx.res, 201, { patient: mapPatientRow(created) });
  });

  router.add('PATCH', '/api/v1/patients/:id', (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const existing = ctx.db
      .prepare('SELECT * FROM patients WHERE id = ? AND practice_id = ?')
      .get(ctx.params.id, s.practiceId) as Record<string, unknown> | undefined;
    if (!existing) {
      return sendJson(ctx.res, 404, { error: 'Pacient nebyl nalezen.' });
    }

    const b = (ctx.body ?? {}) as Partial<{
      husbandryNotes: string | null;
      wildlifeOriginNote: string | null;
      clinicalAlerts: ClinicalAlert[];
      customTabs: PatientCustomTab[];
      breed: string | null;
      name: string;
    }>;

    const nextName =
      typeof b.name === 'string' && b.name.trim() ? b.name.trim() : String(existing.name);
    const nextBreed: string | null =
      b.breed !== undefined
        ? b.breed && b.breed.trim()
          ? b.breed.trim()
          : null
        : existing.breed
          ? String(existing.breed)
          : null;
    const nextHusbandry: string | null =
      b.husbandryNotes !== undefined
        ? b.husbandryNotes && b.husbandryNotes.trim()
          ? b.husbandryNotes.trim()
          : null
        : existing.husbandry_notes
          ? String(existing.husbandry_notes)
          : null;
    const nextWildlifeNote: string | null =
      b.wildlifeOriginNote !== undefined
        ? b.wildlifeOriginNote && b.wildlifeOriginNote.trim()
          ? b.wildlifeOriginNote.trim()
          : null
        : existing.wildlife_origin_note
          ? String(existing.wildlife_origin_note)
          : null;
    const nextAlertsJson = Array.isArray(b.clinicalAlerts)
      ? JSON.stringify(b.clinicalAlerts)
      : String(existing.clinical_alerts_json);
    const nextCustomTabsJson = Array.isArray(b.customTabs)
      ? JSON.stringify(b.customTabs)
      : String(existing.custom_tabs_json ?? '[]');
    const now = new Date().toISOString();

    ctx.db
      .prepare(
        `UPDATE patients
         SET name = ?, breed = ?, husbandry_notes = ?, wildlife_origin_note = ?, clinical_alerts_json = ?, custom_tabs_json = ?, updated_at = ?
         WHERE id = ? AND practice_id = ?`
      )
      .run(
        nextName,
        nextBreed ?? null,
        nextHusbandry ?? null,
        nextWildlifeNote ?? null,
        nextAlertsJson,
        nextCustomTabsJson,
        now,
        ctx.params.id,
        s.practiceId
      );

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'patient',
      entityId: ctx.params.id,
      action: 'UPDATE_PATIENT',
      summary: `Upravena karta pacienta ${nextName} (${String(existing.uid)})`,
    });

    const updated = ctx.db
      .prepare('SELECT * FROM patients WHERE id = ? AND practice_id = ?')
      .get(ctx.params.id, s.practiceId) as Record<string, unknown>;
    sendJson(ctx.res, 200, { patient: mapPatientRow(updated) });
  });

  // Catalog CRUD, Purchase/Sale Price History, Excel/PDF Import & USKVBL search
  const VALID_CATALOG_TYPES = new Set<CatalogItemType>([
    'VISIT_FEE',
    'PROCEDURE',
    'MEDICATION',
    'MATERIAL',
    'OTHER',
  ]);
  const VALID_VAT_RATES = new Set<number>([0, 12, 21]);

  const mapCatalogPriceRow = (r: Record<string, unknown>): CatalogPriceHistoryEntry => ({
    id: String(r.id),
    practiceId: String(r.practice_id),
    catalogItemId: String(r.catalog_item_id),
    priceKind: (String(r.price_kind) === 'sale' ? 'sale' : 'purchase') as CatalogPriceKind,
    effectiveDate: String(r.effective_date),
    unitPriceNet: Number(r.unit_price_net),
    quantity: r.quantity !== null && r.quantity !== undefined ? Number(r.quantity) : undefined,
    supplierName: r.supplier_name ? String(r.supplier_name) : undefined,
    documentRef: r.document_ref ? String(r.document_ref) : undefined,
    batchNumber: r.batch_number ? String(r.batch_number) : undefined,
    note: r.note ? String(r.note) : undefined,
    createdAt: String(r.created_at),
  });

  const buildCatalogItems = (
    db: DatabaseSync,
    practiceId: string,
    rawRows: Array<Record<string, unknown>>,
    asOfDate: string
  ): CatalogItem[] => {
    const histRows = db
      .prepare(
        `SELECT * FROM catalog_price_history
         WHERE practice_id = ?
         ORDER BY effective_date DESC, created_at DESC`
      )
      .all(practiceId) as Array<Record<string, unknown>>;

    const histByItem = new Map<string, CatalogPriceHistoryEntry[]>();
    for (const hr of histRows) {
      const entry = mapCatalogPriceRow(hr);
      const arr = histByItem.get(entry.catalogItemId) ?? [];
      arr.push(entry);
      histByItem.set(entry.catalogItemId, arr);
    }

    const prepById = db.prepare('SELECT * FROM uskvbl_preparations WHERE preparation_id = ? LIMIT 1');
    const prepByReg = db.prepare('SELECT * FROM uskvbl_preparations WHERE registration_number = ? LIMIT 1');
    const prepByName = db.prepare(
      `SELECT * FROM uskvbl_preparations
       WHERE LOWER(name) LIKE ?
       ORDER BY CASE WHEN LOWER(name) = ? THEN 0 WHEN LOWER(name) LIKE ? THEN 1 ELSE 2 END, LENGTH(name) ASC
       LIMIT 1`
    );
    const prepCache = new Map<string, Record<string, unknown> | null>();

    const resolveUskvblForRow = (r: Record<string, unknown>): Record<string, unknown> | null => {
      if (String(r.item_type) !== 'MEDICATION') return null;
      const cacheKey = `${String(r.uskvbl_preparation_id ?? '')}|${String(r.uskvbl_registration_number ?? '')}|${String(r.name ?? '')}`;
      if (prepCache.has(cacheKey)) return prepCache.get(cacheKey) ?? null;

      let found: Record<string, unknown> | undefined;
      const prepId = r.uskvbl_preparation_id ? String(r.uskvbl_preparation_id).trim() : '';
      if (prepId) {
        found = prepById.get(prepId) as Record<string, unknown> | undefined;
      }
      const regNo = r.uskvbl_registration_number ? String(r.uskvbl_registration_number).trim() : '';
      if (!found && regNo) {
        found = prepByReg.get(regNo) as Record<string, unknown> | undefined;
        if (!found && regNo.startsWith('EU/')) {
          const baseReg = regNo.split('/').slice(0, 4).join('/');
          if (baseReg) found = prepByReg.get(baseReg) as Record<string, unknown> | undefined;
        }
      }
      const rawName = String(r.name ?? '').trim();
      if (!found && rawName.length >= 4) {
        const cleanWords = rawName.replace(/\([^)]*\)/g, ' ').trim().split(/\s+/).filter(Boolean);
        const firstTwo = cleanWords.slice(0, 2).join(' ').toLowerCase();
        const firstOne = (cleanWords[0] ?? '').toLowerCase();
        if (firstTwo.length >= 4) {
          found = prepByName.get(`%${firstTwo}%`, firstTwo, `${firstTwo}%`) as Record<string, unknown> | undefined;
        }
        if (!found && firstOne.length >= 4 && !['tablety', 'tableta', 'roztok', 'suspenze', 'antiparazitni', 'antiparazitní'].includes(firstOne)) {
          found = prepByName.get(`%${firstOne}%`, firstOne, `${firstOne}%`) as Record<string, unknown> | undefined;
        }
      }

      const result = found ?? null;
      prepCache.set(cacheKey, result);
      return result;
    };

    return rawRows.map((r) => {
      const id = String(r.id);
      const unitPriceNet = Number(r.unit_price_net);
      const purchasePriceNet =
        r.purchase_price_net !== null && r.purchase_price_net !== undefined
          ? Number(r.purchase_price_net)
          : undefined;
      const pricingMode = (
        r.pricing_mode === 'markup_pct' ? 'markup_pct' : 'fixed'
      ) as CatalogPricingMode;
      const marginPct =
        r.margin_pct !== null && r.margin_pct !== undefined ? Number(r.margin_pct) : undefined;
      const history = histByItem.get(id) ?? [];

      const effSaleEntry = resolvePriceAtDate(history, 'sale', asOfDate);
      const effPurchEntry = resolvePriceAtDate(history, 'purchase', asOfDate);
      const weightedAvgPurchaseNet =
        computeWeightedAvgPurchasePrice(history, asOfDate) ?? purchasePriceNet;

      const matchedPrep = resolveUskvblForRow(r);
      const prepSpecies = matchedPrep ? safeJsonArray<string>(matchedPrep.target_species_json) : undefined;
      const prepSubstances = matchedPrep ? safeJsonArray<string>(matchedPrep.substances_json) : undefined;
      const prepAtc = matchedPrep ? safeJsonArray<string>(matchedPrep.atc_json) : undefined;
      const prepSpcUrl = matchedPrep
        ? buildUskvblSpcUrl(
            matchedPrep.spc_id ? String(matchedPrep.spc_id) : undefined,
            matchedPrep.spc_extension ? String(matchedPrep.spc_extension) : undefined
          )
        : undefined;

      return {
        id,
        practiceId: String(r.practice_id),
        code: String(r.code),
        name: String(r.name),
        itemType: String(r.item_type) as CatalogItemType,
        unit: String(r.unit),
        unitPriceNet,
        vatRate: (VALID_VAT_RATES.has(Number(r.vat_rate)) ? Number(r.vat_rate) : 21) as 0 | 12 | 21,
        purchasePriceNet,
        pricingMode,
        marginPct,
        supplierName: r.supplier_name ? String(r.supplier_name) : undefined,
        notes: r.notes ? String(r.notes) : undefined,
        effectiveSalePriceNet: effSaleEntry ? effSaleEntry.unitPriceNet : unitPriceNet,
        effectivePurchasePriceNet: effPurchEntry
          ? effPurchEntry.unitPriceNet
          : purchasePriceNet,
        weightedAvgPurchaseNet,
        priceHistoryCount: history.length,
        uskvblPreparationId: r.uskvbl_preparation_id
          ? String(r.uskvbl_preparation_id)
          : matchedPrep
            ? String(matchedPrep.preparation_id)
            : undefined,
        uskvblRegistrationNumber: r.uskvbl_registration_number
          ? String(r.uskvbl_registration_number)
          : matchedPrep?.registration_number
            ? String(matchedPrep.registration_number)
            : undefined,
        issueClassName: r.issue_class_name ? String(r.issue_class_name) : undefined,
        dispensingMode: r.dispensing_mode
          ? (String(r.dispensing_mode) as CatalogItem['dispensingMode'])
          : undefined,
        activeSubstance: r.active_substance
          ? String(r.active_substance)
          : prepSubstances && prepSubstances.length > 0
            ? prepSubstances.join(', ')
            : undefined,
        atcVet: r.atc_vet
          ? String(r.atc_vet)
          : prepAtc && prepAtc.length > 0
            ? prepAtc[0]
            : undefined,
        targetSpecies: prepSpecies,
        substances: prepSubstances,
        uskvblHolderName: matchedPrep?.holder_name ? String(matchedPrep.holder_name) : undefined,
        uskvblSpcUrl: prepSpcUrl,
        uskvblSpcExtension: matchedPrep?.spc_extension ? String(matchedPrep.spc_extension) : undefined,
        uskvblCancelledInfo: matchedPrep?.cancelled_info ? String(matchedPrep.cancelled_info) : undefined,
        isActive: Boolean(r.is_active),
        updatedAt: String(r.updated_at),
      };
    });
  };

  const getSingleCatalogItem = (
    db: DatabaseSync,
    practiceId: string,
    itemId: string,
    asOfDate?: string
  ): CatalogItem | null => {
    const row = db
      .prepare('SELECT * FROM catalog_items WHERE id = ? AND practice_id = ? AND is_active = 1')
      .get(itemId, practiceId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const today = asOfDate || new Date().toISOString().slice(0, 10);
    return buildCatalogItems(db, practiceId, [row], today)[0] ?? null;
  };

  const getPriceHistoryWithStats = (db: DatabaseSync, practiceId: string, itemId: string) => {
    const histRows = db
      .prepare(
        `SELECT * FROM catalog_price_history
         WHERE practice_id = ? AND catalog_item_id = ?
         ORDER BY effective_date DESC, created_at DESC`
      )
      .all(practiceId, itemId) as Array<Record<string, unknown>>;
    const history = histRows.map(mapCatalogPriceRow);
    const purchases = history.filter((h) => h.priceKind === 'purchase');
    const sales = history.filter((h) => h.priceKind === 'sale');
    const purchNums = purchases.map((p) => p.unitPriceNet);
    return {
      history,
      stats: {
        latestPurchaseNet: purchases[0]?.unitPriceNet,
        weightedAvgPurchaseNet: computeWeightedAvgPurchasePrice(history),
        minPurchaseNet: purchNums.length > 0 ? Math.min(...purchNums) : undefined,
        maxPurchaseNet: purchNums.length > 0 ? Math.max(...purchNums) : undefined,
        latestSaleNet: sales[0]?.unitPriceNet,
      },
    };
  };

  const syncCatalogHeadFromHistory = (
    db: DatabaseSync,
    practiceId: string,
    itemId: string,
    nowIso: string
  ) => {
    const { stats } = getPriceHistoryWithStats(db, practiceId, itemId);
    const row = db
      .prepare('SELECT unit_price_net, purchase_price_net FROM catalog_items WHERE id = ? AND practice_id = ?')
      .get(itemId, practiceId) as { unit_price_net: number; purchase_price_net: number | null } | undefined;
    if (!row) return;
    const nextPurchase =
      stats.latestPurchaseNet !== undefined ? stats.latestPurchaseNet : row.purchase_price_net;
    const nextSale = stats.latestSaleNet !== undefined ? stats.latestSaleNet : row.unit_price_net;
    db
      .prepare(
        'UPDATE catalog_items SET purchase_price_net = ?, unit_price_net = ?, updated_at = ? WHERE id = ? AND practice_id = ?'
      )
      .run(nextPurchase ?? null, nextSale, nowIso, itemId, practiceId);
  };

  router.add('GET', '/api/v1/catalog', (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const asOfParam = ctx.query.get('asOf')?.trim().slice(0, 10);
    const asOfDate =
      asOfParam && /^\d{4}-\d{2}-\d{2}$/.test(asOfParam)
        ? asOfParam
        : new Date().toISOString().slice(0, 10);
    const rows = ctx.db
      .prepare('SELECT * FROM catalog_items WHERE practice_id = ? AND is_active = 1 ORDER BY item_type, name')
      .all(s.practiceId) as Array<Record<string, unknown>>;
    const items = buildCatalogItems(ctx.db, s.practiceId, rows, asOfDate);
    sendJson(ctx.res, 200, { items, asOfDate });
  });

  router.add('POST', '/api/v1/catalog/import/parse', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const b = (ctx.body ?? {}) as {
      fileName?: string;
      contentBase64?: string;
      rawText?: string;
      defaultItemType?: CatalogItemType;
    };
    const rows = ctx.db
      .prepare('SELECT * FROM catalog_items WHERE practice_id = ? AND is_active = 1')
      .all(s.practiceId) as Array<Record<string, unknown>>;
    const existingCatalog = buildCatalogItems(
      ctx.db,
      s.practiceId,
      rows,
      new Date().toISOString().slice(0, 10)
    );
    try {
      const parsed = parseCatalogImportInput({
        fileName: b.fileName,
        contentBase64: b.contentBase64,
        rawText: b.rawText,
        defaultItemType:
          b.defaultItemType && VALID_CATALOG_TYPES.has(b.defaultItemType)
            ? b.defaultItemType
            : 'MEDICATION',
        existingCatalog,
      });
      sendJson(ctx.res, 200, parsed);
    } catch (err) {
      sendJson(ctx.res, 400, {
        error: err instanceof Error ? err.message : 'Importní soubor se nepodařilo zpracovat.',
      });
    }
  });

  router.add('POST', '/api/v1/catalog/import/commit', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const b = (ctx.body ?? {}) as {
      effectiveDate?: string;
      supplierName?: string;
      documentRef?: string;
      recalculateSalePrices?: boolean;
      rows?: Array<{
        matchedItemId?: string;
        code?: string;
        name: string;
        itemType?: CatalogItemType;
        quantity?: number;
        unit?: string;
        purchasePriceNet?: number;
        salePriceNet?: number;
        vatRate?: number;
        marginPct?: number;
        batchNumber?: string;
        supplierName?: string;
        effectiveDate?: string;
      }>;
    };
    const rowsToImport = Array.isArray(b.rows) ? b.rows.filter((r) => r && r.name?.trim()) : [];
    if (rowsToImport.length === 0) {
      return sendJson(ctx.res, 400, { error: 'Vyberte alespoň jednu platnou položku k importu.' });
    }

    const defaultDate =
      b.effectiveDate && /^\d{4}-\d{2}-\d{2}/.test(b.effectiveDate)
        ? b.effectiveDate.slice(0, 10)
        : new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();
    let createdCount = 0;
    let updatedCount = 0;
    let priceEntriesAdded = 0;

    ctx.db.exec('BEGIN');
    try {
      const insertHist = ctx.db.prepare(
        `INSERT INTO catalog_price_history
         (id, practice_id, catalog_item_id, price_kind, effective_date, unit_price_net, quantity, supplier_name, document_ref, batch_number, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (let idx = 0; idx < rowsToImport.length; idx++) {
        const row = rowsToImport[idx];
        const effDate = row.effectiveDate?.slice(0, 10) || defaultDate;
        const supplier = row.supplierName?.trim() || b.supplierName?.trim() || null;
        const docRef = b.documentRef?.trim() || null;
        const purchaseNet =
          row.purchasePriceNet !== undefined && Number.isFinite(Number(row.purchasePriceNet))
            ? roundMoney(Number(row.purchasePriceNet))
            : undefined;
        const explicitSaleNet =
          row.salePriceNet !== undefined && Number.isFinite(Number(row.salePriceNet))
            ? roundMoney(Number(row.salePriceNet))
            : undefined;

        const existingRow = row.matchedItemId
          ? (ctx.db
              .prepare(
                'SELECT * FROM catalog_items WHERE id = ? AND practice_id = ? AND is_active = 1'
              )
              .get(row.matchedItemId, s.practiceId) as Record<string, unknown> | undefined)
          : undefined;

        if (existingRow) {
          const itemId = String(existingRow.id);
          const itemMarginPct =
            row.marginPct !== undefined && Number.isFinite(Number(row.marginPct))
              ? Number(row.marginPct)
              : existingRow.margin_pct !== null && existingRow.margin_pct !== undefined
                ? Number(existingRow.margin_pct)
                : undefined;

          if (purchaseNet !== undefined) {
            insertHist.run(
              `cph_${Date.now()}_${idx}_p`,
              s.practiceId,
              itemId,
              'purchase',
              effDate,
              purchaseNet,
              row.quantity !== undefined && Number(row.quantity) > 0 ? Number(row.quantity) : null,
              supplier,
              docRef,
              row.batchNumber?.trim() || null,
              docRef ? `Import z ${docRef}` : 'Hromadný import nákupní ceny',
              now
            );
            priceEntriesAdded++;
          }

          let nextSaleNet: number | undefined = explicitSaleNet;
          if (
            nextSaleNet === undefined &&
            b.recalculateSalePrices &&
            purchaseNet !== undefined &&
            itemMarginPct !== undefined
          ) {
            nextSaleNet = computeSaleFromMarkup(purchaseNet, itemMarginPct);
          }

          if (nextSaleNet !== undefined) {
            insertHist.run(
              `cph_${Date.now()}_${idx}_s`,
              s.practiceId,
              itemId,
              'sale',
              effDate,
              nextSaleNet,
              null,
              supplier,
              docRef,
              null,
              b.recalculateSalePrices
                ? `Přecenění (+${itemMarginPct ?? 0} % z nákupu)`
                : 'Import prodejní ceny',
              now
            );
            priceEntriesAdded++;
          }

          syncCatalogHeadFromHistory(ctx.db, s.practiceId, itemId, now);
          if (supplier) {
            ctx.db
              .prepare('UPDATE catalog_items SET supplier_name = ?, updated_at = ? WHERE id = ?')
              .run(supplier, now, itemId);
          }
          updatedCount++;
        } else {
          const itemId = `cat_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
          const itemType: CatalogItemType =
            row.itemType && VALID_CATALOG_TYPES.has(row.itemType) ? row.itemType : 'MEDICATION';
          const vatRate = VALID_VAT_RATES.has(Number(row.vatRate))
            ? Number(row.vatRate)
            : itemType === 'MEDICATION'
              ? 12
              : 21;
          const marginPct =
            row.marginPct !== undefined && Number.isFinite(Number(row.marginPct))
              ? Number(row.marginPct)
              : b.recalculateSalePrices
                ? 50
                : undefined;
          const pricingMode: CatalogPricingMode =
            explicitSaleNet === undefined && purchaseNet !== undefined && marginPct !== undefined
              ? 'markup_pct'
              : 'fixed';
          const saleNet =
            explicitSaleNet !== undefined
              ? explicitSaleNet
              : purchaseNet !== undefined && marginPct !== undefined
                ? computeSaleFromMarkup(purchaseNet, marginPct)
                : purchaseNet ?? 0;
          const code =
            row.code?.trim() ||
            `IMP-${String(Date.now()).slice(-4)}${String(idx + 1).padStart(2, '0')}`;

          ctx.db
            .prepare(
              `INSERT INTO catalog_items
               (id, practice_id, code, name, item_type, unit, unit_price_net, vat_rate, purchase_price_net, pricing_mode, margin_pct, supplier_name, is_active, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
            )
            .run(
              itemId,
              s.practiceId,
              code,
              row.name.trim(),
              itemType,
              row.unit?.trim() || 'ks',
              saleNet,
              vatRate,
              purchaseNet ?? null,
              pricingMode,
              marginPct ?? null,
              supplier,
              now
            );

          if (purchaseNet !== undefined) {
            insertHist.run(
              `cph_${Date.now()}_${idx}_p`,
              s.practiceId,
              itemId,
              'purchase',
              effDate,
              purchaseNet,
              row.quantity !== undefined && Number(row.quantity) > 0 ? Number(row.quantity) : null,
              supplier,
              docRef,
              row.batchNumber?.trim() || null,
              docRef ? `Import z ${docRef}` : 'Počáteční nákupní cena (import)',
              now
            );
            priceEntriesAdded++;
          }
          insertHist.run(
            `cph_${Date.now()}_${idx}_s`,
            s.practiceId,
            itemId,
            'sale',
            effDate,
            saleNet,
            null,
            supplier,
            docRef,
            null,
            'Počáteční prodejní cena (import)',
            now
          );
          priceEntriesAdded++;
          createdCount++;
        }
      }

      ctx.db.exec('COMMIT');
    } catch (err) {
      ctx.db.exec('ROLLBACK');
      throw err;
    }

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'catalog_item',
      entityId: 'import',
      action: 'IMPORT_CATALOG_PRICES',
      summary: `Import ceníku: ${createdCount} nových, ${updatedCount} aktualizovaných položek, ${priceEntriesAdded} cenových záznamů`,
    });

    sendJson(ctx.res, 200, { createdCount, updatedCount, priceEntriesAdded });
  });

  router.add('POST', '/api/v1/catalog', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const b = (ctx.body ?? {}) as Partial<CatalogItem> & {
      effectiveDate?: string;
      documentRef?: string;
    };
    if (!b.name?.trim() || !b.code?.trim()) {
      return sendJson(ctx.res, 400, { error: 'Kód a název položky jsou povinné.' });
    }
    const itemType: CatalogItemType =
      b.itemType && VALID_CATALOG_TYPES.has(b.itemType) ? b.itemType : 'PROCEDURE';
    const vatRate = VALID_VAT_RATES.has(Number(b.vatRate))
      ? Number(b.vatRate)
      : itemType === 'MEDICATION'
        ? 12
        : 21;
    const pricingMode: CatalogPricingMode =
      b.pricingMode === 'markup_pct' ? 'markup_pct' : 'fixed';
    const purchasePriceNet =
      b.purchasePriceNet !== undefined &&
      b.purchasePriceNet !== null &&
      Number.isFinite(Number(b.purchasePriceNet))
        ? roundMoney(Number(b.purchasePriceNet))
        : undefined;
    const marginPct =
      b.marginPct !== undefined &&
      b.marginPct !== null &&
      Number.isFinite(Number(b.marginPct))
        ? Number(b.marginPct)
        : undefined;

    let unitPriceNet =
      b.unitPriceNet !== undefined && Number.isFinite(Number(b.unitPriceNet))
        ? roundMoney(Number(b.unitPriceNet))
        : 0;
    if (pricingMode === 'markup_pct' && purchasePriceNet !== undefined && marginPct !== undefined) {
      unitPriceNet = computeSaleFromMarkup(purchasePriceNet, marginPct);
    }

    const id = `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    const effDate = b.effectiveDate?.slice(0, 10) || now.slice(0, 10);

    ctx.db
      .prepare(
        `INSERT INTO catalog_items
         (id, practice_id, code, name, item_type, unit, unit_price_net, vat_rate,
          purchase_price_net, pricing_mode, margin_pct, supplier_name, notes,
          uskvbl_preparation_id, uskvbl_registration_number, issue_class_name,
          dispensing_mode, active_substance, atc_vet, is_active, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        id,
        s.practiceId,
        b.code.trim(),
        b.name.trim(),
        itemType,
        b.unit?.trim() || 'ks',
        unitPriceNet,
        vatRate,
        purchasePriceNet ?? null,
        pricingMode,
        marginPct ?? null,
        cleanOptStr(b.supplierName),
        cleanOptStr(b.notes),
        cleanOptStr(b.uskvblPreparationId),
        cleanOptStr(b.uskvblRegistrationNumber),
        cleanOptStr(b.issueClassName),
        cleanOptStr(b.dispensingMode),
        cleanOptStr(b.activeSubstance),
        cleanOptStr(b.atcVet),
        now
      );

    const insertHist = ctx.db.prepare(
      `INSERT INTO catalog_price_history
       (id, practice_id, catalog_item_id, price_kind, effective_date, unit_price_net, quantity, supplier_name, document_ref, batch_number, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, ?, ?)`
    );
    if (purchasePriceNet !== undefined) {
      insertHist.run(
        `cph_${Date.now()}_p`,
        s.practiceId,
        id,
        'purchase',
        effDate,
        purchasePriceNet,
        cleanOptStr(b.supplierName),
        cleanOptStr(b.documentRef),
        'Počáteční nákupní cena',
        now
      );
    }
    insertHist.run(
      `cph_${Date.now()}_s`,
      s.practiceId,
      id,
      'sale',
      effDate,
      unitPriceNet,
      cleanOptStr(b.supplierName),
      cleanOptStr(b.documentRef),
      'Počáteční prodejní cena',
      now
    );

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'catalog_item',
      entityId: id,
      action: 'CREATE_CATALOG_ITEM',
      summary: `Vložena položka ceníku ${b.code.trim()} – ${b.name.trim()}`,
    });

    sendJson(ctx.res, 201, { item: getSingleCatalogItem(ctx.db, s.practiceId, id, effDate) });
  });

  router.add('PATCH', '/api/v1/catalog/:id', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const existing = ctx.db
      .prepare('SELECT * FROM catalog_items WHERE id = ? AND practice_id = ? AND is_active = 1')
      .get(ctx.params.id, s.practiceId) as Record<string, unknown> | undefined;
    if (!existing) {
      return sendJson(ctx.res, 404, { error: 'Položka ceníku nebyla nalezena.' });
    }
    const b = (ctx.body ?? {}) as Partial<CatalogItem> & {
      effectiveDate?: string;
      documentRef?: string;
      note?: string;
    };

    const nextCode = b.code?.trim() || String(existing.code);
    const nextName = b.name?.trim() || String(existing.name);
    const nextType: CatalogItemType =
      b.itemType && VALID_CATALOG_TYPES.has(b.itemType)
        ? b.itemType
        : (String(existing.item_type) as CatalogItemType);
    const nextUnit = b.unit?.trim() || String(existing.unit);
    const nextVat = VALID_VAT_RATES.has(Number(b.vatRate))
      ? Number(b.vatRate)
      : Number(existing.vat_rate);
    const nextPricingMode: CatalogPricingMode =
      b.pricingMode === 'markup_pct' || b.pricingMode === 'fixed'
        ? b.pricingMode
        : existing.pricing_mode === 'markup_pct'
          ? 'markup_pct'
          : 'fixed';

    const prevPurchase =
      existing.purchase_price_net !== null && existing.purchase_price_net !== undefined
        ? Number(existing.purchase_price_net)
        : undefined;
    const nextPurchase =
      b.purchasePriceNet === null
        ? undefined
        : b.purchasePriceNet !== undefined && Number.isFinite(Number(b.purchasePriceNet))
          ? roundMoney(Number(b.purchasePriceNet))
          : prevPurchase;

    const prevMargin =
      existing.margin_pct !== null && existing.margin_pct !== undefined
        ? Number(existing.margin_pct)
        : undefined;
    const nextMargin =
      b.marginPct === null
        ? undefined
        : b.marginPct !== undefined && Number.isFinite(Number(b.marginPct))
          ? Number(b.marginPct)
          : prevMargin;

    const prevSale = Number(existing.unit_price_net);
    let nextSale =
      b.unitPriceNet !== undefined && Number.isFinite(Number(b.unitPriceNet))
        ? roundMoney(Number(b.unitPriceNet))
        : prevSale;

    if (
      nextPricingMode === 'markup_pct' &&
      nextPurchase !== undefined &&
      nextMargin !== undefined &&
      (b.pricingMode !== undefined ||
        b.purchasePriceNet !== undefined ||
        b.marginPct !== undefined ||
        b.unitPriceNet === undefined)
    ) {
      nextSale = computeSaleFromMarkup(nextPurchase, nextMargin);
    }

    const nextSupplier = cleanOptStr(b.supplierName, existing.supplier_name);
    const nextNotes = cleanOptStr(b.notes, existing.notes);
    const now = new Date().toISOString();
    const effDate = b.effectiveDate?.slice(0, 10) || now.slice(0, 10);

    ctx.db
      .prepare(
        `UPDATE catalog_items
         SET code = ?, name = ?, item_type = ?, unit = ?, unit_price_net = ?, vat_rate = ?,
             purchase_price_net = ?, pricing_mode = ?, margin_pct = ?, supplier_name = ?, notes = ?,
             uskvbl_preparation_id = ?, uskvbl_registration_number = ?, issue_class_name = ?,
             dispensing_mode = ?, active_substance = ?, atc_vet = ?, updated_at = ?
         WHERE id = ? AND practice_id = ?`
      )
      .run(
        nextCode,
        nextName,
        nextType,
        nextUnit,
        nextSale,
        nextVat,
        nextPurchase ?? null,
        nextPricingMode,
        nextMargin ?? null,
        nextSupplier,
        nextNotes,
        cleanOptStr(b.uskvblPreparationId, existing.uskvbl_preparation_id),
        cleanOptStr(b.uskvblRegistrationNumber, existing.uskvbl_registration_number),
        cleanOptStr(b.issueClassName, existing.issue_class_name),
        cleanOptStr(b.dispensingMode, existing.dispensing_mode),
        cleanOptStr(b.activeSubstance, existing.active_substance),
        cleanOptStr(b.atcVet, existing.atc_vet),
        now,
        ctx.params.id,
        s.practiceId
      );

    const insertHist = ctx.db.prepare(
      `INSERT INTO catalog_price_history
       (id, practice_id, catalog_item_id, price_kind, effective_date, unit_price_net, quantity, supplier_name, document_ref, batch_number, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, ?, ?)`
    );
    if (nextPurchase !== undefined && nextPurchase !== prevPurchase) {
      insertHist.run(
        `cph_${Date.now()}_p`,
        s.practiceId,
        ctx.params.id,
        'purchase',
        effDate,
        nextPurchase,
        nextSupplier,
        cleanOptStr(b.documentRef),
        cleanOptStr(b.note) ?? 'Aktualizace nákupní ceny',
        now
      );
    }
    if (nextSale !== prevSale) {
      insertHist.run(
        `cph_${Date.now()}_s`,
        s.practiceId,
        ctx.params.id,
        'sale',
        effDate,
        nextSale,
        nextSupplier,
        cleanOptStr(b.documentRef),
        cleanOptStr(b.note) ?? 'Aktualizace prodejní ceny',
        now
      );
    }

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'catalog_item',
      entityId: ctx.params.id,
      action: 'UPDATE_CATALOG_ITEM',
      summary: `Upravena položka ceníku ${nextCode} – ${nextName}`,
    });

    sendJson(ctx.res, 200, { item: getSingleCatalogItem(ctx.db, s.practiceId, ctx.params.id) });
  });

  router.add('DELETE', '/api/v1/catalog/:id', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const existing = ctx.db
      .prepare('SELECT id, code, name FROM catalog_items WHERE id = ? AND practice_id = ? AND is_active = 1')
      .get(ctx.params.id, s.practiceId) as { id: string; code: string; name: string } | undefined;
    if (!existing) {
      return sendJson(ctx.res, 404, { error: 'Položka ceníku nebyla nalezena.' });
    }
    const now = new Date().toISOString();
    ctx.db
      .prepare('UPDATE catalog_items SET is_active = 0, updated_at = ? WHERE id = ? AND practice_id = ?')
      .run(now, ctx.params.id, s.practiceId);

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'catalog_item',
      entityId: ctx.params.id,
      action: 'DELETE_CATALOG_ITEM',
      summary: `Smazána položka ceníku ${existing.code} – ${existing.name}`,
    });

    sendJson(ctx.res, 200, { deleted: true, id: ctx.params.id });
  });

  router.add('GET', '/api/v1/catalog/:id/prices', (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const item = getSingleCatalogItem(ctx.db, s.practiceId, ctx.params.id);
    if (!item) {
      return sendJson(ctx.res, 404, { error: 'Položka ceníku nebyla nalezena.' });
    }
    const { history, stats } = getPriceHistoryWithStats(ctx.db, s.practiceId, ctx.params.id);
    sendJson(ctx.res, 200, { item, history, stats });
  });

  router.add('POST', '/api/v1/catalog/:id/prices', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const itemRow = ctx.db
      .prepare('SELECT * FROM catalog_items WHERE id = ? AND practice_id = ? AND is_active = 1')
      .get(ctx.params.id, s.practiceId) as Record<string, unknown> | undefined;
    if (!itemRow) {
      return sendJson(ctx.res, 404, { error: 'Položka ceníku nebyla nalezena.' });
    }
    const b = (ctx.body ?? {}) as {
      priceKind?: CatalogPriceKind;
      effectiveDate?: string;
      unitPriceNet?: number;
      quantity?: number;
      supplierName?: string;
      documentRef?: string;
      batchNumber?: string;
      note?: string;
      recalculateSalePrice?: boolean;
    };
    const unitPriceNet = Number(b.unitPriceNet);
    if (!Number.isFinite(unitPriceNet) || unitPriceNet < 0) {
      return sendJson(ctx.res, 400, { error: 'Zadejte platnou jednotkovou cenu bez DPH.' });
    }

    const priceKind: CatalogPriceKind = b.priceKind === 'sale' ? 'sale' : 'purchase';
    const now = new Date().toISOString();
    const effDate = b.effectiveDate?.slice(0, 10) || now.slice(0, 10);
    const entryId = `cph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const supplier = cleanOptStr(b.supplierName, itemRow.supplier_name);
    const qty =
      b.quantity !== undefined && b.quantity !== null && Number.isFinite(Number(b.quantity)) && Number(b.quantity) > 0
        ? Number(b.quantity)
        : null;

    ctx.db
      .prepare(
        `INSERT INTO catalog_price_history
         (id, practice_id, catalog_item_id, price_kind, effective_date, unit_price_net, quantity, supplier_name, document_ref, batch_number, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entryId,
        s.practiceId,
        ctx.params.id,
        priceKind,
        effDate,
        roundMoney(unitPriceNet),
        qty,
        supplier,
        cleanOptStr(b.documentRef),
        cleanOptStr(b.batchNumber),
        cleanOptStr(b.note),
        now
      );

    const marginPct =
      itemRow.margin_pct !== null && itemRow.margin_pct !== undefined
        ? Number(itemRow.margin_pct)
        : undefined;
    const shouldRecalc =
      priceKind === 'purchase' &&
      marginPct !== undefined &&
      (b.recalculateSalePrice ?? itemRow.pricing_mode === 'markup_pct');

    if (shouldRecalc && marginPct !== undefined) {
      const recalcSale = computeSaleFromMarkup(roundMoney(unitPriceNet), marginPct);
      ctx.db
        .prepare(
          `INSERT INTO catalog_price_history
           (id, practice_id, catalog_item_id, price_kind, effective_date, unit_price_net, quantity, supplier_name, document_ref, batch_number, note, created_at)
           VALUES (?, ?, ?, 'sale', ?, ?, NULL, ?, ?, NULL, ?, ?)`
        )
        .run(
          `cph_${Date.now()}_s_${Math.random().toString(36).slice(2, 5)}`,
          s.practiceId,
          ctx.params.id,
          effDate,
          recalcSale,
          supplier,
          cleanOptStr(b.documentRef),
          `Automatický přepočet (+${marginPct} % z nákupu)`,
          now
        );
    }

    syncCatalogHeadFromHistory(ctx.db, s.practiceId, ctx.params.id, now);
    if (supplier) {
      ctx.db
        .prepare('UPDATE catalog_items SET supplier_name = ?, updated_at = ? WHERE id = ?')
        .run(supplier, now, ctx.params.id);
    }

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'catalog_item',
      entityId: ctx.params.id,
      action: 'ADD_CATALOG_PRICE',
      summary: `${priceKind === 'purchase' ? 'Nákupní' : 'Prodejní'} cena ${roundMoney(unitPriceNet)} Kč k ${effDate}`,
    });

    const { history, stats } = getPriceHistoryWithStats(ctx.db, s.practiceId, ctx.params.id);
    const entry = history.find((h) => h.id === entryId);
    sendJson(ctx.res, 201, {
      entry,
      item: getSingleCatalogItem(ctx.db, s.practiceId, ctx.params.id),
      history,
      stats,
    });
  });

  router.add('DELETE', '/api/v1/catalog/:id/prices/:priceId', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const item = getSingleCatalogItem(ctx.db, s.practiceId, ctx.params.id);
    if (!item) {
      return sendJson(ctx.res, 404, { error: 'Položka ceníku nebyla nalezena.' });
    }
    const delRes = ctx.db
      .prepare('DELETE FROM catalog_price_history WHERE id = ? AND catalog_item_id = ? AND practice_id = ?')
      .run(ctx.params.priceId, ctx.params.id, s.practiceId);
    if (delRes.changes === 0) {
      return sendJson(ctx.res, 404, { error: 'Cenový záznam nebyl nalezen.' });
    }
    syncCatalogHeadFromHistory(ctx.db, s.practiceId, ctx.params.id, new Date().toISOString());
    const { history, stats } = getPriceHistoryWithStats(ctx.db, s.practiceId, ctx.params.id);
    sendJson(ctx.res, 200, {
      deleted: true,
      item: getSingleCatalogItem(ctx.db, s.practiceId, ctx.params.id),
      history,
      stats,
    });
  });

  router.add('GET', '/api/v1/uskvbl/search', (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const q = (ctx.query.get('q') ?? '').trim();
    const speciesFilter = (ctx.query.get('species') ?? '').trim();
    const limit = Math.min(100, Math.max(1, Number(ctx.query.get('limit') ?? 50) || 50));
    const offset = Math.max(0, Number(ctx.query.get('offset') ?? 0) || 0);

    const where: string[] = [];
    const params: Array<string | number | null> = [];
    if (q) {
      const like = `%${q.toLowerCase()}%`;
      where.push('(LOWER(name) LIKE ? OR LOWER(substances_json) LIKE ? OR registration_number LIKE ? OR LOWER(holder_name) LIKE ?)');
      params.push(like, like, `%${q}%`, like);
    }
    if (speciesFilter) {
      where.push('target_species_json LIKE ?');
      params.push(`%"${speciesFilter}"%`);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const total = (
      ctx.db.prepare(`SELECT COUNT(*) AS cnt FROM uskvbl_preparations ${whereSql}`).get(...params) as { cnt: number }
    ).cnt;
    const rows = ctx.db
      .prepare(`SELECT * FROM uskvbl_preparations ${whereSql} ORDER BY name LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const preparations = rows.map((r) => {
      const pkgs = ctx.db
        .prepare('SELECT * FROM uskvbl_packages WHERE preparation_id = ? LIMIT 10')
        .all(String(r.preparation_id));
      return {
        preparationId: String(r.preparation_id),
        name: String(r.name),
        registrationNumber: r.registration_number ? String(r.registration_number) : undefined,
        holderName: r.holder_name ? String(r.holder_name) : undefined,
        targetSpecies: JSON.parse(String(r.target_species_json)),
        substances: JSON.parse(String(r.substances_json)),
        atc: JSON.parse(String(r.atc_json)),
        cancelledInfo: r.cancelled_info ? String(r.cancelled_info) : undefined,
        spcId: r.spc_id ? String(r.spc_id) : undefined,
        spcExtension: r.spc_extension ? String(r.spc_extension) : undefined,
        spcUrl: buildUskvblSpcUrl(
          r.spc_id ? String(r.spc_id) : undefined,
          r.spc_extension ? String(r.spc_extension) : undefined
        ),
        packages: pkgs,
      };
    });
    sendJson(ctx.res, 200, { preparations, total, limit, offset });
  });

  router.add('GET', '/api/v1/uskvbl/substances/:name', async (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const name = decodeURIComponent(ctx.params.name ?? '').trim();
    if (!name) return sendJson(ctx.res, 400, { error: 'Chybí název léčivé látky.' });

    const rows = ctx.db
      .prepare('SELECT * FROM uskvbl_preparations WHERE substances_json LIKE ? ORDER BY name LIMIT 250')
      .all(`%${name}%`) as Array<Record<string, unknown>>;

    const nameLower = name.toLowerCase();
    const preps: Array<Record<string, unknown>> = [];
    let activeCount = 0;
    const atcSet = new Set<string>();
    const speciesCounts = new Map<string, number>();
    const holderCounts = new Map<string, number>();
    const coSubCounts = new Map<string, number>();

    for (const r of rows) {
      const subs: string[] = JSON.parse(String(r.substances_json || '[]'));
      if (!subs.some((x) => x.toLowerCase() === nameLower || x.toLowerCase().includes(nameLower))) {
        continue;
      }
      const species: string[] = JSON.parse(String(r.target_species_json || '[]'));
      const atc: string[] = JSON.parse(String(r.atc_json || '[]'));
      const cancelled = r.cancelled_info ? String(r.cancelled_info) : undefined;
      if (!cancelled) activeCount++;
      for (const c of atc) if (c.trim()) atcSet.add(c.trim());
      for (const sp of species) if (sp.trim()) speciesCounts.set(sp.trim(), (speciesCounts.get(sp.trim()) ?? 0) + 1);
      const holder = r.holder_name ? String(r.holder_name).trim() : '';
      if (holder) holderCounts.set(holder, (holderCounts.get(holder) ?? 0) + 1);
      for (const sub of subs) {
        const sn = sub.trim();
        if (sn && sn.toLowerCase() !== nameLower) {
          coSubCounts.set(sn, (coSubCounts.get(sn) ?? 0) + 1);
        }
      }
      preps.push({
        preparationId: String(r.preparation_id),
        name: String(r.name),
        registrationNumber: r.registration_number ? String(r.registration_number) : undefined,
        holderName: holder || undefined,
        targetSpecies: species,
        substances: subs,
        atc,
        cancelledInfo: cancelled,
      });
    }

    sendJson(ctx.res, 200, {
      name,
      preparationCount: preps.length,
      activeCount,
      atcCodes: [...atcSet],
      targetSpecies: [...speciesCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([species, count]) => ({ species, count })),
      holders: [...holderCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([holderName, count]) => ({ name: holderName, count })),
      coSubstances: [...coSubCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([coName, count]) => ({ name: coName, count })),
      preparations: preps,
    });
  });

  router.add('GET', '/api/v1/uskvbl/wiki', async (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const type = (ctx.query.get('type') ?? '').trim().toLowerCase();
    const value = (ctx.query.get('value') ?? '').trim();
    if (!value || !['atc', 'species', 'holder'].includes(type)) {
      return sendJson(ctx.res, 400, { error: 'Neplatný dotaz do Wiki ÚSKVBL.' });
    }
    const sql =
      type === 'atc'
        ? 'SELECT * FROM uskvbl_preparations WHERE atc_json LIKE ? ORDER BY name LIMIT 120'
        : type === 'species'
          ? 'SELECT * FROM uskvbl_preparations WHERE target_species_json LIKE ? ORDER BY name LIMIT 120'
          : 'SELECT * FROM uskvbl_preparations WHERE holder_name LIKE ? ORDER BY name LIMIT 120';
    const param = type === 'species' ? `%"${value}"%` : `%${value}%`;
    const rows = ctx.db.prepare(sql).all(param) as Array<Record<string, unknown>>;
    const preparations = rows.map((r) => ({
      preparationId: String(r.preparation_id),
      name: String(r.name),
      registrationNumber: r.registration_number ? String(r.registration_number) : undefined,
      holderName: r.holder_name ? String(r.holder_name) : undefined,
      targetSpecies: JSON.parse(String(r.target_species_json || '[]')),
      substances: JSON.parse(String(r.substances_json || '[]')),
      atc: JSON.parse(String(r.atc_json || '[]')),
      cancelledInfo: r.cancelled_info ? String(r.cancelled_info) : undefined,
    }));
    sendJson(ctx.res, 200, { type, value, preparations });
  });

  router.add('GET', '/api/v1/uskvbl/directory', (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const kind = (ctx.query.get('kind') ?? 'substances').trim().toLowerCase();
    if (!['substances', 'indications', 'species'].includes(kind)) {
      return sendJson(ctx.res, 400, { error: 'Neplatný parametr kind.' });
    }
    const rows = ctx.db
      .prepare('SELECT substances_json, atc_json, target_species_json FROM uskvbl_preparations')
      .all() as Array<Record<string, unknown>>;

    if (kind === 'substances') {
      const counts = new Map<string, number>();
      const speciesBySub = new Map<string, Set<string>>();
      for (const r of rows) {
        const subs: string[] = JSON.parse(String(r.substances_json || '[]'));
        const sp: string[] = JSON.parse(String(r.target_species_json || '[]'));
        for (const sub of subs) {
          const name = sub.trim();
          if (!name) continue;
          counts.set(name, (counts.get(name) ?? 0) + 1);
          if (!speciesBySub.has(name)) speciesBySub.set(name, new Set());
          for (const x of sp.slice(0, 4)) if (x.trim()) speciesBySub.get(name)!.add(x.trim());
        }
      }
      const items = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'cs'))
        .map(([name, count]) => ({
          name,
          count,
          speciesSample: [...(speciesBySub.get(name) ?? [])].slice(0, 5),
        }));
      return sendJson(ctx.res, 200, { kind: 'substances', total: items.length, items });
    }

    if (kind === 'indications') {
      const counts = new Map<string, number>();
      const subsByCode = new Map<string, Set<string>>();
      for (const r of rows) {
        const atcs: string[] = JSON.parse(String(r.atc_json || '[]'));
        const subs: string[] = JSON.parse(String(r.substances_json || '[]'));
        const seen = new Set<string>();
        for (const code of atcs) {
          const c = code.trim().toUpperCase();
          if (c.length < 3) continue;
          const grp = c.length >= 4 ? c.slice(0, 4) : c;
          if (seen.has(grp)) continue;
          seen.add(grp);
          counts.set(grp, (counts.get(grp) ?? 0) + 1);
          if (!subsByCode.has(grp)) subsByCode.set(grp, new Set());
          for (const sub of subs.slice(0, 3)) if (sub.trim()) subsByCode.get(grp)!.add(sub.trim());
        }
      }
      const items = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([code, count]) => ({
          code,
          count,
          sampleSubstances: [...(subsByCode.get(code) ?? [])].slice(0, 5),
        }));
      return sendJson(ctx.res, 200, { kind: 'indications', total: items.length, items });
    }

    const spCounts = new Map<string, number>();
    for (const r of rows) {
      const sp: string[] = JSON.parse(String(r.target_species_json || '[]'));
      for (const x of sp) {
        const xn = x.trim();
        if (!xn) continue;
        spCounts.set(xn, (spCounts.get(xn) ?? 0) + 1);
      }
    }
    const items = [...spCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'cs'))
      .map(([species, count]) => ({ species, count }));
    return sendJson(ctx.res, 200, { kind: 'species', total: items.length, items });
  });

  router.add('POST', '/api/v1/uskvbl/ai-consult', async (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const body = (ctx.body ?? {}) as { question?: string; species?: string };
    const question = (body.question ?? '').trim();
    if (!question) return sendJson(ctx.res, 400, { error: 'Zadejte klinický dotaz.' });

    const norm = question
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    const speciesRules: Array<[string, string[]]> = [
      ['koně', ['kun', 'kone', 'koni', 'klisn', 'hrib', 'hrebc', 'valach', 'kopyt']],
      ['psi', ['pes', 'psa', 'psovi', 'psi', 'psu', 'sten', 'fen']],
      ['kočky', ['kock', 'kocour', 'kote', 'kotat']],
      ['skot', ['skot', 'krav', 'telat', 'tele', 'byk', 'jalovic', 'dojnic']],
      ['prasata', ['pras', 'selat', 'sele', 'svin', 'kanec']],
      ['králíci', ['kralik', 'kralic']],
      ['ovce', ['ovc', 'beran', 'jehn']],
      ['kozy', ['koz', 'kuzl']],
      ['kur domácí', ['slep', 'kur', 'drubez', 'brojler']],
    ];
    let detectedSpecies = (body.species ?? '').trim();
    if (!detectedSpecies) {
      for (const [sp, kws] of speciesRules) {
        if (kws.some((kw) => norm.includes(kw))) {
          detectedSpecies = sp;
          break;
        }
      }
    }

    const themes = [
      {
        id: 'colic',
        label: 'Kolika / spazmus GIT',
        keywords: ['kolik', 'krec', 'spazm', 'bolest brich', 'nadym'],
        atc: ['QA03', 'QN02', 'QM01A'],
        substances: ['Butylscopolamin', 'Metamizol', 'Flunixin', 'Meloxicam'],
        note: 'U kolikových stavů se zvažují spasmolytika (např. butylskopolamin + metamizol) a viscerální analgetika (flunixin / meloxikam).',
      },
      {
        id: 'inflammation',
        label: 'Zánět / bolest / pohybový aparát',
        keywords: ['zanic', 'zanet', 'kopyt', 'kulh', 'bolest', 'otok', 'artrit', 'kloub', 'sval', 'slach', 'horeck', 'teplot'],
        atc: ['QM01A', 'QM01', 'QH02'],
        substances: ['Flunixin', 'Meloxicam', 'Phenylbutazon', 'Carprofen', 'Ketoprofen', 'Firocoxib'],
        note: 'Pro tlumení zánětu a bolesti se volí NSAID registrované pro daný druh.',
      },
      {
        id: 'infection',
        label: 'Bakteriální infekce / antibiotická terapie',
        keywords: ['hnis', 'infekc', 'bakter', 'absces', 'rana', 'kasel', 'zapar', 'mastit', 'pruj', 'mocov'],
        atc: ['QJ01'],
        substances: ['Amoxicillin', 'Penicillin', 'Trimethoprim', 'Sulfadiazin', 'Doxycyclin', 'Ceftiofur', 'Gentamicin'],
        note: 'Antibiotikum volit přednostně úzkospektré dle citlivosti a zásad uvážlivého používání ATB.',
      },
      {
        id: 'derm',
        label: 'Kůže, uši, oči / antiseptika',
        keywords: ['kuz', 'kozn', 'sved', 'alerg', 'uch', 'otit', 'oko', 'oci', 'sampon', 'plisen', 'kvasin'],
        atc: ['QD08', 'QD01', 'QD07', 'QD11', 'QS01', 'QS02'],
        substances: ['Chlorhexidin', 'Miconazol', 'Oclacitinib', 'Prednisolon'],
        note: 'Lokální dermatologická / otologická léčba dle cytologie.',
      },
      {
        id: 'parasites',
        label: 'Paraziti (odčervení / ektoparaziti)',
        keywords: ['parazit', 'odcerv', 'cerv', 'tasemn', 'skrkav', 'blech', 'klist', 'svrab', 'demod'],
        atc: ['QP52', 'QP53', 'QP54'],
        substances: ['Praziquantel', 'Fenbendazol', 'Fluralaner', 'Ivermectin', 'Selamectin'],
        note: 'Volba antiparazitika podle cílového spektra a druhu zvířete.',
      },
    ];

    const matchedThemes = themes.filter((th) => th.keywords.some((kw) => norm.includes(kw)));
    const atcTargets = new Set<string>();
    const subTargets = new Set<string>();
    for (const th of matchedThemes) {
      th.atc.forEach((a) => atcTargets.add(a));
      th.substances.forEach((x) => subTargets.add(x));
    }

    const warnings: string[] = [];
    if (matchedThemes.some((t) => t.id === 'colic') && matchedThemes.some((t) => t.id === 'inflammation')) {
      warnings.push(
        'Souběh zánětu a koliky: NEKOMBINUJTE dvě různá NSAID (např. flunixin + meloxikam/fenylbutazon) ani NSAID s kortikosteroidy — hrozí poškození GIT sliznice a ledvin.'
      );
    }
    if (detectedSpecies === 'koně') {
      warnings.push('Koně: ověřte v průkazu koně režim potravinového zvířete (ochranné lhůty v SPC) a vyhněte se IM podání flunixinu/fenylbutazonu.');
    } else if (detectedSpecies === 'králíci') {
      warnings.push('Králíci: STRIKTNÍ ZÁKAZ fipronilu a perorálních penicilinů/amoxicilinu.');
    } else if (detectedSpecies === 'kočky') {
      warnings.push('Kočky: přísně hlídat dávkování NSAID a enrofloxacinu; permethrin je pro kočky silně toxický.');
    }

    const where: string[] = ["(cancelled_info IS NULL OR cancelled_info = '')"];
    const params: Array<string | number | null> = [];
    if (detectedSpecies) {
      where.push('target_species_json LIKE ?');
      params.push(`%"${detectedSpecies}"%`);
    }
    const orParts: string[] = [];
    for (const a of atcTargets) {
      orParts.push('atc_json LIKE ?');
      params.push(`%"${a}%`);
    }
    for (const sub of subTargets) {
      orParts.push('LOWER(substances_json) LIKE ?');
      params.push(`%${sub.toLowerCase()}%`);
    }
    if (orParts.length > 0) where.push(`(${orParts.join(' OR ')})`);

    const rows = ctx.db
      .prepare(`SELECT * FROM uskvbl_preparations WHERE ${where.join(' AND ')} ORDER BY name LIMIT 40`)
      .all(...params) as Array<Record<string, unknown>>;

    const recommendedPreparations = rows
      .map((r) => {
        const subs: string[] = JSON.parse(String(r.substances_json || '[]'));
        const atcs: string[] = JSON.parse(String(r.atc_json || '[]'));
        const species: string[] = JSON.parse(String(r.target_species_json || '[]'));
        let score = 0;
        for (const sn of subTargets) {
          if (subs.some((x) => x.toLowerCase().includes(sn.toLowerCase()))) score += 3;
        }
        for (const ap of atcTargets) {
          if (atcs.some((a) => a.toUpperCase().startsWith(ap))) score += 2;
        }
        return {
          score,
          preparationId: String(r.preparation_id),
          name: String(r.name),
          registrationNumber: r.registration_number ? String(r.registration_number) : undefined,
          holderName: r.holder_name ? String(r.holder_name) : undefined,
          targetSpecies: species,
          substances: subs,
          atc: atcs,
        };
      })
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'cs'))
      .slice(0, 12);

    const summary = [
      detectedSpecies ? `Rozpoznaný druh: ${detectedSpecies}.` : '',
      ...(matchedThemes.length > 0
        ? matchedThemes.map((t) => `${t.label}: ${t.note}`)
        : ['Zobrazuji nejrelevantnější přípravky ÚSKVBL. Zkuste upřesnit druh zvířete a příznaky.']),
    ]
      .filter(Boolean)
      .join(' ');

    return sendJson(ctx.res, 200, {
      question,
      detectedSpecies: detectedSpecies || null,
      detectedThemes: matchedThemes.map((t) => t.label),
      summary,
      warnings,
      recommendedPreparations,
      disclaimer:
        'Orientační podklad vyhledaný nad databází ÚSKVBL. Konečnou volbu léčiva, dávkování a ochranné lhůty vždy posuzuje veterinární lékař dle aktuálního SPC.',
    });
  });

  router.add('GET', '/api/v1/uskvbl/preparations/:preparationId/spc', async (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;

    const prep = ctx.db
      .prepare('SELECT * FROM uskvbl_preparations WHERE preparation_id = ? LIMIT 1')
      .get(ctx.params.preparationId) as Record<string, unknown> | undefined;
    if (!prep) {
      return sendJson(ctx.res, 404, { error: 'Přípravek nebyl v registru ÚSKVBL nalezen.' });
    }

    const pkgs = ctx.db
      .prepare(
        'SELECT package_code, package_size, issue_class_name, package_invalid_date FROM uskvbl_packages WHERE preparation_id = ? ORDER BY package_code LIMIT 25'
      )
      .all(ctx.params.preparationId) as Array<Record<string, unknown>>;

    const spcExtension = prep.spc_extension
      ? String(prep.spc_extension).replace(/^\./, '').toLowerCase()
      : undefined;
    const spcUrl = buildUskvblSpcUrl(
      prep.spc_id ? String(prep.spc_id) : undefined,
      spcExtension
    );
    const refresh = ctx.query.get('refresh') === '1';
    const offline = ctx.query.get('offline') === '1';

    let spcStatus: UskvblSpcDetail['spcStatus'] = 'unavailable';
    let spcNote: string | undefined;
    let sections: UskvblSpcSection[] = [];
    let fullText: string | undefined;
    let fetchedAt: string | undefined;

    const cached = !refresh
      ? (ctx.db
          .prepare('SELECT * FROM uskvbl_spc_cache WHERE preparation_id = ? LIMIT 1')
          .get(ctx.params.preparationId) as Record<string, unknown> | undefined)
      : undefined;

    if (cached) {
      spcStatus = String(cached.status) as UskvblSpcDetail['spcStatus'];
      spcNote = cached.note ? String(cached.note) : undefined;
      sections = safeJsonArray<UskvblSpcSection>(cached.sections_json) ?? [];
      fullText = cached.full_text ? String(cached.full_text) : undefined;
      fetchedAt = cached.fetched_at ? String(cached.fetched_at) : undefined;
    } else if (!spcUrl) {
      spcStatus = 'unavailable';
      spcNote = 'Tento přípravek nemá v registru ÚSKVBL připojený dokument SPC / příbalového letáku.';
    } else if (offline) {
      spcStatus = 'external_only';
      spcNote = 'Offline režim náhledu – zobrazují se uložená metadata z lokálního registru ÚSKVBL.';
    } else {
      const parsed = await fetchAndParseUskvblSpc(spcUrl, spcExtension);
      spcStatus = parsed.status;
      spcNote = parsed.note;
      sections = parsed.sections;
      fullText = parsed.fullText;
      fetchedAt = new Date().toISOString();

      if (parsed.status === 'parsed' || parsed.status === 'external_only') {
        ctx.db
          .prepare(
            `INSERT INTO uskvbl_spc_cache
             (preparation_id, spc_url, spc_extension, status, note, sections_json, full_text, fetched_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(preparation_id) DO UPDATE SET
               spc_url = excluded.spc_url,
               spc_extension = excluded.spc_extension,
               status = excluded.status,
               note = excluded.note,
               sections_json = excluded.sections_json,
               full_text = excluded.full_text,
               fetched_at = excluded.fetched_at`
          )
          .run(
            ctx.params.preparationId,
            spcUrl,
            spcExtension ?? null,
            spcStatus,
            spcNote ?? null,
            JSON.stringify(sections),
            fullText ?? null,
            fetchedAt
          );
      }
    }

    const detail: UskvblSpcDetail = {
      preparationId: String(prep.preparation_id),
      name: String(prep.name),
      registrationNumber: prep.registration_number ? String(prep.registration_number) : undefined,
      holderName: prep.holder_name ? String(prep.holder_name) : undefined,
      registrationDate: prep.registration_date ? String(prep.registration_date) : undefined,
      targetSpecies: safeJsonArray<string>(prep.target_species_json) ?? [],
      substances: safeJsonArray<string>(prep.substances_json) ?? [],
      atc: safeJsonArray<string>(prep.atc_json) ?? [],
      cancelledInfo: prep.cancelled_info ? String(prep.cancelled_info) : undefined,
      packages: pkgs.map((p) => ({
        packageCode: String(p.package_code),
        packageSize: p.package_size ? String(p.package_size) : undefined,
        issueClassName: p.issue_class_name ? String(p.issue_class_name) : undefined,
        packageInvalidDate: p.package_invalid_date ? String(p.package_invalid_date) : null,
      })),
      spcUrl,
      spcExtension,
      spcStatus,
      spcNote,
      sections,
      fullText,
      fetchedAt,
    };

    sendJson(ctx.res, 200, detail);
  });

  // Calendar events (Core timeline)
  const mapCalendarRow = (r: Record<string, unknown>) => ({
    id: String(r.id),
    practiceId: String(r.practice_id),
    layer: String(r.layer),
    title: String(r.title),
    description: r.description ? String(r.description) : undefined,
    startAt: String(r.start_at),
    endAt: String(r.end_at),
    allDay: Boolean(r.all_day),
    clientId: r.client_id ? String(r.client_id) : undefined,
    patientId: r.patient_id ? String(r.patient_id) : undefined,
    locationId: r.location_id ? String(r.location_id) : undefined,
    assignedUserId: r.assigned_user_id ? String(r.assigned_user_id) : undefined,
    travelMinutesBefore:
      r.travel_minutes_before !== null && r.travel_minutes_before !== undefined
        ? Number(r.travel_minutes_before)
        : undefined,
    priority: r.priority ? String(r.priority) : undefined,
    status: String(r.status),
    eventKind: r.event_kind ? String(r.event_kind) : 'field_visit',
    includeInRoute: Boolean(r.include_in_route),
    address: r.address ? String(r.address) : undefined,
    gpsLat: r.gps_lat !== null && r.gps_lat !== undefined ? Number(r.gps_lat) : undefined,
    gpsLng: r.gps_lng !== null && r.gps_lng !== undefined ? Number(r.gps_lng) : undefined,
    isPrivate: Boolean(r.is_private),
    isCompleted: Boolean(r.is_completed),
    externalUid: r.external_uid ? String(r.external_uid) : undefined,
    syncSource: r.sync_source ? String(r.sync_source) : 'vet360',
    createdAt: String(r.created_at),
  });

  router.add('GET', '/api/v1/calendar', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    const patientIdFilter = ctx.query.get('patientId')?.trim();
    const layerFilter = ctx.query.get('layer')?.trim();
    let rows: Array<Record<string, unknown>>;
    if (s.role === 'client_portal') {
      rows = ctx.db
        .prepare(
          `SELECT * FROM calendar_events
           WHERE practice_id = ? AND client_id = ? AND COALESCE(is_private, 0) = 0 AND layer != 'personal'
           ORDER BY start_at ASC`
        )
        .all(s.practiceId, s.clientId ?? '') as Array<Record<string, unknown>>;
    } else {
      const clauses: string[] = ['practice_id = ?'];
      const args: Array<string> = [s.practiceId];
      if (patientIdFilter) {
        clauses.push('patient_id = ?');
        args.push(patientIdFilter);
      }
      if (layerFilter) {
        clauses.push('layer = ?');
        args.push(layerFilter);
      }
      rows = ctx.db
        .prepare(`SELECT * FROM calendar_events WHERE ${clauses.join(' AND ')} ORDER BY start_at ASC`)
        .all(...args) as Array<Record<string, unknown>>;
    }
    sendJson(ctx.res, 200, { events: rows.map(mapCalendarRow) });
  });

  router.add('POST', '/api/v1/calendar', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const b = (ctx.body ?? {}) as {
      layer?: string;
      title?: string;
      description?: string;
      startAt?: string;
      endAt?: string;
      allDay?: boolean;
      clientId?: string;
      patientId?: string;
      travelMinutesBefore?: number;
      priority?: string;
      eventKind?: string;
      includeInRoute?: boolean;
      address?: string;
      gpsLat?: number;
      gpsLng?: number;
      isPrivate?: boolean;
      isCompleted?: boolean;
    };
    if (!b.title?.trim() || !b.startAt || !b.endAt) {
      return sendJson(ctx.res, 400, { error: 'Název, začátek a konec události jsou povinné.' });
    }
    const id = `cal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    const layer = b.layer ?? 'vet_work';
    const eventKind =
      b.eventKind ??
      (layer === 'personal' ? 'private' : layer === 'tasks' ? 'task' : 'field_visit');
    const isPrivate = Boolean(b.isPrivate || layer === 'personal' || eventKind === 'private');
    ctx.db
      .prepare(
        `INSERT INTO calendar_events
         (id, practice_id, layer, title, description, start_at, end_at, all_day, client_id, patient_id, location_id, assigned_user_id, travel_minutes_before, priority, status, event_kind, include_in_route, address, gps_lat, gps_lng, is_private, is_completed, sync_source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'loc_van', ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?, ?, 'vet360', ?)`
      )
      .run(
        id,
        s.practiceId,
        layer,
        b.title.trim(),
        b.description?.trim() || null,
        b.startAt,
        b.endAt,
        b.allDay ? 1 : 0,
        b.clientId || null,
        b.patientId || null,
        s.userId,
        b.travelMinutesBefore ?? null,
        b.priority ?? 'normal',
        eventKind,
        b.includeInRoute ? 1 : 0,
        b.address?.trim() || null,
        b.gpsLat !== undefined && b.gpsLat !== null ? Number(b.gpsLat) : null,
        b.gpsLng !== undefined && b.gpsLng !== null ? Number(b.gpsLng) : null,
        isPrivate ? 1 : 0,
        b.isCompleted ? 1 : 0,
        now
      );
    const created = ctx.db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id) as Record<
      string,
      unknown
    >;
    sendJson(ctx.res, 201, { event: mapCalendarRow(created) });
  });

  router.add('PATCH', '/api/v1/calendar/:id', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const existing = ctx.db
      .prepare('SELECT * FROM calendar_events WHERE id = ? AND practice_id = ?')
      .get(ctx.params.id, s.practiceId) as Record<string, unknown> | undefined;
    if (!existing) {
      return sendJson(ctx.res, 404, { error: 'Událost nebyla nalezena.' });
    }
    const b = (ctx.body ?? {}) as {
      title?: string;
      description?: string;
      startAt?: string;
      endAt?: string;
      allDay?: boolean;
      layer?: string;
      eventKind?: string;
      clientId?: string | null;
      patientId?: string | null;
      priority?: string;
      status?: string;
      travelMinutesBefore?: number | null;
      includeInRoute?: boolean;
      address?: string | null;
      gpsLat?: number | null;
      gpsLng?: number | null;
      isPrivate?: boolean;
      isCompleted?: boolean;
    };
    const nextLayer = b.layer ?? String(existing.layer);
    const nextKind = b.eventKind ?? String(existing.event_kind ?? 'field_visit');
    const nextPrivate =
      b.isPrivate !== undefined
        ? b.isPrivate
        : Boolean(existing.is_private) || nextLayer === 'personal' || nextKind === 'private';

    ctx.db
      .prepare(
        `UPDATE calendar_events
         SET layer = ?, title = ?, description = ?, start_at = ?, end_at = ?, all_day = ?,
             client_id = ?, patient_id = ?, travel_minutes_before = ?, priority = ?, status = ?,
             event_kind = ?, include_in_route = ?, address = ?, gps_lat = ?, gps_lng = ?,
             is_private = ?, is_completed = ?
         WHERE id = ? AND practice_id = ?`
      )
      .run(
        nextLayer,
        b.title !== undefined ? b.title.trim() : String(existing.title),
        b.description !== undefined
          ? b.description.trim() || null
          : (existing.description as string | null) ?? null,
        b.startAt ?? String(existing.start_at),
        b.endAt ?? String(existing.end_at),
        b.allDay !== undefined ? (b.allDay ? 1 : 0) : Number(existing.all_day),
        b.clientId !== undefined ? b.clientId || null : (existing.client_id as string | null) ?? null,
        b.patientId !== undefined ? b.patientId || null : (existing.patient_id as string | null) ?? null,
        b.travelMinutesBefore !== undefined
          ? b.travelMinutesBefore
          : (existing.travel_minutes_before as number | null) ?? null,
        b.priority ?? (existing.priority as string | null) ?? 'normal',
        b.status ?? String(existing.status),
        nextKind,
        b.includeInRoute !== undefined
          ? b.includeInRoute
            ? 1
            : 0
          : Number(existing.include_in_route ?? 0),
        b.address !== undefined ? b.address?.trim() || null : (existing.address as string | null) ?? null,
        b.gpsLat !== undefined
          ? b.gpsLat !== null
            ? Number(b.gpsLat)
            : null
          : (existing.gps_lat as number | null) ?? null,
        b.gpsLng !== undefined
          ? b.gpsLng !== null
            ? Number(b.gpsLng)
            : null
          : (existing.gps_lng as number | null) ?? null,
        nextPrivate ? 1 : 0,
        b.isCompleted !== undefined
          ? b.isCompleted
            ? 1
            : 0
          : Number(existing.is_completed ?? 0),
        ctx.params.id,
        s.practiceId
      );

    const updated = ctx.db
      .prepare('SELECT * FROM calendar_events WHERE id = ?')
      .get(ctx.params.id) as Record<string, unknown>;
    sendJson(ctx.res, 200, { event: mapCalendarRow(updated) });
  });

  router.add('DELETE', '/api/v1/calendar/:id', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const res = ctx.db
      .prepare('DELETE FROM calendar_events WHERE id = ? AND practice_id = ?')
      .run(ctx.params.id, s.practiceId);
    if (res.changes === 0) {
      return sendJson(ctx.res, 404, { error: 'Událost nebyla nalezena.' });
    }
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'calendar_event',
      entityId: ctx.params.id,
      action: 'DELETE_CALENDAR_EVENT',
      summary: `Smazána událost kalendáře ${ctx.params.id}.`,
    });
    sendJson(ctx.res, 200, { ok: true });
  });

  // Audit logs
  router.add('GET', '/api/v1/audit-logs', (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const rows = ctx.db
      .prepare('SELECT * FROM audit_logs WHERE practice_id = ? ORDER BY created_at DESC LIMIT 200')
      .all(s.practiceId);
    sendJson(ctx.res, 200, { logs: rows });
  });

  // Practice backup export (JSON + standalone offline prohlizec.html)
  router.add('GET', '/api/v1/backup/export', (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    if (!isPracticeAdminRole(s.role)) {
      return sendJson(ctx.res, 403, { error: 'Export zálohy smí stáhnout pouze správce praxe.' });
    }
    const practice = ctx.db.prepare('SELECT * FROM practices WHERE id = ?').get(s.practiceId);
    const clients = (
      ctx.db.prepare('SELECT * FROM clients WHERE practice_id = ?').all(s.practiceId) as Record<string, unknown>[]
    ).map(mapClientRow);
    const patients = (
      ctx.db.prepare('SELECT * FROM patients WHERE practice_id = ?').all(s.practiceId) as Record<string, unknown>[]
    ).map(mapPatientRow);
    const catalogItems = ctx.db
      .prepare('SELECT * FROM catalog_items WHERE practice_id = ?')
      .all(s.practiceId);
    const calendarEvents = ctx.db
      .prepare('SELECT * FROM calendar_events WHERE practice_id = ?')
      .all(s.practiceId);

    const payload = {
      exportedAt: new Date().toISOString(),
      practice,
      clients,
      patients,
      catalogItems,
      calendarEvents,
    };

    const prohlizecHtml = buildStandaloneProhlizecHtml(payload);
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'backup',
      entityId: s.practiceId,
      action: 'EXPORT_PRACTICE_BACKUP',
      summary: `Exportována záloha praxe (${clients.length} klientů, ${patients.length} pacientů).`,
    });

    sendJson(ctx.res, 200, { payload, prohlizecHtml });
  });

  // Veterinary taxonomy & breed catalog (offline Wikidata/ITIS + optional online GBIF fallback)
  router.add('GET', '/api/v1/taxonomy/stats', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    sendJson(ctx.res, 200, getTaxonomyStats());
  });

  router.add('GET', '/api/v1/taxonomy/species', async (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    const rawCat = ctx.query.get('category')?.trim().toUpperCase();
    const validCategories: PatientCategory[] = [
      'COMPANION',
      'EQUINE',
      'LIVESTOCK',
      'EXOTIC',
      'WILDLIFE',
    ];
    const category =
      rawCat && validCategories.includes(rawCat as PatientCategory)
        ? (rawCat as PatientCategory)
        : undefined;
    const q = ctx.query.get('q') ?? '';
    const limit = Number(ctx.query.get('limit') ?? 35);
    const includeOnline = ctx.query.get('includeOnline') !== '0';

    const local = searchTaxonomySpecies({ category, q, limit });
    let items = local.items;
    let onlineUsed = false;

    if (includeOnline && q.trim().length >= 3 && local.items.length < 5) {
      const online = await searchGbifOnlineFallback(q, category);
      if (online.length > 0) {
        onlineUsed = true;
        const seen = new Set(items.map((x) => x.latinName.toLowerCase()));
        const extras = online.filter((o) => !seen.has(o.latinName.toLowerCase()));
        items = [...items, ...extras].slice(0, Math.min(100, Math.max(1, limit)));
      }
    }

    sendJson(ctx.res, 200, {
      items,
      totalLocal: local.totalLocal,
      onlineUsed,
    });
  });

  router.add('GET', '/api/v1/taxonomy/breeds', (ctx) => {
    const s = requireAuth(ctx);
    if (!s) return;
    const speciesCode = ctx.query.get('speciesCode') ?? '';
    const q = ctx.query.get('q') ?? '';
    const limit = Number(ctx.query.get('limit') ?? 40);
    const res = searchTaxonomyBreeds({ speciesCode, q, limit });
    sendJson(ctx.res, 200, res);
  });

  // Bulk CSV/TSV Import (Clients + Patients)
  router.add('POST', '/api/v1/import/clients-patients/preview', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const b = (ctx.body ?? {}) as { csvText?: unknown };
    if (typeof b.csvText !== 'string' || !b.csvText.trim()) {
      return sendJson(ctx.res, 400, { error: 'Vložte nebo nahrajte obsah CSV souboru.' });
    }
    const parsed = parseClientsPatientsCsv(b.csvText);
    const existingClients = ctx.db
      .prepare('SELECT id, display_name, phone, email FROM clients WHERE practice_id = ? AND is_active = 1')
      .all(s.practiceId) as Array<{ id: string; display_name: string; phone: string; email: string | null }>;

    const byPhone = new Map<string, string>();
    const byEmail = new Map<string, string>();
    for (const c of existingClients) {
      const pKey = c.phone.replace(/[^\d]/g, '').slice(-9);
      if (pKey) byPhone.set(pKey, c.display_name);
      if (c.email) byEmail.set(c.email.trim().toLowerCase(), c.display_name);
    }

    const enrichedRows = parsed.rows.map((r) => {
      if (r.error) {
        return {
          ...r,
          clientAction: 'error' as const,
          matchedClientName: undefined,
        };
      }
      const pKey = r.phone.replace(/[^\d]/g, '').slice(-9);
      const eKey = r.email?.trim().toLowerCase();
      const matchedName = (pKey ? byPhone.get(pKey) : undefined) ?? (eKey ? byEmail.get(eKey) : undefined);
      if (!matchedName) {
        if (pKey) byPhone.set(pKey, r.clientName);
        if (eKey) byEmail.set(eKey, r.clientName);
      }
      return {
        ...r,
        clientAction: matchedName ? ('existing' as const) : ('new' as const),
        matchedClientName: matchedName,
      };
    });

    sendJson(ctx.res, 200, {
      delimiter: parsed.delimiter,
      totalRows: parsed.totalRows,
      validRows: parsed.validRows,
      rows: enrichedRows,
    });
  });

  router.add('POST', '/api/v1/import/clients-patients/commit', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s) return;
    const b = (ctx.body ?? {}) as { csvText?: unknown };
    if (typeof b.csvText !== 'string' || !b.csvText.trim()) {
      return sendJson(ctx.res, 400, { error: 'Vložte nebo nahrajte obsah CSV souboru.' });
    }
    const parsed = parseClientsPatientsCsv(b.csvText);
    const validRows = parsed.rows.filter((r) => !r.error);
    if (validRows.length === 0) {
      return sendJson(ctx.res, 400, { error: 'Soubor neobsahuje žádné platné řádky k importu.' });
    }

    const existingClients = ctx.db
      .prepare('SELECT id, display_name, phone, email FROM clients WHERE practice_id = ? AND is_active = 1')
      .all(s.practiceId) as Array<{ id: string; display_name: string; phone: string; email: string | null }>;

    const phoneToClient = new Map<string, { id: string; name: string }>();
    const emailToClient = new Map<string, { id: string; name: string }>();
    for (const c of existingClients) {
      const pKey = c.phone.replace(/[^\d]/g, '').slice(-9);
      if (pKey) phoneToClient.set(pKey, { id: c.id, name: c.display_name });
      if (c.email) emailToClient.set(c.email.trim().toLowerCase(), { id: c.id, name: c.display_name });
    }

    let patSeq = (
      ctx.db.prepare('SELECT COUNT(*) AS cnt FROM patients WHERE practice_id = ?').get(s.practiceId) as { cnt: number }
    ).cnt;
    const year = new Date().getUTCFullYear();
    const now = new Date().toISOString();

    let createdClients = 0;
    let createdPatients = 0;

    ctx.db.exec('BEGIN');
    try {
      for (const row of validRows) {
        const pKey = row.phone.replace(/[^\d]/g, '').slice(-9);
        const eKey = row.email?.trim().toLowerCase();
        let targetClient = (pKey ? phoneToClient.get(pKey) : undefined) ?? (eKey ? emailToClient.get(eKey) : undefined);

        if (!targetClient) {
          const clientId = `cli_imp_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
          const addr = {
            street: row.street ?? '',
            city: row.city ?? '',
            zip: row.zip ?? '',
            country: 'CZ',
          };
          ctx.db
            .prepare(
              `INSERT INTO clients (
                 id, practice_id, type, display_name, ico, dic, farm_number,
                 billing_address_json, field_address_json, gps_lat, gps_lng, arrival_note,
                 phone, phone_secondary, email, fax, data_box_id, website,
                 bank_account, preferred_payment_method, due_days, tags_json, contacts_json,
                 notes, is_active, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, null, null, ?, null, null, null, null, ?, null, ?, null, null, null, null, 'bank_transfer', 14, '[]', '[]', 'Import z CSV', 1, ?, ?)`
            )
            .run(
              clientId,
              s.practiceId,
              row.ico ? 'company' : 'person',
              row.clientName,
              row.ico ?? null,
              JSON.stringify(addr),
              row.phone,
              row.email ?? null,
              now,
              now
            );
          targetClient = { id: clientId, name: row.clientName };
          if (pKey) phoneToClient.set(pKey, targetClient);
          if (eKey) emailToClient.set(eKey, targetClient);
          createdClients++;
        }

        if (row.patientName) {
          let uid = '';
          for (let tries = 0; tries < 50; tries++) {
            patSeq++;
            const candidate = buildPatientUid(row.speciesCode, year, patSeq);
            const clash = ctx.db.prepare('SELECT id FROM patients WHERE uid = ?').get(candidate);
            if (!clash) {
              uid = candidate;
              break;
            }
          }
          if (!uid) {
            uid = `VET-${row.speciesCode.toUpperCase()}-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          }
          const patId = `pat_imp_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
          const extIds = row.microchip ? [{ type: 'CHIP', value: row.microchip }] : [];
          ctx.db
            .prepare(
              `INSERT INTO patients
               (id, practice_id, uid, qr_payload_url, client_id, name, category, is_food_producing, equine_passport_status, species_code, species_name, latin_name, family_name, itis_tsn, breed, sex, birth_date, is_birth_date_approx, is_group, animal_count, group_or_location_tag, external_ids_json, clinical_alerts_json, tags_json, husbandry_notes, wildlife_origin_note, wildlife_outcome, owner_history_json, is_active, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'NOT_APPLICABLE', ?, ?, null, null, null, ?, 'UNKNOWN', null, 0, 0, 1, null, ?, '[]', '[]', null, null, null, ?, 1, ?, ?)`
            )
            .run(
              patId,
              s.practiceId,
              uid,
              buildPatientQrUrl('https://vet360.cz', uid),
              targetClient.id,
              row.patientName,
              row.category,
              row.isFoodProducing ? 1 : 0,
              row.speciesCode.toUpperCase(),
              row.speciesName,
              row.breed ?? null,
              JSON.stringify(extIds),
              JSON.stringify([{ clientId: targetClient.id, clientName: targetClient.name, fromDate: now.slice(0, 10) }]),
              now,
              now
            );
          createdPatients++;
        }
      }

      writeAuditLog(ctx.db, {
        practiceId: s.practiceId,
        actorUserId: s.userId,
        actorName: s.fullName,
        entityType: 'import',
        entityId: 'csv_clients_patients',
        action: 'IMPORT_CLIENTS_PATIENTS',
        summary: `Hromadný CSV import: ${createdClients} nových klientů, ${createdPatients} pacientů.`,
      });
      ctx.db.exec('COMMIT');
    } catch (err) {
      ctx.db.exec('ROLLBACK');
      throw err;
    }

    sendJson(ctx.res, 200, { createdClients, createdPatients, totalProcessed: validRows.length });
  });
}

function resOr400<T>(res: T): T {
  return res;
}
