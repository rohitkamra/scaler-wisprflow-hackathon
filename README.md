# Ruko, Pehle Poocho (रुको, पहले पूछो): Saathi

A voice-first scam guardian for elderly Indians. The elder tells **Saathi** what a suspicious caller said, in any Indian language. Saathi gives a spoken verdict with one action, and alerts the family.

## Run it

```bash
npm install
cp .env.example .env        # optional: add SARVAM_API_KEY / OPENAI_API_KEY
npm run phone               # build + API (:3001) + HTTPS server (:5173) for phones on your Wi-Fi
```

| Where | URL |
|---|---|
| Laptop: side-by-side demo | http://localhost:3001/demo |
| Elder phone (same Wi-Fi) | https://<your-LAN-IP>:5173/elder (accept the self-signed certificate warning once) |
| Family dashboard | /family · setup at /family/setup |
| Debug / judge mode | /elder?debug=1 (type transcripts, one-tap acceptance tests T1–T10) |

Debug mode also has **▶ Auto demo T1→T10**. Other scripts: `npm run dev` (hot reload), `npm test` (acceptance tests T1–T9 + edge cases against the engine).

Phones need HTTPS to use the microphone. If the self-signed certificate is a problem, run a tunnel such as `cloudflared tunnel --url http://localhost:3001` and open the URL it gives you.

## Providers (auto-selected from `.env`)

| | With keys | Without keys |
|---|---|---|
| Speech-to-text | Sarvam `saaras:v4` (auto language detection, scam key-terms) → `saarika:v2.5` → OpenAI | Chrome's built-in SpeechRecognition, in the preferred language |
| Voice | Sarvam `bulbul:v4-flash`, voice `kavya_hi_conversational`, natural pace 1.0 | Browser speechSynthesis |
| Reasoning | Sarvam `sarvam-105b-conversations` (cheapest, JSON, ~0.5 s): words follow-up questions, explains the verdict, family steps; never below the rules' floor. Sarvam Translate. OpenAI optional | Rule engine only |

## How it is built

- `config/redflags.json`: red-flag keywords and patterns (English, Devanagari, transliterations, Telugu, Tamil, Bengali and others), plus yes/no words.
- `server/rules.js`: the exact rule table from the spec (URGENT > SCAM > SUSPICIOUS).
- `server/dialog.js`: conversation engine (Flow A/B, follow-up questions, yes/no mode, noise, silence, confirmation, insisting, distress, scammer on the line, out of scope).
- `shared/phrases.js`: every spoken line (hi/en/te/ta/mr/bn complete; gu/kn/ml/pa/or via Sarvam Translate).
- `web/src/lib/elderController.js`: listen → think → speak loop, voice activity detection (1.5 s end of speech), barge-in, 4 s filler, 10 s / offline → cached safety clip, queued alerts.
- Privacy: audio is never stored. Transcripts are stored only inside alerts sent to family, and only with consent.

## Learning docs

Start at [docs/README.md](docs/README.md): product, architecture, conversation flow, scam detection, voice pipeline, edge cases, frontend, backend, testing, mobile demo, tech lessons, and [PENDING.md](docs/PENDING.md) (keys and roadmap).
