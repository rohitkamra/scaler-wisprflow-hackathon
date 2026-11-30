// End-to-end smoke test against a running server (local or the live Cloudflare URL).
// Usage: node scripts/smoke.mjs http://localhost:3001     (uses a few paid Sarvam calls if the server has a key)
const B = (process.argv[2] || 'http://localhost:3001').replace(/\/$/, '');
const J = { 'Content-Type': 'application/json' };
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) fails++; };
const get = async (p) => (await fetch(B + p)).json();
const post = async (p, body) => { const r = await fetch(B + p, { method: 'POST', headers: J, body: JSON.stringify(body ?? {}) }); return { status: r.status, body: await r.json() }; };

for (const p of ['/', '/elder', '/family', '/family/setup', '/demo', '/testing-guide.html', '/manifest.webmanifest']) {
  const r = await fetch(B + p);
  ok(r.status === 200, `page ${p} → ${r.status}`);
}

const cfg = await get('/api/config');
ok(!!cfg.providers, `config: stt=${cfg.providers.stt} tts=${cfg.providers.tts} ai=${cfg.providers.llm ? cfg.providers.llmModel : 'off'} · budget ${cfg.budget?.used}/${cfg.budget?.limit}`);

await post('/api/reset');
const setup = await post('/api/setup', { ...cfg.setup, elder_name: 'Ramesh Kumar', address_as: 'Papa ji', preferred_lang: 'hi', family_name: 'Rahul', family_phone: '+919876543210', consent: true });
ok(setup.status === 200 && setup.body.setup.configured === 1, `setup saved · ${setup.body.clipNote}`);
const clip = await get('/api/offline-clip');
ok(!!clip.text, `offline clip text (${clip.lang}) · audio ${clip.audio ? Math.round(clip.audio.length / 1024) + ' KB' : 'none (browser voice)'}`);

// T1: overwhelming scam → instant SCAM + alert
let s = (await post('/api/dialog/start', { mode: 'ask' })).body;
ok(s.say?.[0]?.text, `greeting: ${s.say[0].text.slice(0, 50)}…`);
let t = (await post('/api/dialog/turn', { state: s.state, input: { type: 'speech', text: 'एक आदमी बोल रहा है वो CBI से है, मेरे आधार से money laundering हुआ है, वीडियो कॉल पे रहना है और किसी को नहीं बताना।' } })).body;
ok(t.card?.risk === 'SCAM' && t.alertId, `T1 → ${t.card?.risk}, alert #${t.alertId}`);

// N1: everyday call → no alert
s = (await post('/api/dialog/start', { mode: 'ask' })).body;
t = (await post('/api/dialog/turn', { state: s.state, input: { type: 'speech', text: 'Bank se call aaya tha, FD renew karne ke baare mein bata rahe the' } })).body;
t = (await post('/api/dialog/turn', { state: t.state, input: { type: 'speech', text: 'nahi, kuch nahi maanga' } })).body;
t = (await post('/api/dialog/turn', { state: t.state, input: { type: 'speech', text: 'nahi' } })).body;
ok(!t.alert && (!t.card || t.card.risk === 'NO_SIGNS'), `N1 everyday call → ${t.card?.risk || 'still asking'}, no alert`);

// Voice pass-through
const tts = await (await fetch(B + '/api/tts', { method: 'POST', headers: J, body: JSON.stringify({ text: 'नमस्ते Papa ji', lang: 'hi' }) })).json();
ok(tts.audios?.[0] || tts.fallback, `TTS → ${tts.audios ? `Sarvam audio ${Math.round(tts.audios[0].length / 1024)} KB` : 'browser fallback'}`);

// Family dashboard state (one call)
const fam = await get('/api/family/state');
ok(fam.total >= 1 && fam.alerts.length >= 1, `family state: ${fam.total} alert(s), latest risk ${fam.alerts[0]?.risk}`);
const famSince = await get(`/api/family/state?since=${fam.latest}`);
ok(famSince.alerts.length === 0, 'family state ?since= returns only changes');

// Check-in: ring → answer → "nahi, koi nahi" → OK
const ck = (await post('/api/checkin/now')).body.checkin;
const pend = await get('/api/checkin/pending');
ok(pend.checkin?.id === ck.id, `check-in #${ck.id} ringing`);
await post(`/api/checkin/${ck.id}/answer`);
s = (await post('/api/dialog/start', { mode: 'checkin', checkinId: ck.id })).body;
t = (await post('/api/dialog/turn', { state: s.state, input: { type: 'speech', text: 'नहीं, कोई नहीं।' } })).body;
const cks = await get('/api/checkins');
ok(cks.checkins.find((x) => x.id === ck.id)?.status === 'ok', `check-in → ${cks.checkins.find((x) => x.id === ck.id)?.status}`);

// Offline queue
const off = await post('/api/alerts/offline', { items: [{ id: 'smoke', created_at: Date.now(), lang: 'hi' }] });
ok(off.body.received === 1, 'offline alert accepted');

await post('/api/reset');
console.log(fails ? `\n${fails} check(s) FAILED` : '\nAll smoke checks passed ✓');
process.exit(fails ? 1 : 0);
