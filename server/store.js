// Storage for setup, alerts, check-ins and the paid-call budget.
// One async API over two adapters: local SQLite (better-sqlite3, Node) and Cloudflare D1 (Workers).
// Privacy: audio is never stored; transcripts only inside alerts sent to family.
import { RANK } from './rules.js';

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS setup (id INTEGER PRIMARY KEY CHECK (id = 1), elder_name TEXT, address_as TEXT, elder_phone TEXT, preferred_lang TEXT, family_name TEXT, family_phone TEXT, checkins_per_day INTEGER, window_start TEXT, window_end TEXT, consent INTEGER, offline_clip_text TEXT, offline_clip_lang TEXT, offline_clip_audio TEXT, configured INTEGER DEFAULT 0, updated_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT UNIQUE, created_at INTEGER, updated_at INTEGER, risk TEXT, language TEXT, elder_words TEXT, elder_words_en TEXT, red_flags TEXT, caller_identity TEXT, summary_en TEXT, source TEXT, checkin_id INTEGER, family_steps TEXT)`,
  `CREATE TABLE IF NOT EXISTS checkins (id INTEGER PRIMARY KEY AUTOINCREMENT, trigger TEXT, status TEXT, day TEXT, due_at INTEGER, ring_at INTEGER, answered_at INTEGER, completed_at INTEGER, retry_of INTEGER, alert_id INTEGER, created_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS budget (day TEXT PRIMARY KEY, used INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS alerts_updated ON alerts (updated_at)`,
  `CREATE INDEX IF NOT EXISTS checkins_status ON checkins (status, due_at)`,
];

const DEFAULT_SETUP = {
  elder_name: 'Ramesh Kumar', address_as: 'Papa ji', elder_phone: '', preferred_lang: 'hi',
  family_name: 'Rahul', family_phone: '+919876543210',
  checkins_per_day: 2, window_start: '10:00', window_end: '19:00', consent: 1,
  offline_clip_text: null, offline_clip_lang: null, configured: 0, updated_at: 0,
};
const SETUP_COLS = ['elder_name', 'address_as', 'elder_phone', 'preferred_lang', 'family_name', 'family_phone', 'checkins_per_day', 'window_start', 'window_end', 'consent', 'offline_clip_text', 'offline_clip_lang', 'configured', 'updated_at'];
const CHECKIN_COLS = ['trigger', 'status', 'day', 'due_at', 'ring_at', 'answered_at', 'completed_at', 'retry_of', 'alert_id'];

const parseAlert = (r) => r && { ...r, red_flags: JSON.parse(r.red_flags || '[]'), family_steps: r.family_steps ? JSON.parse(r.family_steps) : null };

export function createStore(db, { migrate = false } = {}) {
  let ready;
  const init = () =>
    (ready ||= (async () => {
      for (const s of SCHEMA) await db.run(s);
      // Local databases created before family_steps existed.
      if (migrate) try { await db.run('ALTER TABLE alerts ADD COLUMN family_steps TEXT'); } catch { /* already there */ }
    })());

  const store = {
    async getSetup() {
      await init();
      const row = await db.first(`SELECT ${SETUP_COLS.join(', ')}, offline_clip_audio IS NOT NULL AS has_audio FROM setup WHERE id = 1`);
      return { ...DEFAULT_SETUP, ...(row || {}), consent: (row?.consent ?? 1) ? 1 : 0 };
    },
    async getOfflineClip() {
      await init();
      return (await db.first('SELECT offline_clip_text, offline_clip_lang, offline_clip_audio, preferred_lang, updated_at FROM setup WHERE id = 1')) || {};
    },
    async saveSetup(s) {
      await init();
      const cur = await store.getSetup();
      const next = { ...cur, ...s, configured: 1, updated_at: Date.now() };
      const cols = [...SETUP_COLS, 'offline_clip_audio'];
      const vals = cols.map((c) => next[c] ?? null);
      await db.run(
        `INSERT INTO setup (id, ${cols.join(', ')}) VALUES (1, ${cols.map(() => '?').join(', ')})
         ON CONFLICT(id) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}`,
        vals
      );
      return store.getSetup();
    },

    // ---------- alerts: one per conversation; risk only goes up ----------
    async upsertAlert(a) {
      await init();
      const now = Date.now();
      const existing = a.session_id ? await db.first('SELECT * FROM alerts WHERE session_id = ?', [a.session_id]) : null;
      if (existing) {
        const risk = RANK[a.risk] < RANK[existing.risk] ? existing.risk : a.risk;
        await db.run(
          'UPDATE alerts SET updated_at=?, risk=?, language=?, elder_words=?, elder_words_en=?, red_flags=?, caller_identity=?, summary_en=?, family_steps=? WHERE id=?',
          [now, risk, a.language, a.elder_words, a.elder_words_en, JSON.stringify(a.red_flags || []), a.caller_identity, a.summary_en,
            a.family_steps ? JSON.stringify(a.family_steps) : existing.family_steps, existing.id]
        );
        return { alert: parseAlert(await db.first('SELECT * FROM alerts WHERE id = ?', [existing.id])), isNew: false };
      }
      const r = await db.run(
        'INSERT INTO alerts (session_id, created_at, updated_at, risk, language, elder_words, elder_words_en, red_flags, caller_identity, summary_en, source, checkin_id, family_steps) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [a.session_id || null, a.created_at || now, now, a.risk, a.language, a.elder_words, a.elder_words_en, JSON.stringify(a.red_flags || []),
          a.caller_identity, a.summary_en, a.source || 'ask', a.checkin_id || null, a.family_steps ? JSON.stringify(a.family_steps) : null]
      );
      return { alert: parseAlert(await db.first('SELECT * FROM alerts WHERE id = ?', [r.lastId])), isNew: true };
    },
    async listAlerts({ since = 0, limit = 50 } = {}) {
      await init();
      const rows = await db.all('SELECT * FROM alerts WHERE updated_at > ? ORDER BY created_at DESC LIMIT ?', [since, limit]);
      return rows.map(parseAlert);
    },
    async alertStats() {
      await init();
      return (await db.first('SELECT COUNT(*) AS total, COALESCE(MAX(updated_at), 0) AS latest FROM alerts')) || { total: 0, latest: 0 };
    },

    // ---------- check-ins ----------
    async getCheckin(id) {
      await init();
      return db.first('SELECT * FROM checkins WHERE id = ?', [id]);
    },
    async createCheckin({ trigger, due_at = null, ring = true, retry_of = null, day = null }) {
      await init();
      const now = Date.now();
      const r = await db.run(
        'INSERT INTO checkins (trigger, status, day, due_at, ring_at, retry_of, created_at) VALUES (?,?,?,?,?,?,?)',
        [trigger, ring ? 'ringing' : 'scheduled', day, due_at, ring ? now : null, retry_of, now]
      );
      return store.getCheckin(r.lastId);
    },
    async updateCheckin(id, fields) {
      await init();
      const keys = Object.keys(fields).filter((k) => CHECKIN_COLS.includes(k));
      if (!keys.length) return;
      await db.run(`UPDATE checkins SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => fields[k]), id]);
    },
    async listCheckins(limit = 30) {
      await init();
      return db.all("SELECT * FROM checkins WHERE status NOT IN ('scheduled','skipped') ORDER BY COALESCE(ring_at, created_at) DESC LIMIT ?", [limit]);
    },
    async upcomingCheckins() {
      await init();
      return db.all("SELECT * FROM checkins WHERE status = 'scheduled' ORDER BY due_at ASC LIMIT 10");
    },
    async all(sql, params) { await init(); return db.all(sql, params); },
    async first(sql, params) { await init(); return db.first(sql, params); },
    async run(sql, params) { await init(); return db.run(sql, params); },

    // ---------- paid-call budget (shared by every server instance) ----------
    async takePaid(day, limit) {
      await init();
      await db.run('INSERT OR IGNORE INTO budget (day, used) VALUES (?, 0)', [day]);
      const r = await db.run('UPDATE budget SET used = used + 1 WHERE day = ? AND used < ?', [day, limit]);
      return r.changes > 0;
    },
    async budgetUsed(day) {
      await init();
      return (await db.first('SELECT used FROM budget WHERE day = ?', [day]))?.used || 0;
    },

    async resetDemo() {
      await init();
      await db.run('DELETE FROM alerts');
      await db.run('DELETE FROM checkins');
    },
  };
  return store;
}

export function publicSetup(s) {
  const { has_audio, ...rest } = s;
  return { ...rest, has_offline_audio: !!has_audio };
}
