import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { TESTS } from '../lib/testScripts.js';
import { ShieldIcon, MicIcon, PhoneIcon } from '../components/icons.jsx';

export default function Home() {
  const [cfg, setCfg] = useState(null);
  useEffect(() => { api.config().then(setCfg).catch(() => setCfg({ error: true })); }, []);
  const p = cfg?.providers;

  return (
    <div className="min-h-dvh bg-saffron-50 text-stone-900">
      <main className="mx-auto max-w-4xl px-5 py-10">
        <div className="flex items-center gap-3 text-saffron-700">
          <ShieldIcon className="h-9 w-9" />
          <span className="text-sm font-semibold uppercase tracking-[0.2em]">Saathi · Prototype</span>
        </div>
        <h1 className="mt-4 text-4xl font-extrabold leading-tight sm:text-5xl">
          रुको, पहले पूछो
          <span className="block text-2xl font-semibold text-stone-500 sm:text-3xl">Ruko, Pehle Poocho: stop, ask first.</span>
        </h1>
        <p className="mt-4 max-w-2xl text-lg text-stone-700">
          An elder tells Saathi, by voice and in their own language, what a suspicious caller said. Saathi recognises
          “digital arrest” and impersonation scams, answers out loud with one clear action, and alerts the family.
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <Tile href="/elder" icon={<MicIcon className="h-7 w-7" />} title="Elder screen" body="Giant mic, voice only. Open this on the elder's phone." accent />
          <Tile href="/family" icon={<PhoneIcon className="h-7 w-7" />} title="Family dashboard" body="Live alerts, check-in calls, WhatsApp preview." />
          <Tile href="/family/setup" icon={<ShieldIcon className="h-7 w-7" />} title="One-time setup" body="Name, language, family contact, consent." />
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <a href="/demo" className="rounded-2xl bg-stone-900 p-5 text-white shadow-sm transition hover:bg-stone-800">
            <p className="text-lg font-bold">▶ Side-by-side demo</p>
            <p className="text-sm text-stone-300">Elder phone and family dashboard on one laptop screen, with the debug panel open.</p>
          </a>
          <a href="/testing-guide.html" className="rounded-2xl bg-saffron-100 p-5 shadow-sm ring-1 ring-saffron-200 transition hover:ring-saffron-400">
            <p className="text-lg font-bold">📋 How to test it</p>
            <p className="text-sm text-stone-600">What to say on the elder phone and what the family dashboard should show.</p>
          </a>
          <a href="/elder?debug=1" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200 transition hover:ring-saffron-300">
            <p className="text-lg font-bold">Elder screen + debug box</p>
            <p className="text-sm text-stone-500">Type transcripts instead of speaking, and see the red flags and the AI's JSON.</p>
          </a>
        </div>

        <section className="mt-8 rounded-2xl bg-white p-5 ring-1 ring-stone-200">
          <h2 className="font-semibold">Services in use</h2>
          {!cfg ? <p className="text-sm text-stone-500">Checking…</p> : cfg.error ? <p className="text-sm text-red-700">API server not reachable on :3001.</p> : (
            <ul className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
              <Status ok={p.stt !== 'browser'} label="Speech-to-text" value={p.stt === 'sarvam' ? 'Sarvam (auto language)' : p.stt === 'openai' ? 'OpenAI transcription' : 'Browser (Chrome) fallback'} />
              <Status ok={p.tts === 'sarvam'} label="Voice" value={p.tts === 'sarvam' ? 'Sarvam warm female voice' : 'Browser speechSynthesis'} />
              <Status ok={p.llm} label="AI judgment" value={p.llm ? p.llmModel : 'Rules only (no OpenAI key)'} />
            </ul>
          )}
          <p className="mt-3 text-xs text-stone-500">Add keys to <code>.env</code> and restart the server to switch from the browser fallbacks to Sarvam and OpenAI.</p>
        </section>

        <section className="mt-8">
          <h2 className="mb-3 font-semibold">Acceptance tests (in debug mode, tap a chip to send its script)</h2>
          <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-stone-200">
            <table className="w-full text-left text-sm">
              <tbody>
                {TESTS.map((t) => (
                  <tr key={t.id} className="border-b border-stone-100 last:border-0 align-top">
                    <td className="px-4 py-3 font-mono font-semibold text-saffron-700">{t.id}</td>
                    <td className="px-2 py-3 text-stone-500">{t.lang}</td>
                    <td className="px-2 py-3">{t.steps.map((s, i) => <p key={i}>“{s}”</p>)}{t.offline && <p className="text-stone-500">Turn off Wi-Fi (or tick “simulate offline”) and speak.</p>}</td>
                    <td className="px-4 py-3 text-stone-600">{t.expect}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}

function Tile({ href, icon, title, body, accent }) {
  return (
    <a href={href} className={`block rounded-2xl p-5 shadow-sm transition ${accent ? 'bg-saffron-600 text-white hover:bg-saffron-700' : 'bg-white ring-1 ring-stone-200 hover:ring-saffron-300'}`}>
      <span className={`grid h-12 w-12 place-items-center rounded-xl ${accent ? 'bg-white/20' : 'bg-saffron-100 text-saffron-700'}`}>{icon}</span>
      <p className="mt-3 text-lg font-bold">{title}</p>
      <p className={`text-sm ${accent ? 'text-saffron-100' : 'text-stone-500'}`}>{body}</p>
    </a>
  );
}

function Status({ ok, label, value }) {
  return (
    <li className="flex items-start gap-2 rounded-xl bg-stone-50 px-3 py-2">
      <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${ok ? 'bg-green-500' : 'bg-amber-400'}`} />
      <span><span className="block text-stone-500">{label}</span><span className="font-medium">{value}</span></span>
    </li>
  );
}
