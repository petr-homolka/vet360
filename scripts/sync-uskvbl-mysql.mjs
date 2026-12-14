#!/usr/bin/env node
/**
 * Synchronizes Czech ÚSKVBL veterinary medicines (preparations + packages + classification)
 * from data/usvkbl-vetmeds/*.json into MySQL/MariaDB.
 *
 * Usage (PowerShell):
 *   $env:MYSQL_HOST="db.example.com"; $env:MYSQL_USER="..."; $env:MYSQL_PASSWORD="..."; $env:MYSQL_DATABASE="..."
 *   node scripts/sync-uskvbl-mysql.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data', 'usvkbl-vetmeds');

const host = process.env.MYSQL_HOST;
const port = Number(process.env.MYSQL_PORT || 3306);
const user = process.env.MYSQL_USER;
const password = process.env.MYSQL_PASSWORD;
const database = process.env.MYSQL_DATABASE;

if (!host || !user || !password || !database) {
  console.error('Chybí proměnné prostředí MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE.');
  process.exit(1);
}

const prepsJson = JSON.parse(fs.readFileSync(path.join(dataDir, 'preparations.json'), 'utf8'));
const classJson = JSON.parse(fs.readFileSync(path.join(dataDir, 'classification.json'), 'utf8'));
const pkgsJson = JSON.parse(fs.readFileSync(path.join(dataDir, 'packages.json'), 'utf8'));

const subMap = new Map((classJson.terms?.substances || []).map((t) => [String(t.id), t.name]));
const spMap = new Map((classJson.terms?.species || []).map((t) => [String(t.id), t.name]));
const classByPrep = new Map(
  (classJson.preparations || []).map((p) => [String(p.id), p.classification || {}])
);

const conn = await mysql.createConnection({ host, port, user, password, database });
try {
  const preps = prepsJson.preparations || [];
  for (let i = 0; i < preps.length; i += 250) {
    const chunk = preps.slice(i, i + 250);
    const values = chunk.map((p) => {
      const cls = classByPrep.get(String(p.preparation_id)) || {};
      const species = (cls.species || []).map((id) => spMap.get(String(id)) || String(id));
      const substances = (cls.substances || []).map((id) => subMap.get(String(id)) || String(id));
      const atc = (cls.atc || []).map((c) => String(c));
      return [
        String(p.preparation_id),
        String(p.name || ''),
        p.registration_number || null,
        p.holder_name || null,
        p.registration_date || null,
        p.spc_id || null,
        p.spc_extension || null,
        JSON.stringify(species),
        JSON.stringify(substances),
        JSON.stringify(atc),
        p.cancelled_info || null,
      ];
    });
    const placeholders = values.map(() => '(?,?,?,?,?,?,?,?,?,?,?)').join(',');
    await conn.query(
      `INSERT INTO uskvbl_preparations
        (preparation_id, name, registration_number, holder_name, registration_date, spc_id, spc_extension, target_species_json, substances_json, atc_json, cancelled_info)
       VALUES ${placeholders}
       ON DUPLICATE KEY UPDATE
        name=VALUES(name),
        registration_number=VALUES(registration_number),
        holder_name=VALUES(holder_name),
        spc_id=VALUES(spc_id),
        spc_extension=VALUES(spc_extension),
        target_species_json=VALUES(target_species_json),
        substances_json=VALUES(substances_json),
        atc_json=VALUES(atc_json),
        cancelled_info=VALUES(cancelled_info)`,
      values.flat()
    );
  }

  const pkgs = pkgsJson.packages || [];
  for (let i = 0; i < pkgs.length; i += 500) {
    const chunk = pkgs.slice(i, i + 500);
    const values = chunk.map((pk) => [
      String(pk.package_code),
      String(pk.preparation_id),
      pk.package_size || null,
      pk.issue_class_id || null,
      pk.issue_class_name || null,
      pk.package_invalid_date || null,
    ]);
    const placeholders = values.map(() => '(?,?,?,?,?,?)').join(',');
    await conn.query(
      `INSERT INTO uskvbl_packages
        (package_code, preparation_id, package_size, issue_class_id, issue_class_name, package_invalid_date)
       VALUES ${placeholders}
       ON DUPLICATE KEY UPDATE
        package_size=VALUES(package_size),
        issue_class_id=VALUES(issue_class_id),
        issue_class_name=VALUES(issue_class_name),
        package_invalid_date=VALUES(package_invalid_date)`,
      values.flat()
    );
  }

  const [r1] = await conn.query('SELECT COUNT(*) AS cnt FROM uskvbl_preparations');
  const [r2] = await conn.query('SELECT COUNT(*) AS cnt FROM uskvbl_packages');
  console.log(`ÚSKVBL synchronizováno: ${r1[0].cnt} přípravků, ${r2[0].cnt} balení.`);
} finally {
  await conn.end();
}
