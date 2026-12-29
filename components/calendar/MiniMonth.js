'use client';

import { useEffect, useState } from 'react';
import { monthGrid, addMonths, sameMonth, todayKey, dayOfMonth, fmtDay, weekDays, startOfMonth } from './calendarUtils';

// Kalender kecil di sidebar untuk lompat ke tanggal tertentu.
export default function MiniMonth({ cursor, selected, lang, busyDays, onPick }) {
  const [view, setView] = useState(startOfMonth(cursor));
  useEffect(() => setView(startOfMonth(cursor)), [cursor]);
  const today = todayKey();
  return (
    <div className="select-none">
      <div className="flex items-center justify-between mb-1 px-1">
        <span className="text-sm font-medium text-slate-700 capitalize">{fmtDay(view, lang, { month: 'long', year: 'numeric' })}</span>
        <span className="flex">
          <button type="button" onClick={() => setView(addMonths(view, -1))} className="w-7 h-7 rounded-full hover:bg-slate-100 text-slate-500" aria-label="prev">‹</button>
          <button type="button" onClick={() => setView(addMonths(view, 1))} className="w-7 h-7 rounded-full hover:bg-slate-100 text-slate-500" aria-label="next">›</button>
        </span>
      </div>
      <div className="grid grid-cols-7 text-center">
        {weekDays(view).map((d) => (
          <span key={d} className="text-[10px] text-slate-400 py-1">{fmtDay(d, lang, { weekday: 'narrow' })}</span>
        ))}
        {monthGrid(view).map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => onPick(d)}
            className={`relative text-[11px] w-7 h-7 mx-auto rounded-full ${
              d === today ? 'bg-indigo-600 text-white font-semibold' : d === selected ? 'bg-indigo-100 text-indigo-700 font-semibold' : sameMonth(d, view) ? 'text-slate-700 hover:bg-slate-100' : 'text-slate-300 hover:bg-slate-100'
            }`}
          >
            {dayOfMonth(d)}
            {busyDays.has(d) && d !== today && <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-indigo-400" />}
          </button>
        ))}
      </div>
    </div>
  );
}
