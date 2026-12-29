'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiUrl } from '@/lib/api';

const SHOWN_KEY = 'presensi.shownReminders';
const POLL_MS = 60 * 1000;

function loadShown() {
  try {
    return new Set(JSON.parse(localStorage.getItem(SHOWN_KEY) || '[]'));
  } catch {
    return new Set();
  }
}
function saveShown(set) {
  try {
    localStorage.setItem(SHOWN_KEY, JSON.stringify([...set].slice(-200)));
  } catch {
    /* abaikan */
  }
}

const startText = (iso, waktu) => {
  const d = new Date(iso);
  const mins = Math.round((d.getTime() - Date.now()) / 60000);
  // jam acara sesuai yang tersimpan (WIB), bukan zona waktu perangkat
  const hm = waktu ? String(waktu).slice(0, 5).replace(':', '.') : 'sepanjang hari';
  if (mins <= 0) return `sedang dimulai (${hm})`;
  if (mins < 60) return `dimulai ${mins} menit lagi (${hm})`;
  if (mins < 1440) return `dimulai ${Math.round(mins / 60)} jam lagi (${hm})`;
  return `dimulai ${Math.round(mins / 1440)} hari lagi (${hm})`;
};

// Pengingat "popup": polling pengingat jatuh tempo, tampilkan kartu di pojok layar + notifikasi browser.
// Dipasang di AdminHeaderBar sehingga aktif di semua halaman admin.
export default function ReminderNotifier() {
  const router = useRouter();
  const [items, setItems] = useState([]);
  const [perm, setPerm] = useState('unsupported');
  const shown = useRef(null);

  useEffect(() => {
    shown.current = loadShown();
    if (typeof Notification !== 'undefined') setPerm(Notification.permission);

    let alive = true;
    const poll = async () => {
      try {
        const r = await fetch(apiUrl('/api/reminders/upcoming'));
        if (!r.ok) return;
        const j = await r.json();
        if (!alive || !j.success) return;
        const now = Date.now();
        const fresh = (j.data || []).filter((it) => new Date(it.due_at).getTime() <= now + 30000 && !shown.current.has(it.key));
        if (!fresh.length) return;
        fresh.forEach((it) => shown.current.add(it.key));
        saveShown(shown.current);
        setItems((list) => [...list, ...fresh].slice(-5));
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          fresh.forEach((it) => {
            try {
              const n = new Notification(`🔔 ${it.nama_event}`, { body: `${startText(it.start_at, it.waktu_event)}${it.lokasi_event ? ` · ${it.lokasi_event}` : ''}`, tag: it.key });
              n.onclick = () => {
                window.focus();
                router.push(`/admin/event/${it.public_id}`);
              };
            } catch {
              /* sebagian browser melarang Notification di luar service worker */
            }
          });
        }
      } catch {
        /* abaikan gangguan jaringan */
      }
    };
    poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [router]);

  const ask = async () => {
    if (typeof Notification === 'undefined') return;
    setPerm(await Notification.requestPermission());
  };

  return (
    <>
      {perm === 'default' && (
        <button type="button" onClick={ask} title="Aktifkan notifikasi pengingat di browser" className="text-xs text-slate-600 border border-slate-200 rounded-lg px-2.5 py-1.5 hover:bg-amber-50 hover:border-amber-200">
          🔔 Aktifkan notifikasi
        </button>
      )}
      {items.length > 0 && (
        <div className="fixed bottom-24 md:bottom-6 right-4 z-[70] space-y-2 w-80 max-w-[calc(100vw-2rem)]">
          {items.map((it) => (
            <div key={it.key} className="bg-white rounded-xl shadow-2xl border border-slate-200 p-4 flex gap-3">
              <span className="text-2xl">🔔</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-800 truncate">{it.nama_event}</p>
                <p className="text-xs text-slate-500">{startText(it.start_at, it.waktu_event)}</p>
                {it.lokasi_event && <p className="text-xs text-slate-400 truncate">📍 {it.lokasi_event}</p>}
                <div className="flex gap-3 mt-2">
                  <button type="button" onClick={() => router.push(`/admin/event/${it.public_id}`)} className="text-xs text-indigo-600 font-medium hover:underline">Buka</button>
                  <button type="button" onClick={() => setItems((l) => l.filter((x) => x.key !== it.key))} className="text-xs text-slate-500 hover:underline">Tutup</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
