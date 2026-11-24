# 8. Backend and data

## API (`server/index.js`)

| Method & path | What it does |
|---|---|
| `GET /api/config` | Which providers are active (sarvam / openai / browser) + public setup |
| `GET/POST /api/setup` | Read / save setup. Saving also prepares the **offline clip** and reschedules today's check-ins |
| `GET /api/offline-clip` | The safety clip for the elder's phone to cache |
| `POST /api/dialog/start` | Start a conversation (`ask` or `checkin`), returns greeting + state |
| `POST /api/dialog/turn` | **Main call.** `{state, input}` → `{state, say[], card, listen, yesno, dial, status, debug}`; saves alerts and check-in results |
| `POST /api/stt` | WAV audio → `{text, lang, provider, ms}` (audio never stored) |
| `POST /api/tts` | `{text, lang, rate}` → Sarvam audio, or `{fallback: true}` |
| `GET /api/alerts` | Alerts, newest first |
| `POST /api/alerts/offline` | Alerts queued while the phone was offline |
| `POST /api/checkin/now` | Family's "Check in now" |
| `GET /api/checkin/pending` | Elder screen polls this every 3 s |
| `POST /api/checkin/:id/answer` / `no-answer` | Ringing outcome |
| `GET /api/checkins` | History + upcoming times |
| `POST /api/reset` | Clear demo data |

In production the same server also serves the built app from `dist/`.

## Database (`server/db.js` → `data/saathi.db`)

| Table | Key columns |
|---|---|
| `setup` (1 row) | elder_name, address_as, elder_phone, preferred_lang, family_name, family_phone, check-in schedule, consent, offline clip |
| `alerts` | session_id (one per conversation), risk, language, elder_words, elder_words_en, red_flags, caller_identity, summary_en, source |
| `checkins` | trigger (manual/scheduled/retry), status (ringing/ok/no_answer/risk/…), times, retry_of |

**One alert per conversation:** if a conversation goes SUSPICIOUS → SCAM, the same row is updated and its risk only goes **up**. The family sees one escalating card, not duplicates.

## Privacy by design
- **Audio is never stored**: it's transcribed in memory and discarded.
- **Transcripts are stored only inside alerts sent to family**; a NO_SIGNS chat leaves nothing.
- **Consent off** → alerts carry the risk level but no words.
- API keys live only in `.env` (git-ignored) and never reach the browser.

## Check-in scheduler (`server/scheduler.js`), every 5 s
1. Make sure today has N random times in the window (default 2, 10:00–19:00).
2. Due → `ringing` (the elder screen picks it up).
3. Ringing > 45 s → `no_answer`, plus **one retry** 15 min later (`CHECKIN_RETRY_MIN`).

## Configuration
See `.env.example`. Every value is optional.
