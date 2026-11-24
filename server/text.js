// Text helpers: normalisation, language detection, yes/no classification.
import fs from 'fs';

const cfg = JSON.parse(fs.readFileSync(new URL('../config/redflags.json', import.meta.url), 'utf8'));

export const SUPPORTED = ['hi', 'en', 'te', 'ta', 'mr', 'bn', 'gu', 'kn', 'ml', 'pa', 'or'];

export function normalize(s) {
  return (s || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[‌‍​]/g, '')
    .replace(/़/g, '') // Devanagari nukta (फ़ -> फ)
    .replace(/ँ/g, 'ं') // chandrabindu -> anusvara (हाँ -> हां)
    .replace(/(?<=\S)\.(?=\S)/gu, '') // dotted acronyms: सी.बी.आई. -> सीबीआई, o.t.p -> otp
    .replace(/[।॥.,!?;:"“”‘’'`()\[\]{}\-–—_/\\|*~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SCRIPTS = [
  ['te', /[ఀ-౿]/g],
  ['ta', /[஀-௿]/g],
  ['bn', /[ঀ-৿]/g],
  ['gu', /[઀-૿]/g],
  ['pa', /[਀-੿]/g],
  ['kn', /[ಀ-೿]/g],
  ['ml', /[ഀ-ൿ]/g],
  ['or', /[଀-୿]/g],
  ['deva', /[ऀ-ॿ]/g],
  ['latin', /[a-zA-Z]/g],
];

const MARATHI = ['आहे', 'आहेत', 'नाही', 'मला', 'मी ', 'केला', 'केले', 'होते', 'सांगितल', 'काय', 'तुम्ही', 'आणि', 'पाहिजे', 'त्यांनी', 'बोलले', 'आला', 'आली', 'माझ्या', 'माझे', 'झाले'];
const HINGLISH = new Set('hai hain mujhe mera meri mere bola boli bole kaha kya nahi nahin paise paisa wala wale wali raha rahi rahe mein aaya aayi aya bhej bhejo bhejne diye diya abhi bhi pe par unko unhone maine mene woh wo vo haan ji karo kar karna baat se ka ki ko hua hoga beta beti lakh koi sab aap hum tum kuch toh tha thi the bata batana mat aur ek aadmi lag gaya gayi hoon hu kaise kyun kab yeh ye kahan aaj kal kaisa kaisi rahega rahegi mausam kitna kitne kaun mujhko hamara hamare tumhara aapka aapke chahiye sakta sakte karna dena lena gaye bahut accha acha theek thik kyon kyu bataiye batao bolo suno samjha'.split(' '));
const TELUGU_ROMAN = new Set('cheppandi chesaru vachindi ledu avunu emi nenu meeru dabbulu adigaru chepparu ani undi unnaru kadu'.split(' '));
const TAMIL_ROMAN = new Set('illai aamaa sonnanga panam enna naan neenga vandhuchu kettanga'.split(' '));

/** Detect the dominant language of an utterance. sttLang = hint from STT; fallback = previous/preferred. */
export function detectLanguage(raw, sttLang, fallback = 'hi') {
  const text = raw || '';
  const counts = {};
  for (const [k, re] of SCRIPTS) counts[k] = (text.match(re) || []).length;
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const [top, n] = sorted[0];
  if (!n) return SUPPORTED.includes(sttLang) ? sttLang : fallback;

  if (top === 'deva') {
    if (sttLang === 'mr') return 'mr';
    const hits = MARATHI.filter((w) => text.includes(w)).length;
    return hits >= 2 ? 'mr' : 'hi';
  }
  if (top === 'latin') {
    const words = normalize(text).split(' ');
    const hin = words.filter((w) => HINGLISH.has(w)).length;
    const tel = words.filter((w) => TELUGU_ROMAN.has(w)).length;
    const tam = words.filter((w) => TAMIL_ROMAN.has(w)).length;
    if (tel >= 2 && tel >= hin) return 'te';
    if (tam >= 2 && tam >= hin) return 'ta';
    if (hin >= 2 || (words.length <= 4 && hin >= 1)) return 'hi'; // Hinglish -> reply in Hindi
    if (sttLang && sttLang !== 'en' && SUPPORTED.includes(sttLang) && hin >= 1) return sttLang;
    return 'en';
  }
  return top;
}

/** Script family of a language — used to sanity-check the AI's language guess. */
export function scriptOf(raw) {
  const counts = {};
  for (const [k, re] of SCRIPTS) counts[k] = ((raw || '').match(re) || []).length;
  const [top, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return n ? top : null;
}

const YES_STRONG = new Set(cfg.yes_strong.map(normalize));
const YES_WEAK = new Set(cfg.yes_weak.map(normalize));
const NO_STRONG = new Set(cfg.no_strong.map(normalize));
const NO_WEAK = new Set(cfg.no_weak.map(normalize));

/** 'yes' | 'no' | null. Looks at the first few words only ("haan, paise maange" = yes). */
export function yesNo(n) {
  const toks = (n || '').split(' ').filter(Boolean);
  if (!toks.length) return null;
  const head = toks.slice(0, 3);
  if (head.some((t) => NO_STRONG.has(t)) || NO_WEAK.has(toks[0])) {
    // "haan ji" contains no "no" words; "ji nahi" = no
    return 'no';
  }
  if (head.some((t) => YES_STRONG.has(t)) || YES_WEAK.has(toks[0])) return 'yes';
  if (/^(koi nahi|kisi ne nahi|no one|nobody|कोई नहीं|किसी ने नहीं|ఎవరూ లేదు)/.test(n)) return 'no';
  return null;
}

/** Heuristic garbage detector for STT output. */
export function isNonsense(raw) {
  const t = (raw || '').trim();
  if (!t) return true;
  const letters = (t.match(/[\p{L}\p{M}]/gu) || []).length;
  const nonSpace = t.replace(/\s/g, '').length;
  if (nonSpace && letters / nonSpace < 0.5) return true;
  if (/(.)\1{5,}/u.test(t)) return true;
  const words = normalize(t).split(' ').filter(Boolean);
  if (words.length >= 3 && words.every((w) => [...w].length <= 1)) return true;
  return false;
}

export function wordCount(s) {
  return normalize(s).split(' ').filter(Boolean).length;
}

export { cfg as redflagConfig };
