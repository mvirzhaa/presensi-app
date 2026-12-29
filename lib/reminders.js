// Pekerja pengingat email. Dipanggil tiap menit oleh:
//   - instrumentation.js (otomatis saat server Next.js berjalan; matikan dengan REMINDER_WORKER=off), atau
//   - cron eksternal: GET /api/cron/reminders dengan header X-Cron-Secret: <CRON_SECRET>
// Setiap (pengingat, penerima, jadwal event) hanya dikirim sekali; gagal dicoba ulang maks. 3 kali.
// Bila event dipindah jadwalnya, pengingat dikirim lagi untuk jadwal yang baru.

import { getPool, ensureSchema } from '@/lib/db';
import { sendMail, smtpConfigured } from '@/lib/mailer';
import { reminderEmail } from '@/lib/emailTemplates';
import { reminderAnchor, toSqlUtc, utcOffset } from '@/lib/eventTime';

const MAX_ATTEMPTS = 3;
let running = false;

function graceMs() {
  const m = parseInt(process.env.REMINDER_GRACE_MINUTES, 10);
  return (Number.isFinite(m) && m > 0 ? m : 30) * 60000;
}

/** Tanggal lokal (YYYY-MM-DD) untuk instant tertentu sesuai APP_UTC_OFFSET. */
export function localDate(d) {
  const m = utcOffset().match(/^([+-])(\d{2}):(\d{2})$/);
  const off = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000;
  return new Date(d.getTime() + off).toISOString().slice(0, 10);
}

/** Pengingat (channel tertentu) yang jatuh tempo pada `now`, dari daftar baris event+pengingat. */
export function dueItems(rows, now = new Date()) {
  const out = [];
  for (const r of rows) {
    const anchor = reminderAnchor(r);
    if (!anchor) continue;
    const due = new Date(anchor.getTime() - Number(r.minutes_before) * 60000);
    const late = now.getTime() - due.getTime();
    if (late < 0 || late > graceMs()) continue; // belum waktunya / sudah terlalu lama lewat
    if (now.getTime() > anchor.getTime() + 15 * 60000) continue; // acara sudah berjalan
    const remaining = Math.max(0, Math.round((anchor.getTime() - now.getTime()) / 60000));
    const minutesLeft = Math.abs(remaining - Number(r.minutes_before)) <= 5 ? Number(r.minutes_before) : remaining;
    out.push({ row: r, anchor, due, minutesLeft });
  }
  return out;
}

async function candidateRows(pool, channel, extraWhere = '', extraParams = []) {
  const now = new Date();
  const from = localDate(new Date(now.getTime() - 86400000));
  const to = localDate(new Date(now.getTime() + 29 * 86400000));
  const [rows] = await pool.query(
    `SELECT r.id AS reminder_id, r.minutes_before, r.channel, e.*, u.email AS creator_email, u.nama AS creator_nama
       FROM event_reminders r
       JOIN events e ON e.id = r.event_id
       LEFT JOIN users u ON u.id = e.user_id
      WHERE r.channel = ? AND e.tanggal_event BETWEEN ? AND ? ${extraWhere}`,
    [channel, from, to, ...extraParams]
  );
  return rows;
}

export async function popupCandidates(pool, whereSql, params) {
  return candidateRows(pool, 'popup', `AND ${whereSql}`, params);
}

async function recipientsOf(pool, item) {
  const ev = item.row;
  const list = new Map();
  if (ev.creator_email) list.set(String(ev.creator_email).toLowerCase(), { email: ev.creator_email, name: ev.creator_nama, token: null });
  const [inv] = await pool.query(
    `SELECT label, email, rsvp_token FROM event_invites
      WHERE event_id = ? AND email IS NOT NULL AND email <> '' AND rsvp_status <> 'declined'`,
    [ev.id]
  );
  for (const i of inv) {
    const k = String(i.email).toLowerCase();
    if (!list.has(k) || !list.get(k).token) list.set(k, { email: i.email, name: i.label, token: i.rsvp_token });
  }
  return [...list.values()];
}

export async function runDueReminders() {
  if (running) return { skipped: 'already-running' };
  if (!smtpConfigured()) return { skipped: 'smtp-not-configured' };
  running = true;
  const summary = { checked: 0, due: 0, sent: 0, failed: 0 };
  try {
    const pool = getPool();
    await ensureSchema(pool);
    const rows = await candidateRows(pool, 'email');
    summary.checked = rows.length;
    for (const item of dueItems(rows)) {
      summary.due++;
      const startKey = toSqlUtc(item.anchor);
      for (const rc of await recipientsOf(pool, item)) {
        const email = String(rc.email).toLowerCase();
        const [[log]] = await pool.query(
          'SELECT status, attempts FROM reminder_logs WHERE reminder_id = ? AND recipient_email = ? AND event_start = ?',
          [item.row.reminder_id, email, startKey]
        );
        if (log && (log.status === 'sent' || log.attempts >= MAX_ATTEMPTS)) continue;
        let status = 'sent';
        let error = null;
        try {
          const tpl = reminderEmail(item.row, { minutesBefore: item.minutesLeft, token: rc.token });
          await sendMail({ to: rc.email, subject: tpl.subject, html: tpl.html, text: tpl.text, replyTo: item.row.creator_email || undefined });
          summary.sent++;
        } catch (e) {
          status = 'failed';
          error = String(e.message).slice(0, 500);
          summary.failed++;
        }
        await pool.query(
          `INSERT INTO reminder_logs (reminder_id, recipient_email, event_start, status, attempts, last_error)
           VALUES (?, ?, ?, ?, 1, ?)
           ON DUPLICATE KEY UPDATE status = VALUES(status), attempts = attempts + 1, last_error = VALUES(last_error), sent_at = NOW()`,
          [item.row.reminder_id, email, startKey, status, error]
        );
      }
    }
  } catch (e) {
    console.error('[reminders] gagal menjalankan pengingat:', e);
    summary.error = e.message;
  } finally {
    running = false;
  }
  return summary;
}
