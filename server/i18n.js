// Localise a Saathi line: template if we have one, else AI translation of the English line, else Hindi.
import { PHRASES, fill } from '../shared/phrases.js';
import { translate, llmEnabled } from './ai.js';
import { takePaid } from './budget.js';

const cache = new Map();

export async function localize(lang, key, vars = {}) {
  const t = PHRASES[lang]?.[key];
  if (t) return fill(t, vars);
  const en = PHRASES.en[key];
  if (!en) return key;
  if (lang !== 'en' && llmEnabled()) {
    const ck = `${lang}|${key}|${JSON.stringify(vars)}`;
    if (cache.has(ck)) return cache.get(ck);
    try {
      if (!(await takePaid('translate'))) throw new Error('daily budget used');
      const out = await translate(fill(en, vars), lang);
      if (out) {
        cache.set(ck, out);
        return out;
      }
    } catch (e) {
      console.warn('[i18n] translate failed:', e.message);
    }
  }
  return fill(PHRASES.hi[key] ?? en, vars);
}

/** Which language the returned text is actually in (for TTS voice choice). */
export function localizedLang(lang, key) {
  if (PHRASES[lang]?.[key]) return lang;
  if (lang !== 'en' && llmEnabled()) return lang;
  return PHRASES.hi[key] ? 'hi' : 'en';
}
