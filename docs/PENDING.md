# Pending work and future features

## A. To finish the current prototype

### 1. API keys (in `.env`, never commit it)
| Key | Status | What it unlocks |
|---|---|---|
| `SARVAM_API_KEY` | ✅ Added and verified. Powers **everything**: STT `saaras:v4`, voice `bulbul:v4-flash` / `kavya_hi_conversational`, AI judgment `sarvam-105b`, translation `sarvam-translate:v1` | Real Indian-language speech-to-text with **automatic language detection**, warm female Sarvam voice in all 11 languages, offline clip recorded in the Sarvam voice |
| `OPENAI_API_KEY` | ➖ Not needed any more (optional alternative; set `LLM_PROVIDER=openai` to prefer it) | AI judgment (can raise risk, understands paraphrases and dialects better), English translation of the elder's words in alerts, AI-written family summary, translations for gu/kn/ml/pa/or, transcription fallback |

- No SDK needed: the app calls both APIs over HTTPS with `fetch` (`server/speech.js`, `server/ai.js`).
- After editing `.env`, restart the server (`npm run phone`, or `npm start`).
- Model names are configurable in `.env`: `SARVAM_STT_MODEL` (`saaras:v4`), `SARVAM_TTS_MODEL` (`bulbul:v4-flash`), `SARVAM_TTS_SPEAKER` (`kavya_hi_conversational`; other natural female options: `simran_hi_conversation`, `roopa_hi_companion`, `ritu_hi_customer_warm`, `kavitha_te_conversation`), `SARVAM_LLM_MODEL` (`sarvam-105b-conversations`, the cheapest chat model at ₹10 / ₹25 per 1M tokens; no hidden reasoning tokens; ≈ 2 paise per turn), `SAATHI_SPEECH_RATE` (1.0).

### 2. Verify with real keys and devices (not yet tested)
- [x] Sarvam STT/TTS calls succeed with the real key (STT 0.2–0.5 s; TTS 1.4–1.7 s per sentence).
- [x] Voice chosen: Kavya (`kavya_hi_conversational`, bulbul:v4-flash) at natural pace 1.0. Confirm by ear on a phone; try `ritu_hi_customer_warm` or `roopa_hi_companion` if Kavya isn't right.
- [ ] Per-language persona voices (e.g. `kavitha_te_conversation` for Telugu) if Kavya's accent in some language sounds off.
- [ ] Faster replies: TTS takes 1.5–2 s per sentence. Consider Sarvam streaming TTS, or pre-recording the fixed lines (greeting, questions, verdicts) once at setup.
- [x] AI judgment end to end with Sarvam `sarvam-105b`: ~0.4 s, all T1–T9 + E1–E8 pass with AI on.
- [x] Sarvam Translate for alert translations and gu/kn/ml/pa/or lines.
- [ ] Speaking into a real phone microphone: VAD thresholds, the 1.5 s end-of-speech, the low-volume detection.
- [ ] Barge-in on a real phone speaker (echo must not interrupt Saathi).
- [ ] Telugu / Tamil / Bengali voices on the phone.
- [ ] T5 with a real loud TV in the background.
- [ ] T10 with real airplane mode on a phone (service worker cached the app).
- [ ] iPhone Safari (autoplay, voices, mic permission).

### 3. Small gaps in the current build
- [x] **Public HTTPS link:** https://ruko-pehle-poocho.pages.dev (Cloudflare Pages + D1, free plan, separate from other apps on the account; no account name in the link).
- [ ] Make the GitHub repo public (Settings → General → Danger zone → Change visibility).
- [ ] Record and upload the 3-minute demo (`docs/DEMO-VIDEO.md`).
- [ ] PWA icon is SVG only; add 192/512 px PNG icons for older Android launchers.
- [ ] "Call [elder]" needs the elder's phone number, entered in Setup.
- [ ] Family dashboard has no login. Anyone with the link can see alerts (fine for a demo, not for real use).
- [ ] Single elder / single family. No multi-user accounts yet.
- [ ] Gujarati, Kannada, Malayalam, Punjabi, Odia phrases come from AI translation. Write native, reviewed templates.
- [ ] Have a native speaker review all Telugu/Tamil/Marathi/Bengali phrases.

### 4. Done in the "practical questioning" update
- [x] Ask 2–3 questions before a verdict (instant only for emergencies / overwhelming evidence).
- [x] AI words questions to fit the story; AI explains *why* in the verdict.
- [x] Mentions vs requests (money / OTP), so everyday calls stay NO_SIGNS.
- [x] URGENT: spoken 3-step plan + steps on the elder's card; official Govt/RBI recovery checklist + AI case-specific steps on the family dashboard.
- [ ] Have a native speaker review the AI's wording in Telugu/Tamil/Bengali/Marathi.
- [ ] Track AI spend per day (Sarvam dashboard) during testing.

## B. Future features (roadmap)

### Protection
- **Real alerts:** WhatsApp Business API / SMS / push notifications to family instead of the simulated preview.
- **Real outbound check-in calls** to basic phones (Exotel/Twilio voice + Sarvam voice) for elders without smartphones.
- **Android companion app:** detect an incoming call from an unknown number and show a "Ruko, Pehle Poocho" bubble after it ends; screen SMS for scam links.
- **Voice-clone / relative-in-trouble check:** a family "safe word" Saathi can ask about.
- **Scam number lookup:** check the caller's number against reported scam databases; one-tap report to cybercrime.gov.in / Chakshu.
- **Bank freeze helper:** after URGENT, guide the family through 1930 + bank fraud lines + a checklist of what to tell them.
- **Multiple family members** with escalation (if Rahul doesn't respond in 5 min, alert Priya).

### Intelligence
- Learn new scam scripts from reported alerts (with consent), and update `redflags.json` centrally.
- Confidence-aware STT: use word-level confidence from Sarvam to trigger "did you say…?" more precisely.
- Streaming STT/TTS for faster replies (< 2 s).
- Fully offline on-device rules (run `rules.js` in the browser) so even offline it can give a basic verdict, not just the generic clip.

### Experience
- Saathi remembers past calls ("the same courier people called you on Monday").
- Daily 30-second "scam of the week" awareness tip in the elder's language.
- Large-print family contact card and 1930 sticker for the fridge (printable).
- Dashboard analytics: scam types per month, check-in streaks.

### Engineering
- Auth for the family dashboard; per-family data isolation.
- Postgres instead of SQLite for multi-user hosting.
- WebSockets/SSE instead of 3-second polling.
- End-to-end browser tests (Playwright) for T1–T10, plus CI on GitHub Actions.
- Error monitoring and latency metrics per provider.
