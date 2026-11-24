# Learning guide: Ruko, Pehle Poocho (Saathi)

These notes explain the prototype from three angles: **the product** (who it helps and how), **the flow** (what happens, step by step), and **the tech** (how each part is built and what you can learn from it).

Read them in order the first time. Each file stands on its own afterwards.

| # | File | What you will understand |
|---|---|---|
| 1 | [01-product-and-why.md](01-product-and-why.md) | The problem, the users, every feature, and why it is useful |
| 2 | [02-architecture.md](02-architecture.md) | The big picture: frontend, backend, AI services, folder map |
| 3 | [03-conversation-flow.md](03-conversation-flow.md) | Flow A (elder asks) and Flow B (check-in call), turn by turn |
| 4 | [04-scam-detection.md](04-scam-detection.md) | Red flags, the rule table, the AI layer, and "raise, never lower" |
| 5 | [05-voice-pipeline.md](05-voice-pipeline.md) | Microphone → speech-to-text → text-to-speech, VAD, barge-in |
| 6 | [06-edge-cases.md](06-edge-cases.md) | Silence, noise, accents, insisting, distress, offline… and where each lives in code |
| 7 | [07-frontend.md](07-frontend.md) | React pages, the controller pattern, PWA, offline queue |
| 8 | [08-backend-and-data.md](08-backend-and-data.md) | Express API, SQLite tables, privacy, the check-in scheduler |
| 9 | [09-testing-and-demo.md](09-testing-and-demo.md) | Automated tests, debug mode, auto demo, demo script |
| 10 | [10-mobile-demo.md](10-mobile-demo.md) | How to run and present it on a phone |
| 11 | [11-tech-lessons.md](11-tech-lessons.md) | Concepts and patterns worth learning, with small exercises |
| — | [PENDING.md](PENDING.md) | What is not done yet: API keys, unverified parts, future features |

## The 30-second version

An elderly person gets a frightening call ("I am from CBI, your Aadhaar is linked to money laundering, stay on video call"). They open Saathi and **speak**. Saathi:

1. turns their speech into text, in any Indian language;
2. checks it against scam patterns (rules first, then AI);
3. asks at most 3 short questions if it is unsure;
4. **speaks** a verdict in the elder's own language ("This is a fraud. Hang up now."), with one big button;
5. alerts the family dashboard instantly.

It also **rings the elder twice a day** ("Did anyone call pretending to be police?") so scams are caught even when the elder doesn't think to ask.
