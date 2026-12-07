import type { DatabaseSync } from 'node:sqlite';
import type { EventBus } from '@vet360/module-sdk';
import { writeAuditLog } from '../db/connection.js';
import {
  requireAuth,
  requireClinicalStaff,
  requireStaff,
  sendJson,
  type ApiRouter,
} from '../router.js';
import { getPracticeModules } from '../routes/coreRoutes.js';

export function ensureM01Schema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cases (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      opened_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS visits (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      visit_number TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      client_id TEXT NOT NULL,
      case_id TEXT,
      visit_date TEXT NOT NULL,
      status TEXT NOT NULL,
      is_surgery INTEGER NOT NULL DEFAULT 0,
      anesthesia_note TEXT,
      anamnesis TEXT NOT NULL DEFAULT '',
      clinical_findings TEXT NOT NULL DEFAULT '',
      diagnosis_text TEXT NOT NULL,
      therapy_summary TEXT NOT NULL DEFAULT '',
      client_instructions TEXT NOT NULL DEFAULT '',
      private_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS visit_prescriptions (
      id TEXT PRIMARY KEY,
      visit_id TEXT NOT NULL,
      medicine_name TEXT NOT NULL,
      dosage TEXT NOT NULL,
      frequency TEXT NOT NULL,
      duration TEXT NOT NULL,
      notes TEXT,
      next_review_date TEXT,
      batch_id TEXT,
      quantity REAL
    );

    CREATE TABLE IF NOT EXISTS advice_templates (
      id TEXT PRIMARY KEY,
      practice_id TEXT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      body TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS patient_photos (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      visit_id TEXT,
      caption TEXT NOT NULL,
      data_url TEXT NOT NULL,
      taken_at TEXT NOT NULL
    );
  `);
}

export function seedM01DemoData(db: DatabaseSync): void {
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM advice_templates').get() as { cnt: number };
  if (cnt.cnt > 0) return;

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    // Platform-level default templates (practice_id IS NULL) + practice-specific template
    const tplStmt = db.prepare(
      `INSERT INTO advice_templates (id, practice_id, title, category, body) VALUES (?, ?, ?, ?, ?)`
    );
    tplStmt.run(
      'tpl_plat_1',
      null,
      'Péče po kastraci (pes / kočka)',
      'Chirurgie',
      'Klidový režim 10 dní, kontrolovat ránu 2× denně (nesmí být zarudlá ani mokvat). Zabránit lízání ochranným límcem. Kontrola za 7–10 dní.'
    );
    tplStmt.run(
      'tpl_plat_2',
      null,
      'První pomoc u koliky koně do příjezdu veterináře',
      'Koně',
      'Odebrat veškeré krmivo i seno. Pokud kůň klidně stojí, nechte ho v boxu; pokud má snahu se válet, pomalu ho provádějte. Vodu ponechte v malých dávkách.'
    );
    tplStmt.run(
      'tpl_vet_1',
      'prac_jana',
      'Vlastní šablona MVDr. Nováková – aplikace tablet kočce',
      'Medikace',
      'Tabletu podejte v malém kousku oblíbené pasty nebo použijte aplikátor. Pokud by se objevilo zvracení nebo nechutenství, zavolejte na +420 777 123 456.'
    );

    // Sample case + completed visit with overdue medication review for pat_1 (Rex)
    db.prepare(
      `INSERT INTO cases (id, practice_id, patient_id, title, status, opened_at) VALUES (?, ?, ?, ?, 'open', ?)`
    ).run('case_1', 'prac_jana', 'pat_3', 'Opakované kolikové stavy – klisna Bety', '2026-11-01');

    db.prepare(
      `INSERT INTO visits (id, practice_id, visit_number, patient_id, client_id, case_id, visit_date, status, is_surgery, anamnesis, clinical_findings, diagnosis_text, therapy_summary, client_instructions, private_notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', 0, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'vis_1',
      'prac_jana',
      'NAV-2026-00001',
      'pat_1',
      'cli_1',
      null,
      '2026-11-20T10:00:00.000Z',
      'Třepání hlavou a škrábání pravého ucha 3 dny.',
      'Zarudlý zvukovod, tmavý sekret, teplota 38,6 °C.',
      'Otitis externa dextra',
      'Výplach zvukovodu, nasazeny ušní kapky.',
      'Aplikovat 3 kapky do pravého ucha 2× denně po dobu 7 dnů. Kontrola ucha za týden.',
      'Pes při vyšetření nervózní – příště rovnou nasadit náhubek.',
      now
    );

    db.prepare(
      `INSERT INTO visit_prescriptions (id, visit_id, medicine_name, dosage, frequency, duration, next_review_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run('rx_1', 'vis_1', 'Surolan ušní kapky', '3 kapky', '2× denně', '7 dní', '2026-11-27');

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function registerM01Module(
  db: DatabaseSync,
  _bus: EventBus,
  router: ApiRouter
): void {
  ensureM01Schema(db);
  seedM01DemoData(db);

  function checkM01Enabled(practiceId: string, res: any): boolean {
    const flags = getPracticeModules(db, practiceId);
    if (!flags.M01) {
      sendJson(res, 403, { error: 'Modul M01 (Klinická dokumentace) je pro tuto praxi vypnutý.' });
      return false;
    }
    return true;
  }

  router.add('GET', '/api/v1/m01/cases', (ctx) => {
    const s = requireStaff(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const rows = ctx.db
      .prepare('SELECT * FROM cases WHERE practice_id = ? ORDER BY opened_at DESC')
      .all(s.practiceId) as Array<Record<string, unknown>>;
    sendJson(ctx.res, 200, {
      cases: rows.map((r) => ({
        id: String(r.id),
        practiceId: String(r.practice_id),
        patientId: String(r.patient_id),
        title: String(r.title),
        status: String(r.status),
        openedAt: String(r.opened_at),
      })),
    });
  });

  router.add('GET', '/api/v1/m01/advice-templates', (ctx) => {
    const s = requireAuth(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const rows = ctx.db
      .prepare(
        'SELECT * FROM advice_templates WHERE practice_id IS NULL OR practice_id = ? ORDER BY practice_id DESC, title'
      )
      .all(s.practiceId) as Array<Record<string, unknown>>;
    sendJson(ctx.res, 200, {
      templates: rows.map((r) => ({
        id: String(r.id),
        practiceId: r.practice_id ? String(r.practice_id) : null,
        title: String(r.title),
        category: String(r.category),
        body: String(r.body),
      })),
    });
  });

  router.add('POST', '/api/v1/m01/advice-templates', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { title?: string; category?: string; body?: string; isPlatform?: boolean };
    if (!b.title?.trim() || !b.body?.trim()) {
      return sendJson(ctx.res, 400, { error: 'Název a text šablony jsou povinné.' });
    }
    const targetPractice = b.isPlatform && s.role === 'superadmin' ? null : s.practiceId;
    const id = `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    ctx.db
      .prepare(`INSERT INTO advice_templates (id, practice_id, title, category, body) VALUES (?, ?, ?, ?, ?)`)
      .run(id, targetPractice, b.title.trim(), b.category ?? 'Obecné', b.body.trim());
    sendJson(ctx.res, 201, { id, practiceId: targetPractice, title: b.title.trim(), category: b.category ?? 'Obecné', body: b.body.trim() });
  });

  router.add('GET', '/api/v1/m01/visits', (ctx) => {
    const s = requireAuth(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const patientId = ctx.query.get('patientId')?.trim();
    const clientIdFilter = ctx.query.get('clientId')?.trim();
    let rows: Array<Record<string, unknown>>;
    if (s.role === 'client_portal') {
      rows = patientId
        ? (ctx.db
            .prepare(
              'SELECT * FROM visits WHERE practice_id = ? AND client_id = ? AND patient_id = ? ORDER BY visit_date DESC'
            )
            .all(s.practiceId, s.clientId ?? '', patientId) as Array<Record<string, unknown>>)
        : (ctx.db
            .prepare('SELECT * FROM visits WHERE practice_id = ? AND client_id = ? ORDER BY visit_date DESC')
            .all(s.practiceId, s.clientId ?? '') as Array<Record<string, unknown>>);
    } else if (patientId) {
      rows = ctx.db
        .prepare('SELECT * FROM visits WHERE practice_id = ? AND patient_id = ? ORDER BY visit_date DESC')
        .all(s.practiceId, patientId) as Array<Record<string, unknown>>;
    } else if (clientIdFilter) {
      rows = ctx.db
        .prepare('SELECT * FROM visits WHERE practice_id = ? AND client_id = ? ORDER BY visit_date DESC')
        .all(s.practiceId, clientIdFilter) as Array<Record<string, unknown>>;
    } else {
      rows = ctx.db
        .prepare('SELECT * FROM visits WHERE practice_id = ? ORDER BY visit_date DESC')
        .all(s.practiceId) as Array<Record<string, unknown>>;
    }
    const rxStmt = ctx.db.prepare('SELECT * FROM visit_prescriptions WHERE visit_id = ?');
    const visits = rows.map((r) => {
      const rxs = rxStmt.all(String(r.id)) as Array<Record<string, unknown>>;
      return {
        id: String(r.id),
        practiceId: String(r.practice_id),
        visitNumber: String(r.visit_number),
        patientId: String(r.patient_id),
        clientId: String(r.client_id),
        caseId: r.case_id ? String(r.case_id) : undefined,
        visitDate: String(r.visit_date),
        status: String(r.status),
        isSurgery: Boolean(r.is_surgery),
        anesthesiaNote: r.anesthesia_note ? String(r.anesthesia_note) : undefined,
        anamnesis: String(r.anamnesis),
        clinicalFindings: String(r.clinical_findings),
        diagnosisText: String(r.diagnosis_text),
        therapySummary: String(r.therapy_summary),
        clientInstructions: String(r.client_instructions),
        // Never expose private vet notes to client_portal
        privateNotes: s.role === 'client_portal' ? undefined : String(r.private_notes),
        prescriptions: rxs.map((x) => ({
          id: String(x.id),
          visitId: String(x.visit_id),
          medicineName: String(x.medicine_name),
          dosage: String(x.dosage),
          frequency: String(x.frequency),
          duration: String(x.duration),
          notes: x.notes ? String(x.notes) : undefined,
          nextReviewDate: x.next_review_date ? String(x.next_review_date) : undefined,
        })),
        createdAt: String(r.created_at),
      };
    });
    sendJson(ctx.res, 200, { visits });
  });

  router.add('POST', '/api/v1/m01/visits', async (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as {
      patientId?: string;
      caseId?: string;
      visitDate?: string;
      status?: string;
      isSurgery?: boolean;
      anesthesiaNote?: string;
      anamnesis?: string;
      clinicalFindings?: string;
      diagnosisText?: string;
      therapySummary?: string;
      clientInstructions?: string;
      privateNotes?: string;
      locationId?: string;
      prescriptions?: Array<{
        medicineName: string;
        dosage: string;
        frequency: string;
        duration: string;
        nextReviewDate?: string;
        batchId?: string;
        catalogItemId?: string;
        quantity?: number;
        isOffLabel?: boolean;
        offLabelJustification?: string;
      }>;
    };

    if (!b.patientId || !b.diagnosisText?.trim()) {
      return sendJson(ctx.res, 400, { error: 'Pacient a diagnóza jsou povinné.' });
    }

    const pat = ctx.db
      .prepare('SELECT id, client_id, uid FROM patients WHERE id = ? AND practice_id = ?')
      .get(b.patientId, s.practiceId) as { id: string; client_id: string; uid: string } | undefined;
    if (!pat) {
      return sendJson(ctx.res, 404, { error: 'Pacient nebyl v této praxi nalezen.' });
    }

    const cntRow = ctx.db
      .prepare('SELECT COUNT(*) AS cnt FROM visits WHERE practice_id = ?')
      .get(s.practiceId) as { cnt: number };
    const visitDate = b.visitDate ?? new Date().toISOString();
    const visitNumber = `NAV-${visitDate.slice(0, 4)}-${String(cntRow.cnt + 1).padStart(5, '0')}`;
    const id = `vis_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();

    ctx.db.exec('BEGIN');
    try {
      ctx.db
        .prepare(
          `INSERT INTO visits (id, practice_id, visit_number, patient_id, client_id, case_id, visit_date, status, is_surgery, anesthesia_note, anamnesis, clinical_findings, diagnosis_text, therapy_summary, client_instructions, private_notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          s.practiceId,
          visitNumber,
          pat.id,
          pat.client_id,
          b.caseId ?? null,
          visitDate,
          b.status ?? 'completed',
          b.isSurgery ? 1 : 0,
          b.anesthesiaNote ?? null,
          b.anamnesis ?? '',
          b.clinicalFindings ?? '',
          b.diagnosisText.trim(),
          b.therapySummary ?? '',
          b.clientInstructions ?? '',
          b.privateNotes ?? '',
          now
        );

      const rxStmt = ctx.db.prepare(
        `INSERT INTO visit_prescriptions (id, visit_id, medicine_name, dosage, frequency, duration, next_review_date, batch_id, quantity)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const rx of b.prescriptions ?? []) {
        rxStmt.run(
          `rx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          id,
          rx.medicineName,
          rx.dosage,
          rx.frequency,
          rx.duration,
          rx.nextReviewDate ?? null,
          rx.batchId ?? null,
          rx.quantity ?? null
        );
      }

      writeAuditLog(ctx.db, {
        practiceId: s.practiceId,
        actorUserId: s.userId,
        actorName: s.fullName,
        entityType: 'visit',
        entityId: id,
        action: 'CONFIRM_VISIT',
        summary: `Uložena návštěva ${visitNumber} pro ${pat.uid} (${b.diagnosisText.trim()}).`,
      });
      ctx.db.exec('COMMIT');
    } catch (err) {
      ctx.db.exec('ROLLBACK');
      throw err;
    }

    if ((b.status ?? 'completed') === 'completed') {
      await ctx.bus.emit('visit.confirmed', {
        practiceId: s.practiceId,
        visitId: id,
        patientId: pat.id,
        locationId: b.locationId ?? 'loc_van',
        visitDate,
        medications: (b.prescriptions ?? [])
          .filter((rx) => rx.batchId && rx.quantity)
          .map((rx) => ({
            batchId: rx.batchId,
            catalogItemId: rx.catalogItemId,
            quantity: rx.quantity!,
            isOffLabel: Boolean(rx.isOffLabel),
            offLabelJustification: rx.offLabelJustification,
          })),
      });
    }

    sendJson(ctx.res, 201, {
      visit: { id, visitNumber, patientId: pat.id, clientId: pat.client_id, diagnosisText: b.diagnosisText.trim() },
    });
  });

  router.add('GET', '/api/v1/m01/overdue-reviews', (ctx) => {
    const s = requireStaff(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const today = new Date().toISOString().slice(0, 10);
    const futureRows = ctx.db
      .prepare(`SELECT DISTINCT patient_id FROM visits WHERE practice_id = ? AND status = 'planned' AND substr(visit_date, 1, 10) >= ?`)
      .all(s.practiceId, today) as Array<{ patient_id: string }>;
    const futureSet = new Set(futureRows.map((r) => r.patient_id));

    const rxRows = ctx.db
      .prepare(
        `SELECT v.id AS visit_id, v.visit_number, v.patient_id, p.medicine_name, p.next_review_date
         FROM visit_prescriptions p
         JOIN visits v ON v.id = p.visit_id
         WHERE v.practice_id = ? AND v.status = 'completed' AND p.next_review_date IS NOT NULL AND p.next_review_date < ?`
      )
      .all(s.practiceId, today) as Array<Record<string, string>>;

    const overdue = rxRows
      .filter((r) => !futureSet.has(r.patient_id))
      .map((r) => ({
        patientId: r.patient_id,
        visitId: r.visit_id,
        visitNumber: r.visit_number,
        medicineName: r.medicine_name,
        nextReviewDate: r.next_review_date,
      }));

    sendJson(ctx.res, 200, { overdue });
  });

  // Patient photos (field & clinical photo documentation)
  router.add('GET', '/api/v1/m01/patients/:patientId/photos', (ctx) => {
    const s = requireAuth(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const pat = ctx.db
      .prepare('SELECT id, client_id FROM patients WHERE id = ? AND practice_id = ?')
      .get(ctx.params.patientId, s.practiceId) as { id: string; client_id: string } | undefined;
    if (!pat) {
      return sendJson(ctx.res, 404, { error: 'Pacient nebyl v této praxi nalezen.' });
    }
    if (s.role === 'client_portal' && pat.client_id !== s.clientId) {
      return sendJson(ctx.res, 403, { error: 'Přístup k fotografiím cizího pacienta není povolen.' });
    }

    const rows = ctx.db
      .prepare(
        `SELECT id, practice_id, patient_id, visit_id, caption, data_url, taken_at
         FROM patient_photos
         WHERE practice_id = ? AND patient_id = ?
         ORDER BY taken_at DESC`
      )
      .all(s.practiceId, pat.id) as Array<Record<string, unknown>>;

    sendJson(ctx.res, 200, {
      photos: rows.map((r) => ({
        id: String(r.id),
        practiceId: String(r.practice_id),
        patientId: String(r.patient_id),
        visitId: r.visit_id ? String(r.visit_id) : undefined,
        caption: String(r.caption),
        dataUrl: String(r.data_url),
        takenAt: String(r.taken_at),
      })),
    });
  });

  router.add('POST', '/api/v1/m01/patients/:patientId/photos', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const pat = ctx.db
      .prepare('SELECT id, uid FROM patients WHERE id = ? AND practice_id = ?')
      .get(ctx.params.patientId, s.practiceId) as { id: string; uid: string } | undefined;
    if (!pat) {
      return sendJson(ctx.res, 404, { error: 'Pacient nebyl v této praxi nalezen.' });
    }

    const b = (ctx.body ?? {}) as {
      caption?: string;
      dataUrl?: string;
      visitId?: string;
      takenAt?: string;
    };
    if (
      typeof b.dataUrl !== 'string' ||
      !b.dataUrl.startsWith('data:image/') ||
      b.dataUrl.length > 4_500_000
    ) {
      return sendJson(ctx.res, 400, {
        error: 'Neplatný obrázek (očekává se data:image/... do 4,5 MB).',
      });
    }

    const id = `pho_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const caption = (b.caption ?? '').trim() || 'Terénní fotografie';
    const takenAt = b.takenAt?.trim() || new Date().toISOString();
    const visitId = b.visitId?.trim() || null;

    ctx.db
      .prepare(
        `INSERT INTO patient_photos (id, practice_id, patient_id, visit_id, caption, data_url, taken_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, s.practiceId, pat.id, visitId, caption, b.dataUrl, takenAt);

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'patient_photo',
      entityId: id,
      action: 'ADD_PATIENT_PHOTO',
      summary: `Přidána fotografie k pacientovi ${pat.uid}: ${caption}.`,
    });

    sendJson(ctx.res, 201, {
      photo: {
        id,
        practiceId: s.practiceId,
        patientId: pat.id,
        visitId: visitId ?? undefined,
        caption,
        dataUrl: b.dataUrl,
        takenAt,
      },
    });
  });

  router.add('DELETE', '/api/v1/m01/photos/:id', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const row = ctx.db
      .prepare('SELECT id, patient_id, caption FROM patient_photos WHERE id = ? AND practice_id = ?')
      .get(ctx.params.id, s.practiceId) as
      | { id: string; patient_id: string; caption: string }
      | undefined;
    if (!row) {
      return sendJson(ctx.res, 404, { error: 'Fotografie nebyla nalezena.' });
    }

    ctx.db
      .prepare('DELETE FROM patient_photos WHERE id = ? AND practice_id = ?')
      .run(row.id, s.practiceId);

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'patient_photo',
      entityId: row.id,
      action: 'DELETE_PATIENT_PHOTO',
      summary: `Smazána fotografie (${row.caption}).`,
    });

    sendJson(ctx.res, 200, { ok: true });
  });
}
