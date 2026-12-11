// End-to-end encryption helpers.
// The secret code never leaves the phone. From it we derive:
//   - a scrambled room id (the database never sees the code)
//   - an AES-256-GCM key that locks every message, photo and voice note
//   - a scrambled member id for each person (same name + same code = same id on any phone)

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toB64(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromB64 = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function sha256hex(str) {
  const h = await crypto.subtle.digest("SHA-256", enc.encode(str));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function roomIdFromSecret(secret) {
  return (await sha256hex("chat-test/room/" + secret)).slice(0, 32);
}

export async function memberIdFor(secret, name) {
  return "m" + (await sha256hex("chat-test/member/" + secret + "/" + name.trim().toLowerCase())).slice(0, 19);
}

export async function keyFromSecret(secret, roomId) {
  const base = await crypto.subtle.importKey("raw", enc.encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: enc.encode("chat-test/key/" + roomId), iterations: 250000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

// Objects <-> { c, iv } (base64 strings)
export async function lock(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj)));
  return { c: toB64(c), iv: toB64(iv) };
}
export async function unlock(key, c, iv) {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv) }, key, fromB64(c));
  return JSON.parse(dec.decode(plain));
}

// Objects <-> single string "iv.c" (for small fields such as reactions)
export async function lockStr(key, obj) {
  const { c, iv } = await lock(key, obj);
  return iv + "." + c;
}
export async function unlockStr(key, s) {
  const i = s.indexOf(".");
  return unlock(key, s.slice(i + 1), s.slice(0, i));
}

// Raw bytes (photos, voice) <-> { d: Uint8Array, iv }
export async function lockBytes(key, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const d = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes));
  return { d, iv: toB64(iv) };
}
export async function unlockBytes(key, d, iv) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv) }, key, d));
}

export function randomId(bytes = 10) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
