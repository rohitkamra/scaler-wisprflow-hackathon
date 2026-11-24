# 7. Frontend: React pages, the controller, PWA

Everything is in `web/`. Vite's root is `web/`; the build goes to `dist/`.

## Pages (routing by URL path in `web/src/App.jsx`)

| Path | File | For | Notes |
|---|---|---|---|
| `/` | `pages/Home.jsx` | You / judges | Links, which services are active, the test table |
| `/elder` | `pages/Elder.jsx` | Elder | Mic screen, verdict card, ringing screen; `?debug=1` adds the debug panel |
| `/family` | `pages/Family.jsx` | Family | Alerts + check-ins, polls every 3 s |
| `/family/setup` | `pages/Setup.jsx` | Family | One-time form; prepares the offline clip |
| `/demo` | `pages/Demo.jsx` | Presenting on a laptop | Elder phone + dashboard side by side |

No router library: five pages don't need one. *(Lesson: don't add dependencies before you need them.)*

## The controller pattern (`web/src/lib/elderController.js`)

The elder screen is a long-running async loop: speak → listen → send → speak… That doesn't fit well inside React components, because effects capture stale state and re-renders can restart work. So the loop lives in a plain class, and React only **renders** what the controller reports:

```
React (Elder.jsx)                 ElderController
  useState(ui)  <── setUi(patch) ── ui({ phase: 'listening', caption: '…' })
  mic onClick   ──── ctl.tap() ──>  stop speaking / finish listening / begin
```

### The `gen` counter: cancelling old work
Each new flow does `const g = ++this.gen`, and after every `await` checks `if (g !== this.gen) return;`. When a check-in rings mid-conversation, or the elder taps "speak again", the old flow quietly stops at its next checkpoint. It's the simplest correct way to cancel async work in JavaScript.

### Phases
`idle → thinking → speaking → listening → thinking → … → verdict`, plus `ringing`. The mic button's colour, animation and label all come from `phase`.

## Visual design for elders
- Text ≥ **28px**; verdict 34px; buttons 34–44px.
- **Full-screen colour** + big icon for the verdict, because colour and shape are recognised faster than words.
- **≤ 2 big buttons.** For URGENT, **1930** is the biggest.
- Mic ≥ 60% of screen width: it breathes when idle, has red pulse rings + a live level ring when listening, a spinner when thinking, and a waveform when speaking.

## PWA and offline
- `manifest.webmanifest`: "Add to Home screen" opens straight into `/elder`, full screen.
- `sw.js` (production builds only) caches pages **network-first**, so after one online visit the elder screen loads without internet.
- The **offline safety clip** is saved in `localStorage` at startup.
- **Offline alerts** wait in a `localStorage` queue and are sent when back online. The queue is taken before sending, so two flushes can't send it twice (a bug found while testing).

## Family dashboard
- **Polling** every 3 s instead of WebSockets: simpler, and fine at this scale.
- New alerts slide in, highlighted, with a short beep; the tab title counts URGENT alerts.
- The WhatsApp message is a styled preview only.

## Debug panel (`/elder?debug=1`)
- Type what the elder says (test without a microphone).
- Chips **T1–T10**; multi-step tests advance on each tap.
- **▶ Auto demo T1→T10** plays everything by itself.
- Toggles: low volume, STT confidence, simulate offline, barge-in.
- Shows each decision step, matched keywords, and the AI's JSON.
