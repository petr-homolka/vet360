PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS practices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  ico TEXT,
  dic TEXT,
  is_vat_payer INTEGER NOT NULL DEFAULT 1,
  iban TEXT,
  phone TEXT,
  email TEXT,
  website TEXT,
  street TEXT,
  city TEXT,
  zip TEXT,
  country TEXT DEFAULT 'Česká republika',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS practice_settings (
  practice_id TEXT PRIMARY KEY,
  settings_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE IF NOT EXISTS practice_modules (
  practice_id TEXT NOT NULL,
  module_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (practice_id, module_id),
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  client_id TEXT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  practice_id TEXT NOT NULL,
  device_label TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS locations (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  address TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  type TEXT NOT NULL,
  display_name TEXT NOT NULL,
  ico TEXT,
  dic TEXT,
  farm_number TEXT,
  billing_address_json TEXT NOT NULL,
  field_address_json TEXT,
  gps_lat REAL,
  gps_lng REAL,
  arrival_note TEXT,
  phone TEXT NOT NULL,
  phone_secondary TEXT,
  email TEXT,
  fax TEXT,
  data_box_id TEXT,
  website TEXT,
  bank_account TEXT,
  preferred_payment_method TEXT,
  due_days INTEGER,
  tags_json TEXT NOT NULL DEFAULT '[]',
  contacts_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE INDEX IF NOT EXISTS idx_clients_practice ON clients(practice_id);

CREATE TABLE IF NOT EXISTS patients (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  uid TEXT NOT NULL UNIQUE,
  qr_payload_url TEXT NOT NULL,
  client_id TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  is_food_producing INTEGER NOT NULL DEFAULT 0,
  equine_passport_status TEXT NOT NULL DEFAULT 'NOT_APPLICABLE',
  species_code TEXT NOT NULL,
  species_name TEXT NOT NULL,
  latin_name TEXT,
  family_name TEXT,
  itis_tsn TEXT,
  breed TEXT,
  sex TEXT NOT NULL DEFAULT 'UNKNOWN',
  birth_date TEXT,
  is_birth_date_approx INTEGER NOT NULL DEFAULT 0,
  is_group INTEGER NOT NULL DEFAULT 0,
  animal_count INTEGER NOT NULL DEFAULT 1,
  group_or_location_tag TEXT,
  external_ids_json TEXT NOT NULL DEFAULT '[]',
  clinical_alerts_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  husbandry_notes TEXT,
  wildlife_origin_note TEXT,
  wildlife_outcome TEXT,
  owner_history_json TEXT NOT NULL DEFAULT '[]',
  custom_tabs_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id),
  FOREIGN KEY (client_id) REFERENCES clients(id)
);

CREATE INDEX IF NOT EXISTS idx_patients_practice ON patients(practice_id);
CREATE INDEX IF NOT EXISTS idx_patients_client ON patients(client_id);

CREATE TABLE IF NOT EXISTS catalog_items (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  item_type TEXT NOT NULL,
  unit TEXT NOT NULL,
  unit_price_net REAL NOT NULL,
  vat_rate INTEGER NOT NULL DEFAULT 21,
  purchase_price_net REAL,
  pricing_mode TEXT NOT NULL DEFAULT 'fixed',
  margin_pct REAL,
  supplier_name TEXT,
  notes TEXT,
  uskvbl_preparation_id TEXT,
  uskvbl_registration_number TEXT,
  issue_class_name TEXT,
  dispensing_mode TEXT,
  active_substance TEXT,
  atc_vet TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE INDEX IF NOT EXISTS idx_catalog_practice ON catalog_items(practice_id);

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

CREATE TABLE IF NOT EXISTS calendar_events (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  layer TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 0,
  client_id TEXT,
  patient_id TEXT,
  location_id TEXT,
  assigned_user_id TEXT,
  travel_minutes_before INTEGER,
  priority TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled',
  event_kind TEXT NOT NULL DEFAULT 'field_visit',
  include_in_route INTEGER NOT NULL DEFAULT 0,
  address TEXT,
  gps_lat REAL,
  gps_lng REAL,
  is_private INTEGER NOT NULL DEFAULT 0,
  is_completed INTEGER NOT NULL DEFAULT 0,
  external_uid TEXT,
  sync_source TEXT NOT NULL DEFAULT 'vet360',
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE INDEX IF NOT EXISTS idx_calendar_practice_start ON calendar_events(practice_id, start_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (practice_id) REFERENCES practices(id)
);

CREATE INDEX IF NOT EXISTS idx_audit_practice ON audit_logs(practice_id, created_at);

-- Official Czech USKVBL veterinary medicine registry tables (platform-level)
CREATE TABLE IF NOT EXISTS uskvbl_preparations (
  preparation_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  registration_number TEXT,
  holder_name TEXT,
  registration_date TEXT,
  spc_id TEXT,
  spc_extension TEXT,
  target_species_json TEXT NOT NULL DEFAULT '[]',
  substances_json TEXT NOT NULL DEFAULT '[]',
  atc_json TEXT NOT NULL DEFAULT '[]',
  cancelled_info TEXT
);

CREATE TABLE IF NOT EXISTS uskvbl_packages (
  package_code TEXT PRIMARY KEY,
  preparation_id TEXT NOT NULL,
  package_size TEXT,
  issue_class_id TEXT,
  issue_class_name TEXT,
  package_invalid_date TEXT
);

CREATE INDEX IF NOT EXISTS idx_uskvbl_prep_name ON uskvbl_preparations(name);
CREATE INDEX IF NOT EXISTS idx_uskvbl_pkg_prep ON uskvbl_packages(preparation_id);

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
