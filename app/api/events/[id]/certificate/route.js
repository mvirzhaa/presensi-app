import { getPool } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/session';
import { canEdit } from '@/lib/eventAccess';
import { verifyCertToken } from '@/lib/cert';
import { renderCertificate } from '@/lib/poster';

// GET /api/events/:publicId/certificate?participantId=&token=  -> sertifikat kehadiran PNG.
// Boleh bila: token sertifikat benar (diberikan ke peserta saat presensi) ATAU pengguna login
// adalah pengelola event (pembuat/superadmin). Hanya peserta yang tercatat HADIR (status 1).
export async function GET(request, { params }) {
  try {
    const sp = new URL(request.url).searchParams;
    const participantId = parseInt(sp.get('participantId'), 10);
    if (!Number.isFinite(participantId)) return new Response('participantId wajib', { status: 400 });

    const pool = getPool();
    const [ev] = await pool.query('SELECT id, user_id, nama_event, tanggal_event FROM events WHERE public_id = ?', [params.id]);
    if (ev.length === 0) return new Response('Event tidak ditemukan', { status: 404 });
    const event = ev[0];

    const session = await getSessionFromRequest(request);
    const allowed = canEdit(session, event) || verifyCertToken(event.id, participantId, sp.get('token'));
    if (!allowed) return new Response('Forbidden', { status: 403 });

    const [pr] = await pool.query('SELECT nama, status_absen FROM participants WHERE id = ? AND event_id = ?', [participantId, event.id]);
    if (pr.length === 0) return new Response('Peserta tidak ditemukan', { status: 404 });
    if (Number(pr[0].status_absen) !== 1) return new Response('Sertifikat hanya untuk peserta yang hadir', { status: 403 });

    const png = await renderCertificate({ nama: pr[0].nama, nm_kegiatan: event.nama_event, tanggal: event.tanggal_event });
    return new Response(png, {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline; filename="sertifikat.png"' },
    });
  } catch (err) {
    console.error('Certificate error:', err);
    return new Response('Gagal membuat sertifikat', { status: 500 });
  }
}
