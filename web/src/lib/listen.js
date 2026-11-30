// Microphone, voice-activity detection (1.5 s silence = end of speech), WAV encoding, barge-in,
// and the browser SpeechRecognition fallback.
import { LANGS } from '../../../shared/phrases.js';

const FRAME = 2048;

export class Mic {
  constructor() {
    this.ctx = null;
    this.stream = null;
    this.listeners = new Set();
    this.level = 0;
    this.floor = 0.004; // adaptive noise floor (RMS)
  }
  get isOpen() { return !!this.stream; }
  get rate() { return this.ctx?.sampleRate || 48000; }
  async ensureCtx() {
    if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  open() {
    if (this.stream) return Promise.resolve();
    // One shared request: unlock() and listenTurn() may both ask for the mic at the same time.
    this.opening ||= this._open().finally(() => { this.opening = null; });
    return this.opening;
  }
  async _open() {
    const ctx = await this.ensureCtx();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    this.src = ctx.createMediaStreamSource(this.stream);
    this.proc = ctx.createScriptProcessor(FRAME, 1, 1);
    this.sink = ctx.createGain();
    this.sink.gain.value = 0;
    this.proc.onaudioprocess = (e) => {
      const d = e.inputBuffer.getChannelData(0);
      let s = 0;
      for (let i = 0; i < d.length; i++) s += d[i] * d[i];
      const rms = Math.sqrt(s / d.length);
      this.level = rms;
      if (!this.listeners.size) return;
      const copy = new Float32Array(d);
      this.listeners.forEach((fn) => fn(copy, rms));
    };
    this.src.connect(this.proc);
    this.proc.connect(this.sink);
    this.sink.connect(ctx.destination);
  }
  close() {
    try { this.src?.disconnect(); this.proc?.disconnect(); } catch {}
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.level = 0;
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}

/** Record one utterance. Resolves {type:'speech', wav, lowVolume} | {type:'silence'} | {type:'cancelled'}. */
export function recordUtterance(mic, { startTimeoutMs = 6000, endSilenceMs = 1500, maxMs = 15000 } = {}) {
  let done = false, resolveFn, off;
  const promise = new Promise((r) => (resolveFn = r));
  const frameMs = (FRAME / mic.rate) * 1000;
  let pre = [], chunks = [], speaking = false, run = 0, silent = 0, elapsed = 0, peak = 0;
  const thr = () => Math.max(0.012, mic.floor * 3);

  const finish = (mode) => {
    if (done) return;
    done = true;
    off?.();
    if (mode === 'cancel') return resolveFn({ type: 'cancelled' });
    if (!speaking) return resolveFn({ type: 'silence' });
    resolveFn({ type: 'speech', wav: encodeWav(chunks, mic.rate), lowVolume: peak < 0.03, peak, durationMs: chunks.length * frameMs });
  };

  off = mic.on((buf, rms) => {
    elapsed += frameMs;
    if (!speaking) {
      pre.push(buf);
      if (pre.length > Math.ceil(500 / frameMs)) pre.shift();
      if (rms > thr()) {
        run += frameMs;
        if (run >= 150) { speaking = true; chunks = pre.slice(); peak = rms; }
      } else {
        run = 0;
        mic.floor = Math.min(0.05, mic.floor * 0.97 + rms * 0.03);
      }
      if (!speaking && elapsed >= startTimeoutMs) finish();
    } else {
      chunks.push(buf);
      if (rms > peak) peak = rms;
      silent = rms < thr() * 0.9 ? silent + frameMs : 0;
      if (silent >= endSilenceMs || elapsed >= maxMs) finish();
    }
  });

  return {
    promise,
    finish: () => { if (!speaking && pre.length > 3) { speaking = true; chunks = pre.slice(); } finish(); },
    cancel: () => finish('cancel'),
    get speaking() { return speaking; },
  };
}

/** Calls cb once if the elder starts talking over Saathi. Ignores the first moments (speaker echo baseline). */
export function watchBargeIn(mic, cb, { graceMs = 700, sustainMs = 350 } = {}) {
  const frameMs = (FRAME / mic.rate) * 1000;
  let t = 0, run = 0, base = 0, n = 0, fired = false;
  const off = mic.on((_, rms) => {
    t += frameMs;
    if (t < graceMs) { base += rms; n++; return; }
    const thr = Math.max(0.07, (n ? base / n : 0) * 2.5, mic.floor * 8);
    if (rms > thr) {
      run += frameMs;
      if (run >= sustainMs && !fired) { fired = true; off(); cb(); }
    } else run = Math.max(0, run - frameMs / 2);
  });
  return off;
}

function encodeWav(chunks, inRate, outRate = 16000) {
  const len = chunks.reduce((a, c) => a + c.length, 0);
  const data = new Float32Array(len);
  let o = 0;
  for (const c of chunks) { data.set(c, o); o += c.length; }
  const ratio = inRate / outRate;
  const outLen = Math.floor(len / ratio);
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const a = Math.floor(i * ratio), b = Math.min(len, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = a; j < b; j++) sum += data[j];
    const v = b > a ? sum / (b - a) : 0;
    pcm[i] = Math.max(-1, Math.min(1, v)) * 0x7fff;
  }
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const w = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, outRate, true); v.setUint32(28, outRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  new Int16Array(buf, 44).set(pcm);
  return new Blob([buf], { type: 'audio/wav' });
}

// ---------- Browser SpeechRecognition (used when no Sarvam/OpenAI key) ----------
export const srSupported = () => typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);

export function browserRecognize({ lang = 'hi', startTimeoutMs = 6500, onInterim } = {}) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new SR();
  rec.lang = LANGS[lang]?.bcp || 'hi-IN';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finalText = '', lastText = '', conf = null, gotSpeech = false, done = false, cancelled = false, resolveFn;
  const promise = new Promise((r) => (resolveFn = r));
  const end = (val) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    try { rec.abort(); } catch {}
    resolveFn(val);
  };
  rec.onspeechstart = () => { gotSpeech = true; };
  rec.onresult = (e) => {
    let interim = '';
    finalText = '';
    for (let i = 0; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) { finalText += r[0].transcript; conf = r[0].confidence; } else interim += r[0].transcript;
    }
    gotSpeech = true;
    lastText = (finalText + ' ' + interim).trim();
    onInterim?.(lastText);
  };
  rec.onerror = (e) => {
    if (e.error === 'no-speech') end({ type: 'silence' });
    else if (e.error !== 'aborted') end({ type: 'error', error: e.error });
  };
  rec.onend = () => {
    if (cancelled) return end({ type: 'cancelled' });
    const t = (finalText || lastText || '').trim();
    end(t ? { type: 'speech', text: t, confidence: conf || 0.85 } : { type: 'silence' });
  };
  const timer = setTimeout(() => { if (!gotSpeech) end({ type: 'silence' }); }, startTimeoutMs);
  try { rec.start(); } catch (e) { end({ type: 'error', error: String(e.message || e) }); }
  return {
    promise,
    finish: () => { try { rec.stop(); } catch {} },
    cancel: () => { cancelled = true; end({ type: 'cancelled' }); },
  };
}
