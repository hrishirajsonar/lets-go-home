# Let's Go Home — design notes

Copied from the design doc (claude.ai) so the repo carries its own context. Keep this file updated as decisions change.

## Concept
A 3-lane browser runner with a destination. At the start you roll a die: the number (1–6) is how many levels stand between Hrishi and home. Reach home and you get coins and a surprise. Two hits in a row end the run.

## Core loop
1. Roll a die → number of levels to home.
2. Each level is a fixed distance, about 30 s at normal speed (so a bump, which slows Hrishi, costs time). Level types alternate: Sidewalk, Construction, Sidewalk, ... A short clear stretch and a banner separate levels.
3. Speed rises about 5% per level, capped at 1.25 times base. Later levels get harder through obstacle density and patterns; there is always one free lane.
4. Lane changes only (3 lanes): arrow keys / A-D on desktop, swipe on phone.
5. No score ticking up during the run; progress shows as levels cleared out of the roll (e.g. 2 / 5).
6. At home: run time against par (a clean run: levels x 30 s) and your best for that roll, saved in the browser. Time is game time (sum of dt), so slow devices aren't punished. Bumps cost ~2 s each; from M4 the bike can beat par.
7. Medal at home (M4.4): gold = beat par by more than 0.5 s (only possible with the bike), silver = no bumps, bronze = made it home. Time decides first: a ride saves ~6.6 s, a bump costs ~2 s, so a bumpy bike run can still take gold. The home screen names the next medal to aim for; the best medal per roll is saved and shown on the title screen.

## Level types (v1)
| Level type | Hazard | Tests |
|---|---|---|
| Busy sidewalk | Pedestrians walking toward Hrishi; from level 3 some sidestep between lanes | Reaction to moving targets |
| Construction zone | Fixed barriers blocking lanes: striped barricades (with a blinking lamp) and rows of three cones. Bumped, a barricade falls over and cones scatter; same damage rule. | Reading the road ahead |

## Damage rule
| State | First hit | Timer | Second hit during timer |
|---|---|---|---|
| On foot | Bumps into a pedestrian and stumbles (the pedestrian is thrown toward the camera); runs injured (limping jog at 0.6 speed, blinks red) | 4 s | Game over: "You didn't make it home" |
| On the bike | Wobbles but keeps riding at full speed; police chase starts (a police car on his tail, red/blue light flashing up from the screen corners; siren comes with the audio in M5) | 5 s | Game over: "Caught" (the car pulls up behind him) |

Both rows are ONE danger timer (`game.danger`) with a kind (`hurt` / `police`); a second hit while it runs ends the run, worded by the kind that was running. So a ride can end mid-chase (the chase goes on, and a bump on foot then means "Caught"), and grabbing a bike while hurt still ends the run on the next bump.

