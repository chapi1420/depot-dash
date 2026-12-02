// Canvas renderer. Keeps its own "visual" copy of the game state and replays the engine's events
// as a timed animation, so the rules resolve instantly while the player watches it happen.
// Buses and people are drawn once into cached sprites (pseudo-3D, shaded), then stamped each frame.

import { DIRS, SEATS, cells, horizontal } from "./game.js";
import { sfx } from "./audio.js";

export const COLORS = ["#ff4d5e", "#ff9f1c", "#ffd23f", "#39c46b", "#19c3c0", "#3a86ff", "#9b5de5", "#ff5fa2"];

const PLAZA = "#e8edf3";
const TILE = "#dde4ec";
const ROAD = "#d3dbe5";
const ROAD_EDGE = "#c2ccd8";
const ASPHALT = "#3d4552";
const ASPHALT_DARK = "#343b47";
const CURB = "#cfd7e1";
const GLASS = "#bfe8ff";
const GLASS_DARK = "#26344d";
const INK = "#1f2733";

// ---------- helpers ----------
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeIn = (t) => t * t * t;
const easeOutBack = (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;

function mix(hex, f) {
  // f > 0 lighter, f < 0 darker
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f)));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function rr(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function canvasOf(w, h, dpr) {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w * dpr);
  c.height = Math.ceil(h * dpr);
  const g = c.getContext("2d");
  g.scale(dpr, dpr);
  return [c, g];
}

