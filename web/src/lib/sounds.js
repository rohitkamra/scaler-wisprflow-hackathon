// Small synthesized sounds: soft "thinking" chime and the check-in ringtone.
let ctx;
const getCtx = () => (ctx ||= new (window.AudioContext || window.webkitAudioContext)());

function tone(c, freq, start, dur, vol = 0.08) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(vol, start + 0.02);
  g.gain.setValueAtTime(vol, start + dur - 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(c.destination);
  o.start(start);
  o.stop(start + dur + 0.02);
}

export function unlockSounds() {
  try { const c = getCtx(); if (c.state === 'suspended') c.resume(); } catch {}
}

export function chime() {
  try {
    const c = getCtx();
    if (c.state === 'suspended') c.resume();
    const t = c.currentTime;
    tone(c, 523, t, 0.25, 0.06);
    tone(c, 784, t + 0.12, 0.35, 0.05);
  } catch {}
}

export class Ringer {
  start() {
    this.stop();
    const ring = () => {
      try {
        const c = getCtx();
        if (c.state === 'suspended') c.resume();
        const t = c.currentTime;
        for (const off of [0, 0.5]) { tone(c, 440, t + off, 0.4, 0.18); tone(c, 480, t + off, 0.4, 0.18); }
      } catch {}
      try { navigator.vibrate?.([600, 300, 600]); } catch {}
    };
    ring();
    this.iv = setInterval(ring, 2500);
  }
  stop() {
    clearInterval(this.iv);
    try { navigator.vibrate?.(0); } catch {}
  }
}
