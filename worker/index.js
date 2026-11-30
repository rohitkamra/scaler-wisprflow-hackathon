// Cloudflare Workers entry. Static files (the React app, testing guide) are served by Workers Static Assets;
// only /api/* reaches this code. Data lives in D1; check-ins advance on a cron and on dashboard polls.
import { createApp } from '../server/app.js';
import { createStore } from '../server/store.js';
import { d1Adapter } from '../server/db-d1.js';
import { tick } from '../server/scheduler.js';

let store; // one per server instance; env.DB is the same binding for every request
const getStore = (env) => (store ||= createStore(d1Adapter(env.DB)));

const app = createApp((c) => getStore(c.env));

export default {
  fetch: (request, env, ctx) => app.fetch(request, env, ctx),
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(getStore(env), { force: true }));
  },
};
