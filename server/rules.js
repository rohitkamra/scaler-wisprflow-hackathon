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

/** The exact rule table from the spec. Highest rule wins. */
export function ruleRisk(flags) {
  const f = new Set(flags);
  if (!f.size) return { risk: null, reason: 'No red flags heard' };
  if (f.has('ALREADY_LOST')) return { risk: 'URGENT', reason: 'ALREADY_LOST: elder says money/OTP already given' };
  if (f.has('DIGITAL_ARREST')) return { risk: 'SCAM', reason: '"Digital/virtual arrest" mentioned' };
  if (f.has('CREDENTIALS')) return { risk: 'SCAM', reason: 'CREDENTIALS (OTP/PIN/CVV/password) requested' };
  if (f.has('REMOTE_APP')) return { risk: 'SCAM', reason: 'REMOTE_APP: asked to install app / share screen' };
  const authority = f.has('AUTHORITY') || f.has('COURIER');
  if (authority && (f.has('MONEY') || f.has('ISOLATION') || f.has('THREAT')))
    return { risk: 'SCAM', reason: 'AUTHORITY/COURIER + MONEY/ISOLATION/THREAT' };
  if (f.has('MONEY')) return { risk: 'SUSPICIOUS', reason: 'MONEY requested by unknown caller' };
  if (authority) return { risk: 'SUSPICIOUS', reason: 'Only AUTHORITY/COURIER claimed so far — keep asking' };
  return { risk: 'UNCLEAR', reason: `Partial signals (${[...f].join(', ')}) — keep asking` };
}

/** Flags as shown to family (DIGITAL_ARREST folds into THREAT). */
export function reportFlags(flags) {
  const s = new Set(flags.map((f) => (f === 'DIGITAL_ARREST' ? 'THREAT' : f)));
  return REPORT_FLAGS.filter((f) => s.has(f));
}
