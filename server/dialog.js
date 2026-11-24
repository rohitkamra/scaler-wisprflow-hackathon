// Saathi's conversation engine. Pure-ish: (state, input, setup) -> (new state, what to say/show).
// The browser keeps `state` and sends it back each turn, so the server stays stateless per conversation.
import { matchFlags, matchSignals, ruleRisk, reportFlags, RANK, maxRisk, REPORT_FLAGS } from './rules.js';
import { normalize, detectLanguage, scriptOf, yesNo, isNonsense, wordCount, SUPPORTED } from './text.js';
import { localize, localizedLang } from './i18n.js';
import { analyzeWithLLM, llmEnabled } from './ai.js';

const Q_COVERS = { Q1: ['AUTHORITY', 'COURIER'], Q2: ['MONEY', 'CREDENTIALS', 'REMOTE_APP'], Q3: ['ISOLATION'] };
const Q_YES_FLAG = { Q1: 'AUTHORITY', Q2: 'MONEY', Q3: 'ISOLATION' };
const CONFIRM_PRIORITY = ['CREDENTIALS', 'MONEY', 'REMOTE_APP', 'AUTHORITY', 'THREAT', 'ISOLATION', 'COURIER'];
const ALL_FLAGS = [...REPORT_FLAGS, 'DIGITAL_ARREST'];

// Speaking speed: 1.0 = natural conversational pace; repeats are a little slower for hard-of-hearing elders.
export const RATE = Number(process.env.SAATHI_SPEECH_RATE || 1.0);
export const REPEAT_RATE = Number(process.env.SAATHI_REPEAT_RATE || 0.85);

const vars = (setup) => ({ name: setup.address_as || setup.elder_name || 'ji', family: setup.family_name || 'family' });
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

export function newState({ mode = 'ask', lang = 'hi', checkinId = null, sessionId = null }) {
  return {
    sessionId: sessionId || uid(),
    mode, checkinId, lang,
    stage: mode === 'checkin' ? 'checkin_q' : 'open',
    turns: [],
    answerFlags: [], negatives: [], dropped: [], confirmed: [], confirmAsked: [], asked: [],
    pendingQuestion: null, pendingConfirm: null, awaitingCallOffer: false,
    noiseRetries: 0, yesNoMode: false, ynFails: 0, silenceCount: 0, insistCount: 0,
    verdict: null, alertRisk: null, identity: null, flags: [], matched: {},
    lastSay: [], card: null, done: false, llmSummary: null, llmWordsEn: null,
  };
}

export async function startDialog({ mode = 'ask', setup, checkinId = null, sessionId = null, silent = false }) {
  const s = newState({ mode, lang: setup.preferred_lang || 'hi', checkinId, sessionId });
  const say = [];
  if (!silent) {
    const key = mode === 'checkin' ? 'checkin_greeting' : 'greeting';
    const text = await localize(s.lang, key, vars(setup));
    say.push({ text, lang: localizedLang(s.lang, key), rate: RATE, key });
    s.turns.push({ role: 'saathi', text });
    s.lastSay = say;
  }
  return { state: s, say, card: null, listen: !silent, yesno: false, dial: null, status: 'continue', debug: { step: 'greeting' } };
}

