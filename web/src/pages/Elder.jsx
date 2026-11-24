import { useEffect, useRef, useState } from 'react';
import { ElderController } from '../lib/elderController.js';
import { uiText, LANGS } from '../../../shared/phrases.js';
import { TESTS } from '../lib/testScripts.js';
import { MicIcon, PhoneIcon, WarnIcon, QuestionIcon, CheckIcon, WifiOffIcon, ShieldIcon, XIcon } from '../components/icons.jsx';

export default function Elder() {
  const debug = new URLSearchParams(window.location.search).get('debug') === '1';
  const [ui, setUi] = useState({ phase: 'idle', needsTap: false, lang: 'hi', card: null, yesno: false, caption: '', heard: '', interim: '' });
  const [dbgOpen, setDbgOpen] = useState(true);
  const ctl = useRef(null);
  if (!ctl.current) ctl.current = new ElderController(setUi);

  useEffect(() => {
    const c = ctl.current;
    let alive = true;
    c.boot().then(() => alive && c.autoStart());
    return () => { alive = false; c.destroy(); };
  }, []);

  const lang = ui.lang || 'hi';
  const t = (k) => uiText(lang, k, { name: ui.setup?.address_as, family: ui.setup?.family_name || 'family' });
  const c = ctl.current;

  return (
    <div className="relative h-dvh overflow-hidden bg-saffron-50 text-stone-900 select-none" style={{ fontSize: 28, paddingBottom: debug ? (dbgOpen ? '42dvh' : 28) : 0 }} lang={lang}>
      {ui.phase === 'ringing' ? (
        <Ringing t={t} onAnswer={() => c.answer()} />
      ) : ui.card ? (
        <VerdictCard ui={ui} t={t} ctl={c} />
      ) : (
        <MainScreen ui={ui} t={t} ctl={c} />
      )}
      {debug && <DebugPanel ui={ui} ctl={c} open={dbgOpen} setOpen={setDbgOpen} />}
    </div>
  );
}

// ------------------------------------------------------------------ main mic screen
function MainScreen({ ui, t, ctl }) {
  const { phase } = ui;
  const label =
    phase === 'listening' ? t('ui_listening') :
    phase === 'thinking' ? t('ui_thinking') :
    phase === 'speaking' ? t('ui_speaking') :
    ui.needsTap ? t('ui_tap') : t('ui_speak');

  return (
    <main className="flex h-full flex-col items-center overflow-y-auto px-5 pb-8 pt-5">
      <header className="flex w-full items-center justify-center gap-2 text-saffron-700">
        <ShieldIcon className="h-8 w-8" />
        <span className="font-bold tracking-wide">साथी · Saathi</span>
      </header>

      <div className="flex flex-1 flex-col items-center justify-center gap-8 py-6">
        <MicButton phase={phase} ctl={ctl} label={label} />
        <p className="text-center text-[34px] font-bold leading-tight" aria-live="polite">{label}</p>
      </div>

      <div className="w-full max-w-xl space-y-4">
        {phase === 'listening' && ui.interim && (
          <p className="rounded-3xl bg-white/70 px-5 py-4 text-center text-[28px] text-stone-600">“{ui.interim}”</p>
        )}
        {ui.caption && phase !== 'listening' && (
          <p className="rounded-3xl bg-white px-6 py-5 text-center text-[30px] font-semibold leading-snug shadow-sm ring-1 ring-saffron-100">{ui.caption}</p>
        )}
        {ui.yesno && <YesNo t={t} ctl={ctl} />}
        {ui.micError && <p className="rounded-2xl bg-red-50 px-5 py-4 text-center text-[20px] text-red-800">{ui.micError}</p>}
      </div>
    </main>
  );
}

