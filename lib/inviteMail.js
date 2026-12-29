// Pengiriman undangan kalender lewat email (SMTP) beserta lampiran .ics & tautan RSVP.

import crypto from 'crypto';
import { getPool } from '@/lib/db';
import { sendMail, smtpConfigured, fromParts } from '@/lib/mailer';
import { buildInviteIcs } from '@/lib/ics';
import { inviteEmail, cancelEmail } from '@/lib/emailTemplates';

export const newToken = () => crypto.randomBytes(20).toString('hex');

export async function loadFullEvent(pool, where, param) {
  const [rows] = await pool.query(
    `SELECT e.*, u.nama AS creator_nama, u.email AS creator_email
       FROM events e LEFT JOIN users u ON u.id = e.user_id WHERE ${where} LIMIT 1`,
    [param]
  );
  return rows[0] || null;
}

export async function remindersOf(pool, eventId) {
  const [rows] = await pool.query(
    'SELECT id, minutes_before, channel FROM event_reminders WHERE event_id = ? ORDER BY minutes_before DESC',
    [eventId]
  );
  return rows;
}

async function ensureRsvpToken(pool, invite) {
  if (invite.rsvp_token) return invite.rsvp_token;
  const t = newToken();
  await pool.query('UPDATE event_invites SET rsvp_token = ? WHERE id = ? AND rsvp_token IS NULL', [t, invite.id]);
  const [[row]] = await pool.query('SELECT rsvp_token FROM event_invites WHERE id = ?', [invite.id]);
  return row?.rsvp_token || t;
}

function organizer(ev) {
  const f = fromParts();
  return { name: ev.creator_nama || ev.pic_event || f.name, email: f.email };
}

/**
 * Kirim email undangan/pembaruan ke daftar undangan (yang punya email).
 * mode: 'invite' | 'update' | 'cancel'. Mengembalikan { sent, failed, errors[] } dan memperbarui status.
 */
export async function emailInvites(ev, invites, { mode = 'invite', actorName } = {}) {
  const pool = getPool();
  const targets = invites.filter((i) => i.email);
  const result = { sent: 0, failed: 0, errors: [] };
  if (!targets.length) return result;

  if (!smtpConfigured()) {
    const msg = 'SMTP belum dikonfigurasi (isi SMTP_HOST & MAIL_FROM di .env.local).';
    for (const inv of targets) {
      if (mode === 'invite') {
        await pool.query("UPDATE event_invites SET status = 'failed', last_error = ? WHERE id = ?", [msg, inv.id]);
      }
    }
    return { sent: 0, failed: targets.length, errors: [msg] };
  }

  const reminders = mode === 'cancel' ? [] : (await remindersOf(pool, ev.id)).filter((r) => r.channel === 'email');
  const org = organizer(ev);

  for (const inv of targets) {
    try {
      const token = mode === 'cancel' ? null : await ensureRsvpToken(pool, inv);
      const ics = buildInviteIcs(ev, {
        organizer: org,
        attendees: [{ email: inv.email, name: inv.label, partstat: inv.rsvp_status }],
        reminders,
        cancelled: mode === 'cancel',
      });
      const tpl =
        mode === 'cancel'
          ? cancelEmail(ev, { inviterName: actorName || ev.creator_nama })
          : inviteEmail(ev, { inviterName: actorName || ev.creator_nama, token, isUpdate: mode === 'update' });
      await sendMail({
        to: inv.label && inv.label !== inv.email ? `"${inv.label.replace(/"/g, '')}" <${inv.email}>` : inv.email,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
        ics: { method: mode === 'cancel' ? 'CANCEL' : 'REQUEST', content: ics },
        replyTo: ev.creator_email || undefined,
      });
      result.sent++;
      if (mode !== 'cancel') {
        await pool.query("UPDATE event_invites SET status = 'sent', notified_at = NOW(), last_error = NULL WHERE id = ?", [inv.id]);
      }
    } catch (e) {
      result.failed++;
      result.errors.push(`${inv.email}: ${e.message}`);
      if (mode !== 'cancel') {
        await pool.query("UPDATE event_invites SET status = 'failed', last_error = ? WHERE id = ?", [String(e.message).slice(0, 500), inv.id]);
      }
    }
  }
  return result;
}

/** Semua undangan yang punya email untuk sebuah event (kecuali yang menolak, untuk mode update). */
export async function emailableInvites(pool, eventId, { excludeDeclined = false } = {}) {
  const [rows] = await pool.query(
    `SELECT id, kind, ref, label, email, status, rsvp_status, rsvp_token
       FROM event_invites WHERE event_id = ? AND email IS NOT NULL AND email <> ''
       ${excludeDeclined ? "AND rsvp_status <> 'declined'" : ''}`,
    [eventId]
  );
  return rows;
}
