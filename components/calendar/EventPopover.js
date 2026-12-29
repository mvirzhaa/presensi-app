'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiUrl } from '@/lib/api';
import { fmtDay, fmtTime, colorOf, googleCalUrl, reminderText, COLORS } from './calendarUtils';

const RSVP = {
  accepted: { icon: '✓', cls: 'bg-emerald-100 text-emerald-700', id: 'Hadir', en: 'Yes' },
  tentative: { icon: '?', cls: 'bg-amber-100 text-amber-700', id: 'Mungkin', en: 'Maybe' },
  declined: { icon: '✕', cls: 'bg-red-100 text-red-700', id: 'Tidak', en: 'No' },
  needs_action: { icon: '·', cls: 'bg-slate-100 text-slate-500', id: 'Belum menjawab', en: 'Awaiting' },
};

// Kartu detail singkat saat event diklik (mirip popover Google Calendar).
export default function EventPopover({ ev, rect, meId, lang, t, onClose, onDelete, onColor }) {
  const ref = useRef(null);
  const [guests, setGuests] = useState(null);
  const [reminders, setReminders] = useState(null);
  const c = colorOf(ev, meId);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && onClose();
    window.addEventListener('keydown', onKey);
    const tm = setTimeout(() => window.addEventListener('mousedown', onDown), 0);
    return () => {
      clearTimeout(tm);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [onClose]);

  useEffect(() => {
    let alive = true;
    fetch(apiUrl(`/api/events/${ev.public_id}/reminders`))
      .then((r) => r.json())
      .then((j) => alive && setReminders(j.success ? j.data : []))
      .catch(() => alive && setReminders([]));
    if (ev.can_edit) {
      fetch(apiUrl(`/api/events/${ev.public_id}/invites`))
        .then((r) => r.json())
        .then((j) => alive && setGuests(j.success ? j.data : []))
        .catch(() => alive && setGuests([]));
    }
    return () => {
      alive = false;
    };
  }, [ev.public_id, ev.can_edit]);

  // posisi: di samping elemen yang diklik, tetap di dalam layar
  const W = 380;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  let left = rect ? rect.right + 8 : vw / 2 - W / 2;
  if (left + W > vw - 8) left = rect ? Math.max(8, rect.left - W - 8) : 8;
  if (vw < 640) left = 8;
  const top = Math.max(8, Math.min(rect ? rect.top - 20 : 100, vh - 460));

  const counts = (guests || []).reduce((a, g) => ((a[g.rsvp_status] = (a[g.rsvp_status] || 0) + 1), a), {});
  const presensiUrl = `${process.env.NEXT_PUBLIC_BASE_URL || window.location.origin}/presensi/${ev.public_id}`;

  return (
    <div
      ref={ref}
      role="dialog"
      className="fixed z-50 bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden"
      style={{ left, top, width: vw < 640 ? vw - 16 : W, maxHeight: vh - 16 }}
    >
      <div className="flex justify-end gap-1 px-2 pt-2">
        {ev.can_edit && (
          <button type="button" onClick={() => onDelete(ev)} className="w-8 h-8 rounded-full hover:bg-slate-100 text-slate-500" title={t.delete}>
            🗑
          </button>
        )}
        <button type="button" onClick={onClose} className="w-8 h-8 rounded-full hover:bg-slate-100 text-slate-500" title={t.close}>
          ✕
        </button>
      </div>
      <div className="px-5 pb-5 space-y-3 overflow-y-auto" style={{ maxHeight: vh - 80 }}>
        <div className="flex gap-3">
          <span className="w-3.5 h-3.5 rounded mt-1.5 shrink-0" style={{ background: c.bg }} />
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-slate-800 leading-snug break-words">{ev.nama_event}</h3>
            <p className="text-sm text-slate-600 capitalize">
              {fmtDay(ev.date, lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              {' · '}
              {ev.allDay ? t.allDay : `${fmtTime(ev.startMin)} – ${fmtTime(ev.endMin)}`}
            </p>
          </div>
        </div>

        <dl className="text-sm space-y-1.5 pl-6">
          {ev.lokasi_event && (
            <div className="flex gap-2"><dt>📍</dt><dd className="text-slate-700 break-words">{ev.lokasi_event}</dd></div>
          )}
          {Number(ev.mode_event) === 1 && ev.link_online && (
            <div className="flex gap-2"><dt>🎥</dt><dd className="break-all"><a href={ev.link_online} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">{ev.link_online}</a></dd></div>
          )}
          {ev.pic_event && <div className="flex gap-2"><dt>👤</dt><dd className="text-slate-700">PIC: {ev.pic_event}</dd></div>}
          <div className="flex gap-2"><dt>✅</dt><dd className="text-slate-700">{ev.jumlah_peserta || 0} {t.participants}</dd></div>
          {reminders && reminders.length > 0 && (
            <div className="flex gap-2">
              <dt>🔔</dt>
              <dd className="text-slate-700">{reminders.map((r) => `${reminderText(r.minutes_before, lang)} (${r.channel === 'email' ? 'email' : 'popup'})`).join(', ')}</dd>
            </div>
          )}
        </dl>

        {ev.can_edit && guests && guests.length > 0 && (
          <div className="pl-6">
            <p className="text-sm font-medium text-slate-700">
              {guests.length} {lang === 'en' ? 'guests' : 'tamu'}
              <span className="text-xs text-slate-500 font-normal ml-1">
                {['accepted', 'tentative', 'declined', 'needs_action'].filter((k) => counts[k]).map((k) => `${counts[k]} ${RSVP[k][lang === 'en' ? 'en' : 'id'].toLowerCase()}`).join(', ')}
              </span>
            </p>
            <ul className="mt-1 space-y-1 max-h-32 overflow-auto">
              {guests.slice(0, 30).map((g) => {
                const r = RSVP[g.rsvp_status] || RSVP.needs_action;
                return (
                  <li key={g.id} className="flex items-center gap-2 text-xs">
                    <span className={`w-5 h-5 rounded-full flex items-center justify-center font-bold ${r.cls}`} title={r[lang === 'en' ? 'en' : 'id']}>{r.icon}</span>
                    <span className="truncate text-slate-700">{g.label || g.email || g.ref}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {ev.can_edit && (
          <div className="pl-6 flex flex-wrap gap-1.5">
            {Object.entries(COLORS).map(([k, v]) => (
              <button
                key={k}
                type="button"
                onClick={() => onColor(ev, k)}
                title={v.name[lang === 'en' ? 'en' : 'id']}
                className={`w-5 h-5 rounded-full ${ev.color === k ? 'ring-2 ring-offset-1 ring-slate-500' : ''}`}
                style={{ background: v.bg }}
              />
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1 pl-6">
          <Link href={`/admin/event/${ev.public_id}`} className="px-3 py-1.5 text-xs rounded-full bg-indigo-600 text-white hover:bg-indigo-700">
            {t.openDetail}
          </Link>
          <a href={presensiUrl} target="_blank" rel="noreferrer" className="px-3 py-1.5 text-xs rounded-full border border-slate-200 hover:bg-slate-50">
            {t.checkinPage}
          </a>
          <a href={googleCalUrl(ev)} target="_blank" rel="noreferrer" className="px-3 py-1.5 text-xs rounded-full border border-slate-200 hover:bg-slate-50">
            + {t.addGoogle}
          </a>
          <a href={apiUrl(`/api/events/${ev.public_id}/ics`)} className="px-3 py-1.5 text-xs rounded-full border border-slate-200 hover:bg-slate-50">
            {t.downloadIcs}
          </a>
        </div>
        {!ev.can_edit && <p className="text-[11px] text-slate-400 pl-6">{t.readonly}</p>}
      </div>
    </div>
  );
}
