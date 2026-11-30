// Text-to-speech: Sarvam audio from the server when available, else the browser's speechSynthesis.
import { LANGS } from '../../../shared/phrases.js';

const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
const FEMALE_HINTS = ['female', 'woman', 'lekha', 'veena', 'kalpana', 'swara', 'heera', 'neerja', 'aditi', 'priya', 'shruti', 'geeta', 'google हिन्दी', 'google'];

function pickVoice(lang) {
  if (!('speechSynthesis' in window)) return null;
  const bcp = (LANGS[lang]?.bcp || 'hi-IN').toLowerCase();
  const voices = speechSynthesis.getVoices();
  const exact = voices.filter((v) => v.lang.toLowerCase().replace('_', '-') === bcp);
  const prefix = voices.filter((v) => v.lang.toLowerCase().startsWith(bcp.split('-')[0]));
  const pool = exact.length ? exact : prefix;
  if (!pool.length) return null;
  for (const h of FEMALE_HINTS) {
    const v = pool.find((x) => x.name.toLowerCase().includes(h));
    if (v) return v;
  }
  return pool[0];
}

export function hasVoiceFor(lang) {
  return !!pickVoice(lang);
}

export class Speaker {
  constructor() {
    this.audio = typeof Audio !== 'undefined' ? new Audio() : null;
    this.cache = new Map();
    this.tts = 'browser';
    this._resolve = null;
    this.token = null;
    this.lastEngine = null;
    if ('speechSynthesis' in window) speechSynthesis.getVoices(); // warm up voice list
  }
  unlock() {
    try { this.audio.src = SILENT_WAV; this.audio.play().catch(() => {}); } catch {}
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch {}
  }
  /** Cached by text; the cache holds the in-flight promise so a prefetch and a speak() share one request. */
  fetchAudio(text, lang, rate) {
    const key = `${lang}|${rate}|${text}`;
    if (this.cache.has(key)) return this.cache.get(key);
    if (this.tts !== 'sarvam' || !navigator.onLine) return Promise.resolve(null);
    const p = (async () => {
      try {
        const r = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, lang, rate }),
          signal: AbortSignal.timeout(7000),
        });
        if (!r.ok) return null;
        const j = await r.json();
        const b64 = j.audio || j.audios?.[0]; // our JSON, or Sarvam's passed straight through
        if (!b64) return null;
        return `data:${j.mime || 'audio/wav'};base64,${b64}`;
      } catch {
        return null;
      }
    })();
    this.cache.set(key, p);
    p.then((src) => { if (!src) this.cache.delete(key); }); // don't cache failures
    if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value);
    return p;
  }
  /** Resolves 'done' | 'stopped' | 'error'. */
  async speak({ text, lang = 'hi', rate = 0.9 }, { audioSrc = null } = {}) {
    this.stop();
    const token = {};
    this.token = token;
    const src = audioSrc || (await this.fetchAudio(text, lang, rate));
    if (this.token !== token) return 'stopped';
    if (src) {
      const r = await this.playSrc(src);
      if (r !== 'blocked' && r !== 'error') { this.lastEngine = 'sarvam'; return r; }
      if (this.token !== token) return 'stopped';
    }
    this.lastEngine = 'browser';
    return this.synth(text, lang, rate);
  }
  playSrc(src) {
    return new Promise((res) => {
      const a = this.audio;
      this._resolve = res;
      a.onended = () => { this._resolve = null; res('done'); };
      a.onerror = () => { this._resolve = null; res('error'); };
      a.src = src;
      a.volume = 1;
      a.play().catch(() => { this._resolve = null; res('blocked'); });
    });
  }
  synth(text, lang, rate) {
    return new Promise((res) => {
      if (!('speechSynthesis' in window)) return res('error');
      const u = new SpeechSynthesisUtterance(text);
      u.lang = LANGS[lang]?.bcp || 'hi-IN';
      u.rate = rate;
      u.volume = 1;
      const v = pickVoice(lang);
      if (v) u.voice = v;
      const fin = (r) => { clearTimeout(this._safety); if (this._resolve === fin) this._resolve = null; res(r); };
      this._resolve = fin;
      u.onend = () => fin('done');
      u.onerror = (e) => fin(e.error === 'interrupted' || e.error === 'canceled' ? 'stopped' : 'error');
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
      // Some browsers never fire onend — don't hang the conversation.
      this._safety = setTimeout(() => fin('done'), 2500 + (text.length * 110) / rate);
    });
  }
  stop() {
    this.token = null;
    try { this.audio?.pause(); } catch {}
    try { speechSynthesis.cancel(); } catch {}
    clearTimeout(this._safety);
    if (this._resolve) { const r = this._resolve; this._resolve = null; r('stopped'); }
  }
}
