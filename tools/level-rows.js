// Dev test: the level director's rules, with the difficulty ramp.
//   node tools/level-rows.js
// Uses the same numbers as CFG in index.html. For every roll (1..6) and many seeds:
//   1. FREE LANE: no row blocks 3 lanes
//   2. REACTION TIME: from every free lane of a row, a free lane of the next row is reachable
//      in reactTime + lanes * laneTime, at THAT level's speed
//   3. CLEAR STRETCHES: no row in a level's first/last metres; every level gets rows
//   4. HOME: the run ends after roll * levelLength metres
//   5. SIDESTEPS: only in sidewalk levels from level 3, only 1-person rows, only to a neighbour lane
//   6. BIKES: one per level, in a free lane of the row before it, clear road around it, and the
//      whole ride (+ tail) inside its level; gaps overlapping a ride pass rule 2 at BIKE speed
// Then a BOT plays every level at its own speed with human limits: it only sees where people
// actually ARE (not where the director plans to put them), waits reactTime after anything
// changes, and crosses one lane per laneTime. It must never be hit, and every sidestep must be
// over at least 25 m before reaching Hrishi. It plays twice: once grabbing every bike it can
// reach safely (speed and easing as in the game), once ignoring bikes.
const fs = require('fs'), path = require('path');
const load = (f, name) => eval(fs.readFileSync(path.join(__dirname, '..', f), 'utf8') + `;globalThis.${name}=${name};`);
load('js/level.js', 'Level'); load('js/pedestrians.js', 'Peds'); load('js/barriers.js', 'Barriers'); load('js/bike.js', 'Bike');

const BASE = 14, LANE_W = 2.2, PZ = 4;
const speedMul = (i) => Math.min(1.25, 1 + 0.05 * i);
const OPTS = { levelLength: 30 * BASE, firstRowAt: 60, startClear: 25, endClear: 20, spawnZ: 90,
               baseSpeed: BASE, speedMul, gapMin: [18, 13], gapMax: [25, 18], twoLaneChance: [0.45, 0.7],
               sidestepFrom: 3, sidestepChance: [0.4, 0.7], reactTime: 0.45, laneTime: 0.3,
               types: ['sidewalk', 'construction'],
               bikeMul: 1.6, rideLength: 250, rideTail: 30, bikeFrom: [40, 80], bikeClear: 10 };
const EASE = 3;                                   // CFG.speedEase; braking is twice as quick
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };

// ---- rules on the generated rows ----
let rows = 0, three = 0, tight = 0, inClear = 0, emptyLevels = 0, badHome = 0, minSlack = Infinity;
let steps = 0, badSteps = 0, bikeLevels = 0, badBikes = 0, bikeGaps = 0;
const twoLaneShare = [0, 0, 0, 0, 0, 0].map(() => ({ two: 0, all: 0 }));
for (let roll = 1; roll <= 6; roll++) {
  for (let seed = 1; seed <= 300; seed++) {
    Level.start({ ...OPTS, roll, seed });
    const out = [];
    for (let d = 0; d < roll * OPTS.levelLength + 50; d += 1) out.push(...Level.update(1));
    const all = out.filter((r) => r.type !== 'bike'), bikes = out.filter((r) => r.type === 'bike');
    const stretch = (b) => [b.pos, b.pos + OPTS.rideLength + OPTS.rideTail];
    const ridden = (a, b) => bikes.some((k) => a < stretch(k)[1] && b > stretch(k)[0]);
    // bike rules
    for (let lv = 0; lv < roll; lv++) {
      const mine = bikes.filter((b) => b.level === lv);
      if (mine.length !== 1) { badBikes++; continue; }
      bikeLevels++;
      const b = mine[0], lvEnd = (lv + 1) * OPTS.levelLength;
      const before = all.filter((r) => r.pos < b.pos).pop(), near = all.filter((r) => Math.abs(r.pos - b.pos) < OPTS.bikeClear - 1e-6);
      if (stretch(b)[1] > lvEnd - OPTS.endClear + 1e-6 || near.length || !before || !before.free.includes(b.lane)) badBikes++;
    }
    if (!Level.state().home) badHome++;
    const perLevel = new Array(roll).fill(0);
    all.forEach((r, i) => {
      rows++; perLevel[r.level]++;
      twoLaneShare[r.level].all++; if (r.lanes.length === 2) twoLaneShare[r.level].two++;
      if (r.lanes.length > 2) three++;
      const lvStart = r.level * OPTS.levelLength, lvEnd = lvStart + OPTS.levelLength;
      const first = r.level === 0 ? OPTS.firstRowAt : lvStart + OPTS.startClear;
      if (r.pos < first - 1e-6 || r.pos > lvEnd - OPTS.endClear + 1e-6) inClear++;
      if (r.from !== undefined) {
        steps++;
        if (r.type !== 'sidewalk' || r.level + 1 < 3 || r.lanes.length !== 1 || Math.abs(r.from - r.lanes[0]) !== 1) badSteps++;
      }
      const prev = all[i - 1];
      if (prev && prev.level === r.level) {
        const onBike = ridden(prev.pos, r.pos); if (onBike) bikeGaps++;
        const have = (r.pos - prev.pos) / (BASE * speedMul(r.level) * (onBike ? OPTS.bikeMul : 1)), need = Level.neededTime(prev.free, r.free);
        minSlack = Math.min(minSlack, have - need);
        if (have + 1e-9 < need) tight++;
      }
    });
    emptyLevels += perLevel.filter((n) => n === 0).length;
  }
}
check('free lane: no row blocks 3 lanes', three === 0, `(${rows} rows)`);
check('reaction time at each level\'s speed (bike speed near bikes): every gap is long enough', tight === 0, `(smallest spare time ${minSlack.toFixed(3)} s, ${bikeGaps} gaps at bike speed)`);
check('one bike per level: reachable, clear road around it, ride ends inside the level', badBikes === 0 && bikeLevels > 0, `(${bikeLevels} bikes)`);
check('clear stretches: no rows at level starts/ends', inClear === 0);
check('every level has rows', emptyLevels === 0);
check('home after roll x levelLength metres', badHome === 0);
check('sidesteps only in sidewalk levels 3+, 1-person rows, to a neighbour lane', steps > 0 && badSteps === 0, `(${steps} sidesteps)`);
const share = twoLaneShare.map((s) => (100 * s.two / s.all).toFixed(0) + '%');
check('2-lane rows get more common level by level', twoLaneShare[5].two / twoLaneShare[5].all > twoLaneShare[0].two / twoLaneShare[0].all, `(levels 1-6: ${share.join(' ')})`);

