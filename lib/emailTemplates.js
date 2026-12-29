// Template email (HTML + teks) untuk undangan, pembaruan jadwal, pembatalan & pengingat.

import { humanWhen, reminderLabel } from '@/lib/eventTime';
import { presensiUrl, googleCalendarUrl } from '@/lib/ics';

const h = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function appBaseUrl() {
  return String(process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

export const rsvpUrl = (token, choice) => `${appBaseUrl()}/rsvp/${token}${choice ? `?r=${choice}` : ''}`;
export const icsUrl = (ev) => `${appBaseUrl()}/api/events/${ev.public_id}/ics`;

function detailRows(ev) {
  const rows = [
    ['Waktu', humanWhen(ev)],
    ['Lokasi', ev.lokasi_event],
  ];
  if (Number(ev.mode_event) === 1 && ev.link_online) rows.push(['Link online', `<a href="${h(ev.link_online)}">${h(ev.link_online)}</a>`, true]);
  if (ev.tipe_kegiatan) rows.push(['Jenis', ev.tipe_kegiatan]);
  if (ev.narsum) rows.push(['Narasumber', `${ev.narsum}${ev.ket_narsum ? ` — ${ev.ket_narsum}` : ''}`]);
  if (ev.pic_event) rows.push(['PIC', ev.pic_event]);
  if (ev.contact) rows.push(['Kontak', ev.contact]);
  return rows
    .map(
      ([k, v, raw]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#64748b;vertical-align:top;white-space:nowrap">${h(k)}</td><td style="padding:6px 0;color:#0f172a">${raw ? v : h(v)}</td></tr>`
    )
    .join('');
}

function button(href, label, color) {
  return `<a href="${h(href)}" style="display:inline-block;margin:4px 6px 4px 0;padding:10px 18px;border-radius:999px;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px">${h(label)}</a>`;
}

function layout({ heading, intro, ev, extra = '', accent = '#4f46e5', cancelled = false }) {
  const gcal = !cancelled ? googleCalendarUrl(ev) : null;
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
<tr><td style="background:${accent};height:6px"></td></tr>
<tr><td style="padding:24px 28px">
<p style="margin:0 0 4px;color:#64748b;font-size:13px">${h(heading)}</p>
<h1 style="margin:0 0 12px;font-size:22px;color:#0f172a;${cancelled ? 'text-decoration:line-through' : ''}">${h(ev.nama_event)}</h1>
<p style="margin:0 0 16px;color:#334155;font-size:14px;line-height:1.5">${intro}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;margin-bottom:16px">${detailRows(ev)}</table>
${ev.sub_tema ? `<p style="margin:0 0 16px;color:#334155;font-size:14px;line-height:1.5;white-space:pre-line">${h(ev.sub_tema)}</p>` : ''}
${extra}
${
  !cancelled
    ? `<p style="margin:20px 0 0;font-size:13px;color:#64748b">
<a href="${h(presensiUrl(ev))}" style="color:#4f46e5">Halaman presensi</a> &nbsp;·&nbsp;
${gcal ? `<a href="${h(gcal)}" style="color:#4f46e5">Tambahkan ke Google Calendar</a> &nbsp;·&nbsp;` : ''}
<a href="${h(icsUrl(ev))}" style="color:#4f46e5">Unduh .ics</a></p>`
    : ''
}
</td></tr>
<tr><td style="padding:14px 28px;background:#f8fafc;color:#94a3b8;font-size:12px">Email ini dikirim otomatis oleh Sistem Presensi Event.</td></tr>
</table></td></tr></table></body></html>`;
}

function textBlock(ev) {
  return [
    ev.nama_event,
    `Waktu  : ${humanWhen(ev)}`,
    `Lokasi : ${ev.lokasi_event || '-'}`,
    Number(ev.mode_event) === 1 && ev.link_online ? `Link   : ${ev.link_online}` : null,
    ev.pic_event ? `PIC    : ${ev.pic_event}` : null,
    `Presensi: ${presensiUrl(ev)}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function rsvpButtons(token) {
  if (!token) return '';
  return `<p style="margin:0 0 6px;font-size:14px;color:#0f172a;font-weight:600">Apakah Anda akan hadir?</p>
<div>${button(rsvpUrl(token, 'accepted'), 'Ya, hadir', '#059669')}${button(rsvpUrl(token, 'tentative'), 'Mungkin', '#d97706')}${button(rsvpUrl(token, 'declined'), 'Tidak', '#dc2626')}</div>`;
}

export function inviteEmail(ev, { inviterName, token, isUpdate = false }) {
  const subject = isUpdate ? `Pembaruan jadwal: ${ev.nama_event}` : `Undangan: ${ev.nama_event} — ${humanWhen(ev)}`;
  const intro = isUpdate
    ? `Jadwal kegiatan berikut telah diperbarui${inviterName ? ` oleh <b>${h(inviterName)}</b>` : ''}. Mohon periksa kembali waktu dan lokasinya.`
    : `${inviterName ? `<b>${h(inviterName)}</b> mengundang` : 'Anda diundang'} Anda untuk menghadiri kegiatan berikut.`;
  return {
    subject,
    html: layout({ heading: isUpdate ? 'Pembaruan jadwal' : 'Undangan kegiatan', intro, ev, extra: rsvpButtons(token), accent: isUpdate ? '#d97706' : '#4f46e5' }),
    text: `${isUpdate ? 'Jadwal diperbarui' : 'Undangan kegiatan'}\n\n${textBlock(ev)}${token ? `\n\nKonfirmasi kehadiran: ${rsvpUrl(token)}` : ''}`,
  };
}

export function cancelEmail(ev, { inviterName }) {
  return {
    subject: `Dibatalkan: ${ev.nama_event}`,
    html: layout({
      heading: 'Kegiatan dibatalkan',
      intro: `Kegiatan berikut telah <b>dibatalkan</b>${inviterName ? ` oleh ${h(inviterName)}` : ''}.`,
      ev,
      accent: '#dc2626',
      cancelled: true,
    }),
    text: `Kegiatan dibatalkan\n\n${textBlock(ev)}`,
  };
}

export function reminderEmail(ev, { minutesBefore, token }) {
  const when = reminderLabel(minutesBefore).replace(/ sebelumnya$/, '');
  return {
    subject: `Pengingat: ${ev.nama_event} — ${humanWhen(ev)}`,
    html: layout({
      heading: 'Pengingat kegiatan',
      intro: Number(minutesBefore) === 0 ? 'Kegiatan berikut dimulai sekarang.' : `Kegiatan berikut akan dimulai dalam <b>${h(when)}</b>.`,
      ev,
      extra: rsvpButtons(token),
      accent: '#0891b2',
    }),
    text: `Pengingat kegiatan\n\n${textBlock(ev)}`,
  };
}
