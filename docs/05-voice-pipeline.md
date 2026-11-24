# 5. The voice pipeline

The elder never reads or types, so voice is the whole product. Files: `web/src/lib/listen.js`, `web/src/lib/speaker.js`, `server/speech.js`.

## Listening: microphone → "they finished talking" → audio file

```mermaid
flowchart LR
  M["getUserMedia<br/>(echo cancel, noise suppression, auto gain)"] --> P["ScriptProcessor<br/>2048-sample frames"]
  P --> RMS["loudness (RMS) per frame"]
  RMS --> VAD{"VAD"}
  VAD -- "loud ≥150 ms" --> REC["recording…"]
  REC -- "quiet ≥1.5 s" --> WAV["encode 16 kHz WAV"]
  VAD -- "nothing for 6 s" --> SIL["silence event"]
```

### Voice Activity Detection (VAD), explained simply
- Every ~43 ms the code measures how **loud** the sound is (RMS = root-mean-square of the samples).
- It keeps a moving estimate of the **background noise floor** (fan, traffic).
- **Speech starts** when the sound is louder than `max(0.012, 3 × floor)` for 150 ms.
- **Speech ends** after **1.5 s** below that level (as the spec requires).
- It keeps 0.5 s of **pre-roll** audio, so the first syllable isn't cut off.
- **No speech for 6 s** → a "silence" event ("मैं सुन रही हूँ, आप बोलिए").
- **Low volume** = speech detected, but the peak stayed quiet, so Saathi says "थोड़ा ज़ोर से बोलिए".

### Why we build our own WAV
Sarvam and OpenAI both accept WAV reliably. Browser recorders produce different formats (webm on Chrome, mp4 on Safari). So we downsample to **16 kHz mono 16-bit PCM** and write the 44-byte WAV header ourselves (`encodeWav`). It's small, universal, and exactly what speech models expect.

## Speech-to-text (`server/speech.js → transcribe`)
1. **Sarvam `saaras:v4`** with `language_code: "unknown"` (**automatic language detection**) and `keyterms` (CBI, OTP, Aadhaar, parcel… to bias recognition towards scam vocabulary). Falls back to `saarika:v2.5`. Returns the transcript and a language code (e.g. `te-IN`). Note: it writes abbreviations with dots ("सी.बी.आई."), so text normalisation joins them back ("सीबीआई").
2. If Sarvam fails → **OpenAI** transcription (`gpt-4o-mini-transcribe`), with a prompt hinting at Indian words like CBI, OTP and Aadhaar.
3. **No keys at all** → the browser's own **SpeechRecognition** (Chrome). It needs a fixed language, so it uses the elder's preferred language from setup.

Audio is processed **in memory only** and never written to disk (privacy).

## Language detection (`server/text.js → detectLanguage`)
Even after STT we check the **script** of the text:
- Telugu letters → `te`, Tamil → `ta`, Bengali → `bn`, etc.
- Devanagari → `hi`, unless it has Marathi markers (आहे, नाही, मला…) → `mr`.
- Latin letters → Hinglish words (hai, mujhe, bola, paise…) → `hi`; romanised Telugu → `te`; otherwise `en`.
- A short "haan" / "yes" doesn't switch the language. Saathi keeps replying in the current one.
- The rule: **reply in the dominant language of the elder's last utterance**, and follow them if they switch.

## Speaking (`speaker.js`)
1. Ask the server for **Sarvam TTS** audio: `bulbul:v4-flash`, voice **`kavya_hi_conversational`**, a natural conversational female voice. One voice speaks every language; round-trip checks recognised Hindi, Telugu, Tamil and English at 100%. Pace **1.0** (natural; `SAATHI_SPEECH_RATE`), 0.85 when repeating. All sentences of a reply are fetched in parallel and cached.
2. If unavailable → the browser's **speechSynthesis**, picking a voice for the language (preferring female voices).
3. A safety timer resolves the promise if the browser never fires `onend` (a known browser bug), so the conversation can't hang.

## Barge-in: interrupting Saathi
If the elder starts talking while Saathi speaks, Saathi stops and listens (`watchBargeIn`).
- **The problem:** the phone's microphone also hears Saathi's own voice from the speaker (echo).
- **The trick:** for the first 0.7 s of playback, measure how loud the echo is. Then only treat sound louder than **2.5 × echo** (and ≥ 0.07) for 350 ms as the elder speaking.
- Tapping the mic while Saathi speaks also interrupts (manual barge-in).
- It can be turned off in debug mode if a loud laptop speaker causes false interruptions.

## Timing rules
| Situation | Behaviour |
|---|---|
| Reply takes > 4 s | Plays filler "एक पल…" |
| Reply takes > 10 s, or offline | Plays the **cached offline safety clip** + shows call buttons |
| Hearing difficulty ("kya?") | Repeats the last reply a little slower (**0.85**) |

## Things to learn here
- Web Audio API basics: `AudioContext`, `MediaStreamSource`, processing nodes.
- Why browsers need a **user gesture** before playing sound (autoplay policy), and why the app asks for one tap the first time.
- Why phones need **HTTPS** for the microphone (secure context).