export async function dialogTurn({ state, input = {}, setup }) {
  const s = structuredClone(state);
  const V = vars(setup);
  const out = { say: [], card: s.card || null, listen: true, yesno: false, dial: null, status: 'continue', alert: null, checkin: null, debug: { steps: [] } };
  const step = (m) => out.debug.steps.push(m);
  // Decision variables (assigned below; declared up-front so early paths like yes/no-mode can call decide()).
  let matched = { ...(s.matched || {}) };
  let flags = [...(s.flags || [])];
  let risk = ruleRisk(flags).risk || (s.negatives.length >= 3 ? 'NO_SIGNS' : 'UNCLEAR');
  let reason = '';
  let llmUnclear = false;

  const add = async (key, rate = RATE) => {
    const text = await localize(s.lang, key, V);
    out.say.push({ text, lang: localizedLang(s.lang, key), rate, key });
    return text;
  };
  const finish = ({ remember = true } = {}) => {
    if (remember && out.say.length) s.lastSay = out.say;
    for (const x of out.say) s.turns.push({ role: 'saathi', text: x.text });
    s.card = out.card;
    out.yesno = s.yesNoMode && out.listen && !!(s.pendingQuestion || s.pendingConfirm || s.awaitingCallOffer);
    out.debug.lang = s.lang;
    out.debug.flags = s.flags;
    out.debug.matched = s.matched;
    out.debug.verdict = s.verdict;
    return { state: s, ...out };
  };
  const elderTexts = () => s.turns.filter((t) => t.role === 'elder').map((t) => t.text);
  const alertFor = (risk, why) => {
    if (RANK[risk] < RANK.SUSPICIOUS) return;
    s.alertRisk = maxRisk(s.alertRisk, risk);
    const flags = reportFlags(s.flags);
    const consent = !!setup.consent;
    out.alert = {
      session_id: s.sessionId,
      risk: s.alertRisk,
      language: s.lang,
      elder_words: consent ? elderTexts().join(' / ') : null,
      elder_words_en: consent ? s.llmWordsEn || (s.lang === 'en' ? elderTexts().join(' / ') : null) : null,
      red_flags: flags,
      caller_identity: s.identity,
      summary_en: consent ? s.llmSummary || templateSummary(s, flags, why) : `${s.alertRisk} risk detected during a conversation with Saathi. (Conversation sharing is turned off in setup.)`,
      source: s.checkinId ? 'checkin' : 'ask',
      checkin_id: s.checkinId,
    };
  };

  // ---------------- SILENCE ----------------
  if (input.type === 'silence') {
    s.silenceCount++;
    step(`silence #${s.silenceCount}`);
    if (s.silenceCount === 1) {
      await add('silence1');
      return finish({ remember: false });
    }
    await add('silence2');
    out.listen = false;
    out.status = 'idle';
    s.done = true;
    if (s.flags.length && RANK[s.alertRisk || 'NO_SIGNS'] < RANK.SUSPICIOUS) {
      step('went silent during a risky conversation -> SUSPICIOUS alert');
      alertFor(maxRisk(s.verdict, 'SUSPICIOUS'), 'Elder went silent mid-conversation after red flags were heard.');
    }
    if (s.checkinId && !s.verdict) out.checkin = s.flags.length ? 'risk' : 'no_reply';
    return finish({ remember: false });
  }

  s.silenceCount = 0;
  const raw = (input.text || '').trim();
  const n = normalize(raw);
  const words = n ? n.split(' ') : [];
  const yn = yesNo(n);
  const expecting = !!(s.pendingQuestion || s.pendingConfirm || s.awaitingCallOffer || s.stage === 'checkin_q');
  const turnFlags = matchFlags(raw);
  const sig = matchSignals(raw);
  const hasTurnFlags = Object.keys(turnFlags).length > 0;
  const hearing = !!sig.HEARING && words.length <= 4 && !hasTurnFlags && !sig.DISTRESS && !yn;
  out.debug.heard = raw;
  out.debug.turnFlags = turnFlags;
  out.debug.signals = sig;

  // ---------------- LANGUAGE ----------------
  const shortAnswer = !!yn && words.length <= 3;
  if (raw && !shortAnswer && !hearing && !input.fromButton) {
    s.lang = detectLanguage(raw, input.lang, s.lang || setup.preferred_lang || 'hi');
  }
  if (!SUPPORTED.includes(s.lang)) s.lang = setup.preferred_lang || 'hi';

  // ---------------- NOISE / TOO QUIET ----------------
  const validShort = (expecting && (yn || hasTurnFlags)) || hearing || hasTurnFlags || !!sig.SCAMMER_ON_LINE;
  const noisy = !raw || (!validShort && (words.length < 2 || isNonsense(raw)));
  const tooQuiet = input.lowVolume && !validShort && words.length < 3;
  if (noisy || tooQuiet) {
    if (s.yesNoMode) {
      s.ynFails++;
      step(`yes/no mode: unclear answer (${s.ynFails})`);
      if (s.pendingQuestion && s.ynFails < 2) {
        await add(`yn_${s.pendingQuestion.toLowerCase()}`);
        return finish();
      }
      if (s.awaitingCallOffer) {
        s.awaitingCallOffer = false;
        await add('call_no');
        out.listen = false; out.status = 'done'; s.done = true;
        return finish();
      }
      s.pendingQuestion = null; s.ynFails = 0;
      return decide();
    }
    s.noiseRetries++;
    step(`noise/quiet retry #${s.noiseRetries}`);
    if (s.noiseRetries <= 2) {
      await add(tooQuiet && raw ? 'louder' : input.lowVolume ? 'louder' : 'noisy');
      return finish({ remember: false });
    }
    step('switching to YES/NO mode');
    s.yesNoMode = true;
    if (s.pendingQuestion) {
      await add(`yn_${s.pendingQuestion.toLowerCase()}`);
      return finish();
    }
    return decide();
  }

  // ---------------- HEARING DIFFICULTY ----------------
  if (hearing && s.lastSay?.length) {
    step('hearing difficulty -> repeat slower');
    out.say = s.lastSay.map((x) => ({ ...x, rate: REPEAT_RATE }));
    out.listen = true;
    out.yesno = s.yesNoMode;
    s.card = out.card;
    return { state: s, ...out };
  }

  const elderTurn = { role: 'elder', text: raw, lang: s.lang, forRules: true };
  s.turns.push(elderTurn);

  // ---------------- CALL OFFER (A6) ----------------
  if (s.awaitingCallOffer) {
    if (yn === 'yes' && words.length <= 5) {
      s.awaitingCallOffer = false;
      step('elder said yes -> dial family');
      await add('call_yes');
      out.dial = 'family'; out.listen = false; out.status = 'done'; s.done = true;
      return finish();
    }
    if (yn === 'no' && words.length <= 5) {
      s.awaitingCallOffer = false;
      step('elder declined call');
      await add('call_no');
      out.listen = false; out.status = 'done'; s.done = true;
      return finish();
    }
    s.awaitingCallOffer = false; // they said something new — analyse it
  }

  // ---------------- CHECK-IN FIRST ANSWER (B3) ----------------
  if (s.stage === 'checkin_q') {
    s.stage = 'open';
    if (yn === 'no' && !hasTurnFlags && !sig.SCAMMER_ON_LINE && !sig.DISTRESS) {
      step('check-in: clear no -> warm close');
      await add('checkin_close');
      out.listen = false; out.status = 'done'; out.checkin = 'ok'; s.done = true; s.verdict = 'NO_SIGNS';
      return finish();
    }
    step('check-in: not a clear no -> Flow A');
    if (yn && words.length <= 3) elderTurn.forRules = false;
  }

  // ---------------- CONFIRMATION ANSWER ----------------
  if (s.pendingConfirm) {
    const f = s.pendingConfirm;
    s.pendingConfirm = null;
    if (yn === 'yes') { s.confirmed.push(f); step(`confirmed ${f}`); }
    else if (yn === 'no') { s.dropped.push(f); step(`dropped ${f}`); }
    if (yn && words.length <= 3) elderTurn.forRules = false;
  }

  // ---------------- QUESTION ANSWER ----------------
  if (s.pendingQuestion) {
    const q = s.pendingQuestion;
    s.pendingQuestion = null;
    s.ynFails = 0;
    if (yn === 'yes') { s.answerFlags.push(Q_YES_FLAG[q]); step(`${q} answered yes -> ${Q_YES_FLAG[q]}`); }
    else if (yn === 'no') {
      s.negatives.push(q);
      step(`${q} answered no`);
      if (words.length <= 4) elderTurn.forRules = false; // "nahi, paise nahi maange" must not trigger MONEY
    }
  }

  // ---------------- RULES (Step 1) ----------------
  const ruleText = s.turns.filter((t) => t.role === 'elder' && t.forRules !== false).map((t) => t.text).join(' . ');
  matched = matchFlags(ruleText);
  for (const f of s.answerFlags) matched[f] ||= ['(answered yes)'];
  for (const f of s.dropped) if (!s.confirmed.includes(f)) delete matched[f];
  flags = Object.keys(matched);
  ({ risk, reason } = ruleRisk(flags));
  const ruleTurns = s.turns.filter((t) => t.role === 'elder' && t.forRules !== false).length;
  if (risk === null) {
    risk = s.negatives.length >= 3 || (ruleTurns === 1 && wordCount(ruleText) >= 6) || s.asked.length >= 3 ? 'NO_SIGNS' : 'UNCLEAR';
    reason = risk === 'NO_SIGNS' ? 'No red flags in a clear description' : 'Too little information yet';
  }
  const ruleResult = { risk, reason, red_flags: reportFlags(flags), matched_keywords: matched };
  out.debug.rules = ruleResult;
  step(`rules: ${risk} — ${reason}`);
  s.identity ||= identityLabel((matched.AUTHORITY || matched.COURIER || [])[0]);

  let onLine = !!sig.SCAMMER_ON_LINE;
  const distress = !!sig.DISTRESS;
  const insist = !!sig.INSIST && s.verdict && RANK[s.verdict] >= RANK.SUSPICIOUS;
  const inScope = flags.length || sig.IN_SCOPE || expecting || ruleTurns > 1 || onLine || distress || s.verdict;

  // ---------------- OUT OF SCOPE ----------------
  if (!inScope) {
    step('out of scope');
    elderTurn.forRules = false;
    await add('out_of_scope');
    return finish();
  }

  // ---------------- AI (Step 2) — may only RAISE ----------------
  let llm = null;
  if (llmEnabled()) {
    try {
      llm = await analyzeWithLLM({ state: s, setup, rule: ruleResult, lastUtterance: raw, langGuess: s.lang, confidence: input.confidence });
      out.debug.llm = llm;
      step(`AI: ${llm.risk} (${llm._ms} ms)`);
    } catch (e) {
      out.debug.llmError = e.message;
      step(`AI failed, rules only: ${e.message}`);
    }
  }
  if (llm) {
    if (SUPPORTED.includes(llm.language) && !shortAnswer && !input.fromButton) {
      const sc = scriptOf(raw);
      const ok = sc === 'latin' || (sc === 'deva' && ['hi', 'mr'].includes(llm.language)) || sc === llm.language;
      if (ok) s.lang = llm.language;
    }
    // Was the rule result only "someone claimed to be police/courier" (spec: SUSPICIOUS, keep asking)?
    const onlyClaim = risk === 'SUSPICIOUS' && !flags.some((f) => !['AUTHORITY', 'COURIER'].includes(f));
    for (const f of llm.red_flags || []) if (ALL_FLAGS.includes(f) && !s.dropped.includes(f)) matched[f] ||= ['(AI)'];
    flags = Object.keys(matched);
    let aiRisk = RANK[llm.risk] !== undefined ? llm.risk : null;
    // URGENT means money/OTP is already gone. Don't let the AI say that unless someone actually heard it.
    if (aiRisk === 'URGENT' && !matched.ALREADY_LOST) aiRisk = 'SCAM';
    const recomputed = ruleRisk(flags).risk; // rules re-run with the AI's extra flags
    const raised = maxRisk(recomputed && RANK[recomputed] > RANK[risk] ? recomputed : null, aiRisk && RANK[aiRisk] > RANK[risk] ? aiRisk : null);
    if (raised) {
      if (onlyClaim && raised === 'SCAM' && s.asked.length === 0) {
        // The AI already smells a scam from a bare police/courier claim. Ask one question first (spec T2),
        // but remember its level so the final verdict can never fall below it.
        s.aiFloor = 'SCAM';
        reason = 'AI suspects a scam: ask one question, verdict will be at least SCAM';
      } else {
        risk = raised;
        reason = 'AI raised risk';
      }
    }
    step(reason);
    onLine = onLine || llm.scammer_on_line_now === true;
    if (llm.caller_claimed_identity) s.identity = llm.caller_claimed_identity;
    if (llm.family_summary_en) s.llmSummary = llm.family_summary_en;
    if (llm.elder_words_en) s.llmWordsEn = llm.elder_words_en;
  }
  if (s.aiFloor && s.asked.length > 0 && RANK[s.aiFloor] > RANK[risk]) { risk = s.aiFloor; reason = 'AI floor from an earlier turn'; }
  s.flags = flags;
  s.matched = matched;
  llmUnclear = llm?.risk === 'UNCLEAR';

  // ---------------- DECISION ----------------
  if (risk === 'URGENT') return verdict('URGENT');

  if (onLine) {
    step('scammer on the line now -> hang up immediately');
    s.verdict = maxRisk(s.verdict, 'SCAM');
    if (!flags.includes('ISOLATION')) s.flags = [...flags, 'ISOLATION'];
    const text = await add('hangup_now');
    out.card = { risk: 'SCAM', text, buttons: ['family', '1930'], primary: 'family' };
    alertFor('SCAM', 'Scammer was still on the line.');
    await add('call_offer');
    s.awaitingCallOffer = true;
    if (s.checkinId) out.checkin = 'risk';
    return finish();
  }

  if (insist) {
    s.insistCount++;
    step(`elder insists it is genuine (#${s.insistCount})`);
    if (s.insistCount <= 2) await add('insist');
    if (s.insistCount >= 2) { await add('call_offer'); s.awaitingCallOffer = true; }
    alertFor(maxRisk(s.verdict, risk), 'Elder believes the caller is genuine.');
    return finish();
  }

  if (distress) {
    step('distress -> calm, short reassurance');
    const r = maxRisk(risk === 'UNCLEAR' || risk === 'NO_SIGNS' ? 'SUSPICIOUS' : risk, 'SUSPICIOUS');
    s.verdict = maxRisk(s.verdict, r);
    await add('distress');
    const vtext = await localize(s.lang, verdictKey(r, flags), V);
    out.card = cardFor(r, vtext);
    alertFor(r, 'Elder is distressed.');
    await add('call_offer');
    s.awaitingCallOffer = true;
    if (s.checkinId) out.checkin = 'risk';
    return finish();
  }

  // Confirm a possibly-misheard red flag — once per flag, never more than once per turn.
  const lowConf = typeof input.confidence === 'number' && input.confidence > 0 && input.confidence < 0.6;
  let confirmFlag = null;
  const newFlags = Object.keys(turnFlags).filter((f) => !s.confirmed.includes(f));
  if (lowConf && newFlags.length) confirmFlag = CONFIRM_PRIORITY.find((f) => newFlags.includes(f));
  if (!confirmFlag && llm?.needs_confirmation && CONFIRM_PRIORITY.includes(llm.needs_confirmation)) confirmFlag = llm.needs_confirmation;
  if (confirmFlag && !s.confirmAsked.includes(confirmFlag) && !s.dropped.includes(confirmFlag)) {
    step(`confirming possibly misheard ${confirmFlag}`);
    s.confirmAsked.push(confirmFlag);
    s.pendingConfirm = confirmFlag;
    await add(`confirm_${confirmFlag}`);
    return finish();
  }

  // Already gave a verdict and nothing new raised it: don't repeat the whole verdict.
  if (s.verdict && RANK[risk] <= RANK[s.verdict] && !hasTurnFlags) {
    step('nothing new after verdict');
    if (RANK[s.verdict] >= RANK.SUSPICIOUS) {
      await add('call_offer');
      s.awaitingCallOffer = true;
      return finish();
    }
    await add('call_no');
    out.listen = false; out.status = 'done'; s.done = true;
    return finish();
  }

  if (risk === 'SCAM') return verdict('SCAM');
  return decide();

  // ---------- helpers that close over state ----------
  async function decide() {
    const unknown = ['Q1', 'Q2', 'Q3'].filter(
      (q) => !s.asked.includes(q) && !s.negatives.includes(q) && !Q_COVERS[q].some((f) => s.matched[f] || matched[f])
    );
    if (risk === 'NO_SIGNS' && !s.flags.length) return verdict('NO_SIGNS');
    if (unknown.length && s.asked.length < 3) {
      const q = unknown[0];
      s.asked.push(q);
      s.pendingQuestion = q;
      step(`ask ${q}${s.yesNoMode ? ' (yes/no)' : ''}`);
      await add(s.yesNoMode ? `yn_${q.toLowerCase()}` : q.toLowerCase());
      return finish();
    }
    let final = risk;
    if (final === 'UNCLEAR') final = s.flags.length || llmUnclear ? 'SUSPICIOUS' : 'NO_SIGNS';
    step(`questions exhausted -> ${final}`);
    return verdict(final);
  }

  async function verdict(r) {
    s.verdict = r;
    step(`VERDICT ${r}`);
    const text = await add(verdictKey(r, s.flags));
    out.card = cardFor(r, text);
    if (r === 'SCAM' || r === 'SUSPICIOUS') {
      await add('call_offer');
      s.awaitingCallOffer = true;
      out.listen = true;
    } else {
      out.listen = false;
      out.status = 'done';
      s.done = true;
    }
    if (RANK[r] >= RANK.SUSPICIOUS) alertFor(r);
    if (s.checkinId) out.checkin = RANK[r] >= RANK.SUSPICIOUS ? 'risk' : 'ok';
    return finish();
  }
}

