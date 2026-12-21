-- PennyWise MySQL 8+ Database Schema
-- Run in MySQL Workbench, phpMyAdmin, or mysql CLI:
--   CREATE DATABASE pennywise CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
--   USE pennywise;
--   SOURCE server/schema.sql;

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  email VARCHAR(191) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  name VARCHAR(120) NOT NULL DEFAULT '',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pw_loans (
  user_id VARCHAR(36) NOT NULL,
  id VARCHAR(80) NOT NULL,
  data JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deleted TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, id),
  KEY idx_pw_loans_user_updated (user_id, updated_at),
  CONSTRAINT fk_pw_loans_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pw_payments (
  user_id VARCHAR(36) NOT NULL,
  id VARCHAR(80) NOT NULL,
  loan_id VARCHAR(80) NOT NULL DEFAULT '',
  data JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deleted TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, id),
  KEY idx_pw_payments_user_updated (user_id, updated_at),
  KEY idx_pw_payments_loan (user_id, loan_id),
  CONSTRAINT fk_pw_payments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pw_reminders (
  user_id VARCHAR(36) NOT NULL,
  id VARCHAR(80) NOT NULL,
  loan_id VARCHAR(80) NOT NULL DEFAULT '',
  data JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deleted TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, id),
  KEY idx_pw_reminders_user_updated (user_id, updated_at),
  CONSTRAINT fk_pw_reminders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pw_settings (
  user_id VARCHAR(36) NOT NULL PRIMARY KEY,
  data JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_pw_settings_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
