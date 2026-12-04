-- Vet360 Module M01 (Klinická dokumentace a návštěvy) - MySQL/MariaDB
CREATE TABLE IF NOT EXISTS cases (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  patient_id VARCHAR(64) NOT NULL,
  title VARCHAR(255) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'open',
  opened_at DATE NOT NULL,
  INDEX idx_cases_practice (practice_id, patient_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS visits (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  visit_number VARCHAR(40) NOT NULL,
  patient_id VARCHAR(64) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  case_id VARCHAR(64) NULL,
  visit_date DATETIME(3) NOT NULL,
  status VARCHAR(32) NOT NULL,
  is_surgery TINYINT(1) NOT NULL DEFAULT 0,
  anesthesia_note TEXT NULL,
  anamnesis TEXT NOT NULL,
  clinical_findings TEXT NOT NULL,
  diagnosis_text VARCHAR(500) NOT NULL,
  therapy_summary TEXT NOT NULL,
  client_instructions TEXT NOT NULL,
  private_notes TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL,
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
  next_review_date DATE NULL,
  batch_id VARCHAR(64) NULL,
  quantity DECIMAL(12, 4) NULL,
  INDEX idx_rx_visit (visit_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS advice_templates (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NULL,
  title VARCHAR(255) NOT NULL,
  category VARCHAR(80) NOT NULL,
  body TEXT NOT NULL,
  INDEX idx_tpl_practice (practice_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS patient_photos (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  patient_id VARCHAR(64) NOT NULL,
  visit_id VARCHAR(64) NULL,
  caption VARCHAR(255) NOT NULL,
  data_url LONGTEXT NOT NULL,
  taken_at DATETIME(3) NOT NULL,
  INDEX idx_photos_patient (practice_id, patient_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
