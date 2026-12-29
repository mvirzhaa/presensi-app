'use client';

import { addDays, todayKey, fmtDay, fmtTime, colorOf, dayOfMonth } from './calendarUtils';

// Tampilan agenda: daftar kegiatan 30 hari mulai dari tanggal kursor, dikelompokkan per tanggal.
export default function AgendaView({ cursor, events, meId, lang, t, onSelect, onDayClick }) {
  const end = addDays(cursor, 30);
  const today = todayKey();
  const list = events
    .filter((e) => e.date >= cursor && e.date < end)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.allDay ? -1 : a.startMin) - (b.allDay ? -1 : b.startMin));
  const groups = [];
  for (const ev of list) {
    if (!groups.length || groups[groups.length - 1].date !== ev.date) groups.push({ date: ev.date, items: [] });
    groups[groups.length - 1].items.push(ev);
  }

  if (!groups.length) {
    return <div className="p-10 text-center text-slate-400 text-sm">{t.noEvents}</div>;
  }

  return (
    <div className="divide-y divide-slate-100">
      {groups.map((g) => (
        <div key={g.date} className="flex gap-4 px-4 py-3">
          <button type="button" onClick={() => onDayClick(g.date)} className="w-24 shrink-0 flex items-start gap-2 text-left">
            <span className={`text-2xl leading-none w-9 h-9 rounded-full flex items-center justify-center ${g.date === today ? 'bg-indigo-600 text-white' : 'text-slate-700'}`}>
              {dayOfMonth(g.date)}
            </span>
            <span className="text-[11px] uppercase text-slate-500 mt-1">{fmtDay(g.date, lang, { month: 'short', weekday: 'short' })}</span>
          </button>
          <div className="flex-1 space-y-1 min-w-0">
            {g.items.map((ev) => {
              const c = colorOf(ev, meId);
              return (
                <button
                  key={ev.public_id}
                  type="button"
                  onClick={(e) => onSelect(ev, e.currentTarget.getBoundingClientRect())}
                  className="w-full flex items-center gap-3 text-left rounded-lg px-2 py-1.5 hover:bg-slate-50"
                >
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ background: c.bg }} />
                  <span className="w-28 shrink-0 text-xs text-slate-500">{ev.allDay ? t.allDay : `${fmtTime(ev.startMin)} – ${fmtTime(ev.endMin)}`}</span>
                  <span className="text-sm text-slate-800 font-medium truncate">{ev.nama_event}</span>
                  {ev.lokasi_event && <span className="text-xs text-slate-400 truncate hidden sm:inline">· {ev.lokasi_event}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
