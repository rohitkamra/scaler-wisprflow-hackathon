// The HTTP API, shared by the local Node server (server/index.js) and Cloudflare Workers (worker/index.js).
import { Hono } from 'hono';
import { publicSetup } from './store.js';
import { startDialog, dialogTurn, RATE } from './dialog.js';
import { transcribe, synthesize, synthesizeResponse, providers } from './speech.js';
import { localize, localizedLang } from './i18n.js';
import { tick, pendingCheckin, markNoAnswer, rescheduleToday } from './scheduler.js';
import { useBudgetStore, budgetInfo, allowVisitor } from './budget.js';

/** getStore(c) returns the store for this request (SQLite locally, D1 on Cloudflare). */
export function createApp(getStore) {
  const app = new Hono();

  app.use('/api/*', async (c, next) => {
    const store = getStore(c);
    c.set('store', store);
    useBudgetStore(store);
    await next();
  });

  // Endpoints that can spend Sarvam credits get a per-visitor rate limit.
  const limited = async (c, next) => {
    const ip = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for')?.split(',')[0].trim() || c.env?.incoming?.socket?.remoteAddress || 'local';
    if (!allowVisitor(ip)) return c.json({ error: 'Too many requests, please slow down.' }, 429);
    await next();
  };
  for (const p of ['/api/stt', '/api/tts', '/api/dialog/*', '/api/setup']) app.use(p, limited);

  app.onError((e, c) => {
    console.error(`[${c.req.method} ${c.req.path}]`, e);
    return c.json({ error: e.message }, e.status || 500);
  });

  const S = (c) => c.get('store');
  const config = async (c) => {
    const budget = await budgetInfo();
    return { providers: providers(budget.exhausted), setup: publicSetup(await S(c).getSetup()), rate: RATE, budget };
  };

  // ---------- config & setup ----------
  app.get('/api/config', async (c) => c.json(await config(c)));
  app.get('/api/setup', async (c) => c.json(publicSetup(await S(c).getSetup())));

  app.post('/api/setup', async (c) => {
    const b = await c.req.json().catch(() => ({}));
    const fields = {
      elder_name: String(b.elder_name || '').trim(),
      address_as: String(b.address_as || '').trim() || 'ji',
      elder_phone: String(b.elder_phone || '').trim(),
      preferred_lang: b.preferred_lang || 'hi',
      family_name: String(b.family_name || '').trim() || 'family',
      family_phone: String(b.family_phone || '').trim(),
      checkins_per_day: Math.max(0, Math.min(6, Number(b.checkins_per_day ?? 2))),
      window_start: b.window_start || '10:00',
      window_end: b.window_end || '19:00',
      consent: b.consent ? 1 : 0,
    };
    // Pre-generate the offline safety clip in the elder's language.
    const vars = { name: fields.address_as, family: fields.family_name };
    fields.offline_clip_text = await localize(fields.preferred_lang, 'offline_clip', vars);
    fields.offline_clip_lang = localizedLang(fields.preferred_lang, 'offline_clip');
    fields.offline_clip_audio = null;
    let clipNote = "Offline clip will use the phone's built-in voice (no Sarvam key).";
    try {
      const tts = await synthesize(fields.offline_clip_text, fields.offline_clip_lang, RATE);
      if (tts) { fields.offline_clip_audio = tts.audio; clipNote = 'Offline clip recorded with Sarvam voice.'; }
    } catch (e) {
      clipNote = `Sarvam TTS failed (${e.message.slice(0, 80)}); the phone's built-in voice will be used.`;
    }
    const saved = await S(c).saveSetup(fields);
    await rescheduleToday(S(c));
    return c.json({ setup: publicSetup(saved), clipNote });
  });

  app.get('/api/offline-clip', async (c) => {
    const s = await S(c).getOfflineClip();
    return c.json({ text: s.offline_clip_text, lang: s.offline_clip_lang || s.preferred_lang || 'hi', audio: s.offline_clip_audio, updated_at: s.updated_at, rate: RATE });
  });

  // ---------- conversation ----------
  app.post('/api/dialog/start', async (c) => {
    const { mode = 'ask', checkinId = null, sessionId = null, silent = false } = await c.req.json().catch(() => ({}));
    return c.json(await startDialog({ mode, setup: await S(c).getSetup(), checkinId, sessionId, silent }));
  });

  app.post('/api/dialog/turn', async (c) => {
    const { state, input } = await c.req.json().catch(() => ({}));
    if (!state) return c.json({ error: 'state required' }, 400);
    const store = S(c);
    const out = await dialogTurn({ state, input, setup: await store.getSetup() });
    if (out.alert) {
      const { alert, isNew } = await store.upsertAlert(out.alert);
      out.alertId = alert.id;
      console.log(`[alert] ${isNew ? 'NEW' : 'updated'} #${alert.id} ${alert.risk}`);
      if (state.checkinId) await store.updateCheckin(state.checkinId, { alert_id: alert.id });
    }
    if (out.checkin && state.checkinId) {
      const ck = await store.getCheckin(state.checkinId);
      // Never downgrade a check-in that already showed RISK.
      if (ck && !(ck.status === 'risk' && out.checkin !== 'risk')) await store.updateCheckin(state.checkinId, { status: out.checkin, completed_at: Date.now() });
    }
    return c.json(out);
  });

  // ---------- speech (audio is processed in memory only, never stored) ----------
  app.post('/api/stt', async (c) => {
    const buf = new Uint8Array(await c.req.arrayBuffer());
    if (!buf.length) return c.json({ error: 'empty audio' }, 400);
    if (buf.length > 12 * 1024 * 1024) return c.json({ error: 'audio too long' }, 413);
    const t0 = Date.now();
    const out = await transcribe(buf);
    return c.json({ ...out, ms: Date.now() - t0 });
  });

  app.post('/api/tts', async (c) => {
    const { text, lang = 'hi', rate = RATE } = await c.req.json().catch(() => ({}));
    if (!text) return c.json({ error: 'text required' }, 400);
    try {
      const res = await synthesizeResponse(String(text).slice(0, 1500), lang, rate);
      if (!res) return c.json({ fallback: true });
      return new Response(res.body, { headers: { 'Content-Type': 'application/json' } }); // Sarvam's {audios:[...]} as-is
    } catch (e) {
      console.warn('[tts]', e.message);
      return c.json({ fallback: true, error: e.message });
    }
  });

  // ---------- family ----------
  // One call for the whole dashboard (fewer requests: protects the free-plan daily allowance).
  // `since` returns only alerts changed after that time; `total` lets the page notice a reset.
  app.get('/api/family/state', async (c) => {
    const store = S(c);
    await tick(store);
    const since = Number(c.req.query('since') || 0);
    const [alerts, stats, checkins, upcoming, cfg] = await Promise.all([
      store.listAlerts({ since }), store.alertStats(), store.listCheckins(12), store.upcomingCheckins(), config(c),
    ]);
    return c.json({ alerts, total: stats.total, latest: stats.latest, checkins, upcoming, ...cfg });
  });

  app.get('/api/alerts', async (c) => c.json({ alerts: await S(c).listAlerts() }));

  app.post('/api/alerts/offline', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const items = Array.isArray(body.items) ? body.items.slice(0, 20) : [];
    const s = await S(c).getSetup();
    for (const it of items) {
      await S(c).upsertAlert({
        session_id: `offline-${it.id || it.created_at}`,
        created_at: Number(it.created_at) || Date.now(),
        risk: 'SUSPICIOUS',
        language: it.lang || s.preferred_lang,
        elder_words: null, elder_words_en: null, red_flags: [], caller_identity: null,
        summary_en: `${s.address_as} asked Saathi for help while the phone was offline. The offline safety message was played (don't share money/OTP, hang up, call family). Please call to check.`,
        source: 'offline',
      });
    }
    return c.json({ ok: true, received: items.length });
  });

  app.get('/api/checkins', async (c) => {
    await tick(S(c));
    return c.json({ checkins: await S(c).listCheckins(), upcoming: await S(c).upcomingCheckins() });
  });

  app.post('/api/checkin/now', async (c) => {
    const ringing = await pendingCheckin(S(c));
    if (ringing) return c.json({ checkin: ringing, already: true });
    return c.json({ checkin: await S(c).createCheckin({ trigger: 'manual', ring: true }) });
  });

  app.get('/api/checkin/pending', async (c) => {
    await tick(S(c));
    return c.json({ checkin: await pendingCheckin(S(c)) });
  });

  app.post('/api/checkin/:id/answer', async (c) => {
    const id = Number(c.req.param('id'));
    await S(c).updateCheckin(id, { status: 'answered', answered_at: Date.now() });
    return c.json({ checkin: await S(c).getCheckin(id) });
  });

  app.post('/api/checkin/:id/no-answer', async (c) => c.json({ checkin: await markNoAnswer(S(c), Number(c.req.param('id'))) }));

  app.post('/api/reset', async (c) => {
    await S(c).resetDemo();
    await rescheduleToday(S(c));
    return c.json({ ok: true });
  });

  app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));
  return app;
}
