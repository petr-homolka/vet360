-- Vet360 Production MySQL 8.0 / MariaDB 10.6+ Schema (Webglobe hosting)
-- Multi-tenant ready via practice_id on all domain tables.

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS practices (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  ico VARCHAR(20) NULL,
  dic VARCHAR(24) NULL,
  is_vat_payer TINYINT(1) NOT NULL DEFAULT 1,
  iban VARCHAR(40) NULL,
  phone VARCHAR(40) NULL,
  email VARCHAR(190) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS practice_modules (
  practice_id VARCHAR(64) NOT NULL,
  module_id VARCHAR(16) NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (practice_id, module_id),
  CONSTRAINT fk_pm_practice FOREIGN KEY (practice_id) REFERENCES practices(id)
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
  created_at DATETIME(3) NOT NULL,
  INDEX idx_users_practice (practice_id),
  CONSTRAINT fk_users_practice FOREIGN KEY (practice_id) REFERENCES practices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token VARCHAR(128) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  practice_id VARCHAR(64) NOT NULL,
  device_label VARCHAR(120) NULL,
  created_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  INDEX idx_sessions_user (user_id),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS locations (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  name VARCHAR(190) NOT NULL,
  type VARCHAR(32) NOT NULL,
  address VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  INDEX idx_locations_practice (practice_id),
  CONSTRAINT fk_loc_practice FOREIGN KEY (practice_id) REFERENCES practices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clients (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  type VARCHAR(32) NOT NULL,
  display_name VARCHAR(255) NOT NULL,
  ico VARCHAR(20) NULL,
  dic VARCHAR(24) NULL,
  farm_number VARCHAR(32) NULL,
  billing_address_json JSON NOT NULL,
  field_address_json JSON NULL,
  gps_lat DECIMAL(10, 7) NULL,
  gps_lng DECIMAL(10, 7) NULL,
  arrival_note TEXT NULL,
  phone VARCHAR(40) NOT NULL,
  email VARCHAR(190) NULL,
  notes TEXT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_clients_practice (practice_id),
  CONSTRAINT fk_clients_practice FOREIGN KEY (practice_id) REFERENCES practices(id)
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
  birth_date DATE NULL,
  is_birth_date_approx TINYINT(1) NOT NULL DEFAULT 0,
  is_group TINYINT(1) NOT NULL DEFAULT 0,
  animal_count INT NOT NULL DEFAULT 1,
  group_or_location_tag VARCHAR(190) NULL,
  external_ids_json JSON NOT NULL,
  clinical_alerts_json JSON NOT NULL,
  tags_json JSON NOT NULL,
  husbandry_notes TEXT NULL,
  wildlife_origin_note TEXT NULL,
  wildlife_outcome VARCHAR(190) NULL,
  owner_history_json JSON NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_patients_practice (practice_id),
  INDEX idx_patients_client (client_id),
  CONSTRAINT fk_patients_practice FOREIGN KEY (practice_id) REFERENCES practices(id),
  CONSTRAINT fk_patients_client FOREIGN KEY (client_id) REFERENCES clients(id)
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
  uskvbl_preparation_id VARCHAR(64) NULL,
  uskvbl_registration_number VARCHAR(64) NULL,
  issue_class_name VARCHAR(120) NULL,
  dispensing_mode VARCHAR(32) NULL,
  active_substance VARCHAR(255) NULL,
  atc_vet VARCHAR(64) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_catalog_practice (practice_id),
  CONSTRAINT fk_catalog_practice FOREIGN KEY (practice_id) REFERENCES practices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS calendar_events (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  layer VARCHAR(32) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  start_at DATETIME(3) NOT NULL,
  end_at DATETIME(3) NOT NULL,
  all_day TINYINT(1) NOT NULL DEFAULT 0,
  client_id VARCHAR(64) NULL,
  patient_id VARCHAR(64) NULL,
  location_id VARCHAR(64) NULL,
  assigned_user_id VARCHAR(64) NULL,
  travel_minutes_before INT NULL,
  priority VARCHAR(16) NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'scheduled',
  created_at DATETIME(3) NOT NULL,
  INDEX idx_cal_practice_start (practice_id, start_at),
  CONSTRAINT fk_cal_practice FOREIGN KEY (practice_id) REFERENCES practices(id)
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
  created_at DATETIME(3) NOT NULL,
  INDEX idx_audit_practice (practice_id, created_at),
  CONSTRAINT fk_audit_practice FOREIGN KEY (practice_id) REFERENCES practices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS uskvbl_preparations (
  preparation_id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  registration_number VARCHAR(64) NULL,
  holder_name VARCHAR(255) NULL,
  registration_date VARCHAR(64) NULL,
  spc_id VARCHAR(64) NULL,
  spc_extension VARCHAR(16) NULL,
  target_species_json JSON NOT NULL,
  substances_json JSON NOT NULL,
  atc_json JSON NOT NULL,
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

SET FOREIGN_KEY_CHECKS = 1;
