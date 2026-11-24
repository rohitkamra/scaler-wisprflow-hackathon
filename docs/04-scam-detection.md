# 4. Scam detection: rules first, AI second

Detection has **two steps**, and the order is deliberate.

```mermaid
flowchart LR
  T["Elder's words<br/>(all turns)"] --> N["Normalise text"]
  N --> R["Step 1: RULES<br/>keyword/regex → red flags → rule table"]
  R --> RR["rule risk"]
  RR --> AI["Step 2: AI judge<br/>(full conversation + rule result)"]
  AI --> M["final risk = max(rule, AI)"]
```

## Step 1: red flags (`config/redflags.json`)

Eight categories (plus one internal):

| Flag | Examples (many languages and spellings) |
|---|---|
| AUTHORITY | police, पुलिस, పోలీస్, CBI, ED, crime branch, cyber cell, TRAI, customs, RBI, income tax, judge, court, bank |
| COURIER | FedEx, courier, parcel, पार्सल, drugs |
| THREAT | arrest, warrant, FIR, money laundering, Aadhaar misuse, jail, गिरफ्तार, జైలు |
| DIGITAL_ARREST *(internal)* | "digital arrest", "virtual arrest", डिजिटल अरेस्ट |
| MONEY | transfer, pay, UPI, safe account, fine, paise, पैसे, **पइसा** (Marwari), డబ్బులు |
| CREDENTIALS | OTP, PIN, CVV, password, ओटीपी, ఓటీపీ |
| REMOTE_APP | AnyDesk, TeamViewer, APK, screen share, "download this app", "click the link" |
| ISOLATION | "don't tell anyone", "stay on video call", किसी को मत बताना, ఎవరికీ చెప్పవద్దు |
| ALREADY_LOST | "maine bhej diye", "I paid", "OTP bata diya", भेज दिए, పంపాను |

There are three kinds of entries:
- **Plain Latin** (`police`) matches as a **whole word**, so "pin" doesn't match inside "spinning".
- **Indic script** (`पुलिस`) matches as a substring, because word boundaries don't work reliably in Indic scripts.
- **`re:` regex** handles phrases with variations: `re:किसी (को|से) (भी )?(मत|नहीं|ना|न) (बता|बोल|कह)`.

### Normalisation (`server/text.js → normalize`)
Before matching: lower-case, remove punctuation, remove the Devanagari **nukta** (फ़ोन → फोन), turn **chandrabindu** into **anusvara** (हाँ → हां), and remove invisible joiners used in Telugu. Different spellings of the same word then match the same keyword.

**Lesson:** real-world text matching is mostly about normalisation. A bug I fixed: "money laundering" also matched MONEY, so the alert wrongly said "asked for money". The fix was a negative-lookahead regex: `\bmoney\b(?! launder)`.

## Mentions vs requests (the fix for false alarms)
Saying "bank", "money" or "OTP" is just a **mention** (`MONEY`, `CREDENTIALS`, weak). The caller **asking** for it is a **request** (`MONEY_REQUEST`, `CRED_REQUEST`, strong): "paise bhejo", "OTP bata do", "OTP చెప్పమన్నారు". "My son transferred money" or "I got an OTP SMS" no longer count as scams. `ALREADY_LOST` also now needs the **elder** to be the one who paid ("maine bhej diye", "I paid"), not the son.

## The new rule assessment (`server/rules.js → assess`)
| Output | Meaning |
|---|---|
| **floor** | What clear evidence proves (credential request, app install, authority + threat/secrecy/money request, digital arrest). The AI can never go below this. |
| **weak** | The rules' softer guess from hints (used when there's no AI). |
| **overwhelming** | So clear that Saathi warns at once (digital arrest, or authority + 2 strong signals). |

## The old rule table (still the spirit of `assess`). The highest rule wins

