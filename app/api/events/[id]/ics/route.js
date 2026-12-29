import { getPool, ensureSchema } from '@/lib/db';
import { buildEventIcs } from '@/lib/ics';
import { remindersOf } from '@/lib/inviteMail';

// GET /api/events/:publicId/ics -> file .ics satu event ("Tambah ke kalender").
// public_id tidak bisa ditebak dan sudah tersebar di QR/undangan, sama seperti halaman presensi publik.
export async function GET(_request, { params }) {
  const pool = getPool();
  await ensureSchema(pool);
  const [rows] = await pool.query('SELECT * FROM events WHERE public_id = ? LIMIT 1', [params.id]);
  const ev = rows[0];
  if (!ev) return new Response('Event tidak ditemukan', { status: 404 });
  const reminders = (await remindersOf(pool, ev.id)).filter((r) => r.channel === 'email' || r.channel === 'popup');
  const safe = String(ev.nama_event || 'event').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'event';
  return new Response(buildEventIcs(ev, reminders), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${safe}.ics"`,
      'Cache-Control': 'no-store',
    },
  });
}
