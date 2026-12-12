// Sticker maker: turn any photo into a sticker (shape, white outline, text, emoji).
import { loadBitmap } from "./media.js";

const S = 512;
const SHAPES = [
  ["square", "Square"], ["rounded", "Rounded"], ["circle", "Circle"], ["heart", "Heart"], ["star", "Star"], ["full", "Whole photo"],
];
const COLORS = ["#ffffff", "#111111", "#facc15", "#ef4444", "#22c55e", "#3b82f6", "#a855f7", "#ec4899"];
const EMOJIS = ["", "😂", "❤️", "🔥", "😎", "👍", "🎉", "😭", "🙏", "💯"];

function shapePath(ctx, shape, inset) {
  const a = inset, b = S - inset, w = b - a;
  ctx.beginPath();
  if (shape === "circle") {
    ctx.arc(S / 2, S / 2, w / 2, 0, Math.PI * 2);
  } else if (shape === "rounded") {
    const r = w * 0.2;
    ctx.moveTo(a + r, a);
    ctx.arcTo(b, a, b, b, r); ctx.arcTo(b, b, a, b, r); ctx.arcTo(a, b, a, a, r); ctx.arcTo(a, a, b, a, r);
    ctx.closePath();
  } else if (shape === "heart") {
    const x = a, y = a + w * 0.06, h = w * 0.94;
    ctx.moveTo(x + w / 2, y + h * 0.28);
    ctx.bezierCurveTo(x + w / 2, y + h * 0.05, x + w * 0.2, y - h * 0.02, x + w * 0.06, y + h * 0.18);
    ctx.bezierCurveTo(x - w * 0.06, y + h * 0.36, x + w * 0.05, y + h * 0.62, x + w / 2, y + h);
    ctx.bezierCurveTo(x + w * 0.95, y + h * 0.62, x + w * 1.06, y + h * 0.36, x + w * 0.94, y + h * 0.18);
    ctx.bezierCurveTo(x + w * 0.8, y - h * 0.02, x + w / 2, y + h * 0.05, x + w / 2, y + h * 0.28);
    ctx.closePath();
  } else if (shape === "star") {
    const cx = S / 2, cy = S / 2 + w * 0.04, R = w / 2, r = R * 0.5;
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 ? r : R;
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(ang) * rad, py = cy + Math.sin(ang) * rad;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath();
  } else if (shape === "square") {
    const r = w * 0.04;
    ctx.moveTo(a + r, a);
    ctx.arcTo(b, a, b, b, r); ctx.arcTo(b, b, a, b, r); ctx.arcTo(a, b, a, a, r); ctx.arcTo(a, a, b, a, r);
    ctx.closePath();
  } else {
    ctx.rect(a, a, w, w);
  }
}

