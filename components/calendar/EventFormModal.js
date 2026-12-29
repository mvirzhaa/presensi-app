'use client';

import { useEffect, useRef, useState } from 'react';
import { apiUrl } from '@/lib/api';
import { COLORS, REMINDER_PRESETS, reminderText, minToTime, timeToMin } from './calendarUtils';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DEFAULT_REMINDERS = [
  { minutes_before: 1440, channel: 'email' },
  { minutes_before: 60, channel: 'email' },
  { minutes_before: 10, channel: 'popup' },
];

const L = {
  id: {
    title: 'Buat kegiatan', name: 'Tambahkan judul', date: 'Tanggal', start: 'Mulai', end: 'Selesai', allDay: 'Sepanjang hari',
    location: 'Lokasi', pic: 'PIC / penanggung jawab', online: 'Kegiatan online', link: 'Link meeting (Zoom/Meet)', desc: 'Deskripsi / sub tema',
    guests: 'Tamu (email)', guestsHint: 'Ketik email lalu Enter. Undangan + file kalender dikirim ke email tamu.', addGuest: 'Tambah',
    notifyGuests: 'Kirim email undangan ke tamu', reminders: 'Pengingat', addReminder: '+ Tambah pengingat', color: 'Warna',
    requireLoc: 'Wajibkan GPS peserta saat presensi', save: 'Simpan', saving: 'Menyimpan…', cancel: 'Batal', moreOptions: 'Opsi lainnya di halaman detail setelah disimpan.',
    errRequired: 'Judul, tanggal, lokasi, dan PIC wajib diisi.', errEmail: 'Format email tidak valid', errTime: 'Jam selesai harus setelah jam mulai.',
    email: 'Email', popup: 'Notifikasi', custom: 'Kustom (menit)…',
  },
  en: {
    title: 'Create event', name: 'Add title', date: 'Date', start: 'Start', end: 'End', allDay: 'All day',
    location: 'Location', pic: 'PIC / person in charge', online: 'Online event', link: 'Meeting link (Zoom/Meet)', desc: 'Description / sub theme',
    guests: 'Guests (email)', guestsHint: 'Type an email and press Enter. Invitations with a calendar file are emailed to guests.', addGuest: 'Add',
    notifyGuests: 'Email invitations to guests', reminders: 'Reminders', addReminder: '+ Add reminder', color: 'Color',
    requireLoc: 'Require participant GPS at check-in', save: 'Save', saving: 'Saving…', cancel: 'Cancel', moreOptions: 'More options are on the detail page after saving.',
    errRequired: 'Title, date, location and PIC are required.', errEmail: 'Invalid email format', errTime: 'End time must be after start time.',
    email: 'Email', popup: 'Notification', custom: 'Custom (minutes)…',
  },
};

