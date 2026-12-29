// Pengiriman email langsung lewat SMTP (nodemailer) untuk undangan, pembaruan, pembatalan & pengingat.
// Konfigurasi (.env.local):
//   SMTP_HOST, SMTP_PORT (587), SMTP_SECURE (false; true untuk port 465), SMTP_USER, SMTP_PASS,
//   MAIL_FROM="Presensi UIKA <noreply@domain.ac.id>"
// Contoh Gmail: SMTP_HOST=smtp.gmail.com, SMTP_PORT=465, SMTP_SECURE=true, SMTP_PASS=<App Password 16 digit>.

import nodemailer from 'nodemailer';

let transporter = null;

export function smtpConfigured() {
  return !!(process.env.SMTP_HOST && (process.env.MAIL_FROM || process.env.SMTP_USER));
}

export function mailFrom() {
  return process.env.MAIL_FROM || process.env.SMTP_USER;
}

/** { name, email } dari MAIL_FROM ("Nama <a@b.c>" atau "a@b.c"). */
export function fromParts() {
  const raw = String(mailFrom() || '');
  const m = raw.match(/^\s*"?([^"<]*)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || m[2].trim(), email: m[2].trim() };
  return { name: raw.trim(), email: raw.trim() };
}

function getTransporter() {
  if (transporter) return transporter;
  const port = Number(process.env.SMTP_PORT) || 587;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: String(process.env.SMTP_SECURE || (port === 465 ? 'true' : 'false')) === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
  });
  return transporter;
}

/**
 * Kirim satu email. ics: { method:'REQUEST'|'CANCEL'|'PUBLISH', content } -> ditempel sebagai undangan
 * kalender sehingga Gmail/Outlook menampilkan kartu acara + tombol Ya/Tidak/Mungkin.
 */
export async function sendMail({ to, subject, html, text, ics, replyTo }) {
  if (!smtpConfigured()) {
    const e = new Error('SMTP belum dikonfigurasi (SMTP_HOST / MAIL_FROM).');
    e.code = 'SMTP_NOT_CONFIGURED';
    throw e;
  }
  const msg = { from: mailFrom(), to, subject, html, text, replyTo };
  if (ics?.content) {
    msg.icalEvent = { method: ics.method || 'REQUEST', filename: 'undangan.ics', content: ics.content };
  }
  return getTransporter().sendMail(msg);
}

export async function verifySmtp() {
  if (!smtpConfigured()) return { ok: false, error: 'SMTP belum dikonfigurasi' };
  try {
    await getTransporter().verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
