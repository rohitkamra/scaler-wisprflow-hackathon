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
  llmProvider() === 'sarvam' ? process.env.SARVAM_LLM_MODEL || 'sarvam-105b-conversations'
  : llmProvider() === 'openai' ? process.env.OPENAI_MODEL || 'gpt-5-mini'
  : null;
const MODEL = () => process.env.OPENAI_MODEL || 'gpt-5-mini';

// System prompt from the spec — used as-is.
const SYSTEM_PROMPT =
  'You are Saathi, a scam-protection assistant for elderly Indians. Analyse what the elder reports about a call. Scams to recognise: digital arrest, fake police/CBI/customs/TRAI, courier-drugs parcel, KYC expiry, electricity disconnection, bank OTP, fake investment or trading tips, relative-in-trouble or voice-clone calls. The elder may speak any Indian language, a dialect, or mixed languages; interpret meaning, not exact words. Return only JSON matching the schema. Replies must be in the elder\'s language and native script, at most 2 short sentences (3 for a verdict), simple, respectful, calm. Never say a call is safe or genuine. Never give instructions that help make a payment.';

const SCHEMA_NOTES = `Return JSON with exactly these keys:
{"language":"hi|en|te|ta|mr|bn|gu|kn|ml|pa|or",
 "risk":"SCAM|SUSPICIOUS|NO_SIGNS|UNCLEAR|URGENT",
 "red_flags":[subset of AUTHORITY,COURIER,THREAT,DIGITAL_ARREST,MONEY_REQUEST,CRED_REQUEST,REMOTE_APP,ISOLATION,ALREADY_LOST],
 "caller_claimed_identity":"short English or null",
 "scammer_on_line_now":true|false,
 "needs_confirmation":"a red_flags name or null",
 "next_question":{"topic":"Q1|Q2|Q3|OTHER","text":"ONE short question in the elder's language and script"} or null,
 "explain":"1-2 short sentences in the elder's language and script: WHY you think so, in plain words, and what to do",
 "family_summary_en":"one English line: what happened",
 "elder_words_en":"English translation of what the elder said, joined with ' / '",
 "family_next_steps_en":["at most 3 short, specific English steps for the family for THIS case"]}
How to judge (be practical, like a careful grandchild, not paranoid):
- Ordinary calls are NO_SIGNS: family/friends, a bank confirming something the elder asked for, an expected delivery, a doctor. Merely mentioning police, a bank, money or an OTP is NOT a scam.
- SCAM needs a clear pattern: caller ASKED for money / OTP / PIN / an app install, OR threatened arrest/blocking/case, OR demanded secrecy / staying on a video call, together with a claimed authority or pressure. "Digital arrest" is always SCAM.
- SUSPICIOUS: some warning signs but not clear yet. UNCLEAR: you need more facts.
- URGENT only if the elder says THEY already paid / transferred or shared an OTP/PIN.
- Flags must be what the elder actually reported. MONEY_REQUEST/CRED_REQUEST only if the caller ASKED for it.
- Dialects (Marwari, Bhojpuri, Haryanvi...) are Hindi: interpret the meaning. Hinglish = "hi".
- next_question: the single most useful thing still unknown (Q1 = who they claimed to be, Q2 = did they ask for money/OTP/PIN/app, Q3 = secrecy or stay on video call, OTHER = anything else). Not one already asked. null if nothing useful is left.
- explain: max 2 short sentences about THIS call (why). Don't add a generic "don't share OTP" reminder (Saathi adds one). Never say the call is safe or genuine; never help make a payment. Keep English words like police, CBI, OTP, bank.`;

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
      max_tokens: 600,
      ...(llmModel() === 'sarvam-105b' ? { reasoning_effort: null } : {}), // no hidden 'thinking' tokens: cheaper + faster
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
    questions_left: Math.max(0, 3 - state.asked.length),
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
