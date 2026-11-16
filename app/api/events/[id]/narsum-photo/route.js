import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import sharp from 'sharp';
import { getPool } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/session';
import { canEdit } from '@/lib/eventAccess';
import { successResponse, errorResponse, unauthorizedResponse, forbiddenResponse, notFoundResponse, serverErrorResponse } from '@/lib/apiResponse';

const MAX_BYTES = 8 * 1024 * 1024;

// POST /api/events/:publicId/narsum-photo (multipart: file) -> foto narasumber untuk poster.
// Gambar divalidasi & dinormalkan ulang oleh sharp (JPEG, sisi terpanjang 1200 px).
export async function POST(request, { params }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorizedResponse();
  try {
    const pool = getPool();
    const [ev] = await pool.query('SELECT id, user_id, narsum_foto FROM events WHERE public_id = ?', [params.id]);
    if (ev.length === 0) return notFoundResponse('Event tidak ditemukan');
    if (!canEdit(session, ev[0])) return forbiddenResponse();

    const form = await request.formData();
    const file = form.get('file');
    if (!file || typeof file === 'string') return errorResponse('Berkas foto wajib diunggah', 400);
    if (file.size > MAX_BYTES) return errorResponse('Ukuran foto maksimal 8 MB', 413);

    let out;
    try {
      out = await sharp(Buffer.from(await file.arrayBuffer())).rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    } catch {
      return errorResponse('Berkas bukan gambar yang valid', 400);
    }
    const dir = path.join(process.cwd(), 'public', 'uploads', 'narsum');
    fs.mkdirSync(dir, { recursive: true });
    const name = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}.jpg`;
    fs.writeFileSync(path.join(dir, name), out);
    if (ev[0].narsum_foto) fs.rmSync(path.join(dir, path.basename(ev[0].narsum_foto)), { force: true });
    await pool.query('UPDATE events SET narsum_foto = ? WHERE id = ?', [name, ev[0].id]);
    return successResponse({ narsum_foto: name });
  } catch (err) {
    return serverErrorResponse(err, 'Gagal mengunggah foto narasumber');
  }
}
