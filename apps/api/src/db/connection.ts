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

  const coreSql = fs.readFileSync(path.join(__dirname, 'schema.sqlite.sql'), 'utf8');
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
