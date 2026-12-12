import { firebaseConfig } from "./firebase-config.js";
import { CONFIG } from "./app-config.js";
import { icon } from "./icons.js";
import {
  roomIdFromSecret, memberIdFor, keyFromSecret, lock, unlock, lockStr, unlockStr, fromB64,
} from "./crypto.js";
import { idbGet, idbSet, idbDel } from "./idb.js";
import {
  compressImage, uploadMedia, getMediaUrl, getMediaBlob, rememberLocalUrl, VoiceRecorder, fmtDuration, loadBitmap,
} from "./media.js";
import { computeStreak, dayStr, streakLabel, streakShort, RESTORES_PER_MONTH } from "./streak.js";
import { makeSticker } from "./stickers.js";
import { Calls } from "./call.js";

const FIREBASE_VERSION = "10.12.2";
const params = new URLSearchParams(location.search);
const STORE_KEY = "chat-test:profile" + (params.get("p") ? ":" + params.get("p") : "");
const LS = (k) => "chat-test:" + k + (params.get("p") ? ":" + params.get("p") : "");
const REACTIONS = ["❤️", "😂", "😮", "😢", "🙏", "👍"];
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const finePointer = matchMedia("(pointer: fine)").matches;

// ---------------------------------------------------------------- small helpers
const $ = (id) => document.getElementById(id);
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "html") e.innerHTML = v;
    else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(e.dataset, v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}
const show = (name) => { for (const s of document.querySelectorAll(".screen")) s.hidden = s.id !== "screen-" + name; };
let toastTimer;
function toast(text, ms = 2600) {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}
const tsMs = (t) => (t ? (t.toMillis ? t.toMillis() : t instanceof Date ? t.getTime() : +t) : 0);
const timeLabel = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function dayLabel(d) {
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  const sameYear = d.getFullYear() === today.getFullYear();
  return d.toLocaleDateString([], { weekday: sameYear ? "short" : undefined, day: "numeric", month: "short", year: sameYear ? undefined : "numeric" });
}
function lastSeenLabel(ms) {
  if (!ms) return "offline";
  const d = new Date(ms);
  const dl = dayLabel(d);
  if (dl === "Today") return "last seen today at " + timeLabel(d);
  if (dl === "Yesterday") return "last seen yesterday at " + timeLabel(d);
  return "last seen " + dl + " at " + timeLabel(d);
}
const onlyEmoji = (s) => /^(\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s){1,12}$/u.test(s) && /\p{Extended_Pictographic}/u.test(s) && [...s.replace(/\s/g, "")].length <= 8;
function loadJSON(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

// ---------------------------------------------------------------- screen sizing (iPhone keyboard)
const vv = window.visualViewport;
function fitToScreen() {
  document.documentElement.style.setProperty("--app-h", (vv ? vv.height : window.innerHeight) + "px");
  window.scrollTo(0, 0);
}
if (vv) vv.addEventListener("resize", () => { const atEnd = nearBottom(); fitToScreen(); if (atEnd) scrollToBottom(); });
window.addEventListener("resize", fitToScreen);
fitToScreen();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

// ---------------------------------------------------------------- theme & wallpaper (per phone)
function applyTheme() {
  document.documentElement.dataset.theme = localStorage.getItem(LS("theme")) || "system";
}
const PATTERN = "url(\"data:image/svg+xml," + encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 120 120' fill='none' stroke='%23000' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'>
  <path d='M18 22c0-5 4-9 9-9h14c5 0 9 4 9 9v6c0 5-4 9-9 9h-9l-7 6v-6c-4-1-7-5-7-9z'/>
  <path d='M86 14l3 7 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z'/>
  <path d='M30 78c-4-5-11-2-9 4 1 4 9 9 9 9s8-5 9-9c2-6-5-9-9-4z'/>
  <circle cx='88' cy='70' r='9'/><path d='M84 70h8M88 66v8'/>
  <path d='M60 100l8-8M64 108c4 0 8-4 8-8'/>
  <path d='M100 104c0-4 3-6 6-6'/><circle cx='58' cy='44' r='3'/></svg>`).replace(/%2523/g, "%23") + "\")";
const WALLS = [
  { id: "default", label: "Default", pattern: true },
  { id: "lavender", label: "Lavender", color: "#e9e3f7", pattern: true },
  { id: "sky", label: "Sky", color: "#dbeafe", pattern: true },
  { id: "mint", label: "Mint", color: "#d9f2e6", pattern: true },
  { id: "peach", label: "Peach", color: "#fde3cf", pattern: true },
  { id: "rose", label: "Rose", color: "#fbe0e8", pattern: true },
  { id: "night", label: "Night", color: "#111827", pattern: true },
  { id: "sunset", label: "Sunset", gradient: "linear-gradient(160deg,#fcd34d,#f472b6 55%,#8b5cf6)" },
  { id: "ocean", label: "Ocean", gradient: "linear-gradient(160deg,#67e8f9,#3b82f6 55%,#1e3a8a)" },
  { id: "aurora", label: "Aurora", gradient: "linear-gradient(160deg,#34d399,#7c3aed 60%,#1e1b4b)" },
  { id: "plain", label: "Plain", plain: true },
];
let wallUrl = null;
async function applyWallpaper() {
  const bg = $("chat-bg");
  const id = localStorage.getItem(LS("wall")) || "default";
  bg.classList.remove("photo");
  bg.style.backgroundImage = "";
  bg.style.removeProperty("--chat-bg");
  bg.style.setProperty("--pattern", "none");
  if (id === "photo") {
    const blob = await idbGet(LS("wallpaper"));
    if (blob) {
      if (wallUrl) URL.revokeObjectURL(wallUrl);
      wallUrl = URL.createObjectURL(blob);
      bg.style.backgroundImage = `url(${wallUrl})`;
      bg.classList.add("photo");
      return;
    }
  }
  const w = WALLS.find((x) => x.id === id) || WALLS[0];
  if (w.color) bg.style.setProperty("--chat-bg", w.color);
  if (w.gradient) bg.style.backgroundImage = w.gradient;
  if (w.pattern) bg.style.setProperty("--pattern", PATTERN);
}
applyTheme();
document.querySelectorAll(".logo").forEach((i) => (i.src = `icons/${window.APP_ICON || "sun"}-192.png`));
try { caches.open("chat-test-pref").then((c) => c.put("icon", new Response(window.APP_ICON || "sun"))); } catch {}

// ---------------------------------------------------------------- static icons
$("menu-btn").innerHTML = icon("dots");
$("send").innerHTML = icon("send");
$("mic").innerHTML = icon("mic");
$("photo-btn").innerHTML = icon("camera");
$("sticker-btn").innerHTML = icon("smile");
$("context-close").innerHTML = icon("close");
$("to-bottom").innerHTML = icon("down");
$("rec-cancel").innerHTML = icon("trash");
$("rec-pause").innerHTML = icon("pause");
$("rec-send").innerHTML = icon("send");

// ---------------------------------------------------------------- profile on this phone
function loadProfile() { return loadJSON(STORE_KEY, {}); }
function saveProfile(p) { saveJSON(STORE_KEY, p); }

// ---------------------------------------------------------------- global state
let F, db, auth, uid;
const S = {
  secret: "", name: "", myId: "", room: "", key: null,
  members: new Map(),          // id -> member info
  msgs: [],                     // decoded messages (live window)
  limit: 150,
  meta: null,                   // streak doc
  priv: { starred: [], fav: [] },
  reply: null, editing: null,
  uploads: new Map(),           // temp rows while uploading
  myState: "online",
  unsubs: [],
};
const decoded = new Map();      // message id -> { c, p }
const rxCache = new Map();      // encrypted reaction string -> emoji
const rowCache = new Map();     // message id -> { sig, el }
const players = new Map();      // message id -> Audio
let allCache = null;            // all messages (for search/media/export)

function mctx() { return { db, F, room: S.room, key: S.key, uid }; }

// ---------------------------------------------------------------- start
const configured = firebaseConfig && firebaseConfig.apiKey && !String(firebaseConfig.apiKey).startsWith("PASTE");
if (!configured) show("setup");
else start().catch((err) => {
  console.error(err);
  $("loading-text").textContent = "Couldn't start. Check your internet connection and reload. (" + (err.code || err.message) + ")";
  show("loading");
});

async function start() {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const [{ initializeApp }, A, Fs] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`),
  ]);
  F = Fs;
  const app = initializeApp(firebaseConfig);
  auth = A.getAuth(app);
  db = F.getFirestore(app);
  $("loading-text").textContent = "Signing in…";
  const user = await new Promise((resolve, reject) => {
    const stop = A.onAuthStateChanged(auth, (u) => { if (u) { stop(); resolve(u); } }, reject);
    A.signInAnonymously(auth).catch((e) => { stop(); reject(e); });
  });
  uid = user.uid;

  const profile = loadProfile();
  $("name").value = profile.name || "";
  $("room").value = profile.secret || "";
  $("join-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("name").value.trim().slice(0, 30);
    const secret = $("room").value.trim();
    const err = $("join-error");
    if (!name) { err.textContent = "Please type your name."; err.hidden = false; return; }
    if (secret.length < 8) { err.textContent = "The secret code must be at least 8 characters."; err.hidden = false; return; }
    err.hidden = true;
    const btn = e.submitter || document.querySelector("#join-form .primary");
    btn.disabled = true; btn.textContent = "Unlocking…";
    saveProfile({ name, secret });
    await openChat(secret, name);
    btn.disabled = false; btn.textContent = "Join chat";
  });
  if (profile.name && profile.secret) await openChat(profile.secret, profile.name);
  else show("join");
}

async function openChat(secret, name) {
  S.secret = secret; S.name = name;
  S.room = await roomIdFromSecret(secret);
  S.myId = await memberIdFor(secret, name);
  S.key = await keyFromSecret(secret, S.room);
  show("chat");
  fitToScreen();
  applyWallpaper();
  setStatus("Connecting…");
  subscribeMembers();
  subscribeMessages();
  subscribeMeta();
  subscribePrivate();
  startPresence();
  S.calls = new Calls({ db, F, room: S.room, key: S.key, myId: S.myId, uid, getIce, ui: callUI });
  S.calls.listen();
  setInterval(() => { renderHeader(); renderActivity(); }, 10000);
}

// ---------------------------------------------------------------- members & presence
function subscribeMembers() {
  const unsub = F.onSnapshot(F.collection(db, "rooms", S.room, "members"), async (snap) => {
    for (const d of snap.docs) {
      const data = d.data({ serverTimestamps: "estimate" });
      const prev = S.members.get(d.id) || {};
      const m = { ...prev, id: d.id, raw: data };
      m.at = tsMs(data.at); m.lastSeen = tsMs(data.lastSeen); m.readAt = tsMs(data.readAt); m.deliveredAt = tsMs(data.deliveredAt);
      m.state = data.state || "away";
      if (data.pc && data.pc !== prev.pc) {
        try { const p = await unlock(S.key, data.pc, data.piv); m.name = p.name; m.about = p.about || ""; m.pc = data.pc; } catch {}
      }
      if (data.sc !== prev.sc) {
        m.sc = data.sc;
        m.sub = null;
        if (data.sc) { try { m.sub = await unlock(S.key, data.sc, data.siv); } catch {} }
      }
      S.members.set(d.id, m);
    }
    renderHeader(); renderActivity(); renderStreak(); refreshTicks();
  });
  S.unsubs.push(unsub);
}

