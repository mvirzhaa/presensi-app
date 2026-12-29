-- =====================================================================
-- MIGRASI FITUR KALENDER, UNDANGAN EMAIL (RSVP) & PENGINGAT
-- Catatan: aplikasi menjalankan migrasi ini OTOMATIS saat pertama kali terhubung ke database
-- (lib/db.js -> ensureSchema). File ini disediakan bila Anda ingin menjalankannya manual:
--   mysql -u root -p presensi_db < migrasi_kalender.sql
-- Aman untuk database hasil dump presensi_db_20261229.sql. Jalankan SEKALI saja
-- (ALTER TABLE ADD COLUMN akan error bila kolom sudah ada).
-- =====================================================================

-- Tabel undangan (sudah dibuat otomatis oleh versi sebelumnya, tetapi belum ada di dump)
CREATE TABLE IF NOT EXISTS event_invites (
  id INT AUTO_INCREMENT PRIMARY KEY,
  event_id INT NOT NULL,
  kind ENUM('user','group','email') NOT NULL,
  ref VARCHAR(255) NOT NULL,
  label VARCHAR(255) NULL,
  email VARCHAR(255) NULL,
  status ENUM('pending','sent','failed') NOT NULL DEFAULT 'pending',
  notified_at DATETIME NULL,
  created_by INT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_event_invite (event_id, kind, ref),
  CONSTRAINT fk_event_invites_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Status konfirmasi kehadiran (RSVP) undangan
ALTER TABLE event_invites
  ADD COLUMN rsvp_status ENUM('needs_action','accepted','declined','tentative') NOT NULL DEFAULT 'needs_action',
  ADD COLUMN rsvp_token CHAR(40) NULL,
  ADD COLUMN rsvp_at DATETIME NULL,
  ADD COLUMN last_error VARCHAR(500) NULL,
  ADD UNIQUE KEY uq_event_invites_rsvp_token (rsvp_token);

-- Warna event di kalender & nomor revisi iCalendar (agar update jadwal menimpa acara yang sama)
ALTER TABLE events
  ADD COLUMN color VARCHAR(20) NULL,
  ADD COLUMN ics_sequence INT NOT NULL DEFAULT 0,
  ADD INDEX idx_events_tanggal (tanggal_event);

-- Token feed iCal pribadi (langganan Google Calendar)
ALTER TABLE users
  ADD COLUMN calendar_token CHAR(40) NULL,
  ADD UNIQUE KEY uq_users_calendar_token (calendar_token);

-- Pengingat per event
CREATE TABLE IF NOT EXISTS event_reminders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  event_id INT NOT NULL,
  minutes_before INT NOT NULL,
  channel ENUM('email','popup') NOT NULL DEFAULT 'email',
  created_by INT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_event_reminder (event_id, minutes_before, channel),
  CONSTRAINT fk_event_reminders_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Log pengiriman pengingat (mencegah email ganda)
CREATE TABLE IF NOT EXISTS reminder_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  reminder_id INT NOT NULL,
  recipient_email VARCHAR(255) NOT NULL,
  event_start DATETIME NOT NULL,
  status ENUM('sent','failed') NOT NULL,
  attempts INT NOT NULL DEFAULT 1,
  last_error VARCHAR(500) NULL,
  sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_reminder_log (reminder_id, recipient_email, event_start),
  CONSTRAINT fk_reminder_logs_reminder FOREIGN KEY (reminder_id) REFERENCES event_reminders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- (Opsional) beri pengingat default 1 hari & 1 jam (email) untuk event MENDATANG yang sudah ada.
-- Hapus tanda komentar jika diinginkan:
-- INSERT IGNORE INTO event_reminders (event_id, minutes_before, channel)
--   SELECT id, 1440, 'email' FROM events WHERE tanggal_event >= CURDATE()
--   UNION ALL SELECT id, 60, 'email' FROM events WHERE tanggal_event >= CURDATE();
