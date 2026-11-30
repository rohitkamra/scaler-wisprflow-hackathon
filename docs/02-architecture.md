# 2. Architecture: the big picture

## One diagram

```mermaid
flowchart LR
  subgraph Phone["Elder's phone (browser / PWA)"]
    UI["/elder React page"] --> C["ElderController<br/>(listen → think → speak loop)"]
    C --> MIC["Mic + VAD<br/>(listen.js)"]
    C --> SPK["Speaker<br/>(speaker.js)"]
  end
  subgraph Server["Node.js + Express (server/)"]
    API["REST API<br/>index.js"] --> D["Dialog engine<br/>dialog.js"]
    D --> R["Rule engine<br/>rules.js + redflags.json"]
    D --> AI["AI judge<br/>ai.js"]
    API --> SP["Speech<br/>speech.js"]
    API --> DB[("SQLite<br/>data/saathi.db")]
    SCH["Check-in scheduler"] --> DB
  end
  subgraph Cloud["External services (optional)"]
    SARVAM["Sarvam AI<br/>STT saaras:v4 · TTS bulbul:v4-flash<br/>LLM sarvam-105b · Translate"]
    OPENAI["OpenAI (optional)"]
  end
  FAM["/family dashboard<br/>(polls every 3 s)"] --> API
  C -- "/api/stt, /api/dialog/turn, /api/tts" --> API
  SP --> SARVAM
  SP --> OPENAI
  AI --> SARVAM
  AI -.-> OPENAI
```

## The stack and why each piece

| Layer | Choice | Why |
|---|---|---|
| Frontend | **React + Vite + Tailwind** | Fast to build; Vite gives instant reloads; Tailwind keeps big, high-contrast styling simple |
| App shell | **PWA** (manifest + service worker) | Installable on Android like an app, works offline for the safety clip |
| Backend | **Node.js + Express** | Same language as frontend; small, readable API |
| Storage | **SQLite** (`better-sqlite3`) | A single file, no database server to set up. Perfect for a prototype |
| Speech-to-text | **Sarvam `saaras:v4`** → `saarika:v2.5` → OpenAI → browser | Built for Indian languages, auto-detects the language, accepts scam key-terms (CBI, OTP…) |
| Text-to-speech | **Sarvam `bulbul:v4-flash`**, voice `kavya_hi_conversational` → browser speechSynthesis | Natural conversational female voice that speaks all supported languages |
| Reasoning | **Sarvam `sarvam-105b`** (JSON mode, thinking off) + **Sarvam Translate**; OpenAI optional | Understands dialects and paraphrases that rules miss; one key for everything |

**Graceful degradation** is a core principle: every external service has a fallback, so the app still works (with less quality) when a key is missing or the network is bad.

## Folder map

```
scaler wisprflow hackathon/
├── config/redflags.json      ← all scam keywords/patterns (edit without touching code)
├── shared/phrases.js         ← every sentence Saathi speaks, per language (used by server AND browser)
├── server/
│   ├── index.js              ← Express routes (the API)
│   ├── dialog.js             ← conversation brain: decides what to say next
│   ├── rules.js              ← red-flag matching + the exact rule table
│   ├── text.js               ← normalising text, detecting language, yes/no
│   ├── ai.js                 ← OpenAI calls (judgment + translation)
│   ├── i18n.js               ← "give me this line in Telugu" (template → AI → Hindi)
│   ├── speech.js             ← Sarvam/OpenAI speech-to-text and text-to-speech
│   ├── db.js                 ← SQLite tables and queries
│   └── scheduler.js          ← random daily check-ins, ring timeout, retry
├── web/                      ← the React app (Vite root)
│   ├── public/               ← manifest, icon, service worker
│   └── src/
│       ├── pages/            ← Home, Elder, Family, Setup, Demo
│       └── lib/              ← elderController, listen (mic/VAD), speaker, api, sounds
├── scripts/test-dialog.js    ← automated acceptance tests
└── docs/                     ← you are here
```

## How one turn travels through the system

```mermaid
sequenceDiagram
  participant E as Elder
  participant B as Browser (ElderController)
  participant S as Server
  participant X as Sarvam / OpenAI
  E->>B: speaks ("CBI wale bol rahe...")
  B->>B: VAD detects 1.5 s silence → WAV
  B->>S: POST /api/stt (audio)
  S->>X: speech-to-text
  X-->>S: transcript + language
  S-->>B: text
  B->>S: POST /api/dialog/turn {state, input}
  S->>S: rules → (AI may raise risk) → decide
  S->>S: save alert if risky
  S-->>B: {say[], card, listen, dial}
  B->>S: POST /api/tts (each sentence)
  S->>X: text-to-speech
  B->>E: plays voice + shows verdict card
  B->>B: listens again
```

## A key design decision: the server is stateless per conversation

The browser holds the conversation `state` (turns so far, flags found, questions asked…) and sends it with every turn. The server computes the next step and returns the new state.

**Why:** there are no sessions to manage or lose, it's easy to test (feed in a state, check what comes out), and it's easy to scale later. The trade-off is that the state travels over the network every turn. That's fine, because it's small.

## Where it runs
| | Local / any Node host | Cloudflare Pages (live demo) |
|---|---|---|
| Entry | `server/index.js` (Hono on Node) | `functions/api/[[path]].js` (Hono on Pages Functions; `worker/index.js` for plain Workers) |
| API | `server/app.js`, shared | same file |
| Database | SQLite file `data/saathi.db` (`server/db-node.js`) | D1 (`server/db-d1.js`) |
| Frontend | `dist/` served by the Node server | Pages static hosting (free, unlimited) |
| Check-ins | 5-second interval | advance on each elder/dashboard poll (Workers version also has a cron) |
| Secrets | `.env` | `wrangler pages secret put SARVAM_API_KEY` |

## Ports and processes

| Command | What runs |
|---|---|
| `npm run dev` | API on :3001 (auto-restarts) + Vite dev server on :5173 (hot reload) |
| `npm run phone` | Builds the app, then API on :3001 (also serves the app) + **HTTPS** preview on :5173 for phones |
| `npm start` | Build + API on :3001 only |
| `npm test` | Acceptance tests, no server needed |
