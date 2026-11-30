// Local SQLite adapter (Node). Cloudflare uses server/db-d1.js instead.
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

export function nodeAdapter(dir = process.env.DATA_DIR || 'data') {
  fs.mkdirSync(path.resolve(dir), { recursive: true });
  const db = new Database(path.join(path.resolve(dir), 'saathi.db'));
  db.pragma('journal_mode = WAL');
  const clean = (p) => (p || []).map((v) => (v === undefined ? null : v));
  return {
    async all(sql, p) { return db.prepare(sql).all(...clean(p)); },
    async first(sql, p) { return db.prepare(sql).get(...clean(p)) ?? null; },
    async run(sql, p) {
      const r = db.prepare(sql).run(...clean(p));
      return { lastId: Number(r.lastInsertRowid), changes: r.changes };
    },
  };
}
