import { getPool } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/session';
import { canEdit } from '@/lib/eventAccess';
import { uclFetch, eventSummary, uclConfigured } from '@/lib/ucl';
import { smtpConfigured } from '@/lib/mailer';
import { emailInvites, loadFullEvent, newToken } from '@/lib/inviteMail';
import { successResponse, errorResponse, unauthorizedResponse, forbiddenResponse, notFoundResponse, serverErrorResponse } from '@/lib/apiResponse';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_BATCH = 300;

async function loadEvent(pool, publicId) {
  const [rows] = await pool.query('SELECT * FROM events WHERE public_id = ?', [publicId]);
  return rows[0] || null;
}

// Kirim undangan. Email tamu (kind 'email') dikirim langsung lewat SMTP lengkap dengan undangan kalender
// (.ics) + tombol RSVP. Pengguna/grup UCL dikirim lewat UCL (email + push UCL Mobile).
// Bila SMTP belum diatur tetapi UCL tersedia, email tamu tetap diteruskan ke UCL (perilaku lama).
// Tidak melempar: kegagalan membuat status 'failed' (bisa dikirim ulang).
async function notify(pool, eventRow, invites, actor) {
  if (!invites.length) return { sent: 0, failed: 0, error: null };
  const smtp = smtpConfigured();
  const ucl = uclConfigured();
  const viaSmtp = invites.filter((i) => i.email && (i.kind === 'email' ? smtp || !ucl : !ucl && smtp));
  const viaUcl = invites.filter((i) => !viaSmtp.includes(i));

  let sent = 0;
  let failed = 0;
  const errors = [];

  if (viaSmtp.length) {
    const ev = await loadFullEvent(pool, 'e.id = ?', eventRow.id);
    const r = await emailInvites(ev, viaSmtp, { mode: 'invite', actorName: actor.nama });
    sent += r.sent;
    failed += r.failed;
    if (r.errors.length) errors.push(r.errors[0]);
  }

  if (viaUcl.length) {
    let results = [];
    let error = null;
    try {
      const out = await uclFetch('/integrations/event-invitations', {
        method: 'POST',
        body: {
          event: eventSummary(eventRow),
          invited_by: { nama: actor.nama },
          invitees: viaUcl.map((i) => ({ id: i.id, kind: i.kind, ref: i.ref, label: i.label, email: i.email })),
        },
      });
      results = out.results || [];
    } catch (e) {
      error = e.message;
      errors.push(e.message);
    }
    const byId = new Map(results.map((r) => [Number(r.id), r]));
    for (const inv of viaUcl) {
      const r = byId.get(inv.id);
      const ok = r && (r.status === 'sent' || r.status === 'partial');
      if (ok) sent++;
      else failed++;
      await pool.query('UPDATE event_invites SET status = ?, notified_at = ?, last_error = ? WHERE id = ?', [
        ok ? 'sent' : 'failed',
        ok ? new Date() : null,
        ok ? null : String(error || (r && r.message) || 'Gagal dikirim lewat UCL').slice(0, 500),
        inv.id,
      ]);
    }
  }
  return { sent, failed, error: errors[0] || null };
}

// GET /api/events/:publicId/invites -> daftar undangan (pengelola event)
export async function GET(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const pool = getPool();
    const event = await loadEvent(pool, params.id);
    if (!event) return notFoundResponse('Event tidak ditemukan');
    if (!canEdit(session, event)) return forbiddenResponse();
    const [rows] = await pool.query(
      'SELECT id, kind, ref, label, email, status, notified_at, created_at, rsvp_status, rsvp_at, last_error FROM event_invites WHERE event_id = ? ORDER BY id DESC',
      [event.id]
    );
    return successResponse(rows);
  } catch (err) {
    return serverErrorResponse(err, 'Gagal mengambil undangan');
  }
}

// POST /api/events/:publicId/invites  { invitees:[{kind:'user'|'group'|'email', ref, label?, email?}], notify?:true }
// -> menyimpan undangan baru (duplikat diabaikan) lalu mengirim email + push lewat UCL.
export async function POST(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const pool = getPool();
    const event = await loadEvent(pool, params.id);
    if (!event) return notFoundResponse('Event tidak ditemukan');
    if (!canEdit(session, event)) return forbiddenResponse();

    const body = await request.json();
    const list = Array.isArray(body.invitees) ? body.invitees.slice(0, MAX_BATCH) : [];
    if (!list.length) return errorResponse('Pilih minimal satu peserta/grup/email.', 400);

    const fresh = [];
    for (const it of list) {
      const kind = ['user', 'group', 'email'].includes(it.kind) ? it.kind : null;
      let ref = String(it.ref || '').trim().slice(0, 255);
      let email = String(it.email || '').trim().toLowerCase().slice(0, 255);
      if (!kind || !ref) continue;
      if (kind === 'email') {
        ref = ref.toLowerCase();
        email = ref;
        if (!EMAIL_RE.test(email)) return errorResponse(`Email tidak valid: ${ref}`, 400);
      }
      const label = String(it.label || '').trim().slice(0, 255) || null;
      const [ins] = await pool.query(
        'INSERT IGNORE INTO event_invites (event_id, kind, ref, label, email, created_by, rsvp_token) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [event.id, kind, ref, label, email || null, session.id, newToken()]
      );
      if (ins.affectedRows) fresh.push({ id: ins.insertId, kind, ref, label, email: email || null, rsvp_status: 'needs_action' });
    }

    const result = body.notify === false ? { sent: 0, failed: 0, error: null } : await notify(pool, event, fresh, session);
    return successResponse({ added: fresh.length, duplicates: list.length - fresh.length, ...result }, 201);
  } catch (err) {
    return serverErrorResponse(err, 'Gagal menyimpan undangan');
  }
}

// PUT /api/events/:publicId/invites  -> kirim ulang undangan yang pending/failed
export async function PUT(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const pool = getPool();
    const event = await loadEvent(pool, params.id);
    if (!event) return notFoundResponse('Event tidak ditemukan');
    if (!canEdit(session, event)) return forbiddenResponse();
    const [rows] = await pool.query(
      "SELECT id, kind, ref, label, email, rsvp_status, rsvp_token FROM event_invites WHERE event_id = ? AND status IN ('pending','failed') LIMIT ?",
      [event.id, MAX_BATCH]
    );
    return successResponse(await notify(pool, event, rows, session));
  } catch (err) {
    return serverErrorResponse(err, 'Gagal mengirim ulang undangan');
  }
}

// DELETE /api/events/:publicId/invites?inviteId=
export async function DELETE(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const inviteId = parseInt(new URL(request.url).searchParams.get('inviteId'), 10);
    if (!Number.isFinite(inviteId)) return errorResponse('inviteId wajib', 400);
    const pool = getPool();
    const event = await loadEvent(pool, params.id);
    if (!event) return notFoundResponse('Event tidak ditemukan');
    if (!canEdit(session, event)) return forbiddenResponse();
    await pool.query('DELETE FROM event_invites WHERE id = ? AND event_id = ?', [inviteId, event.id]);
    return successResponse();
  } catch (err) {
    return serverErrorResponse(err, 'Gagal menghapus undangan');
  }
}
