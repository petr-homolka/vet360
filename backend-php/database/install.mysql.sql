-- Vet360 Kompletní produkční schéma pro MySQL 8.0+ / MariaDB 10.4+ (Webglobe, Wedos, Active24, Forpsi)
-- Jeden idempotentní instalační skript pro Core + M01 + M02 + M03 + M04 + M11 + USKVBL.
-- Všechny časové značky používají ISO-8601 UTC text (VARCHAR(40)) pro plnou shodu s REST JSON kontraktem.

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- =========================
-- CORE & MULTI-TENANCY
-- =========================

CREATE TABLE IF NOT EXISTS practices (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  ico VARCHAR(20) NULL,
  dic VARCHAR(24) NULL,
  is_vat_payer TINYINT(1) NOT NULL DEFAULT 1,
  iban VARCHAR(40) NULL,
  phone VARCHAR(40) NULL,
  email VARCHAR(190) NULL,
  website VARCHAR(255) NULL,
  street VARCHAR(255) NULL,
  city VARCHAR(120) NULL,
  zip VARCHAR(20) NULL,
  country VARCHAR(80) NULL DEFAULT 'Česká republika',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at VARCHAR(40) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS practice_settings (
  practice_id VARCHAR(64) PRIMARY KEY,
  settings_json LONGTEXT NOT NULL,
  updated_at VARCHAR(40) NOT NULL,
  CONSTRAINT fk_ps_practice FOREIGN KEY (practice_id) REFERENCES practices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS api_keys (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  name VARCHAR(190) NOT NULL,
  key_prefix VARCHAR(32) NOT NULL,
  key_hash VARCHAR(128) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  created_by VARCHAR(190) NOT NULL,
  created_at VARCHAR(40) NOT NULL,
  last_used_at VARCHAR(40) NULL,
  INDEX idx_ak_practice (practice_id),
  CONSTRAINT fk_ak_practice FOREIGN KEY (practice_id) REFERENCES practices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS practice_modules (
  practice_id VARCHAR(64) NOT NULL,
  module_id VARCHAR(16) NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  updated_at VARCHAR(40) NOT NULL,
  PRIMARY KEY (practice_id, module_id),
  CONSTRAINT fk_pm_practice FOREIGN KEY (practice_id) REFERENCES practices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  client_id VARCHAR(64) NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(190) NOT NULL,
  role VARCHAR(40) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_users_practice (practice_id),
  CONSTRAINT fk_users_practice FOREIGN KEY (practice_id) REFERENCES practices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token VARCHAR(128) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  practice_id VARCHAR(64) NOT NULL,
  device_label VARCHAR(120) NULL,
  created_at VARCHAR(40) NOT NULL,
  expires_at VARCHAR(40) NOT NULL,
  INDEX idx_sessions_user (user_id),
  INDEX idx_sessions_exp (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_rate_limits (
  rate_key VARCHAR(190) PRIMARY KEY,
  fail_count INT NOT NULL DEFAULT 0,
  reset_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS locations (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  name VARCHAR(190) NOT NULL,
  type VARCHAR(32) NOT NULL,
  address VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  INDEX idx_locations_practice (practice_id),
  CONSTRAINT fk_loc_practice FOREIGN KEY (practice_id) REFERENCES practices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clients (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  type VARCHAR(32) NOT NULL,
  display_name VARCHAR(255) NOT NULL,
  ico VARCHAR(20) NULL,
  dic VARCHAR(24) NULL,
  farm_number VARCHAR(32) NULL,
  billing_address_json LONGTEXT NOT NULL,
  field_address_json LONGTEXT NULL,
  gps_lat DECIMAL(10, 7) NULL,
  gps_lng DECIMAL(10, 7) NULL,
  arrival_note TEXT NULL,
  phone VARCHAR(40) NOT NULL,
  phone_secondary VARCHAR(40) NULL,
  email VARCHAR(190) NULL,
  fax VARCHAR(40) NULL,
  data_box_id VARCHAR(32) NULL,
  website VARCHAR(255) NULL,
  bank_account VARCHAR(64) NULL,
  preferred_payment_method VARCHAR(32) NULL,
  due_days INT NULL,
  tags_json LONGTEXT NOT NULL,
  contacts_json LONGTEXT NOT NULL,
  notes TEXT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL,
  INDEX idx_clients_practice (practice_id),
  CONSTRAINT fk_clients_practice FOREIGN KEY (practice_id) REFERENCES practices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS patients (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  uid VARCHAR(40) NOT NULL UNIQUE,
  qr_payload_url VARCHAR(255) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  name VARCHAR(190) NOT NULL,
  category VARCHAR(32) NOT NULL,
  is_food_producing TINYINT(1) NOT NULL DEFAULT 0,
  equine_passport_status VARCHAR(40) NOT NULL DEFAULT 'NOT_APPLICABLE',
  species_code VARCHAR(16) NOT NULL,
  species_name VARCHAR(120) NOT NULL,
  latin_name VARCHAR(160) NULL,
  family_name VARCHAR(120) NULL,
  itis_tsn VARCHAR(32) NULL,
  breed VARCHAR(120) NULL,
  sex VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN',
  birth_date VARCHAR(20) NULL,
  is_birth_date_approx TINYINT(1) NOT NULL DEFAULT 0,
  is_group TINYINT(1) NOT NULL DEFAULT 0,
  animal_count INT NOT NULL DEFAULT 1,
  group_or_location_tag VARCHAR(190) NULL,
  external_ids_json LONGTEXT NOT NULL,
  clinical_alerts_json LONGTEXT NOT NULL,
  tags_json LONGTEXT NOT NULL,
  husbandry_notes TEXT NULL,
  wildlife_origin_note TEXT NULL,
  wildlife_outcome VARCHAR(190) NULL,
  owner_history_json LONGTEXT NOT NULL,
  custom_tabs_json LONGTEXT NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL,
  INDEX idx_patients_practice (practice_id),
  INDEX idx_patients_client (client_id),
  CONSTRAINT fk_patients_practice FOREIGN KEY (practice_id) REFERENCES practices(id) ON DELETE CASCADE,
  CONSTRAINT fk_patients_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS catalog_items (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  code VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  item_type VARCHAR(32) NOT NULL,
  unit VARCHAR(32) NOT NULL,
  unit_price_net DECIMAL(12, 2) NOT NULL,
  vat_rate TINYINT NOT NULL DEFAULT 21,
  purchase_price_net DECIMAL(12, 2) NULL,
  pricing_mode VARCHAR(32) NOT NULL DEFAULT 'fixed',
  margin_pct DECIMAL(8, 2) NULL,
  supplier_name VARCHAR(190) NULL,
  notes TEXT NULL,
  uskvbl_preparation_id VARCHAR(64) NULL,
  uskvbl_registration_number VARCHAR(64) NULL,
  issue_class_name VARCHAR(120) NULL,
  dispensing_mode VARCHAR(32) NULL,
  active_substance VARCHAR(255) NULL,
  atc_vet VARCHAR(64) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  updated_at VARCHAR(40) NOT NULL,
  INDEX idx_catalog_practice (practice_id),
  CONSTRAINT fk_catalog_practice FOREIGN KEY (practice_id) REFERENCES practices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS catalog_price_history (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  catalog_item_id VARCHAR(64) NOT NULL,
  price_kind VARCHAR(32) NOT NULL,
  effective_date VARCHAR(20) NOT NULL,
  unit_price_net DECIMAL(12, 2) NOT NULL,
  quantity DECIMAL(12, 4) NULL,
  supplier_name VARCHAR(190) NULL,
  document_ref VARCHAR(120) NULL,
  batch_number VARCHAR(80) NULL,
  note VARCHAR(255) NULL,
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_cph_item_date (practice_id, catalog_item_id, price_kind, effective_date),
  CONSTRAINT fk_cph_practice FOREIGN KEY (practice_id) REFERENCES practices(id) ON DELETE CASCADE,
  CONSTRAINT fk_cph_item FOREIGN KEY (catalog_item_id) REFERENCES catalog_items(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  actor_user_id VARCHAR(64) NOT NULL,
  actor_name VARCHAR(190) NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id VARCHAR(64) NOT NULL,
  action VARCHAR(64) NOT NULL,
  summary TEXT NOT NULL,
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_audit_practice (practice_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS uskvbl_preparations (
  preparation_id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  registration_number VARCHAR(64) NULL,
  holder_name VARCHAR(255) NULL,
  registration_date VARCHAR(64) NULL,
  spc_id VARCHAR(64) NULL,
  spc_extension VARCHAR(16) NULL,
  target_species_json LONGTEXT NOT NULL,
  substances_json LONGTEXT NOT NULL,
  atc_json LONGTEXT NOT NULL,
  cancelled_info VARCHAR(255) NULL,
  INDEX idx_uskvbl_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS uskvbl_packages (
  package_code VARCHAR(64) PRIMARY KEY,
  preparation_id VARCHAR(64) NOT NULL,
  package_size VARCHAR(120) NULL,
  issue_class_id VARCHAR(16) NULL,
  issue_class_name VARCHAR(120) NULL,
  package_invalid_date VARCHAR(64) NULL,
  INDEX idx_uskvbl_pkg_prep (preparation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS uskvbl_spc_cache (
  preparation_id VARCHAR(64) PRIMARY KEY,
  spc_url VARCHAR(500) NULL,
  spc_extension VARCHAR(16) NULL,
  status VARCHAR(32) NOT NULL,
  note TEXT NULL,
  sections_json LONGTEXT NOT NULL,
  full_text LONGTEXT NULL,
  fetched_at VARCHAR(40) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =========================
-- M01: KLINICKÁ DOKUMENTACE, VÁHY, VAKCINACE, FOTO
-- =========================

CREATE TABLE IF NOT EXISTS cases (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  patient_id VARCHAR(64) NOT NULL,
  title VARCHAR(255) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'open',
  opened_at VARCHAR(40) NOT NULL,
  INDEX idx_cases_practice (practice_id, patient_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS visits (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  visit_number VARCHAR(40) NOT NULL,
  patient_id VARCHAR(64) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  case_id VARCHAR(64) NULL,
  visit_date VARCHAR(40) NOT NULL,
  status VARCHAR(32) NOT NULL,
  is_surgery TINYINT(1) NOT NULL DEFAULT 0,
  anesthesia_note TEXT NULL,
  anamnesis LONGTEXT NOT NULL,
  clinical_findings LONGTEXT NOT NULL,
  diagnosis_text VARCHAR(500) NOT NULL,
  therapy_summary LONGTEXT NOT NULL,
  client_instructions LONGTEXT NOT NULL,
  private_notes LONGTEXT NOT NULL,
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_visits_practice (practice_id, visit_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS visit_prescriptions (
  id VARCHAR(64) PRIMARY KEY,
  visit_id VARCHAR(64) NOT NULL,
  medicine_name VARCHAR(255) NOT NULL,
  dosage VARCHAR(120) NOT NULL,
  frequency VARCHAR(120) NOT NULL,
  duration VARCHAR(120) NOT NULL,
  notes TEXT NULL,
  next_review_date VARCHAR(20) NULL,
  batch_id VARCHAR(64) NULL,
  quantity DECIMAL(12, 4) NULL,
  INDEX idx_rx_visit (visit_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS advice_templates (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NULL,
  title VARCHAR(255) NOT NULL,
  category VARCHAR(80) NOT NULL,
  body LONGTEXT NOT NULL,
  target_categories_json LONGTEXT NOT NULL,
  target_species_codes_json LONGTEXT NOT NULL,
  INDEX idx_tpl_practice (practice_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS patient_photos (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  patient_id VARCHAR(64) NOT NULL,
  visit_id VARCHAR(64) NULL,
  caption VARCHAR(255) NOT NULL,
  data_url LONGTEXT NOT NULL,
  taken_at VARCHAR(40) NOT NULL,
  INDEX idx_photos_patient (practice_id, patient_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS patient_weights (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  patient_id VARCHAR(64) NOT NULL,
  weight_kg DECIMAL(10, 3) NOT NULL,
  measured_at VARCHAR(40) NOT NULL,
  note VARCHAR(255) NULL,
  INDEX idx_weights_patient (practice_id, patient_id, measured_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS patient_vaccinations (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  patient_id VARCHAR(64) NOT NULL,
  vaccine_name VARCHAR(255) NOT NULL,
  batch_number VARCHAR(80) NULL,
  applied_at VARCHAR(20) NOT NULL,
  next_due_date VARCHAR(20) NOT NULL,
  reminder_sent_at VARCHAR(40) NULL,
  notes VARCHAR(500) NULL,
  INDEX idx_vax_practice_due (practice_id, next_due_date),
  INDEX idx_vax_patient (practice_id, patient_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =========================
-- M02: KALENDÁŘE, TRASY A ŽÁDOSTI
-- =========================

CREATE TABLE IF NOT EXISTS calendar_events (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  layer VARCHAR(32) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  start_at VARCHAR(40) NOT NULL,
  end_at VARCHAR(40) NOT NULL,
  all_day TINYINT(1) NOT NULL DEFAULT 0,
  client_id VARCHAR(64) NULL,
  patient_id VARCHAR(64) NULL,
  location_id VARCHAR(64) NULL,
  assigned_user_id VARCHAR(64) NULL,
  travel_minutes_before INT NULL,
  priority VARCHAR(16) NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'scheduled',
  event_kind VARCHAR(32) NOT NULL DEFAULT 'field_visit',
  include_in_route TINYINT(1) NOT NULL DEFAULT 0,
  address VARCHAR(255) NULL,
  gps_lat DECIMAL(10, 7) NULL,
  gps_lng DECIMAL(10, 7) NULL,
  is_private TINYINT(1) NOT NULL DEFAULT 0,
  is_completed TINYINT(1) NOT NULL DEFAULT 0,
  external_uid VARCHAR(190) NULL,
  sync_source VARCHAR(32) NOT NULL DEFAULT 'vet360',
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_cal_practice_start (practice_id, start_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS business_hours (
  practice_id VARCHAR(64) NOT NULL,
  day_of_week TINYINT NOT NULL,
  is_open TINYINT(1) NOT NULL DEFAULT 1,
  start_time VARCHAR(8) NOT NULL,
  end_time VARCHAR(8) NOT NULL,
  PRIMARY KEY (practice_id, day_of_week)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS unavailable_dates (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  start_date VARCHAR(20) NOT NULL,
  end_date VARCHAR(20) NOT NULL,
  reason VARCHAR(255) NOT NULL,
  INDEX idx_unav_practice (practice_id, start_date, end_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS visit_requests (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  patient_id VARCHAR(64) NULL,
  preferred_date VARCHAR(20) NOT NULL,
  priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  reason TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  vet_note TEXT NULL,
  scheduled_start_at VARCHAR(40) NULL,
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_vreq_practice (practice_id, status, preferred_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS calendar_sync_configs (
  practice_id VARCHAR(64) PRIMARY KEY,
  feed_token VARCHAR(128) NOT NULL UNIQUE,
  config_json LONGTEXT NOT NULL,
  updated_at VARCHAR(40) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS custom_calendars (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  name VARCHAR(190) NOT NULL,
  color VARCHAR(24) NOT NULL DEFAULT '#6358de',
  bg VARCHAR(24) NOT NULL DEFAULT '#efeefc',
  is_system TINYINT(1) NOT NULL DEFAULT 0,
  hidden TINYINT(1) NOT NULL DEFAULT 0,
  updated_at VARCHAR(40) NOT NULL,
  INDEX idx_custom_cal_practice (practice_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =========================
-- M03: SKLAD, ŠARŽE, AUTO, OPL / NÁVYKOVÉ LÁTKY
-- =========================

CREATE TABLE IF NOT EXISTS medication_batches (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  location_id VARCHAR(64) NOT NULL,
  item_category VARCHAR(32) NOT NULL DEFAULT 'MEDICATION',
  catalog_item_id VARCHAR(64) NULL,
  uskvbl_preparation_id VARCHAR(64) NULL,
  medication_name VARCHAR(255) NOT NULL,
  active_substance VARCHAR(255) NULL,
  batch_number VARCHAR(80) NOT NULL,
  expiration_date VARCHAR(20) NOT NULL,
  opened_at VARCHAR(20) NULL,
  opened_shelf_life_days INT NULL,
  stock_qty DECIMAL(12, 4) NOT NULL,
  min_stock_qty DECIMAL(12, 4) NOT NULL DEFAULT 5,
  unit VARCHAR(32) NOT NULL,
  purchase_price_net DECIMAL(12, 2) NULL,
  document_ref VARCHAR(120) NULL,
  notes TEXT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  food_producing_allowed TINYINT(1) NOT NULL DEFAULT 0,
  default_withdrawal_days_meat INT NOT NULL DEFAULT 0,
  default_withdrawal_days_milk INT NOT NULL DEFAULT 0,
  default_withdrawal_days_eggs INT NOT NULL DEFAULT 0,
  target_species_json LONGTEXT NOT NULL,
  supplier_name VARCHAR(190) NULL,
  is_controlled_substance TINYINT(1) NOT NULL DEFAULT 0,
  received_at VARCHAR(40) NOT NULL,
  INDEX idx_batches_practice_loc (practice_id, location_id, expiration_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stock_movements (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  batch_id VARCHAR(64) NOT NULL,
  movement_type VARCHAR(32) NOT NULL,
  from_location_id VARCHAR(64) NULL,
  to_location_id VARCHAR(64) NULL,
  quantity DECIMAL(12, 4) NOT NULL,
  unit_cost_net DECIMAL(12, 2) NULL,
  document_ref VARCHAR(120) NULL,
  actor_name VARCHAR(190) NULL,
  note VARCHAR(255) NULL,
  created_at VARCHAR(40) NOT NULL,
  INDEX idx_mov_practice (practice_id, batch_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS medication_ledger (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  patient_id VARCHAR(64) NOT NULL,
  visit_id VARCHAR(64) NULL,
  batch_id VARCHAR(64) NOT NULL,
  medication_name VARCHAR(255) NOT NULL,
  batch_number VARCHAR(80) NOT NULL,
  quantity DECIMAL(12, 4) NOT NULL,
  unit VARCHAR(32) NOT NULL,
  is_off_label TINYINT(1) NOT NULL DEFAULT 0,
  off_label_justification TEXT NULL,
  withdrawal_end_meat VARCHAR(20) NULL,
  withdrawal_end_milk VARCHAR(20) NULL,
  withdrawal_end_eggs VARCHAR(20) NULL,
  recorded_at VARCHAR(40) NOT NULL,
  INDEX idx_ledger_practice (practice_id, recorded_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =========================
-- M04: ÚČTENKY, FAKTURY, EET 2.0, ISDOC, BANKA
-- =========================

CREATE TABLE IF NOT EXISTS documents (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  doc_type VARCHAR(24) NOT NULL,
  doc_number VARCHAR(40) NOT NULL,
  variable_symbol VARCHAR(20) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  patient_id VARCHAR(64) NULL,
  visit_id VARCHAR(64) NULL,
  items_json LONGTEXT NOT NULL,
  total_net DECIMAL(12, 2) NOT NULL,
  total_vat DECIMAL(12, 2) NOT NULL,
  total_gross DECIMAL(12, 2) NOT NULL,
  payment_method VARCHAR(24) NOT NULL,
  is_contact_payment TINYINT(1) NOT NULL DEFAULT 1,
  eet_status VARCHAR(32) NOT NULL,
  eet_receipt_id VARCHAR(120) NULL,
  spayd_qr VARCHAR(255) NOT NULL,
  due_date VARCHAR(20) NULL,
  paid_at VARCHAR(40) NULL,
  bank_match_status VARCHAR(24) NOT NULL,
  issued_at VARCHAR(40) NOT NULL,
  INDEX idx_docs_practice_vs (practice_id, variable_symbol)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bank_transactions (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  variable_symbol VARCHAR(20) NOT NULL,
  amount_czk DECIMAL(12, 2) NOT NULL,
  counterparty_name VARCHAR(190) NULL,
  booked_at VARCHAR(40) NOT NULL,
  matched_document_id VARCHAR(64) NULL,
  INDEX idx_bank_practice_vs (practice_id, variable_symbol)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
