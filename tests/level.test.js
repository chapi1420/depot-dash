import { test } from "node:test";
import assert from "node:assert/strict";
import { generate, settings } from "../src/level.js";
import { SEATS, exitOrder, cells } from "../src/game.js";

const LEVELS = Array.from({ length: 60 }, (_, i) => i + 1);

test("levels are deterministic", () => {
  assert.deepEqual(generate(7), generate(7));
});

test("every bus seat is matched by exactly one passenger of its colour", () => {
  for (const n of LEVELS) {
    const level = generate(n);
    const seats = {};
    for (const b of level.buses) seats[b.color] = (seats[b.color] || 0) + SEATS[b.len];
    const riders = {};
    for (const c of level.queue) riders[c] = (riders[c] || 0) + 1;
    assert.deepEqual(riders, seats, `level ${n}`);
  }
});

test("buses never overlap, stay in the lot, and can all leave in some order", () => {
  for (const n of LEVELS) {
    const { w, h, buses } = generate(n);
    const seen = new Set();
    for (const b of buses) {
      for (const [x, y] of cells(b)) {
        assert.ok(x >= 0 && y >= 0 && x < w && y < h, `level ${n}: bus ${b.id} out of the lot`);
        assert.ok(!seen.has(`${x},${y}`), `level ${n}: overlap at ${x},${y}`);
        seen.add(`${x},${y}`);
      }
    }
    assert.notEqual(exitOrder(buses, w, h), null, `level ${n}`);
  }
});

test("difficulty settings grow with the level", () => {
  assert.ok(settings(40).colors > settings(1).colors);
  assert.ok(settings(40).density > settings(1).density);
  assert.ok(settings(40).bays <= settings(1).bays);
});