function MicButton({ phase, ctl, label }) {
  const ringRef = useRef(null);
  // Live mic level drives the ring while listening (no React re-renders).
  useEffect(() => {
    if (phase !== 'listening') return;
    let raf;
    const loop = () => {
      const lvl = Math.min(1, (ctl.mic.level || 0) * 12);
      if (ringRef.current) ringRef.current.style.transform = `scale(${1 + lvl * 0.25})`;
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [phase, ctl]);

  const color =
    phase === 'listening' ? 'bg-red-600' :
    phase === 'thinking' ? 'bg-amber-600' :
    phase === 'speaking' ? 'bg-saffron-700' : 'bg-saffron-500';

  return (
    <div className="relative grid place-items-center" style={{ width: 'min(74vw, 44vh, 460px)', aspectRatio: '1' }}>
      {phase === 'listening' && (
        <>
          <span className="pulse-ring absolute inset-0 rounded-full bg-red-500" />
          <span className="pulse-ring delay absolute inset-0 rounded-full bg-red-500" />
          <span ref={ringRef} className="absolute inset-[-6%] rounded-full border-[10px] border-red-300 transition-transform duration-75" />
        </>
      )}
      {phase === 'thinking' && <span className="absolute inset-[-5%] animate-spin rounded-full border-[10px] border-amber-200 border-t-amber-600" style={{ animationDuration: '1.4s' }} />}
      <button
        onClick={() => ctl.tap()}
        aria-label={label}
        className={`${color} ${phase === 'idle' ? 'breathe' : ''} relative grid h-full w-full place-items-center rounded-full text-white shadow-[0_20px_50px_-12px_rgba(154,52,18,0.6)] ring-8 ring-white transition-colors active:scale-95`}
      >
        {phase === 'speaking' ? <Waveform /> : <MicIcon className="h-[42%] w-[42%]" />}
      </button>
    </div>
  );
}

function Waveform({ dark }) {
  return (
    <div className="flex h-[36%] items-center gap-[6%]" aria-hidden>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <span key={i} className={`wave-bar h-full w-3 rounded-full ${dark ? 'bg-stone-900' : 'bg-white'}`} style={{ animationDelay: `${(i % 4) * 0.12}s` }} />
      ))}
    </div>
  );
}

function YesNo({ t, ctl, onDark }) {
  return (
    <div className="grid grid-cols-2 gap-4">
      <button onClick={() => ctl.answerYesNo(true)} className={`rounded-3xl bg-green-600 py-8 text-[40px] font-extrabold text-white shadow-lg active:scale-95 ${onDark ? 'ring-4 ring-white' : ''}`}>{t('ui_yes')}</button>
      <button onClick={() => ctl.answerYesNo(false)} className={`rounded-3xl bg-red-600 py-8 text-[40px] font-extrabold text-white shadow-lg active:scale-95 ${onDark ? 'ring-4 ring-white' : ''}`}>{t('ui_no')}</button>
    </div>
  );
}

// ------------------------------------------------------------------ verdict card
const THEMES = {
  SCAM: { bg: 'bg-red-700', fg: 'text-white', Icon: WarnIcon, btn: 'bg-white text-red-800' },
  URGENT: { bg: 'bg-red-700 flash-border', fg: 'text-white', Icon: WarnIcon, btn: 'bg-white text-red-800' },
  SUSPICIOUS: { bg: 'bg-amber-400', fg: 'text-stone-950', Icon: QuestionIcon, btn: 'bg-stone-950 text-white' },
  NO_SIGNS: { bg: 'bg-green-700', fg: 'text-white', Icon: CheckIcon, btn: 'bg-white text-green-800' },
  OFFLINE: { bg: 'bg-amber-400', fg: 'text-stone-950', Icon: WifiOffIcon, btn: 'bg-stone-950 text-white' },
};