function friend() {
  let best = null;
  for (const m of S.members.values()) if (m.id !== S.myId && (!best || (m.at || 0) > (best.at || 0))) best = m;
  return best;
}
function friendName() { const f = friend(); return (f && f.name) || "Your friend"; }
const fresh = (m, sec) => m && m.at && Date.now() - m.at < sec * 1000;
function friendOnline() { const f = friend(); return !!(f && f.state !== "away" && fresh(f, 70)); }

let profileWritten = false;
async function writePresence(extra = {}) {
  const data = { uid, state: S.myState, at: F.serverTimestamp(), ...extra };
  if (!profileWritten) {
    const p = await lock(S.key, { name: S.name, about: loadJSON(LS("about"), "") });
    data.pc = p.c; data.piv = p.iv;
    profileWritten = true;
  }
  try { await F.setDoc(F.doc(db, "rooms", S.room, "members", S.myId), data, { merge: true }); } catch (e) { console.warn(e); }
}
function setMyState(s) {
  if (S.myState === s) return;
  S.myState = s;
  writePresence();
}
function startPresence() {
  writePresence({ lastSeen: F.serverTimestamp() });
  setInterval(() => { if (document.visibilityState === "visible") writePresence(); }, 25000);
  const away = () => { S.myState = "away"; writePresence({ lastSeen: F.serverTimestamp() }); };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") { S.myState = "online"; writePresence(); markRead(); }
    else away();
  });
  window.addEventListener("pagehide", away);
}

function setStatus(text, cls = "") {
  const el = $("status");
  el.textContent = text;
  el.className = "status " + cls;
}
let connected = false;
function renderHeader() {
  if (!connected) return setStatus("Connecting…");
  const f = friend();
  if (!f) return setStatus("Waiting for your friend to join…");
  if (f.state === "recording" && fresh(f, 70)) return setStatus("recording audio…", "live");
  if (f.state === "typing" && fresh(f, 12)) return setStatus("typing…", "live");
  if (friendOnline()) return setStatus("online", "ok");
  setStatus(lastSeenLabel(f.lastSeen || f.at));
}
function renderActivity() {
  const f = friend();
  const a = $("activity");
  const rec = f && f.state === "recording" && fresh(f, 70);
  const typ = f && f.state === "typing" && fresh(f, 12);
  const wasHidden = a.hidden;
  a.hidden = !(rec || typ);
  a.classList.toggle("recording", !!rec);
  if (wasHidden && !a.hidden && nearBottom(160)) scrollToBottom();
}

// read receipts
let readTimer = null;
function markRead() {
  clearTimeout(readTimer);
  readTimer = setTimeout(() => {
    if (document.visibilityState !== "visible") return;
    const lastTheirs = [...S.msgs].reverse().find((m) => m.from !== S.myId && !m.pending);
    if (!lastTheirs) return;
    const me = S.members.get(S.myId);
    if (me && me.readAt >= tsMs(lastTheirs.createdAt)) return;
    writePresence({ readAt: F.serverTimestamp(), deliveredAt: F.serverTimestamp() });
  }, 600);
}
function markDelivered() {
  const lastTheirs = [...S.msgs].reverse().find((m) => m.from !== S.myId && !m.pending);
  if (!lastTheirs) return;
  const me = S.members.get(S.myId);
  if (me && me.deliveredAt >= tsMs(lastTheirs.createdAt)) return;
  writePresence({ deliveredAt: F.serverTimestamp() });
}

// ---------------------------------------------------------------- private (starred + favourite stickers)
function subscribePrivate() {
  const ref = F.doc(db, "rooms", S.room, "private", S.myId);
  S.unsubs.push(F.onSnapshot(ref, async (snap) => {
    if (!snap.exists()) return;
    try {
      const d = snap.data();
      const p = await unlock(S.key, d.c, d.iv);
      S.priv = { starred: p.starred || [], fav: p.fav || [] };
      rowCache.clear();
      render();
      if (!$("sticker-panel").hidden) renderStickerPanel();
    } catch {}
  }));
}
async function savePrivate() {
  const { c, iv } = await lock(S.key, S.priv);
  await F.setDoc(F.doc(db, "rooms", S.room, "private", S.myId), { c, iv });
}
const isStarred = (id) => S.priv.starred.includes(id);
async function toggleStar(m) {
  const set = new Set(S.priv.starred);
  set.has(m.id) ? set.delete(m.id) : set.add(m.id);
  S.priv.starred = [...set];
  rowCache.delete(m.id);
  render();
  toast(set.has(m.id) ? "⭐ Starred" : "Unstarred");
  await savePrivate();
}
const isFavSticker = (ref) => S.priv.fav.some((x) => x.id === ref.id);
async function toggleFavSticker(ref) {
  if (isFavSticker(ref)) { S.priv.fav = S.priv.fav.filter((x) => x.id !== ref.id); toast("Removed from favorites"); }
  else { S.priv.fav = [ref, ...S.priv.fav].slice(0, 500); toast("⭐ Added to favorite stickers"); }
  await savePrivate();
  if (!$("sticker-panel").hidden) renderStickerPanel();
}

// ---------------------------------------------------------------- messages
function subscribeMessages() {
  if (S.unsubMsgs) S.unsubMsgs();
  const q = F.query(F.collection(db, "rooms", S.room, "messages"), F.orderBy("createdAt"), F.limitToLast(S.limit));
  S.unsubMsgs = F.onSnapshot(q, { includeMetadataChanges: true }, async (snap) => {
    connected = !snap.metadata.fromCache;
    const seq = (S.seq = (S.seq || 0) + 1);
    const list = await Promise.all(snap.docs.map((d) => decodeDoc(d)));
    if (seq !== S.seq) return;
    const before = S.msgs.length ? S.msgs[S.msgs.length - 1].id : null;
    S.msgs = list.filter(Boolean);
    S.hasOlder = snap.docs.length >= S.limit;
    allCache = null;
    renderHeader();
    render();
    const last = S.msgs[S.msgs.length - 1];
    if (last && last.id !== before && last.from !== S.myId) {
      markDelivered();
      markRead();
      autoSave(last);
    }
  }, (e) => { console.error(e); setStatus("Error: " + (e.code || e.message), "bad"); });
}

async function decodeDoc(d) {
  const data = d.data({ serverTimestamps: "estimate" });
  let p;
  const cached = decoded.get(d.id);
  if (cached && cached.c === data.c) p = cached.p;
  else {
    try { p = await unlock(S.key, data.c, data.iv); }
    catch { p = { type: "text", t: "🔒 This message can't be unlocked", locked: true }; }
    decoded.set(d.id, { c: data.c, p });
  }
  if (!p.type) p.type = "text";
  const rx = {};
  for (const [mid, s] of Object.entries(data.rx || {})) {
    if (!rxCache.has(s)) { try { rxCache.set(s, (await unlockStr(S.key, s)).e); } catch { rxCache.set(s, null); } }
    if (rxCache.get(s)) rx[mid] = rxCache.get(s);
  }
  const from = data.from || (p.n && p.n.trim().toLowerCase() === S.name.trim().toLowerCase() ? S.myId : "old-" + (p.n || "?"));
  return {
    id: d.id, from, uid: data.uid, p, rx,
    createdAt: data.createdAt && data.createdAt.toDate ? data.createdAt.toDate() : new Date(),
    editedAt: data.editedAt || null,
    pending: d.metadata ? d.metadata.hasPendingWrites : false,
  };
}

async function loadAllMessages() {
  if (allCache) return allCache;
  const snap = await F.getDocs(F.query(F.collection(db, "rooms", S.room, "messages"), F.orderBy("createdAt")));
  allCache = (await Promise.all(snap.docs.map((d) => decodeDoc(d)))).filter(Boolean);
  return allCache;
}

// ---------------------------------------------------------------- rendering
const box = $("messages");
function nearBottom(px = 90) { return box.scrollHeight - box.scrollTop - box.clientHeight < px; }
function scrollToBottom(smooth) {
  requestAnimationFrame(() => box.scrollTo({ top: box.scrollHeight, behavior: smooth ? "smooth" : "auto" }));
}

function tickState(m) {
  if (m.from !== S.myId) return "";
  if (m.pending || m.uploading != null) return "clock";
  const f = friend();
  const t = tsMs(m.createdAt);
  if (f && f.readAt && f.readAt >= t) return "read";
  if (f && f.deliveredAt && f.deliveredAt >= t) return "delivered";
  return "sent";
}
function refreshTicks() {
  let changed = false;
  for (const m of S.msgs) if (m.from === S.myId) { const r = rowCache.get(m.id); if (r && r.tick !== tickState(m)) changed = true; }
  if (changed) render();
}

let firstRender = true;
function render() {
  const list = $("list");
  const stick = firstRender || nearBottom();
  const fromBottom = box.scrollHeight - box.scrollTop;
  const nodes = [];
  const all = [...S.msgs];
  for (const u of S.uploads.values()) if (!S.msgs.some((m) => m.id === u.id)) all.push(u);
  if (!all.length) nodes.push(h("p", { class: "empty", text: "🔒 Messages are end-to-end encrypted. No messages yet — say hi! 👋" }));
  let lastDay = "", lastFrom = "";
  for (const m of all) {
    const dk = m.createdAt.toDateString();
    if (dk !== lastDay) {
      nodes.push(h("div", { class: "day", text: dayLabel(m.createdAt) }));
      lastDay = dk; lastFrom = "";
    }
    nodes.push(getRow(m, m.from !== lastFrom));
    lastFrom = m.p.type === "call" ? "" : m.from;
  }
  list.replaceChildren(...nodes);
  $("older").hidden = !S.hasOlder;
  if (stick) scrollToBottom();
  else if (S.keepFromBottom) { box.scrollTop = box.scrollHeight - S.keepFromBottom; S.keepFromBottom = 0; }
  else box.scrollTop = box.scrollHeight - fromBottom;
  firstRender = false;
  if (S.pendingJump) { const id = S.pendingJump; if (rowCache.has(id)) { S.pendingJump = null; setTimeout(() => jumpTo(id), 50); } }
  updateToBottom();
}

function getRow(m, gap) {
  const tick = tickState(m);
  const sig = [decoded.get(m.id)?.c || m.id, JSON.stringify(m.rx), m.pending, tsMs(m.editedAt), tick, isStarred(m.id), gap, m.uploading != null ? "u" : "", isFavSticker(m.p.m || {})].join("|");
  const c = rowCache.get(m.id);
  if (c && c.sig === sig) return c.el;
  const el = buildRow(m, gap, tick);
  rowCache.set(m.id, { sig, el, tick, m });
  return el;
}

function msgSnippet(p) {
  if (p.type === "photo") return "📷 " + (p.t || "Photo");
  if (p.type === "sticker") return "💟 Sticker";
  if (p.type === "voice") return "🎤 Voice message (" + fmtDuration(p.m && p.m.dur) + ")";
  if (p.type === "call") return "📞 Audio call";
  return p.t || "";
}

