// Orchestrates the elder screen: listen -> transcribe -> think -> speak -> listen again.
// Lives outside React so async flows never see stale state. `gen` cancels superseded flows.
import { api } from './api.js';
import { Speaker } from './speaker.js';
import { Mic, recordUtterance, watchBargeIn, browserRecognize, srSupported } from './listen.js';
import { chime, Ringer, unlockSounds } from './sounds.js';
import { uiText } from '../../../shared/phrases.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const ls = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

export class ElderController {
  constructor(setUi) {
    this.setUi = setUi;
    this.gen = 0;
    this.phase = 'idle';
    this.speaker = new Speaker();
    this.mic = new Mic();
    this.ringer = new Ringer();
    this.state = null;
    this.config = null;
    this.setup = null;
    this.lang = 'hi';
    this.listenHandle = null;
    this.unlocked = false;
    this.forceOffline = false;
    this.bargeInEnabled = ls.get('saathi.bargein', true);
    this.ringingId = null;
  }

  ui(patch) {
    if (patch.phase) this.phase = patch.phase;
    this.setUi((prev) => ({ ...prev, ...patch }));
  }
  t(key) {
    return uiText(this.state?.lang || this.lang, key, { name: this.setup?.address_as, family: this.setup?.family_name });
  }
  isOffline() { return this.forceOffline || !navigator.onLine; }
  get usesRecorder() { return this.config?.providers?.stt && this.config.providers.stt !== 'browser'; }

  // ---------------- lifecycle ----------------
  async boot() {
    try {
      this.config = await api.config();
      this.setup = this.config.setup;
      ls.set('saathi.setup', this.setup);
    } catch {
      this.config = { providers: { stt: 'browser', tts: 'browser', llm: false }, offline: true };
      this.setup = ls.get('saathi.setup', { address_as: 'ji', family_name: 'family', family_phone: '', preferred_lang: 'hi' });
    }
    this.speaker.tts = this.config.providers.tts;
    this.lang = this.setup.preferred_lang || 'hi';
    this.ui({ lang: this.lang, setup: this.setup, providers: this.config.providers, srOk: srSupported() });
    this.refreshOfflineClip();
    this.flushQueue();
    this.onOnline = () => this.flushQueue();
    window.addEventListener('online', this.onOnline);
    // Listen for check-in calls every 3 s while the screen is visible (no polling from background tabs).
    this.poll = setInterval(() => document.visibilityState === 'visible' && this.checkPending(), 3000);
  }

  /** Try to start without a tap. Browsers usually require one gesture first; then we wait for it. */
  async autoStart() {
    let canPlay = false;
    try {
      const probe = new (window.AudioContext || window.webkitAudioContext)();
      canPlay = probe.state === 'running';
      probe.close();
    } catch {}
    if (canPlay || navigator.userActivation?.hasBeenActive) {
      await this.unlock();
      this.begin('ask');
    } else {
      this.ui({ needsTap: true });
    }
  }

  destroy() {
    this.gen++;
    clearInterval(this.poll);
    window.removeEventListener('online', this.onOnline);
    this.stopAll();
    this.ringer.stop();
    this.mic.close();
  }