function VerdictCard({ ui, t, ctl }) {
  const { card, phase } = ui;
  const th = THEMES[card.risk] || THEMES.SUSPICIOUS;
  const dark = th.fg === 'text-stone-950';
  const family = ui.setup?.family_phone;

  const button = (kind) => {
    const primary = kind === card.primary;
    const size = card.risk === 'URGENT' ? (primary ? 'py-9 text-[44px]' : 'py-5 text-[30px]') : 'py-7 text-[34px]';
    if (kind === 'again') {
      return (
        <button key={kind} onClick={() => ctl.begin('ask')} className={`${th.btn} ${size} flex w-full items-center justify-center gap-3 rounded-3xl font-extrabold shadow-xl active:scale-95`}>
          <MicIcon className="h-10 w-10" /> {t('ui_speak_again')}
        </button>
      );
    }
    const href = kind === '1930' ? 'tel:1930' : family ? `tel:${family.replace(/\s/g, '')}` : undefined;
    const text = kind === '1930' ? t('ui_call_1930') : t('ui_call_family');
    const style = kind === '1930' && card.risk !== 'OFFLINE' ? 'bg-yellow-300 text-stone-950' : th.btn;
    return (
      <a key={kind} href={href} className={`${style} ${size} flex w-full items-center justify-center gap-3 rounded-3xl font-extrabold shadow-xl active:scale-95`}>
        <PhoneIcon className="h-10 w-10 shrink-0" /> {text}
      </a>
    );
  };

  return (
    <main className={`${th.bg} ${th.fg} flex h-full flex-col overflow-y-auto px-5 pb-6 pt-5`} role="alert">
      <div className="flex h-12 items-center justify-between">
        <StatusPill phase={phase} t={t} dark={dark} />
        {(ui.status === 'done' || ui.status === 'idle' || phase === 'verdict') && card.risk !== 'URGENT' && (
          <button onClick={() => ctl.closeCard()} aria-label="close" className={`grid h-12 w-12 place-items-center rounded-full ${dark ? 'bg-black/10' : 'bg-white/15'}`}>
            <XIcon className="h-7 w-7" />
          </button>
        )}
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <th.Icon className={`${card.steps || card.text.length > 160 ? "h-20 w-20" : "h-28 w-28"} shrink-0`} />
        <p className={`max-w-xl font-extrabold leading-snug ${card.text.length > 160 ? 'text-[28px]' : 'text-[34px]'}`}>{card.text}</p>
        {card.steps && (
          <div className="w-full max-w-xl rounded-3xl bg-white/15 px-5 py-4 text-left">
            <p className="text-[24px] font-bold opacity-90">{card.stepsTitle}</p>
            <ol className="mt-2 space-y-2">
              {card.steps.map((st, i) => (
                <li key={i} className="flex items-start gap-3 text-[28px] font-bold leading-tight">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-[24px] text-red-800">{i + 1}</span>
                  <span>{st}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
      <div className="mx-auto w-full max-w-xl space-y-4">
        {ui.yesno && <YesNo t={t} ctl={ctl} onDark={!dark} />}
        {card.buttons.slice(0, 2).map(button)}
      </div>
    </main>
  );
}

function StatusPill({ phase, t, dark }) {
  if (phase !== 'listening' && phase !== 'speaking' && phase !== 'thinking') return <span />;
  const txt = phase === 'listening' ? t('ui_listening') : phase === 'thinking' ? t('ui_thinking') : t('ui_speaking');
  return (
    <span className={`flex items-center gap-3 rounded-full px-4 py-1.5 text-[22px] font-bold ${dark ? 'bg-black/10' : 'bg-white/20'}`}>
      {phase === 'listening' ? <span className="h-4 w-4 animate-pulse rounded-full bg-current" /> : <span className="h-6 w-10"><Waveform dark={dark} /></span>}
      {txt}
    </span>
  );
}

// ------------------------------------------------------------------ incoming check-in call
function Ringing({ t, onAnswer }) {
  return (
    <main className="flex h-full flex-col items-center justify-between overflow-y-auto bg-gradient-to-b from-emerald-900 to-emerald-950 px-6 pb-8 pt-10 text-white">
      <div className="text-center">
        <div className="relative mx-auto grid h-40 w-40 place-items-center">
          <span className="pulse-ring absolute inset-0 rounded-full bg-emerald-400" />
          <span className="relative grid h-40 w-40 place-items-center rounded-full bg-saffron-500 ring-8 ring-white/20">
            <ShieldIcon className="h-20 w-20" />
          </span>
        </div>
        <p className="mt-8 text-[40px] font-extrabold leading-tight">{t('ui_incoming')}</p>
        <p className="mt-2 text-[28px] text-emerald-200">Saathi</p>
      </div>
      <button onClick={onAnswer} className="breathe grid place-items-center rounded-full bg-green-500 shadow-[0_0_0_14px_rgba(34,197,94,0.25)] active:scale-95" style={{ width: 'min(64vw, 30vh, 340px)', aspectRatio: '1' }}>
        <span className="flex flex-col items-center gap-1">
          <PhoneIcon className="h-[38%] w-[38%]" />
          <span className="text-[36px] font-extrabold">{t('ui_answer')}</span>
        </span>
      </button>
    </main>
  );
}

// ------------------------------------------------------------------ debug panel (?debug=1)
function DebugPanel({ ui, ctl, open, setOpen }) {
  const [text, setText] = useState('');
  const [quiet, setQuiet] = useState(false);
  const [conf, setConf] = useState(1);
  const [offline, setOffline] = useState(false);
  const [barge, setBarge] = useState(ctl.bargeInEnabled);
  const [idx, setIdx] = useState({});
  const [auto, setAuto] = useState(null);
  const d = ui.debug;
  const send = (s) => { const v = (s ?? text).trim(); ctl.typed(v, { lowVolume: quiet, confidence: Number(conf) }); setText(''); };
  const runTest = async (test) => {
    if (test.offline) { ctl.forceOffline = true; setOffline(true); ctl.begin('ask'); return; }
    if (test.checkin && !idx[test.id]) { await fetch('/api/checkin/now', { method: 'POST' }); setIdx({ ...idx, [test.id]: 1 }); return; }
    const i = (idx[test.id] || 0) - (test.checkin ? 1 : 0);
    send(test.steps[i % test.steps.length]);
    setIdx({ ...idx, [test.id]: (idx[test.id] || 0) + 1 });
  };
  const nextLabel = (x) => {
    if (x.offline) return 'simulate offline + start';
    if (x.checkin && !idx[x.id]) return 'ring the elder (check-in now)';
    const i = (idx[x.id] || 0) - (x.checkin ? 1 : 0);
    return `say: ${x.steps[i % x.steps.length]}`;
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 bg-stone-900/0 font-sans text-[13px] text-stone-800" style={{ fontSize: 13 }}>
      <button onClick={() => setOpen(!open)} className="ml-3 rounded-t-lg bg-stone-900 px-3 py-1 font-mono text-[12px] text-white">
        {open ? '▾' : '▴'} debug · {ui.phase}{ui.providers ? ` · stt:${ui.providers.stt} tts:${ui.providers.tts} ai:${ui.providers.llm ? 'on' : 'off'}` : ''}
      </button>
      {open && (
        <div className="h-[42dvh] overflow-y-auto border-t-2 border-stone-900 bg-white/95 p-3 shadow-2xl backdrop-blur">
          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type what the elder says…" className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 text-[15px]" />
            <button className="rounded-lg bg-saffron-600 px-4 font-semibold text-white">Say</button>
          </form>
          <div className="mt-2 flex items-center gap-2">
            <button onClick={() => ctl.autoDemo(TESTS, setAuto)} className={`rounded-lg px-3 py-1.5 font-semibold text-white ${auto ? 'bg-red-600' : 'bg-stone-900'}`}>
              {auto ? '■ Stop auto demo' : '▶ Auto demo T1→T10'}
            </button>
            {auto && <span className="truncate font-mono text-[12px] text-saffron-700">{auto}</span>}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {TESTS.map((x) => (
              <button key={x.id} onClick={() => runTest(x)} title={`${x.lang} — expect ${x.expect}\nnext: ${nextLabel(x)}`} className="rounded-full bg-stone-100 px-2.5 py-1 font-mono hover:bg-saffron-100">{x.id}{x.steps.length > 1 || x.checkin ? <sup>{(idx[x.id] || 0) + 1}</sup> : null}</button>
            ))}
            <button onClick={() => send('haan')} className="rounded-full bg-green-100 px-2.5 py-1">“haan”</button>
            <button onClick={() => send('nahi')} className="rounded-full bg-red-100 px-2.5 py-1">“nahi”</button>
            <button onClick={() => send('Par unhone FIR dikhaya, asli police hai')} className="rounded-full bg-stone-100 px-2.5 py-1">insist</button>
            <button onClick={() => send('kya? phir se bolo')} className="rounded-full bg-stone-100 px-2.5 py-1">“kya?”</button>
            <button onClick={() => ctl.simulateSilence()} className="rounded-full bg-stone-100 px-2.5 py-1">silence</button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-stone-600">
            <label className="flex items-center gap-1"><input type="checkbox" checked={quiet} onChange={(e) => setQuiet(e.target.checked)} /> low volume</label>
            <label className="flex items-center gap-1">STT confidence <input type="number" min="0" max="1" step="0.1" value={conf} onChange={(e) => setConf(e.target.value)} className="w-14 rounded border px-1" /></label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={offline} onChange={(e) => { ctl.forceOffline = e.target.checked; setOffline(e.target.checked); if (!e.target.checked) ctl.flushQueue(); }} /> simulate offline</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={barge} onChange={(e) => { ctl.setBargeIn(e.target.checked); setBarge(e.target.checked); }} /> barge-in</label>
            <button onClick={() => ctl.begin('ask')} className="underline">restart</button>
            {ui.queued > 0 && <span className="font-semibold text-amber-700">{ui.queued} alert(s) queued offline</span>}
          </div>
          {ui.heard && <p className="mt-2"><b>heard:</b> {ui.heard} {ui.sttInfo && <span className="text-stone-400">({ui.sttInfo})</span>}</p>}
          {ui.ttsEngine && <p className="text-stone-500">voice: {ui.ttsEngine === 'sarvam' ? 'Sarvam' : 'browser speechSynthesis'} · reply language: {LANGS[ui.speakingLang]?.en || ui.speakingLang}</p>}
          {d?.steps && (
            <ol className="mt-2 list-decimal space-y-0.5 pl-5 font-mono text-[12px]">
              {d.steps.map((s, i) => <li key={i}>{s}</li>)}
            </ol>
          )}
          {d?.rules && (
            <p className="mt-1 font-mono text-[12px]">
              flags: {Object.entries(d.matched || {}).map(([k, v]) => `${k}[${v.join(', ')}]`).join('  ') || '—'}
            </p>
          )}
          {d?.llm && <details className="mt-1"><summary className="cursor-pointer">AI output</summary><pre className="whitespace-pre-wrap text-[11px]">{JSON.stringify(d.llm, null, 2)}</pre></details>}
          {d?.llmError && <p className="text-red-700">AI error: {d.llmError}</p>}
        </div>
      )}
    </div>
  );
}
