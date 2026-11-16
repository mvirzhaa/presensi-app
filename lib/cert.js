import crypto from 'crypto';

// Token sertifikat: HMAC(participantId, eventId). Dikembalikan ke peserta saat presensi sehingga
// hanya pemilik presensi (atau admin event) yang dapat mengunduh sertifikatnya.
function secret() {
  const s = process.env.ADMIN_SESSION_SECRET;
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV === 'production') throw new Error('ADMIN_SESSION_SECRET wajib diisi.');
  return 'dev-secret-ganti-saat-production';
}

export function certToken(eventId, participantId) {
  return crypto.createHmac('sha256', secret()).update(`cert:${eventId}:${participantId}`).digest('hex').slice(0, 32);
}

export function verifyCertToken(eventId, participantId, token) {
  const a = Buffer.from(String(token || ''));
  const b = Buffer.from(certToken(eventId, participantId));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
