// Protects the Sarvam credits when the app is on a public link.
// 1) A daily cap on paid API calls (AI, speech-to-text, voice, translation), counted in the database so every
//    server instance (Cloudflare runs many) shares it. Past the cap the app keeps working in free mode.
// 2) A simple per-visitor rate limit on the endpoints that can trigger paid calls.

const limit = () => Number(process.env.SAATHI_DAILY_PAID_CALLS || 2000);
const today = () => new Date().toISOString().slice(0, 10);

let store = null; // set by the app on each request (Node: SQLite, Workers: D1)
let memory = { day: today(), used: 0 }; // fallback when no store is configured (tests)
let lastKnown = { day: today(), used: 0 };

export function useBudgetStore(s) { store = s; }

/** Returns true if a paid call may be made now (and counts it). */
export async function takePaid(kind) {
  const day = today();
  if (store) {
    try {
      const ok = await store.takePaid(day, limit());
      if (!ok) lastKnown = { day, used: limit() };
      return ok;
    } catch (e) {
      console.warn('[budget] store failed, allowing call:', e.message);
      return true;
    }
  }
  if (memory.day !== day) memory = { day, used: 0 };
  if (memory.used >= limit()) return false;
  memory.used++;
  return true;
}

export async function budgetInfo() {
  const day = today();
  const used = store ? await store.budgetUsed(day).catch(() => lastKnown.used) : memory.used;
  return { day, used, limit: limit(), exhausted: used >= limit() };
}

const hits = new Map();
/** true if this visitor is still under PER_MINUTE requests in the current minute. */
export function allowVisitor(ip) {
  const perMin = Number(process.env.SAATHI_RATE_PER_MIN || 60);
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.start > 60_000) { hits.set(ip, { start: now, n: 1 }); return true; }
  if (hits.size > 5000) hits.clear();
  return ++h.n <= perMin;
}
