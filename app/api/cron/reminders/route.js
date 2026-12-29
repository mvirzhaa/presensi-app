import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { runDueReminders } from '@/lib/reminders';

export const dynamic = 'force-dynamic';

// GET/POST /api/cron/reminders  (header X-Cron-Secret: <CRON_SECRET>, atau ?secret=)
// Alternatif bila worker bawaan dimatikan (REMINDER_WORKER=off) atau aplikasi berjalan >1 instance.
// Contoh crontab:  * * * * * curl -fsS -H "X-Cron-Secret: $CRON_SECRET" https://domain/presensi/api/cron/reminders >/dev/null
function authorized(request) {
  const want = String(process.env.CRON_SECRET || '');
  if (want.length < 16) return false;
  const given = String(request.headers.get('x-cron-secret') || new URL(request.url).searchParams.get('secret') || '');
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function handle(request) {
  if (!authorized(request)) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  return NextResponse.json({ success: true, data: await runDueReminders() });
}

export const GET = handle;
export const POST = handle;
