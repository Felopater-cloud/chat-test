import { firebaseConfig } from "./firebase-config.js";

const FIREBASE_VERSION = "10.12.2";
const STORE_KEY = "chat-test:profile";

const $ = (id) => document.getElementById(id);
const show = (name) => {
  for (const s of document.querySelectorAll(".screen")) s.hidden = s.id !== "screen-" + name;
};

// ---- Fit the app to the visible screen (keeps the message box above the iPhone keyboard)
const vv = window.visualViewport;
function fitToScreen() {
  const h = vv ? vv.height : window.innerHeight;
  document.documentElement.style.setProperty("--app-h", h + "px");
  window.scrollTo(0, 0);
}
if (vv) vv.addEventListener("resize", () => { const atEnd = nearBottom(); fitToScreen(); if (atEnd) scrollToBottom(); });
window.addEventListener("resize", fitToScreen);
fitToScreen();

// ---- Offline support / installability
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

// ---- Saved name + room on this phone
function loadProfile() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; }
}
function saveProfile(p) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(p)); } catch {}
}
// ---- End-to-end encryption
// The secret code never leaves the phone. From it we make:
//   1) a scrambled room id (so the database never sees the code), and
//   2) an AES-256 key that locks every message before it is sent.
const enc = new TextEncoder();
const dec = new TextDecoder();
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function roomIdFromSecret(secret) {
  const h = await crypto.subtle.digest("SHA-256", enc.encode("chat-test/room/" + secret));
  return [...new Uint8Array(h)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function keyFromSecret(secret, roomId) {
  const base = await crypto.subtle.importKey("raw", enc.encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: enc.encode("chat-test/key/" + roomId), iterations: 250000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}
async function lock(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj)));
  return { c: toB64(c), iv: toB64(iv) };
}
async function unlock(key, c, iv) {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv) }, key, fromB64(c));
  return JSON.parse(dec.decode(plain));
}

// ---- Start
const configured = firebaseConfig && firebaseConfig.apiKey && !String(firebaseConfig.apiKey).startsWith("PASTE");
if (!configured) show("setup");
else start().catch((err) => {
  console.error(err);
  $("loading-text").textContent = "Couldn't start. Check your internet connection and reload. (" + (err.code || err.message) + ")";
  show("loading");
});

