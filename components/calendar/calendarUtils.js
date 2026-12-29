// Utilitas kalender di sisi klien. Semua tanggal ditangani sebagai string "YYYY-MM-DD" dan jam sebagai
// menit-sejak-tengah-malam (waktu dinding sesuai yang tersimpan di DB), sehingga tidak terpengaruh
// zona waktu perangkat pengguna.

export const HOUR_PX = 48; // tinggi 1 jam di tampilan minggu/hari
export const SNAP_MIN = 15;

const pad = (n) => String(n).padStart(2, '0');

export function toKey(d) {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
export function fromKey(k) {
  const [y, m, d] = String(k).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}
export function todayKey() {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
}
export const addDays = (k, n) => {
  const d = fromKey(k);
  d.setUTCDate(d.getUTCDate() + n);
  return toKey(d);
};
export const addMonths = (k, n) => {
  const d = fromKey(k);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return toKey(d);
};
export const weekday = (k) => fromKey(k).getUTCDay(); // 0 = Minggu
export const dayOfMonth = (k) => fromKey(k).getUTCDate();
export const sameMonth = (a, b) => a.slice(0, 7) === b.slice(0, 7);

/** Awal minggu (Senin) untuk tanggal k. */
export function startOfWeek(k, weekStartsOn = 1) {
  const diff = (weekday(k) - weekStartsOn + 7) % 7;
  return addDays(k, -diff);
}
export function startOfMonth(k) {
  return `${k.slice(0, 7)}-01`;
}
/** 6 minggu x 7 hari untuk grid bulan. */
export function monthGrid(k) {
  const first = startOfWeek(startOfMonth(k));
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}
export function weekDays(k) {
  const s = startOfWeek(k);
  return Array.from({ length: 7 }, (_, i) => addDays(s, i));
}

export function timeToMin(t) {
  if (!t) return null;
  const m = String(t).match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
export function minToTime(min) {
  const m = Math.max(0, Math.min(24 * 60 - 1, Math.round(min)));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}
export const fmtTime = (min) => minToTime(min).replace(':', '.');

/** Normalisasi event API -> { ...ev, date, allDay, startMin, endMin } */
export function normalizeEvent(ev) {
  const date = String(ev.tanggal_event || '').slice(0, 10);
  const startMin = timeToMin(ev.waktu_event);
  let endMin = timeToMin(ev.waktu_end);
  if (startMin != null && (endMin == null || endMin <= startMin)) endMin = Math.min(24 * 60, startMin + 60);
  return { ...ev, date, allDay: startMin == null, startMin, endMin };
}

/** Tata letak event bertumpuk dalam satu kolom hari: tambah {col, cols}. */
export function layoutDay(events) {
  const sorted = [...events].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const out = [];
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    const cols = [];
    for (const ev of cluster) {
      let c = cols.findIndex((end) => end <= ev.startMin);
      if (c === -1) {
        c = cols.length;
        cols.push(ev.endMin);
      } else cols[c] = ev.endMin;
      ev._col = c;
    }
    for (const ev of cluster) out.push({ ...ev, col: ev._col, cols: cols.length });
    cluster = [];
  };
  for (const ev of sorted) {
    const e = { ...ev, endMin: Math.max(ev.endMin, ev.startMin + 20) };
    if (cluster.length && e.startMin >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    cluster.push(e);
    clusterEnd = Math.max(clusterEnd, e.endMin);
  }
  if (cluster.length) flush();
  return out;
}

// Palet warna ala Google Calendar
export const COLORS = {
  tomato: { bg: '#d50000', name: { id: 'Tomat', en: 'Tomato' } },
  flamingo: { bg: '#e67c73', name: { id: 'Flamingo', en: 'Flamingo' } },
  tangerine: { bg: '#f4511e', name: { id: 'Jeruk', en: 'Tangerine' } },
  banana: { bg: '#f6bf26', name: { id: 'Pisang', en: 'Banana' }, dark: true },
  sage: { bg: '#33b679', name: { id: 'Sage', en: 'Sage' } },
  basil: { bg: '#0b8043', name: { id: 'Basil', en: 'Basil' } },
  peacock: { bg: '#039be5', name: { id: 'Merak', en: 'Peacock' } },
  blueberry: { bg: '#3f51b5', name: { id: 'Bluberi', en: 'Blueberry' } },
  lavender: { bg: '#7986cb', name: { id: 'Lavender', en: 'Lavender' } },
  grape: { bg: '#8e24aa', name: { id: 'Anggur', en: 'Grape' } },
  graphite: { bg: '#616161', name: { id: 'Grafit', en: 'Graphite' } },
};
export function colorOf(ev, meId) {
  if (ev.color && COLORS[ev.color]) return COLORS[ev.color];
  return ev.user_id === meId ? COLORS.peacock : COLORS.sage;
}

export const REMINDER_PRESETS = [0, 10, 30, 60, 120, 1440, 2880, 10080];

export function reminderText(min, lang) {
  const n = Number(min) || 0;
  const id = lang !== 'en';
  if (n === 0) return id ? 'Saat acara dimulai' : 'At start time';
  if (n % 10080 === 0) return id ? `${n / 10080} minggu sebelumnya` : `${n / 10080} week(s) before`;
  if (n % 1440 === 0) return id ? `${n / 1440} hari sebelumnya` : `${n / 1440} day(s) before`;
  if (n % 60 === 0) return id ? `${n / 60} jam sebelumnya` : `${n / 60} hour(s) before`;
  return id ? `${n} menit sebelumnya` : `${n} minute(s) before`;
}

export const locale = (lang) => (lang === 'en' ? 'en-US' : 'id-ID');
export function fmtDay(k, lang, opts) {
  return fromKey(k).toLocaleDateString(locale(lang), { timeZone: 'UTC', ...opts });
}

/** Link "Tambahkan ke Google Calendar" (sisi klien, waktu dinding tanpa konversi zona). */
export function googleCalUrl(ev, tz = 'Asia/Jakarta') {
  const e = normalizeEvent(ev);
  const d = e.date.replace(/-/g, '');
  const t = (m) => `${d}T${minToTime(m).replace(':', '')}00`;
  const dates = e.allDay ? `${d}/${addDays(e.date, 1).replace(/-/g, '')}` : `${t(e.startMin)}/${t(e.endMin)}`;
  const p = new URLSearchParams({ action: 'TEMPLATE', text: e.nama_event || '', dates, location: e.lokasi_event || '', ctz: tz });
  if (e.sub_tema) p.set('details', e.sub_tema);
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

export const T = {
  id: {
    today: 'Hari ini', day: 'Hari', week: 'Minggu', month: 'Bulan', agenda: 'Agenda', create: 'Buat',
    search: 'Cari kegiatan…', myEvents: 'Event saya', otherEvents: 'Undangan & lainnya', calendars: 'Kalender',
    allDay: 'Sepanjang hari', more: (n) => `${n} lainnya`, noEvents: 'Tidak ada kegiatan', subscribe: 'Sinkron ke Google Calendar',
    prev: 'Sebelumnya', next: 'Berikutnya', loading: 'Memuat…', participants: 'peserta hadir',
    openDetail: 'Buka detail', checkinPage: 'Halaman presensi', addGoogle: 'Google Calendar', downloadIcs: 'Unduh .ics',
    delete: 'Hapus', close: 'Tutup', moveTitle: 'Pindahkan jadwal?', moveAsk: 'Kirim email pembaruan jadwal ke tamu undangan?',
    send: 'Kirim', dontSend: 'Jangan kirim', cancel: 'Batal', deleteAsk: 'Hapus kegiatan ini beserta seluruh data presensinya?',
    deleteNotify: 'Kirim email pembatalan ke tamu undangan', moved: 'Jadwal dipindahkan', saved: 'Kegiatan disimpan',
    deleted: 'Kegiatan dihapus', updateSent: (n) => `${n} email pembaruan terkirim`, shortcuts: 'Pintasan: T hari ini · D/W/M/A tampilan · J/K maju/mundur · C buat',
    readonly: 'Hanya pembuat event / superadmin yang bisa mengubah',
  },
  en: {
    today: 'Today', day: 'Day', week: 'Week', month: 'Month', agenda: 'Schedule', create: 'Create',
    search: 'Search events…', myEvents: 'My events', otherEvents: 'Invitations & others', calendars: 'Calendars',
    allDay: 'All day', more: (n) => `${n} more`, noEvents: 'No events', subscribe: 'Sync to Google Calendar',
    prev: 'Previous', next: 'Next', loading: 'Loading…', participants: 'checked in',
    openDetail: 'Open details', checkinPage: 'Check-in page', addGoogle: 'Google Calendar', downloadIcs: 'Download .ics',
    delete: 'Delete', close: 'Close', moveTitle: 'Reschedule event?', moveAsk: 'Send update emails to invited guests?',
    send: 'Send', dontSend: "Don't send", cancel: 'Cancel', deleteAsk: 'Delete this event and all of its attendance data?',
    deleteNotify: 'Send cancellation emails to invited guests', moved: 'Event rescheduled', saved: 'Event saved',
    deleted: 'Event deleted', updateSent: (n) => `${n} update email(s) sent`, shortcuts: 'Shortcuts: T today · D/W/M/A views · J/K next/prev · C create',
    readonly: 'Only the event creator / superadmin can edit',
  },
};
