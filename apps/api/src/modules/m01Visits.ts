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
      body TEXT NOT NULL,
      target_categories_json TEXT NOT NULL DEFAULT '[]',
      target_species_codes_json TEXT NOT NULL DEFAULT '[]'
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

    CREATE TABLE IF NOT EXISTS patient_weights (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      weight_kg REAL NOT NULL,
      measured_at TEXT NOT NULL,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS patient_vaccinations (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      vaccine_name TEXT NOT NULL,
      batch_number TEXT,
      applied_at TEXT NOT NULL,
      next_due_date TEXT NOT NULL,
      reminder_sent_at TEXT,
      notes TEXT
    );
  `);

  const tplCols = db.prepare('PRAGMA table_info(advice_templates)').all() as Array<{ name: string }>;
  if (!tplCols.some((c) => c.name === 'target_categories_json')) {
    db.exec("ALTER TABLE advice_templates ADD COLUMN target_categories_json TEXT NOT NULL DEFAULT '[]';");
  }
  if (!tplCols.some((c) => c.name === 'target_species_codes_json')) {
    db.exec("ALTER TABLE advice_templates ADD COLUMN target_species_codes_json TEXT NOT NULL DEFAULT '[]';");
  }
}

function parseJsonStringArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [];
  } catch {
    return [];
  }
}

export function ensureSpeciesAdviceTemplates(db: DatabaseSync): void {
  // Replace unrealistic legacy sample template title & add species targeting to existing rows
  const legacyVet = db
    .prepare('SELECT id, title, target_species_codes_json FROM advice_templates WHERE id = ?')
    .get('tpl_vet_1') as { id: string; title: string; target_species_codes_json?: string } | undefined;

  if (
    legacyVet &&
    (legacyVet.title.toLowerCase().includes('aplikace tablet kočce') ||
      !legacyVet.target_species_codes_json ||
      legacyVet.target_species_codes_json === '[]')
  ) {
    db.prepare(
      `UPDATE advice_templates
       SET title = ?, category = ?, body = ?, target_categories_json = ?, target_species_codes_json = ?
       WHERE id = ?`
    ).run(
      'Režim po vakcinaci a odčervení kočky',
      'Prevence',
      'Po dobu 24 hodin sledovat příjem krmiva a celkovou aktivitu, vyhnout se stresu a koupání. Při nechutenství, zvracení nebo otoku v místě vpichu kontaktujte ordinaci.',
      JSON.stringify(['COMPANION']),
      JSON.stringify(['KOC']),
      'tpl_vet_1'
    );
  }

  db.prepare(
    `UPDATE advice_templates
     SET title = ?, target_categories_json = ?, target_species_codes_json = ?
     WHERE id = 'tpl_plat_1' AND (target_species_codes_json = '[]' OR target_categories_json = '[]')`
  ).run(
    'Péče po chirurgickém zákroku / kastraci',
    JSON.stringify(['COMPANION']),
    JSON.stringify(['PES', 'KOC'])
  );

  db.prepare(
    `UPDATE advice_templates
     SET target_categories_json = ?, target_species_codes_json = ?
     WHERE id = 'tpl_plat_2' AND (target_species_codes_json = '[]' OR target_categories_json = '[]')`
  ).run(JSON.stringify(['EQUINE']), JSON.stringify(['KON']));

  const insertIgnore = db.prepare(
    `INSERT OR IGNORE INTO advice_templates
     (id, practice_id, title, category, body, target_categories_json, target_species_codes_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  const speciesTemplates: Array<[string, string | null, string, string, string, string[], string[]]> = [
    [
      'tpl_plat_dog_1',
      null,
      'Péče o zvukovod a aplikace ušních kapek',
      'Dermatologie',
      'Před podáním kapek ucho jemně vyčistit a osušit. Po nakapání jemně promasírovat bázi ucha. Kontrolní otoskopie za 7 dní.',
      ['COMPANION'],
      ['PES'],
    ],
    [
      'tpl_plat_dog_2',
      null,
      'Režim po vakcinaci psa',
      'Prevence',
      'Dnes a zítra klidový režim bez větší zátěže a koupání. V místě vpichu se může objevit drobný nebolestivý otok, který do několika dnů ustoupí. Při výrazné apatii nebo otoku tlamy ihned volejte.',
      ['COMPANION'],
      ['PES'],
    ],
    [
      'tpl_plat_cat_1',
      null,
      'Péče při onemocnění močových cest kočky (FLUTD)',
      'Interna',
      'Zajistit dostatečný příjem čerstvé vody, vlhké krmivo a klidné prostředí. Okamžitě kontaktujte veterináře, pokud kočka opakovaně chodí na toaletu bez močení.',
      ['COMPANION'],
      ['KOC'],
    ],
    [
      'tpl_plat_eq_2',
      null,
      'Klidový a pohybový režim po ošetření končetiny',
      'Koně',
      'Boxový klid a kontrolované krokování na ruce dle rozpisu. Denně kontrolovat teplotu kopyta, otok a kvalitu obvazu. Kontrola za 5–7 dní.',
      ['EQUINE'],
      ['KON'],
    ],
    [
      'tpl_plat_live_1',
      null,
      'Dodržení ochranných lhůt a izolace léčeného zvířete',
      'Hospodářská',
      'Léčené zvíře zřetelně označit a oddělit od produkční skupiny. Přísně dodržet stanovené ochranné lhůty pro maso, mléko a vejce dle zápisu v lékové knize.',
      ['LIVESTOCK'],
      [],
    ],
    [
      'tpl_plat_exo_1',
      null,
      'Teplotní režim a hydratace v teráriu při rekonvalescenci',
      'Exotika',
      'Udržovat stabilní teplotní gradient a UV-B osvětlení dle druhu, zajistit přístup k mělké misce s vodou a sledovat příjem potravy i trus.',
      ['EXOTIC'],
      [],
    ],
    [
      'tpl_plat_wild_1',
      null,
      'Karanténní režim a stabilizace nálezového zvířete',
      'Volně žijící',
      'Umístit do klidného, vytápěného boxu s minimálním kontaktem s lidmi. Sledovat hydrataci, hmotnost a příjem krmiva; před vypuštěním provést kontrolní prohlídku.',
      ['WILDLIFE'],
      [],
    ],
  ];

  for (const [id, practiceId, title, category, body, cats, species] of speciesTemplates) {
    insertIgnore.run(id, practiceId, title, category, body, JSON.stringify(cats), JSON.stringify(species));
  }
}

export function ensureRichDemoVisitHistory(db: DatabaseSync): void {
  const now = new Date().toISOString();
  const insertVisit = db.prepare(
    `INSERT OR IGNORE INTO visits
     (id, practice_id, visit_number, patient_id, client_id, case_id, visit_date, status, is_surgery, anamnesis, clinical_findings, diagnosis_text, therapy_summary, client_instructions, private_notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', 0, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertVisit.run(
    'vis_demo_rex_0',
    'prac_jana',
    'NAV-2026-00000',
    'pat_1',
    'cli_1',
    null,
    '2026-06-15T09:30:00.000Z',
    'Pes bez klinických obtíží, chuť k jídlu dobrá, pravidelně venčen v lese. Majitel upozorňuje na výrazný stres z injekcí.',
    'Teplota 38,4 °C, sliznice růžové, CRT < 2 s, mízní uzliny nezvětšené, poslech srdce a plic čistý, hmotnost 36,2 kg.',
    'Roční vakcinace DHPPi+L4+R a odčervení',
    'Aplikována vakcína Nobivac DHPPi+RL s.c. do levé plece, podána antiparazitní tableta.',
    'Klidový režim 48 hodin, bez koupání. Příští revakcinace za 12 měsíců.',
    'Dobře reaguje na pamlsky před ošetřením, náhubek nasadit preventivně.',
    now
  );

  insertVisit.run(
    'vis_demo_bety_1',
    'prac_jana',
    'NAV-2026-00003',
    'pat_3',
    'cli_2',
    'case_1',
    '2026-11-02T08:15:00.000Z',
    'Ráno odmítala jádro, ohlížela se po slabinách a 2× si lehla v boxu. Trus naposledy v noci, sušší.',
    'Tep 48/min, dech 18/min, teplota 37,8 °C, sliznice růžové, vlhké, peristaltika vpravo mírně zrychlená, rektálně bez impakce.',
    'Spastická kolika (mírná)',
    'Buscopan compositum 20 ml i.v., 20 min krokování na ruce, po aplikaci rychlá úleva.',
    'Hladovka do večera, pak postupně malé dávky namočeného sena. Při návratu neklidu ihned volat.',
    'POZOR: Alergie na penicilin + potravinový kůň (zákaz fenylbutazonu).',
    now
  );

  db.prepare(
    `INSERT OR IGNORE INTO visit_prescriptions
     (id, visit_id, medicine_name, dosage, frequency, duration, next_review_date)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run('rx_demo_bety_1', 'vis_demo_bety_1', 'Buscopan compositum inj.', '20 ml', 'jednorázově i.v.', '1 den', null);

  insertVisit.run(
    'vis_demo_mica_1',
    'prac_jana',
    'NAV-2026-00004',
    'pat_2',
    'cli_1',
    null,
    '2026-10-12T14:00:00.000Z',
    'Bytová kočka po kastraci, žere granulované i vlhké krmivo bez obtíží, občas trichobezoáry.',
    'Teplota 38,5 °C, hmotnost 4,1 kg, chrup čistý bez zubního kamene, poslech čistý.',
    'Preventivní prohlídka a vakcinace RCP',
    'Vakcinace Purevax RCP s.c., doporučena maltózová pasta 2× týdně.',
    '24 hodin klidový režim, při nechutenství kontaktujte ordinaci.',
    'Klidná, dobře spolupracuje v přepravce s otevřeným víkem.',
    now
  );
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function makeDemoClinicalPhotoDataUrl(title: string, subtitle: string, accent: string): string {
  const safeTitle = escapeXml(title);
  const safeSubtitle = escapeXml(subtitle);
  const safeAccent = /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : '#0b996f';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520" viewBox="0 0 800 520">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f4f7f6"/>
      <stop offset="100%" stop-color="#e8f3ee"/>
    </linearGradient>
  </defs>
  <rect width="800" height="520" fill="url(#bg)"/>
  <circle cx="400" cy="240" r="148" fill="${safeAccent}" fill-opacity="0.14" stroke="${safeAccent}" stroke-width="4" stroke-dasharray="10 8"/>
  <circle cx="400" cy="240" r="96" fill="${safeAccent}" fill-opacity="0.22"/>
  <path d="M355 240h90M400 195v90" stroke="${safeAccent}" stroke-width="8" stroke-linecap="round"/>
  <rect x="40" y="390" width="720" height="92" rx="16" fill="#ffffff" stroke="#e3e3e3" stroke-width="2"/>
  <text x="64" y="428" font-family="Inter, Arial, sans-serif" font-size="24" font-weight="700" fill="#1b1b1b">${safeTitle}</text>
  <text x="64" y="460" font-family="Inter, Arial, sans-serif" font-size="18" fill="#696969">${safeSubtitle}</text>
</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

export function ensureDemoPatientPhotos(db: DatabaseSync): void {
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM patient_photos').get() as { cnt: number };
  if (cnt.cnt > 0) return;

  const rex = db.prepare('SELECT id FROM patients WHERE id = ?').get('pat_1') as
    | { id: string }
    | undefined;
  if (!rex) return;

  const vis1 = db.prepare('SELECT id FROM visits WHERE id = ?').get('vis_1') as
    | { id: string }
    | undefined;

  const insert = db.prepare(
    `INSERT OR IGNORE INTO patient_photos (id, practice_id, patient_id, visit_id, caption, data_url, taken_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  insert.run(
    'pho_demo_rex_1',
    'prac_jana',
    'pat_1',
    vis1 ? 'vis_1' : null,
    'Otoskopie pravého zvukovodu — vstupní nález',
    makeDemoClinicalPhotoDataUrl(
      'Otoskopie AD — vstupní nález',
      'Rex (VET-PES-2600001) · Zarudlý zvukovod, ceruminózní sekret',
      '#0b996f'
    ),
    '2026-11-20T10:12:00.000Z'
  );

  insert.run(
    'pho_demo_rex_2',
    'prac_jana',
    'pat_1',
    vis1 ? 'vis_1' : null,
    'Pravý boltec — lokální erytém po čištění',
    makeDemoClinicalPhotoDataUrl(
      'Kontrolní snímek po výplachu',
      'Rex (VET-PES-2600001) · Vyčištěno, nasazen Surolan 2× denně',
      '#6358de'
    ),
    '2026-11-20T10:25:00.000Z'
  );
}

export function ensureDemoWeightsAndVaccinations(db: DatabaseSync): void {
  const wCnt = db.prepare('SELECT COUNT(*) AS cnt FROM patient_weights').get() as { cnt: number };
  if (wCnt.cnt === 0) {
    const insertW = db.prepare(
      `INSERT OR IGNORE INTO patient_weights (id, practice_id, patient_id, weight_kg, measured_at, note)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertW.run('wgt_rex_1', 'prac_jana', 'pat_1', 35.4, '2026-06-15T09:30:00.000Z', 'Roční vakcinace');
    insertW.run('wgt_rex_2', 'prac_jana', 'pat_1', 36.2, '2026-09-10T11:00:00.000Z', 'Preventivní převážení');
    insertW.run('wgt_rex_3', 'prac_jana', 'pat_1', 35.9, '2026-11-20T10:00:00.000Z', 'Vyšetření ucha');
    insertW.run('wgt_mica_1', 'prac_jana', 'pat_2', 4.1, '2026-10-12T14:00:00.000Z', 'Vakcinace RCP');
    insertW.run('wgt_bety_1', 'prac_jana', 'pat_3', 542, '2026-08-18T08:00:00.000Z', 'Letní kontrola');
    insertW.run('wgt_bety_2', 'prac_jana', 'pat_3', 548, '2026-11-02T08:15:00.000Z', 'Kontrolní vážení');
  }

  const vCnt = db.prepare('SELECT COUNT(*) AS cnt FROM patient_vaccinations').get() as { cnt: number };
  if (vCnt.cnt === 0) {
    const insertV = db.prepare(
      `INSERT OR IGNORE INTO patient_vaccinations (id, practice_id, patient_id, vaccine_name, batch_number, applied_at, next_due_date, reminder_sent_at, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, null, ?)`
    );
    const soonIso = new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10);
    const futureIso = new Date(Date.now() + 90 * 86400_000).toISOString().slice(0, 10);
    const overdueIso = new Date(Date.now() - 4 * 86400_000).toISOString().slice(0, 10);
    insertV.run(
      'vac_rex_1',
      'prac_jana',
      'pat_1',
      'Nobivac DHPPi + RL (Vzteklina + infekce)',
      'A219B01',
      '2025-12-18',
      soonIso,
      'Nutné připomenout majitelce před vánoci.'
    );
    insertV.run(
      'vac_mica_1',
      'prac_jana',
      'pat_2',
      'Purevax RCP',
      'PV-8812',
      '2026-10-12',
      futureIso,
      'Bytová kočka — roční revakcinace.'
    );
    insertV.run(
      'vac_bety_1',
      'prac_jana',
      'pat_3',
      'Equilis Prequenza Te (Chřipka + Tetanus)',
      'EQ-4401',
      '2025-12-09',
      overdueIso,
      'Revakcinace po termínu — domluvit výjezd do stáje.'
    );
  }
}

export function seedM01DemoData(db: DatabaseSync): void {
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM advice_templates').get() as { cnt: number };
  if (cnt.cnt > 0) return;

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    // Platform-level default templates (practice_id IS NULL) + practice-specific template
    const tplStmt = db.prepare(
      `INSERT INTO advice_templates (id, practice_id, title, category, body, target_categories_json, target_species_codes_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    tplStmt.run(
      'tpl_plat_1',
      null,
      'Péče po chirurgickém zákroku / kastraci',
      'Chirurgie',
      'Klidový režim 10 dní, kontrolovat ránu 2× denně (nesmí být zarudlá ani mokvat). Zabránit lízání ochranným límcem. Kontrola za 7–10 dní.',
      JSON.stringify(['COMPANION']),
      JSON.stringify(['PES', 'KOC'])
    );
    tplStmt.run(
      'tpl_plat_2',
      null,
      'První pomoc u koliky koně do příjezdu veterináře',
      'Koně',
      'Odebrat veškeré krmivo i seno. Pokud kůň klidně stojí, nechte ho v boxu; pokud má snahu se válet, pomalu ho provádějte. Vodu ponechte v malých dávkách.',
      JSON.stringify(['EQUINE']),
      JSON.stringify(['KON'])
    );
    tplStmt.run(
      'tpl_vet_1',
      'prac_jana',
      'Režim po vakcinaci a odčervení kočky',
      'Prevence',
      'Po dobu 24 hodin sledovat příjem krmiva a celkovou aktivitu, vyhnout se stresu a koupání. Při nechutenství, zvracení nebo otoku v místě vpichu kontaktujte ordinaci.',
      JSON.stringify(['COMPANION']),
      JSON.stringify(['KOC'])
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
  ensureSpeciesAdviceTemplates(db);
  ensureRichDemoVisitHistory(db);
  ensureDemoPatientPhotos(db);
  ensureDemoWeightsAndVaccinations(db);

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
        targetCategories: parseJsonStringArray(r.target_categories_json),
        targetSpeciesCodes: parseJsonStringArray(r.target_species_codes_json),
      })),
    });
  });

  router.add('POST', '/api/v1/m01/advice-templates', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as {
      title?: string;
      category?: string;
      body?: string;
      isPlatform?: boolean;
      targetCategories?: string[];
      targetSpeciesCodes?: string[];
    };
    if (!b.title?.trim() || !b.body?.trim()) {
      return sendJson(ctx.res, 400, { error: 'Název a text šablony jsou povinné.' });
    }
    const targetPractice = b.isPlatform && s.role === 'superadmin' ? null : s.practiceId;
    const targetCategories = Array.isArray(b.targetCategories) ? b.targetCategories : [];
    const targetSpeciesCodes = Array.isArray(b.targetSpeciesCodes) ? b.targetSpeciesCodes : [];
    const id = `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    ctx.db
      .prepare(
        `INSERT INTO advice_templates (id, practice_id, title, category, body, target_categories_json, target_species_codes_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        targetPractice,
        b.title.trim(),
        b.category ?? 'Obecné',
        b.body.trim(),
        JSON.stringify(targetCategories),
        JSON.stringify(targetSpeciesCodes)
      );
    sendJson(ctx.res, 201, {
      id,
      practiceId: targetPractice,
      title: b.title.trim(),
      category: b.category ?? 'Obecné',
      body: b.body.trim(),
      targetCategories,
      targetSpeciesCodes,
    });
  });

  router.add('DELETE', '/api/v1/m01/advice-templates/:id', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const row = ctx.db
      .prepare('SELECT id, practice_id, title FROM advice_templates WHERE id = ?')
      .get(ctx.params.id) as { id: string; practice_id: string | null; title: string } | undefined;
    if (!row) {
      return sendJson(ctx.res, 404, { error: 'Šablona nebyla nalezena.' });
    }
    if (row.practice_id === null && s.role !== 'superadmin') {
      return sendJson(ctx.res, 403, { error: 'Systémovou šablonu může odstranit pouze Superadmin.' });
    }
    if (row.practice_id !== null && row.practice_id !== s.practiceId) {
      return sendJson(ctx.res, 403, { error: 'Přístup k šabloně byl zamítnut.' });
    }
    ctx.db.prepare('DELETE FROM advice_templates WHERE id = ?').run(row.id);
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'advice_template',
      entityId: row.id,
      action: 'DELETE_ADVICE_TEMPLATE',
      summary: `Odstraněna šablona pokynů: ${row.title}.`,
    });
    sendJson(ctx.res, 200, { deleted: true, id: row.id });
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
      !/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(b.dataUrl) ||
      b.dataUrl.length > 4_500_000
    ) {
      return sendJson(ctx.res, 400, {
        error: 'Neplatný obrázek (povoleno JPG, PNG, WebP nebo GIF v base64 do 4,5 MB).',
      });
    }

    const id = `pho_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const caption = (b.caption ?? '').trim() || 'Terénní fotografie';
    const takenAt = b.takenAt?.trim() || new Date().toISOString();
    const visitId = b.visitId?.trim() || null;

    if (visitId) {
      const visitRow = ctx.db
        .prepare('SELECT id FROM visits WHERE id = ? AND patient_id = ? AND practice_id = ?')
        .get(visitId, pat.id, s.practiceId) as { id: string } | undefined;
      if (!visitRow) {
        return sendJson(ctx.res, 400, {
          error: 'Vybraná návštěva nepatří tomuto pacientovi.',
        });
      }
    }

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

  // Patient weights (for weight curve & dosage calculator)
  router.add('GET', '/api/v1/m01/patients/:patientId/weights', (ctx) => {
    const s = requireAuth(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const pat = ctx.db
      .prepare('SELECT id, client_id FROM patients WHERE id = ? AND practice_id = ?')
      .get(ctx.params.patientId, s.practiceId) as { id: string; client_id: string } | undefined;
    if (!pat) {
      return sendJson(ctx.res, 404, { error: 'Pacient nebyl v této praxi nalezen.' });
    }
    if (s.role === 'client_portal' && pat.client_id !== s.clientId) {
      return sendJson(ctx.res, 403, { error: 'Přístup k hmotnostem cizího pacienta není povolen.' });
    }
    const rows = ctx.db
      .prepare(
        `SELECT id, practice_id, patient_id, weight_kg, measured_at, note
         FROM patient_weights
         WHERE practice_id = ? AND patient_id = ?
         ORDER BY measured_at ASC`
      )
      .all(s.practiceId, pat.id) as Array<Record<string, unknown>>;

    sendJson(ctx.res, 200, {
      weights: rows.map((r) => ({
        id: String(r.id),
        practiceId: String(r.practice_id),
        patientId: String(r.patient_id),
        weightKg: Number(r.weight_kg),
        measuredAt: String(r.measured_at),
        note: r.note ? String(r.note) : undefined,
      })),
    });
  });

  router.add('POST', '/api/v1/m01/patients/:patientId/weights', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const pat = ctx.db
      .prepare('SELECT id, uid FROM patients WHERE id = ? AND practice_id = ?')
      .get(ctx.params.patientId, s.practiceId) as { id: string; uid: string } | undefined;
    if (!pat) {
      return sendJson(ctx.res, 404, { error: 'Pacient nebyl v této praxi nalezen.' });
    }
    const b = (ctx.body ?? {}) as { weightKg?: number; measuredAt?: string; note?: string };
    const weightKg = Number(b.weightKg);
    if (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 2500) {
      return sendJson(ctx.res, 400, { error: 'Zadejte platnou hmotnost v kg (> 0).' });
    }
    const id = `wgt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const measuredAt = b.measuredAt?.trim() || new Date().toISOString();
    if (Number.isNaN(Date.parse(measuredAt))) {
      return sendJson(ctx.res, 400, { error: 'Neplatné datum vážení.' });
    }
    const note = b.note?.trim() || null;
    ctx.db
      .prepare(
        `INSERT INTO patient_weights (id, practice_id, patient_id, weight_kg, measured_at, note)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, s.practiceId, pat.id, Math.round(weightKg * 100) / 100, measuredAt, note);

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'patient_weight',
      entityId: id,
      action: 'RECORD_PATIENT_WEIGHT',
      summary: `Zapsána hmotnost ${Math.round(weightKg * 100) / 100} kg u pacienta ${pat.uid}.`,
    });

    sendJson(ctx.res, 201, {
      weight: {
        id,
        practiceId: s.practiceId,
        patientId: pat.id,
        weightKg: Math.round(weightKg * 100) / 100,
        measuredAt,
        note: note ?? undefined,
      },
    });
  });

  router.add('DELETE', '/api/v1/m01/weights/:id', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const row = ctx.db
      .prepare('SELECT id FROM patient_weights WHERE id = ? AND practice_id = ?')
      .get(ctx.params.id, s.practiceId) as { id: string } | undefined;
    if (!row) {
      return sendJson(ctx.res, 404, { error: 'Záznam hmotnosti nebyl nalezen.' });
    }
    ctx.db.prepare('DELETE FROM patient_weights WHERE id = ? AND practice_id = ?').run(row.id, s.practiceId);
    sendJson(ctx.res, 200, { ok: true });
  });

  // Vaccination registry & reminder log
  router.add('GET', '/api/v1/m01/vaccinations', (ctx) => {
    const s = requireAuth(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const patientFilter = ctx.query.get('patientId')?.trim();
    let rows: Array<Record<string, unknown>>;
    if (s.role === 'client_portal') {
      rows = ctx.db
        .prepare(
          `SELECT v.* FROM patient_vaccinations v
           JOIN patients p ON p.id = v.patient_id AND p.practice_id = v.practice_id
           WHERE v.practice_id = ? AND p.client_id = ?
           ORDER BY v.next_due_date ASC`
        )
        .all(s.practiceId, s.clientId ?? '') as Array<Record<string, unknown>>;
    } else if (patientFilter) {
      rows = ctx.db
        .prepare(
          `SELECT * FROM patient_vaccinations
           WHERE practice_id = ? AND patient_id = ?
           ORDER BY next_due_date ASC`
        )
        .all(s.practiceId, patientFilter) as Array<Record<string, unknown>>;
    } else {
      rows = ctx.db
        .prepare(
          `SELECT * FROM patient_vaccinations
           WHERE practice_id = ?
           ORDER BY next_due_date ASC`
        )
        .all(s.practiceId) as Array<Record<string, unknown>>;
    }

    sendJson(ctx.res, 200, {
      vaccinations: rows.map((r) => ({
        id: String(r.id),
        practiceId: String(r.practice_id),
        patientId: String(r.patient_id),
        vaccineName: String(r.vaccine_name),
        batchNumber: r.batch_number ? String(r.batch_number) : undefined,
        appliedAt: String(r.applied_at),
        nextDueDate: String(r.next_due_date),
        reminderSentAt: r.reminder_sent_at ? String(r.reminder_sent_at) : undefined,
        notes: r.notes ? String(r.notes) : undefined,
      })),
    });
  });

  router.add('POST', '/api/v1/m01/vaccinations', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as {
      patientId?: string;
      vaccineName?: string;
      batchNumber?: string;
      appliedAt?: string;
      nextDueDate?: string;
      notes?: string;
    };
    if (!b.patientId || !b.vaccineName?.trim() || !b.nextDueDate?.trim()) {
      return sendJson(ctx.res, 400, {
        error: 'Pacient, název vakcíny a datum příští revakcinace jsou povinné.',
      });
    }
    const pat = ctx.db
      .prepare('SELECT id, uid FROM patients WHERE id = ? AND practice_id = ?')
      .get(b.patientId, s.practiceId) as { id: string; uid: string } | undefined;
    if (!pat) {
      return sendJson(ctx.res, 404, { error: 'Pacient nebyl v této praxi nalezen.' });
    }
    const id = `vac_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const appliedAt = (b.appliedAt?.trim() || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const nextDueDate = b.nextDueDate.trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(appliedAt) || !/^\d{4}-\d{2}-\d{2}$/.test(nextDueDate)) {
      return sendJson(ctx.res, 400, { error: 'Neplatný formát data (očekává se YYYY-MM-DD).' });
    }
    const batchNumber = b.batchNumber?.trim() || null;
    const notes = b.notes?.trim() || null;

    ctx.db
      .prepare(
        `INSERT INTO patient_vaccinations (id, practice_id, patient_id, vaccine_name, batch_number, applied_at, next_due_date, reminder_sent_at, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, null, ?)`
      )
      .run(id, s.practiceId, pat.id, b.vaccineName.trim(), batchNumber, appliedAt, nextDueDate, notes);

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'patient_vaccination',
      entityId: id,
      action: 'RECORD_VACCINATION',
      summary: `Zapsána vakcinace ${b.vaccineName.trim()} pro ${pat.uid}, revakcinace ${nextDueDate}.`,
    });

    sendJson(ctx.res, 201, {
      vaccination: {
        id,
        practiceId: s.practiceId,
        patientId: pat.id,
        vaccineName: b.vaccineName.trim(),
        batchNumber: batchNumber ?? undefined,
        appliedAt,
        nextDueDate,
        notes: notes ?? undefined,
      },
    });
  });

  router.add('PATCH', '/api/v1/m01/vaccinations/:id/remind', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM01Enabled(s.practiceId, ctx.res)) return;
    const row = ctx.db
      .prepare('SELECT id FROM patient_vaccinations WHERE id = ? AND practice_id = ?')
      .get(ctx.params.id, s.practiceId) as { id: string } | undefined;
    if (!row) {
      return sendJson(ctx.res, 404, { error: 'Záznam vakcinace nebyl nalezen.' });
    }
    const now = new Date().toISOString();
    ctx.db
      .prepare('UPDATE patient_vaccinations SET reminder_sent_at = ? WHERE id = ? AND practice_id = ?')
      .run(now, row.id, s.practiceId);
    sendJson(ctx.res, 200, { ok: true, reminderSentAt: now });
  });
}
