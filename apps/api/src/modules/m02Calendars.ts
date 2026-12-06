import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { EventBus } from '@vet360/module-sdk';
import type { GoogleCalendarSyncConfig } from '@vet360/shared-domain';
import {
  buildIcsCalendar,
  optimizeRouteOffline,
  optimizeRouteWithOsrm,
  parseIcsCalendar,
  type RouteStopInput,
} from '@vet360/module-m02';
import { writeAuditLog } from '../db/connection.js';
import { requireAuth, requireClinicalStaff, requireStaff, sendJson, type ApiRouter } from '../router.js';
import { getPracticeModules } from '../routes/coreRoutes.js';

export function ensureM02Schema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS business_hours (
      practice_id TEXT NOT NULL,
      day_of_week INTEGER NOT NULL,
      is_open INTEGER NOT NULL DEFAULT 1,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      PRIMARY KEY (practice_id, day_of_week)
    );

    CREATE TABLE IF NOT EXISTS unavailable_dates (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      reason TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS visit_requests (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      client_id TEXT NOT NULL,
      patient_id TEXT,
      preferred_date TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      vet_note TEXT,
      scheduled_start_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calendar_sync_configs (
      practice_id TEXT PRIMARY KEY,
      feed_token TEXT NOT NULL UNIQUE,
      config_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );
  `);
}

export function seedM02DemoData(db: DatabaseSync): void {
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM visit_requests').get() as { cnt: number };
  if (cnt.cnt > 0) return;

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO unavailable_dates (id, practice_id, start_date, end_date, reason)
       VALUES (?, 'prac_jana', '2026-12-24', '2026-12-26', 'Vánoční svátky – pouze akutní pohotovost')`
    ).run('unav_1');

    const reqStmt = db.prepare(
      `INSERT INTO visit_requests (id, practice_id, client_id, patient_id, preferred_date, priority, reason, status, created_at)
       VALUES (?, 'prac_jana', ?, ?, ?, ?, ?, 'pending', ?)`
    );
    reqStmt.run('vreq_1', 'cli_2', 'pat_3', '2026-12-05', 'urgent', 'Klisna Bety odmítá seno, neklidná', now);
    reqStmt.run('vreq_2', 'cli_1', 'pat_1', '2026-12-10', 'normal', 'Přeočkování Rex – vzteklina', now);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function registerM02Module(
  db: DatabaseSync,
  bus: EventBus,
  router: ApiRouter
): void {
  ensureM02Schema(db);
  seedM02DemoData(db);

  function checkM02Enabled(practiceId: string, res: any): boolean {
    const flags = getPracticeModules(db, practiceId);
    if (!flags.M02) {
      sendJson(res, 403, { error: 'Modul M02 (Kalendáře a trasy) je pro tuto praxi vypnutý.' });
      return false;
    }
    return true;
  }

  router.add('GET', '/api/v1/m02/unavailable', (ctx) => {
    const s = requireAuth(ctx);
    if (!s || !checkM02Enabled(s.practiceId, ctx.res)) return;
    const rows = ctx.db
      .prepare('SELECT * FROM unavailable_dates WHERE practice_id = ? ORDER BY start_date ASC')
      .all(s.practiceId) as Array<Record<string, unknown>>;
    sendJson(ctx.res, 200, {
      unavailable: rows.map((r) => ({
        id: String(r.id),
        practiceId: String(r.practice_id),
        startDate: String(r.start_date),
        endDate: String(r.end_date),
        reason: String(r.reason),
      })),
    });
  });

  router.add('POST', '/api/v1/m02/unavailable', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM02Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { startDate?: string; endDate?: string; reason?: string };
    if (!b.startDate) return sendJson(ctx.res, 400, { error: 'Datum začátku je povinné.' });
    const id = `unav_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    ctx.db
      .prepare(`INSERT INTO unavailable_dates (id, practice_id, start_date, end_date, reason) VALUES (?, ?, ?, ?, ?)`)
      .run(id, s.practiceId, b.startDate, b.endDate ?? b.startDate, b.reason ?? 'Nedostupnost');
    sendJson(ctx.res, 201, { id, startDate: b.startDate, endDate: b.endDate ?? b.startDate });
  });

  router.add('GET', '/api/v1/m02/visit-requests', (ctx) => {
    const s = requireAuth(ctx);
    if (!s || !checkM02Enabled(s.practiceId, ctx.res)) return;
    let rows: Array<Record<string, unknown>>;
    if (s.role === 'client_portal') {
      rows = ctx.db
        .prepare('SELECT * FROM visit_requests WHERE practice_id = ? AND client_id = ? ORDER BY created_at DESC')
        .all(s.practiceId, s.clientId ?? '') as Array<Record<string, unknown>>;
    } else {
      rows = ctx.db
        .prepare(
          `SELECT * FROM visit_requests WHERE practice_id = ?
           ORDER BY CASE priority WHEN 'urgent' THEN 1 WHEN 'today' THEN 2 ELSE 3 END, preferred_date ASC`
        )
        .all(s.practiceId) as Array<Record<string, unknown>>;
    }
    sendJson(ctx.res, 200, {
      requests: rows.map((r) => ({
        id: String(r.id),
        practiceId: String(r.practice_id),
        clientId: String(r.client_id),
        patientId: r.patient_id ? String(r.patient_id) : undefined,
        preferredDate: String(r.preferred_date),
        priority: String(r.priority),
        reason: String(r.reason),
        status: String(r.status),
        vetNote: r.vet_note ? String(r.vet_note) : undefined,
        scheduledStartAt: r.scheduled_start_at ? String(r.scheduled_start_at) : undefined,
        createdAt: String(r.created_at),
      })),
    });
  });

  router.add('POST', '/api/v1/m02/visit-requests', async (ctx) => {
    const s = requireAuth(ctx);
    if (!s || !checkM02Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as {
      clientId?: string;
      patientId?: string;
      preferredDate?: string;
      priority?: 'urgent' | 'today' | 'normal';
      reason?: string;
    };
    const effectiveClientId = s.role === 'client_portal' ? s.clientId : b.clientId;
    if (!effectiveClientId || !b.preferredDate || !b.reason?.trim()) {
      return sendJson(ctx.res, 400, { error: 'Klient, datum a důvod výjezdu jsou povinné.' });
    }

    // Check unavailable dates unless urgent
    const blocked = ctx.db
      .prepare(
        `SELECT reason FROM unavailable_dates WHERE practice_id = ? AND ? BETWEEN start_date AND end_date`
      )
      .get(s.practiceId, b.preferredDate) as { reason: string } | undefined;
    if (blocked && b.priority !== 'urgent') {
      return sendJson(ctx.res, 409, {
        error: `V termínu ${b.preferredDate} je nastavena nedostupnost: ${blocked.reason}.`,
      });
    }

    const id = `vreq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    ctx.db
      .prepare(
        `INSERT INTO visit_requests (id, practice_id, client_id, patient_id, preferred_date, priority, reason, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .run(id, s.practiceId, effectiveClientId, b.patientId ?? null, b.preferredDate, b.priority ?? 'normal', b.reason.trim(), now);

    await bus.emit('appointment.requested', {
      practiceId: s.practiceId,
      requestId: id,
      clientId: effectiveClientId,
    });
    sendJson(ctx.res, 201, { id, status: 'pending' });
  });

  router.add('PATCH', '/api/v1/m02/visit-requests/:id', async (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM02Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { status?: 'approved' | 'rescheduled' | 'rejected'; scheduledStartAt?: string; vetNote?: string };
    const reqRow = ctx.db
      .prepare('SELECT * FROM visit_requests WHERE id = ? AND practice_id = ?')
      .get(ctx.params.id, s.practiceId) as Record<string, unknown> | undefined;
    if (!reqRow) return sendJson(ctx.res, 404, { error: 'Žádost nebyla nalezena.' });

    const nextStatus = b.status ?? 'approved';
    const startAt = b.scheduledStartAt ?? `${String(reqRow.preferred_date)}T10:00:00.000Z`;
    const endAt = new Date(new Date(startAt).getTime() + 45 * 60000).toISOString();

    ctx.db
      .prepare('UPDATE visit_requests SET status = ?, vet_note = ?, scheduled_start_at = ? WHERE id = ?')
      .run(nextStatus, b.vetNote ?? null, nextStatus === 'approved' ? startAt : null, ctx.params.id);

    if (nextStatus === 'approved') {
      const calId = `cal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      ctx.db
        .prepare(
          `INSERT INTO calendar_events (id, practice_id, layer, title, description, start_at, end_at, all_day, client_id, patient_id, location_id, assigned_user_id, priority, status, created_at)
           VALUES (?, ?, 'vet_work', ?, ?, ?, ?, 0, ?, ?, 'loc_van', ?, ?, 'scheduled', ?)`
        )
        .run(
          calId,
          s.practiceId,
          `Výjezd: ${String(reqRow.reason).slice(0, 50)}`,
          String(reqRow.reason),
          startAt,
          endAt,
          String(reqRow.client_id),
          reqRow.patient_id ? String(reqRow.patient_id) : null,
          s.userId,
          String(reqRow.priority),
          new Date().toISOString()
        );

      await bus.emit('appointment.approved', {
        practiceId: s.practiceId,
        requestId: ctx.params.id,
        scheduledAt: startAt,
      });
    }

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'visit_request',
      entityId: ctx.params.id,
      action: `VISIT_REQUEST_${nextStatus.toUpperCase()}`,
      summary: `Žádost o výjezd ${ctx.params.id} změněna na ${nextStatus}.`,
    });

    sendJson(ctx.res, 200, { ok: true, status: nextStatus });
  });

  function getOrCreateSyncConfig(practiceId: string): GoogleCalendarSyncConfig {
    const existing = db
      .prepare('SELECT feed_token, config_json FROM calendar_sync_configs WHERE practice_id = ?')
      .get(practiceId) as { feed_token: string; config_json: string } | undefined;

    const defaults = {
      enabled: false,
      calendarId: 'primary',
      direction: 'two_way' as const,
      maskPrivateAsBusy: true,
      includePatientCalendars: true,
    };

    if (existing) {
      try {
        const parsed = JSON.parse(existing.config_json) as Partial<GoogleCalendarSyncConfig>;
        return { ...defaults, ...parsed, feedToken: existing.feed_token };
      } catch {
        return { ...defaults, feedToken: existing.feed_token };
      }
    }

    const feedToken = `v360cal_${crypto.randomBytes(16).toString('hex')}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO calendar_sync_configs (practice_id, feed_token, config_json, updated_at)
       VALUES (?, ?, ?, ?)`
    ).run(practiceId, feedToken, JSON.stringify(defaults), now);
    return { ...defaults, feedToken };
  }

  function mapCalRowsToEvents(rows: Array<Record<string, unknown>>) {
    return rows.map((r) => ({
      id: String(r.id),
      practiceId: String(r.practice_id),
      layer: r.layer as any,
      title: String(r.title),
      description: r.description ? String(r.description) : undefined,
      startAt: String(r.start_at),
      endAt: String(r.end_at),
      allDay: Boolean(r.all_day),
      status: r.status as any,
      address: r.address ? String(r.address) : undefined,
      isPrivate: Boolean(r.is_private),
      externalUid: r.external_uid ? String(r.external_uid) : undefined,
      createdAt: String(r.created_at),
    }));
  }

  router.add('POST', '/api/v1/m02/optimize-route', async (ctx) => {
    const s = requireStaff(ctx);
    if (!s || !checkM02Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { offline?: boolean; date?: string; includePrivate?: boolean };
    const clients = ctx.db
      .prepare('SELECT id, display_name, gps_lat, gps_lng FROM clients WHERE practice_id = ? AND gps_lat IS NOT NULL AND gps_lng IS NOT NULL')
      .all(s.practiceId) as Array<{ id: string; display_name: string; gps_lat: number; gps_lng: number }>;

    const base = { lat: 49.7815, lng: 14.6869 }; // Benešov home base
    const stops: RouteStopInput[] = clients.map((c) => ({
      id: c.id,
      label: c.display_name,
      lat: c.gps_lat,
      lng: c.gps_lng,
      clientId: c.id,
      stopType: 'client',
    }));

    if (b.includePrivate !== false) {
      const dateFilter = b.date?.trim();
      const privateRows = (
        dateFilter
          ? ctx.db
              .prepare(
                `SELECT id, title, address, gps_lat, gps_lng, start_at FROM calendar_events
                 WHERE practice_id = ? AND COALESCE(include_in_route, 0) = 1
                   AND gps_lat IS NOT NULL AND gps_lng IS NOT NULL
                   AND substr(start_at, 1, 10) = ?`
              )
              .all(s.practiceId, dateFilter)
          : ctx.db
              .prepare(
                `SELECT id, title, address, gps_lat, gps_lng, start_at FROM calendar_events
                 WHERE practice_id = ? AND COALESCE(include_in_route, 0) = 1
                   AND gps_lat IS NOT NULL AND gps_lng IS NOT NULL`
              )
              .all(s.practiceId)
      ) as Array<{
        id: string;
        title: string;
        address: string | null;
        gps_lat: number;
        gps_lng: number;
        start_at: string;
      }>;

      for (const pe of privateRows) {
        stops.push({
          id: `priv_${pe.id}`,
          eventId: pe.id,
          label: `${pe.title}${pe.address ? ` (${pe.address})` : ''}`,
          lat: pe.gps_lat,
          lng: pe.gps_lng,
          stopType: 'private',
          address: pe.address ?? undefined,
          scheduledTime: pe.start_at.slice(11, 16),
        });
      }
    }

    const result = b.offline
      ? optimizeRouteOffline(base, stops)
      : await optimizeRouteWithOsrm(base, stops);

    sendJson(ctx.res, 200, result);
  });

  router.add('GET', '/api/v1/m02/calendar.ics', (ctx) => {
    const s = requireStaff(ctx);
    if (!s || !checkM02Enabled(s.practiceId, ctx.res)) return;
    const patientId = ctx.query.get('patientId')?.trim();
    const layer = ctx.query.get('layer')?.trim();
    const excludePrivate = ctx.query.get('excludePrivate') === '1';
    const maskPrivate = ctx.query.get('maskPrivate') === '1';

    const clauses: string[] = ['practice_id = ?'];
    const args: string[] = [s.practiceId];
    if (patientId) {
      clauses.push('patient_id = ?');
      args.push(patientId);
    }
    if (layer) {
      clauses.push('layer = ?');
      args.push(layer);
    }
    if (excludePrivate) {
      clauses.push("COALESCE(is_private, 0) = 0 AND layer != 'personal'");
    }

    let calName = 'Vet360';
    if (patientId) {
      const pRow = ctx.db
        .prepare('SELECT name, species_name FROM patients WHERE id = ? AND practice_id = ?')
        .get(patientId, s.practiceId) as { name: string; species_name: string } | undefined;
      if (pRow) calName = `Vet360 – ${pRow.name} (${pRow.species_name})`;
    }

    const rows = ctx.db
      .prepare(`SELECT * FROM calendar_events WHERE ${clauses.join(' AND ')} ORDER BY start_at ASC`)
      .all(...args) as Array<Record<string, unknown>>;
    const events = mapCalRowsToEvents(rows);
    sendJson(ctx.res, 200, {
      ics: buildIcsCalendar(events, calName, { maskPrivateAsBusy: maskPrivate }),
    });
  });

  router.add('GET', '/api/v1/m02/feed/:token', (ctx) => {
    const cfg = ctx.db
      .prepare('SELECT practice_id, config_json FROM calendar_sync_configs WHERE feed_token = ?')
      .get(ctx.params.token) as { practice_id: string; config_json: string } | undefined;
    if (!cfg) {
      return sendJson(ctx.res, 404, { error: 'Neplatný token kalendářového kanálu.' });
    }
    const patientId = ctx.query.get('patientId')?.trim();
    const scope = ctx.query.get('scope')?.trim();
    const clauses: string[] = ['practice_id = ?'];
    const args: string[] = [cfg.practice_id];
    if (patientId) {
      clauses.push('patient_id = ?');
      args.push(patientId);
    }

    let calName = 'Vet360 Live';
    if (patientId) {
      const pRow = ctx.db
        .prepare('SELECT name, species_name FROM patients WHERE id = ? AND practice_id = ?')
        .get(patientId, cfg.practice_id) as { name: string; species_name: string } | undefined;
      if (pRow) calName = `Vet360 – ${pRow.name} (${pRow.species_name})`;
    }

    const rows = ctx.db
      .prepare(`SELECT * FROM calendar_events WHERE ${clauses.join(' AND ')} ORDER BY start_at ASC`)
      .all(...args) as Array<Record<string, unknown>>;
    const ics = buildIcsCalendar(mapCalRowsToEvents(rows), calName, {
      maskPrivateAsBusy: scope === 'work',
    });

    ctx.res.writeHead(200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="vet360-kalendar.ics"',
      'Cache-Control': 'no-cache',
    });
    ctx.res.end(ics);
  });

  router.add('POST', '/api/v1/m02/ics/import', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM02Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { ics?: string; targetLayer?: string; isPrivate?: boolean };
    if (!b.ics?.trim()) {
      return sendJson(ctx.res, 400, { error: 'Vložte obsah souboru .ics.' });
    }
    const parsed = parseIcsCalendar(b.ics);
    if (parsed.length === 0) {
      return sendJson(ctx.res, 400, { error: 'V souboru .ics nebyly nalezeny žádné platné události VEVENT.' });
    }
    const targetLayer = b.targetLayer ?? 'personal';
    const isPrivate = Boolean(b.isPrivate ?? targetLayer === 'personal');
    const now = new Date().toISOString();
    let importedCount = 0;
    let skippedCount = 0;

    const findDup = ctx.db.prepare(
      'SELECT id FROM calendar_events WHERE practice_id = ? AND external_uid = ?'
    );
    const ins = ctx.db.prepare(
      `INSERT INTO calendar_events
       (id, practice_id, layer, title, description, start_at, end_at, all_day, location_id, assigned_user_id, priority, status, event_kind, include_in_route, address, is_private, external_uid, sync_source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'loc_van', ?, 'normal', 'scheduled', ?, 0, ?, ?, ?, 'ics_import', ?)`
    );

    for (const ev of parsed) {
      if (findDup.get(s.practiceId, ev.externalUid)) {
        skippedCount += 1;
        continue;
      }
      const id = `cal_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      ins.run(
        id,
        s.practiceId,
        targetLayer,
        ev.title,
        ev.description ?? null,
        ev.startAt,
        ev.endAt,
        ev.allDay ? 1 : 0,
        s.userId,
        isPrivate ? 'private' : 'clinic',
        ev.address ?? null,
        isPrivate ? 1 : 0,
        ev.externalUid,
        now
      );
      importedCount += 1;
    }

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'calendar_import',
      entityId: s.practiceId,
      action: 'IMPORT_ICS',
      summary: `Import .ics dokončen: ${importedCount} nově přidáno, ${skippedCount} duplicit přeskočeno.`,
    });

    sendJson(ctx.res, 201, { importedCount, skippedCount });
  });

  router.add('GET', '/api/v1/m02/google-sync', (ctx) => {
    const s = requireStaff(ctx);
    if (!s || !checkM02Enabled(s.practiceId, ctx.res)) return;
    const config = getOrCreateSyncConfig(s.practiceId);
    sendJson(ctx.res, 200, {
      config,
      feedBasePath: `/api/v1/m02/feed/${config.feedToken}`,
    });
  });

  router.add('PATCH', '/api/v1/m02/google-sync', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM02Enabled(s.practiceId, ctx.res)) return;
    const current = getOrCreateSyncConfig(s.practiceId);
    const b = (ctx.body ?? {}) as Partial<GoogleCalendarSyncConfig>;
    const updated: GoogleCalendarSyncConfig = {
      ...current,
      ...b,
      feedToken: current.feedToken,
    };
    const now = new Date().toISOString();
    ctx.db
      .prepare('UPDATE calendar_sync_configs SET config_json = ?, updated_at = ? WHERE practice_id = ?')
      .run(JSON.stringify(updated), now, s.practiceId);
    sendJson(ctx.res, 200, {
      config: updated,
      feedBasePath: `/api/v1/m02/feed/${updated.feedToken}`,
    });
  });
}