Bike (v1's only vehicle): pickup in a lane, about 1.6 times faster for a limited ride. Risk comes from speed (less reaction time), never from random accidents.
- One bike per level, parked early (40-80 m in) so the ride (250 m) ends inside the level. Run into it to grab it; a bar shows the ride left. ~6.6 s saved per ride against ~2 s per bump.
- The director (`js/level.js`) places the bike, in a free lane of the row before it, with 10 m clear road around it. Every gap overlapping a possible ride (bike to bike + 250 m + a 30 m tail for slowing down) passes rule 2 at BIKE speed, so riding is fast but always dodgeable. Skipping the bike makes that stretch a bit easier on foot.
- Braking after a ride is twice as quick as speeding up, so the 30 m tail is enough.
- One danger timer (M4.3): hurt on foot (4 s) or police chase on the bike (5 s); a second hit while either runs ends the run ("You didn't make it home" / "Caught").
- The police car (`js/police.js`) is visual only. The camera is ~4.9 m up and Hrishi 4 m ahead of it, so a car right behind him is mostly below the screen: only the front of a tall hood shows ("POLICE" across it, headlights lighting the road around him). The roof light bar is off-screen, so its flashing is drawn as red and blue light spilling up from the bottom corners. It follows his lane with a lag, drops back when the chase ends, and pulls up close when he's caught.

## Reward at home
Coins: 10 x roll x medal multiplier (bronze 1, silver 1.5, gold 2), only for reaching home; the running total is saved and shown on the title (revised in M5: an unsaved number rewards nothing). A homecoming tune generated in the browser with Web Audio from the run (roll = length, medal = mood, bike = a bell motif, time = melody seed), and a quote from our own list (about 30 lines, no repeat within 5 runs). Later: avatar shop for the coins, AI-generated music via a small backend (never an API key in the client).

## Sound (`js/audio.js`, M5.1)
- Everything made in code with Web Audio: oscillators and filtered noise through short envelopes, no sound files (same rule as the graphics).
- Browsers only allow sound to start inside a tap or key press, so every input handler calls `Sound.unlock()`; the first tap on the title (rolling the die) switches sound on.
- Mute: speaker button in the top-right corner (a tap on it does nothing else) or the M key; saved in the browser.
- Effects: a click on every face change of the tumbling die and a clack when it lands; a thud on a bump (plus a rattle on the bike); a bike bell on pickup; a two-note chime for each new level; a falling three-note sting on game over; a two-tone siren while the police chase (and briefly after being caught).
- `Sound.render(fn, seconds)` renders a sound into an offline context and returns its peak and loudness, so sounds can be checked without speakers.

## Homecoming tune (`js/tune.js`, M5.2)
- Composed from the run, written down as notes; `Sound.play` plays them through one bus, so leaving the home screen fades the tune out.
- Major key whose root rises with the medal (bronze C, silver D, gold E); chords I - V - vi - IV, then I; bass on the chord roots; a soft pad holds each chord.
- Melody: a seeded random walk on the pentatonic scale (no semitone clashes), snapped to a chord note on beats 1 and 3, kept within two octaves above the root. Rhythm patterns by medal: bronze long notes at 100 bpm, silver mixed at 116 bpm with hi-hats, gold quick at 132 bpm with hi-hats and kick, and a run up the chord before the last note.
- Length: 2-4 bars by roll plus an ending bar on the root: 5.5-12 s. The bike adds a bell ring-ring after bar 1 and on the last chord. The run time seeds the melody, so the same run always gives the same tune and different runs differ.
- `node tools/tune-check.js` checks it as a score; `tools/tune.html` plays any run's tune and draws its piano roll.

## Arriving home (M6.3)
- The road ends at Hrishi's house: two storeys facing up the street, a red door in the middle lane, every window lit, a hedge and a tree either side. It stands 30 m past the end of the route, so it comes into view about 60 m before the end of the last level. Past it the street becomes a lawn; buildings, streetlights and lane lines stop at its front.
- When the route ends the run time stops (the arrival never costs time). He moves to the middle lane and the street brakes on a smooth curve (a cubic Hermite from running speed to walking speed, 1.6-3.4 s) to a stop 2.5 m short of the door.
- The camera is fixed, so from there he walks on by himself at 1.8 m/s (`runner.z` grows) while the door swings open (latch click; the tune starts) and warm light spills onto the road. The doorway is a real hole in the wall: once he's through, he's drawn behind the front, so the frame and then the closing door (soft thud) hide him. Then the home screen fades in over the house.
- `houseGap`, `doorStop` and `walkSpeed` are in CFG.

## Daily challenge (`js/daily.js`, M7)
- One roll and one street per day, the same for everyone; play it as often as you like. Daily #1 is 2026-12-15; the day is the player's LOCAL date (like Wordle: everyone's new daily arrives at their own midnight).
- The date is hashed (FNV-1a plus a final mix) into a roll (uniform 1-6) and, separately, a street seed. The run is the ordinary game started with that seed: the director and the hazard modules use seeded generators and place things by route distance, never by time, so the frame rate can't change the street.
- Bump effects (which way a pedestrian or barrier is knocked, how cones scatter) use `Math.random`, not the street's generator: drawing from it during a bump changed every hazard after the first bump, so two players' streets drifted apart. `tools/daily-check.js` caught it and now guards it.
- On the title a button offers the other mode ("Daily #N: same street for everyone" / "Free roll instead"; D and F on a keyboard); tapping anywhere else rolls in the current mode, which stays chosen for the next roll, so retrying the daily is one tap. `?daily` opens the title in daily mode (the link people will share); `?date=YYYY-MM-DD` plays any day, as practice: only today's daily is saved, so an old day can't fill a gap in a streak.
- Title status (M7.3), under the mode button in either mode: "Daily #12: not played yet", "Daily #12: 2 tries, not home yet" or, with the day's squares, "Daily #12 done: 1:58.3 · Gold". Under it, in gold, the streak: days in a row whose daily you got home in (`Daily.streak`). Until today's is done it counts up to yesterday and says "3-day streak: get home today to keep it", so the streak doesn't vanish in the morning; it's gone once a day passes without getting home. Counted from the saved day records, so there is nothing extra to keep in step.
- A daily run doesn't touch the free-play bests and medals per roll: those are on a different street every time, so the two can't be compared.
- Each level gets a mark during the run: clean, ridden (took the bike, no bump), bumped (and survived) or ended (the run stopped there); levels not reached stay "none". Worse news wins within a level.
- The day's record (`lgh.daily.YYYY-MM-DD`): tries (every daily run started) and the best result: home beats not home, then faster, then further (`Daily.better`).
- The daily's end screens add "Daily #N · try 3 · today's best 1:58.3" and a Share button holding the day's squares. Share sends the day's BEST, not the last run:

  ```
  Let's Go Home #12 · 🎲4
  🥇 1:58.3 · par 2:01.9 · 3 tries
  🟩🟨🚲🟩
  https://hrishirajsonar.github.io/lets-go-home/?daily
  ```
  🟩 clean, 🟨 bumped, 🚲 ridden, 🟥 ended, ⬛ not reached; a day without reaching home reads "🏠 not yet · 2 of 4 levels". Nothing about lanes or positions. On a phone it opens the share sheet; on a computer it copies to the clipboard (with the older select-and-copy as a fallback where the clipboard API is refused).

## Home screen (M5.3)
Things arrive in order, so each gets its moment: the tune has started as the door opened (M6.3); the screen fades in (0.7 s), the medal pops (1.0 s), coins count up with a tick (1.4-2.3 s, at most one tick per 45 ms), the quote fades in (2.4 s). Under them: the medal line, time against par, best for the roll, bumps and the next medal to aim for. The coin total shows top left on the title screen. Quotes come from `js/quotes.js` (our own lines), never one of the last 5 shown.

## Visual style and tech
- 2D canvas drawn as a pseudo-3D road (lanes meet at the horizon; `scale = focal / z`). Fixed camera; only the runner moves between lanes.
- Sky moves from afternoon to sunset to dusk as Hrishi nears home (time of day = share of the route done). Three keyframes (`SKY_KEYS`) hold sky, haze, sun height and colour, a light colour, lit-window share and lamp brightness; values blend between them. The light colour multiplies every material colour (scenery, pedestrians, barriers, Hrishi); things that give off light (lit windows, streetlights, barricade lamps) skip it. Back on the title screen a new afternoon fades in.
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
- Riding (`riding` flag, M4.2): the same two-bone legs, solved toward the pedals instead of the road; the pedals turn once per 7 m. Hands go to the grips (elbow found like a knee, bent out and down), torso leans 0.5 rad, no running bob or arm swing. Getting on and off is a 0.25 s eased blend of foot targets, hips, arms and lean; the ridden bike fades in with it. The foot targets are blended in a separate vector, so the running gait keeps its own state and picks up where it left off.
- The ridden bike belongs to the rig, not to `js/bike.js`: seen from behind, its front parts (front wheel, bars, frame, cranks) go behind his legs and its rear wheel, mudguard and rear light go in front, so it has to be drawn in the middle of his own draw order. Wide bars with grips and brake levers showing past his hands sell "hands on the handlebar". He and the bike lean together into lane changes, pivoting at the rear tyre's contact with the road. The bike never turns red with the hurt tint; the rear light ignores the light of the hour.
- Dev tools: `tools/pose-sheet.html?speed=14&hurt=1&tint=0.3&ride=1` (one stride, or one crank turn, frame by frame), `node tools/arm-smoothness.js [speed] [hurt] [ride]` (hand motion per frame; spikes = popping).

## Pedestrians (`js/pedestrians.js`)
- Simple front-facing clipart figures (same outline style as Hrishi), not Hrishi's IK rig: they are obstacles seen for ~2 s, so readable beats detailed.
- Placed in rows handed out by `js/level.js` (see below). All walk at the same speed (1.4 m/s), so rows never merge. Sidestepping (level 3+) comes with M3.4.
- Seeded random generator for looks; positions come from the director.

## Levels (`js/level.js`)
- The director owns the route (roll x level length, 420 m = 30 s at base speed) and where every hazard row goes. Hazard modules only place, move and draw.
- Rule 1, free lane: a row blocks 1 or 2 lanes, never 3.
- Rule 2, reaction time: from every free lane of a row, a free lane of the next row must be reachable in reactTime (0.45 s) + laneTime (0.3 s) per lane crossed, at top speed (1.25x base). Gaps that are too short get stretched.
- Clear road at each level's end (20 m) and the next level's start (25 m); a banner names the level.
- Difficulty ramps with the level number (not the roll), level 1 -> level 6: speed 14 -> 17.5 m/s (+5% per level, cap 1.25x), row gaps 18-25 m -> 13-18 m, 2-lane rows 45% -> 70%. Rule 2 is checked at each level's own speed, so tighter settings mean more stretched gaps, never impossible ones.
- Sidestep (sidewalk levels from level 3): the director plans a 1-person row as "starts in lane A, ends in neighbouring lane B" and applies both rules to the final lanes. The pedestrian steps 50-60 m out over 0.7 s, so it's over by ~37 m at top speed; reacting from there takes at most 1.05 s (~20 m).
- `node tools/level-rows.js` checks the rules on 100k+ rows and runs a bot with those same human limits against real pedestrians and barriers, at each level's speed, once riding every bike it safely can and once skipping them: it must never be hit.
- Collision (`Peds.collide`): sideways overlap against `runner.x` (where Hrishi actually is, so a half-finished lane change still counts), and a SWEPT depth test (did the pedestrian pass through Hrishi's depth band during the frame?) so slow frames can't skip a hit. A pedestrian that was hit is marked and can't count again; it gets knocked aside and tips over. `node tools/collide.js` checks it.

## Decision log
| Decision | Why | Rejected |
|---|---|---|
| Keep the dice; it sets route length, two level types alternate | The dice is the game's identity | Six level types in v1 |
| Higher roll = bigger reward | A high roll must not feel like a punishment | Re-roll; per-second score |
| Lane changes only | Simple, works with swipes | Jump and slide |
| Second hit inside a timer ends the run | One-hit death makes players quit | Instant game over |
| Bike risk from speed, not random accidents | Random punishment feels unfair | Random accident chance |
| Director places the bike and plans its stretch at bike speed | Rows planned for running speed come too fast to dodge on the bike (0.46 s apart at level 6); planning the stretch keeps the reaction-time guarantee | Bike spawned anywhere, rows unchanged |
| Ride measured in metres, one bike per level, early | The director knows where a ride can happen; every roll can beat par | Ride in seconds; bikes from level 2 |
| Ridden bike drawn by the rig; parked bike by js/bike.js | From behind the bike sits both behind and in front of his legs, so only the rig can draw it in the right order; the parked one is a world object like a barrier | One bike module drawing both |
| One danger timer for hurt and police chase | Same rule, one code path; edge cases (ride ending mid-chase, grabbing a bike while hurt) settle themselves | Two separate timers |
| Police car seen as its hood at the screen bottom + light from the corners | From the high camera, a car right behind him is mostly off-screen; drawing it in the world keeps perspective and lane-following honest, and the corner glow stands in for the light bar | A full car drawn in screen space (would sit on top of the road in the wrong perspective) |
| Medals: gold by time first, then silver by no bumps | Par is a clean run on foot, so beating it means using the bike well; bumps already cost time, so they don't need a second penalty at gold | Gold only for a clean bike run (too strict: one bump on a ride would wipe out the reward for taking the risk) |
| Gold needs 0.5 s under par | A clean run on foot lands within hundredths of par either way; without a margin it could flicker between gold and silver | Strictly under par |
| Coins saved as a running total (revised in M5) | A number that vanishes when the tab closes rewards nothing; one storage key, and the shop can use it later | Coins not saved in v1 |
| Coins scale with roll and medal | Higher roll still pays more (design rule), and gold must be worth more than bronze | Roll only |
| Tune composed as data, played by the sound module | The music can be tested in Node without audio; the dev page draws what it plays | Composing and playing in one step |
| Pentatonic melody snapped to chord notes on strong beats | Random notes from a pentatonic scale rarely clash; snapping keeps melody and chords agreeing | Free random walk on the full major scale |
| The house is a world object past the end of the route | It comes into view on the last level and stays in perspective; no cut to a separate scene | A house drawn on the home screen |
| Arrival: street stops, then Hrishi walks in on his own | The camera is fixed and he always stands 4 m in front of it; scrolling the world into the door would fly the camera into the house | Scrolling the world all the way to the door |
| Doorway as a real hole in the wall; draw order hides him | The painter's algorithm already sorts by depth, so walking through the door and the door closing need no special cases | Fading him out (overlapping parts show through a half-transparent figure) |
| Run time stops at the end of the route | The arrival is a reward, not part of the race; par stays unchanged | Timing until the door closes |
| Daily by the player's local date | Everyone's daily changes at their own midnight; a UTC switch would come at odd hours | UTC date for everyone |
| Unlimited daily tries; the share will show the best and how many tries | Two bumps end a run, so one try is harsh; showing the tries keeps it honest | One try per day (Wordle) |
| Roll and street seed from separate hashes of the date | Knowing the roll says nothing about the street | One hash for both |
| Bump effects use Math.random, not the street's generator | Effects drawn from the street's generator shifted every later hazard, so streets differed after a bump | One generator for everything |
| Share the day's best, not the last run | The share is a day's result; a worse retry shouldn't replace a good one | Sharing the run just finished |
| Share sheet on phones, clipboard on computers | Phones share straight into chat apps; on a computer the share dialog is clumsy and pasting is what people do | Clipboard everywhere |
| Squares drawn in the canvas, emoji only in the text | Emoji look different on every system; the drawn squares match the game | Emoji drawn on the canvas |
| Daily records kept apart from free-play bests per roll | A free-play best is on a different street each time | Mixing them |
| Pause a run when the page is hidden; resume only on a tap | Coming back straight into a moving street means a bump before you've looked; sound keeps playing in the background otherwise | Keep running (the browser throttles it anyway); auto-resume on return |
| Prompts say "Tap" on touch screens, "Press Space" with a keyboard (`pointer: coarse`) | "Tap or press Space" reads as noise on a phone | One text for everyone |
| Tab and home-screen icon drawn in code at startup | Keeps the no-image-files rule; the same drawing scales to 64 and 180 px | An icon file |
| Deploy on GitHub Pages | Free, serves the repo as it is (no build step), every push updates the game | Netlify / Vercel (another account for the same result) |
| Streak = days in a row at home, counted from the day records | Getting home is the daily's goal; counting from the records means no second number to fall out of step | A stored streak counter; counting days merely played |
| Streak stays alive until today ends | Showing 0 in the morning before you've played would feel like a punishment | Streak broken at midnight until you play |
| ?date= runs of other days aren't saved | Otherwise an old day could be replayed to fill a gap in the streak | Saving every date played |
| Daily challenge as its own milestone (M7) | It's a feature, not polish; M6 gets the game onto phones sooner | Daily challenge inside M6 |
| Sound module named `Sound` | `window.Audio` is the browser's own <audio> constructor; shadowing it breaks code that expects it | `Audio` |
| Siren and all sound in M5 | Audio needs a first tap and a mute button; build that once with the homecoming tune | Siren in M4 |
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
| Level length in distance, not time | With no score, a bump has to cost something; limping slower makes the level take longer | 30 s timer per level |
| Clear stretch + banner between levels | Readable pacing; hazards of two levels never overlap, so the free-lane rule can't break at the seam | Continuous hazards |
| One owner for row patterns: js/level.js | Two hazard types (pedestrians, barriers) must obey the same free-lane and reaction-time rules | Each hazard module spawning its own rows |
| Reaction-time rule between rows | A free lane two lanes away needs two swipes; at top speed that needs a bigger gap | Only "one free lane per row" |
| Sidestep only from 1-person rows, decided while far away | Keeps a free lane and stays readable | Random sidesteps anywhere |
| Dusk as a light colour multiplied into every colour (revised in M3.5) | Characters darken with the street; lamps and windows can skip it and still sit in the right draw order | One multiply overlay: lights drawn after it would paint over people in front of them, and it darkened the sunset glow too |
| Roll again after game over | The roll is part of every attempt | Keep the same roll; straight back into a run (M2.4 behaviour) |
| Time shown only at home, not ticking during the run | Matches "no score ticking"; you can't speed up, so a live clock gives nothing to act on | Live timer on screen |
| Par + best per roll | Times from different rolls can't be compared; par makes any roll readable | One global best time |
| Game time, not wall clock | dt is capped at 0.05 s, so slow devices run in slow motion; wall time would punish them | performance.now() difference |
| Result decided before the die animates | Randomness in one place; ?roll=N can force it; the tumble is only theatre | Result read from the animation |
| Barriers fill most of the lane (collision half-width 0.85 m) | A barricade across a lane is wide; a late or half-finished lane change should still hit | Narrow hitboxes like pedestrians |
| Barriers and pedestrians share one API shape | The game dispatches rows by level type with one line; tests treat both the same | Barriers as a special kind of pedestrian |
| Difficulty by level number, not by roll | Level 3 means the same thing in every run; a low roll is a gentler route home | Scaling with the share of the route done |
| Sidesteps planned by the director, finished far away | The rules stay provable on final lanes; the player gets a full reaction window after the step | Random sidesteps decided by each pedestrian |
| Test bot only sees where people are, not the plan | A bot that knows the final lanes would pass even if sidesteps were unfair | Bot reading the director's row data |
| Pedestrians as simple clipart, not Hrishi's rig | Many on screen, seen briefly, need to read clearly | Reusing the IK skeleton |
| Character first, then game (plan B) | A decent runner with a game beats a perfect runner with nothing to do | Full animation-state system first |

## Milestones
- [x] M1 Road and runner (plus character rebuild)
- [x] M2 Pedestrians: spawning, collision, bump, injured limp, game over
  - [x] M2.1 Pedestrians spawn in rows and walk toward Hrishi (no collision yet)
  - [x] M2.2 Collision (red edge flash as placeholder feedback)
  - [x] M2.3 Bump: stumble, injured limp and 4 s timer, pedestrian thrown toward the camera
  - [x] M2.4 Game over and restart: Hrishi slows to a stop and stands, pedestrians freeze, screen fades in; tap restarts straight into a run
- [x] M3 Dice and levels: roll screen, level progression, construction level, difficulty ramp, sky change
  - [x] M3.1 Levels: js/level.js owns the level list, row patterns, free-lane and reaction-time rules; progress HUD, level banner, breaks, placeholder home screen; dev roll via ?roll=N
  - [x] M3.2 Dice: roll on the title screen (js/dice.js); after game over or home you roll again; run time, par and best per roll on the home screen
  - [x] M3.3 Construction: fixed barriers (js/barriers.js), levels alternate
  - [x] M3.4 Difficulty: speed +5%/level (cap 1.25x), tighter gaps, more 2-lane rows, sidestepping from level 3
  - [x] M3.5 Sky: afternoon -> sunset -> dusk via a light colour applied to every colour; lit windows and streetlights
- [x] M4 Bike: pickup, speed boost, police chase
  - [x] M4.1 Pickup and ride: js/bike.js, one bike per level, 1.6x for 250 m, ride bar; stretch planned at bike speed (Hrishi still runs: placeholder)
  - [x] M4.2 Riding pose: Hrishi pedals using his leg IK, hands on the bars, getting on and off blends
  - [x] M4.3 Police chase: a hit on the bike starts a 5 s chase (car, lights, bar); one danger timer; "Caught"
  - [x] M4.4 Medals: gold under par, silver clean, bronze home; best medal per roll on the title
- [x] M5 Home: coins, quote, generated homecoming tune
  - [x] M5.1 Sound: js/audio.js, switched on by the first tap, mute button, effects, siren
  - [x] M5.2 Homecoming tune: js/tune.js composes it from the run; Node test and tune lab
  - [x] M5.3 Coins and quote: coins counting up, saved total on the title, our own quotes, home screen rearranged
- [ ] M6 Polish and deploy: shareable link, phone test, arriving home
  - [x] M6.1 Phone ready: touch-aware wording, full visible height (100dvh), safe areas for notches, pause when hidden (sound off, tap to carry on), ?fps=1 counter, tab icon drawn in code
  - [x] M6.2 Deploy: GitHub Pages from main (https://hrishirajsonar.github.io/lets-go-home/), play link in the README, phone test checklist (docs/phone-test.md)
  - [x] M6.3 Arriving home: the road ends at Hrishi's house; he walks to the door, it opens with warm light, then the home screen
  - [ ] M6.4 Fixes from the phone test
- [x] M7 Daily challenge: seed from the date (same roll and street for everyone), Wordle-style share line
  - [x] M7.1 Daily run: js/daily.js (date -> roll and seed), Daily #N button and D/F keys on the title, ?daily and ?date=, bump effects off the street generator; tools/daily-check.js
  - [x] M7.2 Result and share: per-level squares (clean / bumped / ridden / ended), today's best and tries, share button (share sheet or clipboard)
  - [x] M7.3 Title status and streak: today's daily (not played / tries / done with squares, time and medal) and the streak on the title; only today's daily is saved

## Working style
Hrishi is the product owner and co-developer. Teach while building: explain architecture, trade-offs and implementation choices. Small milestones, each working before the next. Challenge weak or overcomplicated ideas. Meaningful Git commits; keep this file and the README updated.
