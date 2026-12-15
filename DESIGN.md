# Let's Go Home — design notes

Copied from the design doc (claude.ai) so the repo carries its own context. Keep this file updated as decisions change.

## Concept
A 3-lane browser runner with a destination. At the start you roll a die: the number (1–6) is how many levels stand between Hrishi and home. Reach home and you get coins and a surprise. Two hits in a row end the run.

## Core loop
1. Roll a die → number of levels to home.
2. Each level lasts ~30 s. Level types alternate: Sidewalk, Construction, Sidewalk, ...
3. Speed rises about 5% per level, capped at 1.25 times base. Later levels get harder through obstacle density and patterns; there is always one free lane.
4. Lane changes only (3 lanes): arrow keys / A-D on desktop, swipe on phone.
5. No score ticking up during the run; progress shows as levels cleared out of the roll (e.g. 2 / 5).

## Level types (v1)
| Level type | Hazard | Tests |
|---|---|---|
| Busy sidewalk | Pedestrians walking toward Hrishi; from level 3 some sidestep between lanes | Reaction to moving targets |
| Construction zone | Fixed barriers blocking lanes | Reading the road ahead |

## Damage rule
| State | First hit | Timer | Second hit during timer |
|---|---|---|---|
| On foot | Bumps into a pedestrian and stumbles (the pedestrian is thrown toward the camera); runs injured (limping jog at 0.6 speed, blinks red) | 4 s | Game over: "You didn't make it home" |
| On the bike | Police chase starts (siren, flashing lights) | 5 s | Game over: "Caught" |

