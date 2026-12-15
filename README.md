# Let's Go Home

A 3-lane browser runner. Roll a die, clear that many levels, reach home.

- Design notes: [DESIGN.md](DESIGN.md) (original doc on claude.ai: https://claude.ai/artifact/M9rV6cimqjdxadvc5FRvNz)
- Run locally: open `index.html` in a browser, or serve the folder with `python -m http.server 8123`. No build step, no dependencies.

## Code map

`js/hrishi.js`: the player character. Proportions, leg IK, gait cycle with feet locked to the road, contoured shaded drawing. The game only calls `Hrishi.update(dt, speed, laneOffset)` and `Hrishi.draw(ctx, x, y, scale)`.

`js/pedestrians.js`: pedestrians. Spawns rows that block 1 or 2 lanes (never 3), walks them toward the camera, draws a front-facing clipart figure. The game calls `Peds.reset(opts)`, `Peds.update(dt, roadSpeed)`, `Peds.collide(x, z, halfWidth, depth)`, `Peds.draw(...)` and reads `Peds.list`.

`tools/pose-sheet.html`: dev tool that renders one stride frame by frame (`?speed=14`).

`tools/ped-rows.js`: `node tools/ped-rows.js` replays 200 seeded runs and checks that no row blocks all three lanes.

`tools/ped-collide.js`: `node tools/ped-collide.js` checks hits, misses, grazes, slow frames, and that a bot in the free lane never gets hit.

### index.html
| Section | What it does |
|---|---|
| CONFIG | Every tunable number (speeds, sizes, distances) |
| PROJECTION | 3D world point -> 2D screen point (`scale = focal / z`) |
| INPUT | Arrow keys / A-D, swipe on phone |
| UPDATE | Moves the world forward by `dt` seconds |
| RENDER | Sky, ground, then world objects sorted far-to-near (painter's algorithm) |
| GAME LOOP | `requestAnimationFrame`, ~60 fps |

## Milestones
- [x] M1 Road and runner
- [ ] M2 Pedestrians, punch, injured timer, game over
  - [x] M2.1 Pedestrians walk toward Hrishi in rows (no collision yet)
  - [x] M2.2 Collision (red flash for now)
- [ ] M3 Dice and levels
- [ ] M4 Bike and police chase
- [ ] M5 Home: coins, quote, homecoming tune
- [ ] M6 Polish and deploy
