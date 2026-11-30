// Cloudflare D1 adapter (Workers). Same interface as server/db-node.js.
export function d1Adapter(D1) {
  const clean = (p) => (p || []).map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
  return {
    async all(sql, p) { return (await D1.prepare(sql).bind(...clean(p)).all()).results; },
    async first(sql, p) { return (await D1.prepare(sql).bind(...clean(p)).first()) ?? null; },
    async run(sql, p) {
      const r = await D1.prepare(sql).bind(...clean(p)).run();
      return { lastId: r.meta?.last_row_id, changes: r.meta?.changes ?? 0 };
    },
  };
}
