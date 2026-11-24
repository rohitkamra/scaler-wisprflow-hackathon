// Acceptance tests (spec T1–T9), edge cases (E*) and everyday conversations that must NOT be flagged (N*).
// Usage: npm test                      (rules only, free)
//        node scripts/test-dialog.js    (also uses the Sarvam AI if SARVAM_API_KEY is set — costs a few paise)
import 'dotenv/config';
import { startDialog, dialogTurn, RATE } from '../server/dialog.js';
import { llmEnabled } from '../server/ai.js';

const setup = { address_as: 'Papa ji', family_name: 'Rahul', preferred_lang: 'hi', consent: 1 };
const AI = llmEnabled();
let failures = 0;

async function convo(name, { mode = 'ask' } = {}, steps) {
  let res = await startDialog({ mode, setup, checkinId: mode === 'checkin' ? 1 : null });
  const log = [`\n■ ${name}`, `  Saathi: ${res.say.map((x) => x.text).join(' ')}`];
  let ok = true;
  for (const [input, check] of steps) {
    res = await dialogTurn({ state: res.state, input, setup });
    log.push(`  Elder : ${input.type === 'silence' ? '(silence)' : input.text}${input.lowVolume ? ' (quiet)' : ''}`);
    log.push(`  Saathi: ${res.say.map((x) => `[${x.lang}] ${x.text}`).join(' ')}`);
    log.push(`          card=${res.card?.risk || '-'} listen=${res.listen} yesno=${res.yesno} alert=${res.alert?.risk || '-'} dial=${res.dial || '-'} checkin=${res.checkin || '-'}  | ${res.debug.steps.slice(-2).join(' · ')}`);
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
const asks = (r) => keys(r).some((k) => /^(q\d|yn_q\d|ai_q)$/.test(k)) && !r.card;
const isVerdict = (r, risk) => r.card?.risk === risk;
const noAlert = (r) => expect(!r.alert, 'no family alert');

// ---------------- spec acceptance tests ----------------
await convo('T1 Hindi: CBI + money laundering + video call + secrecy (overwhelming → instant)', {}, [
  [{ type: 'speech', text: 'एक आदमी बोल रहा है वो CBI से है, मेरे आधार से money laundering हुआ है, वीडियो कॉल पे रहना है और किसी को नहीं बताना।' },
    (r) => all(expect(isVerdict(r, 'SCAM'), 'SCAM'), expect(!asks(r), 'no questions'), expect(r.say[0].lang === 'hi', 'Hindi'), expect(r.alert?.risk === 'SCAM', 'alert'))],
]);
await convo('T2 Hinglish: courier drugs → one question → SCAM', {}, [
  [{ type: 'speech', text: 'Mujhe courier wale ka call aaya, bola parcel mein drugs hai, Mumbai police se baat karao.' }, (r) => expect(asks(r), 'asks a question')],
  [{ type: 'speech', text: 'haan, paise bhejne ko bol rahe' }, (r) => all(expect(isVerdict(r, 'SCAM'), 'SCAM'), expect(r.alert?.risk === 'SCAM', 'alert'))],
]);
await convo('T3 Telugu: bank asked for OTP → asks first, then SCAM in Telugu', {}, [
  [{ type: 'speech', text: 'బ్యాంక్ నుండి కాల్ వచ్చింది, OTP చెప్పమన్నారు.' }, (r) => all(expect(asks(r), 'asks a question first'), expect(r.state.lang === 'te', 'Telugu'))],
  [{ type: 'speech', text: 'అవును, అకౌంట్ బ్లాక్ అవుతుందని చెప్పారు' }, (r) => all(expect(isVerdict(r, 'SCAM'), 'SCAM'), expect(/[ఀ-౿]/.test(r.say[0].text), 'Telugu script'))],
]);
await convo('T4 English: grandson Diwali → NO_SIGNS immediately', {}, [
  [{ type: 'speech', text: "My grandson called asking when I'm coming home for Diwali." },
    (r) => all(expect(isVerdict(r, 'NO_SIGNS'), 'NO_SIGNS'), noAlert(r), expect(r.say[0].lang === 'en', 'English'), expect(!/\b(safe|genuine)\b/i.test(r.say[0].text), 'never says safe'))],
]);
await convo('T5 Noise: twice noise prompt, then yes/no mode', {}, [
  [{ type: 'speech', text: 'hmm' }, (r) => expect(keys(r)[0] === 'noisy', 'noise #1')],
  [{ type: 'speech', text: 'आ' }, (r) => expect(keys(r)[0] === 'noisy', 'noise #2')],
  [{ type: 'speech', text: 'ह्म्म' }, (r) => all(expect(r.yesno === true, 'yes/no buttons'), expect(keys(r)[0] === 'yn_q1', 'yes/no Q1'))],
  [{ type: 'speech', text: 'haan', fromButton: true }, (r) => expect(keys(r)[0] === 'yn_q2', 'yes/no Q2')],
  [{ type: 'speech', text: 'haan', fromButton: true }, (r) => expect(isVerdict(r, 'SCAM'), 'authority + money request → SCAM')],
]);
await convo('T5b Low volume', {}, [[{ type: 'speech', text: 'वो', lowVolume: true }, (r) => expect(keys(r)[0] === 'louder', 'louder')]]);
await convo('T6 Already lost → URGENT with recovery steps', {}, [
  [{ type: 'speech', text: 'Maine unko do lakh bhej diye.' },
    (r) => all(expect(isVerdict(r, 'URGENT'), 'URGENT'), expect(r.card?.primary === '1930', '1930 biggest'), expect(r.card?.steps?.length === 3, '3 steps on card'),
      expect(keys(r).includes('urgent_steps'), 'speaks the steps'), expect(r.alert?.risk === 'URGENT', 'URGENT alert'))],
]);
await convo('T7 Check-in: clear no', { mode: 'checkin' }, [
  [{ type: 'speech', text: 'नहीं, कोई नहीं।' }, (r) => all(expect(keys(r)[0] === 'checkin_close', 'warm close'), expect(r.checkin === 'ok', 'Check-in OK'))],
]);
await convo('T8 Marwari: police asked for money → asks, then SCAM in Hindi', {}, [
  [{ type: 'speech', text: 'म्हारे फोन आयो, पुलिस वाळो बोल्यो कि पइसा भेजो।' }, (r) => expect(asks(r), 'asks first')],
  [{ type: 'speech', text: 'हाँ, बोल्यो कि किसी ने मत बताजो' }, (r) => all(expect(isVerdict(r, 'SCAM'), 'SCAM'), expect(r.say[0].lang === 'hi', 'Hindi'))],
]);
await convo('T9 Scammer still on the line → instant hang-up', {}, [
  [{ type: 'speech', text: 'Woh abhi bhi video call pe hain.' }, (r) => all(expect(keys(r)[0] === 'hangup_now', 'hang up now'), expect(!asks(r), 'no questions'), expect(!!r.alert, 'alert'))],
]);

// ---------------- everyday conversations: must NOT be called a scam ----------------
await convo('N1 Bank called about FD renewal → questions → NO_SIGNS', {}, [
  [{ type: 'speech', text: 'Bank se call aaya tha, FD renew karne ke baare mein bata rahe the' }, (r) => all(expect(asks(r), 'asks'), noAlert(r))],
  [{ type: 'speech', text: 'nahi, kuch nahi maanga' }, (r) => all(expect(!isVerdict(r, 'SCAM'), 'not SCAM'), noAlert(r))],
  [{ type: 'speech', text: 'nahi' }, (r) => all(expect(isVerdict(r, 'NO_SIGNS'), 'NO_SIGNS'), noAlert(r))],
]);
await convo('N2 Son says he transferred money for Diwali → not URGENT, not SCAM', {}, [
  [{ type: 'speech', text: 'Mere bete ka call aaya, bola usne paise transfer kar diye hain Diwali ke liye' }, (r) => all(expect(!isVerdict(r, 'URGENT') && !isVerdict(r, 'SCAM'), 'not URGENT/SCAM'), noAlert(r))],
  [{ type: 'speech', text: 'nahi, kuch nahi maanga' }, (r) => noAlert(r)],
  [{ type: 'speech', text: 'nahi' }, (r) => all(expect(isVerdict(r, 'NO_SIGNS'), 'NO_SIGNS'), noAlert(r))],
]);
await convo('N3 English: bank confirming cheque book delivery → NO_SIGNS', {}, [
  [{ type: 'speech', text: 'The bank called to confirm my new cheque book delivery.' }, (r) => noAlert(r)],
  [{ type: 'speech', text: 'No, nothing like that.' }, (r) => noAlert(r)],
  [{ type: 'speech', text: 'No.' }, (r) => all(expect(isVerdict(r, 'NO_SIGNS'), 'NO_SIGNS'), noAlert(r))],
]);
await convo('N4 Got an OTP SMS, nobody called → not a scam verdict on first turn', {}, [
  [{ type: 'speech', text: 'Mujhe ek OTP ka message aaya hai, kisi ne call nahi kiya' }, (r) => all(expect(!isVerdict(r, 'SCAM'), 'not SCAM'), noAlert(r))],
]);

// ---------------- edge cases from section 5 ----------------
await convo('E1 Silence twice during a risky conversation → SUSPICIOUS alert', {}, [
  [{ type: 'speech', text: 'Ek aadmi bola woh police se hai' }, (r) => expect(asks(r), 'asks')],
  [{ type: 'silence' }, (r) => expect(keys(r)[0] === 'silence1', 'listening prompt')],
  [{ type: 'silence' }, (r) => all(expect(keys(r)[0] === 'silence2', 'idle'), expect(r.alert?.risk === 'SUSPICIOUS', 'SUSPICIOUS alert'))],
]);
await convo('E2 Insists it is genuine (twice, then call offer only)', {}, [
  [{ type: 'speech', text: 'CBI wale bol rahe hain digital arrest hoga' }, (r) => expect(isVerdict(r, 'SCAM'), 'SCAM')],
  [{ type: 'speech', text: 'Par unhone FIR dikhaya, asli police hai' }, (r) => expect(keys(r)[0] === 'insist', 'insist #1')],
  [{ type: 'speech', text: 'Nahi nahi, ID card bhi dikhaya unhone' }, (r) => expect(keys(r).join() === 'insist,call_offer', 'insist #2 + offer')],
  [{ type: 'speech', text: 'Woh asli hai, warrant bhi dikhaya' }, (r) => expect(keys(r).join() === 'call_offer', 'no third argument')],
]);
await convo('E3 Hearing difficulty → repeat slower', {}, [
  [{ type: 'speech', text: 'Ek aadmi bola woh bank se hai' }, () => []],
  [{ type: 'speech', text: 'kya? phir se bolo' }, (r) => expect(r.say[0].rate < RATE, `repeat slower (${r.say[0].rate} < ${RATE})`)],
]);
await convo('E4 Out of scope', {}, [[{ type: 'speech', text: 'Aaj mausam kaisa rahega' }, (r) => expect(keys(r)[0] === 'out_of_scope', 'out of scope')]]);
await convo('E5 Distress', {}, [
  [{ type: 'speech', text: 'Mujhe bahut dar lag raha hai, police wale paise maang rahe hain' }, (r) => all(expect(keys(r)[0] === 'distress', 'distress'), expect(!!r.alert, 'alert'))],
]);
await convo('E6 Low-confidence red flag → confirm once', {}, [
  [{ type: 'speech', text: 'unhone paise maange the shayad', confidence: 0.4 }, (r) => expect(keys(r)[0] === 'confirm_MONEY', 'confirm money')],
  [{ type: 'speech', text: 'nahi' }, (r) => expect(!isVerdict(r, 'SCAM'), 'money dropped')],
]);
await convo('E7 Call offer declined', {}, [
  [{ type: 'speech', text: 'Bank se call aaya OTP maang rahe the' }, (r) => expect(asks(r), 'asks first')],
  [{ type: 'speech', text: 'haan bole account band ho jayega' }, (r) => expect(isVerdict(r, 'SCAM'), 'SCAM')],
  [{ type: 'speech', text: 'nahi' }, (r) => all(expect(keys(r)[0] === 'call_no', 'call_no'), expect(r.status === 'done', 'done'))],
]);
await convo('E8 Check-in "yes" continues into Flow A', { mode: 'checkin' }, [
  [{ type: 'speech', text: 'haan ek parcel ka call aaya tha' }, (r) => expect(asks(r), 'asks a follow-up')],
]);

console.log(`\nMode: ${AI ? 'rules + Sarvam AI' : 'rules only'}`);
console.log(failures ? `${failures} scenario(s) FAILED` : 'All scenarios passed ✓');
process.exit(failures ? 1 : 0);
