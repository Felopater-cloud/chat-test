// Audio calls (WebRTC). The phones talk directly to each other; Firebase only passes the
// encrypted "how to connect" notes between them. Cloudflare's TURN relay helps when a
// mobile network blocks direct connections. WebRTC audio is always encrypted too.
import { lockStr, unlockStr } from "./crypto.js";

const RING_MS = 45000;

export class Calls {
  // opts: { db, F, room, key, myId, uid, getIce, ui }
  // ui: { incoming(call), state(text, cls), connected(), ended(info) }
  constructor(opts) {
    Object.assign(this, opts);
    this.current = null;
    this.unsubs = [];
  }

  listen() {
    const { F, db, room } = this;
    const q = F.query(F.collection(db, "rooms", room, "calls"), F.orderBy("createdAt", "desc"), F.limit(1));
    this.unsubRoot = F.onSnapshot(q, (snap) => {
      const d = snap.docs[0];
      if (!d) return;
      this._onDoc({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) });
    });
  }
  stop() {
    if (this.unsubRoot) this.unsubRoot();
    this._cleanup();
  }

  get busy() { return !!this.current; }

  _ref(id) { return this.F.doc(this.db, "rooms", this.room, "calls", id); }

  async _onDoc(c) {
    const cur = this.current;
    if (cur && c.id === cur.id) {
      if (["ended", "declined", "missed"].includes(c.state)) return this._finish(c.state);
      if (cur.role === "caller" && c.answer && !cur.answered) {
        cur.answered = true;
        try {
          await this.pc.setRemoteDescription(await unlockStr(this.key, c.answer));
          this._flushCandidates();
        } catch (e) { console.error(e); this.hangup(); }
      }
      return;
    }
    if (!cur && c.from !== this.myId && c.state === "ringing") {
      const created = c.createdAt && c.createdAt.toMillis ? c.createdAt.toMillis() : Date.now();
      if (Date.now() - created > RING_MS) return;
      this.current = { id: c.id, role: "callee", doc: c, pending: [] };
      this.ui.incoming(c);
    }
  }

  async _setupPeer(id) {
    const iceServers = await this.getIce();
    this.pc = new RTCPeerConnection({ iceServers });
    this.remote = new MediaStream();
    this.ui.attachRemote(this.remote);
    this.pc.ontrack = (e) => { this.remote.addTrack(e.track); };
    this.pc.onicecandidate = async (e) => {
      if (!e.candidate) return;
      await this.F.addDoc(this.F.collection(this.db, "rooms", this.room, "calls", id, "cand"), {
        from: this.myId,
        s: await lockStr(this.key, e.candidate.toJSON()),
      });
    };
    this.pc.onconnectionstatechange = () => {
      const s = this.pc && this.pc.connectionState;
      if (s === "connected") this._connected();
      if (s === "failed") { this.ui.state("Connection failed", "bad"); setTimeout(() => this.hangup(), 1500); }
    };
    this.local = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.local.getTracks().forEach((t) => this.pc.addTrack(t, this.local));
    // listen for the other phone's connection notes
    const unsub = this.F.onSnapshot(this.F.collection(this.db, "rooms", this.room, "calls", id, "cand"), (snap) => {
      snap.docChanges().forEach(async (ch) => {
        if (ch.type !== "added") return;
        const d = ch.doc.data();
        if (d.from === this.myId) return;
        try {
          const cand = await unlockStr(this.key, d.s);
          if (this.pc && this.pc.remoteDescription) await this.pc.addIceCandidate(cand);
          else if (this.current) this.current.pending.push(cand);
        } catch (e) { console.warn(e); }
      });
    });
    this.unsubs.push(unsub);
    // follow this call's state
    this.unsubs.push(this.F.onSnapshot(this._ref(id), (s) => {
      if (s.exists()) this._onDoc({ id, ...s.data({ serverTimestamps: "estimate" }) });
    }));
  }

  async _flushCandidates() {
    const list = (this.current && this.current.pending) || [];
    this.current.pending = [];
    for (const c of list) { try { await this.pc.addIceCandidate(c); } catch {} }
  }

  async start() {
    if (this.current) return;
    const ref = this.F.doc(this.F.collection(this.db, "rooms", this.room, "calls"));
    this.current = { id: ref.id, role: "caller", pending: [] };
    this.ui.state("Calling…");
    try {
      await this._setupPeer(ref.id);
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      await this.F.setDoc(ref, {
        from: this.myId,
        uid: this.uid,
        state: "ringing",
        offer: await lockStr(this.key, { type: offer.type, sdp: offer.sdp }),
        createdAt: this.F.serverTimestamp(),
      });
      this.ui.state("Ringing…");
      this.ringTimer = setTimeout(() => {
        if (this.current && this.current.id === ref.id && !this.current.answered) this._setState("missed");
      }, RING_MS);
      return ref.id;
    } catch (e) {
      console.error(e);
      this.ui.state(e.name === "NotAllowedError" ? "Microphone not allowed" : "Couldn't start the call", "bad");
      setTimeout(() => this._finish("ended", true), 1500);
    }
  }

  async accept() {
    const cur = this.current;
    if (!cur || cur.role !== "callee") return;
    this.ui.state("Connecting…");
    try {
      await this._setupPeer(cur.id);
      await this.pc.setRemoteDescription(await unlockStr(this.key, cur.doc.offer));
      await this._flushCandidates();
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      await this.F.updateDoc(this._ref(cur.id), {
        state: "accepted",
        answer: await lockStr(this.key, { type: answer.type, sdp: answer.sdp }),
      });
    } catch (e) {
      console.error(e);
      this.ui.state(e.name === "NotAllowedError" ? "Microphone not allowed" : "Couldn't connect", "bad");
      setTimeout(() => this.hangup(), 1500);
    }
  }

  decline() { this._setState("declined"); }
  hangup() { this._setState(this.current && this.current.connectedAt ? "ended" : (this.current && this.current.role === "caller" ? "ended" : "declined")); }

  async _setState(state) {
    const cur = this.current;
    if (!cur) return;
    try { await this.F.updateDoc(this._ref(cur.id), { state }); } catch {}
    this._finish(state);
  }

  setMuted(m) {
    if (this.local) this.local.getAudioTracks().forEach((t) => (t.enabled = !m));
  }

  _connected() {
    if (!this.current || this.current.connectedAt) return;
    this.current.connectedAt = Date.now();
    clearTimeout(this.ringTimer);
    this.ui.connected();
  }

  _cleanup() {
    clearTimeout(this.ringTimer);
    this.unsubs.forEach((u) => { try { u(); } catch {} });
    this.unsubs = [];
    try { this.local && this.local.getTracks().forEach((t) => t.stop()); } catch {}
    try { this.pc && this.pc.close(); } catch {}
    this.pc = null; this.local = null;
  }

  _finish(state, silent) {
    const cur = this.current;
    if (!cur || cur.finished) return;
    cur.finished = true;
    const dur = cur.connectedAt ? Math.round((Date.now() - cur.connectedAt) / 1000) : 0;
    this._cleanup();
    this.current = null;
    if (!silent) this.ui.ended({ role: cur.role, state, dur, connected: !!cur.connectedAt });
    else this.ui.ended({ role: cur.role, state: "failed", dur: 0, connected: false, silent: true });
  }
}
