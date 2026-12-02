import { test } from "node:test";
import assert from "node:assert/strict";
import { Game, exitOrder, exitPath } from "../src/game.js";

// 4x3 lot:  bus 0 (red, 2 long) faces right at the top-left, bus 1 (blue) stands in its way.
const bus = (id, x, y, len, dir, color) => ({ id, x, y, len, dir, color });
const level = (buses, queue, bays = 2) => ({ n: 0, w: 4, h: 3, bays, buses, queue });

test("exit path runs from the front of the bus to the edge", () => {
  assert.deepEqual(exitPath(bus(0, 0, 0, 2, "right", 0), 4, 3), [[2, 0], [3, 0]]);
  assert.deepEqual(exitPath(bus(0, 1, 1, 2, "up", 0), 4, 3), [[1, 0]]);
  assert.deepEqual(exitPath(bus(0, 0, 0, 2, "left", 0), 4, 3), []);
});

test("a blocked bus can't leave; it can once the blocker is gone", () => {
  const g = new Game(level([bus(0, 0, 0, 2, "right", 0), bus(1, 3, 0, 2, "down", 1)], [1, 1, 1, 1, 0, 0, 0, 0]));
  assert.deepEqual(g.tap(0), { ok: false, reason: "blocked", blocker: 1 });
  assert.equal(g.tap(1).ok, true);
  assert.equal(g.tap(0).ok, true);
});

test("passengers board in queue order, only onto their colour, and full buses depart", () => {
  const g = new Game(level([bus(0, 0, 0, 2, "up", 0), bus(1, 2, 0, 2, "up", 1)], [1, 1, 1, 1, 0, 0, 0, 0]));
  const first = g.tap(0); // red parks; the queue starts with blue, so nobody boards
  assert.deepEqual(first.events.map((e) => e.type), ["park"]);
  assert.equal(g.next, 0);
  const second = g.tap(1); // blue parks: 4 blue board, blue departs, then 4 red board, red departs
  const types = second.events.map((e) => e.type);
  assert.deepEqual(types, ["park", "board", "board", "board", "board", "depart", "board", "board", "board", "board", "depart"]);
  assert.equal(g.status, "won");
  assert.deepEqual(g.bays, [null, null]);
});

test("deadlock: every bay is taken and none fits the next passenger", () => {
  const buses = [bus(0, 0, 0, 2, "up", 0), bus(1, 1, 0, 2, "up", 1), bus(2, 2, 0, 2, "up", 2)];
  const g = new Game(level(buses, [2, 2, 2, 2, 0, 0, 0, 0, 1, 1, 1, 1], 2));
  g.tap(0);
  g.tap(1);
  assert.equal(g.status, "deadlock");
  assert.equal(g.tap(2).ok, false);
});

test("bays full but the front passenger can board: not a deadlock", () => {
  const buses = [bus(0, 0, 0, 2, "up", 0), bus(1, 1, 0, 2, "up", 1)];
  const g = new Game(level(buses, [0, 0, 0, 0, 1, 1, 1, 1], 1));
  g.tap(0);
  assert.equal(g.status, "playing");
});

test("exitOrder finds an order, or null when buses block each other in a loop", () => {
  const free = [bus(0, 0, 0, 2, "right", 0), bus(1, 3, 0, 2, "down", 1)];
  assert.deepEqual(exitOrder(free, 4, 3), [1, 0]);
  // a needs b's cell, b needs c's, c needs d's, d needs a's
  const a = bus(0, 0, 0, 2, "right", 0); // needs (2,0)
  const b = bus(1, 2, 0, 2, "down", 1); //  covers (2,0),(2,1); needs (2,2)
  const c = bus(2, 1, 2, 2, "left", 2); //  covers (1,2),(2,2); needs (0,2)
  const d = bus(3, 0, 1, 2, "up", 3); //    covers (0,1),(0,2); needs (0,0)
  assert.equal(exitOrder([a, b, c, d], 4, 3), null);
});
