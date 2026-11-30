// Thin fetch wrapper. Network failures throw {offline:true}; HTTP errors throw {status}.
async function req(method, url, body, { signal, timeout } = {}) {
  let sig = signal;
  if (timeout) sig = sig && AbortSignal.any ? AbortSignal.any([sig, AbortSignal.timeout(timeout)]) : sig || AbortSignal.timeout(timeout);
  let r;
  try {
    r = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: sig,
    });
  } catch (e) {
    const err = new Error('network');
    err.offline = true;
    throw err;
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(j.error || `HTTP ${r.status}`);
    err.status = r.status;
    throw err;
  }
  return j;
}

export const api = {
  config: () => req('GET', '/api/config', undefined, { timeout: 6000 }),
  getSetup: () => req('GET', '/api/setup'),
  saveSetup: (s) => req('POST', '/api/setup', s, { timeout: 20000 }),
  offlineClip: () => req('GET', '/api/offline-clip', undefined, { timeout: 8000 }),
  start: (b, o) => req('POST', '/api/dialog/start', b, o),
  turn: (b, o) => req('POST', '/api/dialog/turn', b, o),
  async stt(blob, signal) {
    let r;
    try {
      r = await fetch('/api/stt', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: blob, signal });
    } catch {
      const err = new Error('network');
      err.offline = true;
      throw err;
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const err = new Error(j.error || 'stt failed'); err.status = r.status; throw err; }
    return j;
  },
  alerts: () => req('GET', '/api/alerts'),
  familyState: (since = 0) => req('GET', `/api/family/state?since=${since}`, undefined, { timeout: 8000 }),
  checkins: () => req('GET', '/api/checkins'),
  checkinNow: () => req('POST', '/api/checkin/now', {}),
  pending: () => req('GET', '/api/checkin/pending', undefined, { timeout: 4000 }),
  answer: (id) => req('POST', `/api/checkin/${id}/answer`, {}),
  noAnswer: (id) => req('POST', `/api/checkin/${id}/no-answer`, {}),
  offlineAlerts: (items) => req('POST', '/api/alerts/offline', { items }),
  reset: () => req('POST', '/api/reset', {}),
};