function buildRow(m, gap, tick) {
  const mine = m.from === S.myId;
  const p = m.p;
  if (p.type === "call") {
    const missed = p.call && (p.call.status === "missed" || p.call.status === "declined");
    const who = mine ? "Outgoing" : "Incoming";
    const txt = missed ? (mine ? "No answer" : "Missed audio call") : `${who} audio call · ${fmtDuration(p.call && p.call.dur)}`;
    const el = h("div", { class: "sys" + (missed ? " missed" : ""), dataset: { id: m.id }, html: icon("phone") });
    el.append(txt + " · " + timeLabel(m.createdAt));
    return el;
  }
  const row = h("div", { class: `row ${mine ? "mine" : "theirs"}${gap ? " gap" : ""}`, dataset: { id: m.id } });
  row.append(h("div", { class: "swipe-icon", html: icon("reply") }));
  const b = h("div", { class: "bubble t-" + p.type });
  if (p.reply) {
    const q = h("div", { class: "quote", dataset: { jump: p.reply.id } },
      h("div", { class: "q-name", text: p.reply.from === S.myId ? "You" : friendName() }),
      h("div", { class: "q-text" }, h("span", { text: p.reply.s || "" }), p.reply.th ? h("img", { src: p.reply.th, alt: "" }) : null));
    b.append(q);
  }
  if (p.type === "photo") {
    const r = p.m || {};
    const w = Math.min(260, Math.round(window.innerWidth * 0.7));
    const ratio = r.w && r.h ? r.h / r.w : 1;
    const hh = Math.max(120, Math.min(340, Math.round(w * ratio)));
    const pb = h("div", { class: "photo-box", style: `width:${w}px;height:${hh}px`, dataset: { photo: m.id } });
    const img = h("img", { alt: "", src: r.localUrl || r.thumb || "", class: r.localUrl ? "" : "blur" });
    pb.append(img);
    if (m.uploading != null) pb.append(h("div", { class: "spinner" }));
    else if (r.id) getMediaUrl(mctx(), r).then((u) => { img.src = u; img.classList.remove("blur"); }).catch(() => {});
    b.append(pb);
    if (p.t) b.append(h("div", { class: "caption text", dir: "auto", text: p.t }));
  } else if (p.type === "sticker") {
    const r = p.m || {};
    const sb = h("div", { class: "sticker-box", dataset: { sticker: m.id } });
    const img = h("img", { alt: "Sticker", src: r.localUrl || "" });
    sb.append(img);
    if (m.uploading != null) sb.append(h("div", { class: "spinner dark" }));
    else if (r.id) getMediaUrl(mctx(), r).then((u) => (img.src = u)).catch(() => {});
    b.append(sb);
  } else if (p.type === "voice") {
    b.append(buildVoice(m));
  } else {
    if (onlyEmoji(p.t || "") && !p.reply) b.classList.add("big-emoji");
    b.append(h("span", { class: "text", dir: "auto", text: p.t || "" }));
  }
  const meta = h("span", { class: "meta" + (p.type === "photo" && !p.t ? " overlay" : "") });
  if (isStarred(m.id)) meta.append(h("span", { class: "mark-star", html: icon("star") }));
  if (m.editedAt) meta.append(h("span", { class: "edited", text: "edited" }));
  meta.append(timeLabel(m.createdAt));
  if (mine) {
    const ic = { clock: "clock", sent: "check", delivered: "dcheck", read: "dcheck" }[tick];
    meta.append(h("span", { class: tick === "read" ? "read" : "", html: icon(ic) }));
  }
  if (p.type === "photo" && !p.t) b.querySelector(".photo-box").append(meta); else b.append(meta);
  row.append(b);
  const counts = {};
  for (const e of Object.values(m.rx || {})) counts[e] = (counts[e] || 0) + 1;
  const keys = Object.keys(counts);
  if (keys.length) {
    const r = h("div", { class: "reacts", dataset: { reacts: m.id } });
    keys.forEach((e) => r.append(e));
    const total = Object.values(counts).reduce((a, x) => a + x, 0);
    if (total > 1) r.append(h("span", { class: "n", text: String(total) }));
    row.append(r);
  }
  return row;
}

// ---------------------------------------------------------------- voice player
function buildVoice(m) {
  const r = m.p.m || {};
  const wave = r.wave || new Array(40).fill(0.2);
  const wrap = h("div", { class: "voice", dataset: { voice: m.id } });
  const pl = players.get(m.id);
  const playing = pl && !pl.paused;
  wrap.append(h("button", { type: "button", class: "play", dataset: { play: m.id }, html: icon(playing ? "pause" : "play"), "aria-label": "Play" }));
  const bars = h("div", { class: "bars", dataset: { seek: m.id } });
  const prog = pl && pl.duration ? pl.currentTime / (r.dur || pl.duration) : 0;
  wave.forEach((v, i) => bars.append(h("i", { style: `height:${Math.round(6 + v * 24)}px`, class: i / wave.length < prog ? "on" : "" })));
  wrap.append(bars);
  const side = h("div", { class: "side" },
    h("button", { type: "button", class: "speed", dataset: { speed: m.id }, text: ((pl && pl.playbackRate) || 1) + "×" }),
    h("span", { class: "vtime", text: m.uploading != null ? "…" : fmtDuration(pl && pl.currentTime > 0 ? pl.currentTime : r.dur) }));
  wrap.append(side);
  return wrap;
}
function updateVoiceUI(id) {
  const el = document.querySelector(`[data-voice="${id}"]`);
  const pl = players.get(id);
  const m = S.msgs.find((x) => x.id === id) || (allCache || []).find((x) => x.id === id);
  if (!el || !pl || !m) return;
  const dur = (m.p.m && m.p.m.dur) || pl.duration || 1;
  const prog = pl.currentTime / dur;
  el.querySelectorAll(".bars i").forEach((b, i, arr) => b.classList.toggle("on", i / arr.length < prog));
  el.querySelector(".play").innerHTML = icon(pl.paused ? "play" : "pause");
  el.querySelector(".vtime").textContent = fmtDuration(pl.currentTime > 0 && !pl.ended ? pl.currentTime : dur);
  el.querySelector(".speed").textContent = pl.playbackRate + "×";
}
async function toggleVoice(id) {
  const m = S.msgs.find((x) => x.id === id);
  if (!m || !m.p.m || !m.p.m.id) return;
  let pl = players.get(id);
  for (const [oid, o] of players) if (oid !== id && !o.paused) { o.pause(); updateVoiceUI(oid); }
  if (!pl) {
    pl = new Audio();
    pl.preload = "auto";
    players.set(id, pl);
    ["timeupdate", "play", "pause", "ended", "ratechange"].forEach((ev) => pl.addEventListener(ev, () => updateVoiceUI(id)));
    pl.addEventListener("ended", () => { pl.currentTime = 0; updateVoiceUI(id); });
    try { pl.src = await getMediaUrl(mctx(), m.p.m); } catch { toast("Couldn't load the voice message"); return; }
  }
  if (pl.paused) pl.play().catch(() => toast("Tap again to play")); else pl.pause();
}

// ---------------------------------------------------------------- gestures on messages
let press = null, suppressClick = false;
box.addEventListener("pointerdown", (e) => {
  const row = e.target.closest(".row:not(.activity), .sys");
  if (!row || e.button > 0) return;
  press = { x: e.clientX, y: e.clientY, row, id: row.dataset.id, swiping: false, dx: 0, long: false };
  press.timer = setTimeout(() => {
    if (!press || press.swiping) return;
    press.long = true;
    suppressClick = true;
    if (navigator.vibrate) navigator.vibrate(15);
    openMessageMenu(press.id);
  }, 450);
});
box.addEventListener("pointermove", (e) => {
  if (!press) return;
  const dx = e.clientX - press.x, dy = e.clientY - press.y;
  if (!press.swiping && (Math.abs(dy) > 10 || Math.abs(dx) > 10)) clearTimeout(press.timer);
  if (!press.swiping && dx > 14 && Math.abs(dx) > Math.abs(dy) * 1.5 && press.row.classList.contains("row")) press.swiping = true;
  if (press.swiping) {
    press.dx = Math.max(0, Math.min(90, dx));
    press.row.style.transform = `translateX(${press.dx}px)`;
    const ic = press.row.querySelector(".swipe-icon");
    if (ic) { const k = Math.min(1, press.dx / 60); ic.style.opacity = k; ic.style.transform = `translateY(-50%) scale(${0.5 + k / 2})`; }
  }
});
function endPress() {
  if (!press) return;
  clearTimeout(press.timer);
  if (press.swiping) {
    suppressClick = true;
    const row = press.row;
    row.style.transition = "transform .18s ease";
    row.style.transform = "";
    const ic = row.querySelector(".swipe-icon");
    if (ic) { ic.style.opacity = 0; }
    setTimeout(() => { row.style.transition = ""; }, 200);
    if (press.dx > 58) { const m = findMsg(press.id); if (m) { if (navigator.vibrate) navigator.vibrate(10); startReply(m); } }
  }
  press = null;
  setTimeout(() => (suppressClick = false), 50);
}
box.addEventListener("pointerup", endPress);
box.addEventListener("pointercancel", endPress);
box.addEventListener("contextmenu", (e) => {
  const row = e.target.closest(".row:not(.activity)");
  if (!row) return;
  e.preventDefault();
  if (!press || !press.long) openMessageMenu(row.dataset.id);
});
box.addEventListener("click", (e) => {
  if (suppressClick) return;
  const t = e.target;
  const q = t.closest("[data-jump]"); if (q) return jumpTo(q.dataset.jump);
  const pb = t.closest("[data-play]"); if (pb) return toggleVoice(pb.dataset.play);
  const sp = t.closest("[data-speed]");
  if (sp) {
    const pl = players.get(sp.dataset.speed);
    if (pl) { pl.playbackRate = pl.playbackRate === 1 ? 1.5 : pl.playbackRate === 1.5 ? 2 : 1; }
    else toggleVoice(sp.dataset.speed);
    return;
  }
  const sk = t.closest("[data-seek]");
  if (sk) {
    const pl = players.get(sk.dataset.seek);
    const m = findMsg(sk.dataset.seek);
    if (pl && m) { const rect = sk.getBoundingClientRect(); pl.currentTime = ((e.clientX - rect.left) / rect.width) * ((m.p.m && m.p.m.dur) || pl.duration || 0); updateVoiceUI(m.id); }
    else toggleVoice(sk.dataset.seek);
    return;
  }
  const ph = t.closest("[data-photo]"); if (ph) { const m = findMsg(ph.dataset.photo); if (m && m.uploading == null) openViewer(m); return; }
  const st = t.closest("[data-sticker]"); if (st) return openMessageMenu(st.dataset.sticker);
  const rx = t.closest("[data-reacts]"); if (rx) return openMessageMenu(rx.dataset.reacts);
});
box.addEventListener("scroll", () => {
  updateToBottom();
  if (box.scrollTop < 60 && S.hasOlder && !S.loadingOlder) {
    S.loadingOlder = true;
    S.keepFromBottom = box.scrollHeight - box.scrollTop;
    S.limit += 150;
    subscribeMessages();
    setTimeout(() => (S.loadingOlder = false), 1200);
  }
});
function updateToBottom() { $("to-bottom").hidden = nearBottom(300); }
$("to-bottom").addEventListener("click", () => scrollToBottom(true));
function findMsg(id) { return S.msgs.find((m) => m.id === id) || (allCache || []).find((m) => m.id === id) || S.uploads.get(id); }

