'use client';

import { useEffect, useState } from 'react';
import { apiUrl } from '@/lib/api';

// Tautan feed iCal pribadi untuk dilanggani di Google Calendar / Apple Calendar / Outlook.
export default function SubscribeModal({ open, onClose, lang }) {
  const en = lang === 'en';
  const [data, setData] = useState(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setErr('');
    fetch(apiUrl('/api/calendar/token'))
      .then((r) => r.json())
      .then((j) => (j.success ? setData(j.data) : setErr(j.message)))
      .catch(() => setErr('Error'));
  }, [open]);

  if (!open) return null;

  async function regenerate() {
    if (!confirm(en ? 'Create a new link? The old link will stop working.' : 'Buat tautan baru? Tautan lama tidak akan berfungsi lagi.')) return;
    const j = await fetch(apiUrl('/api/calendar/token'), { method: 'POST' }).then((r) => r.json());
    if (j.success) setData(j.data);
  }

  function copy() {
    navigator.clipboard?.writeText(data.url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/30 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 space-y-4">
        <div className="flex justify-between items-start">
          <h3 className="text-base font-semibold text-slate-800">{en ? 'Sync to Google Calendar' : 'Sinkron ke Google Calendar'}</h3>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-full hover:bg-slate-100 text-slate-500">✕</button>
        </div>
        <p className="text-sm text-slate-600">
          {en
            ? 'Subscribe to this private link so your events (created by you or inviting you) appear in Google Calendar, Apple Calendar or Outlook on your phone.'
            : 'Langgani tautan pribadi ini agar kegiatan Anda (yang Anda buat atau mengundang Anda) tampil di Google Calendar, Apple Calendar, atau Outlook di HP.'}
        </p>
        {err && <p className="text-sm text-red-600">{err}</p>}
        {data && (
          <>
            <div className="flex gap-2">
              <input readOnly value={data.url} onFocus={(e) => e.target.select()} className="flex-1 border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono bg-slate-50" />
              <button type="button" onClick={copy} className="px-3 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-700">{copied ? '✓' : en ? 'Copy' : 'Salin'}</button>
            </div>
            <ol className="text-sm text-slate-600 list-decimal pl-5 space-y-1">
              <li>{en ? 'Open Google Calendar on a computer' : 'Buka Google Calendar di komputer'} (calendar.google.com).</li>
              <li>{en ? 'Next to "Other calendars", click + → "From URL".' : 'Di samping "Kalender lain", klik + → "Dari URL".'}</li>
              <li>{en ? 'Paste the link above and click "Add calendar".' : 'Tempel tautan di atas lalu klik "Tambahkan kalender".'}</li>
            </ol>
            <p className="text-xs text-slate-400">
              {en
                ? 'Google refreshes subscribed calendars periodically (usually every few hours). Keep this link private.'
                : 'Google memperbarui kalender langganan secara berkala (biasanya beberapa jam sekali). Jaga kerahasiaan tautan ini.'}
            </p>
            <div className="flex justify-between items-center">
              <a href={data.webcal} className="text-sm text-indigo-600 hover:underline">{en ? 'Open in Apple Calendar / Outlook' : 'Buka di Apple Calendar / Outlook'}</a>
              <button type="button" onClick={regenerate} className="text-xs text-slate-500 hover:text-red-600">{en ? 'Reset link' : 'Reset tautan'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