async function start() {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`),
  ]);

  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);

  // Each phone gets its own anonymous account automatically (no email or password).
  $("loading-text").textContent = "Signing in…";
  const user = await new Promise((resolve, reject) => {
    const stop = A.onAuthStateChanged(auth, (u) => {
      if (u) { stop(); resolve(u); }
    }, reject);
    A.signInAnonymously(auth).catch((e) => { stop(); reject(e); });
  });
  const uid = user.uid;

  let unsubscribe = null;
  let current = null; // { room, name, key }
  const plainCache = new Map(); // message id -> { t, n } or null if it can't be unlocked
  let renderSeq = 0;

  // ---- Join screen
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
    saveProfile({ name, secret });
    await openChat(secret, name);
  });

  $("leave").addEventListener("click", () => {
    if (unsubscribe) unsubscribe();
    unsubscribe = null;
    current = null;
    plainCache.clear();
    const p = loadProfile();
    saveProfile({ name: p.name });
    $("room").value = "";
    show("join");
  });

  // ---- Chat screen
  async function openChat(secret, name) {
    const btn = document.querySelector("#join-form button.primary");
    btn.disabled = true;
    btn.textContent = "Unlocking…";
    const room = await roomIdFromSecret(secret);
    const key = await keyFromSecret(secret, room);
    btn.disabled = false;
    btn.textContent = "Join chat";

    current = { room, name, key };
    plainCache.clear();
    $("room-title").textContent = "🔒 Private chat";
    setStatus("Connecting…");
    $("messages").replaceChildren();
    show("chat");
    fitToScreen();

    const q = F.query(
      F.collection(db, "rooms", room, "messages"),
      F.orderBy("createdAt"),
      F.limitToLast(200)
    );
    unsubscribe = F.onSnapshot(
      q,
      { includeMetadataChanges: true },
      async (snap) => {
        setStatus(snap.metadata.fromCache ? "Offline — waiting for connection" : "Connected · end-to-end encrypted",
          snap.metadata.fromCache ? "" : "ok");
        const seq = ++renderSeq;
        const docs = snap.docs.map((d) => ({
          id: d.id,
          pending: d.metadata.hasPendingWrites,
          ...d.data({ serverTimestamps: "estimate" }),
        }));
        // Unlock any messages we haven't unlocked yet
        await Promise.all(docs.filter((m) => !plainCache.has(m.id)).map(async (m) => {
          try { plainCache.set(m.id, await unlock(key, m.c, m.iv)); }
          catch { plainCache.set(m.id, null); }
        }));
        if (seq !== renderSeq || !current || current.key !== key) return; // a newer update arrived
        render(docs.map((m) => {
          const p = plainCache.get(m.id);
          return { ...m, text: p ? p.t : "🔒 This message can't be unlocked", name: p ? p.n : "?" };
        }));
      },
      (e) => {
        console.error(e);
        setStatus("Error: " + (e.code || e.message), "bad");
      }
    );
  }

  function render(msgs) {
    const box = $("messages");
    const stick = nearBottom() || box.childElementCount === 0;
    const frag = document.createDocumentFragment();

    if (msgs.length === 0) {
      const p = document.createElement("p");
      p.className = "empty";
      p.textContent = "No messages yet. Say hi! 👋";
      frag.append(p);
    }

    let lastDay = "", lastUid = "";
    for (const m of msgs) {
      const date = m.createdAt && m.createdAt.toDate ? m.createdAt.toDate() : new Date();
      const day = date.toDateString();
      if (day !== lastDay) {
        const d = document.createElement("div");
        d.className = "day";
        d.textContent = dayLabel(date);
        frag.append(d);
        lastDay = day;
        lastUid = "";
      }
      const mine = m.uid === uid;
      const row = document.createElement("div");
      row.className = "row " + (mine ? "mine" : "theirs") + (m.pending ? " pending" : "") + (m.uid !== lastUid ? " gap" : "");

      if (!mine && m.uid !== lastUid) {
        const s = document.createElement("div");
        s.className = "sender";
        s.textContent = m.name || "Friend";
        s.dir = "auto";
        row.append(s);
      }
      const b = document.createElement("div");
      b.className = "bubble";
      b.dir = "auto";
      b.textContent = m.text || "";
      const meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = m.pending && mine ? "Sending…" : timeLabel(date);
      row.append(b, meta);
      frag.append(row);
      lastUid = m.uid;
    }
    box.replaceChildren(frag);
    if (stick) scrollToBottom();
  }

  // ---- Sending
  const textEl = $("text");
  const sendBtn = $("send");
  const autosize = () => {
    textEl.style.height = "auto";
    textEl.style.height = Math.min(textEl.scrollHeight, 140) + "px";
    sendBtn.disabled = textEl.value.trim() === "";
  };
  textEl.addEventListener("input", autosize);
  textEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $("send-form").requestSubmit();
    }
  });
  // Keep the keyboard open when tapping Send
  sendBtn.addEventListener("pointerdown", (e) => e.preventDefault());
  autosize();

  $("send-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = textEl.value.trim();
    if (!text || !current) return;
    const { room, name, key } = current;
    textEl.value = "";
    autosize();
    textEl.focus();
    try {
      const locked = await lock(key, { t: text.slice(0, 1000), n: name });
      await F.addDoc(F.collection(db, "rooms", room, "messages"), {
        ...locked,
        uid,
        createdAt: F.serverTimestamp(),
      });
    } catch (err) {
      console.error(err);
      setStatus("Message not sent: " + (err.code || err.message), "bad");
    }
    scrollToBottom();
  });

  // ---- Go straight to the chat if this phone joined before
  if (profile.name && profile.secret) await openChat(profile.secret, profile.name);
  else show("join");
}

// ---- Helpers
function setStatus(text, cls = "") {
  const el = $("status");
  el.textContent = text;
  el.className = "status " + cls;
}
function nearBottom() {
  const box = $("messages");
  return !box || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
}
function scrollToBottom() {
  const box = $("messages");
  if (box) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
}
function timeLabel(d) {
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
function dayLabel(d) {
  const today = new Date();
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}
