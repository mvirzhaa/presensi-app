import crypto from 'crypto';
import { getPool, ensureSchema } from '@/lib/db';
import { hashPassword } from '@/lib/password';

/**
 * Integrasi server-ke-server dengan UCL.
 *
 * UCL BE memanggil API ini dengan header:
 *   X-Integration-Key: <INTEGRATION_API_KEY>                      (wajib; dibandingkan timing-safe)
 *   X-Acting-User:     base64(JSON{ user_id, email, username, nama, role, codes[], group_ids[] })
 *
 * Tanpa INTEGRATION_API_KEY (atau < 24 karakter) integrasi DIMATIKAN. Kunci hanya berlaku untuk
 * panggilan server; jangan pernah dipakai dari browser.
 *
 * Pemetaan peran UCL -> peran lokal: Admin & Pegawai = 'superadmin' (mengelola semua event, sama
 * seperti Jadwal Rapat UCL); selain itu 'admin' (operator: hanya event buatan sendiri + yang
 * mengundangnya). Bisa diubah lewat INTEGRATION_SUPERADMIN_ROLES (pisah koma).
 */

const MIN_KEY_LEN = 24;

export function integrationEnabled() {
  return String(process.env.INTEGRATION_API_KEY || '').length >= MIN_KEY_LEN;
}

export function hasValidKey(request) {
  if (!integrationEnabled()) return false;
  const given = String(request.headers.get('x-integration-key') || '');
  const want = String(process.env.INTEGRATION_API_KEY);
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const clean = (v) => (v === undefined || v === null ? '' : String(v).trim());

function superRoles() {
  return String(process.env.INTEGRATION_SUPERADMIN_ROLES || 'Admin,Pegawai')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function decodeActing(request) {
  const raw = request.headers.get('x-acting-user');
  if (!raw) return null;
  try {
    const obj = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
    return obj && typeof obj === 'object' ? obj : null;
  } catch {
    return null;
  }
}

/**
 * Mengembalikan objek mirip session { id, username, nama, role, via:'integration', codes, group_ids }
 * atau null bila kunci salah / pengguna tidak dikirim. Pengguna lokal dibuat/diperbarui otomatis.
 */
export async function getIntegrationActor(request) {
  if (!hasValidKey(request)) return null;
  const a = decodeActing(request);
  if (!a || !clean(a.user_id)) return null;

  const codes = (Array.isArray(a.codes) ? a.codes : []).map(clean).filter(Boolean).slice(0, 5);
  const groupIds = (Array.isArray(a.group_ids) ? a.group_ids : []).map(clean).filter(Boolean).slice(0, 200);
  const email = clean(a.email).toLowerCase();
  let username = clean(a.username) || codes[0] || (email ? email.split('@')[0] : '') || `ucl_${clean(a.user_id).slice(0, 8)}`;
  const nama = clean(a.nama) || username;
  const role = superRoles().includes(clean(a.role).toLowerCase()) ? 'superadmin' : 'admin';

  const pool = getPool();
  await ensureSchema(pool);
  const uclId = clean(a.user_id).slice(0, 64);

  const [found] = await pool.query(
    `SELECT id, username, nama, role, is_active FROM users
      WHERE ucl_user_id = ? OR (? <> '' AND email = ?) LIMIT 1`,
    [uclId, email, email]
  );
  let local = found[0];
  if (local) {
    if (!local.is_active) return null;
    await pool.query(
      `UPDATE users SET ucl_user_id = COALESCE(ucl_user_id, ?), nama = ?, email = COALESCE(email, ?) WHERE id = ?`,
      [uclId, nama, email || null, local.id]
    );
    // peran dari UCL tidak menurunkan/menaikkan akun yang sudah ada di luar pemetaan:
    // superadmin lokal (mis. dari SUPERADMIN_EMAILS) tetap superadmin.
    const effective = local.role === 'superadmin' ? 'superadmin' : role;
    if (effective !== local.role) await pool.query(`UPDATE users SET role = ? WHERE id = ?`, [effective, local.id]);
    local = { ...local, role: effective };
  } else {
    const [taken] = await pool.query('SELECT id FROM users WHERE username = ? LIMIT 1', [username]);
    if (taken.length) username = `${username}_${crypto.randomBytes(3).toString('hex')}`;
    const [ins] = await pool.query(
      `INSERT INTO users (username, email, password_hash, nama, role, is_active, ucl_user_id)
       VALUES (?, ?, ?, ?, ?, 1, ?)`,
      [username, email || null, hashPassword(crypto.randomUUID()), nama, role, uclId]
    );
    local = { id: ins.insertId, username, nama, role };
  }
  return { id: local.id, username: local.username, nama, role: local.role, via: 'integration', codes, group_ids: groupIds, ucl_user_id: uclId };
}
