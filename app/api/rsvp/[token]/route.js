import { getPool, ensureSchema } from '@/lib/db';
import { publicView } from '@/lib/eventFields';
import { successResponse, errorResponse, notFoundResponse, serverErrorResponse } from '@/lib/apiResponse';

// Endpoint publik RSVP (tanpa login) — akses hanya dengan token rahasia 40 karakter dari email undangan.
const CHOICES = ['accepted', 'declined', 'tentative'];

async function load(token) {
  if (!/^[a-f0-9]{40}$/.test(String(token || ''))) return null;
  const pool = getPool();
  await ensureSchema(pool);
  const [rows] = await pool.query(
    `SELECT i.id AS invite_id, i.label, i.email, i.rsvp_status, i.rsvp_at, e.*
       FROM event_invites i JOIN events e ON e.id = i.event_id
      WHERE i.rsvp_token = ? LIMIT 1`,
    [token]
  );
  return rows[0] || null;
}

const view = (r) => ({
  event: publicView(r),
  invitee: { label: r.label, email: r.email },
  rsvp_status: r.rsvp_status,
  rsvp_at: r.rsvp_at,
});

export async function GET(_request, { params }) {
  try {
    const r = await load(params.token);
    if (!r) return notFoundResponse('Tautan undangan tidak valid atau sudah dihapus.');
    return successResponse(view(r));
  } catch (err) {
    return serverErrorResponse(err);
  }
}

// POST { status: 'accepted'|'declined'|'tentative' }
export async function POST(request, { params }) {
  try {
    const r = await load(params.token);
    if (!r) return notFoundResponse('Tautan undangan tidak valid atau sudah dihapus.');
    const body = await request.json().catch(() => ({}));
    if (!CHOICES.includes(body.status)) return errorResponse('Pilihan tidak valid', 400);
    await getPool().query('UPDATE event_invites SET rsvp_status = ?, rsvp_at = NOW() WHERE id = ?', [body.status, r.invite_id]);
    return successResponse(view({ ...r, rsvp_status: body.status, rsvp_at: new Date().toISOString() }));
  } catch (err) {
    return serverErrorResponse(err);
  }
}
