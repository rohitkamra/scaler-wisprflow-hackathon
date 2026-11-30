// Check-in calls: N random times a day (default 2, 10:00–19:00 India time), ring timeout, one retry after 15 min.
// Works on a long-running Node server (interval) and on Cloudflare Workers (cron + lazy ticks on polling).

const RING_TIMEOUT_MS = 45_000; // server-side safety net; the elder screen gives up after 30 s
const RETRY_MS = () => Number(process.env.CHECKIN_RETRY_MIN || 15) * 60_000;
// Cloudflare servers run on UTC, so the schedule uses the elder's offset explicitly (India = +330 minutes).
const OFFSET_MS = () => Number(process.env.SAATHI_TZ_OFFSET_MIN ?? 330) * 60_000;

const localDay = (t = Date.now()) => new Date(t + OFFSET_MS()).toISOString().slice(0, 10);
const localMidnight = (day) => Date.parse(`${day}T00:00:00Z`) - OFFSET_MS();
const toMin = (hhmm) => { const [h, m] = String(hhmm || '10:00').split(':').map(Number); return h * 60 + (m || 0); };

async function ensureTodaySchedule(store) {
  const day = localDay();
  const row = await store.first("SELECT COUNT(*) AS c FROM checkins WHERE trigger = 'scheduled' AND day = ?", [day]);
  if (row?.c) return;
  const s = await store.getSetup();
  const n = Math.max(0, Math.min(6, Number(s.checkins_per_day ?? 2)));
  const start = toMin(s.window_start);
  const end = Math.max(start + 30, toMin(s.window_end));
  const now = Date.now();
  const times = Array.from({ length: n }, () => start + Math.floor(Math.random() * (end - start))).sort((a, b) => a - b);
  for (const t of times) {
    const due = localMidnight(day) + t * 60_000;
    const c = await store.createCheckin({ trigger: 'scheduled', due_at: due, ring: false, day });
    if (due < now) await store.updateCheckin(c.id, { status: 'skipped' }); // already past: counts as scheduled
  }
}

/** Regenerate today's remaining schedule (after setup changes or a reset). */
export async function rescheduleToday(store) {
  await store.run("DELETE FROM checkins WHERE trigger = 'scheduled' AND status IN ('scheduled','skipped') AND day = ?", [localDay()]);
  await ensureTodaySchedule(store);
}

export async function markNoAnswer(store, id) {
  const c = await store.getCheckin(id);
  if (!c || c.status !== 'ringing') return c;
  await store.updateCheckin(id, { status: 'no_answer', completed_at: Date.now() });
  if (c.trigger !== 'retry') {
    await store.createCheckin({ trigger: 'retry', due_at: Date.now() + RETRY_MS(), ring: false, retry_of: id, day: localDay() });
  }
  return store.getCheckin(id);
}

let lastTick = 0;
/** Advance the schedule. `force` skips the throttle (cron / Node interval). */
export async function tick(store, { force = false } = {}) {
  const now = Date.now();
  if (!force && now - lastTick < 10_000) return; // cheap: at most one sweep per 10 s per server instance
  lastTick = now;
  try {
    await ensureTodaySchedule(store);
    const due = await store.all("SELECT id FROM checkins WHERE status = 'scheduled' AND due_at <= ?", [now]);
    for (const c of due) await store.updateCheckin(c.id, { status: 'ringing', ring_at: now });
    const stale = await store.all("SELECT id FROM checkins WHERE status = 'ringing' AND ring_at < ?", [now - RING_TIMEOUT_MS]);
    for (const c of stale) await markNoAnswer(store, c.id);
  } catch (e) {
    console.error('[scheduler]', e);
  }
}

export async function pendingCheckin(store) {
  return (await store.first("SELECT * FROM checkins WHERE status = 'ringing' AND ring_at > ? ORDER BY ring_at DESC LIMIT 1", [Date.now() - RING_TIMEOUT_MS])) || null;
}
