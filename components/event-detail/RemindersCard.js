'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiUrl } from '@/lib/api';
import { REMINDER_PRESETS, reminderText, googleCalUrl } from '@/components/calendar/calendarUtils';

// Pengingat event: email (otomatis ke pembuat + tamu ber-email) atau notifikasi browser.
export default function RemindersCard({ id, event, canEdit, lang = 'id' }) {
  const [items, setItems] = useState([]);
  const [minutes, setMinutes] = useState(60);
  const [custom, setCustom] = useState('');
  const [channel, setChannel] = useState('email');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const j = await fetch(apiUrl(`/api/events/${id}/reminders`)).then((r) => r.json()).catch(() => ({}));
    if (j.success) setItems(j.data || []);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function add() {
    const m = minutes === 'custom' ? parseInt(custom, 10) : Number(minutes);
    if (!Number.isFinite(m) || m < 0 || m > 40320) return setMsg('Isi menit antara 0 – 40320 (4 minggu).');
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch(apiUrl(`/api/events/${id}/reminders`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minutes_before: m, channel }),
      });
      const j = await res.json();
      if (!j.success) throw new Error(j.message || 'Gagal menambah pengingat');
      setItems(j.data);
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(rid) {
    const j = await fetch(apiUrl(`/api/events/${id}/reminders?reminderId=${rid}`), { method: 'DELETE' }).then((r) => r.json());
    if (j.success) setItems(j.data);
  }

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-slate-800">🔔 Pengingat</h2>
          <p className="text-xs text-slate-500">
            Email pengingat dikirim otomatis ke pembuat event dan semua tamu yang punya email (kecuali yang menolak undangan).
            &quot;Notifikasi&quot; muncul di browser saat aplikasi terbuka.
          </p>
        </div>
        {event && (
          <div className="flex gap-2 text-xs">
            <a href={googleCalUrl(event)} target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-full border border-slate-200 hover:bg-slate-50">+ Google Calendar</a>
            <a href={apiUrl(`/api/events/${id}/ics`)} className="px-3 py-1.5 rounded-full border border-slate-200 hover:bg-slate-50">Unduh .ics</a>
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-slate-400">Belum ada pengingat.</p>
      ) : (
        <ul className="divide-y divide-slate-100 text-sm">
          {items.map((r) => (
            <li key={r.id} className="py-2 flex items-center justify-between gap-3">
              <span className="flex items-center gap-2">
                <span className={`px-2 py-0.5 rounded-full text-xs border ${r.channel === 'email' ? 'bg-sky-50 text-sky-700 border-sky-200' : 'bg-violet-50 text-violet-700 border-violet-200'}`}>
                  {r.channel === 'email' ? '✉️ Email' : '💬 Notifikasi'}
                </span>
                <span className="text-slate-700">{reminderText(r.minutes_before, lang)}</span>
                {r.channel === 'email' && Number(r.sent_count) > 0 && <span className="text-xs text-emerald-600">· {r.sent_count} terkirim</span>}
              </span>
              {canEdit && (
                <button type="button" onClick={() => remove(r.id)} className="text-slate-400 hover:text-red-600" title="Hapus pengingat">🗑️</button>
              )}
            </li>
          ))}
        </ul>
      )}

      {canEdit && (
        <div className="flex flex-wrap gap-2 items-center">
          <select value={channel} onChange={(e) => setChannel(e.target.value)} className="border border-slate-200 rounded-lg px-2 py-2 text-sm">
            <option value="email">Email</option>
            <option value="popup">Notifikasi</option>
          </select>
          <select value={minutes} onChange={(e) => setMinutes(e.target.value === 'custom' ? 'custom' : Number(e.target.value))} className="border border-slate-200 rounded-lg px-2 py-2 text-sm">
            {REMINDER_PRESETS.map((m) => <option key={m} value={m}>{reminderText(m, lang)}</option>)}
            <option value="custom">Kustom…</option>
          </select>
          {minutes === 'custom' && (
            <input type="number" min="0" max="40320" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="menit" className="w-24 border border-slate-200 rounded-lg px-2 py-2 text-sm" />
          )}
          <button type="button" disabled={busy} onClick={add} className="px-4 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50">
            Tambah pengingat
          </button>
        </div>
      )}
      {msg && <p className="text-sm text-red-600">{msg}</p>}
    </div>
  );
}