Bike (v1's only vehicle): pickup in a lane, about 1.6 times faster for a limited ride. Risk comes from speed (less reaction time), never from random accidents.

## Reward at home
Coins scaled by the roll (higher roll = bigger reward; not saved in v1), a homecoming tune generated in the browser with Web Audio from the run (roll, time, bike used), and a quote from our own list. Later: saved coins + avatar shop, AI-generated music via a small backend (never an API key in the client).

## Visual style and tech
- 2D canvas drawn as a pseudo-3D road (lanes meet at the horizon; `scale = focal / z`). Fixed camera; only the runner moves between lanes.
- Sky should move from afternoon to sunset to dusk as Hrishi nears home.
- Everything drawn in code; no image files.
- Plain HTML + JavaScript, no framework, no build step.

## The character: Hrishi (`js/hrishi.js`)
- Look: green hoodie (#496B57) with the hood down on his back, ribbed band and cuffs, navy pants (#303746), beige chunky sneakers (#D9D0BD), dark hair (#292B30). Seen from behind.
- Upper body (hoodie, hood, hair, ears) is ONE fixed clipart drawing (`HOODIE`, `HOOD`, `HAIR_SHAPE` command lists) that rides on the body: follows the hips, bobs, sways.
- Legs: two-bone IK; feet are locked to the road while planted (they move back at exactly road speed). Stride length scales with speed.
- Arms: one smooth stride wave drives shoulders and arms; elbows always bent; arms always drawn at his sides (prevents hands popping).
- Injured (`hurt` 0..1): a limp made by warping time inside the stride (the hurt left leg's stance is rushed, the good leg's held longer), plus a pelvis drop and shoulder tilt on the hurt step. Feet stay locked to the road. The game owns the 4 s timer; the character only knows how to limp.
- Bump (`stumble(seconds)`): short lurch forward (back foreshortens, body drops) with arms thrown out.
- Standing: below ~1.5 m/s the gait fades into a stand (feet together, arms relaxed), so stopping never freezes him mid-stride.
- Tint (`tint` 0..1): every colour but the outline mixed toward red; the game makes it blink rather than hold, because a steady red turns the green hoodie brown.
- Dev tools: `tools/pose-sheet.html?speed=14&hurt=1&tint=0.3` (one stride frame by frame), `node tools/arm-smoothness.js [speed] [hurt]` (hand motion per frame; spikes = popping).

## Pedestrians (`js/pedestrians.js`)
- Simple front-facing clipart figures (same outline style as Hrishi), not Hrishi's IK rig: they are obstacles seen for ~2 s, so readable beats detailed.
- Spawn in rows 18–25 m apart; a row blocks 1 or 2 lanes, never 3. All walk at the same speed (1.4 m/s), so rows never merge and a free lane is guaranteed by construction. Sidestepping (level 3+) comes with M3.
- Seeded random generator, so `node tools/ped-rows.js` can replay runs and check the free-lane rule.
- Collision (`Peds.collide`): sideways overlap against `runner.x` (where Hrishi actually is, so a half-finished lane change still counts), and a SWEPT depth test (did the pedestrian pass through Hrishi's depth band during the frame?) so slow frames can't skip a hit. A pedestrian that was hit is marked and can't count again; it gets knocked aside and tips over. `node tools/ped-collide.js` checks it.

## Decision log
| Decision | Why | Rejected |
|---|---|---|
| Keep the dice; it sets route length, two level types alternate | The dice is the game's identity | Six level types in v1 |
| Higher roll = bigger reward | A high roll must not feel like a punishment | Re-roll; per-second score |
| Lane changes only | Simple, works with swipes | Jump and slide |
| Second hit inside a timer ends the run | One-hit death makes players quit | Instant game over |
| Bike risk from speed, not random accidents | Random punishment feels unfair | Random accident chance |
| Generated tune + quote as v1 surprise | Free, instant, unique | AI music API (cost, exposed key); memes (copyright) |
| 2D pseudo-3D canvas, no framework | Looks 3D at a fraction of the effort; game loop stays visible | Three.js, Phaser |
| Fixed camera | Following camera slid the whole street on phones | Camera follows runner |
| Character upper body as one clipart piece | Cleaner, matches the reference art | Per-joint torso rebuilt every frame |
| Pedestrians in rows, all at one speed | Free lane guaranteed by construction, no runtime checks | Independent spawns with a free-lane check |
| Swept collision in depth | At dt = 0.05 s a pedestrian moves ~0.95 m per frame; a current-position test missed 25–40% of hits in the test | Checking only the current z |
| Collide against `runner.x`, not `runner.lane` | Mid-lane-change Hrishi is still partly in the old lane | Lane-index comparison |
| Bump and stumble, not a punch | Hrishi runs into people; keeps the tone light, nobody is hostile | Being punched |
| Bumped pedestrian is thrown at the camera | Visible and funny; at full speed a pedestrian knocked aside is gone in 0.2 s | Tipping over in place |
| Throw aimed at the camera's height | The camera looks down from ~4.9 m, so anything lower moves DOWN the screen as it comes closer | Fixed upward speed |
| Injured = limping jog at 0.6 speed | Feet are locked to the road, so a real walk would mean ~2 m/s and a crawling game | Limping walk |
| Hurt shown as a red blink plus a draining bar | Steady red tint turned the hoodie brown; the bar tells the player when they're safe | Steady tint, no timer UI |
| Restart goes straight into a run, no title screen | Retrying should be one tap | Back to the title |
| Restart ignored for 1.2 s after game over | A panicked swipe would otherwise skip the screen | Instant restart |
| One `newRun()` resets all run state | A value not reset there leaks into the next run | Resetting in several places |
| Pedestrians as simple clipart, not Hrishi's rig | Many on screen, seen briefly, need to read clearly | Reusing the IK skeleton |
| Character first, then game (plan B) | A decent runner with a game beats a perfect runner with nothing to do | Full animation-state system first |

## Milestones
- [x] M1 Road and runner (plus character rebuild)
- [x] M2 Pedestrians: spawning, collision, bump, injured limp, game over
  - [x] M2.1 Pedestrians spawn in rows and walk toward Hrishi (no collision yet)
  - [x] M2.2 Collision (red edge flash as placeholder feedback)
  - [x] M2.3 Bump: stumble, injured limp and 4 s timer, pedestrian thrown toward the camera
  - [x] M2.4 Game over and restart: Hrishi slows to a stop and stands, pedestrians freeze, screen fades in; tap restarts straight into a run
- [ ] M3 Dice and levels: roll screen, level progression, construction level, difficulty ramp, sky change
- [ ] M4 Bike: pickup, speed boost, police chase
- [ ] M5 Home: coins, quote, generated homecoming tune
- [ ] M6 Polish and deploy: shareable link, phone test

## Working style
Hrishi is the product owner and co-developer. Teach while building: explain architecture, trade-offs and implementation choices. Small milestones, each working before the next. Challenge weak or overcomplicated ideas. Meaningful Git commits; keep this file and the README updated.
