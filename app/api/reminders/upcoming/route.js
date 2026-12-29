import { getPool, ensureSchema } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/session';
import { visibleWhere } from '@/lib/eventAccess';
import { popupCandidates } from '@/lib/reminders';
import { reminderAnchor } from '@/lib/eventTime';
import { successResponse, unauthorizedResponse, serverErrorResponse } from '@/lib/apiResponse';

export const dynamic = 'force-dynamic';

// GET /api/reminders/upcoming -> pengingat "popup" yang jatuh tempo dalam ±beberapa menit untuk
// event milik/undangan pengguna ini (superadmin pun hanya event miliknya/undangannya, agar tidak
// dibanjiri notifikasi semua event). Dipoll oleh komponen ReminderNotifier tiap 60 detik.
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const pool = getPool();
    await ensureSchema(pool);
    const w = await visibleWhere({ ...session, role: 'admin' });
    const rows = await popupCandidates(pool, w.sql, w.params);
    const now = Date.now();
    const out = [];
    for (const r of rows) {
      const anchor = reminderAnchor(r);
      if (!anchor) continue;
      const due = anchor.getTime() - Number(r.minutes_before) * 60000;
      // jendela: jatuh tempo 15 menit terakhir s/d 2 menit ke depan, dan acara belum lewat
      if (due < now - 15 * 60000 || due > now + 2 * 60000 || anchor.getTime() < now - 15 * 60000) continue;
      out.push({
        key: `${r.reminder_id}:${anchor.toISOString()}`,
        public_id: r.public_id,
        nama_event: r.nama_event,
        lokasi_event: r.lokasi_event,
        waktu_event: r.waktu_event,
        start_at: anchor.toISOString(),
        due_at: new Date(due).toISOString(),
        minutes_before: r.minutes_before,
      });
    }
    return successResponse(out);
  } catch (err) {
    return serverErrorResponse(err, 'Gagal memuat pengingat');
  }
}
