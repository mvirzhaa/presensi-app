'use client';

import { useState } from 'react';
import { apiUrl } from '@/lib/api';

// Poster kegiatan (PNG) dibuat otomatis dari data event; foto narasumber opsional.
export default function PosterCard({ event, id, canEdit }) {
  const [ver, setVer] = useState(() => Date.now());
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const src = apiUrl(`/api/events/${id}/poster?v=${ver}`);

  async function onPhoto(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(apiUrl(`/api/events/${id}/narsum-photo`), { method: 'POST', body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) setError(json.message || 'Gagal mengunggah foto');
      else setVer(Date.now());
    } catch {
      setError('Terjadi kesalahan jaringan');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <div>
          <h2 className="font-semibold text-slate-800">Poster Kegiatan</h2>
          <p className="text-xs text-slate-500">Dibuat otomatis dari data kegiatan. Tidak memuat QR presensi.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {canEdit && (
            <label className={`px-3 py-1.5 text-sm rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 cursor-pointer ${uploading ? 'opacity-60 pointer-events-none' : ''}`}>
              {uploading ? 'Mengunggah…' : event.narsum_foto ? 'Ganti foto narasumber' : 'Unggah foto narasumber'}
              <input type="file" accept="image/*" className="hidden" onChange={onPhoto} />
            </label>
          )}
          <a href={apiUrl(`/api/events/${id}/poster?download=1`)} className="px-3 py-1.5 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-700">
            Unduh PNG
          </a>
        </div>
      </div>
      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={`Poster ${event.nama_event}`} className="w-full max-w-md mx-auto rounded-lg border border-slate-200" loading="lazy" />
    </div>
  );
}