// ui.openSheet(title, onClose) -> { body, close }
export async function makeSticker(file, ui) {
  const bmp = await loadBitmap(file);
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const { body, close } = ui.openSheet("Create sticker", () => finish(null));

    const st = {
      shape: "square", zoom: 1, ox: 0, oy: 0, outline: false,
      text: "", color: "#ffffff", pos: "bottom", emoji: "", fav: true,
    };

    body.innerHTML = `
      <div class="maker-canvas-wrap"><canvas class="maker-canvas" width="${S}" height="${S}"></canvas></div>
      <p class="hint" style="text-align:center;margin:0 0 6px">Drag the photo to move it</p>
      <div class="maker-row"><span class="lbl">Shape</span>${SHAPES.map(([k, l]) => `<button type="button" class="chip" data-shape="${k}">${l}</button>`).join("")}</div>
      <div class="maker-row"><span class="lbl">Zoom</span><input type="range" min="0.5" max="3" step="0.01" value="1" data-zoom></div>
      <div class="maker-row"><span class="lbl">Text</span><input type="text" maxlength="24" placeholder="Add text (optional)" dir="auto" data-text style="flex:1"></div>
      <div class="maker-row">${COLORS.map((c) => `<button type="button" class="color-dot" data-color="${c}" style="background:${c}"></button>`).join("")}
        <button type="button" class="chip" data-pos="top">Top</button><button type="button" class="chip" data-pos="bottom">Bottom</button></div>
      <div class="maker-row"><span class="lbl">Emoji</span>${EMOJIS.map((e) => `<button type="button" class="chip" data-emoji="${e}">${e || "None"}</button>`).join("")}</div>
      <div class="maker-row">
        <button type="button" class="chip" data-outline>White outline</button>
        <button type="button" class="chip" data-fav>⭐ Save to favorites</button>
      </div>
      <div class="maker-row" style="margin-top:14px">
        <button type="button" class="secondary" data-cancel style="flex:1">Cancel</button>
        <button type="button" class="primary" data-send style="flex:2">Send sticker</button>
      </div>`;

    const canvas = body.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    const base = Math.max(S / bmp.width, S / bmp.height); // cover

    function drawPhoto(target) {
      const sc = (st.shape === "full" ? Math.min(S / bmp.width, S / bmp.height) : base) * st.zoom;
      const w = bmp.width * sc, h = bmp.height * sc;
      target.drawImage(bmp, (S - w) / 2 + st.ox, (S - h) / 2 + st.oy, w, h);
    }
    function draw() {
      ctx.clearRect(0, 0, S, S);
      const inset = st.outline ? 22 : 6;
      if (st.shape === "full") {
        ctx.save();
        if (st.outline) { ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 10; }
        drawPhoto(ctx);
        ctx.restore();
      } else {
        if (st.outline) {
          ctx.save();
          ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 3;
          ctx.fillStyle = "#fff";
          shapePath(ctx, st.shape, 8);
          ctx.fill();
          ctx.restore();
        }
        ctx.save();
        shapePath(ctx, st.shape, inset);
        ctx.clip();
        drawPhoto(ctx);
        ctx.restore();
      }
      if (st.emoji) {
        ctx.font = "120px system-ui, 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(st.emoji, S - 90, st.pos === "bottom" ? 90 : S - 90);
      }
      if (st.text) {
        let size = 72;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        do { ctx.font = `900 ${size}px system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans Arabic', sans-serif`; size -= 4; }
        while (ctx.measureText(st.text).width > S - 40 && size > 24);
        const y = st.pos === "top" ? 70 : S - 70;
        ctx.lineJoin = "round";
        ctx.lineWidth = 12;
        ctx.strokeStyle = st.color === "#111111" ? "#ffffff" : "#111111";
        ctx.strokeText(st.text, S / 2, y);
        ctx.fillStyle = st.color;
        ctx.fillText(st.text, S / 2, y);
      }
    }
    function sync() {
      body.querySelectorAll("[data-shape]").forEach((b) => b.classList.toggle("on", b.dataset.shape === st.shape));
      body.querySelectorAll("[data-color]").forEach((b) => b.classList.toggle("on", b.dataset.color === st.color));
      body.querySelectorAll("[data-pos]").forEach((b) => b.classList.toggle("on", b.dataset.pos === st.pos));
      body.querySelectorAll("[data-emoji]").forEach((b) => b.classList.toggle("on", b.dataset.emoji === st.emoji));
      body.querySelector("[data-outline]").classList.toggle("on", st.outline);
      body.querySelector("[data-fav]").classList.toggle("on", st.fav);
      draw();
    }

    body.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.shape) st.shape = b.dataset.shape;
      else if (b.dataset.color) st.color = b.dataset.color;
      else if (b.dataset.pos) st.pos = b.dataset.pos;
      else if ("emoji" in b.dataset) st.emoji = b.dataset.emoji;
      else if ("outline" in b.dataset) st.outline = !st.outline;
      else if ("fav" in b.dataset) st.fav = !st.fav;
      else if ("cancel" in b.dataset) { close(); finish(null); return; }
      else if ("send" in b.dataset) {
        b.disabled = true;
        canvas.toBlob((webp) => {
          const send = (blob) => { finish(blob ? { blob, fav: st.fav } : null); close(); };
          if (webp && webp.type === "image/webp") send(webp);
          else canvas.toBlob(send, "image/png");
        }, "image/webp", 0.9);
        return;
      }
      sync();
    });
    body.querySelector("[data-zoom]").addEventListener("input", (e) => { st.zoom = +e.target.value; draw(); });
    body.querySelector("[data-text]").addEventListener("input", (e) => { st.text = e.target.value.trim(); draw(); });

    // drag to move the photo
    let drag = null;
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, ox: st.ox, oy: st.oy, k: S / canvas.getBoundingClientRect().width };
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drag) return;
      st.ox = drag.ox + (e.clientX - drag.x) * drag.k;
      st.oy = drag.oy + (e.clientY - drag.y) * drag.k;
      draw();
    });
    const end = () => { drag = null; };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);

    sync();
  });
}