// ---------- sprites ----------
// A bus seen from above and slightly in front: shadow, darker body side, roof ringed by windows,
// windshield at the front, wheels, lights and a roof arrow.
function busSprite(colorIndex, dir, w, h, dpr) {
  const color = COLORS[colorIndex];
  const short = Math.min(w, h);
  const m = Math.ceil(short * 0.32);
  const [c, g] = canvasOf(w + m * 2, h + m * 2, dpr);
  g.translate(m, m);
  const d = short * 0.17; // visible height of the body side
  const rad = short * 0.26;
  const roofH = h - d;
  const { dx, dy } = DIRS[dir];

  // soft ground shadow
  g.save();
  g.filter = `blur(${Math.max(2, short * 0.08)}px)`;
  g.fillStyle = "rgba(10, 16, 28, 0.38)";
  rr(g, short * 0.06, d * 0.9, w - short * 0.12, h - d * 0.4, rad);
  g.fill();
  g.restore();

  // wheels peeking out under the body
  g.fillStyle = "#1b1f27";
  const wl = short * 0.26;
  const ww = short * 0.12;
  const wheel = (x, y, ww2, wh2) => {
    rr(g, x, y, ww2, wh2, Math.min(ww2, wh2) * 0.4);
    g.fill();
  };
  if (horizontal({ dir })) {
    for (const fx of [0.16, 0.84]) {
      wheel(w * fx - wl / 2, -ww * 0.45, wl, ww);
      wheel(w * fx - wl / 2, h - ww * 0.6, wl, ww);
    }
  } else {
    for (const fy of [0.18, 0.82]) {
      wheel(-ww * 0.45, h * fy - wl / 2, ww, wl);
      wheel(w - ww * 0.55, h * fy - wl / 2, ww, wl);
    }
  }

  // body side (the 3D part)
  g.fillStyle = mix(color, -0.32);
  rr(g, 0, 0, w, h, rad);
  g.fill();
  // lights on the visible end: headlights if it faces us, tail lights otherwise
  if (dir === "down") {
    g.fillStyle = "#fff6c9";
    for (const fx of [0.22, 0.78]) {
      g.beginPath();
      g.arc(w * fx, h - d * 0.45, d * 0.24, 0, Math.PI * 2);
      g.fill();
    }
  } else if (dir === "up") {
    g.fillStyle = "#ff5a4a";
    for (const fx of [0.2, 0.8]) {
      rr(g, w * fx - d * 0.3, h - d * 0.6, d * 0.6, d * 0.28, 2);
      g.fill();
    }
  }

  // roof
  const roof = g.createLinearGradient(0, 0, w * 0.4, roofH);
  roof.addColorStop(0, mix(color, 0.28));
  roof.addColorStop(1, color);
  g.fillStyle = roof;
  rr(g, 0, 0, w, roofH, rad);
  g.fill();

  // ring of windows around the roof, with pillars
  const inset = short * 0.09;
  const band = short * 0.13;
  g.fillStyle = GLASS;
  rr(g, inset, inset, w - inset * 2, roofH - inset * 2, rad * 0.75);
  g.fill();
  // windshield: darker glass across the front end
  g.save();
  rr(g, inset, inset, w - inset * 2, roofH - inset * 2, rad * 0.75);
  g.clip();
  g.fillStyle = GLASS_DARK;
  const fw = band * 1.9;
  if (dir === "right") g.fillRect(w - inset - fw, 0, fw, roofH);
  if (dir === "left") g.fillRect(inset - 1, 0, fw, roofH);
  if (dir === "down") g.fillRect(0, roofH - inset - fw, w, fw);
  if (dir === "up") g.fillRect(0, inset - 1, w, fw);
  g.restore();
  // inner roof panel
  const px = inset + band;
  const pw = w - px * 2;
  const ph = roofH - px * 2;
  const panel = g.createLinearGradient(0, px, 0, px + ph);
  panel.addColorStop(0, mix(color, 0.16));
  panel.addColorStop(1, mix(color, -0.04));
  g.fillStyle = panel;
  rr(g, px, px, pw, ph, rad * 0.5);
  g.fill();
  // window pillars
  g.strokeStyle = mix(color, -0.12);
  g.lineWidth = Math.max(1.2, short * 0.035);
  const long = horizontal({ dir }) ? w : roofH;
  const n = Math.max(2, Math.round(long / (short * 0.42)));
  for (let k = 1; k < n; k++) {
    const t = k / n;
    g.beginPath();
    if (horizontal({ dir })) {
      g.moveTo(t * w, inset);
      g.lineTo(t * w, px);
      g.moveTo(t * w, roofH - px);
      g.lineTo(t * w, roofH - inset);
    } else {
      g.moveTo(inset, t * roofH);
      g.lineTo(px, t * roofH);
      g.moveTo(w - px, t * roofH);
      g.lineTo(w - inset, t * roofH);
    }
    g.stroke();
  }
  // glare on the glass
  g.fillStyle = "rgba(255,255,255,0.35)";
  rr(g, inset + 2, inset + 1.5, (w - inset * 2) * 0.45, Math.max(1.5, short * 0.035), 2);
  g.fill();

  // roof arrow
  const cx = w / 2 + dx * short * 0.06;
  const cy = roofH / 2 + dy * short * 0.06;
  const s = short * 0.2;
  const arrow = () => {
    g.beginPath();
    g.moveTo(cx + dx * s * 1.1, cy + dy * s * 1.1);
    g.lineTo(cx - dx * s * 0.2 - dy * s, cy - dy * s * 0.2 - dx * s);
    g.lineTo(cx - dx * s * 0.2 + dy * s, cy - dy * s * 0.2 + dx * s);
    g.closePath();
  };
  g.lineJoin = "round";
  g.strokeStyle = mix(color, -0.45);
  g.lineWidth = short * 0.09;
  arrow();
  g.stroke();
  g.fillStyle = "#ffffff";
  arrow();
  g.fill();
  g.lineCap = "round";
  g.strokeStyle = "#ffffff";
  g.lineWidth = short * 0.1;
  g.beginPath();
  g.moveTo(cx - dx * s * 0.2, cy - dy * s * 0.2);
  g.lineTo(cx - dx * s * 1.05, cy - dy * s * 1.05);
  g.stroke();

  return { canvas: c, m };
}