async function jumpTo(id) {
  if (!S.msgs.some((m) => m.id === id)) {
    const all = await loadAllMessages();
    const idx = all.findIndex((m) => m.id === id);
    if (idx < 0) return toast("That message is no longer available");
    S.limit = Math.max(S.limit, all.length - idx + 20);
    S.pendingJump = id;
    subscribeMessages();
    return;
  }
  const el = document.querySelector(`#list [data-id="${id}"]`);
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
}

// ---------------------------------------------------------------- overlays
function overlay(onClose) {
  const o = h("div", { class: "overlay" });
  const bd = h("div", { class: "backdrop" });
  o.append(bd);
  $("overlays").append(o);
  const close = () => { if (o.isConnected) { o.remove(); onClose && onClose(); } };
  bd.addEventListener("click", close);
  return { o, close };
}
function openSheet(title, onClose) {
  const { o, close } = overlay(onClose);
  const sheet = h("div", { class: "sheet" });
  const closeBtn = h("button", { type: "button", class: "icon-btn", html: icon("close"), "aria-label": "Close" });
  sheet.append(h("div", { class: "sheet-head" }, h("h3", { text: title }), closeBtn));
  const body = h("div", { class: "sheet-body" });
  sheet.append(body);
  o.append(sheet);
  closeBtn.addEventListener("click", close);
  return { body, close, o };
}
const pages = [];
function openPage(title, opts = {}) {
  const { o, close } = overlay(opts.onClose);
  o.querySelector(".backdrop").remove();
  const page = h("div", { class: "page" });
  const back = h("button", { type: "button", class: "icon-btn", html: icon("back"), "aria-label": "Back" });
  const head = h("div", { class: "page-head" }, back);
  if (opts.search) head.append(opts.search); else head.append(h("h2", { text: title }));
  if (opts.right) head.append(opts.right);
  const body = h("div", { class: "page-body" });
  page.append(head, body);
  o.append(page);
  const entry = { close: () => { close(); const i = pages.indexOf(entry); if (i >= 0) pages.splice(i, 1); } };
  pages.push(entry);
  back.addEventListener("click", entry.close);
  return { body, close: entry.close, page };
}
function closeAllPages() { while (pages.length) pages[pages.length - 1].close(); }
function confirmSheet(title, text, okLabel, danger) {
  return new Promise((resolve) => {
    let ok = false;
    const { body, close } = openSheet(title, () => resolve(ok));
    body.append(h("p", { class: "hint", style: "font-size:15px", text }));
    const row = h("div", { class: "maker-row", style: "margin-top:16px" });
    const no = h("button", { type: "button", class: "secondary", style: "flex:1", text: "Cancel" });
    const yes = h("button", { type: "button", class: "primary", style: "flex:1" + (danger ? ";background:#dc2626" : ""), text: okLabel });
    no.onclick = close;
    yes.onclick = () => { ok = true; close(); };
    row.append(no, yes);
    body.append(row);
  });
}
function promptSheet(title, label, value = "", opts = {}) {
  return new Promise((resolve) => {
    let out = null;
    const { body, close } = openSheet(title, () => resolve(out));
    const input = h("input", { type: opts.type || "text", value, maxlength: opts.max || 140, dir: "auto", placeholder: opts.placeholder || "" });
    body.append(h("label", {}, label, input));
    if (opts.note) body.append(h("p", { class: "hint", style: "margin-top:8px", text: opts.note }));
    const save = h("button", { type: "button", class: "primary", style: "width:100%;margin-top:14px", text: opts.ok || "Save" });
    save.onclick = () => { out = input.value; close(); };
    body.append(save);
    setTimeout(() => input.focus(), 50);
  });
}

// ---------------------------------------------------------------- long-press menu
function openMessageMenu(id) {
  const m = findMsg(id);
  if (!m || m.uploading != null || m.p.locked) return;
  const mine = m.from === S.myId;
  const { o, close } = overlay();
  const ctx = h("div", { class: "ctx" });
  if (m.p.type !== "call") {
    const bar = h("div", { class: "react-bar" });
    const myR = m.rx[S.myId];
    REACTIONS.forEach((e) => bar.append(h("button", { type: "button", class: myR === e ? "on" : "", text: e, onclick: () => { close(); react(m, e); } })));
    bar.append(h("button", { type: "button", class: "plus", text: "+", "aria-label": "More reactions", onclick: async () => {
      close();
      const e = await promptSheet("React with any emoji", "Type or pick an emoji from your keyboard", "", { max: 8, ok: "React" });
      if (e && e.trim()) react(m, [...e.trim()].slice(0, 4).join(""));
    } }));
    ctx.append(bar);
  }
  const src = document.querySelector(`#list [data-id="${id}"]`);
  if (src) {
    const pv = h("div", { class: "ctx-preview" });
    const clone = src.cloneNode(true);
    clone.style.transform = "";
    pv.append(clone);
    pv.style.alignSelf = mine ? "flex-end" : "flex-start";
    ctx.append(pv);
  }
  const menu = h("div", { class: "menu" });
  const item = (label, ic, fn, cls) => menu.append(h("button", { type: "button", class: cls || "", onclick: () => { close(); fn(); } }, h("span", { text: label }), h("span", { html: icon(ic) })));
  if (m.p.type !== "call") item("Reply", "reply", () => startReply(m));
  if ((m.p.type === "text" || m.p.type === "photo") && m.p.t) item("Copy", "copy", () => { navigator.clipboard && navigator.clipboard.writeText(m.p.t); toast("Copied"); });
  if (mine && m.p.type === "text" && canEdit(m)) item("Edit", "edit", () => startEdit(m));
  item(isStarred(m.id) ? "Unstar" : "Star", isStarred(m.id) ? "starOutline" : "star", () => toggleStar(m));
  if (m.p.type === "photo") item("Save to Photos", "download", () => savePhoto(m));
  if (m.p.type === "sticker" && m.p.m) item(isFavSticker(m.p.m) ? "Remove from favorites" : "Add to favorite stickers", "sticker", () => toggleFavSticker(m.p.m));
  ctx.append(menu);
  o.append(ctx);
  ctx.addEventListener("click", (e) => { if (e.target === ctx) close(); });
}
function canEdit(m) { return Date.now() - tsMs(m.createdAt) < CONFIG.EDIT_MINUTES * 60000 && !m.pending; }

async function react(m, e) {
  const ref = F.doc(db, "rooms", S.room, "messages", m.id);
  try {
    if (m.rx[S.myId] === e) await F.updateDoc(ref, { ["rx." + S.myId]: F.deleteField() });
    else await F.updateDoc(ref, { ["rx." + S.myId]: await lockStr(S.key, { e }) });
    recordStreak();
  } catch (err) { console.error(err); toast("Couldn't react: " + (err.code || err.message)); }
}

// ---------------------------------------------------------------- reply & edit
function setContextBar(title, body, onClose) {
  $("context-bar").hidden = false;
  $("context-bar").querySelector(".context-title").textContent = title;
  $("context-bar").querySelector(".context-body").textContent = body;
  S.onContextClose = onClose;
}
function clearContext() {
  $("context-bar").hidden = true;
  if (S.editing) { $("text").value = ""; autosize(); }
  S.reply = null; S.editing = null;
}
$("context-close").addEventListener("click", clearContext);
function startReply(m) {
  S.editing = null;
  S.reply = { id: m.id, from: m.from, k: m.p.type, s: msgSnippet(m.p).slice(0, 90), th: m.p.type === "photo" ? m.p.m && m.p.m.thumb : null };
  setContextBar(m.from === S.myId ? "Replying to yourself" : "Replying to " + friendName(), S.reply.s);
  $("text").focus();
}
function startEdit(m) {
  S.reply = null;
  S.editing = m;
  setContextBar("Edit message", m.p.t);
  $("text").value = m.p.t;
  autosize();
  $("text").focus();
}

// ---------------------------------------------------------------- composer
const textEl = $("text");
function autosize() {
  textEl.style.height = "auto";
  textEl.style.height = Math.min(textEl.scrollHeight, 140) + "px";
  const has = textEl.value.trim() !== "";
  $("send").hidden = !has && !S.editing;
  $("mic").hidden = has || !!S.editing;
  $("send").innerHTML = icon(S.editing ? "check" : "send");
}
let typingTimer;
textEl.addEventListener("input", () => {
  autosize();
  if (textEl.value.trim()) {
    setMyState("typing");
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => setMyState("online"), 4000);
  } else setMyState("online");
});
textEl.addEventListener("focus", () => { $("sticker-panel").hidden = true; });
textEl.addEventListener("keydown", (e) => {
  if (finePointer && e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("composer").requestSubmit(); }
});
$("send").addEventListener("pointerdown", (e) => e.preventDefault());
autosize();

async function sendPayload(p) {
  const ref = F.doc(F.collection(db, "rooms", S.room, "messages"));
  const { c, iv } = await lock(S.key, p);
  decoded.set(ref.id, { c, p });
  const write = F.setDoc(ref, { c, iv, uid, from: S.myId, createdAt: F.serverTimestamp() });
  afterSend();
  await write;
  return ref.id;
}
function afterSend() {
  recordStreak();
  notifyFriend("m");
  scrollToBottom();
}

$("composer").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = textEl.value.trim();
  if (S.editing) {
    const m = S.editing;
    if (!text) return;
    if (!canEdit(m)) { toast(`Too late — messages can only be edited for ${CONFIG.EDIT_MINUTES} minutes`); clearContext(); return; }
    const p = { ...m.p, t: text };
    S.editing = null;
    clearContext();
    textEl.value = ""; autosize();
    try {
      const { c, iv } = await lock(S.key, p);
      await F.updateDoc(F.doc(db, "rooms", S.room, "messages", m.id), { c, iv, editedAt: F.serverTimestamp() });
    } catch (err) { console.error(err); toast("Couldn't edit: " + (err.code || err.message)); }
    return;
  }
  if (!text) return;
  const p = { type: "text", t: text.slice(0, 4000), n: S.name };
  if (S.reply) p.reply = S.reply;
  textEl.value = ""; autosize();
  clearContext();
  setMyState("online");
  clearTimeout(typingTimer);
  textEl.focus();
  try { await sendPayload(p); } catch (err) { console.error(err); toast("Message not sent: " + (err.code || err.message)); }
});

