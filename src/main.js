import { Game } from "./game.js";
import { generate } from "./level.js";
import { Renderer } from "./render.js";
import { hint } from "./solver.js";

const $ = (id) => document.getElementById(id);
const SAVE = "depot-dash";
const save = JSON.parse(localStorage.getItem(SAVE) || '{"level":1,"best":1,"seenHelp":false}');
const persist = () => localStorage.setItem(SAVE, JSON.stringify(save));

const canvas = $("board");
const view = new Renderer(canvas);
let game = null;
let ended = false;

function start(n) {
  save.level = n;
  save.best = Math.max(save.best, n);
  persist();
  game = new Game(generate(n));
  view.load(game);
  ended = false;
  hideOverlay();
  updateHud();
}

function updateHud() {
  $("level").textContent = game.level.n;
  $("left").textContent = game.queue.length - view.next;
  $("buses").textContent = view.lot.size;
}

// ---------- input ----------
canvas.addEventListener("pointerdown", (e) => {
  if (!game || ended || view.busy) return;
  const r = canvas.getBoundingClientRect();
  const id = view.busAt(e.clientX - r.left, e.clientY - r.top);
  if (id === null) return;
  view.hint = null;
  const now = performance.now();
  const result = game.tap(id);
  if (!result.ok) {
    if (result.reason === "blocked") view.shake(id, result.blocker, now);
    if (result.reason === "bays-full") flashBays();
    return;
  }
  view.play(result.events, now);
});

function flashBays() {
  $("hud").classList.remove("warn");
  void $("hud").offsetWidth;
  $("hud").classList.add("warn");
}

$("restart").addEventListener("click", () => start(game.level.n));
$("hint").addEventListener("click", () => {
  if (!game || ended || view.busy) return;
  view.hint = hint(game);
});

// ---------- end of level ----------
function checkEnd() {
  if (ended || view.busy) return;
  const status = game.status;
  if (status === "won") {
    ended = true;
    showOverlay("Depot cleared", `Level ${game.level.n} · ${game.queue.length} passengers home`, "Next level", () => start(game.level.n + 1));
  } else if (status === "deadlock") {
    ended = true;
    const left = game.queue.length - game.next;
    showOverlay("Deadlock", `All bays are full and none of them fits the next passenger. ${left} still waiting.`, "Try again", () => start(game.level.n));
  }
}

function showOverlay(title, text, action, onAction) {
  $("ov-title").textContent = title;
  $("ov-text").textContent = text;
  $("ov-action").textContent = action;
  $("ov-action").onclick = onAction;
  $("overlay").hidden = false;
}
function hideOverlay() {
  $("overlay").hidden = true;
}

// ---------- help ----------
$("help-btn").addEventListener("click", () => ($("help").hidden = false));
$("help-close").addEventListener("click", () => {
  $("help").hidden = true;
  save.seenHelp = true;
  persist();
});

// ---------- loop ----------
function frame(now) {
  view.update(now);
  view.draw(now);
  if (game) {
    updateHud();
    checkEnd();
  }
  requestAnimationFrame(frame);
}

new ResizeObserver(() => view.resize()).observe(canvas);
start(save.level);
if (!save.seenHelp) $("help").hidden = false;
requestAnimationFrame(frame);

// Test hook: only with ?debug in the URL
if (new URLSearchParams(location.search).has("debug")) {
  window.__depot = { get game() { return game; }, view, start, hint: () => hint(game) };
}

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("./sw.js");
}
