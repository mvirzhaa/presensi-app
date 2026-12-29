import { getPool, ensureSchema } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/session';
import { newToken } from '@/lib/inviteMail';
import { appBaseUrl } from '@/lib/emailTemplates';
import { successResponse, unauthorizedResponse, serverErrorResponse } from '@/lib/apiResponse';

export const dynamic = 'force-dynamic';

const feedUrl = (t) => `${appBaseUrl()}/api/calendar/feed/${t}.ics`;

// GET  -> URL feed iCal pribadi (dibuat bila belum ada)
// POST -> buat ulang token (URL lama tidak berlaku lagi)
async function handle(request, regenerate) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const pool = getPool();
    await ensureSchema(pool);
    const [[u]] = await pool.query('SELECT calendar_token FROM users WHERE id = ?', [session.id]);
    let token = u?.calendar_token;
    if (!token || regenerate) {
      token = newToken();
      await pool.query('UPDATE users SET calendar_token = ? WHERE id = ?', [token, session.id]);
    }
    const url = feedUrl(token);
    return successResponse({ url, webcal: url.replace(/^https?:/, 'webcal:') });
  } catch (err) {
    return serverErrorResponse(err, 'Gagal membuat tautan kalender');
  }
}

export const GET = (request) => handle(request, false);
export const POST = (request) => handle(request, true);