// ---- fair bot: human limits, sees only where people actually are ----
let minStepDone = Infinity, stepsSeen = 0;
const bot = { ride: { hits: 0, runs: 0, rides: 0, bikes: 0 }, skip: { hits: 0, runs: 0, rides: 0, bikes: 0 } };
const dt = 1 / 60, laneSpeed = LANE_W / OPTS.laneTime;
for (const mode of ['ride', 'skip']) for (let roll of [3, 6]) {
  for (let seed = 1; seed <= 40; seed++) {
    Level.start({ ...OPTS, roll, seed }); Peds.reset({ seed }); Barriers.reset({ seed }); Bike.reset({});
    let x = 0, target = 0, waitUntil = 0, t = 0, seen = '', speed = BASE, ride = 0;
    const stepping = new Set();
    while (!Level.state().home) {
      t += dt;
      const want = BASE * speedMul(Level.state().index) * (ride > 0 ? OPTS.bikeMul : 1);
      speed += (want - speed) * Math.min(1, dt * (speed > want ? 2 * EASE : EASE));   // as in the game
      if (ride > 0) ride = Math.max(0, ride - speed * dt);
      for (const row of Level.update(speed * dt)) {
        if (row.type === 'bike') { Bike.spawn(row.z, row.lane, row.id); bot[mode].bikes++; }
        else (row.type === 'construction' ? Barriers : Peds).spawn(row.z, row.lanes, row.id, row.from);
      }
      Peds.update(dt, speed); Barriers.update(dt, speed); Bike.update(dt, speed);
      for (const p of Peds.list) {               // record how far away each sidestep finishes
        if (p.stepTo !== null && p.lane === p.stepTo && !stepping.has(p)) { stepping.add(p); minStepDone = Math.min(minStepDone, p.z); stepsSeen++; }
      }
      // what the bot can SEE: the nearest row ahead that hasn't passed, by where its hazards are now
      const ahead = [...Peds.list, ...Barriers.list].filter((h) => !h.hit && h.z > PZ - 0.5);
      if (ahead.length) {
        const nearestRow = ahead.reduce((a, b) => (b.z < a.z ? b : a)).row;
        const blocked = new Set(ahead.filter((h) => h.row === nearestRow).map((h) => h.lane));
        const view = nearestRow + ':' + [...blocked].sort().join(',');
        if (view !== seen) { seen = view; waitUntil = Math.max(waitUntil, t + OPTS.reactTime); }   // something changed: react
        if (t >= waitUntil) {
          const free = [-1, 0, 1].filter((l) => !blocked.has(l));
          target = free.reduce((b, l) => (Math.abs(l * LANE_W - x) < Math.abs(b * LANE_W - x) ? l : b));
          // ride mode: a bike parked just behind this row, in one of its free lanes? Go there
          // instead, but only if that lane can still be reached before the row arrives.
          const rowZ = Math.min(...ahead.filter((h) => h.row === nearestRow).map((h) => h.z));
          const bike = mode === 'ride' && ride <= 0 && Bike.list.find((b) => !b.taken && b.z > rowZ);
          if (bike && free.includes(bike.lane) && Math.abs(bike.lane * LANE_W - x) / laneSpeed < (rowZ - PZ - 0.5) / speed) target = bike.lane;
        }
      }
      const tx = target * LANE_W;
      x += Math.sign(tx - x) * Math.min(Math.abs(tx - x), laneSpeed * dt);
      if (Peds.collide(x, PZ, 0.22, 0.3) || Barriers.collide(x, PZ, 0.22, 0.3)) bot[mode].hits++;
      if (mode === 'ride' && ride <= 0 && Bike.collide(x, PZ, 0.22, 0.3)) { ride = OPTS.rideLength; bot[mode].rides++; }
    }
    bot[mode].runs++;
  }
}
const b1 = bot.ride, b2 = bot.skip;
check('fair bot grabbing bikes is never hit (all levels, bike speed)', b1.hits === 0 && b1.rides > b1.bikes * 0.5, `(${b1.runs} runs, rode ${b1.rides} of ${b1.bikes} bikes, ${b1.hits} hits)`);
check('fair bot skipping bikes is never hit (all levels, own speeds)', b2.hits === 0, `(${b2.runs} runs, ${b2.hits} hits)`);
check('every sidestep is over 25 m+ before Hrishi', stepsSeen > 0 && minStepDone >= 25, `(${stepsSeen} sidesteps, closest finished at ${minStepDone.toFixed(1)} m)`);

process.exit(failed ? 1 : 0);
