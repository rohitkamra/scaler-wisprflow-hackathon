import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  getSetup, saveSetup, publicSetup, upsertAlert, listAlerts, createCheckin, updateCheckin, getCheckin,
  listCheckins, upcomingCheckins, resetDemo,
} from './db.js';
import { startDialog, dialogTurn, RATE } from './dialog.js';
import { transcribe, synthesize, providers } from './speech.js';
import { localize, localizedLang } from './i18n.js';
import { startScheduler, pendingCheckin, markNoAnswer, rescheduleToday } from './scheduler.js';
import { RANK } from './rules.js';
import { rateLimit, budgetInfo } from './budget.js';

const app = express();
app.set('trust proxy', true); // real visitor IPs behind a tunnel / host proxy (for the rate limit)
const PORT = Number(process.env.PORT || 3001);
app.use(express.json({ limit: '2mb' }));
// Endpoints that can spend Sarvam credits get a per-visitor rate limit.
app.use(['/api/stt', '/api/tts', '/api/dialog', '/api/setup'], rateLimit);

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((e) => {
    console.error(`[${req.method} ${req.path}]`, e);
    res.status(e.status || 500).json({ error: e.message });
  });

// ---------- config & setup ----------
app.get('/api/config', (req, res) => res.json({ providers: providers(), setup: publicSetup(), rate: RATE, budget: budgetInfo() }));

app.get('/api/setup', (req, res) => res.json(publicSetup()));

app.post('/api/setup', wrap(async (req, res) => {
  const b = req.body || {};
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
  const lang = fields.preferred_lang;
  const vars = { name: fields.address_as, family: fields.family_name };
  fields.offline_clip_text = await localize(lang, 'offline_clip', vars);
  fields.offline_clip_lang = localizedLang(lang, 'offline_clip');
  fields.offline_clip_audio = null;
  let clipNote = 'Offline clip will use the phone\'s built-in voice (no Sarvam key).';
  try {
    const tts = await synthesize(fields.offline_clip_text, fields.offline_clip_lang, RATE);
    if (tts) { fields.offline_clip_audio = tts.audio; clipNote = 'Offline clip recorded with Sarvam voice.'; }
  } catch (e) {
    clipNote = `Sarvam TTS failed (${e.message.slice(0, 80)}); the phone's built-in voice will be used.`;
  }
  const saved = saveSetup(fields);
  rescheduleToday();
  res.json({ setup: publicSetup(saved), clipNote });
}));

app.get('/api/offline-clip', (req, res) => {
  const s = getSetup();
  const lang = s.offline_clip_lang || s.preferred_lang || 'hi';
  res.json({ text: s.offline_clip_text, lang, audio: s.offline_clip_audio, updated_at: s.updated_at, rate: RATE });
});

// ---------- conversation ----------
app.post('/api/dialog/start', wrap(async (req, res) => {
  const { mode = 'ask', checkinId = null, sessionId = null, silent = false } = req.body || {};
  res.json(await startDialog({ mode, setup: getSetup(), checkinId, sessionId, silent }));
}));

app.post('/api/dialog/turn', wrap(async (req, res) => {
  const { state, input } = req.body || {};
  if (!state) return res.status(400).json({ error: 'state required' });
  const out = await dialogTurn({ state, input, setup: getSetup() });
  if (out.alert) {
    const { alert, isNew } = upsertAlert(out.alert);
    out.alertId = alert.id;
    console.log(`[alert] ${isNew ? 'NEW' : 'updated'} #${alert.id} ${alert.risk}: ${alert.summary_en}`);
    if (state.checkinId) updateCheckin(state.checkinId, { alert_id: alert.id });
  }
  if (out.checkin && state.checkinId) {
    const c = getCheckin(state.checkinId);
    // Never downgrade a check-in that already showed RISK.
    if (c && !(c.status === 'risk' && out.checkin !== 'risk')) updateCheckin(state.checkinId, { status: out.checkin, completed_at: Date.now() });
  }
  res.json(out);
}));

// ---------- speech ----------
app.post('/api/stt', express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '12mb' }), wrap(async (req, res) => {
  if (!req.body?.length) return res.status(400).json({ error: 'empty audio' });
  const t0 = Date.now();
  const out = await transcribe(req.body); // in memory only, never persisted
  res.json({ ...out, ms: Date.now() - t0 });
}));

app.post('/api/tts', wrap(async (req, res) => {
  const { text, lang = 'hi', rate = RATE } = req.body || {};
  if (!text) return res.status(400).json({ error: 'text required' });
  try {
    const out = await synthesize(text, lang, rate);
    if (!out) return res.json({ fallback: true });
    res.json(out);
  } catch (e) {
    console.warn('[tts]', e.message);
    res.json({ fallback: true, error: e.message });
  }
}));

// ---------- family ----------
app.get('/api/alerts', (req, res) => res.json({ alerts: listAlerts() }));

app.post('/api/alerts/offline', (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 20) : [];
  const s = getSetup();
  for (const it of items) {
    upsertAlert({
      session_id: `offline-${it.id || it.created_at}`,
      created_at: Number(it.created_at) || Date.now(),
      risk: 'SUSPICIOUS',
      language: it.lang || s.preferred_lang,
      elder_words: null,
      elder_words_en: null,
      red_flags: [],
      caller_identity: null,
      summary_en: `${s.address_as} asked Saathi for help while the phone was offline. The offline safety message was played (don't share money/OTP, hang up, call family). Please call to check.`,
      source: 'offline',
    });
  }
  res.json({ ok: true, received: items.length });
});

app.get('/api/checkins', (req, res) => res.json({ checkins: listCheckins(), upcoming: upcomingCheckins() }));

app.post('/api/checkin/now', (req, res) => {
  const ringing = pendingCheckin();
  if (ringing) return res.json({ checkin: ringing, already: true });
  res.json({ checkin: createCheckin({ trigger: 'manual', ring: true }) });
});

app.get('/api/checkin/pending', (req, res) => res.json({ checkin: pendingCheckin() || null }));

app.post('/api/checkin/:id/answer', (req, res) => {
  const id = Number(req.params.id);
  updateCheckin(id, { status: 'answered', answered_at: Date.now() });
  res.json({ checkin: getCheckin(id) });
});

app.post('/api/checkin/:id/no-answer', (req, res) => res.json({ checkin: markNoAnswer(Number(req.params.id)) }));

app.post('/api/reset', (req, res) => { resetDemo(); rescheduleToday(); res.json({ ok: true }); });

app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));

// ---------- static (production build) ----------
const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false }));
  app.use((req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(PORT, '0.0.0.0', () => {
  const p = providers();
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i?.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log(`\n🛡️  Saathi API on http://localhost:${PORT}  (LAN: ${ips.map((ip) => `http://${ip}:${PORT}`).join(', ') || '-'})`);
  console.log(`   STT: ${p.stt}   TTS: ${p.tts}   AI: ${p.llm ? p.llmModel : 'off (rules only)'}`);
  if (!fs.existsSync(dist)) console.log('   (no dist/ build — use the Vite dev server on :5173)');
  startScheduler();
});

export { RANK };
