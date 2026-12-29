import { getPool, ensureSchema } from '@/lib/db';
import { visibleWhere } from '@/lib/eventAccess';
import { buildFeedIcs } from '@/lib/ics';
import { localDate } from '@/lib/reminders';

export const dynamic = 'force-dynamic';

// GET /api/calendar/feed/<token>.ics -> feed iCalendar pribadi untuk dilanggani di Google Calendar
// ("Tambahkan kalender > Dari URL"), Apple Calendar, atau Outlook. Isi: event yang dibuat pengguna &
// event yang mengundang email/username-nya, 90 hari ke belakang s/d 1 tahun ke depan.
export async function GET(_request, { params }) {
  const token = String(params.token || '').replace(/\.ics$/i, '');
  if (!/^[a-f0-9]{40}$/.test(token)) return new Response('Not found', { status: 404 });

  const pool = getPool();
  await ensureSchema(pool);
  const [[user]] = await pool.query('SELECT id, username, nama, role, is_active FROM users WHERE calendar_token = ?', [token]);
  if (!user || !user.is_active) return new Response('Not found', { status: 404 });

  // feed hanya berisi event milik/undangan (superadmin pun tidak memuat semua event)
  const w = await visibleWhere({ id: user.id, username: user.username, role: 'admin' });
  const now = Date.now();
  const [events] = await pool.query(
    `SELECT e.* FROM events e WHERE ${w.sql} AND e.tanggal_event BETWEEN ? AND ? ORDER BY e.tanggal_event LIMIT 2000`,
    [...w.params, localDate(new Date(now - 90 * 86400000)), localDate(new Date(now + 366 * 86400000))]
  );
  const byEvent = new Map();
  if (events.length) {
    const [rems] = await pool.query(
      `SELECT event_id, minutes_before FROM event_reminders WHERE event_id IN (${events.map(() => '?').join(',')})`,
      events.map((e) => e.id)
    );
    for (const r of rems) {
      if (!byEvent.has(r.event_id)) byEvent.set(r.event_id, []);
      byEvent.get(r.event_id).push(r);
    }
  }
  return new Response(buildFeedIcs(events, `Kegiatan – ${user.nama}`, byEvent), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