export default function EventFormModal({ open, initial, currentUser, lang, onClose, onSaved }) {
  const s = L[lang === 'en' ? 'en' : 'id'];
  const nameRef = useRef(null);
  const [f, setF] = useState(null);
  const [guestInput, setGuestInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    const allDay = initial?.startMin == null && initial?.allDayDefault;
    const startMin = initial?.startMin ?? 9 * 60;
    setF({
      nama_event: '',
      tanggal_event: initial?.date,
      allDay: !!allDay,
      start: minToTime(startMin),
      end: minToTime(initial?.endMin ?? Math.min(23 * 60 + 59, startMin + 60)),
      lokasi_event: '',
      pic_event: currentUser?.nama || '',
      mode_event: 0,
      link_online: '',
      sub_tema: '',
      color: '',
      require_location: false,
      guests: [],
      notify: true,
      reminders: DEFAULT_REMINDERS.map((r) => ({ ...r })),
    });
    setGuestInput('');
    setErr('');
    setTimeout(() => nameRef.current?.focus(), 50);
  }, [open, initial, currentUser]);

  if (!open || !f) return null;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  function addGuests(raw) {
    const parts = String(raw).split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    const bad = parts.find((p) => !EMAIL_RE.test(p));
    if (bad) return setErr(`${s.errEmail}: ${bad}`);
    setErr('');
    setF((x) => ({ ...x, guests: [...new Set([...x.guests, ...parts])] }));
    setGuestInput('');
  }

  async function save(e) {
    e.preventDefault();
    if (guestInput.trim()) return addGuests(guestInput);
    const lokasi = f.lokasi_event.trim() || (f.mode_event ? 'Online' : '');
    if (!f.nama_event.trim() || !f.tanggal_event || !lokasi || !f.pic_event.trim()) return setErr(s.errRequired);
    if (!f.allDay && timeToMin(f.end) <= timeToMin(f.start)) return setErr(s.errTime);
    setBusy(true);
    setErr('');
    try {
      const res = await fetch(apiUrl('/api/events'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nama_event: f.nama_event.trim(),
          tanggal_event: f.tanggal_event,
          waktu_event: f.allDay ? '' : f.start,
          waktu_end: f.allDay ? '' : f.end,
          lokasi_event: lokasi,
          pic_event: f.pic_event.trim(),
          mode_event: f.mode_event,
          link_online: f.link_online,
          sub_tema: f.sub_tema,
          color: f.color || null,
          require_location: !!f.require_location,
          reminders: f.reminders,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Gagal menyimpan');
      const publicId = json.data.public_id;
      let inviteResult = null;
      if (f.guests.length) {
        const r2 = await fetch(apiUrl(`/api/events/${publicId}/invites`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ invitees: f.guests.map((g) => ({ kind: 'email', ref: g, label: g, email: g })), notify: f.notify }),
        });
        inviteResult = (await r2.json().catch(() => ({}))).data || null;
      }
      onSaved({ public_id: publicId, inviteResult });
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  const input = 'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/30 flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form onSubmit={save} className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 my-4">
        <div className="px-5 pt-5 pb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-800">{s.title}</h2>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-full hover:bg-slate-100 text-slate-500">✕</button>
        </div>
        <div className="px-5 pb-4 space-y-3 max-h-[70vh] overflow-y-auto">
          <input ref={nameRef} value={f.nama_event} onChange={(e) => set('nama_event', e.target.value)} placeholder={s.name} className="w-full text-xl border-0 border-b-2 border-slate-200 focus:border-indigo-500 focus:outline-none py-1.5" />

          <div className="grid grid-cols-2 sm:grid-cols-[1.4fr_1fr_1fr] gap-2 items-end">
            <label className="text-xs text-slate-500 col-span-2 sm:col-span-1">{s.date}
              <input type="date" value={f.tanggal_event} onChange={(e) => set('tanggal_event', e.target.value)} className={input} />
            </label>
            {!f.allDay && (
              <>
                <label className="text-xs text-slate-500">{s.start}
                  <input type="time" step="900" value={f.start} onChange={(e) => {
                    const v = e.target.value;
                    const dur = timeToMin(f.end) - timeToMin(f.start);
                    setF((x) => ({ ...x, start: v, end: minToTime(Math.min(23 * 60 + 59, timeToMin(v) + (dur > 0 ? dur : 60))) }));
                  }} className={input} />
                </label>
                <label className="text-xs text-slate-500">{s.end}
                  <input type="time" step="900" value={f.end} onChange={(e) => set('end', e.target.value)} className={input} />
                </label>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-4 text-sm text-slate-600">
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.allDay} onChange={(e) => set('allDay', e.target.checked)} /> {s.allDay}</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={!!f.mode_event} onChange={(e) => set('mode_event', e.target.checked ? 1 : 0)} /> {s.online}</label>
          </div>

          <input value={f.lokasi_event} onChange={(e) => set('lokasi_event', e.target.value)} placeholder={`📍 ${s.location}${f.mode_event ? ' (opsional)' : ''}`} className={input} />
          {!!f.mode_event && <input value={f.link_online} onChange={(e) => set('link_online', e.target.value)} placeholder={`🎥 ${s.link}`} className={input} />}
          <input value={f.pic_event} onChange={(e) => set('pic_event', e.target.value)} placeholder={`👤 ${s.pic}`} className={input} />
          <textarea value={f.sub_tema} onChange={(e) => set('sub_tema', e.target.value)} placeholder={s.desc} rows={2} className={input} />

          {/* tamu */}
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-600">👥 {s.guests}</p>
            <div className="flex gap-2">
              <input
                value={guestInput}
                onChange={(e) => setGuestInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    if (guestInput.trim()) addGuests(guestInput);
                  }
                }}
                onPaste={(e) => {
                  const txt = e.clipboardData.getData('text');
                  if (/[\s,;]/.test(txt.trim())) {
                    e.preventDefault();
                    addGuests(txt);
                  }
                }}
                placeholder="nama@email.com"
                className={input}
              />
              <button type="button" onClick={() => guestInput.trim() && addGuests(guestInput)} className="px-3 text-sm rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100">{s.addGuest}</button>
            </div>
            <p className="text-[11px] text-slate-400">{s.guestsHint}</p>
            {f.guests.length > 0 && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {f.guests.map((g) => (
                    <span key={g} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs">
                      {g}
                      <button type="button" onClick={() => set('guests', f.guests.filter((x) => x !== g))} className="w-4 h-4 rounded-full hover:bg-indigo-200">×</button>
                    </span>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={f.notify} onChange={(e) => set('notify', e.target.checked)} /> {s.notifyGuests}</label>
              </>
            )}
          </div>

          {/* pengingat */}
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-600">🔔 {s.reminders}</p>
            {f.reminders.map((r, i) => (
              <div key={i} className="flex gap-2 items-center">
                <select
                  value={r.channel}
                  onChange={(e) => set('reminders', f.reminders.map((x, j) => (j === i ? { ...x, channel: e.target.value } : x)))}
                  className="border border-slate-200 rounded-lg px-2 py-1.5 text-sm"
                >
                  <option value="email">{s.email}</option>
                  <option value="popup">{s.popup}</option>
                </select>
                <select
                  value={REMINDER_PRESETS.includes(r.minutes_before) ? r.minutes_before : 'custom'}
                  onChange={(e) => {
                    let v = e.target.value;
                    if (v === 'custom') {
                      const ask = parseInt(window.prompt(s.custom, String(r.minutes_before)) || '', 10);
                      if (!Number.isFinite(ask) || ask < 0 || ask > 40320) return;
                      v = ask;
                    }
                    set('reminders', f.reminders.map((x, j) => (j === i ? { ...x, minutes_before: Number(v) } : x)));
                  }}
                  className="flex-1 border border-slate-200 rounded-lg px-2 py-1.5 text-sm"
                >
                  {REMINDER_PRESETS.map((m) => <option key={m} value={m}>{reminderText(m, lang)}</option>)}
                  {!REMINDER_PRESETS.includes(r.minutes_before) && <option value="custom">{reminderText(r.minutes_before, lang)}</option>}
                  {REMINDER_PRESETS.includes(r.minutes_before) && <option value="custom">{s.custom}</option>}
                </select>
                <button type="button" onClick={() => set('reminders', f.reminders.filter((_, j) => j !== i))} className="w-8 h-8 rounded-full hover:bg-slate-100 text-slate-400">×</button>
              </div>
            ))}
            {f.reminders.length < 5 && (
              <button type="button" onClick={() => set('reminders', [...f.reminders, { minutes_before: 30, channel: 'email' }])} className="text-sm text-indigo-600 hover:underline">{s.addReminder}</button>
            )}
          </div>

          {/* warna */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-medium text-slate-600 mr-1">🎨 {s.color}</span>
            {Object.entries(COLORS).map(([k, v]) => (
              <button key={k} type="button" title={v.name[lang === 'en' ? 'en' : 'id']} onClick={() => set('color', f.color === k ? '' : k)} className={`w-6 h-6 rounded-full ${f.color === k ? 'ring-2 ring-offset-2 ring-slate-500' : ''}`} style={{ background: v.bg }} />
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={f.require_location} onChange={(e) => set('require_location', e.target.checked)} /> {s.requireLoc}</label>
          <p className="text-[11px] text-slate-400">{s.moreOptions}</p>
          {err && <p className="text-sm text-red-600">{err}</p>}
        </div>
        <div className="px-5 py-3 border-t border-slate-100 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm rounded-lg hover:bg-slate-100">{s.cancel}</button>
          <button type="submit" disabled={busy} className="px-5 py-2 text-sm rounded-lg bg-indigo-600 text-white font-medium hover:bg-indigo-700 disabled:opacity-50">{busy ? s.saving : s.save}</button>
        </div>
      </form>
    </div>
  );
}
