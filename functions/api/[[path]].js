// Cloudflare Pages Functions entry: every /api/* request goes to the shared Hono API.
// Static files (the React app, testing guide) are served by Pages itself; no account name in the link.
import { createApp } from '../../server/app.js';
import { createStore } from '../../server/store.js';
import { d1Adapter } from '../../server/db-d1.js';

let store; // one per server instance
const app = createApp((c) => (store ||= createStore(d1Adapter(c.env.DB))));

export const onRequest = (ctx) => app.fetch(ctx.request, ctx.env, ctx);
