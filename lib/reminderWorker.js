import { runDueReminders } from '@/lib/reminders';

export function startReminderWorker() {
  if (String(process.env.REMINDER_WORKER || 'on').toLowerCase() === 'off') return;
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  if (globalThis.__presensiReminderTimer) return;

  const tick = () =>
    runDueReminders()
      .then((s) => {
        if (s && (s.sent || s.failed)) console.log('[reminders]', JSON.stringify(s));
      })
      .catch((e) => console.error('[reminders]', e));

  globalThis.__presensiReminderTimer = setInterval(tick, 60 * 1000);
  setTimeout(tick, 15 * 1000);
  console.log('[reminders] pekerja pengingat aktif (cek tiap 60 detik)');
}
