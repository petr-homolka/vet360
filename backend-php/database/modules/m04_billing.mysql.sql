-- Vet360 Module M04 (Účtenky, faktury, EET 2.0 a banka) - MySQL/MariaDB
CREATE TABLE IF NOT EXISTS documents (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  doc_type VARCHAR(24) NOT NULL,
  doc_number VARCHAR(40) NOT NULL,
  variable_symbol VARCHAR(20) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  patient_id VARCHAR(64) NULL,
  visit_id VARCHAR(64) NULL,
  items_json JSON NOT NULL,
  total_net DECIMAL(12, 2) NOT NULL,
  total_vat DECIMAL(12, 2) NOT NULL,
  total_gross DECIMAL(12, 2) NOT NULL,
  payment_method VARCHAR(24) NOT NULL,
  is_contact_payment TINYINT(1) NOT NULL DEFAULT 1,
  eet_status VARCHAR(32) NOT NULL,
  eet_receipt_id VARCHAR(120) NULL,
  spayd_qr VARCHAR(255) NOT NULL,
  due_date DATE NULL,
  paid_at DATETIME(3) NULL,
  bank_match_status VARCHAR(24) NOT NULL,
  issued_at DATETIME(3) NOT NULL,
  INDEX idx_docs_practice_vs (practice_id, variable_symbol)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bank_transactions (
  id VARCHAR(64) PRIMARY KEY,
  practice_id VARCHAR(64) NOT NULL,
  variable_symbol VARCHAR(20) NOT NULL,
  amount_czk DECIMAL(12, 2) NOT NULL,
  counterparty_name VARCHAR(190) NULL,
  booked_at DATETIME(3) NOT NULL,
  matched_document_id VARCHAR(64) NULL,
  INDEX idx_bank_practice_vs (practice_id, variable_symbol)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
