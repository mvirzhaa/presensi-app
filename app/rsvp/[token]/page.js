'use client';

import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { apiUrl } from '@/lib/api';
import { formatDate, formatTime } from '@/lib/formatters';

// Halaman konfirmasi kehadiran dari email undangan. Pilihan di email hanya dipilihkan di sini;
// status baru tersimpan setelah tombol ditekan (agar pemindai link email tidak mengubah RSVP).
const OPTIONS = [
  { key: 'accepted', label: 'Ya, saya hadir', cls: 'bg-emerald-600 hover:bg-emerald-700', ring: 'ring-emerald-300' },
  { key: 'tentative', label: 'Mungkin', cls: 'bg-amber-500 hover:bg-amber-600', ring: 'ring-amber-300' },
  { key: 'declined', label: 'Tidak bisa hadir', cls: 'bg-red-600 hover:bg-red-700', ring: 'ring-red-300' },
];
const DONE = {
  accepted: 'Terima kasih! Kehadiran Anda telah dikonfirmasi.',
  tentative: 'Tercatat: Anda mungkin hadir.',
  declined: 'Tercatat: Anda tidak dapat hadir. Terima kasih atas konfirmasinya.',
};

export default function RsvpPage() {
  const { token } = useParams();
  const search = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [choice, setChoice] = useState(search.get('r') || '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');

  useEffect(() => {
    fetch(apiUrl(`/api/rsvp/${token}`))
      .then((r) => r.json())
      .then((j) => (j.success ? setData(j.data) : setError(j.message || 'Undangan tidak ditemukan')))
      .catch(() => setError('Gagal memuat undangan'));
  }, [token]);

  async function submit(status) {
    setSaving(true);
    setError('');
    try {
      const res = await fetch(apiUrl(`/api/rsvp/${token}`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const j = await res.json();
      if (!j.success) throw new Error(j.message || 'Gagal menyimpan');
      setData(j.data);
      setSaved(status);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const ev = data?.event;
  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="h-1.5 bg-indigo-600" />
        <div className="p-6 space-y-5">
          {!data && !error && <p className="text-slate-400 text-sm">Memuat…</p>}
          {error && !data && <p className="text-red-600 text-sm">{error}</p>}
          {ev && (
            <>
              <div>
                <p className="text-xs text-slate-500">Undangan untuk {data.invitee.label || data.invitee.email}</p>
                <h1 className="text-xl font-bold text-slate-800 mt-1">{ev.nama_event}</h1>
              </div>
              <dl className="text-sm space-y-1.5">
                <div className="flex gap-3"><dt className="w-20 text-slate-500">Tanggal</dt><dd className="text-slate-800">{formatDate(ev.tanggal_event)}</dd></div>
                <div className="flex gap-3"><dt className="w-20 text-slate-500">Waktu</dt><dd className="text-slate-800">{ev.waktu_event ? `${formatTime(ev.waktu_event)}${ev.waktu_end ? `–${formatTime(ev.waktu_end)}` : ''}` : 'Sepanjang hari'}</dd></div>
                <div className="flex gap-3"><dt className="w-20 text-slate-500">Lokasi</dt><dd className="text-slate-800">{ev.lokasi_event}</dd></div>
                {ev.pic_event && <div className="flex gap-3"><dt className="w-20 text-slate-500">PIC</dt><dd className="text-slate-800">{ev.pic_event}</dd></div>}
              </dl>

              {saved ? (
                <p className="rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm p-3">{DONE[saved]}</p>
              ) : (
                data.rsvp_status !== 'needs_action' && (
                  <p className="text-xs text-slate-500">Jawaban Anda saat ini: <b>{OPTIONS.find((o) => o.key === data.rsvp_status)?.label}</b>. Anda bisa mengubahnya.</p>
                )
              )}

              <div className="space-y-2">
                <p className="text-sm font-semibold text-slate-700">Apakah Anda akan hadir?</p>
                <div className="grid grid-cols-3 gap-2">
                  {OPTIONS.map((o) => (
                    <button
                      key={o.key}
                      type="button"
                      onClick={() => setChoice(o.key)}
                      className={`text-xs sm:text-sm px-2 py-2 rounded-lg border transition ${choice === o.key ? `ring-2 ${o.ring} border-transparent font-semibold` : 'border-slate-200 hover:bg-slate-50'}`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={!choice || saving}
                  onClick={() => submit(choice)}
                  className={`w-full mt-1 py-2.5 rounded-lg text-white font-semibold disabled:opacity-50 ${OPTIONS.find((o) => o.key === choice)?.cls || 'bg-indigo-600'}`}
                >
                  {saving ? 'Menyimpan…' : 'Kirim jawaban'}
                </button>
              </div>
              {error && <p className="text-red-600 text-sm">{error}</p>}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
