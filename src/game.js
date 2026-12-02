// Rules of Depot Dash. Pure logic: no drawing, no timers, so it can be tested and solved.
//
// A level is a parking lot (a grid) full of buses and a queue of passengers.
// Tap a bus: if nothing blocks the road in front of it, it leaves the lot and parks in a free bay.
// Passengers board from the front of the queue, only onto a bus of their own colour.
// A full bus departs and frees its bay. If every bay is taken and no parked bus matches
// the passenger at the front, nobody can move: deadlock, game over.

export const DIRS = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

export const SEATS = { 2: 4, 3: 6, 4: 10 };

export function horizontal(bus) {
  return bus.dir === "left" || bus.dir === "right";
}

// Grid cells covered by a bus. (x, y) is its top-left cell.
export function cells(bus) {
  const out = [];
  for (let k = 0; k < bus.len; k++) out.push(horizontal(bus) ? [bus.x + k, bus.y] : [bus.x, bus.y + k]);
  return out;
}

// The cell just in front of the bus.
function front(bus) {
  const { dx, dy } = DIRS[bus.dir];
  const [hx, hy] = dx > 0 || dy > 0 ? cells(bus)[bus.len - 1] : cells(bus)[0];
  return [hx + dx, hy + dy];
}

// Cells between the bus and the edge of the lot, nearest first.
export function exitPath(bus, w, h) {
  const { dx, dy } = DIRS[bus.dir];
  const path = [];
  for (let [x, y] = front(bus); x >= 0 && y >= 0 && x < w && y < h; x += dx, y += dy) path.push([x, y]);
  return path;
}

export function occupancy(buses, w, h) {
  const grid = new Array(w * h).fill(-1);
  for (const bus of buses) for (const [x, y] of cells(bus)) grid[y * w + x] = bus.id;
  return grid;
}

// First bus standing in the way, or null if the road is clear.
export function blocker(bus, grid, w, h) {
  for (const [x, y] of exitPath(bus, w, h)) {
    const id = grid[y * w + x];
    if (id !== -1) return id;
  }
  return null;
}

// Order in which every bus can leave, or null if some buses block each other in a loop.
export function exitOrder(buses, w, h) {
  let left = [...buses];
  const order = [];
  while (left.length) {
    const grid = occupancy(left, w, h);
    const free = left.filter((b) => blocker(b, grid, w, h) === null);
    if (!free.length) return null;
    order.push(...free.map((b) => b.id));
    const done = new Set(free.map((b) => b.id));
    left = left.filter((b) => !done.has(b.id));
  }
  return order;
}

export class Game {
  constructor(level) {
    this.level = level;
    this.w = level.w;
    this.h = level.h;
    this.byId = new Map(level.buses.map((b) => [b.id, b]));
    this.lot = new Set(level.buses.map((b) => b.id));
    this.bays = new Array(level.bays).fill(null); // { id, color, seats, filled }
    this.queue = level.queue;
    this.next = 0; // index of the passenger at the front
  }

  get front() {
    return this.next < this.queue.length ? this.queue[this.next] : null;
  }

  get grid() {
    return occupancy([...this.lot].map((id) => this.byId.get(id)), this.w, this.h);
  }

  freeBay() {
    return this.bays.indexOf(null);
  }

  canLeave(id) {
    return this.lot.has(id) && blocker(this.byId.get(id), this.grid, this.w, this.h) === null;
  }

  // Tap a bus. Returns what happened, as a list of events for the renderer.
  tap(id) {
    if (this.status !== "playing" || !this.lot.has(id)) return { ok: false, reason: "gone" };
    const bus = this.byId.get(id);
    const block = blocker(bus, this.grid, this.w, this.h);
    if (block !== null) return { ok: false, reason: "blocked", blocker: block };
    const bay = this.freeBay();
    if (bay === -1) return { ok: false, reason: "bays-full" };

    this.lot.delete(id);
    this.bays[bay] = { id, color: bus.color, seats: SEATS[bus.len], filled: 0 };
    const events = [{ type: "park", id, bay }, ...this.board()];
    return { ok: true, events };
  }

  // Passengers at the front board while a parked bus of their colour has room.
  board() {
    const events = [];
    for (;;) {
      const color = this.front;
      if (color === null) break;
      const bay = this.bays.findIndex((b) => b && b.color === color && b.filled < b.seats);
      if (bay === -1) break;
      const b = this.bays[bay];
      b.filled++;
      events.push({ type: "board", bay, passenger: this.next, id: b.id });
      this.next++;
      if (b.filled === b.seats) {
        events.push({ type: "depart", bay, id: b.id });
        this.bays[bay] = null;
      }
    }
    return events;
  }

  get status() {
    if (this.next >= this.queue.length) return "won";
    const color = this.front;
    const canBoard = this.bays.some((b) => b && b.color === color && b.filled < b.seats);
    if (!canBoard && this.freeBay() === -1) return "deadlock";
    return "playing";
  }

  // A compact, comparable snapshot (for the solver)
  key() {
    const lot = [...this.lot].sort((a, b) => a - b).join(",");
    const bays = this.bays.map((b) => (b ? `${b.id}:${b.filled}` : "_")).sort().join(",");
    return `${lot}|${bays}|${this.next}`;
  }

  clone() {
    const g = Object.create(Game.prototype);
    Object.assign(g, this);
    g.lot = new Set(this.lot);
    g.bays = this.bays.map((b) => (b ? { ...b } : null));
    return g;
  }
}
