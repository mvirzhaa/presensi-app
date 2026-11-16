import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/session';
import { calculateDistance } from '@/lib/geo';
import { canView } from '@/lib/eventAccess';
import { hasValidKey } from '@/lib/integration';
import { certToken } from '@/lib/cert';

// 0 alfa/belum, 1 hadir, 2 sakit, 3 izin
const cleanStatus = (v, def) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 && n <= 3 ? n : def;
};

// Param [id] di sini adalah PUBLIC_ID (acak), bukan id auto-increment.
// Setiap query selalu resolve public_id -> id internal terlebih dahulu.

// GET /api/events/:publicId/participants -> daftar peserta (KHUSUS ADMIN, wajib login)
// Berisi data pribadi peserta + titik lokasi, sehingga harus diproteksi.
export async function GET(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = params;
    const pool = getPool();

    const [eventRows] = await pool.query('SELECT id, user_id FROM events WHERE public_id = ?', [id]);
    if (eventRows.length === 0) {
      return NextResponse.json({ success: false, message: 'Event tidak ditemukan' }, { status: 404 });
    }
    if (!(await canView(session, eventRows[0]))) {
      return NextResponse.json({ success: false, message: 'Forbidden: Anda tidak memiliki akses ke event ini' }, { status: 403 });
    }

    const [rows] = await pool.query(
      `SELECT id, nama, asal_instansi, jabatan, latitude, longitude, presensi_at,
              identity_code, source, status_absen
       FROM participants
       WHERE event_id = ?
       ORDER BY presensi_at ASC`,
      [eventRows[0].id]
    );
    return NextResponse.json({ success: true, data: rows });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { success: false, message: err.message },
      { status: 500 }
    );
  }
}

// POST /api/events/:publicId/participants -> peserta mengisi presensi.
//  - PUBLIK (QR): nama, instansi, jabatan, tanda tangan wajib.
//  - UCL (server-ke-server, X-Integration-Key): identity_code (NPM/NIP) wajib, tanda tangan tidak;
//    satu identitas hanya boleh satu presensi per event.
export async function POST(request, { params }) {
  try {
    const { id } = params;
    const body = await request.json();
    const fromUcl = hasValidKey(request);
    const { nama, asal_instansi, jabatan, signature, latitude, longitude } = body;
    const identityCode = fromUcl ? String(body.identity_code || '').trim().slice(0, 50) : '';

    if (fromUcl) {
      if (!identityCode || !nama) {
        return NextResponse.json({ success: false, message: 'identity_code dan nama wajib diisi' }, { status: 400 });
      }
    } else if (!nama || !asal_instansi || !jabatan || !signature) {
      return NextResponse.json(
        { success: false, message: 'Nama, instansi, jabatan, dan tanda tangan wajib diisi' },
        { status: 400 }
      );
    }
    if (signature && (typeof signature !== 'string' || signature.length > 2_000_000)) {
      return NextResponse.json({ success: false, message: 'Tanda tangan tidak valid' }, { status: 400 });
    }

    const pool = getPool();

    const [eventRows] = await pool.query(
      'SELECT id, fix_location, target_latitude, target_longitude, radius_meters FROM events WHERE public_id = ?',
      [id]
    );
    if (eventRows.length === 0) {
      return NextResponse.json(
        { success: false, message: 'Event tidak ditemukan' },
        { status: 404 }
      );
    }

    const event = eventRows[0];

    // Validasi Fix Lokasi (Geofencing Dinamis) jika diaktifkan pada event ini
    // skip_geofence: hanya dari UCL (pengelola mengisi kehadiran manual; UCL sudah memeriksa haknya)
    const skipGeo = fromUcl && body.skip_geofence === true;
    if (!skipGeo && event.fix_location && event.target_latitude != null && event.target_longitude != null) {
      if (latitude == null || longitude == null || latitude === '' || longitude === '') {
        return NextResponse.json(
          {
            success: false,
            message: 'Izin lokasi (GPS) wajib diaktifkan karena kegiatan ini memberlakukan pembatasan area kehadiran.',
          },
          { status: 400 }
        );
      }

      const distance = calculateDistance(latitude, longitude, event.target_latitude, event.target_longitude);
      const maxRadius = event.radius_meters || 50;

      if (distance === null || distance > maxRadius) {
        return NextResponse.json(
          {
            success: false,
            message: `Lokasi Anda berada di luar radius kegiatan (jarak Anda: ${
              distance != null ? distance + ' m' : 'tidak valid'
            }, batas toleransi: ${maxRadius} m). Mohon lakukan presensi di area kegiatan.`,
            code: 'OUT_OF_RADIUS',
          },
          { status: 400 }
        );
      }
    }

    if (fromUcl) {
      const [dup] = await pool.query(
        'SELECT id, status_absen FROM participants WHERE event_id = ? AND identity_code = ? LIMIT 1',
        [event.id, identityCode]
      );
      if (dup.length) {
        if (!body.upsert) {
          return NextResponse.json(
            { success: false, message: 'Anda sudah melakukan absen', code: 'ALREADY', data: { id: dup[0].id } },
            { status: 409 }
          );
        }
        // UCL: peserta yang sudah terdaftar (mis. status 0) diperbarui menjadi hadir / status lain
        const st = cleanStatus(body.status_absen, 1);
        await pool.query(
          `UPDATE participants SET status_absen = ?, nama = ?, latitude = COALESCE(?, latitude),
                  longitude = COALESCE(?, longitude), presensi_at = IF(? = 1, NOW(), presensi_at) WHERE id = ?`,
          [st, String(nama).trim().slice(0, 255), latitude ?? null, longitude ?? null, st, dup[0].id]
        );
        return NextResponse.json(
          { success: true, data: { id: dup[0].id, certificate_token: certToken(event.id, dup[0].id), updated: true } },
          { status: 200 }
        );
      }
    }

    // Tanggal & jam presensi otomatis diambil dari waktu server (NOW())
    const [result] = await pool.query(
      `INSERT INTO participants
        (event_id, nama, asal_instansi, jabatan, signature, latitude, longitude, presensi_at,
         identity_code, source, status_absen, ucl_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?, ?, ?)`,
      [
        event.id,
        String(nama).trim().slice(0, 255),
        String(asal_instansi || 'UIKA Bogor').trim().slice(0, 255),
        String(jabatan || '-').trim().slice(0, 255),
        signature || null,
        latitude ?? null,
        longitude ?? null,
        fromUcl ? identityCode : null,
        fromUcl ? 'ucl' : 'public',
        fromUcl ? cleanStatus(body.status_absen, 1) : 1,
        fromUcl ? String(body.ucl_user_id || '').slice(0, 64) || null : null,
      ]
    );

    return NextResponse.json(
      { success: true, data: { id: result.insertId, certificate_token: certToken(event.id, result.insertId) } },
      { status: 201 }
    );
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { success: false, message: err.message },
      { status: 500 }
    );
  }
}

