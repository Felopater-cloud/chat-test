// Photos, stickers and voice notes.
// Media is encrypted on the phone, split into chunks of up to 900 KB and stored in the
// free database (Firebase's separate file storage now needs a paid plan).

import { lockBytes, unlockBytes, randomId } from "./crypto.js";
import { idbGet, idbSet } from "./idb.js";

export const CHUNK = 900000;

// ---------- Images ----------
async function loadBitmap(fileOrBlob) {
  try {
    return await createImageBitmap(fileOrBlob, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(fileOrBlob);
    try {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      await img.decode();
      return img;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
}
export { loadBitmap };

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

// Shrinks a photo to at most 1600 px (keeps it sharp on phones but small, ~200-400 KB)
export async function compressImage(file, maxSide = 1600, quality = 0.82) {
  const bmp = await loadBitmap(file);
  const w0 = bmp.width, h0 = bmp.height;
  const s = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * s)), h = Math.max(1, Math.round(h0 * s));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  const blob = await canvasToBlob(c, "image/jpeg", quality);
  // tiny blurred preview shown while the full photo downloads
  const t = document.createElement("canvas");
  const ts = 24 / Math.max(w, h);
  t.width = Math.max(1, Math.round(w * ts)); t.height = Math.max(1, Math.round(h * ts));
  t.getContext("2d").drawImage(c, 0, 0, t.width, t.height);
  const thumb = t.toDataURL("image/jpeg", 0.6);
  if (bmp.close) bmp.close();
  return { blob, w, h, thumb, mime: "image/jpeg" };
}

// ---------- Upload / download encrypted media ----------
// ctx = { db, F, room, key, uid }
export async function uploadMedia(ctx, blob, onProgress) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const id = randomId(12);
  const n = Math.max(1, Math.ceil(bytes.length / CHUNK));
  for (let i = 0; i < n; i++) {
    const part = bytes.subarray(i * CHUNK, Math.min(bytes.length, (i + 1) * CHUNK));
    const { d, iv } = await lockBytes(ctx.key, part);
    await ctx.F.setDoc(ctx.F.doc(ctx.db, "rooms", ctx.room, "media", `${id}_${i}`), {
      d: ctx.F.Bytes.fromUint8Array(d),
      iv,
      uid: ctx.uid,
    });
    if (onProgress) onProgress((i + 1) / n);
  }
  // keep our own copy so it shows instantly
  await idbSet("media:" + id, blob);
  return { id, n, size: bytes.length, mime: blob.type };
}

const urlCache = new Map();
const inflight = new Map();

export async function getMediaBlob(ctx, ref) {
  const cached = await idbGet("media:" + ref.id);
  if (cached) return cached;
  const parts = [];
  for (let i = 0; i < ref.n; i++) {
    const snap = await ctx.F.getDoc(ctx.F.doc(ctx.db, "rooms", ctx.room, "media", `${ref.id}_${i}`));
    if (!snap.exists()) throw new Error("missing media");
    const data = snap.data();
    parts.push(await unlockBytes(ctx.key, data.d.toUint8Array(), data.iv));
  }
  const blob = new Blob(parts, { type: ref.mime || "application/octet-stream" });
  await idbSet("media:" + ref.id, blob);
  return blob;
}

export function getMediaUrl(ctx, ref) {
  if (urlCache.has(ref.id)) return Promise.resolve(urlCache.get(ref.id));
  if (inflight.has(ref.id)) return inflight.get(ref.id);
  const p = getMediaBlob(ctx, ref)
    .then((b) => {
      const u = URL.createObjectURL(b);
      urlCache.set(ref.id, u);
      inflight.delete(ref.id);
      return u;
    })
    .catch((e) => { inflight.delete(ref.id); throw e; });
  inflight.set(ref.id, p);
  return p;
}

export function rememberLocalUrl(id, blob) {
  if (!urlCache.has(id)) urlCache.set(id, URL.createObjectURL(blob));
  return urlCache.get(id);
}

// ---------- Voice notes (no time limit) ----------
function pickAudioMime() {
  // MP4/AAC plays on both iPhone and Android, so prefer it
  const options = ["audio/mp4", "audio/mp4;codecs=mp4a.40.2", "audio/aac", "audio/webm;codecs=opus", "audio/webm"];
  if (typeof MediaRecorder === "undefined") return null;
  for (const m of options) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch {}
  }
  return "";
}

export class VoiceRecorder {
  constructor() {
    this.levels = [];
    this.chunks = [];
    this.startedAt = 0;
    this.pausedMs = 0;
    this.pausedAt = 0;
  }
  static supported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof MediaRecorder !== "undefined");
  }
  async start(onLevel) {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const mime = pickAudioMime();
    const opts = { audioBitsPerSecond: 32000 };
    if (mime) opts.mimeType = mime;
    this.rec = new MediaRecorder(this.stream, opts);
    this.mime = this.rec.mimeType || mime || "audio/mp4";
    this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.rec.start(1000);
    this.startedAt = performance.now();
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ac = new AC();
      const src = this.ac.createMediaStreamSource(this.stream);
      this.an = this.ac.createAnalyser();
      this.an.fftSize = 512;
      src.connect(this.an);
      const buf = new Uint8Array(this.an.fftSize);
      this.timer = setInterval(() => {
        if (this.rec.state !== "recording") return;
        this.an.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
        const lvl = Math.min(1, Math.sqrt(sum / buf.length) * 4);
        this.levels.push(lvl);
        if (onLevel) onLevel(lvl);
      }, 100);
    } catch {}
  }
  elapsed() {
    if (!this.startedAt) return 0;
    const now = this.pausedAt || performance.now();
    return (now - this.startedAt - this.pausedMs) / 1000;
  }
  pause() {
    if (this.rec && this.rec.state === "recording") { this.rec.pause(); this.pausedAt = performance.now(); }
  }
  resume() {
    if (this.rec && this.rec.state === "paused") {
      this.rec.resume();
      this.pausedMs += performance.now() - this.pausedAt;
      this.pausedAt = 0;
    }
  }
  get paused() { return this.rec && this.rec.state === "paused"; }
  _cleanup() {
    clearInterval(this.timer);
    try { this.stream.getTracks().forEach((t) => t.stop()); } catch {}
    try { this.ac && this.ac.close(); } catch {}
  }
  stop() {
    const duration = this.elapsed();
    return new Promise((resolve) => {
      this.rec.onstop = () => {
        this._cleanup();
        const blob = new Blob(this.chunks, { type: this.mime.split(";")[0] });
        resolve({ blob, duration, wave: downsample(this.levels, 40) });
      };
      if (this.rec.state !== "inactive") this.rec.stop();
      else this.rec.onstop();
    });
  }
  cancel() {
    try { this.rec.onstop = null; if (this.rec.state !== "inactive") this.rec.stop(); } catch {}
    this._cleanup();
  }
}

export function downsample(levels, n) {
  if (!levels.length) return new Array(n).fill(0.15);
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * levels.length) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * levels.length) / n));
    let m = 0;
    for (let j = a; j < b && j < levels.length; j++) m = Math.max(m, levels[j]);
    out.push(Math.round(Math.max(0.08, m) * 100) / 100);
  }
  return out;
}

export function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
}
