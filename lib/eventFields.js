// Kolom event yang dipakai bersama oleh banyak route + pembersih nilai kolom detail kegiatan.

export const EVENT_COLUMNS = `
  e.public_id, e.user_id, e.nama_event, e.tanggal_event, e.waktu_event, e.lokasi_event, e.pic_event,
  e.require_location, e.fix_location, e.target_latitude, e.target_longitude, e.radius_meters,
  e.notulensi, e.created_at,
  e.tipe_kegiatan, e.sub_tema, e.narsum, e.ket_narsum, e.narsum_foto, e.contact, e.mode_event,
  e.link_online, e.waktu_end, e.nm_pengundang, e.pertemuan, e.legacy_id, e.color, e.ics_sequence,
  u.nama AS creator_nama, u.username AS creator_username, u.ucl_user_id AS creator_ucl_user_id
`;

// Palet warna event di kalender (nama mengikuti gaya Google Calendar)
export const EVENT_COLORS = ['tomato', 'flamingo', 'tangerine', 'banana', 'sage', 'basil', 'peacock', 'blueberry', 'lavender', 'grape', 'graphite'];

const str = (max) => (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));

// Kolom detail kegiatan yang boleh diisi dari body (nama kolom -> pembersih nilai)
export const DETAIL_FIELDS = {
  tipe_kegiatan: str(100),
  sub_tema: str(2000),
  narsum: str(255),
  ket_narsum: str(255),
  contact: str(100),
  link_online: str(500),
  nm_pengundang: str(255),
  waktu_end: str(8),
  mode_event: (v) => (Number(v) === 1 ? 1 : 0),
  pertemuan: (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : null),
  color: (v) => (EVENT_COLORS.includes(String(v)) ? String(v) : null),
};

// Hanya field ini yang boleh dilihat publik (halaman presensi publik lewat QR / poster).
const PUBLIC_KEYS = [
  'public_id', 'nama_event', 'tanggal_event', 'waktu_event', 'waktu_end', 'lokasi_event', 'pic_event',
  'require_location', 'fix_location', 'target_latitude', 'target_longitude', 'radius_meters',
  'tipe_kegiatan', 'sub_tema', 'narsum', 'ket_narsum', 'contact', 'mode_event', 'link_online',
];
export function publicView(ev) {
  const out = {};
  PUBLIC_KEYS.forEach((k) => (out[k] = ev[k]));
  return out;
}
