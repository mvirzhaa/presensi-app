'use client';

import { useEffect, useRef, useState } from 'react';
import { HOUR_PX, SNAP_MIN, todayKey, fmtDay, fmtTime, layoutDay, colorOf, dayOfMonth } from './calendarUtils';

const snap = (m) => Math.round(m / SNAP_MIN) * SNAP_MIN;
const clampMin = (m) => Math.max(0, Math.min(24 * 60, m));

// Tampilan minggu / hari dengan grid jam.
//  - klik atau klik-seret di area kosong = buat event pada rentang waktu itu
//  - seret blok event ke hari/jam lain = pindah jadwal (durasi tetap)
export default function TimeGridView({ days, events, meId, lang, t, onCreate, onSelect, onMove, onDayClick }) {
  const scrollRef = useRef(null);
  const grabRef = useRef(0); // offset menit dari awal event saat mulai diseret
  const [sel, setSel] = useState(null); // {date, a, b} saat klik-seret membuat event
  const [nowMin, setNowMin] = useState(() => {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes();
  });
  const today = todayKey();

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 7 * HOUR_PX - 8;
    const id = setInterval(() => {
      const n = new Date();
      setNowMin(n.getHours() * 60 + n.getMinutes());
    }, 60000);
    return () => clearInterval(id);
  }, []);

  const yToMin = (el, clientY) => clampMin(((clientY - el.getBoundingClientRect().top) / HOUR_PX) * 60);

  // klik-seret untuk membuat event
  useEffect(() => {
    if (!sel) return undefined;
    const up = () => {
      const a = Math.min(sel.a, sel.b);
      let b = Math.max(sel.a, sel.b);
      if (b - a < SNAP_MIN) b = Math.min(24 * 60, a + 60);
      setSel(null);
      onCreate({ date: sel.date, startMin: a, endMin: b });
    };
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, [sel, onCreate]);

  const allDayByDate = new Map(days.map((d) => [d, []]));
  const timedByDate = new Map(days.map((d) => [d, []]));
  for (const ev of events) {
    if (!allDayByDate.has(ev.date)) continue;
    (ev.allDay ? allDayByDate : timedByDate).get(ev.date).push(ev);
  }
  const hasAllDay = [...allDayByDate.values()].some((l) => l.length);
  const cols = `56px repeat(${days.length}, minmax(0, 1fr))`;

  return (
    <div className="flex flex-col h-full min-h-[560px]">
      {/* header hari */}
      <div className="grid border-b border-slate-200 pr-[10px]" style={{ gridTemplateColumns: cols }}>
        <div />
        {days.map((d) => (
          <button key={d} type="button" onClick={() => onDayClick(d)} className="py-2 flex flex-col items-center group">
            <span className={`text-[11px] font-semibold uppercase ${d === today ? 'text-indigo-600' : 'text-slate-500'}`}>
              {fmtDay(d, lang, { weekday: 'short' })}
            </span>
            <span
              className={`mt-0.5 w-10 h-10 rounded-full flex items-center justify-center text-xl ${
                d === today ? 'bg-indigo-600 text-white' : 'text-slate-700 group-hover:bg-slate-100'
              }`}
            >
              {dayOfMonth(d)}
            </span>
          </button>
        ))}
      </div>

      {/* baris sepanjang hari */}
      <div className="grid border-b border-slate-200 pr-[10px]" style={{ gridTemplateColumns: cols }}>
        <div className="text-[10px] text-slate-400 text-right pr-2 py-1">{hasAllDay ? t.allDay : ''}</div>
        {days.map((d) => (
          <div
            key={d}
            className="border-l border-slate-100 p-0.5 space-y-0.5 min-h-[24px] cursor-pointer hover:bg-slate-50"
            onClick={(e) => e.target === e.currentTarget && onCreate({ date: d })}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const pid = e.dataTransfer.getData('text/event-id');
              if (pid) onMove(pid, { date: d, allDay: true });
            }}
          >
            {allDayByDate.get(d).map((ev) => {
              const c = colorOf(ev, meId);
              return (
                <button
                  key={ev.public_id}
                  type="button"
                  draggable={!!ev.can_edit}
                  onDragStart={(e) => e.dataTransfer.setData('text/event-id', ev.public_id)}
                  onClick={(e) => onSelect(ev, e.currentTarget.getBoundingClientRect())}
                  className="w-full text-left text-[11px] rounded px-1.5 py-0.5 truncate font-medium"
                  style={{ background: c.bg, color: c.dark ? '#1f2937' : '#fff' }}
                >
                  {ev.nama_event}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* grid jam */}
      <div ref={scrollRef} className="flex-1 overflow-y-scroll relative" style={{ maxHeight: 'calc(100vh - 260px)' }}>
        <div className="grid relative" style={{ gridTemplateColumns: cols, height: 24 * HOUR_PX }}>
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="absolute right-2 text-[10px] text-slate-400 -translate-y-1/2" style={{ top: h * HOUR_PX }}>
                {h === 0 ? '' : `${String(h).padStart(2, '0')}.00`}
              </div>
            ))}
          </div>
          {days.map((d) => {
            const laid = layoutDay(timedByDate.get(d));
            return (
              <div
                key={d}
                className="relative border-l border-slate-100 select-none"
                style={{
                  backgroundImage: `repeating-linear-gradient(to bottom, #f1f5f9 0, #f1f5f9 1px, transparent 1px, transparent ${HOUR_PX}px)`,
                }}
                onMouseDown={(e) => {
                  if (e.button !== 0 || e.target !== e.currentTarget) return;
                  const m = Math.floor(yToMin(e.currentTarget, e.clientY) / SNAP_MIN) * SNAP_MIN;
                  setSel({ date: d, a: m, b: m + SNAP_MIN });
                }}
                onMouseMove={(e) => {
                  if (!sel || sel.date !== d) return;
                  // hitung dulu: e.currentTarget sudah null saat updater state dijalankan
                  const m = snap(yToMin(e.currentTarget, e.clientY));
                  setSel((s) => (s ? { ...s, b: Math.max(s.a + SNAP_MIN, m) } : s));
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const pid = e.dataTransfer.getData('text/event-id');
                  if (!pid) return;
                  const start = snap(yToMin(e.currentTarget, e.clientY) - grabRef.current);
                  onMove(pid, { date: d, startMin: Math.max(0, Math.min(start, 24 * 60 - SNAP_MIN)) });
                }}
              >
                {d === today && (
                  <div className="absolute left-0 right-0 z-20 pointer-events-none" style={{ top: (nowMin / 60) * HOUR_PX }}>
                    <div className="h-0.5 bg-red-500 relative">
                      <span className="absolute -left-1.5 -top-[5px] w-3 h-3 rounded-full bg-red-500" />
                    </div>
                  </div>
                )}
                {sel && sel.date === d && (
                  <div
                    className="absolute left-1 right-1 rounded-md bg-indigo-500/80 text-white text-[11px] px-1.5 py-0.5 z-10 pointer-events-none"
                    style={{ top: (Math.min(sel.a, sel.b) / 60) * HOUR_PX, height: (Math.abs(sel.b - sel.a) / 60) * HOUR_PX }}
                  >
                    {fmtTime(Math.min(sel.a, sel.b))} – {fmtTime(Math.max(sel.a, sel.b))}
                  </div>
                )}
                {laid.map((ev) => {
                  const c = colorOf(ev, meId);
                  const top = (ev.startMin / 60) * HOUR_PX;
                  const height = Math.max(18, ((ev.endMin - ev.startMin) / 60) * HOUR_PX - 2);
                  const width = 100 / ev.cols;
                  return (
                    <button
                      key={ev.public_id}
                      type="button"
                      draggable={!!ev.can_edit}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/event-id', ev.public_id);
                        e.dataTransfer.effectAllowed = 'move';
                        const r = e.currentTarget.getBoundingClientRect();
                        grabRef.current = ((e.clientY - r.top) / HOUR_PX) * 60;
                      }}
                      onClick={(e) => onSelect(ev, e.currentTarget.getBoundingClientRect())}
                      className="absolute rounded-md px-1.5 py-0.5 text-left overflow-hidden shadow-sm border border-white/60 hover:shadow-md hover:z-30 transition-shadow"
                      style={{
                        top,
                        height,
                        left: `calc(${ev.col * width}% + 2px)`,
                        width: `calc(${width}% - 4px)`,
                        background: c.bg,
                        color: c.dark ? '#1f2937' : '#fff',
                      }}
                      title={ev.nama_event}
                    >
                      <div className="text-[11px] font-semibold leading-tight truncate">{ev.nama_event}</div>
                      {height > 30 && (
                        <div className="text-[10px] leading-tight opacity-90 truncate">
                          {fmtTime(ev.startMin)} – {fmtTime(ev.endMin)}
                          {ev.lokasi_event ? `, ${ev.lokasi_event}` : ''}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
