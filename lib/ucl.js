// Klien server-ke-server ke UCL BE (pengiriman undangan email+push, direktori pengguna/grup).
// Memakai kunci rahasia bersama INTEGRATION_API_KEY (sama dengan EVENT_API_KEY di UCL BE).

const TIMEOUT_MS = 10000;

function base() {
  return String(process.env.UCL_API_URL || '').replace(/\/+$/, '');
}

export function uclConfigured() {
  return !!base() && String(process.env.INTEGRATION_API_KEY || '').length >= 24;
}

export async function uclFetch(path, { method = 'GET', body, query } = {}) {
  if (!uclConfigured()) {
    const e = new Error('Integrasi UCL belum dikonfigurasi (UCL_API_URL / INTEGRATION_API_KEY).');
    e.status = 503;
    throw e;
  }
  const url = new URL(`${base()}${path}`);
  Object.entries(query || {}).forEach(([k, v]) => v !== undefined && v !== '' && url.searchParams.set(k, String(v)));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Integration-Key': String(process.env.INTEGRATION_API_KEY) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(json.message || `UCL menjawab HTTP ${res.status}`);
      e.status = res.status >= 500 ? 502 : res.status;
      throw e;
    }
    return json;
  } catch (err) {
    if (err.name === 'AbortError') {
      const e = new Error('UCL tidak menjawab (timeout).');
      e.status = 504;
      throw e;
    }
    if (!err.status) {
      const e = new Error('UCL tidak dapat dihubungi.');
      e.status = 502;
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function eventSummary(ev) {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000';
  return {
    public_id: ev.public_id,
    nama_event: ev.nama_event,
    tanggal_event: ev.tanggal_event,
    waktu_event: ev.waktu_event,
    waktu_end: ev.waktu_end,
    lokasi_event: ev.lokasi_event,
    mode_event: ev.mode_event,
    link_online: ev.link_online,
    tipe_kegiatan: ev.tipe_kegiatan,
    pic_event: ev.pic_event,
    url: `${baseUrl}/presensi/${ev.public_id}`,
  };
}