// A person: soft shadow, rounded body and head with a highlight.
function personSprite(colorIndex, r, dpr) {
  const color = COLORS[colorIndex];
  const w = r * 2.6;
  const h = r * 3.4;
  const [c, g] = canvasOf(w, h, dpr);
  const cx = w / 2;
  const foot = h - r * 0.45;
  g.fillStyle = "rgba(20, 30, 45, 0.22)";
  g.beginPath();
  g.ellipse(cx, foot, r * 0.95, r * 0.42, 0, 0, Math.PI * 2);
  g.fill();
  const body = g.createLinearGradient(cx - r, 0, cx + r, 0);
  body.addColorStop(0, mix(color, 0.12));
  body.addColorStop(1, mix(color, -0.25));
  g.fillStyle = body;
  rr(g, cx - r * 0.82, foot - r * 1.55, r * 1.64, r * 1.6, r * 0.8);
  g.fill();
  const head = g.createRadialGradient(cx - r * 0.3, foot - r * 2.05, r * 0.1, cx, foot - r * 1.8, r * 0.9);
  head.addColorStop(0, mix(color, 0.55));
  head.addColorStop(1, mix(color, 0.05));
  g.fillStyle = head;
  g.beginPath();
  g.arc(cx, foot - r * 1.85, r * 0.72, 0, Math.PI * 2);
  g.fill();
  return { canvas: c, w, h, ax: cx, ay: foot };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.sprites = new Map();
    this.timeline = [];
    this.particles = [];
    this.flash = null;
    this.hint = null;
    this.quake = null;
  }

  // ---------- state ----------
  load(game) {
    this.game = game;
    this.lot = new Set(game.lot);
    this.bays = game.bays.map(() => null);
    this.next = 0;
    this.moving = new Map();
    this.walkers = [];
    this.timeline = [];
    this.particles = [];
    this.hint = null;
    this.quake = null;
    this.lost = null;
    this.intro = performance.now();
    this.resize();
  }

  get busy() {
    return this.timeline.length > 0 || this.walkers.length > 0;
  }

  // ---------- layout ----------
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return;
    this.dpr = dpr;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.W = width;
    this.H = height;
    this.sprites.clear();
    if (!this.game) return;

    const pad = 14;
    const { w, h } = this.game;
    const queueH = height * 0.27;
    const stationH = height * 0.17;
    const curb = 7;
    const lotTop = queueH + stationH + curb + 6;
    const cell = Math.min((width - pad * 2 - curb * 2) / w, (height - lotTop - pad - curb) / h);
    const lotW = cell * w;
    const n = this.game.bays.length;
    const slot = Math.min((width - pad * 2) / n, stationH * 0.62);
    this.L = {
      pad, cell, curb,
      lot: { x: (width - lotW) / 2, y: lotTop, w: lotW, h: cell * h },
      queue: { x: pad + 4, y: pad, w: width - pad * 2 - 8, h: queueH - pad - 6 },
      station: { y: queueH, h: stationH },
      slot,
      baysX: (width - slot * n) / 2,
      r: clamp(cell * 0.17, 5, 9.5),
    };
  }

  busRect(bus) {
    const { cell, lot } = this.L;
    const inset = cell * 0.07;
    const x = lot.x + bus.x * cell + inset;
    const y = lot.y + bus.y * cell + inset;
    return horizontal(bus)
      ? { x, y, w: bus.len * cell - inset * 2, h: cell - inset * 2 }
      : { x, y, w: cell - inset * 2, h: bus.len * cell - inset * 2 };
  }

  bayRect(i) {
    const { slot, baysX, station } = this.L;
    const w = slot * 0.66;
    const h = station.h * 0.7;
    return { x: baysX + i * slot + (slot - w) / 2, y: station.y + station.h * 0.24, w, h };
  }

  // Passenger k places back from the front, along a winding road that ends at the station.
  queueSpot(k) {
    const q = this.L.queue;
    const r = this.L.r;
    const gap = r * 2.05;
    const rowGap = r * 3.3;
    const turn = rowGap * 0.5;
    const perRow = Math.max(4, Math.floor((q.w - turn * 2) / gap));
    const rows = Math.max(1, Math.floor((q.h - r) / rowGap));
    const row = Math.floor(k / perRow);
    const col = k % perRow;
    const left = q.x + turn + (q.w - turn * 2 - (perRow - 1) * gap) / 2;
    const x = row % 2 === 0 ? left + (perRow - 1 - col) * gap : left + col * gap;
    const y = q.y + q.h - r * 0.4 - row * rowGap;
    return { x, y, r, visible: row < rows, capacity: rows * perRow, row };
  }

  sprite(key, make) {
    let s = this.sprites.get(key);
    if (!s) {
      s = make();
      this.sprites.set(key, s);
    }
    return s;
  }

  // ---------- input ----------
  busAt(px, py) {
    const { cell, lot } = this.L;
    const gx = Math.floor((px - lot.x) / cell);
    const gy = Math.floor((py - lot.y) / cell);
    if (gx < 0 || gy < 0 || gx >= this.game.w || gy >= this.game.h) return null;
    for (const id of this.lot) {
      if (cells(this.game.byId.get(id)).some(([x, y]) => x === gx && y === gy)) return id;
    }
    return null;
  }

  // ---------- animation ----------
  play(events, now) {
    let t = now;
    for (const e of events) {
      if (e.type === "park") t = this.playPark(e, t);
      else if (e.type === "board") {
        this.timeline.push({
          at: t, ms: 0,
          end: () => {
            this.walkers.push({ from: this.queueSpot(0), bay: e.bay, color: this.game.queue[e.passenger], born: performance.now() });
            this.next++;
          },
        });
        t += 60;
      } else if (e.type === "depart") t = this.playDepart(e, t);
    }
    return t;
  }

  playPark(e, t) {
    const bus = this.game.byId.get(e.id);
    const from = this.busRect(bus);
    const { dx, dy } = DIRS[bus.dir];
    const lot = this.L.lot;
    const dist = dx > 0 ? lot.x + lot.w - from.x + 12 : dx < 0 ? from.x + from.w - lot.x + 12
      : dy > 0 ? lot.y + lot.h - from.y + 12 : from.y + from.h - lot.y + 12;
    // 1. anticipation squash
    this.timeline.push({
      at: t, ms: 90,
      start: () => {
        this.lot.delete(e.id);
        sfx.tap();
      },
      run: (k) => this.moving.set(e.id, { rect: from, dir: bus.dir, len: bus.len, squash: Math.sin(k * Math.PI) * 0.1 }),
    });
    t += 90;
    // 2. drive out of the lot, stretching a little
    const driveMs = clamp(140 + dist * 0.55, 200, 460);
    this.timeline.push({
      at: t, ms: driveMs,
      start: () => {
        sfx.drive();
        this.puff(from.x + from.w / 2 - dx * from.w / 2, from.y + from.h / 2 - dy * from.h / 2, 6);
      },
      run: (k) => {
        const p = easeIn(k) * dist;
        this.moving.set(e.id, { rect: { ...from, x: from.x + dx * p, y: from.y + dy * p }, dir: bus.dir, len: bus.len, stretch: 0.08 * k });
      },
      end: () => this.moving.delete(e.id),
    });
    t += driveMs * 0.75;
    // 3. pull into the bay from below, with a bounce
    const bay = this.bayRect(e.bay);
    this.timeline.push({
      at: t, ms: 380,
      run: (k) => this.moving.set(e.id, {
        rect: { ...bay, y: bay.y + (1 - easeOutBack(k)) * bay.h * 0.9 },
        dir: "up", len: bus.len, alpha: clamp(k * 3, 0, 1), bay: true,
      }),
      end: () => {
        this.moving.delete(e.id);
        this.bays[e.bay] = { id: e.id, color: bus.color, seats: SEATS[bus.len], filled: 0, bump: performance.now() };
        sfx.park();
      },
    });
    return t + 380;
  }

  playDepart(e, t) {
    t += 260; // let the last passenger land
    const bay = this.bayRect(e.bay);
    this.timeline.push({
      at: t, ms: 420,
      start: () => {
        const b = this.bays[e.bay];
        this.leaving = this.leaving || new Map();
        this.leaving.set(e.id, b.color);
        this.bays[e.bay] = null;
        sfx.depart();
        this.puff(bay.x + bay.w / 2, bay.y + bay.h, 8);
        this.confetti(bay.x + bay.w / 2, bay.y + bay.h * 0.3, 14, [b.color]);
      },
      run: (k) => this.moving.set(e.id, {
        rect: { ...bay, y: bay.y - easeIn(k) * (bay.y + bay.h + 20) },
        dir: "up", len: 2, alpha: 1 - clamp((k - 0.6) / 0.4, 0, 1), bay: true, colorOverride: this.leaving.get(e.id),
      }),
      end: () => this.moving.delete(e.id),
    });
    return t + 140;
  }

  shake(id, blockerId, now) {
    this.flash = { id, blocker: blockerId, at: now, until: now + 420 };
  }

  celebrate() {
    const colors = [...new Set(this.game.level.buses.map((b) => b.color))];
    for (let k = 0; k < 4; k++) this.confetti(this.W * (0.15 + k * 0.23), this.H * 0.35, 30, colors);
  }

  deadlock(now) {
    this.quake = { at: now, until: now + 500 };
    this.lost = now;
  }

  puff(x, y, n) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const v = 20 + Math.random() * 40;
      this.particles.push({ kind: "puff", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 15, life: 0, max: 0.45 + Math.random() * 0.25, size: 4 + Math.random() * 5 });
    }
  }

  confetti(x, y, n, colors) {
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const v = 160 + Math.random() * 260;
      this.particles.push({
        kind: "confetti", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: 0, max: 1.1 + Math.random() * 0.7, size: 4 + Math.random() * 4,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
        color: COLORS[colors[Math.floor(Math.random() * colors.length)]],
      });
    }
  }

  update(now) {
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    for (const step of [...this.timeline]) {
      if (now < step.at) continue;
      if (!step.started) {
        step.started = true;
        step.start?.();
      }
      const k = step.ms ? Math.min(1, (now - step.at) / step.ms) : 1;
      step.run?.(k);
      if (k >= 1) {
        step.end?.();
        this.timeline.splice(this.timeline.indexOf(step), 1);
      }
    }
    this.walkers = this.walkers.filter((w) => {
      w.k = Math.min(1, (now - w.born) / 260);
      if (w.k >= 1) {
        const b = this.bays[w.bay];
        if (b) {
          b.filled = Math.min(b.seats, b.filled + 1);
          b.bump = now;
          sfx.board(b.filled / b.seats);
        }
        return false;
      }
      return true;
    });
    for (const p of this.particles) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === "confetti") {
        p.vy += 520 * dt;
        p.vx *= 0.985;
        p.rot += p.vr * dt;
      } else {
        p.vx *= 0.92;
        p.vy *= 0.92;
      }
    }
    this.particles = this.particles.filter((p) => p.life < p.max);
    if (this.flash && now > this.flash.until) this.flash = null;
  }

  // ---------- drawing ----------
  draw(now) {
    const ctx = this.ctx;
    if (!this.W) return;
    ctx.save();
    if (this.quake && now < this.quake.until) {
      const k = (this.quake.until - now) / 500;
      ctx.translate(Math.sin(now / 22) * 7 * k, Math.cos(now / 31) * 4 * k);
    }
    this.drawPlaza(ctx);
    if (this.game) {
      this.drawQueue(ctx, now);
      this.drawStation(ctx, now);
      this.drawLot(ctx, now);
      this.drawMoving(ctx);
      this.drawWalkers(ctx);
      this.drawHint(ctx, now);
    }
    this.drawParticles(ctx);
    ctx.restore();
    if (this.lost) {
      const k = clamp((now - this.lost) / 400, 0, 1);
      const g = ctx.createRadialGradient(this.W / 2, this.H / 2, this.H * 0.25, this.W / 2, this.H / 2, this.H * 0.75);
      g.addColorStop(0, "rgba(255,60,60,0)");
      g.addColorStop(1, `rgba(220,40,50,${0.28 * k})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.W, this.H);
    }
  }

  drawPlaza(ctx) {
    ctx.fillStyle = PLAZA;
    ctx.fillRect(-20, -20, this.W + 40, this.H + 40);
    if (!this.L) return;
    ctx.strokeStyle = TILE;
    ctx.lineWidth = 1;
    const size = 30;
    const bottom = this.L.station.y;
    for (let y = size; y < bottom; y += size) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(this.W, y);
      ctx.stroke();
    }
    for (let x = size / 2; x < this.W; x += size) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, bottom);
      ctx.stroke();
    }
  }

  drawQueue(ctx, now) {
    const queue = this.game.queue;
    const left = queue.length - this.next;
    const spots = [];
    for (let k = 0; k < left; k++) {
      const s = this.queueSpot(k);
      if (!s.visible) break;
      spots.push(s);
    }
    // the road under the crowd, plus a walkway down to the station
    const all = [];
    const cap = this.queueSpot(0).capacity;
    for (let k = 0; k < cap; k++) all.push(this.queueSpot(k));
    const r = this.L.r;
    const front = this.queueSpot(0);
    const road = (width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(front.x, this.L.station.y + 6);
      ctx.lineTo(front.x, front.y);
      for (const s of all) ctx.lineTo(s.x, s.y);
      ctx.stroke();
    };
    road(r * 2.75, ROAD_EDGE);
    road(r * 2.3, ROAD);

    // people, back rows first so nearer ones overlap them
    for (let k = spots.length - 1; k >= 0; k--) {
      const s = spots[k];
      const color = queue[this.next + k];
      const sp = this.sprite(`p|${color}|${r}`, () => personSprite(color, r, this.dpr));
      let bob = Math.sin(now / 280 + k * 0.9) * r * 0.08;
      let sx = 0;
      if (k === 0) {
        bob -= Math.abs(Math.sin(now / 200)) * r * 0.35;
        if (this.lost) sx = Math.sin(now / 40) * r * 0.25;
      }
      ctx.drawImage(sp.canvas, s.x - sp.ax + sx, s.y - sp.ay + bob, sp.w, sp.h);
    }
    if (spots.length) {
      // a ring marking who's next
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(front.x, front.y, r * 1.25, r * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    const hidden = left - spots.length;
    if (hidden > 0) {
      const last = spots[spots.length - 1];
      this.pill(ctx, last.x + (last.row % 2 ? 1 : -1) * r * 3.2, last.y - r * 1.2, `+${hidden}`, INK, "#ffffff", 12);
    }
  }

  drawStation(ctx, now) {
    const { station } = this.L;
    const top = station.y;
    // platform
    ctx.fillStyle = "#f6f8fb";
    rr(ctx, 8, top - 2, this.W - 16, station.h * 0.2, 8);
    ctx.fill();
    ctx.fillStyle = "#ffd23f";
    ctx.fillRect(12, top + station.h * 0.2 - 6, this.W - 24, 3);
    // bus-stop signs
    for (const x of [18, this.W - 18]) {
      ctx.fillStyle = "#8a96a8";
      ctx.fillRect(x - 1.5, top - 2, 3, station.h * 0.18);
      ctx.fillStyle = "#3a86ff";
      rr(ctx, x - 9, top - 14, 18, 16, 4);
      ctx.fill();
      ctx.fillStyle = "#fff";
      rr(ctx, x - 6, top - 11, 12, 7, 2);
      ctx.fill();
      ctx.fillRect(x - 5, top - 3, 3, 2);
      ctx.fillRect(x + 2, top - 3, 3, 2);
    }
    // parking bays
    ctx.fillStyle = "#d6dde6";
    rr(ctx, 8, top + station.h * 0.2, this.W - 16, station.h * 0.8, 10);
    ctx.fill();
    for (let i = 0; i < this.bays.length; i++) {
      const r = this.bayRect(i);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(r.x - 6, r.y);
      ctx.lineTo(r.x - 6, r.y + r.h + 4);
      ctx.moveTo(r.x + r.w + 6, r.y);
      ctx.lineTo(r.x + r.w + 6, r.y + r.h + 4);
      ctx.stroke();
      const b = this.bays[i];
      if (!b) continue;
      const age = (now - b.bump) / 170;
      const pop = age < 1 ? 1 + Math.sin(age * Math.PI) * 0.07 : 1;
      this.drawBus(ctx, r, b.color, "up", 2, { scale: pop, bay: true });
      // seats left
      const left = b.seats - b.filled;
      this.badge(ctx, r.x + r.w / 2, r.y + r.h * 0.5, String(left), b.color, pop);
    }
  }

  drawLot(ctx, now) {
    const { lot, curb, cell } = this.L;
    // curb, asphalt, subtle bay markings
    ctx.fillStyle = CURB;
    rr(ctx, lot.x - curb, lot.y - curb, lot.w + curb * 2, lot.h + curb * 2, 18);
    ctx.fill();
    const asphalt = ctx.createLinearGradient(0, lot.y, 0, lot.y + lot.h);
    asphalt.addColorStop(0, ASPHALT);
    asphalt.addColorStop(1, ASPHALT_DARK);
    ctx.fillStyle = asphalt;
    rr(ctx, lot.x, lot.y, lot.w, lot.h, 13);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.lineWidth = 1;
    ctx.setLineDash([cell * 0.18, cell * 0.14]);
    for (let x = 1; x < this.game.w; x++) {
      ctx.beginPath();
      ctx.moveTo(lot.x + x * cell, lot.y + 6);
      ctx.lineTo(lot.x + x * cell, lot.y + lot.h - 6);
      ctx.stroke();
    }
    for (let y = 1; y < this.game.h; y++) {
      ctx.beginPath();
      ctx.moveTo(lot.x + 6, lot.y + y * cell);
      ctx.lineTo(lot.x + lot.w - 6, lot.y + y * cell);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // buses, top rows first so lower ones overlap their shadows; a short drop-in when a level starts
    const intro = clamp((now - this.intro) / 450, 0, 1);
    const ids = [...this.lot].sort((a, b) => this.game.byId.get(a).y - this.game.byId.get(b).y);
    for (const id of ids) {
      const bus = this.game.byId.get(id);
      let r = this.busRect(bus);
      const delay = clamp(intro * 1.6 - (bus.y / this.game.h) * 0.6, 0, 1);
      if (delay < 1) r = { ...r, y: r.y - (1 - easeOutBack(delay)) * cell * 0.6 };
      let opts = { alpha: clamp(delay * 2, 0, 1) };
      if (this.flash?.id === id) {
        const k = (now - this.flash.at) / 420;
        const { dx, dy } = DIRS[bus.dir];
        const nudge = Math.sin(Math.min(1, k * 2.2) * Math.PI) * cell * 0.12;
        r = { ...r, x: r.x + dx * nudge, y: r.y + dy * nudge };
      }
      if (this.flash?.blocker === id) opts.outline = "#ff3b4e";
      if (this.hint === id) opts.glow = 0.5 + 0.5 * Math.sin(now / 150);
      this.drawBus(ctx, r, bus.color, bus.dir, bus.len, opts);
      if (!opts.outline) this.seatTag(ctx, r, bus, SEATS[bus.len]);
    }
  }

  drawMoving(ctx) {
    for (const [id, m] of this.moving) {
      const bus = this.game.byId.get(id);
      this.drawBus(ctx, m.rect, m.colorOverride ?? bus.color, m.dir, m.len, {
        alpha: m.alpha ?? 1, squash: m.squash, stretch: m.stretch, bay: m.bay,
      });
    }
  }

  drawWalkers(ctx) {
    const r = this.L.r;
    for (const w of this.walkers) {
      const to = this.bayRect(w.bay);
      const k = easeOut(w.k);
      const x = lerp(w.from.x, to.x + to.w / 2, k);
      const y = lerp(w.from.y, to.y + to.h * 0.55, k) - Math.sin(w.k * Math.PI) * r * 3;
      const sp = this.sprite(`p|${w.color}|${r}`, () => personSprite(w.color, r, this.dpr));
      const s = 1 - w.k * 0.35;
      ctx.drawImage(sp.canvas, x - sp.ax * s, y - sp.ay * s, sp.w * s, sp.h * s);
    }
  }

  drawHint(ctx, now) {
    if (this.hint === null || !this.lot.has(this.hint)) return;
    const r = this.busRect(this.game.byId.get(this.hint));
    const x = r.x + r.w / 2;
    const y = r.y - 10 - Math.abs(Math.sin(now / 220)) * 10;
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(0,0,0,0.3)";
    ctx.shadowBlur = 8;
    rr(ctx, x - 24, y - 30, 48, 22, 11);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 7, y - 9);
    ctx.lineTo(x + 7, y - 9);
    ctx.lineTo(x, y - 1);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = INK;
    ctx.font = "700 13px Fredoka, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("TAP", x, y - 19);
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      const k = p.life / p.max;
      if (p.kind === "puff") {
        ctx.fillStyle = `rgba(230,235,242,${0.8 * (1 - k)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 + k * 1.5), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.save();
        ctx.globalAlpha = 1 - clamp((k - 0.7) / 0.3, 0, 1);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
        ctx.restore();
      }
    }
  }

  // ---------- pieces ----------
  drawBus(ctx, r, colorIndex, dir, len, opts = {}) {
    const w = Math.round(r.w);
    const h = Math.round(r.h);
    if (w < 2 || h < 2) return;
    const sp = this.sprite(`b|${colorIndex}|${dir}|${w}x${h}`, () => busSprite(colorIndex, dir, w, h, this.dpr));
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    let sx = opts.scale ?? 1;
    let sy = opts.scale ?? 1;
    const horiz = dir === "left" || dir === "right";
    if (opts.squash) {
      if (horiz) { sx -= opts.squash; sy += opts.squash * 0.6; } else { sy -= opts.squash; sx += opts.squash * 0.6; }
    }
    if (opts.stretch) {
      if (horiz) sx += opts.stretch; else sy += opts.stretch;
    }
    ctx.save();
    ctx.globalAlpha = opts.alpha ?? 1;
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);
    if (opts.glow) {
      ctx.shadowColor = `rgba(255,255,255,${0.6 + 0.4 * opts.glow})`;
      ctx.shadowBlur = 14 + 10 * opts.glow;
    }
    ctx.drawImage(sp.canvas, -w / 2 - sp.m, -h / 2 - sp.m, w + sp.m * 2, h + sp.m * 2);
    ctx.restore();
    if (opts.outline) {
      ctx.strokeStyle = opts.outline;
      ctx.lineWidth = 3;
      rr(ctx, r.x - 3, r.y - 3, r.w + 6, r.h + 6, Math.min(r.w, r.h) * 0.3);
      ctx.stroke();
    }
  }

  // Seats number on a parked-lot bus, near its rear
  seatTag(ctx, r, bus, seats) {
    const { dx, dy } = DIRS[bus.dir];
    const short = Math.min(r.w, r.h);
    const x = r.x + r.w / 2 - dx * (r.w / 2 - short * 0.42);
    const y = r.y + (r.h - short * 0.17) / 2 - dy * ((r.h - short * 0.17) / 2 - short * 0.42);
    this.pill(ctx, x, y, String(seats), mix(COLORS[bus.color], -0.5), "#ffffff", Math.max(9, short * 0.26));
  }

  badge(ctx, x, y, text, colorIndex, scale = 1) {
    const size = Math.max(14, this.L.slot * 0.2) * scale;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, size * 0.75, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = mix(COLORS[colorIndex], -0.3);
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = `700 ${size * 0.82}px Fredoka, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y + 1);
  }

  pill(ctx, x, y, text, fg, bg, size) {
    ctx.font = `700 ${size}px Fredoka, system-ui, sans-serif`;
    const w = ctx.measureText(text).width + size * 0.8;
    const h = size * 1.35;
    ctx.fillStyle = bg;
    rr(ctx, x - w / 2, y - h / 2, w, h, h / 2);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y + 0.5);
  }
}
