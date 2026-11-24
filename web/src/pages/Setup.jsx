import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { LANGS } from '../../../shared/phrases.js';
import { Speaker } from '../lib/speaker.js';
import { ShieldIcon } from '../components/icons.jsx';

const ADDRESS_SUGGESTIONS = ['Papa ji', 'Mummy ji', 'Amma', 'Nani', 'Dadi', 'Nana ji', 'Dada ji', 'Appa', 'Baba', 'Aai'];

export default function Setup() {
  const [f, setF] = useState(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.getSetup().then((s) => setF({ ...s, consent: !!s.consent })).catch(() => setError('Cannot reach the Saathi server.'));
  }, []);

  if (!f) return <Shell>{error ? <p className="text-red-700">{error}</p> : <p className="text-stone-500">Loading…</p>}</Shell>;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setSaving(true); setError(null); setResult(null);
    try {
      const r = await api.saveSetup(f);
      setResult(r);
      setF({ ...r.setup, consent: !!r.setup.consent });
    } catch (e2) {
      setError(e2.message);
    } finally {
      setSaving(false);
    }
  };

  const playClip = async () => {
    const c = await api.offlineClip();
    const sp = new Speaker();
    sp.speak({ text: c.text, lang: c.lang, rate: c.rate || 1 }, { audioSrc: c.audio ? `data:audio/wav;base64,${c.audio}` : null });
  };

  return (
    <Shell>
      <form onSubmit={save} className="space-y-6">
        <Card title="About the elder">
          <Field label="Elder's name">
            <input required value={f.elder_name || ''} onChange={set('elder_name')} placeholder="Ramesh Kumar" className={inp} />
          </Field>
          <Field label="How should Saathi address them?" hint="Saathi always uses “aap” and this form of address.">
            <input required value={f.address_as || ''} onChange={set('address_as')} placeholder="Papa ji" className={inp} list="addr" />
            <datalist id="addr">{ADDRESS_SUGGESTIONS.map((a) => <option key={a} value={a} />)}</datalist>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {ADDRESS_SUGGESTIONS.slice(0, 6).map((a) => (
                <button type="button" key={a} onClick={() => setF({ ...f, address_as: a })} className={`rounded-full px-3 py-1 text-sm ${f.address_as === a ? 'bg-saffron-600 text-white' : 'bg-stone-100 text-stone-700'}`}>{a}</button>
              ))}
            </div>
          </Field>
          <Field label="Preferred language" hint="Used when language detection fails, and for the offline safety clip.">
            <select value={f.preferred_lang} onChange={set('preferred_lang')} className={inp}>
              {Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}
            </select>
          </Field>
          <Field label="Elder's phone number" hint="For the “Call” buttons on your dashboard.">
            <input type="tel" value={f.elder_phone || ''} onChange={set('elder_phone')} placeholder="+91 98xxxxxxx" className={inp} />
          </Field>
        </Card>

        <Card title="Family contact">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Your name">
              <input required value={f.family_name || ''} onChange={set('family_name')} placeholder="Rahul" className={inp} />
            </Field>
            <Field label="Your phone number">
              <input required type="tel" value={f.family_phone || ''} onChange={set('family_phone')} placeholder="+91 98xxxxxxx" className={inp} />
            </Field>
          </div>
        </Card>

        <Card title="Check-in calls" subtitle="Saathi rings the elder's screen at random times and asks if anyone suspicious called.">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Per day">
              <input type="number" min="0" max="6" value={f.checkins_per_day} onChange={set('checkins_per_day')} className={inp} />
            </Field>
            <Field label="From">
              <input type="time" value={f.window_start} onChange={set('window_start')} className={inp} />
            </Field>
            <Field label="Until">
              <input type="time" value={f.window_end} onChange={set('window_end')} className={inp} />
            </Field>
          </div>
        </Card>

        <Card title="Consent">
          <label className="flex items-start gap-3">
            <input type="checkbox" checked={!!f.consent} onChange={set('consent')} className="mt-1 h-5 w-5 accent-saffron-600" />
            <span>
              <span className="font-medium">Share conversation summaries with me when there is risk.</span>
              <span className="block text-sm text-stone-500">Audio is never stored. What the elder said is saved only when an alert is sent to you. If unchecked, you'll still get risk alerts, without the words.</span>
            </span>
          </label>
        </Card>

        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-red-800">{error}</p>}
        {result && (
          <div className="rounded-xl bg-green-50 px-4 py-3 text-green-900 ring-1 ring-green-200">
            <p className="font-semibold">Saved ✓ Offline safety clip prepared in {LANGS[result.setup.offline_clip_lang]?.en}.</p>
            <p className="mt-1 text-sm" lang={result.setup.offline_clip_lang}>“{result.setup.offline_clip_text}”</p>
            <p className="mt-1 text-xs text-green-800">{result.clipNote} Open the elder screen once while online so the phone caches it.</p>
            <div className="mt-2 flex gap-3 text-sm">
              <button type="button" onClick={playClip} className="font-semibold underline">▶ Play clip</button>
              <a href="/family" className="font-semibold underline">Go to dashboard →</a>
            </div>
          </div>
        )}
        <button disabled={saving} className="w-full rounded-2xl bg-saffron-600 py-4 text-lg font-semibold text-white shadow-sm disabled:opacity-60">
          {saving ? 'Saving & preparing offline clip…' : 'Save setup'}
        </button>
      </form>
    </Shell>
  );
}

const inp = 'w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-base outline-none focus:border-saffron-500 focus:ring-2 focus:ring-saffron-100';

function Shell({ children }) {
  return (
    <div className="min-h-dvh bg-stone-100 text-stone-900">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-saffron-700 text-white"><ShieldIcon className="h-6 w-6" /></span>
          <div className="flex-1">
            <h1 className="text-lg font-bold leading-tight">One-time setup</h1>
            <p className="text-sm text-stone-500">Done once by a family member</p>
          </div>
          <a href="/family" className="rounded-lg px-3 py-2 text-sm font-medium text-stone-600 hover:bg-stone-100">Dashboard</a>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-6">{children}</main>
    </div>
  );
}

function Card({ title, subtitle, children }) {
  return (
    <section className="space-y-4 rounded-2xl bg-white p-5 ring-1 ring-stone-200">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {subtitle && <p className="text-sm text-stone-500">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-stone-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}
