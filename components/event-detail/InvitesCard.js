'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiUrl } from '@/lib/api';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STATUS = {
  sent: { label: 'Terkirim', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  pending: { label: 'Menunggu', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  failed: { label: 'Gagal', cls: 'bg-red-50 text-red-700 border-red-200' },
};
const KIND = { user: 'Pengguna', group: 'Grup', email: 'Email' };
const RSVP = {
  accepted: { label: 'Hadir', cls: 'bg-emerald-600 text-white' },
  tentative: { label: 'Mungkin', cls: 'bg-amber-500 text-white' },
  declined: { label: 'Tidak hadir', cls: 'bg-red-600 text-white' },
  needs_action: { label: 'Belum menjawab', cls: 'bg-slate-100 text-slate-500' },
};

// Undangan: pengguna UCL (mahasiswa/dosen/staf), grup UCL, atau email bebas.
// Pengiriman email + push notification ke UCL Mobile dilakukan UCL.
export default function InvitesCard({ id, canEdit }) {
  const router = useRouter();
  const [invites, setInvites] = useState([]);
  const [picked, setPicked] = useState([]); // {kind, ref, label, email?}
  const [q, setQ] = useState('');
  const [users, setUsers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // {type:'ok'|'err', text}
  const [uclOff, setUclOff] = useState(false); // integrasi UCL belum diatur -> hanya undangan email
  const timer = useRef(null);

  const load = useCallback(async () => {
    const res = await fetch(apiUrl(`/api/events/${id}/invites`));
    if (res.status === 401) return router.push('/admin/login');
    const json = await res.json().catch(() => ({}));
    if (json.success) setInvites(json.data || []);
  }, [id, router]);

  useEffect(() => {
    load();
  }, [load]);

  // pencarian pengguna (>= 3 huruf) & grup, ditunda 300 ms
  useEffect(() => {
    if (!canEdit) return undefined;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const [g, u] = await Promise.all([
          fetch(apiUrl(`/api/directory/groups?q=${encodeURIComponent(q.trim())}`)).then((r) => r.json()).catch(() => ({})),
          q.trim().length >= 3
            ? fetch(apiUrl(`/api/directory/users?q=${encodeURIComponent(q.trim())}`)).then((r) => r.json()).catch(() => ({}))
            : Promise.resolve({ data: [] }),
        ]);
        setGroups(g.success ? g.data || [] : []);
        setUsers(u.success ? u.data || [] : []);
        const m = g.message || u.message || '';
        if (!g.success && /dikonfigurasi/i.test(m)) setUclOff(true);
        else if (!g.success && !u.success && m) setMsg({ type: 'err', text: m });
      } catch {
        /* abaikan */
      }
    }, 300);
    return () => clearTimeout(timer.current);
  }, [q, canEdit]);

  const has = (kind, ref) => picked.some((p) => p.kind === kind && p.ref === ref) || invites.some((i) => i.kind === kind && i.ref === ref);
  const add = (item) => !has(item.kind, item.ref) && setPicked((p) => [...p, item]);

  function addEmail() {
    const list = email.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    const bad = list.find((x) => !EMAIL_RE.test(x));
    if (!list.length || bad) return setMsg({ type: 'err', text: `Format email tidak valid${bad ? `: ${bad}` : ''}` });
    const fresh = list.filter((x) => !has('email', x)).map((x) => ({ kind: 'email', ref: x, label: x, email: x }));
    setPicked((p) => [...p, ...fresh]);
    setEmail('');
    setMsg(null);
  }

  async function send() {
    if (!picked.length) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(apiUrl(`/api/events/${id}/invites`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invitees: picked }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || 'Gagal mengirim undangan');
      const d = json.data || {};
      setMsg({ type: d.failed ? 'err' : 'ok', text: `${d.added || 0} undangan disimpan, ${d.sent || 0} terkirim${d.failed ? `, ${d.failed} gagal (bisa dikirim ulang)` : ''}${d.error ? ` — ${d.error}` : ''}` });
      setPicked([]);
      await load();
    } catch (e) {
      setMsg({ type: 'err', text: e.message });
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(apiUrl(`/api/events/${id}/invites`), { method: 'PUT' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || 'Gagal mengirim ulang');
      const d = json.data || {};
      setMsg({ type: d.failed ? 'err' : 'ok', text: `${d.sent || 0} terkirim${d.failed ? `, ${d.failed} masih gagal` : ''}${d.error ? ` — ${d.error}` : ''}` });
      await load();
    } catch (e) {
      setMsg({ type: 'err', text: e.message });
    } finally {
      setBusy(false);
    }
  }

  async function remove(inviteId) {
    if (!confirm('Hapus undangan ini?')) return;
    const res = await fetch(apiUrl(`/api/events/${id}/invites?inviteId=${inviteId}`), { method: 'DELETE' });
    if (res.ok) load();
  }

  const retryable = invites.some((i) => i.status !== 'sent');

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-4">
      <div>
        <h2 className="font-semibold text-slate-800">Undangan</h2>
        <p className="text-xs text-slate-500">
          Tamu email menerima undangan kalender (.ics) yang bisa langsung ditambahkan ke Google Calendar/Outlook, lengkap dengan tombol konfirmasi kehadiran.
          Pengguna/grup UCL diundang lewat email + notifikasi UCL Mobile. Peserta yang diundang juga dapat melihat kegiatan ini di akunnya.
        </p>
      </div>

      {canEdit && (
        <div className="space-y-3">
          {!uclOff && (
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari nama / NPM / NIP / grup…"
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
            />
          )}
          {(groups.length > 0 || users.length > 0) && (
            <div className="max-h-56 overflow-auto border border-slate-100 rounded-lg divide-y divide-slate-100 text-sm">
              {groups.map((g) => (
                <button key={`g${g.id}`} type="button" onClick={() => add({ kind: 'group', ref: String(g.id), label: g.label })} className="w-full text-left px-3 py-2 hover:bg-indigo-50 flex justify-between gap-2">
                  <span>👥 {g.label}</span>
                  <span className="text-slate-400">{g.members} anggota</span>
                </button>
              ))}
              {users.map((u) => (
                <button key={`u${u.ref}`} type="button" onClick={() => add({ kind: 'user', ref: u.ref, label: u.label })} className="w-full text-left px-3 py-2 hover:bg-indigo-50 flex justify-between gap-2">
                  <span>{u.label}</span>
                  <span className="text-slate-400">{u.role} · {u.sub}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addEmail())}
              placeholder={uclOff ? 'Email tamu (pisahkan koma untuk banyak email)' : 'Atau tambahkan email (tamu luar)'}
              className="flex-1 border border-slate-200 rounded-lg px-3 py-2 text-sm"
            />
            <button type="button" onClick={addEmail} className="px-3 py-2 text-sm rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100">
              Tambah
            </button>
          </div>

          {picked.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {picked.map((p) => (
                <span key={`${p.kind}:${p.ref}`} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs">
                  {KIND[p.kind]}: {p.label}
                  <button type="button" onClick={() => setPicked((l) => l.filter((x) => x !== p))} aria-label="Hapus">×</button>
                </span>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button type="button" disabled={busy || !picked.length} onClick={send} className="px-4 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50">
              {busy ? 'Mengirim…' : `Kirim undangan (${picked.length})`}
            </button>
            {retryable && (
              <button type="button" disabled={busy} onClick={resend} className="px-3 py-2 text-sm rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-50">
                Kirim ulang yang gagal
              </button>
            )}
          </div>
        </div>
      )}

      {msg && <p className={`text-sm ${msg.type === 'ok' ? 'text-emerald-600' : 'text-red-600'}`}>{msg.text}</p>}

      {invites.length > 0 && (
        <div className="flex flex-wrap gap-2 text-xs">
          {['accepted', 'tentative', 'declined', 'needs_action'].map((k) => {
            const n = invites.filter((i) => (i.rsvp_status || 'needs_action') === k).length;
            return (
              <span key={k} className={`px-2.5 py-1 rounded-full ${RSVP[k].cls}`}>
                {RSVP[k].label}: {n}
              </span>
            );
          })}
        </div>
      )}

      {invites.length === 0 ? (
        <p className="text-sm text-slate-400">Belum ada undangan.</p>
      ) : (
        <ul className="divide-y divide-slate-100 text-sm">
          {invites.map((i) => {
            const st = STATUS[i.status] || STATUS.pending;
            return (
              <li key={i.id} className="py-2 flex items-center justify-between gap-3">
                <span className="min-w-0 truncate">
                  <span className="text-slate-400 mr-2">{KIND[i.kind] || i.kind}</span>
                  <span className="font-medium text-slate-700">{i.label || i.ref}</span>
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  {i.kind !== 'group' && (
                    <span className={`px-2 py-0.5 rounded-full text-xs ${(RSVP[i.rsvp_status] || RSVP.needs_action).cls}`}>
                      {(RSVP[i.rsvp_status] || RSVP.needs_action).label}
                    </span>
                  )}
                  <span title={i.last_error || ''} className={`px-2 py-0.5 rounded-full border text-xs ${st.cls}`}>{st.label}</span>
                  {canEdit && (
                    <button type="button" onClick={() => remove(i.id)} className="text-slate-400 hover:text-red-600" title="Hapus undangan">
                      🗑️
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
