// Dijalankan sekali saat server Next.js start. Menyalakan pekerja pengingat email tiap 60 detik.
// Matikan dengan REMINDER_WORKER=off (mis. bila memakai cron eksternal /api/cron/reminders
// atau menjalankan lebih dari satu instance aplikasi).
// Impor harus berada langsung di dalam blok NEXT_RUNTIME === 'nodejs' agar tidak ikut dibundel untuk Edge.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startReminderWorker } = await import('./lib/reminderWorker');
    startReminderWorker();
  }
}
