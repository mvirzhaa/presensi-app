'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminHeaderBar from '@/components/AdminHeaderBar';
import { useLanguage } from '@/components/LanguageProvider';
import { apiUrl } from '@/lib/api';
import MonthView from '@/components/calendar/MonthView';
import TimeGridView from '@/components/calendar/TimeGridView';
import AgendaView from '@/components/calendar/AgendaView';
import MiniMonth from '@/components/calendar/MiniMonth';
import EventPopover from '@/components/calendar/EventPopover';
import EventFormModal from '@/components/calendar/EventFormModal';
import SubscribeModal from '@/components/calendar/SubscribeModal';
import {
  T, todayKey, addDays, addMonths, monthGrid, weekDays, fmtDay, normalizeEvent, minToTime, startOfWeek,
} from '@/components/calendar/calendarUtils';

const VIEWS = ['day', 'week', 'month', 'agenda'];

function rangeFor(view, cursor) {
  if (view === 'month') {
    const g = monthGrid(cursor);
    return [g[0], g[g.length - 1]];
  }
  if (view === 'week') {
    const w = weekDays(cursor);
    return [w[0], w[6]];
  }
  if (view === 'day') return [cursor, cursor];
  return [cursor, addDays(cursor, 30)];
}

export default function CalendarPage() {
  const router = useRouter();
  const { lang } = useLanguage();
  const t = T[lang === 'en' ? 'en' : 'id'];

  const [view, setView] = useState('month');
  const [cursor, setCursor] = useState(todayKey());
  const [events, setEvents] = useState([]);
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [showMine, setShowMine] = useState(true);
  const [showOthers, setShowOthers] = useState(true);
  const [selected, setSelected] = useState(null); // {ev, rect}
  const [creating, setCreating] = useState(null); // initial values
  const [pendingMove, setPendingMove] = useState(null); // {ev, patch, guests}
  const [pendingDelete, setPendingDelete] = useState(null); // {ev, notify}
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [sidebar, setSidebar] = useState(true);

  // simpan pilihan tampilan
  useEffect(() => {
    try {
      const v = localStorage.getItem('calendar.view');
      if (VIEWS.includes(v)) setView(v);
      else if (window.innerWidth < 640) setView('agenda');
      if (window.innerWidth < 1024) setSidebar(false);
    } catch {
      /* abaikan */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem('calendar.view', view);
    } catch {
      /* abaikan */
    }
  }, [view]);

  const [from, to] = rangeFor(view, cursor);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(apiUrl(`/api/events?from=${addDays(from, -7)}&to=${addDays(to, 7)}&length=1000`));
      if (res.status === 401) return router.push('/admin/login');
      const json = await res.json();
      if (json.success) {
        setEvents((json.data || []).map(normalizeEvent));
        if (json.currentUser) setMe(json.currentUser);
      }
    } finally {
      setLoading(false);
    }
  }, [from, to, router]);

  useEffect(() => {
    load();
  }, [load]);

  const flash = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return events.filter((e) => {
      const mine = me && e.user_id === me.id;
      if (mine && !showMine) return false;
      if (!mine && !showOthers) return false;
      if (!needle) return true;
      return [e.nama_event, e.lokasi_event, e.pic_event, e.narsum].some((v) => String(v || '').toLowerCase().includes(needle));
    });
  }, [events, q, showMine, showOthers, me]);

  const busyDays = useMemo(() => new Set(events.map((e) => e.date)), [events]);

  const step = useCallback(
    (dir) => {
      setCursor((c) => (view === 'month' ? addMonths(c, dir) : view === 'week' ? addDays(c, 7 * dir) : view === 'day' ? addDays(c, dir) : addDays(c, 30 * dir)));
    },
    [view]
  );

  const openCreate = useCallback((init) => {
    setSelected(null);
    setCreating({ allDayDefault: false, ...init });
  }, []);

  // pintasan keyboard ala Google Calendar
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select'].includes(tag) || e.target.isContentEditable) return;
      if (creating || pendingMove || pendingDelete || subscribeOpen) return;
      const k = e.key.toLowerCase();
      if (k === 't') setCursor(todayKey());
      else if (k === 'd') setView('day');
      else if (k === 'w') setView('week');
      else if (k === 'm') setView('month');
      else if (k === 'a') setView('agenda');
      else if (k === 'j' || k === 'n') step(1);
      else if (k === 'k' || k === 'p') step(-1);
      else if (k === 'c') openCreate({ date: cursor });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, cursor, creating, pendingMove, pendingDelete, subscribeOpen, openCreate]);

  // ---- pindah jadwal (drag & drop) ----
  async function requestMove(publicId, target) {
    const ev = events.find((e) => e.public_id === publicId);
    if (!ev) return;
    if (!ev.can_edit) return flash(t.readonly);
    const patch = { tanggal_event: target.date };
    if (target.allDay) {
      patch.waktu_event = '';
      patch.waktu_end = '';
    } else if (target.startMin != null) {
      const dur = ev.allDay ? 60 : ev.endMin - ev.startMin;
      patch.waktu_event = minToTime(target.startMin);
      patch.waktu_end = minToTime(Math.min(24 * 60 - 1, target.startMin + dur));
    }
    const same =
      patch.tanggal_event === ev.date &&
      (patch.waktu_event === undefined || (patch.waktu_event || null) === (ev.allDay ? null : minToTime(ev.startMin)));
    if (same) return;

    // tanya kirim pembaruan hanya jika ada tamu ber-email
    let guests = 0;
    try {
      const r = await fetch(apiUrl(`/api/events/${publicId}/invites`));
      const j = await r.json();
      guests = (j.data || []).filter((g) => g.email && g.rsvp_status !== 'declined').length;
    } catch {
      /* abaikan */
    }
    if (guests > 0) setPendingMove({ ev, patch, guests });
    else applyMove(ev, patch, false);
  }

  async function applyMove(ev, patch, notify) {
    setPendingMove(null);
    // optimistis
    setEvents((list) =>
      list.map((e) =>
        e.public_id === ev.public_id
          ? normalizeEvent({ ...e, tanggal_event: patch.tanggal_event, waktu_event: patch.waktu_event ?? e.waktu_event, waktu_end: patch.waktu_end ?? e.waktu_end })
          : e
      )
    );
    const res = await fetch(apiUrl(`/api/events/${ev.public_id}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...patch, notify_invitees: notify }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      flash(json.message || 'Gagal memindahkan jadwal');
    } else {
      flash(json.notify ? `${t.moved} · ${t.updateSent(json.notify.sent)}` : t.moved);
    }
    load();
  }

  async function setColor(ev, color) {
    setEvents((l) => l.map((e) => (e.public_id === ev.public_id ? { ...e, color } : e)));
    setSelected((s) => (s ? { ...s, ev: { ...s.ev, color } } : s));
    await fetch(apiUrl(`/api/events/${ev.public_id}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ color }),
    });
  }

  async function doDelete() {
    const { ev, notify } = pendingDelete;
    setPendingDelete(null);
    setSelected(null);
    const res = await fetch(apiUrl(`/api/events/${ev.public_id}${notify ? '?notify=1' : ''}`), { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    flash(res.ok && json.success ? t.deleted : json.message || 'Gagal menghapus');
    load();
  }

  const title =
    view === 'day'
      ? fmtDay(cursor, lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      : view === 'week'
      ? (() => {
          const w = weekDays(cursor);
          return w[0].slice(0, 7) === w[6].slice(0, 7)
            ? fmtDay(w[0], lang, { month: 'long', year: 'numeric' })
            : `${fmtDay(w[0], lang, { month: 'short' })} – ${fmtDay(w[6], lang, { month: 'short', year: 'numeric' })}`;
        })()
      : fmtDay(cursor, lang, { month: 'long', year: 'numeric' });

  const goDay = (d) => {
    setCursor(d);
    setView('day');
  };
  const common = {
    events: visible,
    meId: me?.id,
    lang,
    t,
    onCreate: openCreate,
    onSelect: (ev, rect) => setSelected({ ev, rect }),
    onMove: requestMove,
    onDayClick: goDay,
  };

  return (
    <main className="min-h-screen bg-slate-50 py-4 sm:py-6 px-2 sm:px-4">
      <div className="max-w-[1500px] mx-auto">
        <AdminHeaderBar />

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          {/* toolbar */}
          <div className="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-3 border-b border-slate-200">
            <button type="button" onClick={() => setSidebar((s) => !s)} className="w-9 h-9 rounded-full hover:bg-slate-100 text-slate-600 hidden md:block" aria-label="menu">☰</button>
            <span className="text-lg font-semibold text-slate-700 mr-2 hidden sm:inline">📅 {lang === 'en' ? 'Calendar' : 'Kalender'}</span>
            <button type="button" onClick={() => setCursor(todayKey())} className="px-4 py-1.5 text-sm rounded-full border border-slate-300 hover:bg-slate-50">{t.today}</button>
            <button type="button" onClick={() => step(-1)} className="w-8 h-8 rounded-full hover:bg-slate-100 text-slate-600" title={t.prev}>‹</button>
            <button type="button" onClick={() => step(1)} className="w-8 h-8 rounded-full hover:bg-slate-100 text-slate-600" title={t.next}>›</button>
            <h1 className="text-base sm:text-xl text-slate-800 capitalize min-w-0 truncate">{title}</h1>
            {loading && <span className="text-xs text-slate-400">{t.loading}</span>}
            <div className="ml-auto flex items-center gap-2 flex-wrap">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} className="border border-slate-200 rounded-full px-3 py-1.5 text-sm w-40 sm:w-56" />
              <div className="flex rounded-full border border-slate-300 overflow-hidden text-sm">
                {VIEWS.map((v) => (
                  <button key={v} type="button" onClick={() => setView(v)} className={`px-3 py-1.5 ${view === v ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'hover:bg-slate-50 text-slate-600'}`}>
                    {t[v]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex">
            {/* sidebar */}
            {sidebar && (
              <aside className="hidden md:block w-64 shrink-0 border-r border-slate-200 p-4 space-y-6">
                <button
                  type="button"
                  onClick={() => openCreate({ date: cursor })}
                  className="flex items-center gap-3 pl-4 pr-6 py-3 rounded-2xl shadow-md bg-white border border-slate-200 hover:shadow-lg hover:bg-indigo-50 transition text-sm font-medium text-slate-700"
                >
                  <span className="text-2xl leading-none text-indigo-600">+</span> {t.create}
                </button>
                <MiniMonth cursor={cursor} selected={cursor} lang={lang} busyDays={busyDays} onPick={(d) => setCursor(d)} />
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-500 uppercase">{t.calendars}</p>
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={showMine} onChange={(e) => setShowMine(e.target.checked)} className="accent-sky-600" /> {t.myEvents}
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={showOthers} onChange={(e) => setShowOthers(e.target.checked)} className="accent-emerald-600" /> {t.otherEvents}
                  </label>
                </div>
                <button type="button" onClick={() => setSubscribeOpen(true)} className="w-full text-left text-sm text-indigo-600 hover:underline">
                  🔗 {t.subscribe}
                </button>
                <p className="text-[11px] text-slate-400 leading-relaxed">{t.shortcuts}</p>
              </aside>
            )}

            {/* tampilan utama */}
            <section className="flex-1 min-w-0">
              {view === 'month' && <MonthView cursor={cursor} {...common} />}
              {view === 'week' && <TimeGridView days={weekDays(startOfWeek(cursor))} {...common} />}
              {view === 'day' && <TimeGridView days={[cursor]} {...common} />}
              {view === 'agenda' && <AgendaView cursor={cursor} {...common} />}
            </section>
          </div>
        </div>
      </div>

      {/* tombol buat (mobile) */}
      <button
        type="button"
        onClick={() => openCreate({ date: cursor })}
        className="md:hidden fixed bottom-5 right-5 w-14 h-14 rounded-2xl bg-indigo-600 text-white text-3xl shadow-xl z-40"
        aria-label={t.create}
      >
        +
      </button>

      {selected && (
        <EventPopover
          ev={events.find((e) => e.public_id === selected.ev.public_id) || selected.ev}
          rect={selected.rect}
          meId={me?.id}
          lang={lang}
          t={t}
          onClose={() => setSelected(null)}
          onDelete={(ev) => setPendingDelete({ ev, notify: true })}
          onColor={setColor}
        />
      )}

      <EventFormModal
        open={!!creating}
        initial={creating}
        currentUser={me}
        lang={lang}
        onClose={() => setCreating(null)}
        onSaved={({ inviteResult }) => {
          setCreating(null);
          flash(inviteResult ? `${t.saved} · ${inviteResult.sent || 0}/${inviteResult.added || 0} undangan terkirim${inviteResult.error ? ` (${inviteResult.error})` : ''}` : t.saved);
          load();
        }}
      />

      <SubscribeModal open={subscribeOpen} onClose={() => setSubscribeOpen(false)} lang={lang} />

      {pendingMove && (
        <Dialog title={t.moveTitle} onClose={() => setPendingMove(null)}>
          <p className="text-sm text-slate-600">
            <b>{pendingMove.ev.nama_event}</b> →{' '}
            {fmtDay(pendingMove.patch.tanggal_event, lang, { weekday: 'long', day: 'numeric', month: 'long' })}
            {pendingMove.patch.waktu_event ? `, ${pendingMove.patch.waktu_event.replace(':', '.')}` : ''}
          </p>
          <p className="text-sm text-slate-600 mt-2">{t.moveAsk} ({pendingMove.guests})</p>
          <div className="flex justify-end gap-2 mt-5">
            <button type="button" onClick={() => setPendingMove(null)} className="px-4 py-2 text-sm rounded-lg hover:bg-slate-100">{t.cancel}</button>
            <button type="button" onClick={() => applyMove(pendingMove.ev, pendingMove.patch, false)} className="px-4 py-2 text-sm rounded-lg border border-slate-200 hover:bg-slate-50">{t.dontSend}</button>
            <button type="button" onClick={() => applyMove(pendingMove.ev, pendingMove.patch, true)} className="px-4 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-700">{t.send}</button>
          </div>
        </Dialog>
      )}

      {pendingDelete && (
        <Dialog title={t.delete} onClose={() => setPendingDelete(null)}>
          <p className="text-sm text-slate-600"><b>{pendingDelete.ev.nama_event}</b></p>
          <p className="text-sm text-slate-600 mt-1">{t.deleteAsk}</p>
          <label className="flex items-center gap-2 text-sm text-slate-600 mt-3">
            <input type="checkbox" checked={pendingDelete.notify} onChange={(e) => setPendingDelete((p) => ({ ...p, notify: e.target.checked }))} /> {t.deleteNotify}
          </label>
          <div className="flex justify-end gap-2 mt-5">
            <button type="button" onClick={() => setPendingDelete(null)} className="px-4 py-2 text-sm rounded-lg hover:bg-slate-100">{t.cancel}</button>
            <button type="button" onClick={doDelete} className="px-4 py-2 text-sm rounded-lg bg-red-600 text-white hover:bg-red-700">{t.delete}</button>
          </div>
        </Dialog>
      )}

      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] bg-slate-800 text-white text-sm px-4 py-2.5 rounded-lg shadow-lg max-w-[90vw]">{toast}</div>
      )}
    </main>
  );
}

function Dialog({ title, children, onClose }) {
  return (
    <div className="fixed inset-0 z-[55] bg-slate-900/30 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
        <h3 className="text-base font-semibold text-slate-800 mb-2">{title}</h3>
        {children}
      </div>
    </div>
  );
}
