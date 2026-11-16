import { getSessionFromRequest as getCookieSession } from '@/lib/auth';
import { getIntegrationActor } from '@/lib/integration';

/**
 * Pengguna yang sedang beraksi: sesi cookie (login SSO/admin) ATAU panggilan server UCL
 * (X-Integration-Key + X-Acting-User). Dipakai oleh semua route API.
 */
export async function getSessionFromRequest(request) {
  const cookie = await getCookieSession(request);
  if (cookie) return cookie;
  return getIntegrationActor(request);
}