// ---------------------------------------------------------------- photos
$("photo-btn").addEventListener("click", () => $("photo-input").click());
$("photo-input").addEventListener("change", (e) => {
  const files = [...e.target.files].filter((f) => f.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp|gif)$/i.test(f.name)).slice(0, 10);
  e.target.value = "";
  if (files.length) openPhotoPreview(files);
  else if (e.target.files.length) toast("Only photos can be sent");
});
function openPhotoPreview(files) {
  const { body, close } = openSheet(files.length > 1 ? `Send ${files.length} photos` : "Send photo");
  const strip = h("div", { class: "preview-strip" });
  const urls = files.map((f) => URL.createObjectURL(f));
  urls.forEach((u) => strip.append(h("img", { src: u, alt: "" })));
  const cap = h("input", { type: "text", placeholder: "Add a caption…", dir: "auto", maxlength: 1000 });
  const send = h("button", { type: "button", class: "round-btn", html: icon("send"), "aria-label": "Send" });
  body.append(strip, h("div", { class: "send-row" }, cap, send));
  if (S.reply) body.append(h("p", { class: "hint", style: "margin-top:8px", text: "↩︎ Replying to: " + S.reply.s }));
  cap.setAttribute("enterkeyhint", "send");
  cap.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); send.click(); } });
  send.onclick = () => {
    const caption = cap.value.trim();
    const reply = S.reply;
    clearContext();
    close();
    urls.forEach((u) => setTimeout(() => URL.revokeObjectURL(u), 60000));
    (async () => { for (let i = 0; i < files.length; i++) await sendPhoto(files[i], i === 0 ? caption : "", i === 0 ? reply : null); })();
  };
}
async function sendPhoto(file, caption, reply) {
  const ref = F.doc(F.collection(db, "rooms", S.room, "messages"));
  let img;
  try { img = await compressImage(file); } catch (e) { console.error(e); toast("Couldn't open that photo"); return; }
  const localUrl = URL.createObjectURL(img.blob);
  const temp = { id: ref.id, from: S.myId, createdAt: new Date(), rx: {}, uploading: 0, p: { type: "photo", t: caption, reply, m: { w: img.w, h: img.h, thumb: img.thumb, localUrl } } };
  S.uploads.set(ref.id, temp);
  render(); scrollToBottom();
  try {
    const mref = await uploadMedia(mctx(), img.blob);
    rememberLocalUrl(mref.id, img.blob);
    const p = { type: "photo", n: S.name, m: { ...mref, w: img.w, h: img.h, thumb: img.thumb } };
    if (caption) p.t = caption;
    if (reply) p.reply = reply;
    const { c, iv } = await lock(S.key, p);
    decoded.set(ref.id, { c, p });
    await F.setDoc(ref, { c, iv, uid, from: S.myId, createdAt: F.serverTimestamp() });
    afterSend();
  } catch (e) { console.error(e); toast("Photo not sent: " + (e.code || e.message)); }
  S.uploads.delete(ref.id);
  rowCache.delete(ref.id);
  render();
}

// ---------------------------------------------------------------- voice notes (no time limit)
let recorder = null, recTimer = null;
$("mic").addEventListener("click", startRecording);
async function startRecording() {
  if (!VoiceRecorder.supported()) return toast("Voice notes aren't supported on this browser");
  recorder = new VoiceRecorder();
  const wave = $("rec-wave");
  wave.replaceChildren();
  try {
    await recorder.start((lvl) => {
      wave.append(h("i", { style: `height:${Math.round(3 + lvl * 28)}px` }));
      if (wave.childElementCount > 120) wave.firstChild.remove();
    });
  } catch (e) {
    recorder = null;
    toast(e.name === "NotAllowedError" ? "Please allow the microphone to record voice notes" : "Couldn't start recording");
    return;
  }
  $("composer").hidden = true;
  $("sticker-panel").hidden = true;
  $("recorder").hidden = false;
  $("recorder").classList.remove("paused");
  $("rec-pause").innerHTML = icon("pause");
  setMyState("recording");
  recTimer = setInterval(() => { $("rec-time").textContent = fmtDuration(recorder.elapsed()); }, 250);
}
function endRecordingUI() {
  clearInterval(recTimer);
  $("recorder").hidden = true;
  $("composer").hidden = false;
  $("rec-time").textContent = "0:00";
  setMyState("online");
}
$("rec-cancel").addEventListener("click", () => { if (recorder) recorder.cancel(); recorder = null; endRecordingUI(); });
$("rec-pause").addEventListener("click", () => {
  if (!recorder) return;
  if (recorder.paused) { recorder.resume(); $("rec-pause").innerHTML = icon("pause"); $("recorder").classList.remove("paused"); setMyState("recording"); }
  else { recorder.pause(); $("rec-pause").innerHTML = icon("mic"); $("recorder").classList.add("paused"); setMyState("online"); }
});
$("rec-send").addEventListener("click", async () => {
  if (!recorder) return;
  const r = recorder;
  recorder = null;
  const { blob, duration, wave } = await r.stop();
  endRecordingUI();
  if (duration < 0.6 || !blob.size) return toast("Too short — hold on a bit longer");
  const reply = S.reply;
  clearContext();
  const ref = F.doc(F.collection(db, "rooms", S.room, "messages"));
  const temp = { id: ref.id, from: S.myId, createdAt: new Date(), rx: {}, uploading: 0, p: { type: "voice", reply, m: { dur: duration, wave } } };
  S.uploads.set(ref.id, temp);
  render(); scrollToBottom();
  try {
    const mref = await uploadMedia(mctx(), blob);
    rememberLocalUrl(mref.id, blob);
    const p = { type: "voice", n: S.name, m: { ...mref, dur: Math.round(duration * 10) / 10, wave } };
    if (reply) p.reply = reply;
    const { c, iv } = await lock(S.key, p);
    decoded.set(ref.id, { c, p });
    await F.setDoc(ref, { c, iv, uid, from: S.myId, createdAt: F.serverTimestamp() });
    afterSend();
  } catch (e) { console.error(e); toast("Voice message not sent: " + (e.code || e.message)); }
  S.uploads.delete(ref.id);
  rowCache.delete(ref.id);
  render();
});

// ---------------------------------------------------------------- stickers
let stickerTab = "fav";
$("sticker-btn").addEventListener("click", () => {
  const p = $("sticker-panel");
  p.hidden = !p.hidden;
  if (!p.hidden) { textEl.blur(); renderStickerPanel(); }
});
$("sticker-panel").querySelector(".tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tab === "new") return createSticker();
  stickerTab = b.dataset.tab;
  renderStickerPanel();
});
function recentStickers() {
  const seen = new Set(), out = [];
  for (const m of [...S.msgs].reverse()) {
    if (m.p.type === "sticker" && m.p.m && m.p.m.id && !seen.has(m.p.m.id)) { seen.add(m.p.m.id); out.push(m.p.m); }
    if (out.length >= 32) break;
  }
  return out;
}
function stickerButton(ref, onTap, onLong) {
  const b = h("button", { type: "button", class: "st" });
  const img = h("img", { alt: "Sticker" });
  b.append(img);
  getMediaUrl(mctx(), ref).then((u) => (img.src = u)).catch(() => {});
  let t;
  b.addEventListener("pointerdown", () => { t = setTimeout(() => { t = null; onLong && onLong(); }, 500); });
  b.addEventListener("pointerup", () => { if (t) { clearTimeout(t); onTap(); } });
  b.addEventListener("pointerleave", () => clearTimeout(t));
  b.addEventListener("contextmenu", (e) => e.preventDefault());
  return b;
}
function renderStickerPanel() {
  const panel = $("sticker-panel");
  panel.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === stickerTab));
  const grid = $("sticker-grid");
  grid.replaceChildren();
  if (stickerTab === "import") return renderImportTab(grid);
  const list = stickerTab === "fav" ? S.priv.fav : recentStickers();
  if (!list.length) {
    grid.append(h("div", { class: "note", text: stickerTab === "fav"
      ? "No favorite stickers yet. Tap ➕ Create to make one from a photo, or long-press any sticker in the chat → Add to favorites."
      : "Stickers you and your friend send will appear here." }));
    return;
  }
  list.forEach((ref) => grid.append(stickerButton(ref, () => sendSticker(ref), async () => {
    if (await confirmSheet(isFavSticker(ref) ? "Remove sticker?" : "Add sticker?", isFavSticker(ref) ? "Remove this sticker from your favorites?" : "Add this sticker to your favorites?", isFavSticker(ref) ? "Remove" : "Add", isFavSticker(ref))) toggleFavSticker(ref);
  })));
}
async function sendSticker(ref) {
  const p = { type: "sticker", n: S.name, m: { id: ref.id, n: ref.n, size: ref.size, mime: ref.mime } };
  if (S.reply) p.reply = S.reply;
  clearContext();
  try { await sendPayload(p); } catch (e) { toast("Sticker not sent"); }
}
function createSticker() {
  const input = h("input", { type: "file", accept: "image/*" });
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    const res = await makeSticker(file, { openSheet });
    if (!res) return;
    $("sticker-panel").hidden = true;
    await sendStickerBlob(res.blob, res.fav);
  };
  input.click();
}

// Upload a finished sticker image and send it (optionally also saving it to favorites)
async function sendStickerBlob(blob, fav) {
  const ref = F.doc(F.collection(db, "rooms", S.room, "messages"));
  const localUrl = URL.createObjectURL(blob);
  const reply = S.reply;
  clearContext();
  S.uploads.set(ref.id, { id: ref.id, from: S.myId, createdAt: new Date(), rx: {}, uploading: 0, p: { type: "sticker", m: { localUrl } } });
  render(); scrollToBottom();
  try {
    const mref = await uploadMedia(mctx(), blob);
    rememberLocalUrl(mref.id, blob);
    const p = { type: "sticker", n: S.name, m: mref };
    if (reply) p.reply = reply;
    const { c, iv } = await lock(S.key, p);
    decoded.set(ref.id, { c, p });
    await F.setDoc(ref, { c, iv, uid, from: S.myId, createdAt: F.serverTimestamp() });
    afterSend();
    if (fav && !isFavSticker(mref)) { S.priv.fav = [mref, ...S.priv.fav].slice(0, 500); await savePrivate(); }
  } catch (e) { console.error(e); toast("Sticker not sent: " + (e.code || e.message)); }
  S.uploads.delete(ref.id);
  rowCache.delete(ref.id);
  render();
}

