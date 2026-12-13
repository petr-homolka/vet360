import type { DatabaseSync } from 'node:sqlite';
import type { EventBus } from '@vet360/module-sdk';
import {
  addDaysIso,
  calculateWithdrawalDates,
  computeSaleFromMarkup,
  roundMoney,
  type CatalogItem,
  type CatalogItemType,
} from '@vet360/shared-domain';
import { parseCatalogImportInput, type ParsedImportRow } from '../catalogImportParser.js';
import { writeAuditLog } from '../db/connection.js';
import { requireClinicalStaff, requireStaff, sendJson, type ApiRouter } from '../router.js';
import { getPracticeModules } from '../routes/coreRoutes.js';
import { buildUskvblSpcUrl } from '../uskvblSpcParser.js';

type InventoryCategory = 'MEDICATION' | 'MATERIAL' | 'OTHER';
const VALID_INV_CATEGORIES = new Set<InventoryCategory>(['MEDICATION', 'MATERIAL', 'OTHER']);

function safeJsonArray<T>(raw: unknown): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(String(raw));
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function ensureM03Schema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS medication_batches (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      item_category TEXT NOT NULL DEFAULT 'MEDICATION',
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
      purchase_price_net REAL,
      document_ref TEXT,
      notes TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      food_producing_allowed INTEGER NOT NULL DEFAULT 0,
      default_withdrawal_days_meat INTEGER NOT NULL DEFAULT 0,
      default_withdrawal_days_milk INTEGER NOT NULL DEFAULT 0,
      default_withdrawal_days_eggs INTEGER NOT NULL DEFAULT 0,
      target_species_json TEXT NOT NULL DEFAULT '[]',
      supplier_name TEXT,
      is_controlled_substance INTEGER NOT NULL DEFAULT 0,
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
      unit_cost_net REAL,
      document_ref TEXT,
      actor_name TEXT,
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

  const batchCols = db.prepare('PRAGMA table_info(medication_batches)').all() as Array<{ name: string }>;
  const ensureBatchCol = (name: string, ddl: string) => {
    if (!batchCols.some((c) => c.name === name)) {
      db.exec(`ALTER TABLE medication_batches ADD COLUMN ${name} ${ddl};`);
    }
  };
  ensureBatchCol('item_category', "TEXT NOT NULL DEFAULT 'MEDICATION'");
  ensureBatchCol('purchase_price_net', 'REAL');
  ensureBatchCol('document_ref', 'TEXT');
  ensureBatchCol('notes', 'TEXT');
  ensureBatchCol('is_active', 'INTEGER NOT NULL DEFAULT 1');
  ensureBatchCol('is_controlled_substance', 'INTEGER NOT NULL DEFAULT 0');

  const movCols = db.prepare('PRAGMA table_info(stock_movements)').all() as Array<{ name: string }>;
  const ensureMovCol = (name: string, ddl: string) => {
    if (!movCols.some((c) => c.name === name)) {
      db.exec(`ALTER TABLE stock_movements ADD COLUMN ${name} ${ddl};`);
    }
  };
  ensureMovCol('unit_cost_net', 'REAL');
  ensureMovCol('document_ref', 'TEXT');
  ensureMovCol('actor_name', 'TEXT');
}

function ensureM03EnhancedDemoData(db: DatabaseSync): void {
  const now = new Date().toISOString();

  // Fix / enrich existing seeded demo batches on both fresh & live DBs
  db.prepare(
    `UPDATE medication_batches
     SET uskvbl_preparation_id = '0910f7c78008e854',
         active_substance = 'Butylscopolaminii bromidum, Metamizolum natricum',
         target_species_json = '["koně","telata"]',
         supplier_name = 'Cymedica CZ',
         purchase_price_net = COALESCE(purchase_price_net, 26),
         document_ref = COALESCE(document_ref, 'DL-2026-1012'),
         item_category = 'MEDICATION'
     WHERE id = 'bat_1' AND practice_id = 'prac_jana'
       AND (uskvbl_preparation_id IS NULL OR uskvbl_preparation_id = '0910f7c78008d143')`
  ).run();

  db.prepare(
    `UPDATE medication_batches
     SET uskvbl_preparation_id = '0910f7c7800f3aec',
         target_species_json = '["psi"]',
         supplier_name = 'Samohýl Vet a.s.',
         purchase_price_net = COALESCE(purchase_price_net, 17.5),
         document_ref = COALESCE(document_ref, 'DL-SM-884'),
         item_category = 'MEDICATION'
     WHERE id = 'bat_2' AND practice_id = 'prac_jana'
       AND uskvbl_preparation_id IS NULL`
  ).run();

  db.prepare(
    `UPDATE medication_batches
     SET catalog_item_id = CASE WHEN catalog_item_id = 'cat_med3' THEN NULL ELSE catalog_item_id END,
         purchase_price_net = COALESCE(purchase_price_net, 85),
         document_ref = COALESCE(document_ref, 'DL-BIO-2025-18'),
         item_category = 'MEDICATION'
     WHERE id = 'bat_3_exp' AND practice_id = 'prac_jana'`
  ).run();

  const hasJanaBatches = db
    .prepare("SELECT COUNT(*) AS cnt FROM medication_batches WHERE practice_id = 'prac_jana'")
    .get() as { cnt: number };
  if (hasJanaBatches.cnt === 0) return;

  const matCnt = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM medication_batches WHERE practice_id = 'prac_jana' AND item_category = 'MATERIAL'"
    )
    .get() as { cnt: number };
  if (matCnt.cnt === 0) {
    db.prepare(
      `INSERT OR IGNORE INTO medication_batches
       (id, practice_id, location_id, item_category, catalog_item_id, uskvbl_preparation_id, medication_name, active_substance, batch_number, expiration_date, opened_at, opened_shelf_life_days, stock_qty, min_stock_qty, unit, purchase_price_net, document_ref, notes, is_active, food_producing_allowed, default_withdrawal_days_meat, default_withdrawal_days_milk, default_withdrawal_days_eggs, target_species_json, supplier_name, received_at)
       VALUES (?, 'prac_jana', 'loc_home', 'MATERIAL', 'cat_mat1', NULL, 'Jednorázová stříkačka + jehla', NULL, 'BB-2608', '2029-08-31', NULL, NULL, 180, 50, 'ks', 6.5, 'DL-BB-412', 'Sterilní balení po 100 ks', 1, 0, 0, 0, 0, '[]', 'B. Braun Medical', ?)`
    ).run('bat_mat_1', now);
  }

  const othCnt = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM medication_batches WHERE practice_id = 'prac_jana' AND item_category = 'OTHER'"
    )
    .get() as { cnt: number };
  if (othCnt.cnt === 0) {
    db.prepare(
      `INSERT OR IGNORE INTO medication_batches
       (id, practice_id, location_id, item_category, catalog_item_id, uskvbl_preparation_id, medication_name, active_substance, batch_number, expiration_date, opened_at, opened_shelf_life_days, stock_qty, min_stock_qty, unit, purchase_price_net, document_ref, notes, is_active, food_producing_allowed, default_withdrawal_days_meat, default_withdrawal_days_milk, default_withdrawal_days_eggs, target_species_json, supplier_name, received_at)
       VALUES (?, 'prac_jana', 'loc_home', 'OTHER', 'cat_oth1', NULL, 'Veterinární dieta – konzultace a balení', NULL, 'VD-2604', '2027-04-30', NULL, NULL, 9, 4, 'bal', 460, 'DL-VD-098', 'Gastrointestinální dieta 2 kg', 1, 0, 0, 0, 0, '[]', 'VetDiet CZ s.r.o.', ?)`
    ).run('bat_oth_1', now);
  }

  const movCnt = db
    .prepare("SELECT COUNT(*) AS cnt FROM stock_movements WHERE practice_id = 'prac_jana'")
    .get() as { cnt: number };
  if (movCnt.cnt === 0) {
    const insMov = db.prepare(
      `INSERT OR IGNORE INTO stock_movements
       (id, practice_id, batch_id, movement_type, from_location_id, to_location_id, quantity, unit_cost_net, document_ref, actor_name, note, created_at)
       VALUES (?, 'prac_jana', ?, 'receipt', NULL, ?, ?, ?, ?, 'MVDr. Jana Nováková', ?, ?)`
    );
    insMov.run('mov_demo_1', 'bat_1', 'loc_van', 80, 26, 'DL-2026-1012', 'Podzimní závoz do Auta 1', '2026-10-15T08:45:00.000Z');
    insMov.run('mov_demo_2', 'bat_2', 'loc_home', 200, 17.5, 'DL-SM-884', 'Příjem na Hlavní sklad', '2026-09-20T14:15:00.000Z');
    insMov.run('mov_demo_3', 'bat_mat_1', 'loc_home', 180, 6.5, 'DL-BB-412', 'Příjem spotřebního materiálu', '2026-08-04T09:00:00.000Z');
    insMov.run('mov_demo_4', 'bat_oth_1', 'loc_home', 9, 460, 'DL-VD-098', 'Příjem veterinární diety', '2026-04-01T10:00:00.000Z');
  }
}