function verdictKey(r, flags) {
  if (r === 'SCAM') {
    const policeStory = flags.some((f) => ['THREAT', 'DIGITAL_ARREST', 'COURIER', 'ISOLATION'].includes(f));
    if (!policeStory && (flags.includes('CREDENTIALS') || flags.includes('REMOTE_APP'))) return 'v_SCAM_BANK';
  }
  return `v_${r}`;
}

function cardFor(r, text) {
  const buttons = { SCAM: ['family', '1930'], SUSPICIOUS: ['family'], URGENT: ['1930', 'family'], NO_SIGNS: ['again'] }[r] || ['family'];
  return { risk: r, text, buttons, primary: r === 'URGENT' ? '1930' : 'family' };
}

const FLAG_EN = {
  THREAT: 'threatened arrest / a legal case',
  MONEY: 'asked for money',
  CREDENTIALS: 'asked for an OTP/PIN',
  REMOTE_APP: 'asked to install an app or share the screen',
  ISOLATION: 'told them to keep it secret / stay on the call',
  COURIER: 'parcel/courier story',
};
const ACTION_EN = {
  URGENT: 'Saathi told them to call 1930 immediately.',
  SCAM: 'Saathi told them to hang up.',
  SUSPICIOUS: 'Saathi told them not to share money, OTP or PIN.',
};