// ---------- importing stickers (from WhatsApp, sticker apps, sticker packs, copy & paste)
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const sc = document.createElement("script");
    sc.src = src; sc.onload = resolve; sc.onerror = () => reject(new Error("Couldn't load " + src));
    document.head.append(sc);
  });
}
async function unzipStickers(file) {
  if (!window.JSZip) await loadScript("https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js");
  const zip = await window.JSZip.loadAsync(file);
  const out = [];
  for (const [name, entry] of Object.entries(zip.files)) {
    const low = name.toLowerCase();
    if (entry.dir || low.split("/").pop().startsWith("tray") || !/\.(webp|png|gif)$/.test(low)) continue;
    const blob = await entry.async("blob");
    const type = low.endsWith(".png") ? "image/png" : low.endsWith(".gif") ? "image/gif" : "image/webp";
    out.push(new File([blob], name.split("/").pop(), { type }));
  }
  return out;
}
const isStickerFile = (f) => /^image\//.test(f.type) || /\.(webp|png|gif|jpe?g|heic)$/i.test(f.name || "");
// WhatsApp stickers are 512x512 WebP (some animated). Small WebP/PNG/GIF files are kept exactly
// as they are (so animated stickers stay animated); anything else is fitted into a 512x512 square.
async function prepareSticker(file) {
  const type = file.type || (/\.webp$/i.test(file.name) ? "image/webp" : /\.png$/i.test(file.name) ? "image/png" : /\.gif$/i.test(file.name) ? "image/gif" : "");
  if (/^image\/(webp|png|gif)$/.test(type) && file.size <= 700000) return new Blob([await file.arrayBuffer()], { type });
  const bmp = await loadBitmap(file);
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const k = Math.min(512 / bmp.width, 512 / bmp.height);
  const w = bmp.width * k, hh = bmp.height * k;
  c.getContext("2d").drawImage(bmp, (512 - w) / 2, (512 - hh) / 2, w, hh);
  const webp = await new Promise((r) => c.toBlob(r, "image/webp", 0.9));
  if (webp && webp.type === "image/webp") return webp;
  return new Promise((r) => c.toBlob(r, "image/png"));
}
async function importStickerFiles(files) {
  let images = [];
  for (const f of files) {
    try {
      if (/\.(wastickers|zip)$/i.test(f.name || "") || /zip/.test(f.type)) images.push(...(await unzipStickers(f)));
      else if (isStickerFile(f)) images.push(f);
    } catch (e) { console.warn(e); toast("Couldn't open " + (f.name || "that file")); }
  }
  images = images.slice(0, 120);
  if (!images.length) return toast("No stickers found in that file");
  let ok = 0;
  for (const img of images) {
    toast(`Adding stickers… ${ok + 1} of ${images.length}`, 60000);
    try {
      const blob = await prepareSticker(img);
      const ref = await uploadMedia(mctx(), blob);
      rememberLocalUrl(ref.id, blob);
      if (!isFavSticker(ref)) S.priv.fav = [ref, ...S.priv.fav];
      ok++;
    } catch (e) { console.warn(e); }
  }
  S.priv.fav = S.priv.fav.slice(0, 500);
  await savePrivate();
  toast(`⭐ ${ok} sticker${ok === 1 ? "" : "s"} added to your saved stickers`);
  stickerTab = "fav";
  if (!$("sticker-panel").hidden) renderStickerPanel();
}
function pickStickerFiles() {
  const input = h("input", { type: "file", accept: "image/*,.webp,.png,.gif,.wastickers,.zip", multiple: true });
  input.onchange = () => { if (input.files.length) importStickerFiles([...input.files]); };
  input.click();
}
function renderImportTab(grid) {
  grid.append(h("div", { class: "note", style: "text-align:left;font-size:13.5px" },
    h("button", { type: "button", class: "primary", style: "width:100%;margin-bottom:12px", text: "📥 Choose stickers to import", onclick: pickStickerFiles }),
    h("b", { text: "Android: " }),
    "open the Files app → Android → media → com.whatsapp → WhatsApp → Media → WhatsApp Stickers, and pick the ones you want (you can select many).",
    h("br"), h("br"),
    h("b", { text: "iPhone: " }),
    "WhatsApp doesn't let iPhones save stickers as files. Instead: copy a sticker in any app that allows Copy and paste it into the message box here, or save stickers from WhatsApp Web on a computer (right-click → Save image) and send them to your phone.",
    h("br"), h("br"),
    h("b", { text: "Sticker packs: " }),
    ".wastickers and .zip packs from sticker apps work too. Animated stickers stay animated."));
}
// Paste an image into the message box → sticker or photo
async function onPasteImage(file) {
  const { body, close } = openSheet("Pasted image");
  const url = URL.createObjectURL(file);
  body.append(h("div", { style: "display:flex;justify-content:center;padding:6px 0 14px" }, h("img", { src: url, alt: "", style: "max-width:200px;max-height:200px;object-fit:contain" })));
  const btn = (label, cls, fn) => h("button", { type: "button", class: cls, style: "width:100%;margin-top:8px", text: label, onclick: async () => { close(); await fn(); URL.revokeObjectURL(url); } });
  body.append(
    btn("Send as sticker", "primary", async () => sendStickerBlob(await prepareSticker(file), false)),
    btn("⭐ Save to my stickers", "secondary", () => importStickerFiles([file])),
    btn("Send as photo", "secondary", () => sendPhoto(file, "", (() => { const r = S.reply; clearContext(); return r; })())));
}
textEl.addEventListener("paste", (e) => {
  const items = [...((e.clipboardData && e.clipboardData.items) || [])];
  const it = items.find((i) => i.kind === "file" && i.type.startsWith("image/"));
  if (!it) return;
  e.preventDefault();
  const f = it.getAsFile();
  if (f) onPasteImage(f);
});

// ---------------------------------------------------------------- streak
const dkey = (d) => "d" + d.replace(/-/g, "");
const mkey = (d) => "m" + d.slice(0, 7).replace(/-/g, "");
function metaRef() { return F.doc(db, "rooms", S.room, "meta", "streak"); }
function subscribeMeta() {
  S.unsubs.push(F.onSnapshot(metaRef(), async (snap) => {
    if (!snap.exists()) {
      const today = dayStr();
      try { await F.setDoc(metaRef(), { start: CONFIG.STREAK_START || today, tracking: today, days: {}, restored: [], used: {} }); } catch (e) { console.warn(e); }
      return;
    }
    S.meta = snap.data();
    renderStreak();
  }));
}
function streakMembers() {
  const f = friend();
  return f ? [S.myId, f.id] : [S.myId];
}
function streakState() {
  if (!S.meta) return null;
  const m = S.meta;
  const days = {};
  for (const [k, v] of Object.entries(m.days || {})) days[k.slice(1, 5) + "-" + k.slice(5, 7) + "-" + k.slice(7, 9)] = v;
  const used = {};
  for (const [k, v] of Object.entries(m.used || {})) used[k.slice(1, 5) + "-" + k.slice(5, 7)] = v;
  const start = m.start && m.start > CONFIG.STREAK_START ? m.start : CONFIG.STREAK_START;
  return computeStreak({ start, tracking: m.tracking, days, restored: m.restored || [], used }, dayStr(), streakMembers());
}
let resetting = false;
function renderStreak() {
  const st = streakState();
  const chip = $("streak-chip");
  const banner = $("streak-banner");
  if (!st) { chip.hidden = true; return; }
  chip.hidden = false;
  if (st.mustReset && !resetting) {
    resetting = true;
    F.updateDoc(metaRef(), { start: st.resetStart }).then(() => toast("💔 Streak reset — not enough restores left this month")).catch(() => {}).finally(() => (resetting = false));
  }
  chip.className = "streak-chip" + (st.missed.length ? " broken" : st.todayDone ? "" : " pending");
  chip.textContent = (st.missed.length ? "💔 " : "🔥 ") + st.total + (!st.missed.length && !st.todayDone ? " ⏳" : "");
  if (st.canRestore) {
    banner.hidden = false;
    banner.replaceChildren(
      h("span", { text: `🔥 Streak in danger! You missed ${st.missed.length} day${st.missed.length > 1 ? "s" : ""}.` }),
      h("button", { type: "button", text: `Restore (${st.left} left)`, onclick: restoreStreak }));
  } else banner.hidden = true;
}
async function restoreStreak() {
  const st = streakState();
  if (!st || !st.canRestore) return;
  const ok = await confirmSheet("Restore streak?",
    `This uses ${st.missed.length} of your ${st.left} restore${st.left > 1 ? "s" : ""} left this month (${RESTORES_PER_MONTH} per month). Your streak will continue as if you hadn't missed a day.`, "Restore 🔥");
  if (!ok) return;
  try {
    await F.updateDoc(metaRef(), { restored: F.arrayUnion(...st.missed), ["used." + mkey(dayStr())]: F.increment(st.missed.length) });
    toast("🔥 Streak restored!");
  } catch (e) { toast("Couldn't restore: " + (e.code || e.message)); }
}
function recordStreak() {
  const today = dayStr();
  const who = (S.meta && S.meta.days && S.meta.days[dkey(today)]) || [];
  if (!S.meta || who.includes(S.myId)) return;
  F.updateDoc(metaRef(), { ["days." + dkey(today)]: F.arrayUnion(S.myId) }).catch((e) => console.warn(e));
}
$("streak-chip").addEventListener("click", () => openStreakPage());

// ---------------------------------------------------------------- info page (⋮)
$("menu-btn").addEventListener("click", openInfo);
function infoItem(ic, label, sub, val, onclick, cls) {
  return h("button", { type: "button", class: "item " + (cls || ""), onclick },
    h("span", { html: icon(ic) }),
    h("span", { class: "grow" }, label, sub ? h("span", { class: "sub", text: sub }) : null),
    val != null ? h("span", { class: "val", text: val }) : null);
}
function openInfo() {
  const { body, close } = openPage("Contact info");
  const draw = async () => {
    const f = friend();
    const name = friendName();
    body.replaceChildren();
    body.append(h("div", { class: "profile" },
      h("div", { class: "avatar", text: (name[0] || "?").toUpperCase() }),
      h("div", { class: "pname", dir: "auto", text: name }),
      h("div", { class: "psub", text: !f ? "Hasn't joined yet" : friendOnline() ? "online" : lastSeenLabel(f.lastSeen || f.at) }),
      f && f.about ? h("div", { class: "pabout", dir: "auto", text: f.about }) : null));
    body.append(h("div", { class: "actions" },
      h("button", { type: "button", html: icon("phone") + "Audio", onclick: () => { close(); startCall(); } }),
      h("button", { type: "button", html: icon("search") + "Search", onclick: () => openSearch() })));
    const st = streakState();
    if (st) {
      body.append(h("div", { class: "card" }, infoItem("fire", "Streak 🔥", `${st.total} days`,
        st.missed.length ? "💔" : st.todayDone ? "✅" : "⏳", () => openStreakPage())));
    }
    const card = h("div", { class: "card" });
    const counts = h("span");
    card.append(
      infoItem("image", "Media", "Photos and voice messages", "…", () => openMedia()),
      infoItem("star", "Starred", "Starred messages and favorite stickers", String(S.priv.starred.length + S.priv.fav.length), () => openStarred()));
    body.append(card);
    loadAllMessages().then((all) => {
      const n = all.filter((m) => m.p.type === "photo" || m.p.type === "voice").length;
      const v = card.querySelector(".item .val");
      if (v) v.textContent = String(n);
    }).catch(() => {});
    const autosaveLabels = { default: "Default (Off)", always: "Always", never: "Never" };
    const notifOn = await pushEnabled();
    body.append(h("div", { class: "card" },
      infoItem("palette", "Chat theme", null, ({ system: "System", light: "Light", dark: "Dark" })[localStorage.getItem(LS("theme")) || "system"], () => openTheme(draw)),
      infoItem("wallpaper", "Chat wallpaper", null, null, () => openWallpaper()),
      infoItem("sticker", "App icon", null, window.APP_ICON === "moon" ? "🌙 Moon" : "☀️ Sun", () => openAppIcon()),
      infoItem("download", "Save to Photos", isIOS ? "On iPhone, use the Save button on each photo" : "For photos you receive", autosaveLabels[localStorage.getItem(LS("autosave")) || "default"], () => openAutosave(draw)),
      infoItem("bell", "Notifications", "“New message” only — no name, no text", notifOn ? "On" : "Off", async () => { await togglePush(); draw(); }),
      infoItem("share", "Export chat", "Save the whole conversation as a .txt file", null, () => exportChat())));
    body.append(h("div", { class: "card" },
      infoItem("user", "My about", loadJSON(LS("about"), "") || "Add a short line your friend can see", null, async () => {
        const v = await promptSheet("My about", "What your friend sees on your info page", loadJSON(LS("about"), ""), { max: 140 });
        if (v != null) { saveJSON(LS("about"), v.trim()); profileWritten = false; await writePresence(); draw(); }
      }),
      infoItem("lock", "Encryption", "Messages, photos, voice and calls are end-to-end encrypted. Tap to learn more.", null, () => {
        const { body: b } = openSheet("End-to-end encryption");
        b.append(h("p", { class: "hint", style: "font-size:15px", text: "Every message, photo, sticker and voice note is locked on your phone with your secret code before it is sent. Firebase, Google, GitHub and Cloudflare only ever see scrambled data. Calls go directly between your phones and are encrypted too. Only phones that know the exact secret code can read this chat." }));
      }),
      infoItem("logout", "Leave chat on this phone", "Your messages stay safe — join again with the same name and code", null, async () => {
        if (!(await confirmSheet("Leave chat?", "You can come back any time by typing the same name and secret code.", "Leave", true))) return;
        S.myState = "away"; await writePresence({ lastSeen: F.serverTimestamp() });
        saveProfile({ name: S.name });
        location.reload();
      }, "danger")));
  };
  draw();
}

