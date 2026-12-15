import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_MODULE_FLAGS } from '@vet360/module-sdk';
import { buildPatientQrUrl, buildPatientUid } from '@vet360/shared-domain';
import { hashPassword } from '../auth.js';

interface RawPrep {
  preparation_id: string;
  name: string;
  registration_number?: string;
  holder_name?: string;
  registration_date?: string;
  spc_id?: string;
  spc_extension?: string;
}

interface RawPackage {
  package_code: string;
  preparation_id: string;
  package_size?: string;
  issue_class_id?: string;
  issue_class_name?: string;
  package_invalid_date?: string | null;
}

interface RawClassification {
  preparations: Array<{
    id: string;
    classification: {
      substances?: string[];
      species?: string[];
      atc?: string[];
    };
  }>;
  terms: {
    substances: Array<{ id: string; name: string }>;
    species: Array<{ id: string; name: string }>;
    atc: Array<{ id: string; name: string }>;
  };
}

export function seedUskvblRegistry(db: DatabaseSync, usvkblDir: string): number {
  const countRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM uskvbl_preparations')
    .get() as { cnt: number };
  if (countRow.cnt > 0) return countRow.cnt;

  const prepFile = path.join(usvkblDir, 'preparations.json');
  const pkgFile = path.join(usvkblDir, 'packages.json');
  const clsFile = path.join(usvkblDir, 'classification.json');
  const regFile = path.join(usvkblDir, 'registration-events.json');

  if (!fs.existsSync(prepFile)) return 0;

  const prepData = JSON.parse(fs.readFileSync(prepFile, 'utf8')) as {
    preparations: RawPrep[];
  };
  const pkgData = fs.existsSync(pkgFile)
    ? (JSON.parse(fs.readFileSync(pkgFile, 'utf8')) as { packages: RawPackage[] })
    : { packages: [] };

  const speciesById = new Map<string, string>();
  const substanceById = new Map<string, string>();
  const atcById = new Map<string, string>();
  const prepClsMap = new Map<
    string,
    { species: string[]; substances: string[]; atc: string[] }
  >();

  if (fs.existsSync(clsFile)) {
    const cls = JSON.parse(fs.readFileSync(clsFile, 'utf8')) as RawClassification;
    for (const s of cls.terms.species) speciesById.set(s.id, s.name);
    for (const sub of cls.terms.substances) substanceById.set(sub.id, sub.name);
    for (const a of cls.terms.atc) atcById.set(a.id, `${a.id} ${a.name}`);
    for (const p of cls.preparations) {
      prepClsMap.set(p.id, {
        species: (p.classification.species ?? []).map((id) => speciesById.get(id) ?? id),
        substances: (p.classification.substances ?? []).map(
          (id) => substanceById.get(id) ?? id
        ),
        atc: (p.classification.atc ?? []).map((id) => atcById.get(id) ?? id),
      });
    }
  }

  const cancelledByRegNo = new Map<string, string>();
  if (fs.existsSync(regFile)) {
    const reg = JSON.parse(fs.readFileSync(regFile, 'utf8')) as {
      events?: Array<{
        type: string;
        registration_number?: string;
        occurred_in?: string;
      }>;
    };
    for (const ev of reg.events ?? []) {
      if (ev.type === 'registration_cancelled' && ev.registration_number) {
        cancelledByRegNo.set(
          ev.registration_number,
          `Zrušena registrace (${ev.occurred_in ?? 'Věstník ÚSKVBL'})`
        );
      }
    }
  }

  db.exec('BEGIN');
  try {
    const insertPrep = db.prepare(
      `INSERT OR IGNORE INTO uskvbl_preparations
       (preparation_id, name, registration_number, holder_name, registration_date, spc_id, spc_extension, target_species_json, substances_json, atc_json, cancelled_info)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const p of prepData.preparations) {
      const cls = prepClsMap.get(p.preparation_id);
      insertPrep.run(
        p.preparation_id,
        p.name,
        p.registration_number ?? null,
        p.holder_name ?? null,
        p.registration_date ?? null,
        p.spc_id ?? null,
        p.spc_extension ?? null,
        JSON.stringify(cls?.species ?? []),
        JSON.stringify(cls?.substances ?? []),
        JSON.stringify(cls?.atc ?? []),
        p.registration_number ? (cancelledByRegNo.get(p.registration_number) ?? null) : null
      );
    }

    const insertPkg = db.prepare(
      `INSERT OR IGNORE INTO uskvbl_packages
       (package_code, preparation_id, package_size, issue_class_id, issue_class_name, package_invalid_date)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const pkg of pkgData.packages) {
      insertPkg.run(
        pkg.package_code,
        pkg.preparation_id,
        pkg.package_size ?? '',
        pkg.issue_class_id ?? '',
        pkg.issue_class_name ?? '',
        pkg.package_invalid_date ?? null
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return prepData.preparations.length;
}

export function seedCoreDemoData(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM practices').get() as {
    cnt: number;
  };
  const now = new Date().toISOString();

  const ensureCatalogPricingDemoData = () => {
    // Fix / ensure official USKVBL links on demo medications even on existing DBs
    db.prepare(
      `UPDATE catalog_items
       SET uskvbl_preparation_id = '0910f7c78008e854',
           uskvbl_registration_number = '96/032/00-C',
           active_substance = 'Butylscopolaminii bromidum, Metamizolum natricum',
           updated_at = ?
       WHERE id = 'cat_med1' AND practice_id = 'prac_jana'
         AND (uskvbl_preparation_id IS NULL OR uskvbl_preparation_id = '0910f7c78008d143')`
    ).run(now);
    db.prepare(
      `UPDATE catalog_items
       SET uskvbl_preparation_id = '0910f7c7800f3aec',
           uskvbl_registration_number = 'EU/2/06/070',
           updated_at = ?
       WHERE id = 'cat_med2' AND practice_id = 'prac_jana' AND uskvbl_preparation_id IS NULL`
    ).run(now);
    db.prepare(
      `UPDATE catalog_items
       SET uskvbl_preparation_id = '0910f7c78049e7e2',
           uskvbl_registration_number = '96/023/17-C',
           active_substance = 'Praziquantelum, Pyranteli embonas',
           updated_at = ?
       WHERE id = 'cat_med3' AND practice_id = 'prac_jana' AND uskvbl_preparation_id IS NULL`
    ).run(now);

    const hasHistory = db
      .prepare('SELECT COUNT(*) AS cnt FROM catalog_price_history WHERE practice_id = ?')
      .get('prac_jana') as { cnt: number };
    if (hasHistory.cnt > 0) return;

    const hasOther = db
      .prepare("SELECT COUNT(*) AS cnt FROM catalog_items WHERE practice_id = 'prac_jana' AND item_type = 'OTHER'")
      .get() as { cnt: number };
    if (hasOther.cnt === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO catalog_items
         (id, practice_id, code, name, item_type, unit, unit_price_net, vat_rate, purchase_price_net, pricing_mode, margin_pct, supplier_name, notes, is_active, updated_at)
         VALUES (?, ?, ?, ?, 'OTHER', ?, ?, 21, ?, 'markup_pct', ?, ?, ?, 1, ?)`
      ).run(
        'cat_oth1',
        'prac_jana',
        'OST-KRM',
        'Veterinární dieta – konzultace a balení',
        'bal',
        690,
        460,
        50,
        'VetDiet CZ s.r.o.',
        'Skladem i na objednávku',
        now
      );
    }

    const updCat = db.prepare(
      `UPDATE catalog_items
       SET purchase_price_net = ?, pricing_mode = ?, margin_pct = ?, supplier_name = ?, updated_at = ?
       WHERE id = ? AND practice_id = 'prac_jana'`
    );
    updCat.run(26, 'markup_pct', 61.54, 'Cymedica CZ', now, 'cat_med1');
    updCat.run(17.5, 'markup_pct', 60, 'Samohýl Vet a.s.', now, 'cat_med2');
    updCat.run(165, 'markup_pct', 75.76, 'KRKA ČR s.r.o.', now, 'cat_med3');
    updCat.run(6.5, 'markup_pct', 176.92, 'B. Braun Medical', now, 'cat_mat1');

    const insertHist = db.prepare(
      `INSERT OR IGNORE INTO catalog_price_history
       (id, practice_id, catalog_item_id, price_kind, effective_date, unit_price_net, quantity, supplier_name, document_ref, batch_number, note, created_at)
       VALUES (?, 'prac_jana', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertHist.run('cph_bus_p1', 'cat_med1', 'purchase', '2026-02-10', 22.0, 50, 'Cymedica CZ', 'DL-2026-0142', 'B2601A', 'Úvodní zimní dodávka', '2026-02-10T09:00:00.000Z');
    insertHist.run('cph_bus_p2', 'cat_med1', 'purchase', '2026-06-18', 24.5, 40, 'Cymedica CZ', 'DL-2026-0589', 'B2606C', 'Navýšení ceny dodavatele', '2026-06-18T11:30:00.000Z');
    insertHist.run('cph_bus_p3', 'cat_med1', 'purchase', '2026-10-15', 26.0, 60, 'Cymedica CZ', 'DL-2026-1012', 'B2610E', 'Podzimní závoz', '2026-10-15T08:45:00.000Z');
    insertHist.run('cph_bus_s1', 'cat_med1', 'sale', '2026-02-10', 36.0, null, null, null, null, 'Zimní prodejní cena', '2026-02-10T09:05:00.000Z');
    insertHist.run('cph_bus_s2', 'cat_med1', 'sale', '2026-10-15', 42.0, null, null, null, null, 'Přecenění po podzimním nákupu', '2026-10-15T08:50:00.000Z');

    insertHist.run('cph_mel_p1', 'cat_med2', 'purchase', '2026-03-05', 16.0, 100, 'Samohýl Vet a.s.', 'DL-SM-309', 'M2603', 'Jarní závoz', '2026-03-05T10:00:00.000Z');
    insertHist.run('cph_mel_p2', 'cat_med2', 'purchase', '2026-09-20', 17.5, 80, 'Samohýl Vet a.s.', 'DL-SM-884', 'M2609', 'Podzimní závoz', '2026-09-20T14:15:00.000Z');
    insertHist.run('cph_mel_s1', 'cat_med2', 'sale', '2026-03-05', 28.0, null, null, null, null, 'Prodejní cena praxe', '2026-03-05T10:05:00.000Z');

    insertHist.run('cph_ant_p1', 'cat_med3', 'purchase', '2026-05-12', 165.0, 30, 'KRKA ČR s.r.o.', 'DL-KR-114', 'A2605', 'Balení 30 tbl', '2026-05-12T10:00:00.000Z');
    insertHist.run('cph_ant_s1', 'cat_med3', 'sale', '2026-05-12', 290.0, null, null, null, null, null, '2026-05-12T10:05:00.000Z');
    insertHist.run('cph_mat_p1', 'cat_mat1', 'purchase', '2026-01-20', 5.8, 200, 'B. Braun Medical', 'DL-BB-044', null, 'Karton 200 ks', '2026-01-20T09:00:00.000Z');
    insertHist.run('cph_mat_p2', 'cat_mat1', 'purchase', '2026-08-04', 6.5, 200, 'B. Braun Medical', 'DL-BB-412', null, 'Nový ceník obalů', '2026-08-04T09:00:00.000Z');
    insertHist.run('cph_mat_s1', 'cat_mat1', 'sale', '2026-01-20', 18.0, null, null, null, null, null, '2026-01-20T09:05:00.000Z');
    insertHist.run('cph_oth_p1', 'cat_oth1', 'purchase', '2026-04-01', 460.0, 12, 'VetDiet CZ s.r.o.', 'DL-VD-098', null, null, '2026-04-01T10:00:00.000Z');
    insertHist.run('cph_oth_s1', 'cat_oth1', 'sale', '2026-04-01', 690.0, null, null, null, null, null, '2026-04-01T10:05:00.000Z');
  };

  if (existing.cnt > 0) {
    ensureCatalogPricingDemoData();
    return;
  }

  const demoPassHash = hashPassword('vet360-demo');

  db.exec('BEGIN');
  try {
    // 1. Primary pilot practice + secondary practice for multi-tenant isolation tests
    db.prepare(
      `INSERT INTO practices (id, name, ico, dic, is_vat_payer, iban, phone, email, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      'prac_jana',
      'MVDr. Jana Nováková – Terénní veterinární praxe',
      '08421953',
      'CZ08421953',
      1,
      'CZ6508000000192000145399',
      '+420 777 123 456',
      'jana@vet360.cz',
      now
    );

    db.prepare(
      `INSERT INTO practices (id, name, ico, is_vat_payer, is_active, created_at)
       VALUES (?, ?, ?, 0, 1, ?)`
    ).run('prac_brno', 'Veterina Brno – testovací praxe', '12345678', now);

    // Module flags for prac_jana
    const insertMod = db.prepare(
      `INSERT INTO practice_modules (practice_id, module_id, enabled, updated_at)
       VALUES (?, ?, ?, ?)`
    );
    for (const [modId, enabled] of Object.entries(DEFAULT_MODULE_FLAGS)) {
      insertMod.run('prac_jana', modId, enabled ? 1 : 0, now);
      insertMod.run('prac_brno', modId, enabled ? 1 : 0, now);
    }

    // 2. Users (Platform Superadmin + Vet + Assistant + Accountant + Client Portal)
    const insertUser = db.prepare(
      `INSERT INTO users (id, practice_id, client_id, email, password_hash, full_name, role, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );
    insertUser.run('usr_super', 'prac_jana', null, 'superadmin@vet360.cz', demoPassHash, 'Správce platformy Vet360', 'superadmin', now);
    insertUser.run('usr_jana', 'prac_jana', null, 'jana@vet360.cz', demoPassHash, 'MVDr. Jana Nováková', 'vet_admin', now);
    insertUser.run('usr_sestra', 'prac_jana', null, 'sestra@vet360.cz', demoPassHash, 'Tereza Veselá (asistentka)', 'assistant', now);
    insertUser.run('usr_ucetni', 'prac_jana', null, 'ucetni@vet360.cz', demoPassHash, 'Ing. Pavel Král (účetní)', 'accountant_readonly', now);
    insertUser.run('usr_klient', 'prac_jana', 'cli_1', 'klient@vet360.cz', demoPassHash, 'Eva Dvořáková', 'client_portal', now);
    insertUser.run('usr_brno', 'prac_brno', null, 'brno@vet360.cz', demoPassHash, 'MVDr. Petr Malý', 'vet_admin', now);

    // 3. Locations
    const insertLoc = db.prepare(
      `INSERT INTO locations (id, practice_id, name, type, address, is_active) VALUES (?, ?, ?, ?, ?, 1)`
    );
    insertLoc.run('loc_home', 'prac_jana', 'Domácí sklad a lednice', 'home_base', 'Benešov, Polní 12');
    insertLoc.run('loc_van', 'prac_jana', 'Auto 1 – terénní ordinace', 'mobile_van', 'Mobilní jednotka');

    // 4. Clients (5 distinct Czech real-world archetypes)
    const insertClient = db.prepare(
      `INSERT INTO clients (id, practice_id, type, display_name, ico, dic, farm_number, billing_address_json, field_address_json, gps_lat, gps_lng, arrival_note, phone, email, notes, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    );
    insertClient.run(
      'cli_1', 'prac_jana', 'person', 'Eva Dvořáková', null, null, null,
      JSON.stringify({ street: 'Lipová 14', city: 'Benešov', zip: '25601', country: 'CZ' }),
      null, 49.7815, 14.6869, 'Zvonek vpravo, na dvoře pes.',
      '+420 602 111 222', 'klient@vet360.cz', 'Pravidelná vakcinace psa a kočky.', now, now
    );
    insertClient.run(
      'cli_2', 'prac_jana', 'company', 'Stáj Podlesí s.r.o.', '27481920', 'CZ27481920', null,
      JSON.stringify({ street: 'Podlesí 8', city: 'Neveklov', zip: '25756', country: 'CZ' }),
      JSON.stringify({ street: 'Pastviny Podlesí', city: 'Neveklov', zip: '25756', country: 'CZ' }),
      49.7542, 14.5336, 'Kód brány 4820#, kontaktní osoba stájník Marek.',
      '+420 603 444 555', 'staj@podlesi.cz', 'Nájemní stáj, často dělené výjezdné.', now, now
    );
    insertClient.run(
      'cli_3', 'prac_jana', 'farm', 'Farma Křivoklát – Jan Horák', '48192033', null, 'CZ21045891',
      JSON.stringify({ street: 'Statek 3', city: 'Týnec nad Sázavou', zip: '25741', country: 'CZ' }),
      null, 49.8308, 14.5931, 'Vjezd zadem k teletníku.',
      '+420 724 888 999', 'horak@farmakrivoklat.cz', 'Kontrola ochranných lhůt mléka a vajec.', now, now
    );
    insertClient.run(
      'cli_4', 'prac_jana', 'person', 'Petr Svoboda – Teraristika', null, null, null,
      JSON.stringify({ street: 'Javorová 22', city: 'Vlašim', zip: '25801', country: 'CZ' }),
      null, 49.7066, 14.8986, 'Parkování ve dvoře.',
      '+420 608 333 777', 'svoboda@teraria.cz', 'Chovatel CITES želv a agam.', now, now
    );
    insertClient.run(
      'cli_5', 'prac_jana', 'rescue_station', 'Záchranná stanice Zelený háj', '70918273', null, null,
      JSON.stringify({ street: 'Lesní 5', city: 'Sázava', zip: '28506', country: 'CZ' }),
      null, 49.8721, 14.8965, 'Příjem poraněných volně žijících živočichů.',
      '+420 731 555 000', 'stanice@zelenyhaj.cz', 'Fakturace 1x měsíčně souhrnně.', now, now
    );

    // 5. Patients across all 5 categories
    const insertPatient = db.prepare(
      `INSERT INTO patients
       (id, practice_id, uid, qr_payload_url, client_id, name, category, is_food_producing, equine_passport_status, species_code, species_name, latin_name, family_name, itis_tsn, breed, sex, birth_date, is_birth_date_approx, is_group, animal_count, group_or_location_tag, external_ids_json, clinical_alerts_json, tags_json, husbandry_notes, wildlife_origin_note, wildlife_outcome, owner_history_json, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    );

    const baseAppUrl = 'https://vet360.cz';
    const seedPatients = [
      {
        id: 'pat_1', clientId: 'cli_1', name: 'Rex', category: 'COMPANION', food: 0,
        eqStatus: 'NOT_APPLICABLE', code: 'PES', spName: 'Pes domácí',
        latin: 'Canis lupus familiaris', family: 'Canidae', tsn: '726821',
        breed: 'Německý ovčák', sex: 'M', birth: '2021-05-14', approx: 0,
        isGroup: 0, count: 1, tag: null,
        ext: [
          { type: 'CHIP', value: '203098100452190', registrySyncStatus: 'synced' },
          { type: 'CEP', value: 'CEP-2026-00412', registrySyncStatus: 'synced' },
        ],
        alerts: [{ id: 'al_1', severity: 'medium', label: 'Strach z injekcí', detail: 'Nutný náhubek při odběru krve.' }],
        tags: ['hlídací pes'], husbandry: null, wOrigin: null, wOutcome: null, seq: 1,
      },
      {
        id: 'pat_2', clientId: 'cli_1', name: 'Míca', category: 'COMPANION', food: 0,
        eqStatus: 'NOT_APPLICABLE', code: 'KOC', spName: 'Kočka domácí',
        latin: 'Felis catus', family: 'Felidae', tsn: '183798',
        breed: 'Evropská krátkosrstá', sex: 'FN', birth: '2023-03-01', approx: 1,
        isGroup: 0, count: 1, tag: 'Domácí kočka bez čipu',
        ext: [], alerts: [], tags: [], husbandry: null, wOrigin: null, wOutcome: null, seq: 2,
      },
      {
        id: 'pat_3', clientId: 'cli_2', name: 'Bety', category: 'EQUINE', food: 1,
        eqStatus: 'FOOD_PRODUCING', code: 'KON', spName: 'Kůň domácí',
        latin: 'Equus caballus', family: 'Equidae', tsn: '180691',
        breed: 'Český teplokrevník', sex: 'F', birth: '2018-04-20', approx: 0,
        isGroup: 0, count: 1, tag: null,
        ext: [
          { type: 'EQUINE_UELN', value: '203001180045211', registrySyncStatus: 'synced' },
          { type: 'CHIP', value: '203098100112233', registrySyncStatus: 'synced' },
        ],
        alerts: [
          { id: 'al_2', severity: 'high', label: 'Alergie na penicilin', detail: 'Zaznamenána kopřivka v roce 2024.' },
          { id: 'al_3', severity: 'high', label: 'POTRAVINOVÝ KŮŇ', detail: 'Zákaz fenylbutazonu, nutný zápis do pasu.' },
        ],
        tags: ['chovná klisna'], husbandry: 'Box č. 4 ve stáji Podlesí', wOrigin: null, wOutcome: null, seq: 3,
      },
      {
        id: 'pat_4', clientId: 'cli_2', name: 'Apollo', category: 'EQUINE', food: 0,
        eqStatus: 'EXCLUDED_FROM_FOOD_CHAIN', code: 'KON', spName: 'Kůň domácí',
        latin: 'Equus caballus', family: 'Equidae', tsn: '180691',
        breed: 'Hannoverský kůň', sex: 'MN', birth: '2016-06-10', approx: 0,
        isGroup: 0, count: 1, tag: null,
        ext: [{ type: 'EQUINE_UELN', value: '276431160099123', registrySyncStatus: 'synced' }],
        alerts: [{ id: 'al_4', severity: 'low', label: 'Sportovní kůň (ČJF)', detail: 'Hlásit případné dopingové lhůty.' }],
        tags: ['sportovní'], husbandry: 'Box č. 7', wOrigin: null, wOutcome: null, seq: 4,
      },
      {
        id: 'pat_5', clientId: 'cli_3', name: 'Dojnice CZ 452190-042', category: 'LIVESTOCK', food: 1,
        eqStatus: 'NOT_APPLICABLE', code: 'SKO', spName: 'Skot domácí',
        latin: 'Bos taurus', family: 'Bovidae', tsn: '183838',
        breed: 'Český strakatý skot', sex: 'F', birth: '2020-02-11', approx: 0,
        isGroup: 0, count: 1, tag: null,
        ext: [{ type: 'EAR_TAG', value: 'CZ 452190-042', registrySyncStatus: 'synced' }],
        alerts: [], tags: ['dojnice'], husbandry: 'Kravín A, stání 12', wOrigin: null, wOutcome: null, seq: 5,
      },
      {
        id: 'pat_6', clientId: 'cli_3', name: 'Hejno nosnic – výběh sever', category: 'LIVESTOCK', food: 1,
        eqStatus: 'NOT_APPLICABLE', code: 'KUR', spName: 'Kur domácí (drůbež)',
        latin: 'Gallus gallus domesticus', family: 'Phasianidae', tsn: '176086',
        breed: 'Lohmann Brown', sex: 'GROUP', birth: '2025-08-01', approx: 1,
        isGroup: 1, count: 45, tag: 'Výběh sever – 45 ks nosnic',
        ext: [{ type: 'UEHZ', value: 'CZ21045891', registrySyncStatus: 'synced' }],
        alerts: [{ id: 'al_5', severity: 'medium', label: 'Hlídání lhůty na vejce', detail: 'Nosnice v produkci konzumních vajec.' }],
        tags: ['hejno'], husbandry: 'Mobilní kurník sever', wOrigin: null, wOutcome: null, seq: 6,
      },
      {
        id: 'pat_7', clientId: 'cli_4', name: 'Žofie (želva zelenavá)', category: 'EXOTIC', food: 0,
        eqStatus: 'NOT_APPLICABLE', code: 'ZEL', spName: 'Želva zelenavá (CITES)',
        latin: 'Testudo hermanni', family: 'Testudinidae', tsn: '551867',
        breed: null, sex: 'F', birth: '2015-07-01', approx: 1,
        isGroup: 0, count: 1, tag: null,
        ext: [
          { type: 'CITES', value: 'CZ-2016-019482', registrySyncStatus: 'synced' },
          { type: 'CHIP', value: '900118000554433', registrySyncStatus: 'synced' },
        ],
        alerts: [], tags: ['CITES'], husbandry: 'Terárium 120×60 cm, UV-B 10.0, 28–32 °C pod lampou.', wOrigin: null, wOutcome: null, seq: 7,
      },
      {
        id: 'pat_8', clientId: 'cli_5', name: 'Ježek č. 18 (nález Sázava)', category: 'WILDLIFE', food: 0,
        eqStatus: 'NOT_APPLICABLE', code: 'JEZ', spName: 'Ježek západní / východní',
        latin: 'Erinaceus europaeus', family: 'Erinaceidae', tsn: '633542',
        breed: null, sex: 'UNKNOWN', birth: null, approx: 1,
        isGroup: 0, count: 1, tag: 'Karanténní box 2',
        ext: [], alerts: [], tags: ['nálezové zvíře'], husbandry: 'Vytápěný box 22 °C',
        wOrigin: 'Nalezen 2. 12. 2026 u silnice II/335 u Sázavy (poraněná zadní končetina).',
        wOutcome: 'V léčení v záchranné stanici', seq: 8,
      },
    ];

    for (const p of seedPatients) {
      const uid = buildPatientUid(p.code, 2026, p.seq);
      insertPatient.run(
        p.id, 'prac_jana', uid, buildPatientQrUrl(baseAppUrl, uid), p.clientId, p.name, p.category,
        p.food, p.eqStatus, p.code, p.spName, p.latin, p.family, p.tsn, p.breed, p.sex,
        p.birth, p.approx, p.isGroup, p.count, p.tag, JSON.stringify(p.ext),
        JSON.stringify(p.alerts), JSON.stringify(p.tags), p.husbandry, p.wOrigin, p.wOutcome,
        JSON.stringify([{ clientId: p.clientId, clientName: 'Aktuální majitel', fromDate: '2026-01-01' }]),
        now, now
      );
    }

    // 6. Catalog items (VISIT_FEE, PROCEDURE, MATERIAL, MEDICATION)
    const insertCat = db.prepare(
      `INSERT INTO catalog_items
       (id, practice_id, code, name, item_type, unit, unit_price_net, vat_rate, uskvbl_preparation_id, uskvbl_registration_number, issue_class_name, dispensing_mode, active_substance, atc_vet, is_active, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );
    insertCat.run('cat_vyj1', 'prac_jana', 'VYJ-P1', 'Výjezd v terénu – pásmo 1 (do 15 km)', 'VISIT_FEE', 'výjezd', 450, 21, null, null, null, null, null, null, now);
    insertCat.run('cat_vyj2', 'prac_jana', 'VYJ-P2', 'Výjezd v terénu – pásmo 2 (15–35 km)', 'VISIT_FEE', 'výjezd', 790, 21, null, null, null, null, null, null, now);
    insertCat.run('cat_proc1', 'prac_jana', 'VYK-01', 'Klinické vyšetření pacienta', 'PROCEDURE', 'úkon', 550, 21, null, null, null, null, null, null, now);
    insertCat.run('cat_proc2', 'prac_jana', 'VYK-02', 'Vakcinace + zápis do pasu / průkazu', 'PROCEDURE', 'úkon', 400, 21, null, null, null, null, null, null, now);
    insertCat.run('cat_proc3', 'prac_jana', 'VYK-CEP', 'Zápis psa do Centrální evidence psů (CEP)', 'PROCEDURE', 'úkon', 250, 21, null, null, null, null, null, null, now);
    insertCat.run('cat_mat1', 'prac_jana', 'MAT-01', 'Jednorázová stříkačka + jehla', 'MATERIAL', 'ks', 18, 21, null, null, null, null, null, null, now);
    insertCat.run('cat_med1', 'prac_jana', 'MED-BUS', 'Buscopan compositum inj.', 'MEDICATION', 'ml', 42, 12, '0910f7c78008e854', '96/032/00-C', 'Na předpis', 'VET_ADMIN_ONLY', 'Butylscopolamini bromidum, Metamizolum natricum', 'QA03DB04', now);
    insertCat.run('cat_med2', 'prac_jana', 'MED-MEL', 'Meloxidyl 1,5 mg/ml perorální suspenze', 'MEDICATION', 'ml', 28, 12, '0910f7c7800f3aec', 'EU/2/06/070', 'Na předpis', 'RX_ONLY', 'Meloxicamum', 'QM01AC06', now);
    insertCat.run('cat_med3', 'prac_jana', 'MED-ANT', 'Antiparazitní tableta (volně prodejná)', 'MEDICATION', 'tbl', 290, 12, '0910f7c78049e7e2', '96/023/17-C', 'Vyhrazený léčivý přípravek', 'OTC_MAIL_OK', 'Praziquantelum, Pyranteli embonas', 'QP52AA01', now);

    // 7. Initial calendar events across layers
    const today = new Date().toISOString().slice(0, 10);
    const insertCal = db.prepare(
      `INSERT INTO calendar_events
       (id, practice_id, layer, title, description, start_at, end_at, all_day, client_id, patient_id, location_id, assigned_user_id, travel_minutes_before, priority, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertCal.run('cal_1', 'prac_jana', 'vet_work', 'Výjezd: Bety (kolika / kontrola)', 'Stáj Podlesí, box 4', `${today}T09:00:00.000Z`, `${today}T10:00:00.000Z`, 0, 'cli_2', 'pat_3', 'loc_van', 'usr_jana', 25, 'urgent', 'scheduled', now);
    insertCal.run('cal_2', 'prac_jana', 'vet_work', 'Výjezd: Rex + Míca (vakcinace)', 'Benešov, Lipová 14', `${today}T11:00:00.000Z`, `${today}T11:45:00.000Z`, 0, 'cli_1', 'pat_1', 'loc_van', 'usr_jana', 20, 'normal', 'scheduled', now);
    insertCal.run('cal_3', 'prac_jana', 'legislation', 'Kontrola certifikátu EET 2.0 (start 1. 1. 2027)', 'Ověřit produkční certifikát z DIS+', `${today}T08:00:00.000Z`, `${today}T08:30:00.000Z`, 1, null, null, null, 'usr_jana', null, 'normal', 'alert', now);
    insertCal.run('cal_4', 'prac_jana', 'inventory_expiry', 'Připomínka: Doplnit vakcíny do Auta 1', 'Minimální zásoba v mobilní lednici', `${today}T08:00:00.000Z`, `${today}T08:15:00.000Z`, 1, null, null, 'loc_van', 'usr_jana', null, 'today', 'alert', now);

    db.exec('COMMIT');
    ensureCatalogPricingDemoData();
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
