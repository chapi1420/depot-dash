// Canvas renderer. Keeps its own "visual" copy of the game state and replays the engine's events
// as a timed animation, so the rules can resolve instantly while the player watches it happen.

import { DIRS, SEATS, cells, horizontal } from "./game.js";

export const COLORS = ["#e5484d", "#f76b15", "#ffc53d", "#46a758", "#12a594", "#0090ff", "#8e4ec6", "#d6409f"];

const BG = "#111317";
const LOT = "#1a1d23";
const LINE = "#262a32";
const TEXT = "#f2f2f2";
const DIM = "#7d8590";

const ease = (t) => 1 - (1 - t) ** 3;
const lerp = (a, b, t) => a + (b - a) * t;
const shade = (hex, f) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f)));
  return `rgb(${c.join(",")})`;
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.timeline = [];
    this.flash = null; // { id, until } bus to shake (blocked)
    this.hint = null;
  }

  // ---------- state ----------
  load(game) {
    this.game = game;
    this.lot = new Set(game.lot);
    this.bays = game.bays.map(() => null);
    this.next = 0;
    this.moving = new Map(); // bus id -> { x, y, w, h, alpha } in pixels, while animating
    this.walkers = []; // passengers on their way to a bus
    this.timeline = [];
    this.hint = null;
    this.resize();
  }

  get busy() {
    return this.timeline.length > 0 || this.walkers.length > 0;
  }

  // ---------- layout ----------
  resize() {
    const dpr = window.devicePixelRatio || 1;
    const { width, height } = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.W = width;
    this.H = height;
    if (!this.game) return;

    const pad = 12;
    const { w, h } = this.game;
    const queueH = height * 0.26;
    const baysH = height * 0.15;
    const lotTop = queueH + baysH + pad;
    const cell = Math.min((width - pad * 2) / w, (height - lotTop - pad) / h);
    const lotW = cell * w;
    this.L = {
      pad,
      cell,
      lot: { x: (width - lotW) / 2, y: lotTop, w: lotW, h: cell * h },
      queue: { x: pad, y: pad, w: width - pad * 2, h: queueH - pad * 1.5 },
      bays: { y: queueH + 4, h: baysH - 8 },
    };
    const n = this.game.bays.length;
    const slot = Math.min((width - pad * 2) / n, baysH * 0.75);
    this.L.slot = slot;
    this.L.baysX = (width - slot * n) / 2;
  }

  busRect(bus) {
    const { cell, lot } = this.L;
    const inset = cell * 0.08;
    const x = lot.x + bus.x * cell + inset;
    const y = lot.y + bus.y * cell + inset;
    return horizontal(bus)
      ? { x, y, w: bus.len * cell - inset * 2, h: cell - inset * 2 }
      : { x, y, w: cell - inset * 2, h: bus.len * cell - inset * 2 };
  }

  bayRect(i) {
    const { slot, baysX, bays } = this.L;
    const w = slot * 0.62;
    const h = Math.min(bays.h, slot * 1.25);
    return { x: baysX + i * slot + (slot - w) / 2, y: bays.y + (bays.h - h) / 2, w, h };
  }

  // Position of the k-th passenger from the front, along a snake that ends next to the bays.
  queueSpot(k) {
    const q = this.L.queue;
    const r = Math.max(4, Math.min(9, this.L.cell * 0.2));
    const gap = r * 2.5;
    const perRow = Math.max(4, Math.floor(q.w / gap));
    const rows = Math.max(1, Math.floor(q.h / gap));
    const row = Math.floor(k / perRow);
    const col = k % perRow;
    const x = q.x + (row % 2 === 0 ? q.w - gap / 2 - col * gap : gap / 2 + col * gap);
    const y = q.y + q.h - gap / 2 - row * gap;
    return { x, y, r, visible: row < rows, capacity: rows * perRow };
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
  // Turn engine events into a timeline of steps.
  play(events, now) {
    let t = now;
    for (const e of events) {
      if (e.type === "park") {
        const bus = this.game.byId.get(e.id);
        const from = this.busRect(bus);
        const { dx, dy } = DIRS[bus.dir];
        const lot = this.L.lot;
        // drive straight out of the lot
        const dist = dx > 0 ? lot.x + lot.w - from.x + 8 : dx < 0 ? from.x + from.w - lot.x + 8
          : dy > 0 ? lot.y + lot.h - from.y + 8 : from.y + from.h - lot.y + 8;
        const out = { ...from, x: from.x + dx * dist, y: from.y + dy * dist };
        const driveMs = Math.min(420, 120 + dist * 0.6);
        this.timeline.push({ at: t, ms: driveMs, run: (k) => this.moving.set(e.id, { ...lerpRect(from, out, ease(k)), alpha: 1 }), start: () => this.lot.delete(e.id) });
        t += driveMs;
        const bay = this.bayRect(e.bay);
        const flyMs = 260;
        this.timeline.push({
          at: t, ms: flyMs,
          run: (k) => this.moving.set(e.id, { ...lerpRect(out, bay, ease(k)), alpha: 1 }),
          end: () => {
            this.moving.delete(e.id);
            this.bays[e.bay] = { id: e.id, color: bus.color, seats: SEATS[bus.len], filled: 0 };
          },
        });
        t += flyMs;
      } else if (e.type === "board") {
        this.timeline.push({
          at: t, ms: 0,
          end: () => {
            const spot = this.queueSpot(0);
            this.walkers.push({ from: spot, bay: e.bay, color: this.game.queue[e.passenger], born: performance.now() });
            this.next++;
          },
        });
        t += 55;
      } else if (e.type === "depart") {
        const bay = this.bayRect(e.bay);
        t += 240; // let the last passenger arrive
        this.timeline.push({
          at: t, ms: 320,
          start: () => {
            this.moving.set(e.id, { ...bay, alpha: 1, color: this.bays[e.bay].color });
            this.bays[e.bay] = null;
          },
          run: (k) => this.moving.set(e.id, { ...bay, y: bay.y - ease(k) * bay.h * 1.4, alpha: 1 - k, color: this.moving.get(e.id)?.color }),
          end: () => this.moving.delete(e.id),
        });
        t += 120;
      }
    }
    return t;
  }

  shake(id, blockerId, now) {
    this.flash = { id, blocker: blockerId, until: now + 380 };
  }

  update(now) {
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
      const k = Math.min(1, (now - w.born) / 220);
      w.k = k;
      if (k >= 1 && this.bays[w.bay]) this.bays[w.bay].filled = Math.min(this.bays[w.bay].seats, this.bays[w.bay].filled + 1);
      return k < 1;
    });
    if (this.flash && now > this.flash.until) this.flash = null;
  }

  // ---------- drawing ----------
  draw(now) {
    const ctx = this.ctx;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, this.W, this.H);
    if (!this.game) return;
    this.drawQueue(ctx);
    this.drawBays(ctx);
    this.drawLot(ctx, now);
    for (const [id, m] of this.moving) {
      const bus = this.game.byId.get(id);
      ctx.globalAlpha = m.alpha ?? 1;
      this.drawBus(ctx, m, bus.color, m.h > m.w ? "up" : bus.dir, null);
      ctx.globalAlpha = 1;
    }
    for (const w of this.walkers) {
      const to = this.bayRect(w.bay);
      const x = lerp(w.from.x, to.x + to.w / 2, ease(w.k));
      const y = lerp(w.from.y, to.y + to.h * 0.6, ease(w.k));
      this.person(ctx, x, y, w.from.r, COLORS[w.color]);
    }
  }

  drawQueue(ctx) {
    const queue = this.game.queue;
    const left = queue.length - this.next;
    let last = null;
    for (let k = 0; k < left; k++) {
      const spot = this.queueSpot(k);
      if (!spot.visible) break;
      last = spot;
      this.person(ctx, spot.x, spot.y, spot.r, COLORS[queue[this.next + k]], k === 0);
    }
    const shown = last ? Math.min(left, this.queueSpot(0).capacity) : 0;
    if (left > shown) {
      ctx.fillStyle = DIM;
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(`+${left - shown}`, this.L.queue.x, this.L.queue.y + 10);
    }
  }

  person(ctx, x, y, r, color, front = false) {
    if (front) {
      ctx.strokeStyle = TEXT;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, r + 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shade(color, 0.35);
    ctx.beginPath();
    ctx.arc(x - r * 0.25, y - r * 0.3, r * 0.38, 0, Math.PI * 2);
    ctx.fill();
  }

  drawBays(ctx) {
    for (let i = 0; i < this.bays.length; i++) {
      const r = this.bayRect(i);
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      roundRect(ctx, r.x - 4, r.y - 4, r.w + 8, r.h + 8, 8);
      ctx.stroke();
      ctx.setLineDash([]);
      const b = this.bays[i];
      if (!b) continue;
      this.drawBus(ctx, r, b.color, "up", `${b.seats - b.filled}`);
    }
  }

  drawLot(ctx, now) {
    const { lot, cell } = this.L;
    ctx.fillStyle = LOT;
    roundRect(ctx, lot.x - 6, lot.y - 6, lot.w + 12, lot.h + 12, 12);
    ctx.fill();
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    for (let x = 1; x < this.game.w; x++) {
      ctx.beginPath();
      ctx.moveTo(lot.x + x * cell, lot.y);
      ctx.lineTo(lot.x + x * cell, lot.y + lot.h);
      ctx.stroke();
    }
    for (let y = 1; y < this.game.h; y++) {
      ctx.beginPath();
      ctx.moveTo(lot.x, lot.y + y * cell);
      ctx.lineTo(lot.x + lot.w, lot.y + y * cell);
      ctx.stroke();
    }
    for (const id of this.lot) {
      const bus = this.game.byId.get(id);
      let r = this.busRect(bus);
      if (this.flash?.id === id) {
        const k = (this.flash.until - now) / 380;
        r = { ...r, x: r.x + Math.sin(now / 18) * 4 * k };
      }
      const outline = this.flash?.blocker === id ? "#ff5d5d" : this.hint === id ? TEXT : null;
      this.drawBus(ctx, r, bus.color, bus.dir, String(SEATS[bus.len]), outline, now);
    }
  }

  drawBus(ctx, r, colorIndex, dir, label, outline = null, now = 0) {
    const color = COLORS[colorIndex];
    const rad = Math.min(r.w, r.h) * 0.22;
    ctx.fillStyle = shade(color, -0.35);
    roundRect(ctx, r.x, r.y + 2, r.w, r.h, rad);
    ctx.fill();
    ctx.fillStyle = color;
    roundRect(ctx, r.x, r.y, r.w, r.h, rad);
    ctx.fill();

    // windows along both long sides
    const horiz = r.w > r.h;
    const long = horiz ? r.w : r.h;
    const short = horiz ? r.h : r.w;
    const n = Math.max(2, Math.round(long / (short * 0.55)));
    ctx.fillStyle = shade(color, 0.55);
    for (let k = 0; k < n; k++) {
      const a = (k + 0.5) / n;
      const size = short * 0.13;
      for (const side of [0.16, 0.84]) {
        const cx = horiz ? r.x + a * r.w : r.x + side * r.w;
        const cy = horiz ? r.y + side * r.h : r.y + a * r.h;
        ctx.fillRect(cx - size / 2, cy - size / 2, size, size);
      }
    }

    // direction chevron near the front
    const { dx, dy } = DIRS[dir];
    const cx = r.x + r.w / 2 + dx * (r.w / 2 - short * 0.38);
    const cy = r.y + r.h / 2 + dy * (r.h / 2 - short * 0.38);
    const s = short * 0.17;
    ctx.strokeStyle = shade(color, -0.55);
    ctx.lineWidth = Math.max(2, short * 0.09);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx - dx * s - dy * s, cy - dy * s - dx * s);
    ctx.lineTo(cx + dx * s, cy + dy * s);
    ctx.lineTo(cx - dx * s + dy * s, cy - dy * s + dx * s);
    ctx.stroke();

    if (label) {
      ctx.fillStyle = shade(color, -0.6);
      ctx.font = `700 ${Math.max(10, short * 0.32)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, r.x + r.w / 2 - dx * short * 0.2, r.y + r.h / 2 - dy * short * 0.2);
    }
    if (outline) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = outline === TEXT ? 0.55 + 0.45 * Math.sin(now / 160) : 1;
      roundRect(ctx, r.x - 3, r.y - 3, r.w + 6, r.h + 6, rad + 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

function lerpRect(a, b, t) {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t) };
}
