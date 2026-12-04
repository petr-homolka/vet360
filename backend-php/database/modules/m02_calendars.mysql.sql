-- Vet360 Module M02 (Kalendáře, dostupnost, schvalování žádostí a trasy) - MySQL/MariaDB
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
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason VARCHAR(255) NOT NULL,
  INDEX idx_unav_practice (practice_id, start_date, end_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS visit_requests (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  patient_id VARCHAR(64) NULL,
  preferred_date DATE NOT NULL,
  priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  reason TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  vet_note TEXT NULL,
  scheduled_start_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_vreq_practice (practice_id, status, preferred_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