function ensureControlledSubstanceDemo(db: DatabaseSync): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO medication_batches
     (id, practice_id, location_id, item_category, medication_name, active_substance, batch_number, expiration_date, opened_at, opened_shelf_life_days, stock_qty, min_stock_qty, unit, purchase_price_net, document_ref, notes, is_active, food_producing_allowed, default_withdrawal_days_meat, default_withdrawal_days_milk, default_withdrawal_days_eggs, target_species_json, supplier_name, is_controlled_substance, received_at)
     VALUES (?, 'prac_jana', 'loc_van', 'MEDICATION', ?, ?, ?, '2028-03-31', null, 28, 30, 10, 'ml', 42, 'OPIAT-2026-01', 'Evidence návykových látek — trezor / uzamčený kufr', 1, 0, 0, 0, 0, '["psi","kočky","koně"]', 'Vetoquinol', 1, ?)`
  ).run(
    'bat_controlled_ket_1',
    'Narketan 100 mg/ml inj. (Ketamin)',
    'Ketaminum (návyková látka)',
    'KET-26A',
    now
  );

  db.prepare(
    `UPDATE medication_batches
     SET is_controlled_substance = 1
     WHERE is_controlled_substance = 0
       AND (LOWER(medication_name) LIKE '%ketamin%'
            OR LOWER(medication_name) LIKE '%narketan%'
            OR LOWER(medication_name) LIKE '%butorfanol%'
            OR LOWER(medication_name) LIKE '%torbugesic%'
            OR LOWER(medication_name) LIKE '%diazepam%')`
  ).run();
}

export function seedM03DemoData(db: DatabaseSync): void {
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM medication_batches').get() as { cnt: number };
  if (cnt.cnt === 0) {
    const now = new Date().toISOString();
    db.exec('BEGIN');
    try {
      const stmt = db.prepare(
        `INSERT INTO medication_batches
         (id, practice_id, location_id, item_category, catalog_item_id, uskvbl_preparation_id, medication_name, active_substance, batch_number, expiration_date, opened_at, opened_shelf_life_days, stock_qty, min_stock_qty, unit, purchase_price_net, document_ref, notes, is_active, food_producing_allowed, default_withdrawal_days_meat, default_withdrawal_days_milk, default_withdrawal_days_eggs, target_species_json, supplier_name, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`
      );

      // 1. Active Buscopan in Auto 1
      stmt.run(
        'bat_1', 'prac_jana', 'loc_van', 'MEDICATION', 'cat_med1', '0910f7c78008e854',
        'Buscopan compositum inj.', 'Butylscopolaminii bromidum, Metamizolum natricum', '25B14', '2027-08-31',
        null, 28, 80, 15, 'ml', 26, 'DL-2026-1012', null, 1, 12, 4, 0, JSON.stringify(['koně', 'telata']), 'Cymedica CZ', now
      );
      // 2. Active Meloxidyl in Home Warehouse
      stmt.run(
        'bat_2', 'prac_jana', 'loc_home', 'MEDICATION', 'cat_med2', '0910f7c7800f3aec',
        'Meloxidyl 1,5 mg/ml', 'Meloxicamum', 'MEL-902', '2027-11-30',
        null, null, 200, 30, 'ml', 17.5, 'DL-SM-884', null, 0, 0, 0, 0, JSON.stringify(['psi']), 'Samohýl Vet a.s.', now
      );
      // 3. Expired batch (for hard-block demo & alert)
      stmt.run(
        'bat_3_exp', 'prac_jana', 'loc_van', 'MEDICATION', null, null,
        'Starší vakcína (prošlá)', 'Rabies', 'EXP-001', '2026-10-01',
        null, null, 4, 2, 'dávka', 85, 'DL-BIO-2025-18', null, 0, 0, 0, 0, JSON.stringify(['psi', 'kočky']), 'Bioveta', now
      );

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  ensureM03EnhancedDemoData(db);
  ensureControlledSubstanceDemo(db);
}

function mapBatchRow(r: Record<string, unknown>) {
  const catRaw = String(r.item_category ?? 'MEDICATION');
  const itemCategory = (VALID_INV_CATEGORIES.has(catRaw as InventoryCategory) ? catRaw : 'MEDICATION') as InventoryCategory;
  return {
    id: String(r.id),
    practiceId: String(r.practice_id),
    locationId: String(r.location_id),
    itemCategory,
    catalogItemId: r.catalog_item_id ? String(r.catalog_item_id) : undefined,
    uskvblPreparationId: r.uskvbl_preparation_id ? String(r.uskvbl_preparation_id) : undefined,
    medicationName: String(r.medication_name),
    activeSubstance: r.active_substance ? String(r.active_substance) : undefined,
    batchNumber: String(r.batch_number),
    expirationDate: String(r.expiration_date),
    openedAt: r.opened_at ? String(r.opened_at) : undefined,
    openedShelfLifeDays:
      r.opened_shelf_life_days !== null && r.opened_shelf_life_days !== undefined
        ? Number(r.opened_shelf_life_days)
        : undefined,
    stockQty: Number(r.stock_qty),
    minStockQty: Number(r.min_stock_qty),
    unit: String(r.unit),
    purchasePriceNet:
      r.purchase_price_net !== null && r.purchase_price_net !== undefined
        ? Number(r.purchase_price_net)
        : undefined,
    documentRef: r.document_ref ? String(r.document_ref) : undefined,
    notes: r.notes ? String(r.notes) : undefined,
    isActive: r.is_active === undefined ? true : Boolean(r.is_active),
    foodProducingAllowed: Boolean(r.food_producing_allowed),
    defaultWithdrawalDaysMeat: Number(r.default_withdrawal_days_meat),
    defaultWithdrawalDaysMilk: Number(r.default_withdrawal_days_milk),
    defaultWithdrawalDaysEggs: Number(r.default_withdrawal_days_eggs),
    targetSpecies: safeJsonArray<string>(r.target_species_json),
    supplierName: r.supplier_name ? String(r.supplier_name) : undefined,
    isControlledSubstance: Boolean(r.is_controlled_substance),
    receivedAt: String(r.received_at),
  };
}

function enrichBatchRows(db: DatabaseSync, rows: Array<Record<string, unknown>>) {
  const prepById = db.prepare('SELECT * FROM uskvbl_preparations WHERE preparation_id = ? LIMIT 1');
  const catPrepById = db.prepare('SELECT uskvbl_preparation_id FROM catalog_items WHERE id = ? LIMIT 1');
  const prepByName = db.prepare(
    `SELECT * FROM uskvbl_preparations
     WHERE LOWER(name) LIKE ?
     ORDER BY CASE WHEN LOWER(name) = ? THEN 0 WHEN LOWER(name) LIKE ? THEN 1 ELSE 2 END, LENGTH(name) ASC
     LIMIT 1`
  );
  const cache = new Map<string, Record<string, unknown> | null>();

  return rows.map((raw) => {
    const base = mapBatchRow(raw);
    if (base.itemCategory !== 'MEDICATION') return base;

    let resolvedPrepId = base.uskvblPreparationId ?? '';
    if (!resolvedPrepId && base.catalogItemId) {
      const catRow = catPrepById.get(base.catalogItemId) as { uskvbl_preparation_id?: string } | undefined;
      if (catRow?.uskvbl_preparation_id) resolvedPrepId = String(catRow.uskvbl_preparation_id);
    }

    const cacheKey = `${resolvedPrepId}|${base.medicationName}`;
    let prep = cache.get(cacheKey);
    if (prep === undefined) {
      let found: Record<string, unknown> | undefined;
      if (resolvedPrepId) {
        found = prepById.get(resolvedPrepId) as Record<string, unknown> | undefined;
      }
      if (!found && base.medicationName.length >= 4) {
        const cleanWords = base.medicationName.replace(/\([^)]*\)/g, ' ').trim().split(/\s+/).filter(Boolean);
        const firstTwo = cleanWords.slice(0, 2).join(' ').toLowerCase();
        const firstOne = (cleanWords[0] ?? '').toLowerCase();
        if (firstTwo.length >= 4) {
          found = prepByName.get(`%${firstTwo}%`, firstTwo, `${firstTwo}%`) as Record<string, unknown> | undefined;
        }
        if (
          !found &&
          firstOne.length >= 4 &&
          !['starší', 'starsi', 'vakcína', 'vakcina', 'tablety', 'roztok', 'suspenze'].includes(firstOne)
        ) {
          found = prepByName.get(`%${firstOne}%`, firstOne, `${firstOne}%`) as Record<string, unknown> | undefined;
        }
      }
      prep = found ?? null;
      cache.set(cacheKey, prep);
    }

    if (!prep) return base;

    const prepSpecies = safeJsonArray<string>(prep.target_species_json);
    const prepSubstances = safeJsonArray<string>(prep.substances_json);
    const spcUrl = buildUskvblSpcUrl(
      prep.spc_id ? String(prep.spc_id) : undefined,
      prep.spc_extension ? String(prep.spc_extension) : undefined
    );

    return {
      ...base,
      uskvblPreparationId: base.uskvblPreparationId ?? String(prep.preparation_id),
      uskvblRegistrationNumber: prep.registration_number ? String(prep.registration_number) : undefined,
      uskvblHolderName: prep.holder_name ? String(prep.holder_name) : undefined,
      uskvblSpcUrl: spcUrl,
      uskvblSpcExtension: prep.spc_extension ? String(prep.spc_extension) : undefined,
      uskvblCancelledInfo: prep.cancelled_info ? String(prep.cancelled_info) : undefined,
      substances: prepSubstances.length > 0 ? prepSubstances : undefined,
      activeSubstance:
        base.activeSubstance ?? (prepSubstances.length > 0 ? prepSubstances.join(', ') : undefined),
      targetSpecies: prepSpecies.length > 0 ? prepSpecies : base.targetSpecies,
    };
  });
}

function syncBatchReceiptToCatalog(
  db: DatabaseSync,
  params: {
    practiceId: string;
    catalogItemId?: string;
    code?: string;
    medicationName: string;
    itemCategory: InventoryCategory;
    unit: string;
    purchasePriceNet: number;
    vatRate?: 0 | 12 | 21;
    salePriceNet?: number;
    quantity?: number;
    supplierName?: string;
    documentRef?: string;
    batchNumber?: string;
    effectiveDate: string;
    uskvblPreparationId?: string;
    activeSubstance?: string;
    recalculateSalePrice?: boolean;
    createIfMissing?: boolean;
  }
): { catalogItemId?: string; updated: boolean; created: boolean } {
  const now = new Date().toISOString();
  let catRow: Record<string, unknown> | undefined;

  if (params.catalogItemId) {
    catRow = db
      .prepare('SELECT * FROM catalog_items WHERE id = ? AND practice_id = ? AND is_active = 1 LIMIT 1')
      .get(params.catalogItemId, params.practiceId) as Record<string, unknown> | undefined;
  }
  if (!catRow && params.code) {
    catRow = db
      .prepare('SELECT * FROM catalog_items WHERE LOWER(code) = LOWER(?) AND practice_id = ? AND is_active = 1 LIMIT 1')
      .get(params.code.trim(), params.practiceId) as Record<string, unknown> | undefined;
  }
  if (!catRow) {
    catRow = db
      .prepare('SELECT * FROM catalog_items WHERE LOWER(name) = LOWER(?) AND practice_id = ? AND is_active = 1 LIMIT 1')
      .get(params.medicationName.trim(), params.practiceId) as Record<string, unknown> | undefined;
  }

  const purchaseNet = roundMoney(params.purchasePriceNet);

  if (!catRow) {
    if (!params.createIfMissing) return { updated: false, created: false };
    const newId = `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const prefix = params.itemCategory === 'MEDICATION' ? 'MED' : params.itemCategory === 'MATERIAL' ? 'MAT' : 'OST';
    const genCode = (params.code?.trim() || `${prefix}-${Math.random().toString(36).slice(2, 6)}`).toUpperCase();
    const vat = params.vatRate ?? (params.itemCategory === 'MEDICATION' ? 12 : 21);
    const saleNet =
      params.salePriceNet !== undefined
        ? roundMoney(params.salePriceNet)
        : computeSaleFromMarkup(purchaseNet, 50);
    const marginPct = purchaseNet > 0 ? roundMoney(((saleNet - purchaseNet) / purchaseNet) * 100) : 50;

    db.prepare(
      `INSERT INTO catalog_items
       (id, practice_id, code, name, item_type, unit, unit_price_net, vat_rate,
        purchase_price_net, pricing_mode, margin_pct, supplier_name, notes,
        uskvbl_preparation_id, uskvbl_registration_number, issue_class_name,
        dispensing_mode, active_substance, atc_vet, is_active, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'markup_pct', ?, ?, NULL, ?, NULL, NULL, NULL, ?, NULL, 1, ?)`
    ).run(
      newId,
      params.practiceId,
      genCode,
      params.medicationName.trim(),
      params.itemCategory,
      params.unit || 'ks',
      saleNet,
      vat,
      purchaseNet,
      marginPct,
      params.supplierName ?? null,
      params.uskvblPreparationId ?? null,
      params.activeSubstance ?? null,
      now
    );

    const insHist = db.prepare(
      `INSERT INTO catalog_price_history
       (id, practice_id, catalog_item_id, price_kind, effective_date, unit_price_net, quantity, supplier_name, document_ref, batch_number, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insHist.run(
      `cph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      params.practiceId,
      newId,
      'purchase',
      params.effectiveDate,
      purchaseNet,
      params.quantity ?? null,
      params.supplierName ?? null,
      params.documentRef ?? null,
      params.batchNumber ?? null,
      'Příjem na sklad',
      now
    );
    insHist.run(
      `cph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}s`,
      params.practiceId,
      newId,
      'sale',
      params.effectiveDate,
      saleNet,
      null,
      null,
      params.documentRef ?? null,
      null,
      'Výchozí přirážka +50 % při příjmu na sklad',
      now
    );
    return { catalogItemId: newId, updated: false, created: true };
  }

  const targetId = String(catRow.id);
  const pricingMode = String(catRow.pricing_mode ?? 'fixed');
  const marginPct = catRow.margin_pct !== null && catRow.margin_pct !== undefined ? Number(catRow.margin_pct) : null;
  const oldSaleNet = Number(catRow.unit_price_net);
  let nextSaleNet = oldSaleNet;

  if (pricingMode === 'markup_pct' && marginPct !== null && params.recalculateSalePrice !== false) {
    nextSaleNet = computeSaleFromMarkup(purchaseNet, marginPct);
  } else if (params.salePriceNet !== undefined) {
    nextSaleNet = roundMoney(params.salePriceNet);
  }

  db.prepare(
    `UPDATE catalog_items
     SET purchase_price_net = ?,
         unit_price_net = ?,
         supplier_name = COALESCE(?, supplier_name),
         uskvbl_preparation_id = COALESCE(uskvbl_preparation_id, ?),
         active_substance = COALESCE(active_substance, ?),
         updated_at = ?
     WHERE id = ? AND practice_id = ?`
  ).run(
    purchaseNet,
    nextSaleNet,
    params.supplierName ?? null,
    params.uskvblPreparationId ?? null,
    params.activeSubstance ?? null,
    now,
    targetId,
    params.practiceId
  );

  const insHist = db.prepare(
    `INSERT INTO catalog_price_history
     (id, practice_id, catalog_item_id, price_kind, effective_date, unit_price_net, quantity, supplier_name, document_ref, batch_number, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insHist.run(
    `cph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    params.practiceId,
    targetId,
    'purchase',
    params.effectiveDate,
    purchaseNet,
    params.quantity ?? null,
    params.supplierName ?? null,
    params.documentRef ?? null,
    params.batchNumber ?? null,
    'Příjem na sklad',
    now
  );

  if (Math.abs(nextSaleNet - oldSaleNet) >= 0.01) {
    insHist.run(
      `cph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}s`,
      params.practiceId,
      targetId,
      'sale',
      params.effectiveDate,
      nextSaleNet,
      null,
      null,
      params.documentRef ?? null,
      null,
      'Přecenění z příjmu na sklad',
      now
    );
  }

  return { catalogItemId: targetId, updated: true, created: false };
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
    .prepare('SELECT * FROM medication_batches WHERE id = ? AND practice_id = ? AND is_active = 1')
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
      `INSERT INTO stock_movements
       (id, practice_id, batch_id, movement_type, from_location_id, quantity, unit_cost_net, document_ref, actor_name, note, created_at)
       VALUES (?, ?, ?, 'dispensation', ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      movId,
      params.practiceId,
      batch.id,
      batch.locationId,
      params.quantity,
      batch.purchasePriceNet ?? null,
      params.visitId ?? null,
      params.actorName,
      params.visitId ? `Návštěva ${params.visitId}` : 'Přímý výdej pacientovi',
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
      .prepare(
        'SELECT * FROM medication_batches WHERE practice_id = ? AND is_active = 1 ORDER BY expiration_date ASC'
      )
      .all(s.practiceId) as Array<Record<string, unknown>>;
    sendJson(ctx.res, 200, { batches: enrichBatchRows(ctx.db, rows) });
  });

  router.add('POST', '/api/v1/m03/batches', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as Record<string, any>;
    if (!b.medicationName || !b.batchNumber || !b.expirationDate || b.stockQty === undefined) {
      return sendJson(ctx.res, 400, { error: 'Název, šarže, expirace a množství jsou povinné.' });
    }
    const stockQty = Number(b.stockQty);
    if (!Number.isFinite(stockQty) || stockQty <= 0) {
      return sendJson(ctx.res, 400, { error: 'Množství musí být kladné číslo.' });
    }

    const itemCategory = (
      VALID_INV_CATEGORIES.has(String(b.itemCategory) as InventoryCategory)
        ? String(b.itemCategory)
        : 'MEDICATION'
    ) as InventoryCategory;
    const purchasePriceNet =
      b.purchasePriceNet !== undefined && b.purchasePriceNet !== '' && Number.isFinite(Number(b.purchasePriceNet))
        ? roundMoney(Number(b.purchasePriceNet))
        : undefined;
    const unit = String(b.unit ?? 'ks');
    const locationId = String(b.locationId ?? 'loc_home');
    const documentRef = b.documentRef ? String(b.documentRef).trim() : undefined;
    const supplierName = b.supplierName ? String(b.supplierName).trim() : undefined;
    const id = `bat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const movId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    const effectiveDate = typeof b.receivedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.receivedDate)
      ? b.receivedDate
      : now.slice(0, 10);

    let linkedCatalogId: string | undefined = b.catalogItemId ? String(b.catalogItemId) : undefined;
    let catalogSynced = false;

    ctx.db.exec('BEGIN');
    try {
      if (b.syncToCatalog !== false && purchasePriceNet !== undefined) {
        const synced = syncBatchReceiptToCatalog(ctx.db, {
          practiceId: s.practiceId,
          catalogItemId: linkedCatalogId,
          medicationName: String(b.medicationName),
          itemCategory,
          unit,
          purchasePriceNet,
          quantity: stockQty,
          supplierName,
          documentRef,
          batchNumber: String(b.batchNumber),
          effectiveDate,
          uskvblPreparationId: b.uskvblPreparationId ? String(b.uskvblPreparationId) : undefined,
          activeSubstance: b.activeSubstance ? String(b.activeSubstance) : undefined,
          recalculateSalePrice: b.recalculateSalePrice !== false,
          createIfMissing: false,
        });
        if (synced.catalogItemId) {
          linkedCatalogId = synced.catalogItemId;
          catalogSynced = synced.updated || synced.created;
        }
      }

      ctx.db
        .prepare(
          `INSERT INTO medication_batches
           (id, practice_id, location_id, item_category, catalog_item_id, uskvbl_preparation_id, medication_name, active_substance, batch_number, expiration_date, opened_at, opened_shelf_life_days, stock_qty, min_stock_qty, unit, purchase_price_net, document_ref, notes, is_active, food_producing_allowed, default_withdrawal_days_meat, default_withdrawal_days_milk, default_withdrawal_days_eggs, target_species_json, supplier_name, is_controlled_substance, received_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          s.practiceId,
          locationId,
          itemCategory,
          linkedCatalogId ?? null,
          b.uskvblPreparationId ?? null,
          String(b.medicationName).trim(),
          b.activeSubstance ?? null,
          String(b.batchNumber).trim(),
          String(b.expirationDate).slice(0, 10),
          b.openedAt ?? null,
          b.openedShelfLifeDays !== undefined && b.openedShelfLifeDays !== '' ? Number(b.openedShelfLifeDays) : null,
          stockQty,
          Number(b.minStockQty ?? 5),
          unit,
          purchasePriceNet ?? null,
          documentRef ?? null,
          b.notes ? String(b.notes).trim() : null,
          b.foodProducingAllowed ? 1 : 0,
          Number(b.defaultWithdrawalDaysMeat ?? 0),
          Number(b.defaultWithdrawalDaysMilk ?? 0),
          Number(b.defaultWithdrawalDaysEggs ?? 0),
          JSON.stringify(Array.isArray(b.targetSpecies) ? b.targetSpecies : []),
          supplierName ?? null,
          b.isControlledSubstance ? 1 : 0,
          now
        );

      ctx.db
        .prepare(
          `INSERT INTO stock_movements
           (id, practice_id, batch_id, movement_type, from_location_id, to_location_id, quantity, unit_cost_net, document_ref, actor_name, note, created_at)
           VALUES (?, ?, ?, 'receipt', NULL, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          movId,
          s.practiceId,
          id,
          locationId,
          stockQty,
          purchasePriceNet ?? null,
          documentRef ?? null,
          s.fullName,
          supplierName ? `Příjem od ${supplierName}` : 'Příjem šarže na sklad',
          now
        );

      writeAuditLog(ctx.db, {
        practiceId: s.practiceId,
        actorUserId: s.userId,
        actorName: s.fullName,
        entityType: 'medication_batch',
        entityId: id,
        action: 'RECEIVE_BATCH',
        summary: `Příjem ${stockQty} ${unit} ${b.medicationName} (šarže ${b.batchNumber}).`,
      });
      ctx.db.exec('COMMIT');
    } catch (err) {
      ctx.db.exec('ROLLBACK');
      throw err;
    }

    const created = ctx.db.prepare('SELECT * FROM medication_batches WHERE id = ?').get(id) as Record<string, unknown>;
    const [enriched] = enrichBatchRows(ctx.db, [created]);
    sendJson(ctx.res, 201, { batch: enriched, catalogSynced });
  });

  router.add('PATCH', '/api/v1/m03/batches/:id', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const existingRow = ctx.db
      .prepare('SELECT * FROM medication_batches WHERE id = ? AND practice_id = ? AND is_active = 1')
      .get(ctx.params.id, s.practiceId) as Record<string, unknown> | undefined;
    if (!existingRow) return sendJson(ctx.res, 404, { error: 'Šarže nebyla nalezena.' });
    const existing = mapBatchRow(existingRow);
    const b = (ctx.body ?? {}) as Record<string, any>;
    const now = new Date().toISOString();

    const nextCategory =
      b.itemCategory !== undefined && VALID_INV_CATEGORIES.has(String(b.itemCategory) as InventoryCategory)
        ? (String(b.itemCategory) as InventoryCategory)
        : existing.itemCategory;
    const nextQty =
      b.stockQty !== undefined && Number.isFinite(Number(b.stockQty)) && Number(b.stockQty) >= 0
        ? Number(b.stockQty)
        : existing.stockQty;
    const nextMin =
      b.minStockQty !== undefined && Number.isFinite(Number(b.minStockQty)) && Number(b.minStockQty) >= 0
        ? Number(b.minStockQty)
        : existing.minStockQty;
    const nextPurchase =
      b.purchasePriceNet === null || b.purchasePriceNet === ''
        ? undefined
        : b.purchasePriceNet !== undefined && Number.isFinite(Number(b.purchasePriceNet))
          ? roundMoney(Number(b.purchasePriceNet))
          : existing.purchasePriceNet;
    const nextOpenedAt =
      b.openedAt === null || b.openedAt === ''
        ? null
        : typeof b.openedAt === 'string'
          ? b.openedAt.slice(0, 10)
          : existing.openedAt ?? null;
    const nextShelfLife =
      b.openedShelfLifeDays === null || b.openedShelfLifeDays === ''
        ? null
        : b.openedShelfLifeDays !== undefined
          ? Number(b.openedShelfLifeDays)
          : existing.openedShelfLifeDays ?? null;

    ctx.db.exec('BEGIN');
    try {
      ctx.db
        .prepare(
          `UPDATE medication_batches
           SET location_id = ?,
               item_category = ?,
               catalog_item_id = ?,
               uskvbl_preparation_id = ?,
               medication_name = ?,
               active_substance = ?,
               batch_number = ?,
               expiration_date = ?,
               opened_at = ?,
               opened_shelf_life_days = ?,
               stock_qty = ?,
               min_stock_qty = ?,
               unit = ?,
               purchase_price_net = ?,
               document_ref = ?,
               notes = ?,
               food_producing_allowed = ?,
               default_withdrawal_days_meat = ?,
               default_withdrawal_days_milk = ?,
               default_withdrawal_days_eggs = ?,
               target_species_json = ?,
               supplier_name = ?
           WHERE id = ? AND practice_id = ?`
        )
        .run(
          b.locationId ? String(b.locationId) : existing.locationId,
          nextCategory,
          b.catalogItemId !== undefined ? b.catalogItemId || null : existing.catalogItemId ?? null,
          b.uskvblPreparationId !== undefined ? b.uskvblPreparationId || null : existing.uskvblPreparationId ?? null,
          b.medicationName ? String(b.medicationName).trim() : existing.medicationName,
          b.activeSubstance !== undefined ? b.activeSubstance || null : existing.activeSubstance ?? null,
          b.batchNumber ? String(b.batchNumber).trim() : existing.batchNumber,
          b.expirationDate ? String(b.expirationDate).slice(0, 10) : existing.expirationDate,
          nextOpenedAt,
          nextShelfLife,
          nextQty,
          nextMin,
          b.unit ? String(b.unit).trim() : existing.unit,
          nextPurchase ?? null,
          b.documentRef !== undefined ? (b.documentRef ? String(b.documentRef).trim() : null) : existing.documentRef ?? null,
          b.notes !== undefined ? (b.notes ? String(b.notes).trim() : null) : existing.notes ?? null,
          b.foodProducingAllowed !== undefined ? (b.foodProducingAllowed ? 1 : 0) : existing.foodProducingAllowed ? 1 : 0,
          b.defaultWithdrawalDaysMeat !== undefined ? Number(b.defaultWithdrawalDaysMeat) : existing.defaultWithdrawalDaysMeat,
          b.defaultWithdrawalDaysMilk !== undefined ? Number(b.defaultWithdrawalDaysMilk) : existing.defaultWithdrawalDaysMilk,
          b.defaultWithdrawalDaysEggs !== undefined ? Number(b.defaultWithdrawalDaysEggs) : existing.defaultWithdrawalDaysEggs,
          Array.isArray(b.targetSpecies) ? JSON.stringify(b.targetSpecies) : JSON.stringify(existing.targetSpecies),
          b.supplierName !== undefined ? (b.supplierName ? String(b.supplierName).trim() : null) : existing.supplierName ?? null,
          existing.id,
          s.practiceId
        );

      if (Math.abs(nextQty - existing.stockQty) >= 0.0001) {
        const diff = Number((nextQty - existing.stockQty).toFixed(4));
        ctx.db
          .prepare(
            `INSERT INTO stock_movements
             (id, practice_id, batch_id, movement_type, from_location_id, to_location_id, quantity, unit_cost_net, document_ref, actor_name, note, created_at)
             VALUES (?, ?, ?, 'adjustment', ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            s.practiceId,
            existing.id,
            existing.locationId,
            existing.locationId,
            Math.abs(diff),
            nextPurchase ?? null,
            existing.documentRef ?? null,
            s.fullName,
            `Korekce stavu (${existing.stockQty} → ${nextQty} ${existing.unit})`,
            now
          );
      }

      ctx.db.exec('COMMIT');
    } catch (err) {
      ctx.db.exec('ROLLBACK');
      throw err;
    }

    const updated = ctx.db.prepare('SELECT * FROM medication_batches WHERE id = ?').get(existing.id) as Record<string, unknown>;
    const [enriched] = enrichBatchRows(ctx.db, [updated]);
    sendJson(ctx.res, 200, { batch: enriched });
  });

  router.add('DELETE', '/api/v1/m03/batches/:id', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const row = ctx.db
      .prepare('SELECT id, medication_name, batch_number FROM medication_batches WHERE id = ? AND practice_id = ? AND is_active = 1')
      .get(ctx.params.id, s.practiceId) as { id: string; medication_name: string; batch_number: string } | undefined;
    if (!row) return sendJson(ctx.res, 404, { error: 'Šarže nebyla nalezena.' });

    ctx.db.prepare('UPDATE medication_batches SET is_active = 0 WHERE id = ? AND practice_id = ?').run(row.id, s.practiceId);
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'medication_batch',
      entityId: row.id,
      action: 'DELETE_BATCH',
      summary: `Odstranění šarže ${row.batch_number} (${row.medication_name}) ze skladu.`,
    });
    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('POST', '/api/v1/m03/transfer', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { batchId?: string; toLocationId?: string; quantity?: number; note?: string };
    if (!b.batchId || !b.toLocationId || !b.quantity || b.quantity <= 0) {
      return sendJson(ctx.res, 400, { error: 'Neplatné parametry převodky.' });
    }
    const row = ctx.db
      .prepare('SELECT * FROM medication_batches WHERE id = ? AND practice_id = ? AND is_active = 1')
      .get(b.batchId, s.practiceId) as Record<string, unknown> | undefined;
    if (!row) return sendJson(ctx.res, 404, { error: 'Zdrojová šarže nebyla nalezena.' });
    const src = mapBatchRow(row);
    if (src.locationId === b.toLocationId) {
      return sendJson(ctx.res, 400, { error: 'Cílový sklad musí být odlišný od zdrojového.' });
    }
    if (src.stockQty < b.quantity) {
      return sendJson(ctx.res, 400, { error: 'Nedostatečné množství pro převod.' });
    }
    const now = new Date().toISOString();
    const newId = `bat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const movId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    ctx.db.exec('BEGIN');
    try {
      ctx.db.prepare('UPDATE medication_batches SET stock_qty = ? WHERE id = ?').run(
        Number((src.stockQty - b.quantity).toFixed(4)),
        src.id
      );
      ctx.db
        .prepare(
          `INSERT INTO medication_batches
           (id, practice_id, location_id, item_category, catalog_item_id, uskvbl_preparation_id, medication_name, active_substance, batch_number, expiration_date, opened_at, opened_shelf_life_days, stock_qty, min_stock_qty, unit, purchase_price_net, document_ref, notes, is_active, food_producing_allowed, default_withdrawal_days_meat, default_withdrawal_days_milk, default_withdrawal_days_eggs, target_species_json, supplier_name, is_controlled_substance, received_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          newId,
          s.practiceId,
          b.toLocationId,
          src.itemCategory,
          src.catalogItemId ?? null,
          src.uskvblPreparationId ?? null,
          src.medicationName,
          src.activeSubstance ?? null,
          src.batchNumber,
          src.expirationDate,
          src.openedAt ?? null,
          src.openedShelfLifeDays ?? null,
          b.quantity,
          src.minStockQty,
          src.unit,
          src.purchasePriceNet ?? null,
          src.documentRef ?? null,
          src.notes ?? null,
          src.foodProducingAllowed ? 1 : 0,
          src.defaultWithdrawalDaysMeat,
          src.defaultWithdrawalDaysMilk,
          src.defaultWithdrawalDaysEggs,
          JSON.stringify(src.targetSpecies),
          src.supplierName ?? null,
          src.isControlledSubstance ? 1 : 0,
          now
        );
      ctx.db
        .prepare(
          `INSERT INTO stock_movements
           (id, practice_id, batch_id, movement_type, from_location_id, to_location_id, quantity, unit_cost_net, document_ref, actor_name, note, created_at)
           VALUES (?, ?, ?, 'transfer', ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          movId,
          s.practiceId,
          newId,
          src.locationId,
          b.toLocationId,
          b.quantity,
          src.purchasePriceNet ?? null,
          src.documentRef ?? null,
          s.fullName,
          b.note?.trim() || `Převodka šarže ${src.batchNumber}`,
          now
        );
      ctx.db.exec('COMMIT');
    } catch (err) {
      ctx.db.exec('ROLLBACK');
      throw err;
    }
    sendJson(ctx.res, 200, { ok: true, transferredBatchId: newId });
  });

  router.add('POST', '/api/v1/m03/write-off', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { batchId?: string; quantity?: number; reason?: string; note?: string };
    if (!b.batchId) return sendJson(ctx.res, 400, { error: 'Chybí identifikátor šarže.' });

    const row = ctx.db
      .prepare('SELECT * FROM medication_batches WHERE id = ? AND practice_id = ? AND is_active = 1')
      .get(b.batchId, s.practiceId) as Record<string, unknown> | undefined;
    if (!row) return sendJson(ctx.res, 404, { error: 'Šarže nebyla nalezena.' });
    const batch = mapBatchRow(row);

    const qty = b.quantity !== undefined ? Number(b.quantity) : batch.stockQty;
    if (!Number.isFinite(qty) || qty <= 0 || qty > batch.stockQty) {
      return sendJson(ctx.res, 400, {
        error: `Neplatné množství pro odpis (skladem ${batch.stockQty} ${batch.unit}).`,
      });
    }

    const now = new Date().toISOString();
    const movId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextQty = Number((batch.stockQty - qty).toFixed(4));
    const reason = b.reason?.trim() || 'Odpis / likvidace šarže';
    const extraNote = b.note?.trim();
    const combinedNote = extraNote ? `${reason} — ${extraNote}` : reason;

    ctx.db.exec('BEGIN');
    try {
      ctx.db.prepare('UPDATE medication_batches SET stock_qty = ? WHERE id = ?').run(nextQty, batch.id);
      ctx.db
        .prepare(
          `INSERT INTO stock_movements
           (id, practice_id, batch_id, movement_type, from_location_id, to_location_id, quantity, unit_cost_net, document_ref, actor_name, note, created_at)
           VALUES (?, ?, ?, 'write_off', ?, NULL, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          movId,
          s.practiceId,
          batch.id,
          batch.locationId,
          qty,
          batch.purchasePriceNet ?? null,
          batch.documentRef ?? null,
          s.fullName,
          combinedNote,
          now
        );
      writeAuditLog(ctx.db, {
        practiceId: s.practiceId,
        actorUserId: s.userId,
        actorName: s.fullName,
        entityType: 'medication_batch',
        entityId: batch.id,
        action: 'WRITE_OFF_BATCH',
        summary: `Odpis / likvidace ${qty} ${batch.unit} ${batch.medicationName} (šarže ${batch.batchNumber}): ${combinedNote}.`,
      });
      ctx.db.exec('COMMIT');
    } catch (err) {
      ctx.db.exec('ROLLBACK');
      throw err;
    }

    const updated = ctx.db.prepare('SELECT * FROM medication_batches WHERE id = ?').get(batch.id) as Record<string, unknown>;
    const [enriched] = enrichBatchRows(ctx.db, [updated]);
    sendJson(ctx.res, 200, { ok: true, batch: enriched });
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

  router.add('GET', '/api/v1/m03/movements', (ctx) => {
    const s = requireStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const rows = ctx.db
      .prepare(
        `SELECT m.*, b.medication_name, b.batch_number, b.unit, b.item_category
         FROM stock_movements m
         LEFT JOIN medication_batches b ON b.id = m.batch_id
         WHERE m.practice_id = ?
         ORDER BY m.created_at DESC
         LIMIT 200`
      )
      .all(s.practiceId) as Array<Record<string, unknown>>;

    sendJson(ctx.res, 200, {
      movements: rows.map((r) => ({
        id: String(r.id),
        practiceId: String(r.practice_id),
        batchId: String(r.batch_id),
        movementType: String(r.movement_type),
        fromLocationId: r.from_location_id ? String(r.from_location_id) : undefined,
        toLocationId: r.to_location_id ? String(r.to_location_id) : undefined,
        quantity: Number(r.quantity),
        unitCostNet: r.unit_cost_net !== null && r.unit_cost_net !== undefined ? Number(r.unit_cost_net) : undefined,
        documentRef: r.document_ref ? String(r.document_ref) : undefined,
        actorName: r.actor_name ? String(r.actor_name) : undefined,
        medicationName: r.medication_name ? String(r.medication_name) : undefined,
        batchNumber: r.batch_number ? String(r.batch_number) : undefined,
        unit: r.unit ? String(r.unit) : undefined,
        itemCategory: r.item_category ? (String(r.item_category) as InventoryCategory) : undefined,
        note: r.note ? String(r.note) : undefined,
        createdAt: String(r.created_at),
      })),
    });
  });

  router.add('POST', '/api/v1/m03/import/parse', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as {
      fileName?: string;
      contentBase64?: string;
      rawText?: string;
      defaultType?: CatalogItemType;
    };

    const rawCatalog = ctx.db
      .prepare('SELECT * FROM catalog_items WHERE practice_id = ? AND is_active = 1')
      .all(s.practiceId) as Array<Record<string, unknown>>;
    const catalogList: CatalogItem[] = rawCatalog.map((r) => ({
      id: String(r.id),
      practiceId: String(r.practice_id),
      code: String(r.code),
      name: String(r.name),
      itemType: String(r.item_type) as CatalogItemType,
      unit: String(r.unit),
      unitPriceNet: Number(r.unit_price_net),
      vatRate: (Number(r.vat_rate) === 0 || Number(r.vat_rate) === 12 ? Number(r.vat_rate) : 21) as 0 | 12 | 21,
      isActive: true,
      updatedAt: String(r.updated_at),
    }));

    const parsed = parseCatalogImportInput({
      fileName: b.fileName,
      contentBase64: b.contentBase64,
      rawText: b.rawText,
      defaultItemType: b.defaultType ?? 'MEDICATION',
      existingCatalog: catalogList,
    });
    sendJson(ctx.res, 200, parsed);
  });

  router.add('POST', '/api/v1/m03/import/commit', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as {
      locationId?: string;
      effectiveDate?: string;
      defaultExpirationDate?: string;
      supplierName?: string;
      documentRef?: string;
      syncToCatalog?: boolean;
      recalculateSalePrices?: boolean;
      rows?: Array<Partial<ParsedImportRow> & { expirationDate?: string; batchNumber?: string }>;
    };

    const rows = Array.isArray(b.rows) ? b.rows : [];
    if (rows.length === 0) {
      return sendJson(ctx.res, 400, { error: 'Vyberte alespoň jednu položku k příjmu na sklad.' });
    }

    const locationId = b.locationId ? String(b.locationId) : 'loc_home';
    const now = new Date().toISOString();
    const effectiveDate =
      typeof b.effectiveDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.effectiveDate)
        ? b.effectiveDate
        : now.slice(0, 10);
    const defaultExp =
      typeof b.defaultExpirationDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.defaultExpirationDate)
        ? b.defaultExpirationDate
        : addDaysIso(effectiveDate, 365);

    let createdBatches = 0;
    let syncedCatalogCount = 0;

    ctx.db.exec('BEGIN');
    try {
      for (let idx = 0; idx < rows.length; idx++) {
        const r = rows[idx];
        const name = String(r.name ?? '').trim();
        if (!name) continue;
        const qty = r.quantity !== undefined && Number(r.quantity) > 0 ? Number(r.quantity) : 1;
        const unit = String(r.unit ?? 'ks').trim() || 'ks';
        const rawCat = String(r.itemType ?? 'MEDICATION');
        const itemCategory = (
          rawCat === 'MATERIAL' ? 'MATERIAL' : rawCat === 'OTHER' ? 'OTHER' : 'MEDICATION'
        ) as InventoryCategory;
        const expDate =
          typeof r.expirationDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.expirationDate)
            ? r.expirationDate
            : defaultExp;
        const batchNo =
          r.batchNumber?.trim() || `DL-${effectiveDate.replace(/-/g, '').slice(2)}-${idx + 1}`;
        const purchaseNet =
          r.purchasePriceNet !== undefined && Number.isFinite(Number(r.purchasePriceNet))
            ? roundMoney(Number(r.purchasePriceNet))
            : undefined;
        const supplier = r.supplierName?.trim() || b.supplierName?.trim() || undefined;
        const docRef = b.documentRef?.trim() || undefined;

        let catalogItemId = r.matchedItemId ? String(r.matchedItemId) : undefined;
        if (b.syncToCatalog !== false && purchaseNet !== undefined) {
          const synced = syncBatchReceiptToCatalog(ctx.db, {
            practiceId: s.practiceId,
            catalogItemId,
            code: r.code,
            medicationName: name,
            itemCategory,
            unit,
            purchasePriceNet: purchaseNet,
            vatRate: r.vatRate === 0 || r.vatRate === 12 ? r.vatRate : itemCategory === 'MEDICATION' ? 12 : 21,
            salePriceNet: r.salePriceNet,
            quantity: qty,
            supplierName: supplier,
            documentRef: docRef,
            batchNumber: batchNo,
            effectiveDate,
            recalculateSalePrice: b.recalculateSalePrices !== false,
            createIfMissing: true,
          });
          if (synced.catalogItemId) catalogItemId = synced.catalogItemId;
          if (synced.updated || synced.created) syncedCatalogCount++;
        }

        const batId = `bat_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
        const movId = `mov_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`;

        ctx.db
          .prepare(
            `INSERT INTO medication_batches
             (id, practice_id, location_id, item_category, catalog_item_id, uskvbl_preparation_id, medication_name, active_substance, batch_number, expiration_date, opened_at, opened_shelf_life_days, stock_qty, min_stock_qty, unit, purchase_price_net, document_ref, notes, is_active, food_producing_allowed, default_withdrawal_days_meat, default_withdrawal_days_milk, default_withdrawal_days_eggs, target_species_json, supplier_name, received_at)
             VALUES (?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, NULL, NULL, ?, 5, ?, ?, ?, NULL, 1, 0, 0, 0, 0, '[]', ?, ?)`
          )
          .run(
            batId,
            s.practiceId,
            locationId,
            itemCategory,
            catalogItemId ?? null,
            name,
            batchNo,
            expDate,
            qty,
            unit,
            purchaseNet ?? null,
            docRef ?? null,
            supplier ?? null,
            now
          );

        ctx.db
          .prepare(
            `INSERT INTO stock_movements
             (id, practice_id, batch_id, movement_type, from_location_id, to_location_id, quantity, unit_cost_net, document_ref, actor_name, note, created_at)
             VALUES (?, ?, ?, 'receipt', NULL, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            movId,
            s.practiceId,
            batId,
            locationId,
            qty,
            purchaseNet ?? null,
            docRef ?? null,
            s.fullName,
            docRef ? `Import dodacího listu ${docRef}` : 'Import dodacího listu',
            now
          );

        createdBatches++;
      }

      writeAuditLog(ctx.db, {
        practiceId: s.practiceId,
        actorUserId: s.userId,
        actorName: s.fullName,
        entityType: 'medication_batch',
        entityId: 'import',
        action: 'IMPORT_BATCHES',
        summary: `Hromadný příjem ${createdBatches} šarží na sklad (synchronizace ceníku: ${syncedCatalogCount}).`,
      });
      ctx.db.exec('COMMIT');
    } catch (err) {
      ctx.db.exec('ROLLBACK');
      throw err;
    }

    sendJson(ctx.res, 200, { createdBatches, syncedCatalogCount });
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

  // Kniha návykových látek (controlled substances: opiates, anesthetics, ketamine...)
  router.add('GET', '/api/v1/m03/controlled-book', (ctx) => {
    const s = requireStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const controlledBatches = ctx.db
      .prepare(
        `SELECT * FROM medication_batches
         WHERE practice_id = ? AND is_active = 1
           AND (is_controlled_substance = 1
                OR LOWER(medication_name) LIKE '%ketamin%'
                OR LOWER(medication_name) LIKE '%narketan%'
                OR LOWER(medication_name) LIKE '%butorfanol%'
                OR LOWER(medication_name) LIKE '%torbugesic%'
                OR LOWER(medication_name) LIKE '%diazepam%')
         ORDER BY medication_name ASC, expiration_date ASC`
      )
      .all(s.practiceId) as Array<Record<string, unknown>>;

    const batchIds = controlledBatches.map((b) => String(b.id));
    let ledgerEntries: Array<Record<string, unknown>> = [];
    if (batchIds.length > 0) {
      const placeholders = batchIds.map(() => '?').join(',');
      ledgerEntries = ctx.db
        .prepare(
          `SELECT l.*, p.name AS patient_name, p.uid AS patient_uid
           FROM medication_ledger l
           LEFT JOIN patients p ON p.id = l.patient_id AND p.practice_id = l.practice_id
           WHERE l.practice_id = ? AND l.batch_id IN (${placeholders})
           ORDER BY l.recorded_at DESC`
        )
        .all(s.practiceId, ...batchIds) as Array<Record<string, unknown>>;
    }

    sendJson(ctx.res, 200, {
      batches: enrichBatchRows(ctx.db, controlledBatches),
      entries: ledgerEntries.map((r) => ({
        id: String(r.id),
        patientId: String(r.patient_id),
        patientName: r.patient_name ? String(r.patient_name) : String(r.patient_id),
        patientUid: r.patient_uid ? String(r.patient_uid) : '',
        batchId: String(r.batch_id),
        medicationName: String(r.medication_name),
        batchNumber: String(r.batch_number),
        quantity: Number(r.quantity),
        unit: String(r.unit),
        recordedAt: String(r.recorded_at),
      })),
    });
  });

  // Ranní příprava auta (van prep checklist for today's route & stock health)
  router.add('GET', '/api/v1/m03/van-prep', (ctx) => {
    const s = requireStaff(ctx);
    if (!s || !checkM03Enabled(s.practiceId, ctx.res)) return;
    const rawDate = ctx.query.get('date');
    const dateParam = (rawDate ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateParam) || Number.isNaN(Date.parse(`${dateParam}T00:00:00Z`))) {
      return sendJson(ctx.res, 400, { error: 'Neplatný formát data (očekává se YYYY-MM-DD).' });
    }
    const soonIso = addDaysIso(dateParam, 30);

    const hasCalendarTable = Boolean(
      ctx.db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='calendar_events'")
        .get()
    );
    const scheduledVisits = hasCalendarTable
      ? (ctx.db
          .prepare(
            `SELECT e.id, e.title, e.start_at, e.address, p.name AS patient_name, p.species_name
             FROM calendar_events e
             LEFT JOIN patients p ON p.id = e.patient_id AND p.practice_id = e.practice_id
             WHERE e.practice_id = ? AND e.layer = 'vet_work' AND e.status != 'cancelled'
               AND substr(e.start_at, 1, 10) = ?
             ORDER BY e.start_at ASC`
          )
          .all(s.practiceId, dateParam) as Array<Record<string, unknown>>)
      : [];

    const allBatches = ctx.db
      .prepare(
        `SELECT b.*, loc.name AS location_name, loc.type AS location_type
         FROM medication_batches b
         LEFT JOIN locations loc ON loc.id = b.location_id AND loc.practice_id = b.practice_id
         WHERE b.practice_id = ? AND b.is_active = 1
         ORDER BY b.expiration_date ASC`
      )
      .all(s.practiceId) as Array<Record<string, unknown>>;

    const vanBatches = allBatches.filter(
      (b) => String(b.location_type ?? '') === 'mobile_van' || /auto|vůz/i.test(String(b.location_name ?? ''))
    );
    const warehouseBatches = allBatches.filter(
      (b) => String(b.location_type ?? '') !== 'mobile_van' && !/auto|vůz/i.test(String(b.location_name ?? ''))
    );

    const lowStockVanBatches = vanBatches
      .filter((b) => Number(b.stock_qty) <= Number(b.min_stock_qty))
      .map((b) => ({
        id: String(b.id),
        medicationName: String(b.medication_name),
        batchNumber: String(b.batch_number),
        stockQty: Number(b.stock_qty),
        minStockQty: Number(b.min_stock_qty),
        unit: String(b.unit),
        locationName: String(b.location_name ?? b.location_id),
      }));

    const expiringSoonBatches = allBatches
      .filter((b) => String(b.expiration_date).slice(0, 10) <= soonIso && Number(b.stock_qty) > 0)
      .map((b) => ({
        id: String(b.id),
        medicationName: String(b.medication_name),
        batchNumber: String(b.batch_number),
        expirationDate: String(b.expiration_date),
        stockQty: Number(b.stock_qty),
        unit: String(b.unit),
        locationName: String(b.location_name ?? b.location_id),
      }));

    const suggestedTransfers = lowStockVanBatches.map((low) => {
      const source = warehouseBatches.find(
        (w) =>
          String(w.medication_name).toLowerCase() === low.medicationName.toLowerCase() &&
          Number(w.stock_qty) > 1
      );
      return {
        medicationName: low.medicationName,
        neededQty: Math.max(1, Math.ceil(low.minStockQty - low.stockQty + 2)),
        unit: low.unit,
        targetVan: low.locationName,
        sourceWarehouse: source ? String(source.location_name ?? 'Centrální sklad') : null,
      };
    });

    sendJson(ctx.res, 200, {
      date: dateParam,
      scheduledVisits: scheduledVisits.map((v) => ({
        id: String(v.id),
        title: String(v.title),
        startAt: String(v.start_at),
        address: v.address ? String(v.address) : undefined,
        patientName: v.patient_name ? String(v.patient_name) : undefined,
        speciesName: v.species_name ? String(v.species_name) : undefined,
      })),
      lowStockVanBatches,
      expiringSoonBatches,
      suggestedTransfers,
    });
  });
}