  async unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    this.speaker.unlock();
    unlockSounds();
    this.ui({ needsTap: false });
    if (this.usesRecorder) {
      // Ask for the mic in the background: never block typed input or the first tap on the permission prompt.
      this.mic.open().catch((e) => this.ui({ micError: micErrorText(e) }));
    }
  }

  stopAll() {
    this.speaker.stop();
    this.listenHandle?.cancel();
    this.listenHandle = null;
  }

  // ---------------- user actions ----------------
  async tap() {
    await this.unlock();
    const p = this.phase;
    if (p === 'speaking') { this.bargeRequested = true; this.speaker.stop(); return; }
    if (p === 'listening') { this.listenHandle?.finish(); return; }
    if (p === 'thinking' || p === 'ringing') return;
    this.begin('ask');
  }

  async typed(text, extra = {}) {
    await this.unlock();
    const g = ++this.gen;
    this.stopAll();
    if (!this.state || this.state.done) { this.state = null; this.sessionId = uuid(); }
    return this.process({ type: 'speech', text, confidence: extra.confidence ?? 1, lowVolume: !!extra.lowVolume, fromButton: !!extra.fromButton }, g);
  }

  async simulateSilence() {
    await this.unlock();
    const g = ++this.gen;
    this.stopAll();
    if (!this.state || this.state.done) return;
    return this.process({ type: 'silence' }, g);
  }

  answerYesNo(yes) {
    return this.typed(yes ? 'haan' : 'nahi', { fromButton: true });
  }

  closeCard() {
    this.gen++;
    this.stopAll();
    this.state = null;
    this.ui({ card: null, yesno: false, phase: 'idle', caption: '', heard: '' });
  }

  dial(kind) {
    const num = kind === '1930' ? '1930' : this.setup?.family_phone;
    if (!num) return;
    window.location.href = `tel:${num.replace(/\s/g, '')}`;
  }

  // ---------------- conversation ----------------
  async begin(mode = 'ask', checkinId = null) {
    const g = ++this.gen;
    this.stopAll();
    this.state = null;
    this.sessionId = uuid();
    this.ui({ phase: 'thinking', card: null, yesno: false, caption: '', heard: '', interim: '', debug: null });
    if (this.isOffline()) return this.offline(g);
    let res;
    try {
      res = await api.start({ mode, checkinId, sessionId: this.sessionId }, { timeout: 10000 });
    } catch {
      return g === this.gen && this.offline(g);
    }
    return this.run(res, g);
  }

  async run(res, g) {
    if (g !== this.gen) return;
    this.state = res.state;
    this.ui({ card: res.card || null, yesno: !!res.yesno, debug: res.debug || null, lang: res.state.lang, status: res.status });
    this.flushQueue();
    // Fetch every sentence's voice in parallel so the 2nd sentence doesn't wait for its own download.
    for (const s of res.say || []) this.speaker.fetchAudio(s.text, s.lang, s.rate ?? 0.9);
    for (const s of res.say || []) {
      const r = await this.sayWithBargeIn(s, g);
      if (g !== this.gen) return;
      if (r === 'barge') return this.listenTurn(g);
    }
    if (res.dial) this.dial(res.dial);
    if (res.listen) return this.listenTurn(g);
    this.ui({ phase: res.card ? 'verdict' : 'idle', interim: '' });
  }

  async sayWithBargeIn(s, g) {
    this.ui({ phase: 'speaking', caption: s.text, speakingLang: s.lang });
    this.bargeRequested = false;
    let barged = false, off = null, openedForBarge = false;
    if (this.bargeInEnabled && this.unlocked) {
      try {
        if (!this.mic.isOpen) { await this.mic.open(); openedForBarge = true; }
        off = watchBargeIn(this.mic, () => { barged = true; this.speaker.stop(); });
      } catch {}
    }
    const r = await this.speaker.speak(s);
    off?.();
    if (openedForBarge && !this.usesRecorder) this.mic.close(); // free the mic for SpeechRecognition
    this.ui({ ttsEngine: this.speaker.lastEngine });
    if (g !== this.gen) return 'cancelled';
    if (barged || this.bargeRequested) return 'barge';
    return r;
  }

  async listenTurn(g) {
    if (g !== this.gen) return;
    this.ui({ phase: 'listening', interim: '' });
    let heard;
    if (this.usesRecorder) {
      if (!this.mic.isOpen) {
        try { await this.mic.open(); } catch (e) { this.ui({ phase: 'idle', micError: micErrorText(e) }); return; }
      }
      const h = recordUtterance(this.mic);
      this.listenHandle = h;
      heard = await h.promise;
    } else if (srSupported()) {
      if (this.isOffline()) return this.offline(g);
      const h = browserRecognize({ lang: this.state?.lang || this.lang, onInterim: (t) => this.ui({ interim: t }) });
      this.listenHandle = h;
      heard = await h.promise;
    } else {
      this.ui({ phase: this.state?.card ? 'verdict' : 'idle', micError: 'This browser has no speech recognition. Use Chrome, add a Sarvam/OpenAI key, or use debug mode (?debug=1).' });
      return;
    }
    this.listenHandle = null;
    if (g !== this.gen || heard.type === 'cancelled') return;
    if (heard.type === 'error') {
      if (this.isOffline()) return this.offline(g);
      if (heard.error === 'network') {
        // Chrome's speech service can fail while the phone is online. Only go "offline" if our server is unreachable too.
        const serverUp = await api.config().then(() => true, () => false);
        if (g !== this.gen) return;
        if (!serverUp) return this.offline(g);
        this.ui({
          phase: this.state?.card ? 'verdict' : 'idle',
          micError: "The browser's speech service is unreachable. Add a Sarvam or OpenAI key in .env (recommended), try Chrome on Android, or use debug mode to type.",
        });
        return;
      }
      if (heard.error === 'not-allowed' || heard.error === 'service-not-allowed') {
        this.ui({ phase: 'idle', micError: 'Microphone permission was blocked. Allow it in the browser and tap the mic.' });
        return;
      }
      heard = { type: 'speech', text: '' }; // treat as noise
    }
    return this.process(heard, g);
  }

  async process(heard, g) {
    this.ui({ phase: 'thinking', interim: '' });
    chime();
    if (this.isOffline()) return this.offline(g);
    const ctrl = new AbortController();
    let fillerOn = false;
    const t4 = setTimeout(() => {
      if (g !== this.gen) return;
      fillerOn = true;
      this.speaker.speak({ text: this.t('filler'), lang: this.state?.lang || this.lang, rate: this.config?.rate || 1 });
    }, 4000);
    const t10 = setTimeout(() => ctrl.abort(), 10000);
    let res;
    try {
      let input;
      if (heard.type === 'silence') input = { type: 'silence' };
      else if (heard.wav) {
        let st = { text: '' };
        try { st = await api.stt(heard.wav, ctrl.signal); } catch (e) {
          if (e.offline || ctrl.signal.aborted) throw e;
          if (e.status === 429) {
            // Daily Sarvam budget used up (public demo protection): continue with the browser's free speech services.
            this.config.providers = { ...this.config.providers, stt: 'browser', tts: 'browser' };
            this.speaker.tts = 'browser';
            this.mic.close();
            this.ui({ providers: this.config.providers, micError: null });
          }
        }
        input = { type: 'speech', text: st.text || '', lang: st.lang, confidence: st.confidence, lowVolume: heard.lowVolume };
        this.ui({ sttInfo: st.provider ? `${st.provider} · ${st.lang || '?'} · ${st.ms} ms` : 'stt failed' });
      } else {
        input = { type: 'speech', text: heard.text || '', confidence: heard.confidence, lowVolume: !!heard.lowVolume, fromButton: heard.fromButton };
      }
      if (input.text) { this.ui({ heard: input.text }); this.lastHeard = input.text; }
      if (!this.state || this.state.done) {
        const st = await api.start({ mode: 'ask', sessionId: this.sessionId || (this.sessionId = uuid()), silent: true }, { signal: ctrl.signal });
        this.state = st.state;
      }
      res = await api.turn({ state: this.state, input }, { signal: ctrl.signal });
    } catch {
      clearTimeout(t4); clearTimeout(t10);
      if (g !== this.gen) return;
      return this.offline(g);
    }
    clearTimeout(t4); clearTimeout(t10);
    if (fillerOn) this.speaker.stop();
    if (g !== this.gen) return;
    return this.run(res, g);
  }

  // ---------------- offline ----------------
  async refreshOfflineClip() {
    try {
      const c = await api.offlineClip();
      if (c?.text) { ls.set('saathi.offlineClip', c); this.offlineClip = c; }
    } catch {}
    if (!this.offlineClip) this.offlineClip = ls.get('saathi.offlineClip');
  }

  async offline(g) {
    if (g !== this.gen) return;
    const clip = this.offlineClip || ls.get('saathi.offlineClip') || { text: uiText(this.lang, 'offline_clip'), lang: this.lang };
    this.ui({ phase: 'speaking', offline: true, yesno: false, caption: clip.text, card: { risk: 'OFFLINE', text: clip.text, buttons: ['family', '1930'], primary: 'family' } });
    this.queueAlert();
    await this.speaker.speak({ text: clip.text, lang: clip.lang || this.lang, rate: clip.rate || this.config?.rate || 1 }, { audioSrc: clip.audio ? `data:audio/wav;base64,${clip.audio}` : null });
    if (g === this.gen) this.ui({ phase: 'verdict' });
  }

  queueAlert() {
    const q = ls.get('saathi.queue', []);
    q.push({ id: uuid(), created_at: Date.now(), lang: this.state?.lang || this.lang });
    ls.set('saathi.queue', q.slice(-20));
    this.ui({ queued: q.length });
  }

  async flushQueue() {
    if (this.isOffline()) return;
    if (this.flushing) return;
    const q = ls.get('saathi.queue', []);
    if (!q.length) return;
    this.flushing = true;
    ls.set('saathi.queue', []); // take the items so a concurrent flush can't resend them
    try {
      await api.offlineAlerts(q);
      this.ui({ queued: 0, offline: false });
    } catch {
      ls.set('saathi.queue', [...q, ...ls.get('saathi.queue', [])].slice(-20)); // put back for next time
    } finally {
      this.flushing = false;
    }
  }

  // ---------------- check-in calls (Flow B) ----------------
  async checkPending() {
    if (this.ringingId || this.isOffline()) return;
    const busy = this.phase === 'listening' || this.phase === 'speaking' || this.phase === 'thinking';
    if (busy && this.state && !this.state.done) return;
    if (this.phase === 'verdict' && this.state && !this.state.done) return;
    try {
      const r = await api.pending();
      if (r.checkin && !this.ringingId) this.ring(r.checkin);
    } catch {}
  }

  ring(c) {
    this.gen++;
    this.stopAll();
    this.ringingId = c.id;
    this.ui({ phase: 'ringing', card: null, yesno: false, caption: '' });
    this.ringer.start();
    clearTimeout(this.ringTimer);
    this.ringTimer = setTimeout(async () => {
      this.ringer.stop();
      const id = this.ringingId;
      this.ringingId = null;
      this.ui({ phase: 'idle' });
      try { await api.noAnswer(id); } catch {}
    }, 30000);
  }

  async answer() {
    clearTimeout(this.ringTimer);
    this.ringer.stop();
    const id = this.ringingId;
    this.ringingId = null;
    await this.unlock();
    api.answer(id).catch(() => {});
    return this.begin('checkin', id);
  }

  // ---------------- one-click scripted demo (debug mode) ----------------
  async waitSettled(timeoutMs = 40000) {
    const t0 = Date.now();
    await sleep(500);
    while (Date.now() - t0 < timeoutMs) {
      if (['listening', 'verdict', 'idle'].includes(this.phase)) return;
      await sleep(250);
    }
  }

  async autoDemo(tests, onStatus) {
    if (this.autoRunning) { this.autoRunning = false; return; }
    this.autoRunning = true;
    await this.unlock();
    for (const test of tests) {
      if (!this.autoRunning) break;
      onStatus?.(`${test.id} · ${test.lang} · expect: ${test.expect}`);
      this.closeCard();
      await sleep(600);
      if (test.offline) {
        this.forceOffline = true;
        await this.begin('ask');
        await this.waitSettled();
        await sleep(2500);
        this.forceOffline = false;
        this.flushQueue();
        continue;
      }
      if (test.checkin) {
        await api.checkinNow().catch(() => {});
        const t0 = Date.now();
        while (this.phase !== 'ringing' && Date.now() - t0 < 9000) await sleep(300);
        await sleep(1500);
        if (this.phase === 'ringing') { this.answer(); await this.waitSettled(); }
      }
      for (const step of test.steps) {
        if (!this.autoRunning) break;
        this.typed(step);
        await this.waitSettled();
        await sleep(1200);
      }
      await sleep(2500);
    }
    this.autoRunning = false;
    onStatus?.(null);
  }

  setBargeIn(on) {
    this.bargeInEnabled = on;
    ls.set('saathi.bargein', on);
  }
}

function micErrorText(e) {
  const n = e?.name || '';
  if (n === 'NotAllowedError') return 'Microphone permission was blocked. Allow it in the browser and tap the mic.';
  if (n === 'NotFoundError') return 'No microphone found on this device.';
  if (!window.isSecureContext) return 'The microphone needs HTTPS (or localhost). Open the HTTPS link on your phone.';
  return `Microphone error: ${e?.message || e}`;
}
