# Ruko, Pehle Poocho (रुको, पहले पूछो): Saathi

A voice-first scam guardian for elderly Indians. The elder tells **Saathi** what a suspicious caller said, in any Indian language. Saathi gives a spoken verdict with one action, and alerts the family.

**Live demo:** https://ruko-pehle-poocho.pages.dev · **Testing guide:** https://ruko-pehle-poocho.pages.dev/testing-guide.html · **Side-by-side demo:** https://ruko-pehle-poocho.pages.dev/demo · **Demo video (3 min):** https://youtu.be/W7fryebx3sA

## Quick start: no keys needed

```bash
git clone https://github.com/rohitkamra/scaler-wisprflow-hackathon.git
cd scaler-wisprflow-hackathon
npm install
npm start                    # builds the app and serves it on http://localhost:3001
```

Open **http://localhost:3001/demo** (elder phone + family dashboard side by side). In the phone's debug box press **▶ Auto demo T1→T10**.
Without keys it runs in free mode: Chrome's speech recognition, the browser's voice, and the rule engine. Every page and all acceptance tests work.
`npm test` runs the acceptance tests (T1–T9, edge cases, everyday calls) with no keys. The same check runs on GitHub Actions.

**Optional, for real Indian voices + AI:** `cp .env.example .env` and set `SARVAM_API_KEY`. Nothing else is required.

| Where | URL |
|---|---|
| Laptop: side-by-side demo | http://localhost:3001/demo |
| Elder screen / with debug box | /elder · /elder?debug=1 |
| Family dashboard / setup | /family · /family/setup |
| How to test (both sides) | /testing-guide.html |
| Phone on the same Wi-Fi (HTTPS for the mic) | `npm run phone` → https://<LAN-IP>:5173/elder |

**Hosting:** the live demo runs on **Cloudflare Pages** (static assets + Pages Functions + D1 database): `npm run deploy:cf`, with the key stored as a secret (`npx wrangler pages secret put SARVAM_API_KEY --project-name ruko-pehle-poocho`). A plain Workers config is in `wrangler.worker.jsonc`. The same code also runs as a plain Node server (`npm start`) and on Render (`render.yaml`). A public link is protected by a per-visitor rate limit and a daily cap on paid Sarvam calls (`SAATHI_DAILY_PAID_CALLS`); after the cap it keeps working in free mode. `npm run smoke -- <url>` checks a running deployment end to end.

## Providers (auto-selected from `.env`)

| | With keys | Without keys |
|---|---|---|
| Speech-to-text | Sarvam `saaras:v4` (auto language detection, scam key-terms) → `saarika:v2.5` → OpenAI | Chrome's built-in SpeechRecognition, in the preferred language |
| Voice | Sarvam `bulbul:v4-flash`, voice `kavya_hi_conversational`, natural pace 1.0 | Browser speechSynthesis |
| Reasoning | Sarvam `sarvam-105b-conversations` (cheapest, JSON, ~0.5 s): words follow-up questions, explains the verdict, family steps; never below the rules' floor. Sarvam Translate. OpenAI optional | Rule engine only |

## How it is built

- `config/redflags.json`: red-flag keywords and patterns (English, Devanagari, transliterations, Telugu, Tamil, Bengali and others), plus yes/no words.
- `server/rules.js`: red-flag matching; a hard floor from clear evidence + a soft judgement the AI can refine (fewer false alarms).
- `server/dialog.js`: conversation engine (Flow A/B, follow-up questions, yes/no mode, noise, silence, confirmation, insisting, distress, scammer on the line, out of scope).
- `shared/phrases.js`: every spoken line (hi/en/te/ta/mr/bn complete; gu/kn/ml/pa/or via Sarvam Translate).
- `web/src/lib/elderController.js`: listen → think → speak loop, voice activity detection (1.5 s end of speech), barge-in, 4 s filler, 10 s / offline → cached safety clip, queued alerts.
- Privacy: audio is never stored. Transcripts are stored only inside alerts sent to family, and only with consent.

## Learning docs

Start at [docs/README.md](docs/README.md): product, architecture, conversation flow, scam detection, voice pipeline, edge cases, frontend, backend, testing, mobile demo, tech lessons, and [PENDING.md](docs/PENDING.md) (keys and roadmap).