// ---------------------------------------------------------------- streak page
function openStreakPage() {
  const { body } = openPage("Streak");
  const draw = () => {
    const st = streakState();
    body.replaceChildren();
    if (!st) return body.append(h("div", { class: "empty-page", text: "Loading…" }));
    const f = friend();
    const meDone = st.todayWho.includes(S.myId), friendDone = f && st.todayWho.includes(f.id);
    body.append(h("div", { class: "card streak-card" },
      h("div", { class: "big", text: (st.missed.length ? "💔 " : "🔥 ") + st.total + (st.total === 1 ? " day" : " days") }),
      h("div", { class: "small", text: `since ${new Date(st.start + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}` }),
      h("div", { class: "small", text: `Today: you ${meDone ? "✅" : "⏳"} · ${friendName()} ${friendDone ? "✅" : "⏳"}` }),
      h("div", { class: "small", text: `Restores left this month: ${st.left} of ${RESTORES_PER_MONTH}` }),
      st.canRestore ? h("div", { class: "row-btns" }, h("button", { type: "button", class: "primary", text: `Restore streak (${st.missed.length} day${st.missed.length > 1 ? "s" : ""})`, onclick: async () => { await restoreStreak(); draw(); } })) : null));
    body.append(h("p", { class: "note-text", text: "How it works: both of you need to send at least one message (or react) every day. If a day is missed, either of you can restore it — you get 5 restores per month. If there aren't enough restores left, the streak goes back to 0." }));
  };
  draw();
}

// ---------------------------------------------------------------- media page
async function openMedia() {
  const { body } = openPage("Media");
  body.append(h("div", { class: "empty-page", html: '<div class="spinner dark" style="margin:auto"></div>' }));
  const all = await loadAllMessages();
  const photos = all.filter((m) => m.p.type === "photo" && m.p.m && m.p.m.id).reverse();
  const voices = all.filter((m) => m.p.type === "voice" && m.p.m && m.p.m.id).reverse();
  let tab = "photos";
  const draw = () => {
    body.replaceChildren();
    const seg = h("div", { class: "seg" },
      h("button", { type: "button", class: tab === "photos" ? "on" : "", text: `Photos (${photos.length})`, onclick: () => { tab = "photos"; draw(); } }),
      h("button", { type: "button", class: tab === "voice" ? "on" : "", text: `Voice (${voices.length})`, onclick: () => { tab = "voice"; draw(); } }));
    body.append(seg);
    if (tab === "photos") {
      if (!photos.length) return body.append(h("div", { class: "empty-page", text: "No photos yet." }));
      const grid = h("div", { class: "grid" });
      photos.forEach((m) => {
        const img = h("img", { alt: "", src: m.p.m.thumb || "", loading: "lazy" });
        grid.append(h("button", { type: "button", onclick: () => openViewer(m) }, img));
        getMediaUrl(mctx(), m.p.m).then((u) => (img.src = u)).catch(() => {});
      });
      body.append(grid);
    } else {
      if (!voices.length) return body.append(h("div", { class: "empty-page", text: "No voice messages yet." }));
      voices.forEach((m) => body.append(listItem(m, () => { closeAllPages(); jumpTo(m.id); })));
    }
  };
  draw();
}
function listItem(m, onclick, query) {
  const who = m.from === S.myId ? "You" : friendName();
  const text = h("div", { class: "li-text", dir: "auto" });
  const snip = msgSnippet(m.p);
  if (query) {
    const i = snip.toLowerCase().indexOf(query.toLowerCase());
    const start = Math.max(0, i - 30);
    const s = (start ? "…" : "") + snip.slice(start);
    const j = s.toLowerCase().indexOf(query.toLowerCase());
    if (j >= 0) text.append(s.slice(0, j), h("mark", { text: s.slice(j, j + query.length) }), s.slice(j + query.length));
    else text.textContent = s;
  } else text.textContent = snip;
  const thumb = m.p.type === "photo" && m.p.m && m.p.m.thumb ? h("img", { src: m.p.m.thumb, alt: "" }) : null;
  return h("button", { type: "button", class: "list-item", onclick },
    h("div", { class: "li-main" },
      h("div", { class: "li-top" }, h("b", { text: who }), h("span", { text: dayLabel(m.createdAt) + " " + timeLabel(m.createdAt) })), text), thumb);
}

// ---------------------------------------------------------------- starred page
async function openStarred() {
  const { body } = openPage("Starred");
  const all = await loadAllMessages();
  const draw = () => {
    body.replaceChildren();
    body.append(h("div", { class: "section-title", text: `Favorite stickers (${S.priv.fav.length})` }));
    if (S.priv.fav.length) {
      const g = h("div", { class: "grid stickers" });
      S.priv.fav.forEach((ref) => {
        const img = h("img", { alt: "Sticker" });
        getMediaUrl(mctx(), ref).then((u) => (img.src = u)).catch(() => {});
        g.append(h("button", { type: "button", onclick: async () => {
          if (await confirmSheet("Sticker", "Send this sticker, or remove it from favorites?", "Send")) { closeAllPages(); sendSticker(ref); }
          else if (await confirmSheet("Remove?", "Remove this sticker from your favorites?", "Remove", true)) { await toggleFavSticker(ref); draw(); }
        } }, img));
      });
      body.append(g);
    } else body.append(h("p", { class: "note-text", text: "Long-press a sticker in the chat → Add to favorite stickers." }));
    const starred = all.filter((m) => S.priv.starred.includes(m.id)).reverse();
    body.append(h("div", { class: "section-title", text: `Starred messages (${starred.length})` }));
    if (!starred.length) body.append(h("p", { class: "note-text", text: "Long-press any message → Star to save it here." }));
    starred.forEach((m) => body.append(listItem(m, () => { closeAllPages(); jumpTo(m.id); })));
  };
  draw();
}

// ---------------------------------------------------------------- search
function openSearch() {
  const input = h("input", { type: "search", placeholder: "Search messages…", dir: "auto" });
  const { body } = openPage("", { search: input });
  let all = null;
  body.append(h("div", { class: "empty-page", text: "Type to search your whole chat." }));
  loadAllMessages().then((a) => { all = a; run(); });
  const run = () => {
    const q = input.value.trim();
    body.replaceChildren();
    if (!q) return body.append(h("div", { class: "empty-page", text: "Type to search your whole chat." }));
    if (!all) return body.append(h("div", { class: "empty-page", text: "Loading…" }));
    const res = all.filter((m) => (m.p.type === "text" || m.p.type === "photo") && (m.p.t || "").toLowerCase().includes(q.toLowerCase())).reverse();
    if (!res.length) return body.append(h("div", { class: "empty-page", text: "No messages found." }));
    body.append(h("div", { class: "section-title", text: `${res.length} result${res.length > 1 ? "s" : ""}` }));
    res.slice(0, 300).forEach((m) => body.append(listItem(m, () => { closeAllPages(); jumpTo(m.id); }, q)));
  };
  input.addEventListener("input", run);
  setTimeout(() => input.focus(), 100);
}

// ---------------------------------------------------------------- theme, wallpaper, autosave
function radioPage(title, options, current, onPick, note) {
  const { body, close } = openPage(title);
  const card = h("div", { class: "card" });
  options.forEach(([val, label]) => {
    const inp = h("input", { type: "radio", name: "r", value: val });
    inp.checked = val === current;
    inp.addEventListener("change", () => { onPick(val); setTimeout(close, 150); });
    card.append(h("label", { class: "choice" }, inp, label));
  });
  body.append(card);
  if (note) body.append(h("p", { class: "note-text", text: note }));
}
function openTheme(after) {
  radioPage("Chat theme", [["system", "System default"], ["light", "Light"], ["dark", "Dark"]], localStorage.getItem(LS("theme")) || "system", (v) => {
    localStorage.setItem(LS("theme"), v); applyTheme(); after && after();
  });
}
function openAppIcon() {
  radioPage("App icon", [["sun", "☀️ Sun"], ["moon", "🌙 Moon"]], window.APP_ICON || "sun", (v) => {
    try { localStorage.setItem("chat-test:icon", v); } catch {}
    const link = location.origin + location.pathname + "?icon=" + v;
    const { body } = openSheet("Change the Home Screen icon");
    body.append(h("p", { class: "hint", style: "font-size:15px;line-height:1.5", text:
      "Phones only pick up an app's icon when it's added to the Home Screen, so: 1) delete the Chat Test icon from your Home Screen, " +
      "2) open the link below in Safari (iPhone) or Chrome (Android), 3) Add to Home Screen / Install app again, then join with the same name and secret code." }));
    body.append(h("input", { type: "text", value: link, readonly: true, style: "width:100%;margin-top:10px", onclick: (e) => e.target.select() }));
    body.append(h("button", { type: "button", class: "primary", style: "width:100%;margin-top:10px", text: "Copy link", onclick: () => { navigator.clipboard && navigator.clipboard.writeText(link); toast("Link copied"); } }));
  });
}
function openAutosave(after) {
  radioPage("Save to Photos", [["default", "Default (Off)"], ["always", "Always"], ["never", "Never"]], localStorage.getItem(LS("autosave")) || "default", (v) => {
    localStorage.setItem(LS("autosave"), v); after && after();
  }, isIOS
    ? "iPhone doesn't let web apps save photos by themselves, so this setting only works on Android. On iPhone, open a photo and tap Save (or long-press it → Save to Photos)."
    : "“Always” saves every photo your friend sends to your phone's Downloads/Gallery automatically.");
}
function openWallpaper() {
  const { body } = openPage("Chat wallpaper");
  const cur = localStorage.getItem(LS("wall")) || "default";
  const grid = h("div", { class: "swatches" });
  const pick = async (id) => { localStorage.setItem(LS("wall"), id); await applyWallpaper(); grid.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.id === id)); };
  WALLS.forEach((w) => {
    const b = h("button", { type: "button", dataset: { id: w.id }, class: cur === w.id ? "on" : "" }, h("span", { text: w.label }));
    b.style.background = w.gradient || w.color || "var(--chat-bg)";
    if (w.pattern) { b.style.backgroundImage = PATTERN; b.style.backgroundSize = "120px"; b.style.backgroundColor = w.color || "var(--chat-bg)"; }
    b.onclick = () => pick(w.id);
    grid.append(b);
  });
  const photoBtn = h("button", { type: "button", dataset: { id: "photo" }, class: cur === "photo" ? "on" : "", style: "background:var(--bg-soft);display:flex;align-items:center;justify-content:center;font-size:30px" }, "🖼️", h("span", { text: "My photo" }));
  photoBtn.onclick = () => {
    const input = h("input", { type: "file", accept: "image/*" });
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      const img = await compressImage(f, 1800, 0.85);
      await idbSet(LS("wallpaper"), img.blob);
      pick("photo");
    };
    input.click();
  };
  grid.append(photoBtn);
  body.append(grid, h("p", { class: "note-text", text: "The wallpaper is only on this phone — your friend can choose their own." }));
}
function autoSave(m) {
  if (m.p.type !== "photo" || !m.p.m || !m.p.m.id || isIOS) return;
  if ((localStorage.getItem(LS("autosave")) || "default") !== "always") return;
  const done = loadJSON(LS("saved"), []);
  if (done.includes(m.id)) return;
  saveJSON(LS("saved"), [...done, m.id].slice(-500));
  getMediaBlob(mctx(), m.p.m).then((b) => downloadBlob(b, `chat-photo-${m.id}.jpg`)).catch(() => {});
}
function downloadBlob(blob, name) {
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function savePhoto(m) {
  try {
    const blob = await getMediaBlob(mctx(), m.p.m);
    const file = new File([blob], `photo-${m.id}.jpg`, { type: blob.type || "image/jpeg" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file] });
    else { downloadBlob(blob, file.name); toast("Saved"); }
  } catch (e) { if (e.name !== "AbortError") toast("Couldn't save the photo"); }
}

