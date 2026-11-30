// Speech-to-text (Sarvam -> OpenAI fallback) and text-to-speech (Sarvam; browser fallback on client).
import { LANGS } from '../shared/phrases.js';
import { llmEnabled, llmModel, llmProvider } from './ai.js';
import { takePaid } from './budget.js';

const sarvamKey = () => process.env.SARVAM_API_KEY;
const openaiKey = () => process.env.OPENAI_API_KEY;

export function providers(exhausted = false) {
  if (exhausted) return { stt: 'browser', tts: 'browser', llm: false, llmProvider: null, llmModel: null, budgetExhausted: true };
  return {
    stt: sarvamKey() ? 'sarvam' : openaiKey() ? 'openai' : 'browser',
    tts: sarvamKey() ? 'sarvam' : 'browser',
    llm: llmEnabled(),
    llmProvider: llmProvider(),
    llmModel: llmModel(),
  };
}

const fromSarvamLang = (code) => {
  const base = (code || '').split('-')[0];
  return base === 'od' ? 'or' : base || null;
};

const KEYTERMS = JSON.stringify(['CBI', 'OTP', 'PIN', 'police', 'Aadhaar', 'parcel', 'courier', 'FedEx', 'UPI', 'AnyDesk', 'digital arrest', 'money laundering', 'video call', 'FIR', 'warrant', 'customs', 'TRAI', 'RBI']);

async function sarvamSTT(buf) {
  const model = process.env.SARVAM_STT_MODEL || 'saaras:v4';
  try {
    return await sarvamSTTWith(buf, model);
  } catch (e) {
    if (model === 'saarika:v2.5') throw e;
    console.warn(`[stt] ${model} failed, retrying with saarika:v2.5:`, e.message);
    return sarvamSTTWith(buf, 'saarika:v2.5');
  }
}

async function sarvamSTTWith(buf, model) {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: 'audio/wav' }), 'speech.wav');
  fd.append('model', model);
  fd.append('language_code', 'unknown'); // automatic language detection
  if (model.startsWith('saaras')) {
    fd.append('mode', 'transcribe');
    if (model === 'saaras:v4') fd.append('keyterms', KEYTERMS); // bias towards scam vocabulary
  }
  const res = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST',
    headers: { 'api-subscription-key': sarvamKey() },
    body: fd,
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`Sarvam STT ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return { text: j.transcript || '', lang: fromSarvamLang(j.language_code), confidence: null, provider: 'sarvam' };
}

async function openaiSTT(buf) {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: 'audio/wav' }), 'speech.wav');
  fd.append('model', process.env.OPENAI_STT_MODEL || 'gpt-4o-mini-transcribe');
  fd.append('prompt', 'An elderly Indian person describing a phone call. May be Hindi, English, Hinglish, Telugu or another Indian language. Words like police, CBI, OTP, bank, parcel, courier, Aadhaar, UPI are common.');
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${openaiKey()}` },
    body: fd,
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`OpenAI STT ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return { text: j.text || '', lang: null, confidence: null, provider: 'openai' };
}

/** Audio is processed in memory only — never written to disk. */
export async function transcribe(buf) {
  const errors = [];
  if ((sarvamKey() || openaiKey()) && !(await takePaid('stt'))) {
    const e = new Error('Daily speech budget used up: switching to the browser\'s speech recognition');
    e.status = 429;
    throw e;
  }
  if (sarvamKey()) {
    try { return await sarvamSTT(buf); } catch (e) { errors.push(e.message); }
  }
  if (openaiKey()) {
    try { return await openaiSTT(buf); } catch (e) { errors.push(e.message); }
  }
  const err = new Error(errors.join(' | ') || 'No speech-to-text provider configured');
  err.status = 502;
  throw err;
}

const ttsCache = new Map();

export async function synthesize(text, lang = 'hi', pace = 0.9) {
  if (!sarvamKey()) return null;
  const key = `${lang}|${pace}|${text}`;
  if (ttsCache.has(key)) return ttsCache.get(key);
  if (!(await takePaid('tts'))) return null; // daily budget used: the browser voice takes over
  const body = {
    text,
    target_language_code: LANGS[lang]?.sarvam || 'hi-IN',
    speaker: process.env.SARVAM_TTS_SPEAKER || 'kavya_hi_conversational',
    model: process.env.SARVAM_TTS_MODEL || 'bulbul:v4-flash',
    pace,
    speech_sample_rate: 22050,
  };
  const res = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'api-subscription-key': sarvamKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Sarvam TTS ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  const audio = j.audios?.[0];
  if (!audio) throw new Error('Sarvam TTS returned no audio');
  const out = { audio, mime: 'audio/wav' };
  if (ttsCache.size > 300) ttsCache.delete(ttsCache.keys().next().value);
  ttsCache.set(key, out);
  return out;
}

/**
 * Voice for the browser, passed straight through from Sarvam (no JSON re-encoding of the large audio on our side,
 * which keeps Cloudflare's per-request CPU tiny). Returns a fetch Response with Sarvam's JSON ({audios: [...]}) or null.
 */
export async function synthesizeResponse(text, lang = 'hi', pace = 1) {
  if (!sarvamKey()) return null;
  if (!(await takePaid('tts'))) return null;
  const res = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'api-subscription-key': sarvamKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      target_language_code: LANGS[lang]?.sarvam || 'hi-IN',
      speaker: process.env.SARVAM_TTS_SPEAKER || 'kavya_hi_conversational',
      model: process.env.SARVAM_TTS_MODEL || 'bulbul:v4-flash',
      pace,
      speech_sample_rate: 22050,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Sarvam TTS ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}
