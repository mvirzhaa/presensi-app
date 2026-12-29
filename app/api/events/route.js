import { NextResponse } from 'next/server';
import { getPool, ensureSchema } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/session';
import { generatePublicId } from '@/lib/id';
import { EVENT_COLUMNS, DETAIL_FIELDS } from '@/lib/eventFields';
import { visibleWhere, canEdit } from '@/lib/eventAccess';
import { defaultReminders } from '@/lib/eventTime';

// GET /api/events -> daftar event yang boleh dilihat (milik sendiri + yang mengundang dirinya;
// superadmin: semua). Query opsional: q (cari nama/lokasi/narsum), from, to (tanggal), start, length.
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const pool = getPool();
    await ensureSchema(pool);
    const sp = new URL(request.url).searchParams;

    const vis = await visibleWhere(session);
    const where = [vis.sql];
    const params = [...vis.params];

    const q = (sp.get('q') || '').trim();
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      where.push('(e.nama_event LIKE ? OR e.lokasi_event LIKE ? OR e.narsum LIKE ? OR e.nm_pengundang LIKE ?)');
      params.push(like, like, like, like);
    }
    const from = sp.get('from');
    const to = sp.get('to');
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) { where.push('e.tanggal_event >= ?'); params.push(from); }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) { where.push('e.tanggal_event <= ?'); params.push(to); }

    const base = `FROM events e LEFT JOIN users u ON u.id = e.user_id WHERE ${where.join(' AND ')}`;
    const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${base}`, params);

    const length = Math.min(1000, Math.max(1, parseInt(sp.get('length'), 10) || 1000));
    const start = Math.max(0, parseInt(sp.get('start'), 10) || 0);
    const [rows] = await pool.query(
      `SELECT ${EVENT_COLUMNS},
        (SELECT COUNT(*) FROM participants p WHERE p.event_id = e.id) AS jumlah_peserta
       ${base}
       ORDER BY e.tanggal_event DESC, e.id DESC
       LIMIT ? OFFSET ?`,
      [...params, length, start]
    );

    return NextResponse.json({
      success: true,
      total,
      data: rows.map((ev) => ({ ...ev, can_edit: canEdit(session, ev) })),
      isSuperAdmin: session.role === 'superadmin',
      currentUser: { id: session.id, username: session.username, nama: session.nama, role: session.role },
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

// POST /api/events -> buat event baru
export async function POST(request) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const {
      nama_event, tanggal_event, waktu_event, lokasi_event, pic_event,
      require_location, fix_location, target_latitude, target_longitude, radius_meters, notulensi, user_id,
    } = body;

    if (!nama_event || !tanggal_event || !lokasi_event || !pic_event) {
      return NextResponse.json({ success: false, message: 'Semua field wajib diisi' }, { status: 400 });
    }

    const isSuperAdmin = session.role === 'superadmin';
    const targetUserId = isSuperAdmin && user_id ? Number(user_id) : session.id || null;

    const num = (v) => (v != null && v !== '' && !isNaN(Number(v)) ? Number(v) : null);
    const detail = {};
    Object.entries(DETAIL_FIELDS).forEach(([k, clean]) => {
      if (k in body) detail[k] = clean(body[k]);
    });
    // legacy_id hanya dari impor (superadmin)
    if (isSuperAdmin && body.legacy_id != null && Number.isFinite(Number(body.legacy_id))) detail.legacy_id = Number(body.legacy_id);

    const publicId = generatePublicId();
    const cols = [
      'public_id', 'user_id', 'nama_event', 'tanggal_event', 'waktu_event', 'lokasi_event', 'pic_event',
      'require_location', 'fix_location', 'target_latitude', 'target_longitude', 'radius_meters', 'notulensi',
      ...Object.keys(detail),
    ];
    const vals = [
      publicId, targetUserId, String(nama_event).trim().slice(0, 255), tanggal_event,
      waktu_event && String(waktu_event).trim() ? String(waktu_event).trim() : null,
      String(lokasi_event).trim().slice(0, 255), String(pic_event).trim().slice(0, 255),
      require_location === false ? 0 : 1, fix_location ? 1 : 0, num(target_latitude), num(target_longitude),
      Number(radius_meters) > 0 ? Number(radius_meters) : 50,
      notulensi && String(notulensi).trim() ? String(notulensi).trim() : null,
      ...Object.values(detail),
    ];

    const pool = getPool();
    await ensureSchema(pool);
    const [ins] = await pool.query(`INSERT INTO events (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals);

    // Pengingat: dari body.reminders ([{minutes_before, channel}]) atau default DEFAULT_REMINDERS
    const reminders = Array.isArray(body.reminders) ? body.reminders : defaultReminders();
    for (const r of reminders.slice(0, 10)) {
      const m = parseInt(r.minutes_before, 10);
      if (!Number.isFinite(m) || m < 0 || m > 40320) continue;
      await pool.query('INSERT IGNORE INTO event_reminders (event_id, minutes_before, channel, created_by) VALUES (?, ?, ?, ?)', [
        ins.insertId, m, r.channel === 'popup' ? 'popup' : 'email', session.id,
      ]);
    }

    return NextResponse.json({ success: true, data: { public_id: publicId } }, { status: 201 });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}
