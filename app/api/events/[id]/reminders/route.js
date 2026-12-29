import { getPool, ensureSchema } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/session';
import { canEdit, canView } from '@/lib/eventAccess';
import { successResponse, errorResponse, unauthorizedResponse, forbiddenResponse, notFoundResponse, serverErrorResponse } from '@/lib/apiResponse';

// Pengingat per event.
//   channel 'email' : dikirim otomatis ke pembuat event + semua undangan ber-email (kecuali yang menolak)
//   channel 'popup' : notifikasi di browser bagi pengguna yang membuka aplikasi
const MAX_MIN = 40320; // 4 minggu
const MAX_PER_EVENT = 10;

async function loadEvent(pool, publicId) {
  await ensureSchema(pool);
  const [rows] = await pool.query('SELECT id, user_id FROM events WHERE public_id = ?', [publicId]);
  return rows[0] || null;
}

async function list(pool, eventId) {
  const [rows] = await pool.query(
    `SELECT r.id, r.minutes_before, r.channel, r.created_at,
            (SELECT COUNT(*) FROM reminder_logs l WHERE l.reminder_id = r.id AND l.status = 'sent') AS sent_count
       FROM event_reminders r WHERE r.event_id = ? ORDER BY r.minutes_before DESC, r.channel`,
    [eventId]
  );
  return rows;
}

export async function GET(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const pool = getPool();
    const ev = await loadEvent(pool, params.id);
    if (!ev) return notFoundResponse('Event tidak ditemukan');
    if (!(await canView(session, ev))) return forbiddenResponse();
    return successResponse(await list(pool, ev.id));
  } catch (err) {
    return serverErrorResponse(err, 'Gagal memuat pengingat');
  }
}

// POST { minutes_before, channel }  atau  { reminders: [{minutes_before, channel}], replace: true }
export async function POST(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const pool = getPool();
    const ev = await loadEvent(pool, params.id);
    if (!ev) return notFoundResponse('Event tidak ditemukan');
    if (!canEdit(session, ev)) return forbiddenResponse();
    const body = await request.json().catch(() => ({}));
    const items = Array.isArray(body.reminders) ? body.reminders : [body];
    const clean = [];
    for (const it of items.slice(0, MAX_PER_EVENT)) {
      const m = parseInt(it.minutes_before, 10);
      if (!Number.isFinite(m) || m < 0 || m > MAX_MIN) return errorResponse('Waktu pengingat harus 0 – 40320 menit (4 minggu).', 400);
      clean.push({ m, ch: it.channel === 'popup' ? 'popup' : 'email' });
    }
    if (body.replace) await pool.query('DELETE FROM event_reminders WHERE event_id = ?', [ev.id]);
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM event_reminders WHERE event_id = ?', [ev.id]);
    if (n + clean.length > MAX_PER_EVENT) return errorResponse(`Maksimal ${MAX_PER_EVENT} pengingat per event.`, 400);
    for (const c of clean) {
      await pool.query('INSERT IGNORE INTO event_reminders (event_id, minutes_before, channel, created_by) VALUES (?, ?, ?, ?)', [ev.id, c.m, c.ch, session.id]);
    }
    return successResponse(await list(pool, ev.id), 201);
  } catch (err) {
    return serverErrorResponse(err, 'Gagal menyimpan pengingat');
  }
}

// DELETE ?reminderId=
export async function DELETE(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const rid = parseInt(new URL(request.url).searchParams.get('reminderId'), 10);
    if (!Number.isFinite(rid)) return errorResponse('reminderId wajib', 400);
    const pool = getPool();
    const ev = await loadEvent(pool, params.id);
    if (!ev) return notFoundResponse('Event tidak ditemukan');
    if (!canEdit(session, ev)) return forbiddenResponse();
    await pool.query('DELETE FROM event_reminders WHERE id = ? AND event_id = ?', [rid, ev.id]);
    return successResponse(await list(pool, ev.id));
  } catch (err) {
    return serverErrorResponse(err, 'Gagal menghapus pengingat');
  }
}
