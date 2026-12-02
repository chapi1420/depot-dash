# Depot Dash

A colour-matching bus puzzle. Clear the depot by sending buses to the boarding bays, so every passenger in the queue gets a bus of their colour. Fill the bays with the wrong buses and nobody can move: deadlock.

**Play:** https://chapi1420.github.io/depot-dash/ (works on phones; "Add to Home screen" installs it and it plays offline)

![Tests](https://github.com/chapi1420/depot-dash/actions/workflows/ci.yml/badge.svg)
![License](https://img.shields.io/badge/license-MIT-green)

<p align="center">
  <img src="docs/title.png" width="260" alt="Title screen" />
  <img src="docs/level-1.png" width="260" alt="Level 1, a bus driving off" />
  <img src="docs/level-30.png" width="260" alt="Level 30" />
</p>

## Rules

1. Tap a bus. It drives off in the direction of its arrow, if nothing is in the way.
2. It parks in a free bay. Passengers board from the front of the queue, only onto a bus of their own colour.
3. A full bus leaves and frees its bay. The number on a bus is its free seats.
4. If every bay is taken and none fits the next passenger, it's a deadlock and the level is lost.

## Every level can be won

Random levels are usually impossible: the queue asks for colours in an order the lot can't deliver. Depot Dash builds each level **backwards from a winning game**:

1. **Lot:** buses are placed one by one, and a placement is rejected if it would let buses block each other in a loop. So some order always exists in which every bus can leave.
2. **Queue:** a planner plays the level, parking buses and letting passengers board, and the passenger queue is written down as it goes. The queue is the record of a winning game, so it can always be won.

A depth-first **solver** checks this independently, and powers the **Hint** button by searching for a winning move from the current position.

## Difficulty

Each level's difficulty is set by the number of colours, the size and density of the lot, the number of bays, and how finely the queue mixes colours. To keep the curve smooth, the generator builds 6 candidate levels and simulates 60 games of a player who taps random free buses on each. It keeps the candidate whose random win rate is closest to a target: 95% on level 1, falling to 10% by level 40.

## Run locally

```bash
python3 -m http.server 8080   # then open http://localhost:8080
npm test                      # 14 tests: rules, generator (levels 1–60) and solver
```

No build step and no dependencies: plain JavaScript modules and a canvas.

## Structure

```
├── index.html, styles.css
├── src/
│   ├── game.js      # rules: blocking, parking, boarding, departures, deadlock
│   ├── level.js     # generator: lot placement, queue planning, difficulty calibration
│   ├── solver.js    # depth-first search for a win; hints
│   ├── render.js    # canvas drawing: cached pseudo-3D sprites, animation timeline, particles
│   ├── audio.js     # synthesized sound effects (Web Audio)
│   └── main.js      # input, HUD, progress (saved in the browser)
├── fonts/           # Fredoka (SIL Open Font License)
├── sw.js, manifest.webmanifest   # installable, works offline
└── tests/           # node:test
```

## Roadmap

- Daily puzzle with a shared seed
- Colour-blind mode (a symbol per colour)
- Locked bays that open as you progress

## Author

Nahom Temesgen Nadew · [GitHub](https://github.com/chapi1420) · [LinkedIn](https://www.linkedin.com/in/nahom-temesgen-nadew-8b504534b)
