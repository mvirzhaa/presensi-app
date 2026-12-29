// Helper waktu event untuk kalender, file .ics, dan pengingat.
// Event disimpan sebagai tanggal (DATE) + jam (TIME) waktu lokal. Zona waktu lokal diatur lewat
// APP_UTC_OFFSET (default +07:00 / WIB; WITA = +08:00, WIT = +09:00). Indonesia tidak memakai DST,
// jadi offset tetap sudah cukup akurat.

export const DEFAULT_DURATION_MIN = 60;
// Event tanpa jam (sepanjang hari) diperlakukan mulai jam ini untuk perhitungan pengingat.
const ALL_DAY_REMINDER_HOUR = '08:00';

export function utcOffset() {
  const raw = String(process.env.APP_UTC_OFFSET || '+07:00').trim();
  return /^[+-]\d{2}:\d{2}$/.test(raw) ? raw : '+07:00';
}

export function timezoneName() {
  return process.env.APP_TIMEZONE || 'Asia/Jakarta';
}

const pad = (n) => String(n).padStart(2, '0');

export function normDate(v) {
  if (!v) return null;
  const s = String(v).trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

export function normTime(v) {
  if (!v) return null;
  const m = String(v).trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return `${pad(Number(m[1]))}:${m[2]}`;
}

/** Date (UTC instant) dari tanggal + jam lokal. */
export function localToDate(date, time) {
  const d = normDate(date);
  if (!d) return null;
  const t = normTime(time) || '00:00';
  const out = new Date(`${d}T${t}:00${utcOffset()}`);
  return isNaN(out.getTime()) ? null : out;
}

/**
 * Rentang waktu event: { allDay, start: Date, end: Date }.
 * - tanpa waktu_event => sepanjang hari (start 00:00, end hari berikutnya 00:00)
 * - tanpa waktu_end (atau waktu_end <= mulai) => durasi default 60 menit
 */
export function eventRange(ev) {
  const date = normDate(ev.tanggal_event);
  if (!date) return null;
  const startT = normTime(ev.waktu_event);
  if (!startT) {
    const start = localToDate(date, '00:00');
    return { allDay: true, start, end: new Date(start.getTime() + 86400000) };
  }
  const start = localToDate(date, startT);
  const endT = normTime(ev.waktu_end);
  let end = endT ? localToDate(date, endT) : null;
  if (!end || end <= start) end = new Date(start.getTime() + DEFAULT_DURATION_MIN * 60000);
  return { allDay: false, start, end };
}

/** Waktu acuan pengingat (event sepanjang hari: jam 08:00 pada hari itu). */
export function reminderAnchor(ev) {
  const r = eventRange(ev);
  if (!r) return null;
  return r.allDay ? localToDate(ev.tanggal_event, ALL_DAY_REMINDER_HOUR) : r.start;
}

/** "YYYY-MM-DD HH:MM:SS" dalam UTC (untuk kolom DATETIME log pengingat). */
export function toSqlUtc(d) {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** Teks tanggal & jam yang ramah dibaca, mis. "Senin, 5 Januari 2027 · 09.00–11.00 WIB". */
export function humanWhen(ev, locale = 'id-ID') {
  const date = normDate(ev.tanggal_event);
  if (!date) return '-';
  const [y, m, d] = date.split('-').map(Number);
  const dayText = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const s = normTime(ev.waktu_event);
  if (!s) return `${dayText} · ${locale.startsWith('id') ? 'Sepanjang hari' : 'All day'}`;
  const e = normTime(ev.waktu_end);
  const zone = { '+07:00': 'WIB', '+08:00': 'WITA', '+09:00': 'WIT' }[utcOffset()] || `UTC${utcOffset()}`;
  const fmt = (t) => t.replace(':', '.');
  return `${dayText} · ${fmt(s)}${e ? `–${fmt(e)}` : ''} ${zone}`;
}

/** Label durasi pengingat, mis. 1440 -> "1 hari", 90 -> "1 jam 30 menit". */
export function reminderLabel(min, lang = 'id') {
  const n = Number(min) || 0;
  const id = lang !== 'en';
  if (n === 0) return id ? 'Saat acara dimulai' : 'At start time';
  const w = Math.floor(n / 10080);
  const dd = Math.floor((n % 10080) / 1440);
  const h = Math.floor((n % 1440) / 60);
  const mm = n % 60;
  const parts = [];
  if (w) parts.push(id ? `${w} minggu` : `${w} week${w > 1 ? 's' : ''}`);
  if (dd) parts.push(id ? `${dd} hari` : `${dd} day${dd > 1 ? 's' : ''}`);
  if (h) parts.push(id ? `${h} jam` : `${h} hour${h > 1 ? 's' : ''}`);
  if (mm) parts.push(id ? `${mm} menit` : `${mm} minute${mm > 1 ? 's' : ''}`);
  return `${parts.join(' ')} ${id ? 'sebelumnya' : 'before'}`;
}

/** Pengingat default untuk event baru, dari DEFAULT_REMINDERS (menit, pisah koma). */
export function defaultReminders() {
  const raw = process.env.DEFAULT_REMINDERS ?? '1440,60';
  return String(raw)
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 40320)
    .slice(0, 5)
    .map((m) => ({ minutes_before: m, channel: 'email' }));
}
