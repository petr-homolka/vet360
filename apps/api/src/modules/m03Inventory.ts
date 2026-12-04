import type { DatabaseSync } from 'node:sqlite';
import type { EventBus } from '@vet360/module-sdk';
import { addDaysIso, calculateWithdrawalDates } from '@vet360/shared-domain';
import { writeAuditLog } from '../db/connection.js';
import { requireClinicalStaff, requireStaff, sendJson, type ApiRouter } from '../router.js';
import { getPracticeModules } from '../routes/coreRoutes.js';

export function ensureM03Schema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS medication_batches (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      catalog_item_id TEXT,
      uskvbl_preparation_id TEXT,
      medication_name TEXT NOT NULL,
      active_substance TEXT,
      batch_number TEXT NOT NULL,
      expiration_date TEXT NOT NULL,
      opened_at TEXT,
      opened_shelf_life_days INTEGER,
      stock_qty REAL NOT NULL,
      min_stock_qty REAL NOT NULL DEFAULT 5,
      unit TEXT NOT NULL,
      food_producing_allowed INTEGER NOT NULL DEFAULT 0,
      default_withdrawal_days_meat INTEGER NOT NULL DEFAULT 0,
      default_withdrawal_days_milk INTEGER NOT NULL DEFAULT 0,
      default_withdrawal_days_eggs INTEGER NOT NULL DEFAULT 0,
      target_species_json TEXT NOT NULL DEFAULT '[]',
      supplier_name TEXT,
      received_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      batch_id TEXT NOT NULL,
      movement_type TEXT NOT NULL,
      from_location_id TEXT,
      to_location_id TEXT,
      quantity REAL NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS medication_ledger (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      visit_id TEXT,
      batch_id TEXT NOT NULL,
      medication_name TEXT NOT NULL,
      batch_number TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      is_off_label INTEGER NOT NULL DEFAULT 0,
      off_label_justification TEXT,
      withdrawal_end_meat TEXT,
      withdrawal_end_milk TEXT,
      withdrawal_end_eggs TEXT,
      recorded_at TEXT NOT NULL
    );
  `);
}

export function seedM03DemoData(db: DatabaseSync): void {
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM medication_batches').get() as { cnt: number };
  if (cnt.cnt > 0) return;

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    const stmt = db.prepare(
      `INSERT INTO medication_batches
       (id, practice_id, location_id, catalog_item_id, uskvbl_preparation_id, medication_name, active_substance, batch_number, expiration_date, opened_at, opened_shelf_life_days, stock_qty, min_stock_qty, unit, food_producing_allowed, default_withdrawal_days_meat, default_withdrawal_days_milk, default_withdrawal_days_eggs, target_species_json, supplier_name, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    // 1. Active Buscopan in Auto 1
    stmt.run(
      'bat_1', 'prac_jana', 'loc_van', 'cat_med1', '0910f7c78008d143',
      'Buscopan compositum inj.', 'Butylscopolamini bromidum', '25B14', '2027-08-31',
      null, 28, 80, 15, 'ml', 1, 12, 4, 0, JSON.stringify(['koně', 'skot']), 'Pharmavet', now
    );
    // 2. Active Meloxidyl in Home Warehouse
    stmt.run(
      'bat_2', 'prac_jana', 'loc_home', 'cat_med2', null,
      'Meloxidyl 1,5 mg/ml', 'Meloxicamum', 'MEL-902', '2027-11-30',
      null, null, 200, 30, 'ml', 0, 0, 0, 0, JSON.stringify(['psi', 'kočky']), 'Cymedica', now
    );
    // 3. Expired batch (for hard-block demo & alert)
    stmt.run(
      'bat_3_exp', 'prac_jana', 'loc_van', 'cat_med3', null,
      'Starší vakcína (prošlá)', 'Rabies', 'EXP-001', '2026-10-01',
      null, null, 4, 2, 'dávka', 0, 0, 0, 0, JSON.stringify(['psi', 'kočky']), 'Bioveta', now
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function mapBatchRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    practiceId: String(r.practice_id),
    locationId: String(r.location_id),
    catalogItemId: r.catalog_item_id ? String(r.catalog_item_id) : undefined,
    uskvblPreparationId: r.uskvbl_preparation_id ? String(r.uskvbl_preparation_id) : undefined,
    medicationName: String(r.medication_name),
    activeSubstance: r.active_substance ? String(r.active_substance) : undefined,
    batchNumber: String(r.batch_number),
    expirationDate: String(r.expiration_date),
    openedAt: r.opened_at ? String(r.opened_at) : undefined,
    openedShelfLifeDays: r.opened_shelf_life_days !== null ? Number(r.opened_shelf_life_days) : undefined,
    stockQty: Number(r.stock_qty),
    minStockQty: Number(r.min_stock_qty),
    unit: String(r.unit),
    foodProducingAllowed: Boolean(r.food_producing_allowed),
    defaultWithdrawalDaysMeat: Number(r.default_withdrawal_days_meat),
    defaultWithdrawalDaysMilk: Number(r.default_withdrawal_days_milk),
    defaultWithdrawalDaysEggs: Number(r.default_withdrawal_days_eggs),
    targetSpecies: JSON.parse(String(r.target_species_json ?? '[]')),
    supplierName: r.supplier_name ? String(r.supplier_name) : undefined,
    receivedAt: String(r.received_at),
  };
}

export function dispenseFromBatch(
  db: DatabaseSync,
  params: {
    practiceId: string;
    batchId: string;
    patientId: string;
    visitId?: string;
    quantity: number;
    onDateIso: string;
    isOffLabel?: boolean;
    offLabelJustification?: string;
    actorUserId: string;
    actorName: string;
  }
) {
  const batchRow = db
    .prepare('SELECT * FROM medication_batches WHERE id = ? AND practice_id = ?')
    .get(params.batchId, params.practiceId) as Record<string, unknown> | undefined;
  if (!batchRow) throw new Error('Šarže nebyla nalezena.');
  const batch = mapBatchRow(batchRow);

  const pat = db
    .prepare('SELECT id, is_food_producing, species_code, species_name FROM patients WHERE id = ? AND practice_id = ?')
    .get(params.patientId, params.practiceId) as
    | { id: string; is_food_producing: number; species_code: string; species_name: string }
    | undefined;
  if (!pat) throw new Error('Pacient nebyl nalezen.');

  const day = params.onDateIso.slice(0, 10);
  if (batch.expirationDate < day) {
    throw new Error(`Šarže ${batch.batchNumber} expirovala ${batch.expirationDate} a nelze ji vydat.`);
  }
  if (batch.openedAt && batch.openedShelfLifeDays) {
    const openedExp = addDaysIso(batch.openedAt.slice(0, 10), batch.openedShelfLifeDays);
    if (openedExp < day) {
      throw new Error(`Otevřená lahvička ${batch.batchNumber} je po lhůtě použitelnosti (${openedExp}).`);
    }
  }
  if (pat.is_food_producing && !batch.foodProducingAllowed) {
    throw new Error(`Léčivo ${batch.medicationName} není povoleno pro potravinová zvířata.`);
  }
  if (params.quantity <= 0 || batch.stockQty < params.quantity) {
    throw new Error(`Nedostatečný stav šarže ${batch.batchNumber} (skladem ${batch.stockQty} ${batch.unit}).`);
  }

  const withdrawals = calculateWithdrawalDates({
    visitDate: day,
    isFoodProducing: Boolean(pat.is_food_producing),
    isOffLabel: Boolean(params.isOffLabel),
    offLabelJustification: params.offLabelJustification,
    daysMeat: batch.defaultWithdrawalDaysMeat,
    daysMilk: batch.defaultWithdrawalDaysMilk,
    daysEggs: batch.defaultWithdrawalDaysEggs,
  });

  const now = new Date().toISOString();
  const ledgerId = `led_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const movId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE medication_batches SET stock_qty = ? WHERE id = ?').run(
      Number((batch.stockQty - params.quantity).toFixed(4)),
      batch.id
    );
    db.prepare(
      `INSERT INTO stock_movements (id, practice_id, batch_id, movement_type, from_location_id, quantity, note, created_at)
       VALUES (?, ?, ?, 'dispensation', ?, ?, ?, ?)`
    ).run(
      movId,
      params.practiceId,
      batch.id,
      batch.locationId,
      params.quantity,
      params.visitId ? `Návštěva ${params.visitId}` : 'Přímý výdej',
      now
    );

    db.prepare(
      `INSERT INTO medication_ledger
       (id, practice_id, patient_id, visit_id, batch_id, medication_name, batch_number, quantity, unit, is_off_label, off_label_justification, withdrawal_end_meat, withdrawal_end_milk, withdrawal_end_eggs, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      ledgerId,
      params.practiceId,
      pat.id,
      params.visitId ?? null,
      batch.id,
      batch.medicationName,
      batch.batchNumber,
      params.quantity,
      batch.unit,
      params.isOffLabel ? 1 : 0,
      params.offLabelJustification ?? null,
      withdrawals.endDateMeat ?? null,
      withdrawals.endDateMilk ?? null,
      withdrawals.endDateEggs ?? null,
      now
    );

    writeAuditLog(db, {
      practiceId: params.practiceId,
      actorUserId: params.actorUserId,
      actorName: params.actorName,
      entityType: 'medication_batch',
      entityId: batch.id,
      action: 'DISPENSE_MEDICATION',
      summary: `Výdej ${params.quantity} ${batch.unit} ${batch.medicationName} (šarže ${batch.batchNumber}) pro ${pat.id}.`,
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { ledgerId, withdrawals };
}

export function registerM03Module(
  db: DatabaseSync,
  bus: EventBus,
  router: ApiRouter
): void {
  ensureM03Schema(db);
  seedM03DemoData(db);

  function checkM03Enabled(practiceId: string, res: any): boolean {
    const flags = getPracticeModules(db, practiceId);
    if (!flags.M03) {
      sendJson(res, 403, { error: 'Modul M03 (Sklad léčiv a šarže) je pro tuto praxi vypnutý.' });
      return false;
    }
    return true;
  }

  // Event-driven loose coupling: react to visit.confirmed only when M03 is enabled
  bus.on('visit.confirmed', (payload) => {
    const flags = getPracticeModules(db, payload.practiceId);
    if (!flags.M03) return;
    for (const med of payload.medications) {
      if (!med.batchId) continue;
      dispenseFromBatch(db, {
        practiceId: payload.practiceId,
        batchId: med.batchId,
        patientId: payload.patientId,
        visitId: payload.visitId,
        quantity: med.quantity,
        onDateIso: payload.visitDate,
        isOffLabel: med.isOffLabel,
        offLabelJustification: med.offLabelJustification,
        actorUserId: 'system_event_bus',
        actorName: 'Automatický odečet z návštěvy',
      });
    }
  });

  router.add('GET', '/api/v1/m03/batches', (ctx) => {
    const s = requireStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const rows = ctx.db
      .prepare('SELECT * FROM medication_batches WHERE practice_id = ? ORDER BY expiration_date ASC')
      .all(s.practiceId) as Array<Record<string, unknown>>;
    sendJson(ctx.res, 200, { batches: rows.map(mapBatchRow) });
  });

  router.add('POST', '/api/v1/m03/batches', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as Record<string, any>;
    if (!b.medicationName || !b.batchNumber || !b.expirationDate || !b.stockQty) {
      return sendJson(ctx.res, 400, { error: 'Název, šarže, expirace a množství jsou povinné.' });
    }
    const id = `bat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    ctx.db
      .prepare(
        `INSERT INTO medication_batches
         (id, practice_id, location_id, catalog_item_id, uskvbl_preparation_id, medication_name, active_substance, batch_number, expiration_date, opened_at, opened_shelf_life_days, stock_qty, min_stock_qty, unit, food_producing_allowed, default_withdrawal_days_meat, default_withdrawal_days_milk, default_withdrawal_days_eggs, target_species_json, supplier_name, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        s.practiceId,
        b.locationId ?? 'loc_home',
        b.catalogItemId ?? null,
        b.uskvblPreparationId ?? null,
        String(b.medicationName),
        b.activeSubstance ?? null,
        String(b.batchNumber),
        String(b.expirationDate),
        b.openedAt ?? null,
        b.openedShelfLifeDays ?? null,
        Number(b.stockQty),
        Number(b.minStockQty ?? 5),
        String(b.unit ?? 'ks'),
        b.foodProducingAllowed ? 1 : 0,
        Number(b.defaultWithdrawalDaysMeat ?? 0),
        Number(b.defaultWithdrawalDaysMilk ?? 0),
        Number(b.defaultWithdrawalDaysEggs ?? 0),
        JSON.stringify(b.targetSpecies ?? []),
        b.supplierName ?? null,
        now
      );
    const created = ctx.db.prepare('SELECT * FROM medication_batches WHERE id = ?').get(id) as Record<string, unknown>;
    sendJson(ctx.res, 201, { batch: mapBatchRow(created) });
  });

  router.add('POST', '/api/v1/m03/transfer', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { batchId?: string; toLocationId?: string; quantity?: number };
    if (!b.batchId || !b.toLocationId || !b.quantity || b.quantity <= 0) {
      return sendJson(ctx.res, 400, { error: 'Neplatné parametry převodky.' });
    }
    const row = ctx.db
      .prepare('SELECT * FROM medication_batches WHERE id = ? AND practice_id = ?')
      .get(b.batchId, s.practiceId) as Record<string, unknown> | undefined;
    if (!row) return sendJson(ctx.res, 404, { error: 'Zdrojová šarže nebyla nalezena.' });
    const src = mapBatchRow(row);
    if (src.stockQty < b.quantity) {
      return sendJson(ctx.res, 400, { error: 'Nedostatečné množství pro převod.' });
    }
    const now = new Date().toISOString();
    const newId = `bat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    ctx.db.exec('BEGIN');
    try {
      ctx.db.prepare('UPDATE medication_batches SET stock_qty = ? WHERE id = ?').run(
        Number((src.stockQty - b.quantity).toFixed(4)),
        src.id
      );
      ctx.db
        .prepare(
          `INSERT INTO medication_batches
           (id, practice_id, location_id, catalog_item_id, uskvbl_preparation_id, medication_name, active_substance, batch_number, expiration_date, opened_at, opened_shelf_life_days, stock_qty, min_stock_qty, unit, food_producing_allowed, default_withdrawal_days_meat, default_withdrawal_days_milk, default_withdrawal_days_eggs, target_species_json, supplier_name, received_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          newId, s.practiceId, b.toLocationId, src.catalogItemId ?? null, src.uskvblPreparationId ?? null,
          src.medicationName, src.activeSubstance ?? null, src.batchNumber, src.expirationDate,
          src.openedAt ?? null, src.openedShelfLifeDays ?? null, b.quantity, src.minStockQty, src.unit,
          src.foodProducingAllowed ? 1 : 0, src.defaultWithdrawalDaysMeat, src.defaultWithdrawalDaysMilk,
          src.defaultWithdrawalDaysEggs, JSON.stringify(src.targetSpecies), src.supplierName ?? null, now
        );
      ctx.db.exec('COMMIT');
    } catch (err) {
      ctx.db.exec('ROLLBACK');
      throw err;
    }
    sendJson(ctx.res, 200, { ok: true, transferredBatchId: newId });
  });

  router.add('POST', '/api/v1/m03/dispense', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as any;
    try {
      const result = dispenseFromBatch(ctx.db, {
        practiceId: s.practiceId,
        batchId: b.batchId,
        patientId: b.patientId,
        visitId: b.visitId,
        quantity: Number(b.quantity),
        onDateIso: b.onDateIso ?? new Date().toISOString(),
        isOffLabel: Boolean(b.isOffLabel),
        offLabelJustification: b.offLabelJustification,
        actorUserId: s.userId,
        actorName: s.fullName,
      });
      sendJson(ctx.res, 201, result);
    } catch (err: any) {
      sendJson(ctx.res, 400, { error: err?.message ?? 'Výdej se nezdařil.' });
    }
  });

  router.add('GET', '/api/v1/m03/ledger', (ctx) => {
    const s = requireStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const rows = ctx.db
      .prepare('SELECT * FROM medication_ledger WHERE practice_id = ? ORDER BY recorded_at DESC')
      .all(s.practiceId) as Array<Record<string, unknown>>;
    sendJson(ctx.res, 200, {
      ledger: rows.map((r) => ({
        id: String(r.id),
        practiceId: String(r.practice_id),
        patientId: String(r.patient_id),
        visitId: r.visit_id ? String(r.visit_id) : undefined,
        batchId: String(r.batch_id),
        medicationName: String(r.medication_name),
        batchNumber: String(r.batch_number),
        quantity: Number(r.quantity),
        unit: String(r.unit),
        isOffLabel: Boolean(r.is_off_label),
        offLabelJustification: r.off_label_justification ? String(r.off_label_justification) : undefined,
        withdrawalEndMeat: r.withdrawal_end_meat ? String(r.withdrawal_end_meat) : undefined,
        withdrawalEndMilk: r.withdrawal_end_milk ? String(r.withdrawal_end_milk) : undefined,
        withdrawalEndEggs: r.withdrawal_end_eggs ? String(r.withdrawal_end_eggs) : undefined,
        recordedAt: String(r.recorded_at),
      })),
    });
  });
}