| Rule | Result |
|---|---|
| ALREADY_LOST | **URGENT** |
| "digital/virtual arrest" | **SCAM** |
| CREDENTIALS requested | **SCAM** |
| REMOTE_APP | **SCAM** |
| (AUTHORITY or COURIER) + any of (MONEY, ISOLATION, THREAT) | **SCAM** |
| MONEY by unknown caller | SUSPICIOUS |
| only AUTHORITY or COURIER so far | SUSPICIOUS (keep asking) |
| some other partial flag | UNCLEAR (keep asking) |
| no flags, clear description | NO_SIGNS |

Risk order: `NO_SIGNS < UNCLEAR < SUSPICIOUS < SCAM < URGENT`.

With the AI on: **final = max(rules floor, AI judgement)**. The AI replaces the soft guesses (fewer false alarms), but can't overrule hard evidence.

## Step 2: the AI judge (`server/ai.js`)

The AI gets the **whole conversation**, the **rule result**, and the elder's setup. It returns **strict JSON**:

```json
{ "language": "hi", "risk": "SCAM", "red_flags": ["AUTHORITY","THREAT"],
  "caller_claimed_identity": "CBI", "asked_for": ["stay_on_call"],
  "scammer_on_line_now": false, "needs_confirmation": null, "next_question": null,
  "reply_text": "...", "family_summary_en": "...", "elder_words_en": "..." }
```

### Why "AI may RAISE the risk, never LOWER it"
- Rules are **predictable and testable**, but they miss paraphrases ("they said my name is in a drugs case and I should keep the camera on").
- AI is **flexible**, but it can be wrong or confidently say "this seems fine".
- The code takes `max(rule, AI)` and never the other way round. The AI can catch what rules miss, but it can't talk the system out of a warning the rules raised. This is the **golden rule** in code form: a wrongly warned elder costs one phone call; a wrongly reassured elder can lose their savings.

### What else the AI adds
- Interprets **dialects** (the prompt says the speaker may use Marwari/Bhojpuri/Haryanvi).
- Detects the language more precisely (e.g., Marathi vs Hindi; both use Devanagari).
- Writes the **English summary** and **translation** for the family alert.
- Flags possibly **misheard** words that need a confirmation.
- **Translates** Saathi's lines into languages we don't have templates for (`server/i18n.js`).

**Which AI?** With a Sarvam key it uses **`sarvam-105b-conversations`** (Sarvam's cheapest chat model, built for voice agents, no hidden reasoning tokens) in JSON mode, so replies take ~0.5 s. Translations use the **Sarvam Translate** API (`sarvam-translate:v1`). OpenAI is an optional alternative (`LLM_PROVIDER=openai`). With no key at all, it runs rules only; all acceptance tests pass in both modes.

### Two safety guards on the AI (learned from live testing)
1. **URGENT only if money/OTP is really gone.** In testing, the AI called "police asked me to send money" URGENT, which would tell the elder "call 1930, the money is gone". The code caps the AI at SCAM unless an ALREADY_LOST flag was heard.
2. **Ask one question before overriding the spec flow.** For a bare "courier/police called" story the rules say SUSPICIOUS and ask Q2 (spec T2). If the AI already thinks SCAM, Saathi still asks that one question, but remembers the AI's level (`aiFloor`), so the final verdict can't drop below SCAM.

## The verdict never says "safe"
Even NO_SIGNS says *"I didn't hear any danger signs. **Still**, never give money or an OTP to anyone over the phone."* This is a product decision: the system only heard a summary, so it can't promise anything.

## Exercise
Add a new scam type, e.g. the **electricity disconnection** scam ("bijli kat jayegi, abhi is number pe pay karo"):
1. Add "bijli kat", "बिजली कट", "electricity disconnect" to THREAT in `redflags.json`.
2. Add a test to `scripts/test-dialog.js` expecting SCAM. (AUTHORITY "bijli vibhag" + THREAT + MONEY.)
3. Run `npm test`.
