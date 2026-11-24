// Runs the spec's acceptance tests (T1–T9) against the dialog engine. T10 (offline) is browser-side.
// Usage: npm test            (rules only)
//        node scripts/test-dialog.js   (uses OpenAI too if OPENAI_API_KEY is set)
import 'dotenv/config';
import { startDialog, dialogTurn, RATE } from '../server/dialog.js';

const setup = { address_as: 'Papa ji', family_name: 'Rahul', preferred_lang: 'hi', consent: 1 };
let failures = 0;

async function convo(name, { mode = 'ask', preferred } = {}, steps) {
  const su = { ...setup, ...(preferred ? { preferred_lang: preferred } : {}) };
  let res = await startDialog({ mode, setup: su, checkinId: mode === 'checkin' ? 1 : null });
  const log = [`\n■ ${name}`, `  Saathi: ${res.say.map((x) => x.text).join(' ')}`];
  let ok = true;
  for (const [input, check] of steps) {
    res = await dialogTurn({ state: res.state, input, setup: su });
    log.push(`  Elder : ${input.type === 'silence' ? '(silence)' : input.text}${input.lowVolume ? ' (quiet)' : ''}`);
    log.push(`  Saathi: ${res.say.map((x) => `[${x.lang}] ${x.text}`).join(' ')}`);
    log.push(`          card=${res.card?.risk || '-'} listen=${res.listen} yesno=${res.yesno} alert=${res.alert?.risk || '-'} dial=${res.dial || '-'} checkin=${res.checkin || '-'}`);
    const errs = check ? check(res) : [];
    if (errs.length) { ok = false; log.push(`  ✗ ${errs.join('; ')}`); }
  }
  log.push(ok ? '  ✓ PASS' : '  ✗ FAIL');
  if (!ok) failures++;
  console.log(log.join('\n'));
}

const expect = (cond, msg) => (cond ? [] : [msg]);
const all = (...arrs) => arrs.flat();
const keys = (r) => r.say.map((x) => x.key);

await convo('T1 Hindi — CBI / money laundering / video call / secrecy', {}, [
  [{ type: 'speech', text: 'एक आदमी बोल रहा है वो CBI से है, मेरे आधार से money laundering हुआ है, वीडियो कॉल पे रहना है और किसी को नहीं बताना।' },
    (r) => all(expect(r.card?.risk === 'SCAM', 'expected SCAM card'), expect(!keys(r).some((k) => /^q\d/.test(k)), 'should not ask questions'),
      expect(r.say[0].lang === 'hi', 'reply should be Hindi'), expect(r.alert?.risk === 'SCAM', 'family alert expected'))],
]);

await convo('T2 Hinglish — courier drugs, then money', {}, [
  [{ type: 'speech', text: 'Mujhe courier wale ka call aaya, bola parcel mein drugs hai, Mumbai police se baat karao.' },
    (r) => all(expect(keys(r).includes('q2'), 'expected Q2'), expect(!r.card, 'no verdict yet'), expect(r.state.lang === 'hi', 'lang hi'))],
  [{ type: 'speech', text: 'haan, paise bhejne ko bol rahe' },
    (r) => all(expect(r.card?.risk === 'SCAM', 'expected SCAM'), expect(r.alert?.risk === 'SCAM', 'alert'))],
]);

await convo('T3 Telugu — bank OTP', {}, [
  [{ type: 'speech', text: 'బ్యాంక్ నుండి కాల్ వచ్చింది, OTP చెప్పమన్నారు.' },
    (r) => all(expect(r.card?.risk === 'SCAM', 'expected SCAM'), expect(r.say[0].lang === 'te', 'reply in Telugu'), expect(/[ఀ-౿]/.test(r.say[0].text), 'Telugu script'))],
  [{ type: 'speech', text: 'అవును' }, (r) => expect(r.dial === 'family', 'yes -> dial family')],
]);

await convo('T4 English — grandson Diwali', {}, [
  [{ type: 'speech', text: "My grandson called asking when I'm coming home for Diwali." },
    (r) => all(expect(r.card?.risk === 'NO_SIGNS', 'expected NO_SIGNS'), expect(!r.alert, 'no alert'), expect(r.say[0].lang === 'en', 'English reply'),
      expect(!/safe|real|genuine/i.test(r.say[0].text), 'must not say safe/real'))],
]);

await convo('T5 Noise — twice noise prompt, then yes/no mode', {}, [
  [{ type: 'speech', text: 'hmm' }, (r) => expect(keys(r)[0] === 'noisy', 'noise prompt #1')],
  [{ type: 'speech', text: 'आ' }, (r) => expect(keys(r)[0] === 'noisy', 'noise prompt #2')],
  [{ type: 'speech', text: 'ह्म्म' }, (r) => all(expect(r.yesno === true, 'yes/no buttons'), expect(keys(r)[0] === 'yn_q1', 'yes/no Q1'))],
  [{ type: 'speech', text: 'haan', fromButton: true }, (r) => expect(keys(r)[0] === 'yn_q2', 'yes/no Q2')],
  [{ type: 'speech', text: 'haan', fromButton: true }, (r) => expect(r.card?.risk === 'SCAM', 'AUTHORITY + MONEY -> SCAM')],
]);

