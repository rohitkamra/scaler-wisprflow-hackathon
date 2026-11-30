import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { LANGS } from '../../../shared/phrases.js';
import { PhoneIcon, ShieldIcon } from '../components/icons.jsx';
import { FAMILY_STEPS, OFFICIAL_LINKS } from '../../../shared/recovery.js';

const RISK = {
  URGENT: { label: 'URGENT', chip: 'bg-red-600 text-white', bar: 'bg-red-600', ring: 'ring-red-300' },
  SCAM: { label: 'SCAM', chip: 'bg-red-100 text-red-800', bar: 'bg-red-500', ring: 'ring-red-200' },
  SUSPICIOUS: { label: 'SUSPICIOUS', chip: 'bg-amber-100 text-amber-900', bar: 'bg-amber-400', ring: 'ring-amber-200' },
};
const fmtTime = (ms) => new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const fmtDay = (ms) => {
  const d = new Date(ms), now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
const FLAG_LABEL = {
  AUTHORITY: 'Fake authority', COURIER: 'Courier/parcel', THREAT: 'Arrest threat', MONEY: 'Money asked',
  CREDENTIALS: 'OTP/PIN asked', REMOTE_APP: 'App/screen share', ISOLATION: 'Secrecy / stay on call', ALREADY_LOST: 'Already paid',
};

export default function Family() {
  const [data, setData] = useState({ alerts: [], checkins: [], upcoming: [], setup: null, providers: null });
  const [err, setErr] = useState(null);
  const [ringing, setRinging] = useState(false);
  const [fresh, setFresh] = useState(new Set());

  useEffect(() => {
    let alive = true;
    let latest = 0; // newest alert change we have; the server sends only what changed after it
    let all = [];
    const load = async () => {
      try {
        const st = await api.familyState(latest);
        if (!alive) return;
        if (st.total < all.length || (latest && st.latest < latest)) { latest = 0; all = []; return load(); } // demo data was reset
        if (st.alerts.length) {
          const byId = new Map(all.map((a) => [a.id, a]));
          const changed = st.alerts.map((a) => a.id);
          for (const a of st.alerts) byId.set(a.id, a);
          all = [...byId.values()].sort((a, b) => b.created_at - a.created_at);
          if (latest) { setFresh(new Set(changed)); beep(); setTimeout(() => setFresh(new Set()), 4000); }
          latest = st.latest;
        }
        setData({ alerts: all, checkins: st.checkins, upcoming: st.upcoming, setup: st.setup, providers: st.providers });
        setErr(null);
        const urgent = all.filter((x) => x.risk === 'URGENT' && Date.now() - x.created_at < 3600_000).length;
        document.title = urgent ? `(${urgent}) URGENT · Saathi Family` : 'Saathi Family';
      } catch {
        if (alive) setErr('Cannot reach the Saathi server. Retrying…');
      }
    };
    load();
    // Poll every 3 s, but only while this tab is visible (protects the free-plan request allowance).
    const iv = setInterval(() => document.visibilityState === 'visible' && load(), 3000);
    const onVis = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; clearInterval(iv); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  const s = data.setup;
  const elder = s?.address_as || 'Elder';
  const checkInNow = async () => {
    setRinging(true);
    try { await api.checkinNow(); } finally { setTimeout(() => setRinging(false), 1500); }
  };

  return (
    <div className="min-h-dvh bg-stone-100 text-stone-900">
      <header className="sticky top-0 z-10 border-b border-stone-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-saffron-700 text-white"><ShieldIcon className="h-6 w-6" /></span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold leading-tight">Saathi · Family</h1>
            <p className="truncate text-sm text-stone-500">Watching over {elder}{s?.elder_name ? ` (${s.elder_name})` : ''}</p>
          </div>
          <a href="/family/setup" className="rounded-lg px-3 py-2 text-sm font-medium text-stone-600 hover:bg-stone-100">Setup</a>
          <a href="/elder" className="hidden rounded-lg px-3 py-2 text-sm font-medium text-stone-600 hover:bg-stone-100 sm:block">Elder screen</a>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 py-5">
        {err && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{err}</p>}
        {s && !s.configured && (
          <a href="/family/setup" className="block rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
            <b>Demo defaults in use</b> (Papa ji / Rahul). Tap to run the one-time setup →
          </a>
        )}

        <section className="grid grid-cols-2 gap-3">
          <button onClick={checkInNow} disabled={ringing} className="flex items-center justify-center gap-2 rounded-2xl bg-saffron-600 px-4 py-4 font-semibold text-white shadow-sm active:scale-[0.98] disabled:opacity-70">
            <PhoneIcon className="h-5 w-5" /> {ringing ? 'Ringing…' : 'Check in now'}
          </button>
          <a href={s?.elder_phone ? `tel:${s.elder_phone}` : undefined} onClick={(e) => !s?.elder_phone && (e.preventDefault(), alert('Add the elder\'s phone number in Setup.'))}
            className="flex items-center justify-center gap-2 rounded-2xl bg-white px-4 py-4 font-semibold text-stone-800 shadow-sm ring-1 ring-stone-200 active:scale-[0.98]">
            <PhoneIcon className="h-5 w-5" /> Call {elder}
          </a>
        </section>

        <CheckinStrip checkins={data.checkins} upcoming={data.upcoming} />

        <section>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-500">Alerts</h2>
            <span className="text-xs text-stone-400">updates every 3 s</span>
          </div>
          {!data.alerts.length ? (
            <div className="rounded-2xl bg-white px-5 py-10 text-center text-stone-500 ring-1 ring-stone-200">
              No alerts yet. When {elder} asks Saathi about a risky call, it shows up here instantly.
            </div>
          ) : (
            <ul className="space-y-3">
              {data.alerts.map((a) => <AlertCard key={a.id} a={a} elder={elder} elderPhone={s?.elder_phone} fresh={fresh.has(a.id)} />)}
            </ul>
          )}
        </section>

        {data.providers && (
          <p className="pb-6 text-center text-xs text-stone-400">
            Speech: {data.providers.stt} · Voice: {data.providers.tts} · AI: {data.providers.llm ? data.providers.llmModel : 'rules only'} ·{' '}
            <button className="underline" onClick={async () => { if (confirm('Clear all demo alerts and check-ins?')) await api.reset(); }}>reset demo data</button>
          </p>
        )}
      </main>
    </div>
  );
}

function CheckinStrip({ checkins, upcoming }) {
  const label = (c) => {
    const t = fmtTime(c.completed_at || c.answered_at || c.ring_at || c.created_at);
    return {
      ok: { txt: `Check-in OK ${t}`, cls: 'bg-green-100 text-green-800' },
      no_answer: { txt: `No answer ${t}`, cls: 'bg-stone-200 text-stone-700' },
      risk: { txt: `RISK ${t}`, cls: 'bg-red-600 text-white' },
      no_reply: { txt: `Answered, no reply ${t}`, cls: 'bg-amber-100 text-amber-900' },
      ringing: { txt: `Ringing… ${t}`, cls: 'bg-saffron-100 text-saffron-700 animate-pulse' },
      answered: { txt: `On the call ${t}`, cls: 'bg-blue-100 text-blue-800' },
    }[c.status] || { txt: `${c.status} ${t}`, cls: 'bg-stone-100' };
  };
  return (
    <section className="rounded-2xl bg-white p-4 ring-1 ring-stone-200">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-stone-500">Check-in calls</h2>
      {!checkins.length && <p className="text-sm text-stone-500">No check-ins yet. Tap “Check in now” to ring the elder screen.</p>}
      <ul className="flex flex-wrap gap-2">
        {checkins.slice(0, 12).map((c) => {
          const l = label(c);
          return (
            <li key={c.id} className={`rounded-full px-3 py-1.5 text-sm font-medium ${l.cls}`} title={`${c.trigger} · ${fmtDay(c.created_at)}`}>
              {l.txt}{c.trigger === 'retry' ? ' (retry)' : ''}
            </li>
          );
        })}
      </ul>
      {!!upcoming.length && (
        <p className="mt-3 text-xs text-stone-500">
          Next: {upcoming.slice(0, 4).map((u) => `${fmtTime(u.due_at)}${u.trigger === 'retry' ? ' (retry)' : ''}`).join(' · ')}
        </p>
      )}
    </section>
  );
}

function AlertCard({ a, elder, elderPhone, fresh }) {
  const r = RISK[a.risk] || RISK.SUSPICIOUS;
  const [showWa, setShowWa] = useState(a.risk === 'URGENT');
  const preview = `⚠️ [${a.risk}] ${elder}, ${fmtTime(a.created_at)}: ${a.summary_en} Please call ${elder} now.`;
  return (
    <li className={`relative overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ${r.ring} ${fresh ? 'slide-in' : ''}`}>
      <span className={`absolute inset-y-0 left-0 w-1.5 ${r.bar}`} />
      <div className="space-y-3 py-4 pl-5 pr-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-md px-2 py-0.5 text-xs font-bold tracking-wide ${r.chip}`}>{r.label}</span>
          <span className="text-sm text-stone-500">{fmtDay(a.created_at)}, {fmtTime(a.created_at)}</span>
          {a.language && <span className="rounded-md bg-stone-100 px-2 py-0.5 text-xs text-stone-600">{LANGS[a.language]?.en || a.language}</span>}
          {a.source === 'checkin' && <span className="rounded-md bg-blue-50 px-2 py-0.5 text-xs text-blue-700">from check-in</span>}
          {a.source === 'offline' && <span className="rounded-md bg-stone-100 px-2 py-0.5 text-xs text-stone-600">sent after reconnect</span>}
        </div>

        <p className="font-semibold leading-snug">{a.summary_en}</p>

        {a.elder_words && (
          <blockquote className="space-y-1 rounded-xl bg-stone-50 px-4 py-3 text-[15px]">
            <p lang={a.language}>“{a.elder_words}”</p>
            {a.elder_words_en && a.elder_words_en !== a.elder_words && <p className="text-stone-500">EN: “{a.elder_words_en}”</p>}
            {!a.elder_words_en && a.language !== 'en' && <p className="text-xs text-stone-400">No English translation: in emergencies Saathi answers instantly, without waiting for the AI.</p>}
          </blockquote>
        )}

        {!!a.red_flags?.length && (
          <div className="flex flex-wrap gap-1.5">
            {a.red_flags.map((f) => <span key={f} className="rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700 ring-1 ring-red-100">{FLAG_LABEL[f] || f}</span>)}
          </div>
        )}

        <NextSteps a={a} elder={elder} />

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <a href={elderPhone ? `tel:${elderPhone}` : undefined} onClick={(e) => !elderPhone && (e.preventDefault(), alert('Add the elder\'s phone number in Setup.'))}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white ${a.risk === 'SUSPICIOUS' ? 'bg-stone-800' : 'bg-red-600'}`}>
            <PhoneIcon className="h-4 w-4" /> Call {elder}
          </a>
          <button onClick={() => setShowWa(!showWa)} className="rounded-xl px-3 py-2.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50">
            {showWa ? 'Hide' : 'Show'} WhatsApp preview
          </button>
        </div>

        {showWa && (
          <div className="rounded-xl bg-[#e5ddd5] p-3">
            <div className="ml-auto max-w-[90%] rounded-lg rounded-tr-none bg-[#dcf8c6] px-3 py-2 text-[14px] leading-snug shadow-sm">
              <p className="mb-0.5 text-xs font-semibold text-emerald-800">Saathi Alerts</p>
              {preview}
              <p className="mt-1 text-right text-[11px] text-stone-500">{fmtTime(a.updated_at || a.created_at)} ✓✓</p>
            </div>
            <p className="mt-2 text-center text-[11px] text-stone-500">Simulated — real WhatsApp sending is out of scope for the prototype.</p>
          </div>
        )}
      </div>
    </li>
  );
}

function NextSteps({ a, elder }) {
  const guide = FAMILY_STEPS[a.risk] || FAMILY_STEPS.SUSPICIOUS;
  const [open, setOpen] = useState(a.risk === 'URGENT');
  const urgent = a.risk === 'URGENT';
  return (
    <div className={`rounded-xl px-4 py-3 ${urgent ? 'bg-red-50 ring-1 ring-red-200' : 'bg-amber-50/60 ring-1 ring-amber-100'}`}>
      <p className={`text-sm font-bold ${urgent ? 'text-red-800' : 'text-stone-800'}`}>What to do now · {guide.title}</p>
      {!!a.family_steps?.length && (
        <>
          <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-stone-500">For this call (AI)</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{a.family_steps.map((s, i) => <li key={i}>{s.replace(/\bthe elder\b/gi, elder)}</li>)}</ul>
        </>
      )}
      <button onClick={() => setOpen(!open)} className="mt-2 text-xs font-semibold uppercase tracking-wide text-stone-500 underline-offset-2 hover:underline">
        {open ? '▾' : '▸'} Official steps (Govt. of India / RBI)
      </button>
      {open && (
        <>
          <ol className="mt-1 list-decimal space-y-1.5 pl-5 text-sm leading-snug">{guide.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          <div className="mt-3 flex flex-wrap gap-2">
            {OFFICIAL_LINKS.map((l) => (
              <a key={l.href} href={l.href} target={l.href.startsWith('http') ? '_blank' : undefined} rel="noreferrer"
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${l.href === 'tel:1930' ? 'bg-red-600 text-white' : 'bg-white text-stone-700 ring-1 ring-stone-200'}`}>
                {l.label}
              </a>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function beep() {
  try {
    const c = new (window.AudioContext || window.webkitAudioContext)();
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.value = 880; g.gain.value = 0.06;
    o.connect(g).connect(c.destination);
    o.start(); o.stop(c.currentTime + 0.18);
  } catch {}
}
