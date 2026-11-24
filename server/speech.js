// Speech-to-text (Sarvam -> OpenAI fallback) and text-to-speech (Sarvam; browser fallback on client).
import { LANGS } from '../shared/phrases.js';

const sarvamKey = () => process.env.SARVAM_API_KEY;
const openaiKey = () => process.env.OPENAI_API_KEY;

export function providers() {
  return {
    stt: sarvamKey() ? 'sarvam' : openaiKey() ? 'openai' : 'browser',
    tts: sarvamKey() ? 'sarvam' : 'browser',
    llm: !!openaiKey() && !process.env.DISABLE_LLM,
    llmModel: openaiKey() ? process.env.OPENAI_MODEL || 'gpt-5-mini' : null,
  };
}

const fromSarvamLang = (code) => {
  const base = (code || '').split('-')[0];
  return base === 'od' ? 'or' : base || null;
};

async function sarvamSTT(buf) {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: 'audio/wav' }), 'speech.wav');
  fd.append('model', process.env.SARVAM_STT_MODEL || 'saarika:v2.5');
  fd.append('language_code', 'unknown'); // automatic language detection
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
  const body = {
    text,
    target_language_code: LANGS[lang]?.sarvam || 'hi-IN',
    speaker: process.env.SARVAM_TTS_SPEAKER || 'anushka',
    model: process.env.SARVAM_TTS_MODEL || 'bulbul:v2',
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
