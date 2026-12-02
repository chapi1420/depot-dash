// Small synthesized sound effects (Web Audio). No audio files to download or license.

let ctx = null;
let master = null;
let muted = false;

export function setMuted(value) {
  muted = value;
  if (master) master.gain.value = muted ? 0 : 0.5;
}

// Browsers only allow audio after a user gesture
export function unlock() {
  if (ctx) {
    if (ctx.state === "suspended") ctx.resume();
    return;
  }
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  ctx = new Ctx();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
}

function tone({ freq, to = freq, dur = 0.12, type = "sine", vol = 0.3, delay = 0 }) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function noise({ dur = 0.25, vol = 0.15, from = 1800, to = 300, delay = 0 }) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + dur);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter).connect(gain).connect(master);
  src.start(t);
}

export const sfx = {
  tap: () => tone({ freq: 520, to: 680, dur: 0.07, type: "triangle", vol: 0.25 }),
  drive: () => noise({ dur: 0.35, vol: 0.12, from: 900, to: 2400 }),
  blocked: () => {
    tone({ freq: 180, to: 120, dur: 0.12, type: "square", vol: 0.12 });
    tone({ freq: 150, to: 100, dur: 0.12, type: "square", vol: 0.1, delay: 0.09 });
  },
  park: () => tone({ freq: 330, to: 440, dur: 0.1, type: "triangle", vol: 0.25 }),
  // pitch climbs as a bus fills up
  board: (fill) => tone({ freq: 600 + fill * 500, dur: 0.06, type: "sine", vol: 0.18 }),
  depart: () => {
    tone({ freq: 392, dur: 0.12, type: "square", vol: 0.08 });
    tone({ freq: 523, dur: 0.18, type: "square", vol: 0.08, delay: 0.1 });
    noise({ dur: 0.4, vol: 0.08, from: 600, to: 2000, delay: 0.05 });
  },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, dur: 0.22, type: "triangle", vol: 0.25, delay: i * 0.11 })),
  lose: () => [392, 330, 262].forEach((f, i) => tone({ freq: f, to: f * 0.97, dur: 0.28, type: "sawtooth", vol: 0.1, delay: i * 0.16 })),
  button: () => tone({ freq: 700, dur: 0.05, type: "triangle", vol: 0.15 }),
};
