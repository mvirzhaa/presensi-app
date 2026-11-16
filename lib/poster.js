import path from "path";
import fs from "fs";
import sharp from "sharp";

/**
 * Poster kegiatan & sertifikat kehadiran (pengganti ImageController fts-absen; dipindah dari UCL BE).
 * Aset (latar pamplet.png + font Yeseva One / Golos Text) berasal dari fts-absen dan disimpan
 * di assets/fts/. Dirender sebagai PNG 1080x1080 (pamflet) / 1080x700 (sertifikat).
 */

const ASSETS = path.join(process.cwd(), "assets", "poster");
const F = {
  bg: path.join(ASSETS, "pamplet.png"),
  yeseva: path.join(ASSETS, "YesevaOne-Regular.ttf"),
  golos: path.join(ASSETS, "GolosText-Regular.ttf"),
  golosBold: path.join(ASSETS, "GolosText-Bold.ttf"),
};

const FONT = {
  yeseva: { font: "Yeseva One", file: F.yeseva },
  golos: { font: "Golos Text", file: F.golos },
  bold: { font: "Golos Text Bold", file: F.golosBold },
};

const clean = (v) => (v === undefined || v === null ? "" : String(v).replace(/\s+/g, " ").trim());
const esc = (s) => clean(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));

/** Render teks -> {input, height}. Bila height diberikan, ukuran huruf menyesuaikan agar muat. */
async function text(str, { font, size, color = "#ffffff", width, height, align = "left" }) {
  const s = clean(str);
  if (!s) return null;
  const spec = FONT[font];
  const opt = {
    text: `<span foreground="${color}">${esc(s.slice(0, 400))}</span>`,
    font: `${spec.font} ${size}`,
    fontfile: spec.file,
    width,
    rgba: true,
    wrap: "word",
    align,
  };
  // sharp: dpi dan height tidak boleh bersamaan (height = autofit ukuran huruf).
  if (height) opt.height = height;
  else opt.dpi = 72;
  const { data, info } = await sharp({ text: opt }).png().toBuffer({ resolveWithObject: true });
  return { input: data, height: info.height, width: info.width };
}

const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

export function tanggalId(v) {
  const iso = v instanceof Date ? v.toISOString().slice(0, 10) : clean(v).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return clean(v);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${HARI[d.getUTCDay()]}, ${Number(m[3])} ${BULAN[Number(m[2]) - 1]} ${m[1]}`;
}

const hhmm = (v) => clean(v).slice(0, 5);

/** Foto narasumber: buffer gambar (opsional). Dipotong persegi, sudut membulat. */
async function framedPhoto(buffer, size) {
  if (!buffer) return null;
  try {
    const mask = Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="28" ry="28"/></svg>`);
    return await sharp(buffer)
      .rotate()
      .resize(size, size, { fit: "cover", position: "attention" })
      .composite([{ input: mask, blend: "dest-in" }])
      .png()
      .toBuffer();
  } catch (e) {
    return null;
  }
}

/**
 * @param {object} d { tipe_kegiatan, nm_kegiatan, sub_tema, narsum, ket_narsum, ruangan, tanggal,
 *                     waktu, waktu_end, contact, status_ruangan }
 * @param {Buffer} [photo] foto narasumber
 * @returns {Promise<Buffer>} PNG
 */
export async function renderPoster(d, photo) {
  const layers = [];
  const add = (t, left, top) => t && layers.push({ input: t.input, left, top });

  const tipe = await text(clean(d.tipe_kegiatan).toUpperCase(), { font: "yeseva", size: 34, color: "#ffffff", width: 480 });
  add(tipe, 78, 290);
  const judul = await text(d.nm_kegiatan, { font: "yeseva", size: 52, color: "#C81EFF", width: 480, height: 270 });
  add(judul, 78, 290 + (tipe ? tipe.height + 14 : 0));
  const subTop = 290 + (tipe ? tipe.height + 14 : 0) + (judul ? judul.height + 12 : 0);
  add(await text(d.sub_tema, { font: "golos", size: 24, color: "#e5e7eb", width: 480, height: Math.max(60, 660 - subTop) }), 78, subTop);

  let y = 690;
  const lines = [
    [d.narsum, { font: "bold", size: 34, color: "#C16D5C" }],
    [d.ket_narsum, { font: "golos", size: 24, color: "#ffffff" }],
    [d.ruangan, { font: "golos", size: 24, color: "#ffffff" }],
    [tanggalId(d.tanggal), { font: "golos", size: 24, color: "#ffffff" }],
  ];
  for (const [v, o] of lines) {
    const t = await text(v, { ...o, width: 480, height: o.size + 10 });
    if (t) {
      add(t, 78, y);
      y += t.height + 6;
    }
  }
  const jam = [hhmm(d.waktu), hhmm(d.waktu_end)].filter(Boolean).join(" - ");
  add(await text(jam ? `${jam} WIB` : "", { font: "bold", size: 36, color: "#ffffff", width: 480 }), 78, y + 4);
  add(await text(d.contact, { font: "golos", size: 26, color: "#ffffff", width: 380 }), 150, 985);

  const ph = await framedPhoto(photo, 360);
  if (ph) layers.push({ input: ph, left: 600, top: 250 });

  return sharp(F.bg).resize(1080, 1080, { fit: "cover" }).composite(layers).png().toBuffer();
}

export async function renderCertificate({ nama, nm_kegiatan, tanggal }) {
  const W = 1080;
  const H = 700;
  const layers = [];
  const center = async (t, top) => {
    if (t) layers.push({ input: t.input, left: Math.max(0, Math.round((W - t.width) / 2)), top });
    return t ? t.height : 0;
  };
  let y = 150;
  y += (await center(await text("SERTIFIKAT KEHADIRAN", { font: "yeseva", size: 44, color: "#ffffff", width: 900, align: "centre" }), y)) + 24;
  y += (await center(await text("diberikan kepada", { font: "golos", size: 26, color: "#e5e7eb", width: 900, align: "centre" }), y)) + 14;
  y += (await center(await text(nama, { font: "yeseva", size: 54, color: "#C81EFF", width: 900, height: 140, align: "centre" }), y)) + 20;
  y += (await center(await text("atas kehadirannya pada kegiatan", { font: "golos", size: 26, color: "#e5e7eb", width: 900, align: "centre" }), y)) + 12;
  y += (await center(await text(nm_kegiatan, { font: "bold", size: 34, color: "#ffffff", width: 900, height: 120, align: "centre" }), y)) + 16;
  await center(await text(tanggalId(tanggal), { font: "golos", size: 24, color: "#C16D5C", width: 900, align: "centre" }), y);
  return sharp(F.bg).resize(W, H, { fit: "cover", position: "centre" }).composite(layers).png().toBuffer();
}

/** Baca foto narasumber dari public/foto-narsum bila ada (nama berkas disanitasi). */
export function readNarsumPhoto(fileName) {
  const f = path.basename(clean(fileName));
  if (!f || f === "user.png") return null;
  const p = path.join(process.cwd(), "public", "uploads", "narsum", f);
  try {
    return fs.readFileSync(p);
  } catch (e) {
    return null;
  }
}

