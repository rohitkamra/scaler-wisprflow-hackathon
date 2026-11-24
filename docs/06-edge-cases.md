# 6. When things go wrong: edge cases and where they live

**Golden rule:** when unsure, lean towards safety.

| Situation | What Saathi does | Where in code | Try it (debug mode) |
|---|---|---|---|
| **Silence** (6 s) | "मैं सुन रही हूँ, आप बोलिए।" | `dialog.js` silence block; VAD `startTimeoutMs` | "silence" chip |
| **Silent again** | "ठीक है, जब चाहें बटन दबाइए।" → idle. If red flags were already heard → **SUSPICIOUS alert** to family | same | Say "police wala tha", then silence ×2 |
| **Too quiet** | "थोड़ा ज़ोर से बोलिए।" | `lowVolume` from VAD peak | tick "low volume" + type a word |
| **Noise / mumble / < 2 words / gibberish** | "शोर ज़्यादा है। फ़ोन मुँह के पास लाकर फिर से बोलिए।" (max 2) | `isNonsense`, word count | T5 chip ×3 |
| **Still unclear → YES/NO mode** | Questions become yes/no ("क्या उन्होंने पैसे माँगे? हाँ या ना बोलिए।") + giant green हाँ / red ना buttons (the only place buttons replace voice) | `yesNoMode`, `yn_q1..3` phrases | T5 ×3, then tap हाँ |
| **Yes/no words** | haan, ha, ji, yes, ho (Marathi), avunu (Telugu), aamaa (Tamil), hyan (Bengali) / nahi, na, nako, illa, ledu… | `redflags.json` yes/no lists, `text.js yesNo` | |
| **Accent / dialect** (Marwari, Bhojpuri…) | Transcribed as Hindi, understood, replied in simple Hindi. Never asks the elder to "speak properly" | rule keywords include dialect spellings (पइसा); AI prompt mentions dialects | T8 |
| **Language detection fails** | Uses the preferred language from setup | `detectLanguage` fallback | |
| **Mixed languages** | Replies in the dominant language of the last utterance; keeps English loanwords (police, OTP, CBI) | `detectLanguage` | T2 |
| **Possibly misheard red flag** | Confirms **once**: "आपने कहा कि उन्होंने पैसे माँगे, सही है?" Yes → keep the flag; no → drop it | `pendingConfirm`, `confirm_*` phrases; triggered by low STT confidence or the AI | set confidence 0.4, type "unhone paise maange" |
| **"Kya? Phir se bolo"** | Repeats the last reply, slower (0.8) | `HEARING` signal | "kya?" chip |
| **Scammer still on the line** | Skips everything: "अभी फ़ोन काट दीजिए। कोई पुलिस वीडियो कॉल पर गिरफ़्तार नहीं करती।" + alert | `SCAMMER_ON_LINE` signal / AI `scammer_on_line_now` | T9 |
| **Elder insists it's genuine** ("they showed FIR / ID card") | "भारत में डिजिटल अरेस्ट जैसा कोई कानून नहीं है…" at most **twice**, then only offers to call family. Never argues a third time, never helps with payment | `INSIST` signal, `insistCount` | T1, then "insist" chip ×3 |
| **Distress / crying** | Very short: "आप सुरक्षित हैं। आपने कुछ गलत नहीं किया। मैं Rahul को बता रही हूँ।" + alert | `DISTRESS` signal | type "mujhe bahut dar lag raha hai" |
| **Already paid / shared OTP** | URGENT: "घबराइए मत, आपकी गलती नहीं है। तुरंत 1930…" + biggest 1930 button + URGENT alert | `ALREADY_LOST` | T6 |
| **Slow network** (> 4 s) | "एक पल…" | `elderController.process` timers | |
| **Very slow (> 10 s) or offline** | Plays the cached offline clip in the elder's language + call buttons; alert **queued** and sent when back online | `offline()`, `queueAlert`, `flushQueue` | T10 / "simulate offline" |
| **Out of scope** ("aaj mausam kaisa hai") | "मैं फ़ोन पर धोखे से बचाने में मदद करती हूँ…" | `IN_SCOPE` signal | type it |
| **No answer to a check-in** | Rings 30 s → "No answer" on dashboard → one retry after 15 min | `scheduler.js markNoAnswer` | Check in now, don't answer |
| **Browser speech service down while online** | Shows a message instead of wrongly saying "offline" | `listenTurn` network-error check | |

## Rules for tone (product, not code)
- Never make the elder feel accused or foolish.
- Never confirm more than once per turn.
- Never say "safe" or "real".
- Never give instructions that help make a payment.
