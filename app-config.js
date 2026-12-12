// App settings (none of these are secret).
export const CONFIG = {
  // Cloudflare helper for notifications + calls (filled in after setup)
  WORKER_URL: "https://chat-helper.xxphilopateerxx.workers.dev",
  // Public notification key from the Cloudflare helper (the private half never leaves Cloudflare)
  VAPID_PUBLIC: "BEW_vUZpwAXmz-jg20KPaGgMtX4LyD81KyK88R67RxufJqr7GTM9NgTimdevbLLQhke4fknZu3QEluuo5wnBNhw",
  // The day you started chatting (day 1 of the streak). Fixed — it can't be changed in the app.
  STREAK_START: "2025-10-16",
  // Minutes you can still edit a message after sending it (same as WhatsApp)
  EDIT_MINUTES: 15,
};
