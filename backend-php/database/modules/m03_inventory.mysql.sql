-- Vet360 Module M03 (Sklad léčiv, šarže, Auto a léková kniha) - MySQL/MariaDB
CREATE TABLE IF NOT EXISTS medication_batches (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  location_id VARCHAR(64) NOT NULL,
  catalog_item_id VARCHAR(64) NULL,
  uskvbl_preparation_id VARCHAR(64) NULL,
  medication_name VARCHAR(255) NOT NULL,
  active_substance VARCHAR(255) NULL,
  batch_number VARCHAR(80) NOT NULL,
  expiration_date DATE NOT NULL,
  opened_at DATE NULL,
  opened_shelf_life_days INT NULL,
  stock_qty DECIMAL(12, 4) NOT NULL,
  min_stock_qty DECIMAL(12, 4) NOT NULL DEFAULT 5,
  unit VARCHAR(32) NOT NULL,
  food_producing_allowed TINYINT(1) NOT NULL DEFAULT 0,
  default_withdrawal_days_meat INT NOT NULL DEFAULT 0,
  default_withdrawal_days_milk INT NOT NULL DEFAULT 0,
  default_withdrawal_days_eggs INT NOT NULL DEFAULT 0,
  target_species_json JSON NOT NULL,
  supplier_name VARCHAR(190) NULL,
  received_at DATETIME(3) NOT NULL,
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
  note VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL,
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
  withdrawal_end_meat DATE NULL,
  withdrawal_end_milk DATE NULL,
  withdrawal_end_eggs DATE NULL,
  recorded_at DATETIME(3) NOT NULL,
  INDEX idx_ledger_practice (practice_id, recorded_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
