'use client';

import { useState } from 'react';
import { monthGrid, todayKey, sameMonth, dayOfMonth, fmtDay, fmtTime, colorOf, weekDays } from './calendarUtils';

const MAX_CHIPS = 3;

// Tampilan bulan: grid 6x7. Klik tanggal kosong = buat event; seret chip ke tanggal lain = pindah jadwal.
export default function MonthView({ cursor, events, meId, lang, t, onCreate, onSelect, onMove, onDayClick }) {
  const days = monthGrid(cursor);
  const today = todayKey();
  const [dragOver, setDragOver] = useState(null);

  const byDay = new Map();
  for (const ev of events) {
    if (!byDay.has(ev.date)) byDay.set(ev.date, []);
    byDay.get(ev.date).push(ev);
  }
  for (const list of byDay.values()) list.sort((a, b) => (a.allDay ? -1 : a.startMin) - (b.allDay ? -1 : b.startMin));

  return (
    <div className="flex flex-col h-full min-h-[560px]">
      <div className="grid grid-cols-7 border-b border-slate-200">
        {weekDays(cursor).map((d) => (
          <div key={d} className="text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500 py-2">
            {fmtDay(d, lang, { weekday: 'short' })}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 grid-rows-6 flex-1">
        {days.map((d) => {
          const list = byDay.get(d) || [];
          const inMonth = sameMonth(d, cursor);
          const isToday = d === today;
          return (
            <div
              key={d}
              onClick={(e) => e.target === e.currentTarget && onCreate({ date: d })}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(d);
              }}
              onDragLeave={() => setDragOver((x) => (x === d ? null : x))}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                const pid = e.dataTransfer.getData('text/event-id');
                if (pid) onMove(pid, { date: d });
              }}
              className={`border-r border-b border-slate-100 p-1 min-h-[92px] flex flex-col gap-0.5 cursor-pointer transition ${
                inMonth ? 'bg-white' : 'bg-slate-50/70'
              } ${dragOver === d ? 'bg-indigo-50 ring-2 ring-inset ring-indigo-300' : 'hover:bg-slate-50'}`}
            >
              <button
                type="button"
                onClick={() => onDayClick(d)}
                className={`self-center text-xs w-6 h-6 rounded-full flex items-center justify-center mb-0.5 ${
                  isToday ? 'bg-indigo-600 text-white font-semibold' : inMonth ? 'text-slate-700 hover:bg-slate-200' : 'text-slate-400 hover:bg-slate-200'
                }`}
              >
                {dayOfMonth(d) === 1 ? fmtDay(d, lang, { day: 'numeric', month: 'short' }) : dayOfMonth(d)}
              </button>
              {list.slice(0, MAX_CHIPS).map((ev) => {
                const c = colorOf(ev, meId);
                return (
                  <button
                    key={ev.public_id}
                    type="button"
                    draggable={!!ev.can_edit}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/event-id', ev.public_id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(ev, e.currentTarget.getBoundingClientRect());
                    }}
                    title={ev.nama_event}
                    className="w-full text-left text-[11px] leading-4 rounded px-1.5 py-0.5 truncate flex items-center gap-1 hover:brightness-95"
                    style={ev.allDay ? { background: c.bg, color: c.dark ? '#1f2937' : '#fff' } : {}}
                  >
                    {!ev.allDay && <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: c.bg }} />}
                    {!ev.allDay && <span className="text-slate-500 shrink-0">{fmtTime(ev.startMin)}</span>}
                    <span className={`truncate ${ev.allDay ? 'font-medium' : 'text-slate-800'}`}>{ev.nama_event}</span>
                  </button>
                );
              })}
              {list.length > MAX_CHIPS && (
                <button type="button" onClick={() => onDayClick(d)} className="text-[11px] text-slate-600 font-medium text-left px-1.5 hover:underline">
                  {t.more(list.length - MAX_CHIPS)}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
