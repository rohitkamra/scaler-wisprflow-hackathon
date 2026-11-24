// Step 2 of scam detection: AI judgment (may only RAISE risk). Also used for translation.
// Provider: Sarvam (sarvam-105b + Sarvam Translate) when SARVAM_API_KEY is set, else OpenAI if OPENAI_API_KEY is set.
import { LANGS } from '../shared/phrases.js';

export const llmProvider = () =>
  process.env.DISABLE_LLM ? null
  : (process.env.LLM_PROVIDER === 'openai' && process.env.OPENAI_API_KEY) ? 'openai'
  : process.env.SARVAM_API_KEY ? 'sarvam'
  : process.env.OPENAI_API_KEY ? 'openai'
  : null;
export const llmEnabled = () => !!llmProvider();
export const llmModel = () =>
  llmProvider() === 'sarvam' ? process.env.SARVAM_LLM_MODEL || 'sarvam-105b'
  : llmProvider() === 'openai' ? process.env.OPENAI_MODEL || 'gpt-5-mini'
  : null;
const MODEL = () => process.env.OPENAI_MODEL || 'gpt-5-mini';

// System prompt from the spec — used as-is.
const SYSTEM_PROMPT =
  'You are Saathi, a scam-protection assistant for elderly Indians. Analyse what the elder reports about a call. Scams to recognise: digital arrest, fake police/CBI/customs/TRAI, courier-drugs parcel, KYC expiry, electricity disconnection, bank OTP, fake investment or trading tips, relative-in-trouble or voice-clone calls. The elder may speak any Indian language, a dialect, or mixed languages; interpret meaning, not exact words. Return only JSON matching the schema. Replies must be in the elder\'s language and native script, at most 2 short sentences (3 for a verdict), simple, respectful, calm. Never say a call is safe or genuine. Never give instructions that help make a payment.';

const SCHEMA_NOTES = `Output JSON schema (all keys required):
{
  "language": "hi | en | te | ta | mr | bn | gu | kn | ml | pa | or",
  "risk": "SCAM | SUSPICIOUS | NO_SIGNS | UNCLEAR | URGENT",
  "red_flags": ["AUTHORITY","COURIER","THREAT","MONEY","CREDENTIALS","REMOTE_APP","ISOLATION","ALREADY_LOST"],
  "caller_claimed_identity": "string or null",
  "asked_for": ["money","otp","app_install","stay_on_call","secrecy"],
  "scammer_on_line_now": true | false,
  "needs_confirmation": "a red_flags category name or null",
  "next_question": "Q1 | Q2 | Q3 | null",
  "reply_text": "string, in the elder's language",
  "family_summary_en": "one line in English",
  "elder_words_en": "faithful English translation of everything the elder said, joined with ' / '"
}
Notes:
- The speaker may use Rajasthani/Marwari, Bhojpuri, Haryanvi or other dialect words transcribed as Hindi; interpret the meaning and use language "hi" for these.
- "language" = dominant language of the elder's LAST utterance. Hindi-English mix (Hinglish) = "hi".
- URGENT = the elder says they ALREADY paid/transferred money or shared an OTP/PIN.
- NO_SIGNS = the call described is clearly ordinary (family, friend, known person, nothing about money, OTP, threats, apps or secrecy). UNCLEAR only if the report is too vague to judge.
- You receive rule_check. Never return a risk lower than rule_check.risk.
- needs_confirmation: only if the transcript looks garbled/misheard AND a red flag is uncertain; else null.
- Q1 = who did they claim to be; Q2 = did they ask for money/OTP/PIN/app; Q3 = secrecy / stay on video call. Only suggest a question whose answer is still unknown.
- family_summary_en: e.g. "Caller claimed to be CBI, said Aadhaar linked to money laundering, asked them to stay on video call. Saathi told them to hang up." Refer to the elder as "them".`;

const parseJson = (txt) => {
  const t = String(txt || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(t); } catch { const m = t.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : {}; }
};

async function sarvamChat(messages, { timeoutMs = Number(process.env.LLM_TIMEOUT_MS || 7000) } = {}) {
  const res = await fetch('https://api.sarvam.ai/v1/chat/completions', {
    method: 'POST',
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: llmModel(),
      messages,
      response_format: { type: 'json_object' },
      temperature: 0.2,
      max_tokens: 900,
      reasoning_effort: null, // thinking off: ~0.5 s replies, needed for a live voice conversation
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Sarvam LLM ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const j = await res.json();
  return parseJson(j.choices?.[0]?.message?.content);
}

async function chat(messages, opts = {}) {
  if (llmProvider() === 'sarvam') return sarvamChat(messages, opts);
  return openaiChat(messages, opts);
}

async function openaiChat(messages, { timeoutMs = Number(process.env.OPENAI_TIMEOUT_MS || 7000) } = {}) {
  const body = { model: MODEL(), messages, response_format: { type: 'json_object' } };
  const effort = process.env.OPENAI_REASONING_EFFORT ?? 'minimal';
  if (effort && /^(gpt-5|o\d)/.test(MODEL())) body.reasoning_effort = effort;
  const call = (b) =>
    fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(b),
      signal: AbortSignal.timeout(timeoutMs),
    });
  let res = await call(body);
  if (res.status === 400 && body.reasoning_effort) {
    delete body.reasoning_effort; // model doesn't accept it
    res = await call(body);
  }
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const j = await res.json();
  return parseJson(j.choices?.[0]?.message?.content);
}

export async function analyzeWithLLM({ state, setup, rule, lastUtterance, langGuess, confidence }) {
  const payload = {
    elder_setup: {
      address_as: setup.address_as,
      preferred_language: setup.preferred_lang,
      family_contact_name: setup.family_name,
    },
    conversation: state.turns.map((t) => ({ speaker: t.role === 'elder' ? 'elder' : 'saathi', text: t.text })),
    last_elder_utterance: lastUtterance,
    language_guess_from_script: langGuess,
    speech_to_text_confidence: confidence ?? null,
    rule_check: rule,
    questions_already_asked: state.asked,
  };
  const t0 = Date.now();
  const out = await chat([
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'system', content: SCHEMA_NOTES },
    { role: 'user', content: JSON.stringify(payload) },
  ]);
  out._ms = Date.now() - t0;
  return out;
}

export async function translate(text, lang, from = 'en') {
  if (llmProvider() === 'sarvam') {
    const res = await fetch('https://api.sarvam.ai/translate', {
      method: 'POST',
      headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: text.slice(0, 1900),
        source_language_code: LANGS[from]?.sarvam || 'en-IN',
        target_language_code: LANGS[lang]?.sarvam || 'hi-IN',
        model: 'sarvam-translate:v1',
        speaker_gender: 'Female',
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(`Sarvam translate ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return (await res.json()).translated_text;
  }
  const name = LANGS[lang]?.en || lang;
  const out = await chat(
    [
      {
        role: 'system',
        content: `Translate the message into ${name}, in its native script, for an elderly listener. Warm, respectful (formal "you"), simple everyday words, same meaning, same length. Keep these words in English as commonly spoken: police, CBI, OTP, PIN, bank, UPI, app, video call, 1930. Keep person names unchanged. Return JSON {"text": "..."}.`,
      },
      { role: 'user', content: text },
    ],
    { timeoutMs: 6000 }
  );
  return out.text;
}
