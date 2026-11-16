import crypto from 'crypto';
import { getPool } from '@/lib/db';
import { renderPoster, readNarsumPhoto } from '@/lib/poster';

// GET /api/events/:publicId/poster -> poster kegiatan PNG 1080x1080.
// PUBLIK (hanya info publik kegiatan; tidak memuat token/QR presensi/notulensi).
const cache = new Map(); // kunci = hash isi -> Buffer (maks 40)

export async function GET(request, { params }) {
  try {
    const pool = getPool();
    const [rows] = await pool.query('SELECT * FROM events WHERE public_id = ?', [params.id]);
    if (rows.length === 0) return new Response('Event tidak ditemukan', { status: 404 });
    const e = rows[0];

    const d = {
      tipe_kegiatan: e.tipe_kegiatan || 'KEGIATAN',
      nm_kegiatan: e.nama_event,
      sub_tema: e.sub_tema,
      narsum: e.narsum,
      ket_narsum: e.ket_narsum,
      ruangan: Number(e.mode_event) === 1 ? 'Online' : e.lokasi_event,
      tanggal: e.tanggal_event,
      waktu: e.waktu_event,
      waktu_end: e.waktu_end,
      contact: e.contact,
    };
    const key = crypto.createHash('sha1').update(JSON.stringify([d, e.narsum_foto])).digest('hex');
    let png = cache.get(key);
    if (!png) {
      png = await renderPoster(d, readNarsumPhoto(e.narsum_foto));
      if (cache.size >= 40) cache.delete(cache.keys().next().value);
      cache.set(key, png);
    }
    const fileName = String(e.nama_event).replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 60) || 'poster';
    const dl = new URL(request.url).searchParams.get('download') === '1';
    return new Response(png, {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=300',
        ...(dl ? { 'Content-Disposition': `attachment; filename="poster-${fileName}.png"` } : {}),
      },
    });
  } catch (err) {
    console.error('Poster error:', err);
    return new Response('Gagal membuat poster', { status: 500 });
  }
}
