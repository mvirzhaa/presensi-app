// Pembuat file iCalendar (RFC 5545) tanpa dependensi.
// Dipakai untuk: lampiran undangan email (METHOD:REQUEST), pembatalan (METHOD:CANCEL),
// unduhan .ics per event, dan feed langganan kalender (METHOD:PUBLISH) untuk Google Calendar/Outlook.

import { eventRange } from '@/lib/eventTime';

const PRODID = '-//Sistem Presensi Event//Kalender//ID';

function esc(v) {
  return String(v ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

// Lipat baris > 75 oktet (byte UTF-8) sesuai RFC 5545.
function fold(line) {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = '';
  let curLen = 0;
  for (const ch of line) {
    const len = Buffer.byteLength(ch, 'utf8');
    const limit = out.length === 0 ? 75 : 74; // baris lanjutan diawali 1 spasi
    if (curLen + len > limit) {
      out.push(cur);
      cur = '';
      curLen = 0;
    }
    cur += ch;
    curLen += len;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const utcStamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const dateOnly = (d, offsetMs) => {
  // tanggal lokal dari instant + offset
  const x = new Date(d.getTime() + offsetMs);
  return x.toISOString().slice(0, 10).replace(/-/g, '');
};

function offsetMs() {
  const raw = String(process.env.APP_UTC_OFFSET || '+07:00');
  const m = raw.match(/^([+-])(\d{2}):(\d{2})$/);
  if (!m) return 7 * 3600000;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000;
}

export function eventUid(ev) {
  const host = (() => {
    try {
      return new URL(process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost').hostname;
    } catch {
      return 'localhost';
    }
  })();
  return `${ev.public_id}@${host}`;
}

export function presensiUrl(ev) {
  const base = String(process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
  return `${base}/presensi/${ev.public_id}`;
}

function descriptionOf(ev) {
  const lines = [];
  if (ev.tipe_kegiatan) lines.push(`Jenis: ${ev.tipe_kegiatan}`);
  if (ev.sub_tema) lines.push(ev.sub_tema);
  if (ev.narsum) lines.push(`Narasumber: ${ev.narsum}${ev.ket_narsum ? ` (${ev.ket_narsum})` : ''}`);
  if (ev.pic_event) lines.push(`PIC: ${ev.pic_event}`);
  if (ev.contact) lines.push(`Kontak: ${ev.contact}`);
  if (Number(ev.mode_event) === 1 && ev.link_online) lines.push(`Link online: ${ev.link_online}`);
  lines.push(`Presensi: ${presensiUrl(ev)}`);
  return lines.join('\n');
}

/**
 * Baris VEVENT untuk satu event.
 * opts: { organizer:{name,email}, attendees:[{email,name,partstat}], reminders:[{minutes_before}], cancelled }
 */
function vevent(ev, opts = {}) {
  const r = eventRange(ev);
  if (!r) return [];
  const off = offsetMs();
  const L = ['BEGIN:VEVENT', `UID:${eventUid(ev)}`, `DTSTAMP:${utcStamp(new Date())}`];
  L.push(`SEQUENCE:${Number(ev.ics_sequence) || 0}`);
  if (r.allDay) {
    L.push(`DTSTART;VALUE=DATE:${dateOnly(r.start, off)}`);
    L.push(`DTEND;VALUE=DATE:${dateOnly(r.end, off)}`);
  } else {
    L.push(`DTSTART:${utcStamp(r.start)}`);
    L.push(`DTEND:${utcStamp(r.end)}`);
  }
  L.push(`SUMMARY:${esc(ev.nama_event)}`);
  const loc = Number(ev.mode_event) === 1 && ev.link_online ? `${ev.lokasi_event || 'Online'} (${ev.link_online})` : ev.lokasi_event;
  if (loc) L.push(`LOCATION:${esc(loc)}`);
  L.push(`DESCRIPTION:${esc(descriptionOf(ev))}`);
  L.push(`URL:${presensiUrl(ev)}`);
  L.push(`STATUS:${opts.cancelled ? 'CANCELLED' : 'CONFIRMED'}`);
  if (opts.organizer?.email) {
    L.push(`ORGANIZER;CN=${esc(opts.organizer.name || opts.organizer.email)}:mailto:${opts.organizer.email}`);
  }
  for (const a of opts.attendees || []) {
    if (!a.email) continue;
    const ps = { accepted: 'ACCEPTED', declined: 'DECLINED', tentative: 'TENTATIVE' }[a.partstat] || 'NEEDS-ACTION';
    L.push(`ATTENDEE;CN=${esc(a.name || a.email)};ROLE=REQ-PARTICIPANT;PARTSTAT=${ps};RSVP=TRUE:mailto:${a.email}`);
  }
  if (!opts.cancelled) {
    for (const rem of opts.reminders || []) {
      const m = Math.max(0, Number(rem.minutes_before) || 0);
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(ev.nama_event)}`, `TRIGGER:-PT${m}M`, 'END:VALARM');
    }
  }
  L.push('END:VEVENT');
  return L;
}

function wrap(method, bodyLines, calName) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${PRODID}`, 'CALSCALE:GREGORIAN'];
  if (method) L.push(`METHOD:${method}`);
  if (calName) L.push(`X-WR-CALNAME:${esc(calName)}`, `X-WR-TIMEZONE:${process.env.APP_TIMEZONE || 'Asia/Jakarta'}`);
  L.push(...bodyLines, 'END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

/** iCalendar undangan / pembaruan (REQUEST) atau pembatalan (CANCEL) untuk satu event. */
export function buildInviteIcs(ev, opts = {}) {
  return wrap(opts.cancelled ? 'CANCEL' : 'REQUEST', vevent(ev, opts));
}

/** iCalendar satu event untuk diunduh ("Tambah ke kalender"). */
export function buildEventIcs(ev, reminders = []) {
  return wrap('PUBLISH', vevent(ev, { reminders }));
}

/** Feed langganan berisi banyak event. */
export function buildFeedIcs(events, calName, remindersByEvent = new Map()) {
  const body = [];
  for (const ev of events) body.push(...vevent(ev, { reminders: remindersByEvent.get(ev.id) || [] }));
  return wrap('PUBLISH', body, calName);
}

/** Link "Tambahkan ke Google Calendar" (template URL). */
export function googleCalendarUrl(ev) {
  const r = eventRange(ev);
  if (!r) return null;
  const off = offsetMs();
  const dates = r.allDay ? `${dateOnly(r.start, off)}/${dateOnly(r.end, off)}` : `${utcStamp(r.start)}/${utcStamp(r.end)}`;
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.nama_event || '',
    dates,
    details: descriptionOf(ev),
    location: ev.lokasi_event || '',
  });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}
