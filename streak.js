// Streak rules (TikTok style):
// - Every day, BOTH people must send at least one message.
// - If a day is missed, either person can "Restore streak". Each missed day uses 1 restore.
// - 5 restores per calendar month. If there aren't enough restores left, the streak resets to 0.
// - Days before the app started tracking (the day this version was first opened) count as done.
// - The count is a plain number of days; the first day (16 Oct 2025) is day 1.

export const RESTORES_PER_MONTH = 5;

const pad = (n) => String(n).padStart(2, "0");

export function dayStr(d = new Date()) {
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
function toUTC(s) {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}
export function addDays(s, n) {
  const t = new Date(toUTC(s) + n * 86400000);
  return t.getUTCFullYear() + "-" + pad(t.getUTCMonth() + 1) + "-" + pad(t.getUTCDate());
}
export function daysBetween(a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000);
}
function addMonths(s, n) {
  const [y, m, d] = s.split("-").map(Number);
  const total = (m - 1) + n;
  const yy = y + Math.floor(total / 12), mm = ((total % 12) + 12) % 12;
  const dim = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return yy + "-" + pad(mm + 1) + "-" + pad(Math.min(d, dim));
}
export function ymd(a, b) {
  if (b <= a) return { y: 0, m: 0, d: 0 };
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  let months = (by - ay) * 12 + (bm - am);
  while (months > 0 && addMonths(a, months) > b) months--;
  const d = daysBetween(addMonths(a, months), b);
  return { y: Math.floor(months / 12), m: months % 12, d };
}
export function streakLabel(parts) {
  const out = [];
  if (parts.y) out.push(parts.y + (parts.y === 1 ? " year" : " years"));
  if (parts.m) out.push(parts.m + (parts.m === 1 ? " month" : " months"));
  if (parts.d || !out.length) out.push(parts.d + (parts.d === 1 ? " day" : " days"));
  return out.join(", ");
}
export function streakShort(parts) {
  const out = [];
  if (parts.y) out.push(parts.y + "y");
  if (parts.m) out.push(parts.m + "m");
  if (parts.d || !out.length) out.push(parts.d + "d");
  return out.join(" ");
}

// meta = { start, tracking, days: { "YYYY-MM-DD": [memberId, ...] }, restored: [days], used: { "YYYY-MM": n } }
export function computeStreak(meta, today, memberIds) {
  const restored = new Set(meta.restored || []);
  const days = meta.days || {};
  const used = meta.used || {};
  const both = memberIds.length >= 2;
  const from = meta.start > meta.tracking ? meta.start : meta.tracking;
  const missed = [];
  if (both) {
    for (let d = from, guard = 0; d < today && guard < 4000; d = addDays(d, 1), guard++) {
      const who = days[d] || [];
      const ok = restored.has(d) || memberIds.every((id) => who.includes(id));
      if (!ok) missed.push(d);
    }
  }
  const month = today.slice(0, 7);
  const left = Math.max(0, RESTORES_PER_MONTH - (used[month] || 0));
  const todayWho = days[today] || [];
  return {
    start: meta.start,
    missed,
    left,
    canRestore: missed.length > 0 && missed.length <= left,
    mustReset: missed.length > left,
    resetStart: missed.length ? addDays(missed[missed.length - 1], 1) : meta.start,
    total: Math.max(0, daysBetween(meta.start, today) + 1), // the first day counts as day 1
    parts: ymd(meta.start, today),
    todayDone: both && memberIds.every((id) => todayWho.includes(id)),
    todayWho,
  };
}