// Report who the caller claimed to be in English, whatever script the keyword was matched in.
const IDENTITY_EN = [
  [/cbi|सीबीआई|సీబీఐ|சிபிஐ|সিবিআই/, 'CBI'],
  [/police|polis|pulis|पुलिस|पोलिस|पोलीस|పోలీ|போலீஸ்|காவல்|পুলিশ|પોલીસ|ಪೊಲೀಸ್|പോലീസ്|ਪੁਲਿਸ|ପୋଲିସ|थाना|थाने|दरोगा|inspector|इंस्पेक्टर|daroga|thana/, 'POLICE'],
  [/bank|बैंक|बँक|బ్యాంక|வங்கி|பேங்க்|ব্যাং|ব্যাঙ্ক|બેંક|ಬ್ಯಾಂಕ್|ബാങ്ക്|ਬੈਂਕ|ବ୍ୟାଙ୍କ|sbi|hdfc|icici|kyc|केवाईसी/, 'BANK'],
  [/courier|curier|parcel|parsal|fedex|fed ex|dhl|blue ?dart|कूरियर|कुरियर|कोरियर|पार्सल|पारसल|కొరియర్|పార్స|கூரியர்|பார்சல்|কুরিয়ার|পার্সেল|કુરિયર|ಕೊರಿಯರ್|കൊറിയർ|ਕੋਰੀਅਰ/, 'COURIER COMPANY'],
  [/customs|कस्टम|కస్టమ్స్/, 'CUSTOMS'],
  [/rbi|reserve bank|आरबीआई|रिजर्व/, 'RBI'],
  [/income tax|आयकर|इनकम टैक्स/, 'INCOME TAX'],
  [/trai|ट्राई/, 'TRAI'],
  [/judge|court|जज|कोर्ट|अदालत|న్యాయ|కోర్టు|கோர்ட்|আদালত/, 'COURT'],
  [/crime branch|cyber|क्राइम|साइबर/, 'CYBER CRIME / CRIME BRANCH'],
];
function identityLabel(kw) {
  if (!kw) return null;
  for (const [re, label] of IDENTITY_EN) if (re.test(kw)) return label;
  return /^[\x00-\x7f]+$/.test(kw) ? kw.toUpperCase() : 'a government office';
}

function templateSummary(s, flags, why) {
  const lead = flags.includes('ALREADY_LOST') ? 'Elder says money or an OTP was ALREADY given to the caller. ' : '';
  const who = s.identity ? `Caller claimed to be from ${s.identity}` : 'Unknown caller';
  const rest = flags
    .filter((f) => f !== 'ALREADY_LOST' && FLAG_EN[f])
    .filter((f) => !(f === 'COURIER' && s.identity === 'COURIER COMPANY'))
    .map((f) => FLAG_EN[f]);
  let line = `${lead}${who}${rest.length ? ', ' + rest.join(', ') : ''}.`;
  if (why) line += ' ' + why;
  return `${line} ${ACTION_EN[s.alertRisk] || ''}`.trim();
}
