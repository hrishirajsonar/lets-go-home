# Let's Go Home

A 3-lane browser runner. Roll a die, clear that many levels, reach home.

**Play: https://hrishirajsonar.github.io/lets-go-home/** (phone or computer; every push to `main` updates it)

## How to play
- Tap (or press Space) to roll the die: that's how many levels stand between Hrishi and home.
- Swipe left or right (or use the arrow keys / A and D) to change lanes. Dodge pedestrians on the sidewalk levels and barriers in the construction zones.
- One bump and Hrishi limps for 4 s; a second bump while he's still limping ends the run.
- Run into a parked bike to ride it: faster, but a bump on the bike sets the police after you.
- Reach home for a medal, coins and a tune made from your run. Beat par (a clean run on foot) for gold: you'll need the bike.
- M mutes; P or Esc pauses. The game also pauses by itself if you switch apps.
- **Daily**: tap "Daily #N" on the title (or press D, or open `?daily`) for today's roll and street, the same for everyone. Play it as often as you like.

- Design notes: [DESIGN.md](DESIGN.md) (original doc on claude.ai: https://claude.ai/artifact/M9rV6cimqjdxadvc5FRvNz)
- Phone test checklist: [docs/phone-test.md](docs/phone-test.md)
- Run locally: open `index.html` in a browser, or serve the folder with `python -m http.server 8123`. No build step, no dependencies.
- Dev: `index.html?roll=5` makes the die always land on 5; `?tod=0.7` freezes the time of day (0 afternoon, 1 dusk); `?fps=1` shows frames per second and ms of work per frame (for testing on a phone); `?daily` opens today's daily; `?date=2026-12-20` plays that day's daily.

## Code map

`js/hrishi.js`: the player character. Proportions, leg IK, gait cycle with feet locked to the road, limp, stumble, contoured shaded drawing. Riding pose and the ridden bike (seen from behind) are part of the rig. The game calls `Hrishi.update(dt, speed, laneOffset, hurt, riding)`, `Hrishi.draw(ctx, x, y, scale, tint, light)` and `Hrishi.stumble(seconds)`.

`js/level.js`: the level director. Owns the route home (roll x level length) and decides where every hazard row goes, enforcing the free-lane and reaction-time rules. The game calls `Level.start(opts)`, `Level.update(dRoad)` (returns the rows to spawn now) and `Level.state()`.

`js/barriers.js`: construction-level obstacles: striped barricades (fall over when bumped) and cone rows (scatter). Same shape of API as pedestrians: `reset`, `spawn`, `update`, `collide`, `draw`, `list`.

`js/bike.js`: the parked rental bike (side-on, with a pulsing ring on the road). Same API shape; `collide` means Hrishi grabbed it. Where it goes is decided by `js/level.js`; ride speed and length belong to the game.

`js/police.js`: the police car in a chase (visual only). Drawn in world space with the game's `project()`: only the front of its hood shows at the bottom of the screen, right behind Hrishi; its off-screen light bar flashes red and blue up from the bottom corners. `chase(x)`, `caught()`, `update`, `draw`, `drawLights`.

`js/audio.js`: every sound, made in code with Web Audio (no sound files); the module is `Sound` because `window.Audio` is taken. `unlock()` from every input handler (browsers only start sound inside a tap or key press), mute (saved), effects (`dice`, `diceLand`, `bump`, `bell`, `chime`, `sting`, `siren(on)`, `tick`), `play(notes)` for the tune, and `render(fn, seconds)` to measure a sound offline in tests.

`js/tune.js`: composes the homecoming tune from the run as a list of notes (a score); `Sound.play` plays it. `Tune.compose({ roll, time, medal, bike })`. Pure, so `tools/tune-check.js` tests it in Node.

`js/daily.js`: the daily challenge's numbers: the local date is hashed into a roll and a street seed; `Daily.today()`, `Daily.forDate("2026-12-20")` give `{ key, n, roll, seed }` (#1 = 2026-12-15). The run itself is the ordinary game started with that seed.

`tools/daily-check.js`: `node tools/daily-check.js` checks the dates (numbering, summer time, leap years), fair rolls, that a daily's street is identical at any frame rate and whether or not you bump into things, the share text (`Daily.shareText`, `Daily.better`) for every roll and outcome, and the streak (`Daily.streak`).

`js/quotes.js`: our own homecoming lines (edit freely, about 70 characters at most); `Quotes.pick(recent)` skips the last few shown.

`js/dice.js`: the die on the title screen. `Dice.roll(result)` starts the tumble (the game picks the result first; the animation is theatre), `Dice.update(dt)`, `Dice.draw(...)`, `Dice.phase`.

`js/pedestrians.js`: pedestrians. Places people in the lanes `level.js` hands out, walks them toward the camera, draws a front-facing clipart figure. The game calls `Peds.reset(opts)`, `Peds.spawn(z, lanes, row)`, `Peds.update(dt, roadSpeed, walking)`, `Peds.collide(...)`, `Peds.draw(...)` and reads `Peds.list`.

`tools/pose-sheet.html`: dev tool that renders one stride frame by frame (`?speed=14`, `&hurt=1` for the limp, `&tint=0.3`, `&ride=1` for one crank turn on the bike).

`tools/arm-smoothness.js`: `node tools/arm-smoothness.js [speed] [hurt] [ride]` reports hand motion per frame (spikes = popping).

`tools/level-rows.js`: `node tools/level-rows.js` checks the director's rules (with the difficulty ramp) for every roll over many seeds, then runs a fair bot with human limits that only sees where people actually are, once grabbing every bike it safely can and once ignoring them; it must never be hit, and every sidestep must finish 25 m+ away.

`tools/tune.html`: dev page to hear the tune for any roll and medal (with or without the bike) and see it as a piano roll.

`tools/tune-check.js`: `node tools/tune-check.js` checks tunes as scores: same run same tune, in key, length by roll, tempo by medal, ending on the root, loudness, bell only with the bike.

`tools/collide.js`: `node tools/collide.js` checks hits, misses, grazes and slow frames for pedestrians and both barrier kinds.

### index.html
| Section | What it does |
|---|---|
| CONFIG | Every tunable number (speeds, sizes, distances) |
| PROJECTION | 3D world point -> 2D screen point (`scale = focal / z`) |
| INPUT | Arrow keys / A-D, swipe on phone; `newRun()` resets everything a run changes |
| UPDATE | Moves the world forward by `dt` seconds; speed eases toward run / stumble / limp / stop; `onHit()` applies the damage rule |
| RENDER | Sky, ground, then world objects sorted far-to-near (painter's algorithm). `SKY_KEYS` + `updateSky()` blend afternoon / sunset / dusk; `lit()` and `fogged()` apply the light of the hour to every colour |
| GAME LOOP | `requestAnimationFrame`, ~60 fps |

## Milestones
- [x] M1 Road and runner
- [x] M2 Pedestrians, bump, injured timer, game over
  - [x] M2.1 Pedestrians walk toward Hrishi in rows (no collision yet)
  - [x] M2.2 Collision
  - [x] M2.3 Bump: Hrishi stumbles and limps for 4 s, the pedestrian flies toward the camera
  - [x] M2.4 Second bump while hurt: game over, restart
- [x] M3 Dice and levels
  - [x] M3.1 Levels: progress bar, level banner, breaks between levels, home screen
  - [x] M3.2 Dice roll on the title screen; run time vs par and best per roll on the home screen
  - [x] M3.3 Construction level: barricades and cones; levels alternate with the sidewalk
  - [x] M3.4 Difficulty: +5% speed per level (cap 1.25x), tighter gaps, more 2-lane rows, sidestepping pedestrians from level 3
  - [x] M3.5 Sky: afternoon -> sunset -> dusk along the route; windows and streetlights light up
- [x] M4 Bike and police chase
  - [x] M4.1 Pickup and ride: one bike per level, 1.6x speed for 250 m, ride bar; the director plans the road around a ride at bike speed
  - [x] M4.2 Riding pose: pedals through the leg IK, hands on the bars, leaning with the bike; getting on and off blends
  - [x] M4.3 Police chase: a bump on the bike starts a 5 s chase (police car on his tail, flashing lights, bar); one danger timer for hurt and chase; "Caught"
  - [x] M4.4 Medals: gold beats par (needs the bike), silver no bumps, bronze home; best medal per roll on the title
- [x] M5 Home: coins, quote, homecoming tune
  - [x] M5.1 Sound: switched on by the first tap, mute button (speaker, top right, or M; saved), dice, bump, bike bell, level chime, game-over sting, siren in a chase
  - [x] M5.2 Homecoming tune: composed from the run (roll = length, medal = mood and tempo, bike = bell, time = melody), plays as the medal pops in
  - [x] M5.3 Coins and quote: 10 x roll x medal multiplier, counting up with ticks, total saved and shown on the title; a quote that doesn't repeat within 5 runs; home screen rearranged
- [ ] M6 Polish and deploy
  - [x] M6.1 Phone ready: touch wording, full height (dvh), safe areas, pause when hidden, `?fps=1`, tab icon drawn in code
  - [x] M6.2 Deployed on GitHub Pages; phone test checklist in docs/phone-test.md
  - [x] M6.3 Arriving home: the road ends at Hrishi's house; he walks in and the door closes, then the home screen
  - [ ] M6.4 Fixes from the phone test
- [x] M7 Daily challenge
  - [x] M7.1 Daily run: date -> roll and street, Daily #N button on the title, `?daily`, `?date=`
  - [x] M7.2 Result and share: per-level squares, today's best and tries, share button (share sheet on phones, clipboard on computers)
  - [x] M7.3 Title status and streak
