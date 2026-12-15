import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');

  const schemaCandidates = [
    path.join(__dirname, 'schema.sqlite.sql'),
    path.resolve(__dirname, '..', '..', 'src', 'db', 'schema.sqlite.sql'),
  ];
  const schemaPath = schemaCandidates.find((p) => fs.existsSync(p));
  if (!schemaPath) {
    throw new Error('Soubor schema.sqlite.sql nebyl nalezen.');
  }
  const coreSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(coreSql);

  const patientCols = db.prepare('PRAGMA table_info(patients)').all() as Array<{ name: string }>;
  if (!patientCols.some((c) => c.name === 'custom_tabs_json')) {
    db.exec("ALTER TABLE patients ADD COLUMN custom_tabs_json TEXT NOT NULL DEFAULT '[]';");
  }

  const practiceCols = db.prepare('PRAGMA table_info(practices)').all() as Array<{ name: string }>;
  const ensurePracticeCol = (name: string, ddl: string) => {
    if (!practiceCols.some((c) => c.name === name)) {
      db.exec(`ALTER TABLE practices ADD COLUMN ${name} ${ddl};`);
    }
  };
  ensurePracticeCol('website', 'TEXT');
  ensurePracticeCol('street', 'TEXT');
  ensurePracticeCol('city', 'TEXT');
  ensurePracticeCol('zip', 'TEXT');
  ensurePracticeCol('country', "TEXT DEFAULT 'Česká republika'");

  const calCols = db.prepare('PRAGMA table_info(calendar_events)').all() as Array<{ name: string }>;
  const ensureCalCol = (name: string, ddl: string) => {
    if (!calCols.some((c) => c.name === name)) {
      db.exec(`ALTER TABLE calendar_events ADD COLUMN ${name} ${ddl};`);
    }
  };
  ensureCalCol('event_kind', "TEXT NOT NULL DEFAULT 'field_visit'");
  ensureCalCol('include_in_route', 'INTEGER NOT NULL DEFAULT 0');
  ensureCalCol('address', 'TEXT');
  ensureCalCol('gps_lat', 'REAL');
  ensureCalCol('gps_lng', 'REAL');
  ensureCalCol('is_private', 'INTEGER NOT NULL DEFAULT 0');
  ensureCalCol('is_completed', 'INTEGER NOT NULL DEFAULT 0');
  ensureCalCol('external_uid', 'TEXT');
  ensureCalCol('sync_source', "TEXT NOT NULL DEFAULT 'vet360'");

  const clientCols = db.prepare('PRAGMA table_info(clients)').all() as Array<{ name: string }>;
  const ensureClientCol = (name: string, ddl: string) => {
    if (!clientCols.some((c) => c.name === name)) {
      db.exec(`ALTER TABLE clients ADD COLUMN ${name} ${ddl};`);
    }
  };
  ensureClientCol('phone_secondary', 'TEXT');
  ensureClientCol('fax', 'TEXT');
  ensureClientCol('data_box_id', 'TEXT');
  ensureClientCol('website', 'TEXT');
  ensureClientCol('bank_account', 'TEXT');
  ensureClientCol('preferred_payment_method', 'TEXT');
  ensureClientCol('due_days', 'INTEGER');
  ensureClientCol('tags_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureClientCol('contacts_json', "TEXT NOT NULL DEFAULT '[]'");

  const catalogCols = db.prepare('PRAGMA table_info(catalog_items)').all() as Array<{ name: string }>;
  const ensureCatalogCol = (name: string, ddl: string) => {
    if (!catalogCols.some((c) => c.name === name)) {
      db.exec(`ALTER TABLE catalog_items ADD COLUMN ${name} ${ddl};`);
    }
  };
  ensureCatalogCol('purchase_price_net', 'REAL');
  ensureCatalogCol('pricing_mode', "TEXT NOT NULL DEFAULT 'fixed'");
  ensureCatalogCol('margin_pct', 'REAL');
  ensureCatalogCol('supplier_name', 'TEXT');
  ensureCatalogCol('notes', 'TEXT');

  db.exec(`
    CREATE TABLE IF NOT EXISTS catalog_price_history (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      catalog_item_id TEXT NOT NULL,
      price_kind TEXT NOT NULL,
      effective_date TEXT NOT NULL,
      unit_price_net REAL NOT NULL,
      quantity REAL,
      supplier_name TEXT,
      document_ref TEXT,
      batch_number TEXT,
      note TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (practice_id) REFERENCES practices(id),
      FOREIGN KEY (catalog_item_id) REFERENCES catalog_items(id)
    );
    CREATE INDEX IF NOT EXISTS idx_cat_price_hist_item_date
      ON catalog_price_history(practice_id, catalog_item_id, price_kind, effective_date DESC);

    CREATE TABLE IF NOT EXISTS uskvbl_spc_cache (
      preparation_id TEXT PRIMARY KEY,
      spc_url TEXT,
      spc_extension TEXT,
      status TEXT NOT NULL,
      note TEXT,
      sections_json TEXT NOT NULL DEFAULT '[]',
      full_text TEXT,
      fetched_at TEXT NOT NULL
    );
  `);

  return db;
}

export function writeAuditLog(
  db: DatabaseSync,
  entry: {
    practiceId: string;
    actorUserId: string;
    actorName: string;
    entityType: string;
    entityId: string;
    action: string;
    summary: string;
  }
): void {
  const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  db.prepare(
    `INSERT INTO audit_logs (id, practice_id, actor_user_id, actor_name, entity_type, entity_id, action, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    entry.practiceId,
    entry.actorUserId,
    entry.actorName,
    entry.entityType,
    entry.entityId,
    entry.action,
    entry.summary,
    new Date().toISOString()
  );
}
