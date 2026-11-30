// Local Node server: the shared API (server/app.js) + the built React app from dist/ + the check-in scheduler.
import 'dotenv/config';
import fs from 'fs';
import os from 'os';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app.js';
import { createStore } from './store.js';
import { nodeAdapter } from './db-node.js';
import { providers } from './speech.js';
import { tick } from './scheduler.js';

const PORT = Number(process.env.PORT || 3001);
const store = createStore(nodeAdapter(), { migrate: true });
const app = createApp(() => store);

if (fs.existsSync('dist')) {
  app.use('/*', serveStatic({ root: './dist' }));
  app.get('*', serveStatic({ path: './dist/index.html' })); // single-page app: /elder, /family, …
}

serve({ fetch: app.fetch, port: PORT, hostname: '0.0.0.0' }, () => {
  const p = providers();
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i?.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log(`\n🛡️  Saathi API on http://localhost:${PORT}  (LAN: ${ips.map((ip) => `http://${ip}:${PORT}`).join(', ') || '-'})`);
  console.log(`   STT: ${p.stt}   TTS: ${p.tts}   AI: ${p.llm ? p.llmModel : 'off (rules only)'}`);
  if (!fs.existsSync('dist')) console.log('   (no dist/ build: use the Vite dev server on :5173)');
  tick(store, { force: true });
  setInterval(() => tick(store, { force: true }), 5000);
});