// PATCH /api/events/:publicId/participants -> update data peserta (hanya operator event & superadmin)
export async function PATCH(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = params;
    const pool = getPool();

    const [eventRows] = await pool.query('SELECT id, user_id FROM events WHERE public_id = ?', [id]);
    if (eventRows.length === 0) {
      return NextResponse.json({ success: false, message: 'Event tidak ditemukan' }, { status: 404 });
    }

    const event = eventRows[0];
    const isAuthorized = session.role === 'superadmin' || (event.user_id != null && event.user_id === session.id);
    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Anda tidak memiliki akses ke event ini' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { nama, asal_instansi, jabatan } = body;
    let participantId = body.participantId;
    if (!participantId && body.identity_code) {
      const [f] = await pool.query('SELECT id FROM participants WHERE event_id = ? AND identity_code = ? LIMIT 1', [
        event.id, String(body.identity_code).trim(),
      ]);
      participantId = f[0] && f[0].id;
      if (!participantId) return NextResponse.json({ success: false, message: 'Peserta tidak ditemukan' }, { status: 404 });
    }

    // Ubah status kehadiran (UCL / operator): status_absen 0..3, nama opsional
    if (participantId && body.status_absen !== undefined && !asal_instansi && !jabatan) {
      const sets = ['status_absen = ?'];
      const vals = [cleanStatus(body.status_absen, 1)];
      if (typeof nama === 'string' && nama.trim()) { sets.push('nama = ?'); vals.push(nama.trim().slice(0, 255)); }
      if (typeof body.new_identity_code === 'string' && body.new_identity_code.trim()) { sets.push('identity_code = ?'); vals.push(body.new_identity_code.trim().slice(0, 50)); }
      const [upd] = await pool.query(`UPDATE participants SET ${sets.join(', ')} WHERE id = ? AND event_id = ?`, [...vals, participantId, event.id]);
      if (!upd.affectedRows) return NextResponse.json({ success: false, message: 'Peserta tidak ditemukan' }, { status: 404 });
      return NextResponse.json({ success: true, data: { id: Number(participantId), status_absen: vals[0] } });
    }

    if (!participantId || !nama || !asal_instansi || !jabatan) {
      return NextResponse.json(
        { success: false, message: 'Field nama, instansi, dan jabatan wajib diisi' },
        { status: 400 }
      );
    }

    await pool.query(
      `UPDATE participants 
       SET nama = ?, asal_instansi = ?, jabatan = ?
       WHERE id = ? AND event_id = ?`,
      [nama.trim(), asal_instansi.trim(), jabatan.trim(), participantId, event.id]
    );

    const [rows] = await pool.query(
      `SELECT id, nama, asal_instansi, jabatan, latitude, longitude, presensi_at
       FROM participants
       WHERE id = ? AND event_id = ?`,
      [participantId, event.id]
    );

    return NextResponse.json({ success: true, data: rows[0] });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { success: false, message: err.message },
      { status: 500 }
    );
  }
}

// DELETE /api/events/:publicId/participants?participantId=xxx -> hapus presensi peserta (hanya operator event & superadmin)
export async function DELETE(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = params;
    const { searchParams } = new URL(request.url);
    let participantId = searchParams.get('participantId');
    const identityCode = (searchParams.get('identityCode') || '').trim();

    if (!participantId && !identityCode) {
      return NextResponse.json({ success: false, message: 'ID peserta wajib disertakan' }, { status: 400 });
    }

    const pool = getPool();
    const [eventRows] = await pool.query('SELECT id, user_id FROM events WHERE public_id = ?', [id]);
    if (eventRows.length === 0) {
      return NextResponse.json({ success: false, message: 'Event tidak ditemukan' }, { status: 404 });
    }

    const event = eventRows[0];
    const isAuthorized = session.role === 'superadmin' || (event.user_id != null && event.user_id === session.id);
    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Anda tidak memiliki akses untuk menghapus peserta event ini' },
        { status: 403 }
      );
    }

    if (participantId) await pool.query('DELETE FROM participants WHERE id = ? AND event_id = ?', [participantId, event.id]);
    else await pool.query('DELETE FROM participants WHERE identity_code = ? AND event_id = ?', [identityCode, event.id]);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { success: false, message: err.message },
      { status: 500 }
    );
  }
}

