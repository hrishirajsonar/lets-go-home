# Let's Go Home

A 3-lane browser runner. Roll a die, clear that many levels, reach home.

- Design doc: https://claude.ai/artifact/M9rV6cimqjdxadvc5FRvNz
- Run locally: open `index.html` in a browser. No build step, no dependencies.

## Code map (index.html)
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
- [ ] M3 Dice and levels
- [ ] M4 Bike and police chase
- [ ] M5 Home: coins, quote, homecoming tune
- [ ] M6 Polish and deploy
