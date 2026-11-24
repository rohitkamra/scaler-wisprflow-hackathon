# 11. Tech lessons: what this project teaches

Each lesson names where to look in the code, plus a small exercise.

## 1. Rules + AI together (hybrid AI systems)
Deterministic rules give **predictability and tests**; an LLM gives **understanding of messy language**. Combine them with a safety contract: `final = max(rules, AI)`. This pattern applies to fraud, moderation, medical triage, anything where a miss is costly.
- Look at: `server/rules.js → ruleRisk`, `server/dialog.js` (the "AI may only RAISE" block).
- Exercise: make the AI unable to raise NO_SIGNS straight to URGENT without an ALREADY_LOST flag. Is that safer or riskier?

## 2. Structured output from LLMs
Ask for **strict JSON** with a schema (`response_format: json_object`), validate every field, and never trust it blindly (check that `language` is in the allowed list, flags are known names, etc.).
- Look at: `server/ai.js`, the merge block in `dialog.js`.

## 3. Graceful degradation / fallbacks
Every external dependency has a plan B: Sarvam → OpenAI → browser; AI → rules; network → cached clip + queue. The app gets worse, never broken.
- Look at: `server/speech.js → transcribe`, `speaker.js → speak`, `elderController.offline`.
- Exercise: unplug the internet mid-conversation and trace which code path runs.

## 4. Conversation as a state machine
A dialog is "state + input → new state + output". Keeping it a pure-ish function makes it testable and easy to reason about.
- Look at: `newState` / `dialogTurn` in `dialog.js`; `scripts/test-dialog.js`.
- Exercise: add a Q4 ("Did they send a link on WhatsApp?") and its test.

## 5. Stateless server, state on the client
The server stores nothing per conversation; the browser sends the state each turn. Trade-off: simpler scaling and testing, versus a slightly larger request.

## 6. Real-time audio in the browser
`getUserMedia`, `AudioContext`, RMS loudness, adaptive noise floor, voice-activity detection, WAV encoding, echo-aware barge-in.
- Look at: `web/src/lib/listen.js`.
- Exercise: change end-of-speech from 1.5 s to 1.0 s and feel the difference when talking slowly.

## 7. Multilingual text handling
Unicode normalisation (NFC, nukta, chandrabindu, zero-width joiners), script detection by Unicode ranges, Hinglish detection by common words, word-boundary pitfalls in Indic scripts.
- Look at: `server/text.js`.
- Exercise: add Gujarati yes/no words and a Gujarati phrase set.

## 8. Async cancellation in UI code
The "generation counter" (`gen`) cancels stale async flows without threading AbortControllers everywhere.
- Look at: every `if (g !== this.gen) return;` in `elderController.js`.

## 9. Accessibility for elders (and stress)
Large type, full-screen colour + icon, ≤ 2 actions, voice first, never blame, short sentences, repeat slower on request. Designing for the hardest moment makes the product good for everyone.

## 10. Privacy by design
Don't store what you don't need (no audio). Store sensitive text only when it is acted on (alerts). Respect consent. Keep keys server-side.

## 11. PWA and offline-first
Manifest + service worker + `localStorage` queue = an app that installs from a link and keeps protecting the elder without the network.

## 12. Testing what matters
Acceptance tests written from the **spec's own examples** (T1–T10) catch real bugs. Two found while building: "money laundering" counting as a money request, and duplicate offline alerts.

## Tools used
React 19, Vite, Tailwind CSS 4, Express 5, better-sqlite3, Sarvam AI (STT `saarika`, TTS `bulbul`), OpenAI (chat + transcription), Web Speech API, Web Audio API, Service Workers.
