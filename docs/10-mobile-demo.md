# 10. Using and demoing it on a phone

**Yes, it is built for phones.** The elder screen is mobile-first, and the app is a PWA, so it can be installed on the home screen like a normal app.

## Easiest: the live link
Open **https://ruko-pehle-poocho.krazedance.workers.dev/elder** on the phone (Chrome on Android) and **https://ruko-pehle-poocho.krazedance.workers.dev/family** on a laptop. Real HTTPS, so no certificate warning, and it works on mobile data. Install it with **Add to Home screen**.

## Option A: same Wi-Fi (works today)
1. On the Mac: `npm run phone`. It prints a **Network** address like `https://192.168.29.64:5173/`.
2. On the phone (same Wi-Fi), open `https://<that-address>/elder`.
3. You'll see a security warning (self-signed certificate). Tap **Advanced → Proceed**. This is needed because **phones only allow the microphone over HTTPS**.
4. Allow microphone access. Tap the mic once (browsers need one tap before audio can play).
5. Optional: browser menu → **Add to Home screen** gives a "Saathi" icon that opens full screen.
6. Open `https://<that-address>/family` on a second phone, or on the laptop, as the family member.

> The Mac must stay on and running `npm run phone`. If your Wi-Fi changes, the address changes.

## Option B: anywhere (needs a public link, pending)
Use a tunnel such as Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:3001`) to get a public `https://…` link with a real certificate: no warning, and it works on mobile data. Or deploy to a host (Render / Railway / Fly.io). See [PENDING.md](PENDING.md).

## Best demo setup (two devices)
| Device | Open | Role |
|---|---|---|
| **Phone** (in hand) | `/elder` | You play the elder and speak into it |
| **Laptop** (on the projector) | `/family` | The audience sees alerts arrive in ~3 s |

The story: "A scammer just called Papa ji." Speak T1 in Hindi → the phone turns red and talks back → the dashboard lights up. Then tap **Check in now** on the laptop → the phone rings → answer → say "नहीं, कोई नहीं" → "Check-in OK".

## Tips for a smooth phone demo
- **Use Chrome on Android.** iPhone Safari works too, but autoplay and voices are stricter there.
- **Add the Sarvam key first.** Without it the phone uses Google's speech service, which needs internet and doesn't auto-detect the language, and the phone may have no Telugu voice.
- Turn the phone volume up. In a noisy hall, hold the phone close (the noise handling will ask you to anyway).
- If Saathi keeps interrupting itself on a loud speaker, open `/elder?debug=1` and untick **barge-in**.
- Keep `/elder?debug=1` as a backup: if the venue Wi-Fi or mic fails, type the lines instead.
- To show T10 (offline): turn on **airplane mode** after the page has loaded once, then speak.

## Why it is useful on mobile specifically
- Elders already hold the phone when the scam call comes. The help is on the same device.
- Installed as an app icon, it is one tap away. Saathi starts listening by itself.
- Check-in calls feel like a normal incoming call, so they need no new skills.
