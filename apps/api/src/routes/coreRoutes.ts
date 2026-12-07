import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  buildPatientQrUrl,
  buildPatientUid,
  DEFAULT_PRACTICE_SETTINGS,
  isValidSocialPlatform,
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
  requireAuth,
  requireClinicalStaff,
  requireStaff,
  sendJson,
  type ApiRouter,
} from '../router.js';
import { buildStandaloneProhlizecHtml } from '../backupViewer.js';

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
  // Health
  router.add('GET', '/api/v1/health', ({ res }) => {
    sendJson(res, 200, { ok: true, service: 'vet360-api', version: '0.1.0' });
  });

  // Auth
  router.add('POST', '/api/v1/auth/login', ({ db, body, res }) => {
    const payload = (body ?? {}) as { email?: string; password?: string; deviceLabel?: string };
    const email = payload.email?.trim().toLowerCase();
    const password = payload.password ?? '';
    if (!email || !password) {
      return sendJson(res, 400, { error: 'Zadejte e-mail a heslo.' });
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
      return sendJson(res, 401, { error: 'Neplatný e-mail nebo heslo.' });
    }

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
    if (s.role !== 'vet_admin' && s.role !== 'superadmin') {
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
    if (s.role !== 'vet_admin' && s.role !== 'superadmin') {
      return sendJson(ctx.res, 403, { error: 'Pouze správce praxe může přidávat provozovny.' });
    }
    const b = (ctx.body ?? {}) as { name?: string; type?: string; address?: string };
    const name = b.name?.trim();
    const type = b.type?.trim() ?? '';
    if (!name || !['clinic', 'mobile_van', 'home_base'].includes(type)) {
      return sendJson(ctx.res, 400, {
        error: 'Název a platný typ provozovny (clinic, mobile_van, home_base) jsou povinné.',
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

    if (b.practice && (s.role === 'vet_admin' || s.role === 'superadmin')) {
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
    if (s.role !== 'vet_admin' && s.role !== 'superadmin') {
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
    if (s.role !== 'vet_admin' && s.role !== 'superadmin') {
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
    if (s.role !== 'vet_admin' && s.role !== 'superadmin') {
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
    if (!fullName || !email || !['vet_admin', 'assistant', 'accountant_readonly'].includes(role)) {
      return sendJson(ctx.res, 400, {
        error: 'Jméno, e-mail a platná role (vet_admin, assistant, accountant_readonly) jsou povinné.',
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

  // Catalog + USKVBL search
  router.add('GET', '/api/v1/catalog', (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const rows = ctx.db
      .prepare('SELECT * FROM catalog_items WHERE practice_id = ? AND is_active = 1 ORDER BY item_type, name')
      .all(s.practiceId) as Array<Record<string, unknown>>;
    const items = rows.map((r) => ({
      id: String(r.id),
      practiceId: String(r.practice_id),
      code: String(r.code),
      name: String(r.name),
      itemType: String(r.item_type),
      unit: String(r.unit),
      unitPriceNet: Number(r.unit_price_net),
      vatRate: Number(r.vat_rate),
      uskvblPreparationId: r.uskvbl_preparation_id ? String(r.uskvbl_preparation_id) : undefined,
      uskvblRegistrationNumber: r.uskvbl_registration_number ? String(r.uskvbl_registration_number) : undefined,
      issueClassName: r.issue_class_name ? String(r.issue_class_name) : undefined,
      dispensingMode: r.dispensing_mode ? String(r.dispensing_mode) : undefined,
      activeSubstance: r.active_substance ? String(r.active_substance) : undefined,
      atcVet: r.atc_vet ? String(r.atc_vet) : undefined,
      isActive: Boolean(r.is_active),
      updatedAt: String(r.updated_at),
    }));
    sendJson(ctx.res, 200, { items });
  });

  router.add('GET', '/api/v1/uskvbl/search', (ctx) => {
    const s = requireStaff(ctx);
    if (!s) return;
    const q = (ctx.query.get('q') ?? '').trim();
    if (!q) return sendJson(ctx.res, 200, { preparations: [] });
    const rows = ctx.db
      .prepare(
        `SELECT * FROM uskvbl_preparations
         WHERE LOWER(name) LIKE ? OR LOWER(substances_json) LIKE ? OR registration_number LIKE ?
         ORDER BY name LIMIT 25`
      )
      .all(`%${q.toLowerCase()}%`, `%${q.toLowerCase()}%`, `%${q}%`) as Array<Record<string, unknown>>;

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
        packages: pkgs,
      };
    });
    sendJson(ctx.res, 200, { preparations });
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
    if (s.role !== 'vet_admin' && s.role !== 'superadmin') {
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
}

function resOr400<T>(res: T): T {
  return res;
}
