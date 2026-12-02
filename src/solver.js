// Depth-first search for a winning sequence of taps. Used to verify levels and to give hints.
// The only real choice in the game is which bus to send to a bay; boarding happens on its own.

import { Game, blocker } from "./game.js";

// Buses worth trying first: ones the front of the queue is waiting for, then ones that are
// needed soonest further down the queue.
function candidates(game) {
  const grid = game.grid;
  const ready = [...game.lot].filter((id) => blocker(game.byId.get(id), grid, game.w, game.h) === null);
  const soon = new Map();
  for (let k = game.next; k < game.queue.length && soon.size < 12; k++) {
    if (!soon.has(game.queue[k])) soon.set(game.queue[k], k - game.next);
  }
  const rank = (id) => soon.get(game.byId.get(id).color) ?? Infinity;
  return ready.sort((a, b) => rank(a) - rank(b));
}

/**
 * Find a winning sequence of bus ids from the given state.
 * Returns { solved: true, moves }, { solved: false } if none exists, or { solved: null } if the
 * search ran out of budget.
 */
export function solve(start, budget = 200000) {
  const root = start instanceof Game ? start.clone() : new Game(start);
  const dead = new Set();
  let nodes = 0;
  let exhausted = false;

  function search(game, moves) {
    const status = game.status;
    if (status === "won") return moves;
    if (status === "deadlock") return null;
    if (++nodes > budget) {
      exhausted = true;
      return null;
    }
    const key = game.key();
    if (dead.has(key)) return null;
    if (game.freeBay() !== -1) {
      for (const id of candidates(game)) {
        const next = game.clone();
        next.tap(id);
        const found = search(next, [...moves, id]);
        if (found) return found;
        if (exhausted) return null;
      }
    }
    dead.add(key);
    return null;
  }

  const moves = search(root, []);
  if (moves) return { solved: true, moves, nodes };
  return { solved: exhausted ? null : false, nodes };
}

// The best next tap from the current state, or null.
export function hint(game, budget = 60000) {
  const result = solve(game, budget);
  return result.solved ? result.moves[0] : null;
}
