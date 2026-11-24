# 1. Product: what it is and why it matters

## The problem

"Digital arrest" and impersonation scams target elderly Indians. A caller pretends to be police, CBI, customs, TRAI, a bank or a courier company. They create **fear** ("your Aadhaar is linked to drugs / money laundering, you will be arrested"), keep the victim **isolated** ("stay on the video call, don't tell anyone"), and push them to **pay** or share an **OTP**.

The weapon is fear, not technology. A retired professor falls for it as easily as someone who can't read. What saves people is usually **one calm voice saying "stop, this is fake"** before the money moves.

## The idea: "Ruko, Pehle Poocho" (Stop, ask first)

Give the elder a calm, trusted voice ("Saathi", meaning companion) that they can simply **talk to**, in their own language. No reading, no typing, no menus.

## Who uses it

| User | Situation | What they need |
|---|---|---|
| **Elder** (60–85) | Often alone, scared, rushed; weak eyes, shaky hands, maybe hard of hearing; any Indian language or dialect | Speak and listen only. Giant mic button, giant text, one clear action |
| **Family member** (25–50) | Lives in another city or abroad | Instant alert with what happened, a "Call" button, peace of mind via check-ins |

**Design for panic, not calm.** Every choice follows from this: auto-listening, at most 2 sentences per reply, a full-screen colour for the verdict, at most 2 buttons.

## Feature list (what exists in the prototype today)

### For the elder (`/elder`)
- **Voice only.** Opens and starts listening after a greeting. One giant round mic button (≥ 60% of screen width), 28px+ text.
- **Any language.** Hindi, English, Hinglish, Telugu fully written. Tamil, Marathi and Bengali are also fully written. Gujarati, Kannada, Malayalam, Punjabi and Odia work through AI translation when an OpenAI key is added.
- **Dialects** (Marwari, Bhojpuri, Haryanvi…) are understood as Hindi and answered in simple Hindi.
- **Smart follow-ups.** Asks only what it still needs (who were they? did they ask for money/OTP? did they say keep it secret?), max 3 questions.
- **Four verdicts, each with a full-screen colour.** SCAM (red), SUSPICIOUS (amber), NO_SIGNS (green; it never says "safe"), and URGENT (red, flashing) when money or an OTP is already gone.
- **One action.** "Shall I call Rahul now?" Saying "haan" opens the phone dialer. The **1930** cyber-crime helpline button appears for SCAM and URGENT.
- **Check-in calls.** A full-screen "Saathi is calling" screen with ringtone and a giant green Answer button.
- **Kind to real life.** Handles silence, noise, mumbling, "kya? phir se bolo", crying, "but they showed me an FIR", the scammer still being on the line, and no internet.

### For the family (`/family`, `/family/setup`)
- **One-time setup.** Elder's name, how to address them ("Papa ji", "Amma"), preferred language, family contact, check-in schedule, consent.
- **Live alert list**, refreshed every 3 seconds. Each alert has the risk colour, time, language, the elder's own words (plus an English translation when AI is on), red-flag chips, a one-line summary, a "Call Papa ji" button and a **simulated WhatsApp message**.
- **"Check in now"** rings the elder's screen. The result is logged as "Check-in OK 4:12 pm", "No answer" (retried after 15 minutes) or "RISK".

## How it is useful (the value story)

1. **Interrupts the scam at the critical moment.** The scam works because the victim is isolated. Saathi breaks the isolation in seconds, without the elder needing to find a number or explain to a person.
2. **Speaks their language, literally.** A Telugu-speaking grandmother hears Telugu. A Marwari-speaking grandfather is understood.
3. **Catches scams the elder doesn't report.** Proactive check-ins ask the question for them, twice a day.
4. **Gets family involved immediately.** Alerts arrive before or during the scam, not days later.
5. **Damage control when it's too late.** URGENT mode tells them to call 1930 fast, because acting within the first hours can freeze the money. It says "it's not your fault", because shame stops people from reporting.
6. **Safe by design.** When unsure, it leans toward caution. A false alarm costs one phone call to family; a false "all clear" can cost life savings.

## What it deliberately does NOT do (yet)
- Listen to live phone calls (Android blocks this for apps).
- Place real phone calls to basic phones, or send real WhatsApp messages (simulated in the dashboard).
- Detect voice clones.

See [PENDING.md](PENDING.md) for the roadmap.
