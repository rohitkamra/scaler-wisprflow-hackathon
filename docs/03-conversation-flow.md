# 3. The conversation flow

All of this lives in `server/dialog.js` (decisions) and `web/src/lib/elderController.js` (audio loop).

## The persona: Saathi
- Warm, respectful, calm; firm when there is danger.
- Always uses **"aap"** and the elder's chosen address ("Papa ji").
- Each turn has **≤ 2 sentences / 25 words** (the verdict may have 3). Speaking rate is 1.0 (natural; the spec's 0.9 felt slow and robotic in testing), or 0.85 when repeating.
- Reaches a verdict within **3 questions / ~45 seconds**.

## The screen's states

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Thinking: tap mic / app opens
  Thinking --> Speaking: reply ready
  Speaking --> Listening: finished speaking (or elder interrupts = barge-in)
  Listening --> Thinking: 1.5 s of silence after speech
  Speaking --> Verdict: verdict given, nothing more to ask
  Verdict --> Listening: "Shall I call Rahul?" waits for yes/no
  Idle --> Ringing: check-in call arrives
  Ringing --> Speaking: elder taps Answer
  Ringing --> Idle: 30 s, no answer
```

## Flow A: the elder asks ("Poocho")

| Step | What happens | Example |
|---|---|---|
| A1 Greeting | Saathi speaks first | "नमस्ते Papa ji। मैं साथी हूँ। बताइए, किसने फ़ोन किया और क्या कहा?" |
| A2 Elder speaks | Free speech, any language | "Mujhe courier wale ka call aaya, bola parcel mein drugs hai, Mumbai police se baat karao." |
| A3 Analyse | Transcribe → detect language → **rules** → **AI** | Flags: COURIER + AUTHORITY → SUSPICIOUS |
| A4 Ask only what's unknown | Q1 who? / Q2 money-OTP-app? / Q3 secrecy-video-call? | Q1 is skipped (we know they said police), so it asks **Q2** |
| …answer | Re-run rules + AI after every answer; stop as soon as it's clear | "haan, paise bhejne ko bol rahe" → MONEY → **SCAM** |
| A5 Verdict | Spoken + full-screen card | Red: "यह धोखा है। अभी फ़ोन काट दीजिए।…" |
| A6 Offer | "क्या मैं Rahul को अभी फ़ोन लगाऊँ?" | "haan" opens the dialer; "nahi" gets a reminder, then stops |
| A7 Alert | Sent automatically for SCAM / SUSPICIOUS / URGENT | Shows on `/family` within 3 s |

**Shortcut:** if the first sentence already makes it a SCAM (T1: CBI + money laundering + stay on video call + don't tell anyone), Saathi skips the questions and gives the verdict immediately.

## Flow B: Saathi checks in

| Step | What happens |
|---|---|
| B1 | Family taps **Check in now** (or the scheduler fires at a random time 10:00–19:00). The elder screen shows "साथी कॉल कर रही है" with a ringtone for 30 s |
| — | No answer → dashboard logs "No answer" and retries once 15 min later |
| B2 | Elder answers → "आज किसी ने पुलिस, CBI या बैंक वाला बनकर फ़ोन किया, या पैसे माँगे?" |
| B3 | **Clear "no"** ("नहीं, कोई नहीं") → B4. **Anything else** ("haan, ek parcel ka call aaya tha") → continues as Flow A step A3 |
| B4 | Warm close ("बहुत अच्छा… पहले मुझसे पूछिए। अपना ध्यान रखिए।"). Dashboard shows **Check-in OK 4:12 pm** |

## Practical questioning (why it doesn't cry "scam" too early)
- **Instant** only for emergencies: money/OTP already given (URGENT), the scammer still on the line, or **overwhelming** evidence (e.g. CBI + money laundering + "stay on video call" + "don't tell anyone").
- Otherwise Saathi asks **2 questions** (max 3) before deciding. A clear request for money/OTP after a police/bank claim can be decided after 1 answer.
- With the Sarvam AI on, the AI **words the next question** to fit the story ("Did they give a case number or an officer's name?").
- **Ordinary calls** (son, bank confirming an FD, expected delivery) end in NO_SIGNS with no family alert.
- The verdict is spoken as: fixed opener ("यह धोखा है। अभी फ़ोन काट दीजिए।") + the AI's **why** for this call + a fixed safety line.

## How the next step is decided (simplified from `dialogTurn`)

```
1. silence?                 → "I'm listening" (1st) / go idle (2nd; alert if red flags were heard)
2. noise / too quiet?       → "speak louder" / "it's noisy" (max 2) → then YES/NO mode
3. "kya? phir se?"          → repeat last reply, slower (0.8)
4. waiting for call offer?  → yes = dial family, no = reminder + stop
5. check-in first answer?   → clear no = warm close
6. waiting for a confirm / question answer? → record yes/no
7. run RULES on everything the elder said, then AI (may only raise)
8. out of scope?            → "I help with phone fraud…"
9. URGENT                   → verdict URGENT
10. scammer on line now     → "Hang up now" immediately + alert
11. elder insists genuine   → "No digital arrest in Indian law" (max 2×, then only offer the call)
12. distress                → "You are safe, you did nothing wrong, I'm telling Rahul"
13. possibly misheard flag  → confirm once ("You said they asked for money, right?")
14. SCAM                    → verdict
15. else ask the next unknown question (Q1→Q2→Q3), or give the final verdict
```

The order matters. Emergencies (already paid, scammer on the line) are checked before anything polite.

## The "state" object (what the browser carries between turns)

```js
{
  sessionId, mode: 'ask' | 'checkin', lang: 'hi',
  turns: [{ role: 'elder' | 'saathi', text }],
  asked: ['Q2'], pendingQuestion: 'Q2', negatives: [],   // question bookkeeping
  answerFlags: ['MONEY'], confirmed: [], dropped: [],    // yes/no answers → flags
  flags: ['COURIER', 'AUTHORITY', 'MONEY'],
  verdict: 'SCAM', awaitingCallOffer: true,
  noiseRetries: 0, yesNoMode: false, silenceCount: 0, insistCount: 0,
  lastSay: [...], card: {...}, done: false
}
```

## Try it yourself
Open `/elder?debug=1`, tap **T2**, then **T2** again. The debug panel lists every decision step ("rules: SUSPICIOUS…", "ask Q2", "Q2 answered yes → MONEY", "VERDICT SCAM").
