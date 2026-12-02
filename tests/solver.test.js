import { test } from "node:test";
import assert from "node:assert/strict";
import { generate } from "../src/level.js";
import { solve, hint } from "../src/solver.js";
import { Game } from "../src/game.js";

test("every generated level from 1 to 60 is solvable", () => {
  for (let n = 1; n <= 60; n++) {
    const result = solve(generate(n));
    assert.equal(result.solved, true, `level ${n} (${result.nodes} nodes)`);
  }
});

test("replaying the solver's moves wins the level", () => {
  const level = generate(25);
  const { moves } = solve(level);
  const game = new Game(level);
  for (const id of moves) assert.equal(game.tap(id).ok, true);
  assert.equal(game.status, "won");
});

test("an impossible level is reported as unsolvable", () => {
  // One bay; the queue alternates colours before any bus is full
  const level = {
    n: 0, w: 3, h: 2, bays: 1,
    buses: [
      { id: 0, x: 0, y: 0, len: 2, dir: "down", color: 0 },
      { id: 1, x: 1, y: 0, len: 2, dir: "down", color: 1 },
    ],
    queue: [0, 1, 0, 1, 0, 1, 0, 1],
  };
  assert.equal(solve(level).solved, false);
});

test("hint suggests a bus that keeps the game winnable", () => {
  const game = new Game(generate(30));
  for (let k = 0; k < 4 && game.status === "playing"; k++) {
    const id = hint(game);
    assert.notEqual(id, null);
    game.tap(id);
    assert.equal(solve(game).solved, true);
  }
});