// ---------------------------------------------------------------- photo viewer
function openViewer(m) {
  const { o, close } = overlay();
  const v = h("div", { class: "viewer" });
  const img = h("img", { alt: "", src: m.p.m.thumb || "" });
  const who = m.from === S.myId ? "You" : friendName();
  v.append(h("div", { class: "viewer-head" },
    h("button", { type: "button", class: "icon-btn", html: icon("back"), onclick: close, "aria-label": "Close" }),
    h("div", { class: "grow" }, who, h("small", { text: dayLabel(m.createdAt) + ", " + timeLabel(m.createdAt) })),
    h("button", { type: "button", class: "icon-btn", html: icon(isStarred(m.id) ? "star" : "starOutline"), "aria-label": "Star", onclick: (e) => { toggleStar(m); e.currentTarget.innerHTML = icon(isStarred(m.id) ? "starOutline" : "star"); } }),
    h("button", { type: "button", class: "icon-btn", html: icon("download"), "aria-label": "Save", onclick: () => savePhoto(m) })),
    h("div", { class: "viewer-img" }, img),
    m.p.t ? h("div", { class: "viewer-cap", dir: "auto", text: m.p.t }) : h("div", { class: "viewer-cap" }));
  o.append(v);
  getMediaUrl(mctx(), m.p.m).then((u) => (img.src = u)).catch(() => toast("Couldn't load the photo"));
}

// ---------------------------------------------------------------- export chat (.txt like WhatsApp)
async function exportChat() {
  toast("Preparing your chat…");
  const all = await loadAllMessages();
  const fmt = (d) => d.toLocaleDateString("en-GB") + ", " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const lines = ["Messages and calls are end-to-end encrypted. Exported from Chat Test on " + fmt(new Date()) + ".", ""];
  for (const m of all) {
    const who = m.from === S.myId ? S.name : (m.p.n || friendName());
    const p = m.p;
    let body;
    if (p.type === "photo") body = "<photo>" + (p.t ? " " + p.t : "");
    else if (p.type === "sticker") body = "<sticker>";
    else if (p.type === "voice") body = `<voice message ${fmtDuration(p.m && p.m.dur)}>`;
    else if (p.type === "call") body = p.call && (p.call.status === "missed" || p.call.status === "declined") ? "<missed audio call>" : `<audio call ${fmtDuration(p.call && p.call.dur)}>`;
    else body = p.t || "";
    if (m.editedAt) body += " <This message was edited>";
    lines.push(`${fmt(m.createdAt)} - ${who}: ${body}`);
  }
  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const name = `Chat with ${friendName()}.txt`.replace(/[^\p{L}\p{N} ._-]/gu, "");
  const file = new File([blob], name, { type: "text/plain" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: name });
    else downloadBlob(blob, name);
  } catch (e) { if (e.name !== "AbortError") downloadBlob(blob, name); }
}

// ---------------------------------------------------------------- notifications (Web Push via Cloudflare helper)
async function swReg() { return "serviceWorker" in navigator ? navigator.serviceWorker.ready : null; }
async function pushEnabled() {
  try {
    if (!("PushManager" in window) || Notification.permission !== "granted") return false;
    const reg = await swReg();
    return !!(reg && (await reg.pushManager.getSubscription()));
  } catch { return false; }
}
async function vapidKey() {
  let k = CONFIG.VAPID_PUBLIC;
  if (!k) { const r = await fetch(CONFIG.WORKER_URL + "/vapid"); k = (await r.json()).key; }
  const b = k.replace(/-/g, "+").replace(/_/g, "/");
  return fromB64(b + "=".repeat((4 - (b.length % 4)) % 4));
}
async function togglePush() {
  if (!CONFIG.WORKER_URL) return toast("Notifications aren't set up yet");
  if (!("PushManager" in window) || !("Notification" in window)) {
    return toast(isIOS ? "On iPhone: open the app from its Home Screen icon (iOS 16.4 or newer) to turn on notifications" : "This browser doesn't support notifications");
  }
  // iPhone only allows the permission prompt directly from the tap, so ask before any waiting
  const permP = Notification.permission === "default" ? Notification.requestPermission() : Promise.resolve(Notification.permission);
  const reg = await swReg();
  const existing = await reg.pushManager.getSubscription();
  if (existing) {
    await existing.unsubscribe();
    await F.setDoc(F.doc(db, "rooms", S.room, "members", S.myId), { sc: F.deleteField(), siv: F.deleteField() }, { merge: true });
    return toast("Notifications off");
  }
  const perm = await permP;
  if (perm !== "granted") return toast("Notifications are blocked — allow them in your phone's settings");
  try {
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: await vapidKey() });
    const { c, iv } = await lock(S.key, sub.toJSON());
    await F.setDoc(F.doc(db, "rooms", S.room, "members", S.myId), { sc: c, siv: iv }, { merge: true });
    toast("🔔 Notifications on");
  } catch (e) { console.error(e); toast("Couldn't turn on notifications: " + e.message); }
}
let lastPush = 0;
async function notifyFriend(kind) {
  if (!CONFIG.WORKER_URL) return;
  const f = friend();
  if (!f || !f.sub) return;
  if (kind === "m") {
    if (friendOnline()) return;
    if (Date.now() - lastPush < 8000) return;
    lastPush = Date.now();
  }
  try {
    await fetch(CONFIG.WORKER_URL + "/notify", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sub: f.sub, k: kind === "c" ? "c" : "m" }),
    });
  } catch (e) { console.warn("notify failed", e); }
}

// ---------------------------------------------------------------- calls
let iceCache = null;
async function getIce() {
  const fallback = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
  if (iceCache && iceCache.exp > Date.now()) return iceCache.servers;
  if (!CONFIG.WORKER_URL) return fallback;
  try {
    const r = await fetch(CONFIG.WORKER_URL + "/ice", { method: "POST" });
    const j = await r.json();
    if (j.iceServers) { iceCache = { servers: j.iceServers, exp: Date.now() + 6 * 3600 * 1000 }; return j.iceServers; }
  } catch (e) { console.warn(e); }
  return fallback;
}
let callEl = null, callTimer = null, ringTimer = null, ringCtx = null;
function callScreen(stateText, incoming) {
  if (callEl) callEl.remove();
  const name = friendName();
  const o = h("div", { class: "overlay" });
  const c = h("div", { class: "call ringing" });
  const st = h("div", { class: "cstate", text: stateText });
  c.append(h("div", {}, h("div", { class: "avatar", text: (name[0] || "?").toUpperCase() }), h("div", { class: "cname", dir: "auto", text: name }), st));
  const btns = h("div", { class: "cbtns" });
  if (incoming) {
    btns.append(
      h("div", {}, h("button", { type: "button", class: "cbtn end", html: icon("phoneEnd"), onclick: () => { stopRing(); S.calls.decline(); } }), h("div", { class: "clabel", text: "Decline" })),
      h("div", {}, h("button", { type: "button", class: "cbtn accept", html: icon("phone"), onclick: () => { stopRing(); unlockAudio(); S.calls.accept(); callScreen("Connecting…"); } }), h("div", { class: "clabel", text: "Accept" })));
  } else {
    let muted = false;
    const mute = h("button", { type: "button", class: "cbtn", html: icon("micOff"), onclick: () => { muted = !muted; S.calls.setMuted(muted); mute.classList.toggle("on", muted); } });
    btns.append(
      h("div", {}, mute, h("div", { class: "clabel", text: "Mute" })),
      h("div", {}, h("button", { type: "button", class: "cbtn end", html: icon("phoneEnd"), onclick: () => S.calls.hangup() }), h("div", { class: "clabel", text: "End" })));
  }
  c.append(btns);
  o.append(c);
  $("overlays").append(o);
  callEl = o;
  callEl._state = st;
  callEl._card = c;
}
function unlockAudio() {
  const a = $("remote-audio");
  a.srcObject = new MediaStream();
  a.play().catch(() => {});
}
function startRing() {
  stopRing();
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    ringCtx = new AC();
    const beep = () => {
      if (!ringCtx) return;
      [0, 0.4].forEach((t) => {
        const o = ringCtx.createOscillator(), g = ringCtx.createGain();
        o.frequency.value = 520; g.gain.value = 0.08;
        o.connect(g); g.connect(ringCtx.destination);
        o.start(ringCtx.currentTime + t); o.stop(ringCtx.currentTime + t + 0.3);
      });
    };
    beep();
    ringTimer = setInterval(() => { beep(); if (navigator.vibrate) navigator.vibrate([400, 200, 400]); }, 2500);
  } catch {}
}
function stopRing() {
  clearInterval(ringTimer);
  if (ringCtx) { ringCtx.close().catch(() => {}); ringCtx = null; }
  if (navigator.vibrate) navigator.vibrate(0);
}
async function startCall() {
  if (S.calls.busy) return;
  if (!friend()) return toast("Your friend hasn't joined yet");
  unlockAudio();
  callScreen("Calling…");
  const id = await S.calls.start();
  if (id) notifyFriend("c");
}
const callUI = {
  incoming() { callScreen("Incoming audio call…", true); startRing(); },
  state(text) { if (callEl) callEl._state.textContent = text; },
  attachRemote(stream) { const a = $("remote-audio"); a.srcObject = stream; a.play().catch(() => {}); },
  connected() {
    if (!callEl) callScreen("");
    if (callEl.querySelector(".accept")) callScreen("");
    callEl._card.classList.remove("ringing");
    const t0 = Date.now();
    clearInterval(callTimer);
    callTimer = setInterval(() => { if (callEl) callEl._state.textContent = fmtDuration((Date.now() - t0) / 1000); }, 500);
  },
  async ended(info) {
    stopRing();
    clearInterval(callTimer);
    if (callEl) {
      callEl._state.textContent = info.state === "declined" ? (info.role === "caller" ? "Declined" : "Call declined") : info.state === "missed" ? "No answer" : "Call ended";
      const el = callEl;
      callEl = null;
      setTimeout(() => el.remove(), 1200);
    }
    $("remote-audio").srcObject = null;
    if (info.role === "caller" && !info.silent) {
      const status = info.connected ? "ended" : (info.state === "declined" ? "declined" : "missed");
      try { await sendPayload({ type: "call", n: S.name, call: { status, dur: info.dur } }); } catch {}
    }
  },
};
