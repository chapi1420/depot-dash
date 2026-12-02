// Level generator. Every level is built backwards from a winning plan, so it is always solvable:
//   1. place buses so that there is an order in which all of them can leave the lot;
//   2. "play" the level with a planner and write down the passenger queue that plan needs.

import { Game, SEATS, cells, exitOrder, occupancy, blocker } from "./game.js";

export const PALETTE = 8; // number of distinct bus colours

// Small, fast, seedable random numbers (mulberry32)
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (r, list) => list[Math.floor(r() * list.length)];
function shuffle(r, list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// Difficulty grows with the level number and levels off around level 40.
export function settings(n) {
  const t = Math.min(1, (n - 1) / 39);
  const lerp = (a, b) => a + (b - a) * t;
  return {
    w: Math.round(lerp(6, 9)),
    h: Math.round(lerp(7, 11)),
    colors: Math.round(lerp(3, 7)),
    bays: n < 36 ? 5 : 4,
    density: lerp(0.45, 0.72), // share of the lot covered by buses
    lengths: n < 6 ? [2, 3] : n < 15 ? [2, 3, 3] : [2, 3, 3, 4],
    chunk: lerp(1, 0.45), // how much of a bus fills in one go (1 = whole bus at once)
    eager: lerp(0.2, 0.55), // how often the plan parks buses before boarding (more = more colours mixed)
  };
}

function placeBuses(r, s) {
  const { w, h } = s;
  const buses = [];
  const target = Math.floor(w * h * s.density);
  let covered = 0;
  for (let tries = 0; tries < 4000 && covered < target; tries++) {
    const len = pick(r, s.lengths);
    const horiz = r() < 0.5;
    const bus = {
      id: buses.length,
      x: Math.floor(r() * (horiz ? w - len + 1 : w)),
      y: Math.floor(r() * (horiz ? h : h - len + 1)),
      len,
      dir: horiz ? pick(r, ["left", "right"]) : pick(r, ["up", "down"]),
      color: 0,
    };
    const grid = occupancy(buses, w, h);
    if (cells(bus).some(([x, y]) => grid[y * w + x] !== -1)) continue;
    // Never create a set of buses that block each other in a loop
    if (exitOrder([...buses, bus], w, h) === null) continue;
    buses.push(bus);
    covered += len;
  }
  return buses;
}

function paint(r, buses, colors) {
  // Every colour gets at least one bus; the rest are random
  const palette = shuffle(r, [...Array(PALETTE).keys()]).slice(0, colors);
  shuffle(r, buses.map((b) => b.id)).forEach((id, k) => {
    buses[id].color = k < colors ? palette[k] : pick(r, palette);
  });
}

// Play a winning game and record the queue it needs.
function planQueue(r, level, s) {
  const { w, h } = level;
  const lot = new Map(level.buses.map((b) => [b.id, b]));
  const bays = []; // { color, left }
  const queue = [];

  while (lot.size || bays.length) {
    const grid = occupancy([...lot.values()], w, h);
    // Buses that can leave now, and whose colour isn't already parked (keeps the plan unambiguous)
    const parked = new Set(bays.map((b) => b.color));
    const ready = [...lot.values()].filter((b) => blocker(b, grid, w, h) === null && !parked.has(b.color));
    const canPark = bays.length < level.bays && ready.length > 0;

    if (canPark && (bays.length === 0 || r() < s.eager)) {
      const bus = pick(r, ready);
      lot.delete(bus.id);
      bays.push({ color: bus.color, left: SEATS[bus.len] });
      continue;
    }

    // Otherwise some passengers board one of the parked buses
    const bay = pick(r, bays);
    const most = Math.max(1, Math.round(bay.left * s.chunk));
    const n = Math.min(bay.left, 1 + Math.floor(r() * most));
    for (let k = 0; k < n; k++) queue.push(bay.color);
    bay.left -= n;
    if (bay.left === 0) bays.splice(bays.indexOf(bay), 1);
  }
  return queue;
}

function build(n, s, r) {
  let buses = [];
  // Small lots occasionally come out too sparse; try again with the same random stream
  for (let attempt = 0; attempt < 20 && buses.length < s.colors + 2; attempt++) buses = placeBuses(r, s);
  paint(r, buses, s.colors);
  const level = { n, w: s.w, h: s.h, bays: s.bays, buses, queue: [] };
  level.queue = planQueue(r, level, s);
  return level;
}

// How often a player who taps random free buses wins. A cheap, repeatable difficulty measure.
export function randomWinRate(level, playouts = 60, seed = 1) {
  const r = rng(seed);
  let wins = 0;
  for (let k = 0; k < playouts; k++) {
    const game = new Game(level);
    while (game.status === "playing") {
      const free = [...game.lot].filter((id) => game.canLeave(id));
      if (!free.length) break;
      game.tap(pick(r, free));
    }
    if (game.status === "won") wins++;
  }
  return wins / playouts;
}

// Target share of random players who should win: generous early, tough by level 40.
export function targetWinRate(n) {
  const t = Math.min(1, (n - 1) / 39);
  return 0.95 - 0.85 * t;
}

// Build a few candidates and keep the one whose difficulty is closest to the target curve.
export function generate(n, candidates = 6) {
  const s = settings(n);
  const r = rng(n * 7919 + 17);
  const target = targetWinRate(n);
  let best = null;
  for (let k = 0; k < candidates; k++) {
    const level = build(n, s, r);
    level.winRate = randomWinRate(level);
    if (!best || Math.abs(level.winRate - target) < Math.abs(best.winRate - target)) best = level;
  }
  return best;
}
