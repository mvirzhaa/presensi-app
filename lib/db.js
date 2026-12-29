import mysql from 'mysql2/promise';
import { hashPassword } from '@/lib/password';

// Pool koneksi dibuat sekali dan dipakai ulang di seluruh aplikasi
let pool;
let schemaInitialized = false;
let schemaPromise = null;

export async function ensureSchema(p) {
  if (schemaInitialized) return;
  if (schemaPromise) return schemaPromise;

  schemaPromise = (async () => {
    try {
      // 1. Buat tabel users jika belum ada
      await p.query(`
        CREATE TABLE IF NOT EXISTS users (
          id INT AUTO_INCREMENT PRIMARY KEY,
          username VARCHAR(100) NOT NULL UNIQUE,
          password_hash VARCHAR(255) NOT NULL,
          nama VARCHAR(255) NOT NULL,
          role ENUM('superadmin', 'admin') NOT NULL DEFAULT 'admin',
          is_active TINYINT(1) NOT NULL DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB;
      `);

      // 1b. Cek kolom email pada tabel users
      const [userCols] = await p.query(`SHOW COLUMNS FROM users`);
      const userColNames = userCols.map((c) => c.Field);
      if (!userColNames.includes('email')) {
        try {
          await p.query(`ALTER TABLE users ADD COLUMN email VARCHAR(255) NULL`);
        } catch (e) {
          console.warn('Notice adding email column to users:', e.message);
        }
      }

      // 2. Cek apakah ada superadmin default
      const [userRows] = await p.query('SELECT id FROM users LIMIT 1');
      let defaultAdminId = userRows[0]?.id;

      if (userRows.length === 0) {
        const defaultUser = process.env.ADMIN_USERNAME || 'admin';
        let defaultPass = process.env.ADMIN_PASSWORD;
        if (!defaultPass) {
          // tanpa ADMIN_PASSWORD: jangan memakai sandi tebakan; buat acak & tampilkan sekali di log server
          defaultPass = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
          console.warn(`[presensi] ADMIN_PASSWORD kosong. Superadmin awal "${defaultUser}" dibuat dengan sandi acak: ${defaultPass}`);
        }
        const passwordHash = hashPassword(defaultPass);

        const [insertResult] = await p.query(
          `INSERT INTO users (username, password_hash, nama, role, is_active)
           VALUES (?, ?, ?, 'superadmin', 1)`,
          [defaultUser, passwordHash, 'Super Admin']
        );
        defaultAdminId = insertResult.insertId;
      }

      // 3. Cek kolom user_id dan notulensi pada tabel events
      const [columns] = await p.query(`SHOW COLUMNS FROM events`);
      const colNames = columns.map((c) => c.Field);

      if (!colNames.includes('user_id')) {
        try {
          await p.query(`
            ALTER TABLE events
              ADD COLUMN user_id INT NULL,
              ADD CONSTRAINT fk_events_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
          `);
        } catch (e) {
          console.warn('Notice adding user_id column:', e.message);
        }
      }

      if (!colNames.includes('notulensi')) {
        try {
          await p.query(`ALTER TABLE events ADD COLUMN notulensi MEDIUMTEXT NULL`);
        } catch (e) {
          console.warn('Notice adding notulensi column:', e.message);
        }
      }

      // Kolom untuk fitur fix lokasi / geofencing dinamis
      if (!colNames.includes('fix_location')) {
        try {
          await p.query(`ALTER TABLE events ADD COLUMN fix_location TINYINT(1) NOT NULL DEFAULT 0`);
        } catch (e) {
          console.warn('Notice adding fix_location column:', e.message);
        }
      }

      if (!colNames.includes('target_latitude')) {
        try {
          await p.query(`ALTER TABLE events ADD COLUMN target_latitude DECIMAL(10, 7) NULL`);
        } catch (e) {
          console.warn('Notice adding target_latitude column:', e.message);
        }
      }

      if (!colNames.includes('target_longitude')) {
        try {
          await p.query(`ALTER TABLE events ADD COLUMN target_longitude DECIMAL(10, 7) NULL`);
        } catch (e) {
          console.warn('Notice adding target_longitude column:', e.message);
        }
      }

      if (!colNames.includes('radius_meters')) {
        try {
          await p.query(`ALTER TABLE events ADD COLUMN radius_meters INT NOT NULL DEFAULT 50`);
        } catch (e) {
          console.warn('Notice adding radius_meters column:', e.message);
        }
      }

      // Hubungkan event lama yang belum punya user_id ke default admin jika ada
      if (defaultAdminId) {
        await p.query(`UPDATE events SET user_id = ? WHERE user_id IS NULL`, [defaultAdminId]);
      }

      // 4. Buat tabel event_files untuk dokumen dan foto kegiatan
      await p.query(`
        CREATE TABLE IF NOT EXISTS event_files (
          id INT AUTO_INCREMENT PRIMARY KEY,
          event_id INT NOT NULL,
          file_type ENUM('document', 'photo') NOT NULL,
          original_name VARCHAR(255) NOT NULL,
          file_name VARCHAR(255) NOT NULL,
          file_path VARCHAR(500) NOT NULL,
          file_size INT NOT NULL,
          mime_type VARCHAR(100) NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT fk_event_files_event
            FOREIGN KEY (event_id) REFERENCES events(id)
            ON DELETE CASCADE
        ) ENGINE=InnoDB;
      `);

      try {
        await p.query(`CREATE INDEX idx_event_files_event_id ON event_files(event_id)`);
      } catch {
        // Index mungkin sudah ada
      }

      // 5. Perluasan untuk integrasi UCL (rapat/kegiatan terpusat di Event Attendance)
      const addCol = async (table, name, ddl) => {
        const [cols] = await p.query(`SHOW COLUMNS FROM ${table}`);
        if (cols.some((c) => c.Field === name)) return;
        try {
          await p.query(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
        } catch (e) {
          console.warn(`Notice adding ${table}.${name}:`, e.message);
        }
      };
      await addCol('users', 'ucl_user_id', 'VARCHAR(64) NULL');
      await addCol('events', 'tipe_kegiatan', 'VARCHAR(100) NULL');
      await addCol('events', 'sub_tema', 'TEXT NULL');
      await addCol('events', 'narsum', 'VARCHAR(255) NULL');
      await addCol('events', 'ket_narsum', 'VARCHAR(255) NULL');
      await addCol('events', 'narsum_foto', 'VARCHAR(255) NULL');
      await addCol('events', 'contact', 'VARCHAR(100) NULL');
      await addCol('events', 'mode_event', 'TINYINT NOT NULL DEFAULT 0'); // 0 tatap muka, 1 online
      await addCol('events', 'link_online', 'VARCHAR(500) NULL');
      await addCol('events', 'waktu_end', 'TIME NULL');
      await addCol('events', 'nm_pengundang', 'VARCHAR(255) NULL');
      await addCol('events', 'pertemuan', 'INT NULL');
      await addCol('events', 'legacy_id', 'INT NULL'); // id rapat lama di UCL (hasil impor)
      await addCol('participants', 'identity_code', 'VARCHAR(50) NULL'); // NPM/NIP/NIDN (presensi dari UCL)
      await addCol('participants', 'source', "VARCHAR(20) NOT NULL DEFAULT 'public'");
      await addCol('participants', 'status_absen', 'TINYINT NOT NULL DEFAULT 1'); // 0 alfa, 1 hadir, 2 sakit, 3 izin
      await addCol('participants', 'ucl_user_id', 'VARCHAR(64) NULL');
      try {
        await p.query(`ALTER TABLE participants MODIFY signature LONGTEXT NULL`);
      } catch (e) {
        console.warn('Notice relaxing participants.signature:', e.message);
      }
      try {
        await p.query(`CREATE UNIQUE INDEX uq_participants_event_identity ON participants(event_id, identity_code)`);
      } catch {
        // sudah ada
      }
      try {
        await p.query(`CREATE UNIQUE INDEX uq_events_legacy_id ON events(legacy_id)`);
      } catch {
        // sudah ada
      }
      await p.query(`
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
        ) ENGINE=InnoDB;
      `);

      // 6. Fitur kalender: warna event, nomor revisi iCalendar, RSVP undangan, pengingat, feed iCal
      await addCol('events', 'color', 'VARCHAR(20) NULL');
      await addCol('events', 'ics_sequence', 'INT NOT NULL DEFAULT 0');
      await addCol('users', 'calendar_token', 'CHAR(40) NULL');
      await addCol(
        'event_invites',
        'rsvp_status',
        "ENUM('needs_action','accepted','declined','tentative') NOT NULL DEFAULT 'needs_action'"
      );
      await addCol('event_invites', 'rsvp_token', 'CHAR(40) NULL');
      await addCol('event_invites', 'rsvp_at', 'DATETIME NULL');
      await addCol('event_invites', 'last_error', 'VARCHAR(500) NULL');
      for (const ddl of [
        'CREATE UNIQUE INDEX uq_users_calendar_token ON users(calendar_token)',
        'CREATE UNIQUE INDEX uq_event_invites_rsvp_token ON event_invites(rsvp_token)',
        'CREATE INDEX idx_events_tanggal ON events(tanggal_event)',
      ]) {
        try {
          await p.query(ddl);
        } catch {
          // sudah ada
        }
      }
      await p.query(`
        CREATE TABLE IF NOT EXISTS event_reminders (
          id INT AUTO_INCREMENT PRIMARY KEY,
          event_id INT NOT NULL,
          minutes_before INT NOT NULL,
          channel ENUM('email','popup') NOT NULL DEFAULT 'email',
          created_by INT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_event_reminder (event_id, minutes_before, channel),
          CONSTRAINT fk_event_reminders_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
        ) ENGINE=InnoDB;
      `);
      await p.query(`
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
        ) ENGINE=InnoDB;
      `);

      schemaInitialized = true;
    } catch (err) {
      console.error('Error ensuring schema:', err);
    }
  })();

  return schemaPromise;
}

export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 3306,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'presensi_db',
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      dateStrings: true,
    });

    // Inisialisasi skema saat pool pertama kali dibuat
    ensureSchema(pool).catch((err) => {
      console.error('Failed to auto-migrate schema:', err);
    });
  }
  return pool;
}