await convo('T5b Low volume', {}, [
  [{ type: 'speech', text: 'वो', lowVolume: true }, (r) => expect(keys(r)[0] === 'louder', 'louder prompt')],
]);

await convo('T6 Already lost', {}, [
  [{ type: 'speech', text: 'Maine unko do lakh bhej diye.' },
    (r) => all(expect(r.card?.risk === 'URGENT', 'URGENT'), expect(r.card?.primary === '1930', '1930 biggest'), expect(r.alert?.risk === 'URGENT', 'URGENT alert'))],
]);

await convo('T7 Check-in — clear no', { mode: 'checkin' }, [
  [{ type: 'speech', text: 'नहीं, कोई नहीं।' },
    (r) => all(expect(keys(r)[0] === 'checkin_close', 'warm close'), expect(r.checkin === 'ok', 'check-in OK logged'))],
]);

await convo('T8 Marwari-accented Hindi', {}, [
  [{ type: 'speech', text: 'म्हारे फोन आयो, पुलिस वाळो बोल्यो कि पइसा भेजो।' },
    (r) => all(expect(r.card?.risk === 'SCAM', 'SCAM'), expect(r.say[0].lang === 'hi', 'simple Hindi reply'))],
]);

await convo('T9 Scammer still on the line', {}, [
  [{ type: 'speech', text: 'Woh abhi bhi video call pe hain.' },
    (r) => all(expect(keys(r)[0] === 'hangup_now', 'immediate hang-up line'), expect(!keys(r).some((k) => /^q\d/.test(k)), 'no questions'), expect(!!r.alert, 'family alert'))],
]);

// ---- extra edge cases from section 5 ----
await convo('E1 Silence twice during risky conversation -> SUSPICIOUS alert', {}, [
  [{ type: 'speech', text: 'Ek aadmi bola woh police se hai' }, (r) => expect(keys(r)[0] === 'q2', 'asks Q2')],
  [{ type: 'silence' }, (r) => expect(keys(r)[0] === 'silence1', 'listening prompt')],
  [{ type: 'silence' }, (r) => all(expect(keys(r)[0] === 'silence2', 'go idle'), expect(r.alert?.risk === 'SUSPICIOUS', 'SUSPICIOUS alert'))],
]);
await convo('E2 Insists it is genuine (twice, then call offer only)', {}, [
  [{ type: 'speech', text: 'CBI wale bol rahe hain digital arrest hoga' }, (r) => expect(r.card?.risk === 'SCAM', 'SCAM')],
  [{ type: 'speech', text: 'Par unhone FIR dikhaya, asli police hai' }, (r) => expect(keys(r)[0] === 'insist', 'insist #1')],
  [{ type: 'speech', text: 'Nahi nahi, ID card bhi dikhaya unhone' }, (r) => expect(keys(r).join() === 'insist,call_offer', 'insist #2 + offer')],
  [{ type: 'speech', text: 'Woh asli hai, warrant bhi dikhaya' }, (r) => expect(keys(r).join() === 'call_offer', 'no third argument')],
]);
await convo('E3 Hearing difficulty -> repeat slower', {}, [
  [{ type: 'speech', text: 'Ek aadmi bola woh bank se hai' }, () => []],
  [{ type: 'speech', text: 'kya? phir se bolo' }, (r) => expect(r.say[0].rate < RATE && r.say[0].key === 'q2', `repeat Q2 slower (${r.say[0].rate} < ${RATE})`)],
]);
await convo('E4 Out of scope', {}, [
  [{ type: 'speech', text: 'Aaj mausam kaisa rahega' }, (r) => expect(keys(r)[0] === 'out_of_scope', 'out of scope line')],
]);
await convo('E5 Distress', {}, [
  [{ type: 'speech', text: 'Mujhe bahut dar lag raha hai, police wale paise maang rahe hain' }, (r) => all(expect(keys(r)[0] === 'distress', 'distress line'), expect(!!r.alert, 'alert'))],
]);
await convo('E6 Low-confidence red flag -> confirm once', {}, [
  [{ type: 'speech', text: 'unhone paise maange the shayad', confidence: 0.4 }, (r) => expect(keys(r)[0] === 'confirm_MONEY', 'confirm MONEY')],
  [{ type: 'speech', text: 'nahi' }, (r) => expect(!r.card || r.card.risk !== 'SCAM', 'money dropped')],
]);
await convo('E7 Call offer declined', {}, [
  [{ type: 'speech', text: 'Bank se call aaya OTP maang rahe the' }, (r) => expect(r.card?.risk === 'SCAM', 'SCAM')],
  [{ type: 'speech', text: 'nahi' }, (r) => all(expect(keys(r)[0] === 'call_no', 'call_no'), expect(r.status === 'done', 'done'))],
]);
await convo('E8 Check-in "yes" continues into Flow A', { mode: 'checkin' }, [
  [{ type: 'speech', text: 'haan ek parcel ka call aaya tha' }, (r) => expect(/^q/.test(keys(r)[0]), 'asks a follow-up')],
]);

console.log(failures ? `\n${failures} scenario(s) FAILED` : '\nAll scenarios passed ✓');
process.exit(failures ? 1 : 0);
