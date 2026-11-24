// SQLite storage. Privacy: audio is never stored; transcripts are stored only inside alerts sent to family.
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { RANK } from './rules.js';

const dir = path.resolve(process.env.DATA_DIR || 'data');
fs.mkdirSync(dir, { recursive: true });
export const db = new Database(path.join(dir, 'saathi.db'));
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS setup (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  elder_name TEXT, address_as TEXT, elder_phone TEXT, preferred_lang TEXT,
  family_name TEXT, family_phone TEXT,
  checkins_per_day INTEGER, window_start TEXT, window_end TEXT,
  consent INTEGER, offline_clip_text TEXT, offline_clip_lang TEXT, offline_clip_audio TEXT,
  configured INTEGER DEFAULT 0, updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT UNIQUE, created_at INTEGER, updated_at INTEGER,
  risk TEXT, language TEXT, elder_words TEXT, elder_words_en TEXT, red_flags TEXT,
  caller_identity TEXT, summary_en TEXT, source TEXT, checkin_id INTEGER
);
CREATE TABLE IF NOT EXISTS checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trigger TEXT, status TEXT, day TEXT,
  due_at INTEGER, ring_at INTEGER, answered_at INTEGER, completed_at INTEGER,
  retry_of INTEGER, alert_id INTEGER, created_at INTEGER
);
`);

// Migration for databases created before family_steps existed.
try { db.exec('ALTER TABLE alerts ADD COLUMN family_steps TEXT'); } catch { /* column already exists */ }

const DEFAULT_SETUP = {
  elder_name: 'Ramesh Kumar', address_as: 'Papa ji', elder_phone: '', preferred_lang: 'hi',
  family_name: 'Rahul', family_phone: '+919876543210',
  checkins_per_day: 2, window_start: '10:00', window_end: '19:00', consent: 1,
  offline_clip_text: null, offline_clip_lang: null, offline_clip_audio: null, configured: 0, updated_at: 0,
};

export function getSetup() {
  const row = db.prepare('SELECT * FROM setup WHERE id = 1').get();
  return { ...DEFAULT_SETUP, ...(row || {}), consent: (row?.consent ?? 1) ? 1 : 0 };
}

export function saveSetup(s) {
  const cur = getSetup();
  const next = { ...cur, ...s, configured: 1, updated_at: Date.now() };
  db.prepare(`INSERT INTO setup (id, elder_name, address_as, elder_phone, preferred_lang, family_name, family_phone,
      checkins_per_day, window_start, window_end, consent, offline_clip_text, offline_clip_lang, offline_clip_audio, configured, updated_at)
    VALUES (1, @elder_name, @address_as, @elder_phone, @preferred_lang, @family_name, @family_phone,
      @checkins_per_day, @window_start, @window_end, @consent, @offline_clip_text, @offline_clip_lang, @offline_clip_audio, @configured, @updated_at)
    ON CONFLICT(id) DO UPDATE SET elder_name=excluded.elder_name, address_as=excluded.address_as, elder_phone=excluded.elder_phone,
      preferred_lang=excluded.preferred_lang, family_name=excluded.family_name, family_phone=excluded.family_phone,
      checkins_per_day=excluded.checkins_per_day, window_start=excluded.window_start, window_end=excluded.window_end,
      consent=excluded.consent, offline_clip_text=excluded.offline_clip_text, offline_clip_lang=excluded.offline_clip_lang,
      offline_clip_audio=excluded.offline_clip_audio, configured=excluded.configured, updated_at=excluded.updated_at`).run(next);
  return getSetup();
}

export function publicSetup(s = getSetup()) {
  const { offline_clip_audio, ...rest } = s;
  return { ...rest, has_offline_audio: !!offline_clip_audio };
}

// ---------- alerts ----------
const parseAlert = (r) => r && { ...r, red_flags: JSON.parse(r.red_flags || '[]'), family_steps: r.family_steps ? JSON.parse(r.family_steps) : null };

/** One alert per conversation; later turns can raise its risk / refresh its content. */
export function upsertAlert(a) {
  const now = Date.now();
  const existing = a.session_id && db.prepare('SELECT * FROM alerts WHERE session_id = ?').get(a.session_id);
  if (existing) {
    if (RANK[a.risk] < RANK[existing.risk]) a.risk = existing.risk;
    db.prepare(`UPDATE alerts SET updated_at=?, risk=?, language=?, elder_words=?, elder_words_en=?, red_flags=?,
        caller_identity=?, summary_en=?, family_steps=? WHERE id=?`)
      .run(now, a.risk, a.language, a.elder_words, a.elder_words_en, JSON.stringify(a.red_flags || []),
        a.caller_identity, a.summary_en, a.family_steps ? JSON.stringify(a.family_steps) : existing.family_steps, existing.id);
    return { alert: parseAlert(db.prepare('SELECT * FROM alerts WHERE id=?').get(existing.id)), isNew: false };
  }
  const info = db.prepare(`INSERT INTO alerts (session_id, created_at, updated_at, risk, language, elder_words, elder_words_en,
      red_flags, caller_identity, summary_en, source, checkin_id, family_steps) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(a.session_id || null, a.created_at || now, now, a.risk, a.language, a.elder_words, a.elder_words_en,
      JSON.stringify(a.red_flags || []), a.caller_identity, a.summary_en, a.source || 'ask', a.checkin_id || null,
      a.family_steps ? JSON.stringify(a.family_steps) : null);
  return { alert: parseAlert(db.prepare('SELECT * FROM alerts WHERE id=?').get(info.lastInsertRowid)), isNew: true };
}

export const listAlerts = (limit = 50) =>
  db.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT ?').all(limit).map(parseAlert);

// ---------- check-ins ----------
export const getCheckin = (id) => db.prepare('SELECT * FROM checkins WHERE id = ?').get(id);

export function createCheckin({ trigger, due_at = null, ring = true, retry_of = null, day = null }) {
  const now = Date.now();
  const info = db.prepare(`INSERT INTO checkins (trigger, status, day, due_at, ring_at, retry_of, created_at)
    VALUES (?,?,?,?,?,?,?)`).run(trigger, ring ? 'ringing' : 'scheduled', day, due_at, ring ? now : null, retry_of, now);
  return getCheckin(info.lastInsertRowid);
}

export function updateCheckin(id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  db.prepare(`UPDATE checkins SET ${keys.map((k) => `${k}=@${k}`).join(', ')} WHERE id=@id`).run({ ...fields, id });
}

export const listCheckins = (limit = 30) =>
  db.prepare(`SELECT * FROM checkins WHERE status NOT IN ('scheduled','skipped') ORDER BY COALESCE(ring_at, created_at) DESC LIMIT ?`).all(limit);
export const upcomingCheckins = () =>
  db.prepare(`SELECT * FROM checkins WHERE status = 'scheduled' ORDER BY due_at ASC`).all();

export function resetDemo() {
  db.exec('DELETE FROM alerts; DELETE FROM checkins;');
}
