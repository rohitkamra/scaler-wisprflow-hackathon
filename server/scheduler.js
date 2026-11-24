// Check-in calls: 2 random times a day (configurable), ring timeout, one retry after 15 minutes.
import { db, getSetup, createCheckin, updateCheckin } from './db.js';

const RING_TIMEOUT_MS = 45_000; // server-side safety net; the elder screen itself gives up after 30 s
const RETRY_MS = () => Number(process.env.CHECKIN_RETRY_MIN || 15) * 60_000;

const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD local
const toMin = (hhmm) => { const [h, m] = String(hhmm || '10:00').split(':').map(Number); return h * 60 + (m || 0); };

function ensureTodaySchedule() {
  const day = today();
  const exists = db.prepare(`SELECT COUNT(*) c FROM checkins WHERE trigger='scheduled' AND day=?`).get(day).c;
  if (exists) return;
  const s = getSetup();
  const n = Math.max(0, Math.min(6, Number(s.checkins_per_day ?? 2)));
  const start = toMin(s.window_start), end = Math.max(start + 30, toMin(s.window_end));
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const now = Date.now();
  const times = Array.from({ length: n }, () => start + Math.floor(Math.random() * (end - start))).sort((a, b) => a - b);
  for (const t of times) {
    const due = midnight.getTime() + t * 60_000;
    // Times already past today are recorded as skipped so the day still counts as scheduled.
    const row = createCheckin({ trigger: 'scheduled', due_at: due, ring: false, day });
    if (due < now) updateCheckin(row.id, { status: 'skipped' });
  }
}

/** Regenerate today's remaining schedule (after setup changes). */
export function rescheduleToday() {
  db.prepare(`DELETE FROM checkins WHERE trigger='scheduled' AND status IN ('scheduled','skipped') AND day=?`).run(today());
  ensureTodaySchedule();
}

export function markNoAnswer(id) {
  const c = db.prepare('SELECT * FROM checkins WHERE id=?').get(id);
  if (!c || !['ringing'].includes(c.status)) return c;
  updateCheckin(id, { status: 'no_answer', completed_at: Date.now() });
  if (c.trigger !== 'retry') {
    createCheckin({ trigger: 'retry', due_at: Date.now() + RETRY_MS(), ring: false, retry_of: id, day: today() });
  }
  return db.prepare('SELECT * FROM checkins WHERE id=?').get(id);
}

function tick() {
  try {
    ensureTodaySchedule();
    const now = Date.now();
    for (const c of db.prepare(`SELECT * FROM checkins WHERE status='scheduled' AND due_at <= ?`).all(now)) {
      updateCheckin(c.id, { status: 'ringing', ring_at: now });
    }
    for (const c of db.prepare(`SELECT * FROM checkins WHERE status='ringing' AND ring_at < ?`).all(now - RING_TIMEOUT_MS)) {
      markNoAnswer(c.id);
    }
  } catch (e) {
    console.error('[scheduler]', e);
  }
}

export function startScheduler() {
  tick();
  setInterval(tick, 5000);
}

export const pendingCheckin = () =>
  db.prepare(`SELECT * FROM checkins WHERE status='ringing' AND ring_at > ? ORDER BY ring_at DESC LIMIT 1`).get(Date.now() - RING_TIMEOUT_MS);
