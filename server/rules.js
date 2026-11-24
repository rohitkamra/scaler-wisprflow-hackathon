// Step 1 of scam detection: deterministic keyword rules (config/redflags.json).
import { normalize, redflagConfig as cfg } from './text.js';

export const RANK = { NO_SIGNS: 0, UNCLEAR: 1, SUSPICIOUS: 2, SCAM: 3, URGENT: 4 };
export const maxRisk = (a, b) => (!a ? b : !b ? a : RANK[a] >= RANK[b] ? a : b);
export const REPORT_FLAGS = ['AUTHORITY', 'COURIER', 'THREAT', 'MONEY', 'CREDENTIALS', 'REMOTE_APP', 'ISOLATION', 'ALREADY_LOST'];

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(entry) {
  if (entry.startsWith('re:')) {
    const re = new RegExp(entry.slice(3), 'iu');
    return { label: entry.slice(3), test: (s) => { const m = s.match(re); return m ? m[0] : null; } };
  }
  const kw = normalize(entry);
  if (/^[\x00-\x7f]+$/.test(kw)) {
    const re = new RegExp(`(?<![a-z0-9])${escapeRe(kw)}(?![a-z0-9])`, 'i');
    return { label: kw, test: (s) => (re.test(s) ? kw : null) };
  }
  return { label: kw, test: (s) => (s.includes(kw) ? kw : null) };
}

const compileGroup = (obj) =>
  Object.fromEntries(Object.entries(obj).map(([k, list]) => [k, list.map(compile)]));

const CATS = compileGroup(cfg.categories);
const SIGS = compileGroup(cfg.signals);

function run(group, text) {
  const n = normalize(text);
  const out = {};
  for (const [cat, matchers] of Object.entries(group)) {
    for (const m of matchers) {
      const hit = m.test(n);
      if (hit) (out[cat] ||= []).includes(hit) || out[cat].push(hit);
    }
  }
  return out;
}

/** { CATEGORY: [matched keywords] } */
export const matchFlags = (text) => run(CATS, text);
/** { SIGNAL: [matched keywords] } — on-the-line, insisting, distress, hearing, in-scope */
export const matchSignals = (text) => run(SIGS, text);

export const STRONG = ['THREAT', 'ISOLATION', 'MONEY_REQUEST', 'CRED_REQUEST', 'REMOTE_APP'];

/**
 * Two-level rule assessment.
 *  floor        – what CLEAR evidence proves (the AI can never go below this)
 *  weak         – rules' best guess including soft hints (used when there is no AI)
 *  overwhelming – so clear that Saathi should warn immediately, without questions
 * Mentions (bank, money, OTP) are weak; requests (asked for money/OTP), threats and secrecy are strong.
 */
export function assess(flags, { negatives = [] } = {}) {
  const f = new Set(flags);
  const claim = f.has('AUTHORITY') || f.has('COURIER');
  const strongCount = STRONG.filter((x) => f.has(x)).length;
  if (f.has('ALREADY_LOST'))
    return { floor: 'URGENT', weak: 'URGENT', overwhelming: true, reason: 'ALREADY_LOST: elder says money/OTP was already given' };

  let floor = null, reason = '';
  if (f.has('DIGITAL_ARREST')) { floor = 'SCAM'; reason = '"Digital/virtual arrest" mentioned'; }
  else if (f.has('CRED_REQUEST')) { floor = 'SCAM'; reason = 'Caller asked for OTP/PIN/password'; }
  else if (f.has('REMOTE_APP')) { floor = 'SCAM'; reason = 'Caller asked to install an app / share screen'; }
  else if (claim && (f.has('THREAT') || f.has('ISOLATION') || f.has('MONEY_REQUEST'))) { floor = 'SCAM'; reason = 'Claimed authority/courier + threat, secrecy or money request'; }
  else if (f.has('ISOLATION') && f.has('MONEY_REQUEST')) { floor = 'SCAM'; reason = 'Money request + secrecy'; }
  const overwhelming = f.has('DIGITAL_ARREST') || (claim && strongCount >= 2) || strongCount >= 3;

  let weak = floor;
  if (!weak) {
    if (f.has('MONEY_REQUEST')) { weak = 'SUSPICIOUS'; reason = 'Money requested by an unknown caller'; }
    else if (f.has('THREAT') || f.has('ISOLATION')) { weak = 'SUSPICIOUS'; reason = 'Threat or secrecy without more detail'; }
    else if (claim && (f.has('MONEY') || f.has('CREDENTIALS')) && !negatives.includes('Q2')) { weak = 'SUSPICIOUS'; reason = 'Authority/courier + money/OTP mentioned'; }
    else if (f.size) { weak = 'UNCLEAR'; reason = `Only mentions so far (${[...f].join(', ')}): need answers`; }
    else { weak = 'NO_SIGNS'; reason = 'No red flags heard'; }
  }
  return { floor, weak, overwhelming, reason };
}

/** Flags as shown to family: requests shown as MONEY/CREDENTIALS, bare mentions hidden, DIGITAL_ARREST -> THREAT. */
export function reportFlags(flags) {
  const map = { DIGITAL_ARREST: 'THREAT', MONEY_REQUEST: 'MONEY', CRED_REQUEST: 'CREDENTIALS', MONEY: null, CREDENTIALS: null };
  const s = new Set(flags.map((f) => (f in map ? map[f] : f)).filter(Boolean));
  return REPORT_FLAGS.filter((f) => s.has(f));
}
