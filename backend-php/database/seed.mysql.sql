-- Vet360 Výchozí seed pro novou MySQL/MariaDB databázi (idempotentní)
-- DŮLEŽITÉ BEZPEČNOSTNÍ UPOZORNĚNÍ:
--   Po prvním přihlášení jako admin@vet360-praxe.cz OKAMŽITĚ změňte výchozí heslo v Nastavení -> Můj účet!
--   Výchozí PBKDF2-SHA256 heslo níže pro počáteční instalaci je: Vet360Admin!2026

SET NAMES utf8mb4;

INSERT IGNORE INTO practices (
  id, name, ico, dic, is_vat_payer, iban, phone, email, website, street, city, zip, country, is_active, created_at
) VALUES (
  'prac_main',
  'Veterinární praxe Vet360 s.r.o.',
  '08765432',
  'CZ08765432',
  1,
  'CZ6508000000192000145399',
  '+420 602 100 200',
  'ordinace@vet360-praxe.cz',
  'https://vet360.cz',
  'Veterinární 12',
  'Praha',
  '11000',
  'Česká republika',
  1,
  '2026-01-01T08:00:00.000Z'
);

INSERT IGNORE INTO practice_settings (practice_id, settings_json, updated_at) VALUES (
  'prac_main',
  '{"timezone":"Europe/Prague","timeFormat":"24h","dateFormat":"DD.MM.YYYY","defaultVatRate":21,"currency":"CZK","invoiceDueDays":14,"communicationChannels":{"email":true,"sms":false}}',
  '2026-01-01T08:00:00.000Z'
);

INSERT IGNORE INTO practice_modules (practice_id, module_id, enabled, updated_at) VALUES
  ('prac_main', 'M01', 1, '2026-01-01T08:00:00.000Z'),
  ('prac_main', 'M02', 1, '2026-01-01T08:00:00.000Z'),
  ('prac_main', 'M03', 1, '2026-01-01T08:00:00.000Z'),
  ('prac_main', 'M04', 1, '2026-01-01T08:00:00.000Z'),
  ('prac_main', 'M11', 0, '2026-01-01T08:00:00.000Z');

-- Počáteční administrátor praxe (výchozí heslo: Vet360Admin!2026 -> ihned změnit!)
INSERT IGNORE INTO users (
  id, practice_id, client_id, email, password_hash, full_name, role, is_active, created_at
) VALUES (
  'usr_admin_main',
  'prac_main',
  NULL,
  'admin@vet360-praxe.cz',
  'pbkdf2_sha256:100000:fcda1a28ef86bdadf26d1748cef590d1:42cc2a07cbb53921f50b6d813bf24b2fdc366c6c088e87e81e836ec4ac5b9c75',
  'MVDr. Správce Praxe',
  'vet_admin',
  1,
  '2026-01-01T08:00:00.000Z'
);

INSERT IGNORE INTO locations (id, practice_id, name, type, address, is_active) VALUES
  ('loc_clinic', 'prac_main', 'Hlavní ordinace', 'clinic', 'Veterinární 12, Praha', 1),
  ('loc_van', 'prac_main', 'Výjezdní vůz č. 1', 'mobile_van', 'Mobilní terénní sklad', 1);

INSERT IGNORE INTO business_hours (practice_id, day_of_week, is_open, start_time, end_time) VALUES
  ('prac_main', 1, 1, '08:00', '17:00'),
  ('prac_main', 2, 1, '08:00', '17:00'),
  ('prac_main', 3, 1, '08:00', '17:00'),
  ('prac_main', 4, 1, '08:00', '17:00'),
  ('prac_main', 5, 1, '08:00', '16:00'),
  ('prac_main', 6, 0, '09:00', '12:00'),
  ('prac_main', 0, 0, '09:00', '12:00');

-- Druhově cílené výchozí šablony pokynů
INSERT IGNORE INTO advice_templates (id, practice_id, title, category, body, target_categories_json, target_species_codes_json) VALUES
  ('tpl_dog_gi', 'prac_main', 'Šetřící dieta po gastrointestinálním zákroku', 'Pes – péče', 'Po dobu 48 hodin podávejte malé dávky vařené rýže a kuřecího masa (4–5× denně). Voda volně k dispozici po malých doušcích.', '["COMPANION"]', '["PES"]'),
  ('tpl_cat_med', 'prac_main', 'Aplikace léčiv kočce v klidu', 'Kočka – péče', 'Léčivo podejte v malém množství oblíbené pasty nebo pomocí aplikátoru přímo za kořen jazyka. Při odmítání stravy delším než 24 hodin kontaktujte ordinaci.', '["COMPANION"]', '["KOC"]'),
  ('tpl_horse_col', 'prac_main', 'Klidový režim a sledování po kolice', 'Kůň – pooperační/kolika', 'Zajistěte hladovku po dobu 6 hodin s postupným přístupem k vlažné vodě. Sledujte peristaltiku a případný neklid či lehání.', '["EQUINE"]', '["KON"]'),
  ('tpl_cattle_wd', 'prac_main', 'Dodržení ochranných lhůt hospodářských zvířat', 'Hospodářská – ochranné lhůty', 'Přísně dodržte uvedené ochranné lhůty na maso a mléko dle § 69 zák. 378/2007 Sb. Ošetřené kusy označte ve stájovém deníku.', '["LIVESTOCK"]', '["SKO","OVC","KOZ","PRA"]');
