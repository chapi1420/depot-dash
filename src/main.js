import { Game } from "./game.js";
import { generate } from "./level.js";
import { Renderer } from "./render.js";
import { hint } from "./solver.js";
import { sfx, setMuted, unlock } from "./audio.js";

const $ = (id) => document.getElementById(id);
const SAVE = "depot-dash";
const save = { level: 1, best: 1, seenHelp: false, muted: false, ...JSON.parse(localStorage.getItem(SAVE) || "{}") };
const persist = () => localStorage.setItem(SAVE, JSON.stringify(save));

const canvas = $("board");
const view = new Renderer(canvas);
let game = null;
let ended = false;
let hintsUsed = 0;

function start(n) {
  save.level = n;
  save.best = Math.max(save.best, n);
  persist();
  game = new Game(generate(n));
  view.load(game);
  ended = false;
  hintsUsed = 0;
  hideOverlay();
  updateHud();
}

function updateHud() {
  const total = game.queue.length;
  const done = view.next;
  $("level").textContent = game.level.n;
  $("progress-fill").style.width = `${(done / total) * 100}%`;
  $("progress-text").textContent = `${done} / ${total}`;
}

// ---------- input ----------
canvas.addEventListener("pointerdown", (e) => {
  unlock();
  if (!game || ended || view.busy) return;
  const r = canvas.getBoundingClientRect();
  const id = view.busAt(e.clientX - r.left, e.clientY - r.top);
  if (id === null) return;
  view.hint = null;
  const now = performance.now();
  const result = game.tap(id);
  if (!result.ok) {
    if (result.reason === "blocked") {
      view.shake(id, result.blocker, now);
      sfx.blocked();
      navigator.vibrate?.(30);
    }
    if (result.reason === "bays-full") {
      $("hud").classList.remove("warn");
      void $("hud").offsetWidth;
      $("hud").classList.add("warn");
      sfx.blocked();
    }
    return;
  }
  view.play(result.events, now);
});

const button = (id, fn) =>
  $(id).addEventListener("click", () => {
    unlock();
    sfx.button();
    fn();
  });

button("restart", () => start(game.level.n));
button("hint", () => {
  if (!game || ended || view.busy) return;
  const id = hint(game);
  if (id !== null) {
    view.hint = id;
    hintsUsed++;
  }
});
button("sound", () => {
  save.muted = !save.muted;
  persist();
  applySound();
});
function applySound() {
  setMuted(save.muted);
  $("sound-on").hidden = save.muted;
  $("sound-off").hidden = !save.muted;
}

// ---------- end of level ----------
function checkEnd() {
  if (ended || view.busy) return;
  const status = game.status;
  if (status === "won") {
    ended = true;
    view.celebrate();
    sfx.win();
    const stars = hintsUsed === 0 ? 3 : hintsUsed === 1 ? 2 : 1;
    setTimeout(() => {
      showOverlay("Depot cleared!", `${game.queue.length} passengers on their way`, "Next", () => start(game.level.n + 1), stars);
    }, 700);
  } else if (status === "deadlock") {
    ended = true;
    view.deadlock(performance.now());
    sfx.lose();
    navigator.vibrate?.([60, 40, 60]);
    const left = game.queue.length - game.next;
    setTimeout(() => {
      showOverlay("Deadlock!", `No bay has a bus for the next passenger. ${left} still waiting.`, "Try again", () => start(game.level.n), 0);
    }, 650);
  }
}

function showOverlay(title, text, action, onAction, stars) {
  $("ov-title").textContent = title;
  $("ov-text").textContent = text;
  $("ov-action").textContent = action;
  $("ov-action").className = stars === 0 ? "cta retry" : "cta";
  $("ov-action").onclick = () => {
    sfx.button();
    onAction();
  };
  const starEl = $("stars");
  starEl.hidden = !stars;
  [...starEl.children].forEach((s, i) => s.classList.toggle("on", i < stars));
  const card = $("overlay").querySelector(".card");
  card.classList.remove("pop");
  void card.offsetWidth;
  card.classList.add("pop");
  $("overlay").hidden = false;
}
function hideOverlay() {
  $("overlay").hidden = true;
}

// ---------- title and help ----------
button("play", () => {
  $("title").hidden = true;
  view.intro = performance.now();
  if (!save.seenHelp) $("help").hidden = false;
});
button("title-help", () => ($("help").hidden = false));
button("help-close", () => {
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
applySound();
start(save.level);
$("play-level").textContent = save.level > 1 ? `· Level ${save.level}` : "";
$("title").hidden = false;
document.fonts?.ready.then(() => view.resize());
requestAnimationFrame(frame);

// Test hook: only with ?debug in the URL
if (new URLSearchParams(location.search).has("debug")) {
  window.__depot = { get game() { return game; }, view, start, hint: () => hint(game) };
}

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("./sw.js");
}
