// Protects the Sarvam credits when the app is on a public link.
// 1) A daily cap on paid API calls (AI, speech-to-text, voice, translation). Past the cap the app keeps working
//    in free mode: rules only + the browser's own voice.
// 2) A simple per-visitor rate limit on the endpoints that can trigger paid calls.

const DAILY_LIMIT = Number(process.env.SAATHI_DAILY_PAID_CALLS || 2000);
const today = () => new Date().toISOString().slice(0, 10);
let day = today();
let used = 0;
const byKind = {};

/** Returns true if a paid call may be made now (and counts it). */
export function takePaid(kind) {
  if (day !== today()) { day = today(); used = 0; for (const k in byKind) delete byKind[k]; }
  if (used >= DAILY_LIMIT) return false;
  used++;
  byKind[kind] = (byKind[kind] || 0) + 1;
  return true;
}

export const budgetInfo = () => ({ day, used, limit: DAILY_LIMIT, byKind: { ...byKind }, exhausted: used >= DAILY_LIMIT });

const PER_MINUTE = Number(process.env.SAATHI_RATE_PER_MIN || 60);
const hits = new Map();

/** Express middleware: at most PER_MINUTE requests per visitor IP per minute. */
export function rateLimit(req, res, next) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.start > 60_000) { hits.set(ip, { start: now, n: 1 }); return next(); }
  if (++h.n > PER_MINUTE) return res.status(429).json({ error: 'Too many requests, please slow down.' });
  if (hits.size > 5000) hits.clear();
  next();
}
