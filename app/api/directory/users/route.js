import { getSessionFromRequest } from '@/lib/session';
import { uclFetch } from '@/lib/ucl';
import { successResponse, unauthorizedResponse, errorResponse } from '@/lib/apiResponse';

// GET /api/directory/users?q= -> pencarian users UCL (untuk memilih yang diundang). Wajib login.
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const q = (new URL(request.url).searchParams.get('q') || '').trim().slice(0, 100);
    const out = await uclFetch('/integrations/directory/users', { query: { q } });
    return successResponse(out.data || []);
  } catch (err) {
    return errorResponse(err.message || 'Direktori UCL tidak tersedia', err.status || 502);
  }
}
