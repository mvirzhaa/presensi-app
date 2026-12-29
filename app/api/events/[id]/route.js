import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/session';
import { deleteEventUploadDir } from '@/lib/storage';
import { EVENT_COLUMNS, DETAIL_FIELDS, publicView } from '@/lib/eventFields';
import { canView, canEdit as canEditEvent } from '@/lib/eventAccess';
import { emailInvites, emailableInvites, loadFullEvent } from '@/lib/inviteMail';

// Kolom yang mengubah "jadwal" di kalender peserta -> naikkan SEQUENCE iCalendar & boleh kirim pembaruan
const SCHEDULE_FIELDS = ['nama_event', 'tanggal_event', 'waktu_event', 'waktu_end', 'lokasi_event', 'mode_event', 'link_online'];

const PUBLIC_FIELDS = EVENT_COLUMNS;

// GET /api/events/:publicId -> detail satu event
export async function GET(request, { params }) {
  try {
    const { id } = params;
    const pool = getPool();
    const [rows] = await pool.query(
      `SELECT ${PUBLIC_FIELDS} 
       FROM events e
       LEFT JOIN users u ON u.id = e.user_id
       WHERE e.public_id = ?`,
      [id]
    );

    if (rows.length === 0) {
      return NextResponse.json(
        { success: false, message: 'Event tidak ditemukan' },
        { status: 404 }
      );
    }

    const session = await getSessionFromRequest(request);
    const event = rows[0];
    const [[idRow]] = await pool.query('SELECT id FROM events WHERE public_id = ?', [id]);
    const canEdit = canEditEvent(session, event);
    const canSee = session ? await canView(session, { id: idRow.id, user_id: event.user_id }) : false;

    // Publik (halaman presensi lewat QR) hanya melihat info publik; notulensi, pembuat, dsb. butuh akses.
    return NextResponse.json({
      success: true,
      data: canSee ? { ...event, can_edit: canEdit } : { ...publicView(event), can_edit: false },
      currentUser: session
        ? { id: session.id, username: session.username, nama: session.nama, role: session.role }
        : null,
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { success: false, message: err.message },
      { status: 500 }
    );
  }
}

// PATCH /api/events/:publicId -> update field event (notulensi, require_location, info event)
export async function PATCH(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = params;
    const pool = getPool();

    // Cek keberadaan dan kepemilikan event
    const [existing] = await pool.query('SELECT * FROM events WHERE public_id = ?', [id]);
    if (existing.length === 0) {
      return NextResponse.json({ success: false, message: 'Event tidak ditemukan' }, { status: 404 });
    }

    const event = existing[0];
    const isOwner = event.user_id != null && event.user_id === session.id;
    const isSuperAdmin = session.role === 'superadmin';

    if (!isOwner && !isSuperAdmin) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Anda tidak memiliki akses ke event ini' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const fields = [];
    const values = [];

    if (isSuperAdmin && 'user_id' in body) {
      fields.push('user_id = ?');
      values.push(body.user_id ? Number(body.user_id) : null);
    }
    if (typeof body.require_location === 'boolean') {
      fields.push('require_location = ?');
      values.push(body.require_location ? 1 : 0);
    }
    if (typeof body.fix_location === 'boolean') {
      fields.push('fix_location = ?');
      values.push(body.fix_location ? 1 : 0);
    }
    if ('target_latitude' in body) {
      fields.push('target_latitude = ?');
      values.push(
        body.target_latitude != null && body.target_latitude !== '' && !isNaN(Number(body.target_latitude))
          ? Number(body.target_latitude)
          : null
      );
    }
    if ('target_longitude' in body) {
      fields.push('target_longitude = ?');
      values.push(
        body.target_longitude != null && body.target_longitude !== '' && !isNaN(Number(body.target_longitude))
          ? Number(body.target_longitude)
          : null
      );
    }
    if ('radius_meters' in body) {
      const r = Number(body.radius_meters);
      fields.push('radius_meters = ?');
      values.push(!isNaN(r) && r > 0 ? r : 50);
    }
    if (typeof body.nama_event === 'string' && body.nama_event.trim()) {
      fields.push('nama_event = ?');
      values.push(body.nama_event.trim());
    }
    if (typeof body.lokasi_event === 'string' && body.lokasi_event.trim()) {
      fields.push('lokasi_event = ?');
      values.push(body.lokasi_event.trim());
    }
    if (typeof body.pic_event === 'string' && body.pic_event.trim()) {
      fields.push('pic_event = ?');
      values.push(body.pic_event.trim());
    }
    if (typeof body.tanggal_event === 'string' && body.tanggal_event.trim()) {
      fields.push('tanggal_event = ?');
      values.push(body.tanggal_event.trim());
    }
    if (typeof body.waktu_event === 'string') {
      fields.push('waktu_event = ?');
      values.push(body.waktu_event.trim() ? body.waktu_event.trim() : null);
    }
    if (typeof body.notulensi === 'string') {
      fields.push('notulensi = ?');
      values.push(body.notulensi.trim() ? body.notulensi.trim() : null);
    }

    Object.entries(DETAIL_FIELDS).forEach(([k, clean]) => {
      if (k in body) {
        fields.push(`${k} = ?`);
        values.push(clean(body[k]));
      }
    });

    if (fields.length === 0) {
      return NextResponse.json(
        { success: false, message: 'Tidak ada field yang diperbarui' },
        { status: 400 }
      );
    }

    values.push(id);
    await pool.query(`UPDATE events SET ${fields.join(', ')} WHERE public_id = ?`, values);

    // Jadwal berubah? naikkan SEQUENCE agar kalender peserta memperbarui acara yang sama
    const [[after]] = await pool.query('SELECT * FROM events WHERE public_id = ?', [id]);
    const norm = (v) => (v === null || v === undefined ? '' : String(v));
    const scheduleChanged = SCHEDULE_FIELDS.some((k) => norm(event[k]) !== norm(after[k]));
    let notifyResult = null;
    if (scheduleChanged) {
      await pool.query('UPDATE events SET ics_sequence = ics_sequence + 1 WHERE id = ?', [event.id]);
      if (body.notify_invitees === true) {
        const full = await loadFullEvent(pool, 'e.id = ?', event.id);
        const invites = await emailableInvites(pool, event.id, { excludeDeclined: true });
        notifyResult = await emailInvites(full, invites, { mode: 'update', actorName: session.nama });
      }
    }

    const [rows] = await pool.query(
      `SELECT ${PUBLIC_FIELDS} 
       FROM events e
       LEFT JOIN users u ON u.id = e.user_id
       WHERE e.public_id = ?`,
      [id]
    );

    return NextResponse.json({
      success: true,
      data: {
        ...rows[0],
        can_edit: true,
      },
      scheduleChanged,
      notify: notifyResult,
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { success: false, message: err.message },
      { status: 500 }
    );
  }
}

// DELETE /api/events/:publicId -> hapus event
export async function DELETE(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = params;
    const pool = getPool();

    const [existing] = await pool.query('SELECT id, user_id FROM events WHERE public_id = ?', [id]);
    if (existing.length === 0) {
      return NextResponse.json({ success: false, message: 'Event tidak ditemukan' }, { status: 404 });
    }

    const event = existing[0];
    const isOwner = event.user_id != null && event.user_id === session.id;
    const isSuperAdmin = session.role === 'superadmin';

    if (!isOwner && !isSuperAdmin) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Anda tidak memiliki akses untuk menghapus event ini' },
        { status: 403 }
      );
    }

    // Opsional: kirim email pembatalan (METHOD:CANCEL) ke undangan -> ?notify=1
    let notifyResult = null;
    if (new URL(request.url).searchParams.get('notify') === '1') {
      const full = await loadFullEvent(pool, 'e.id = ?', event.id);
      const invites = await emailableInvites(pool, event.id, { excludeDeclined: true });
      notifyResult = await emailInvites({ ...full, ics_sequence: Number(full.ics_sequence || 0) + 1 }, invites, {
        mode: 'cancel',
        actorName: session.nama,
      });
    }

    // Hapus file fisik di disk jika ada
    deleteEventUploadDir(event.id);

    await pool.query('DELETE FROM events WHERE public_id = ?', [id]);
    return NextResponse.json({ success: true, notify: notifyResult });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { success: false, message: err.message },
      { status: 500 }
    );
  }
}

