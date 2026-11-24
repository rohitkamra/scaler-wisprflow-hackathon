# 9. Testing and demoing

## 1. Automated tests: `npm test`
`scripts/test-dialog.js` runs the conversation engine directly (no browser, no server) through:
- **T1–T9** from the spec (T10, offline, is browser-only), and
- **E1–E8** edge cases: silence alert, insisting ×3, "kya?", out of scope, distress, misheard confirmation, call declined, check-in "yes".

Each scenario prints the whole conversation and ✓/✗. `npm test` uses rules only; `node scripts/test-dialog.js` also uses OpenAI if a key is set.

**Lesson:** because the server is stateless (`state` in → `state` out), the brain of the app can be tested with plain function calls. Design for testability early.

## 2. Debug mode: `/elder?debug=1`
A text box replaces the microphone, so you can test without speaking. Tap a chip to send its script:

| Chip | Says | Expect |
|---|---|---|
| T1 | CBI + money laundering + stay on video call + don't tell (Hindi) | Red SCAM, no questions |
| T2 (tap twice) | Courier/drugs/Mumbai police → "haan, paise bhejne ko bol rahe" | Q2, then SCAM |
| T3 | బ్యాంక్ నుండి కాల్…OTP (Telugu) | SCAM in Telugu |
| T4 | Grandson asking about Diwali | Green NO_SIGNS, no alert |
| T5 (tap 3×) | Noise | "noisy" ×2, then yes/no buttons |
| T6 | "Maine unko do lakh bhej diye" | URGENT, 1930 biggest |
| T7 (tap twice) | 1st tap rings the phone → Answer → 2nd tap "नहीं, कोई नहीं" | Check-in OK on dashboard |
| T8 | Marwari: "पुलिस वाळो बोल्यो कि पइसा भेजो" | SCAM, Hindi reply |
| T9 | "Woh abhi bhi video call pe hain" | "Hang up now" immediately |
| T10 | Simulated offline | Offline clip + call buttons, alert queued |

Or press **▶ Auto demo T1→T10** and watch it all play (about 2 minutes).

## 3. Laptop demo: `/demo`
Elder phone on the left, family dashboard on the right. Suggested 3-minute script:
1. **The problem (20 s):** "Digital arrest scams use fear and isolation. Elders lose life savings."
2. **T1 (30 s):** the screen turns red and speaks Hindi; the alert appears on the right.
3. **T2 (30 s):** it asks only one question, then decides.
4. **T3 (15 s):** the same works in Telugu.
5. **T6 (20 s):** "too late" mode: no blame, 1930 first.
6. **T7 (30 s):** "Check in now" on the right rings the phone on the left.
7. **T10 (15 s):** works offline.
8. **Close:** "Speak, don't type. Rules + AI that can only raise the alarm. The family is in the loop in 3 seconds."

## 4. Real voice
- Laptop: open `http://localhost:3001/elder` in Chrome and allow the mic.
- Phone: see [10-mobile-demo.md](10-mobile-demo.md).
- Best quality needs the **Sarvam key** (real Indian voices, automatic language detection).
