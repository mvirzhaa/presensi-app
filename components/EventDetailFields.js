'use client';

// Kolom detail kegiatan (dipakai form buat event & modal edit). Semua opsional.
export const EMPTY_DETAIL = {
  tipe_kegiatan: '',
  nm_pengundang: '',
  sub_tema: '',
  narsum: '',
  ket_narsum: '',
  contact: '',
  mode_event: 0,
  link_online: '',
  waktu_end: '',
  pertemuan: '',
};

export function detailFromEvent(ev) {
  return {
    tipe_kegiatan: ev?.tipe_kegiatan || '',
    nm_pengundang: ev?.nm_pengundang || '',
    sub_tema: ev?.sub_tema || '',
    narsum: ev?.narsum || '',
    ket_narsum: ev?.ket_narsum || '',
    contact: ev?.contact || '',
    mode_event: Number(ev?.mode_event) === 1 ? 1 : 0,
    link_online: ev?.link_online || '',
    waktu_end: ev?.waktu_end ? String(ev.waktu_end).slice(0, 5) : '',
    pertemuan: ev?.pertemuan != null ? String(ev.pertemuan) : '',
  };
}

export function detailPayload(form) {
  return {
    tipe_kegiatan: form.tipe_kegiatan || '',
    nm_pengundang: form.nm_pengundang || '',
    sub_tema: form.sub_tema || '',
    narsum: form.narsum || '',
    ket_narsum: form.ket_narsum || '',
    contact: form.contact || '',
    mode_event: Number(form.mode_event) === 1 ? 1 : 0,
    link_online: form.link_online || '',
    waktu_end: form.waktu_end || '',
    pertemuan: form.pertemuan || '',
  };
}

const input = 'border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500';

export default function EventDetailFields({ form, onChange }) {
  const f = (name, label, props = {}, span = false) => (
    <div className={`flex flex-col gap-1 ${span ? 'sm:col-span-2' : ''}`}>
      <label className="text-xs font-semibold text-slate-700">{label}</label>
      <input name={name} value={form[name] ?? ''} onChange={onChange} className={input} {...props} />
    </div>
  );
  return (
    <fieldset className="sm:col-span-2 border border-slate-200 rounded-xl p-3.5 space-y-3">
      <legend className="px-2 text-xs font-bold text-slate-600">Detail kegiatan (untuk poster & undangan)</legend>
      <div className="grid sm:grid-cols-2 gap-3.5">
        {f('tipe_kegiatan', 'Jenis kegiatan', { placeholder: 'Seminar / Rapat / Workshop' })}
        {f('nm_pengundang', 'Pengundang / penyelenggara')}
        {f('sub_tema', 'Sub tema / deskripsi singkat', {}, true)}
        {f('narsum', 'Narasumber')}
        {f('ket_narsum', 'Keterangan narasumber (jabatan/instansi)')}
        {f('waktu_end', 'Waktu selesai', { type: 'time' })}
        {f('contact', 'Kontak panitia', { placeholder: '08xxxxxxxxxx' })}
        <div className="flex flex-col gap-1">
          <label className="text-xs font-semibold text-slate-700">Pelaksanaan</label>
          <select name="mode_event" value={form.mode_event} onChange={onChange} className={input}>
            <option value={0}>Tatap muka</option>
            <option value={1}>Online</option>
          </select>
        </div>
        {Number(form.mode_event) === 1 && f('link_online', 'Link pertemuan online', { placeholder: 'https://…' })}
        {f('pertemuan', 'Pertemuan ke-', { type: 'number', min: 1 })}
      </div>
    </fieldset>
  );
}
