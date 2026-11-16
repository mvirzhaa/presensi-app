import { getPool } from '@/lib/db';

/**
 * Hak akses event.
 *  - superadmin: semua event;
 *  - pembuat event: miliknya;
 *  - undangan: event yang mengundang dirinya (kode NPM/NIP/NIDN/username), grupnya, atau emailnya.
 * Mengubah/menghapus tetap hanya superadmin & pembuat (lihat canEdit di tiap route).
 */

const clean = (v) => (v === undefined || v === null ? '' : String(v).trim());

/** Identitas yang dipakai mencocokkan undangan: { codes[], groupIds[], email } */
export async function identityOf(session) {
  if (session.via === 'integration') {
    const [r] = await getPool().query('SELECT email FROM users WHERE id = ?', [session.id]);
    return { codes: session.codes || [], groupIds: session.group_ids || [], email: clean(r[0] && r[0].email).toLowerCase() };
  }
  const [r] = await getPool().query('SELECT email, username FROM users WHERE id = ?', [session.id]);
  const u = r[0] || {};
  return { codes: [clean(u.username)].filter(Boolean), groupIds: [], email: clean(u.email).toLowerCase() };
}

/** Potongan SQL (alias tabel `e`) + parameter untuk event yang boleh DILIHAT session. */
export async function visibleWhere(session) {
  if (session.role === 'superadmin') return { sql: '1=1', params: [] };
  const id = await identityOf(session);
  const parts = ['e.user_id = ?'];
  const params = [session.id];
  const inv = [];
  if (id.codes.length) {
    inv.push(`(i.kind = 'user' AND i.ref IN (${id.codes.map(() => '?').join(',')}))`);
    params.push(...id.codes);
  }
  if (id.groupIds.length) {
    inv.push(`(i.kind = 'group' AND i.ref IN (${id.groupIds.map(() => '?').join(',')}))`);
    params.push(...id.groupIds);
  }
  if (id.email) {
    inv.push(`(i.kind = 'email' AND LOWER(i.email) = ?)`);
    params.push(id.email);
  }
  if (inv.length) parts.push(`EXISTS (SELECT 1 FROM event_invites i WHERE i.event_id = e.id AND (${inv.join(' OR ')}))`);
  return { sql: `(${parts.join(' OR ')})`, params };
}

export async function canView(session, eventRow) {
  if (!session) return false;
  if (session.role === 'superadmin' || (eventRow.user_id != null && eventRow.user_id === session.id)) return true;
  const w = await visibleWhere(session);
  const [r] = await getPool().query(`SELECT e.id FROM events e WHERE e.id = ? AND ${w.sql}`, [eventRow.id, ...w.params]);
  return r.length > 0;
}

export const canEdit = (session, eventRow) =>
  !!session && (session.role === 'superadmin' || (eventRow.user_id != null && eventRow.user_id === session.id));
