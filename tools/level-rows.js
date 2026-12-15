// Dev test: the level director's rules, with the difficulty ramp.
//   node tools/level-rows.js
// Uses the same numbers as CFG in index.html. For every roll (1..6) and many seeds:
//   1. FREE LANE: no row blocks 3 lanes
//   2. REACTION TIME: from every free lane of a row, a free lane of the next row is reachable
//      in reactTime + lanes * laneTime, at THAT level's speed
//   3. CLEAR STRETCHES: no row in a level's first/last metres; every level gets rows
//   4. HOME: the run ends after roll * levelLength metres
//   5. SIDESTEPS: only in sidewalk levels from level 3, only 1-person rows, only to a neighbour lane
// Then a BOT plays every level at its own speed with human limits: it only sees where people
// actually ARE (not where the director plans to put them), waits reactTime after anything
// changes, and crosses one lane per laneTime. It must never be hit, and every sidestep must be
// over at least 25 m before reaching Hrishi.
const fs = require('fs'), path = require('path');
const load = (f, name) => eval(fs.readFileSync(path.join(__dirname, '..', f), 'utf8') + `;globalThis.${name}=${name};`);
load('js/level.js', 'Level'); load('js/pedestrians.js', 'Peds'); load('js/barriers.js', 'Barriers');

const BASE = 14, LANE_W = 2.2, PZ = 4;
const speedMul = (i) => Math.min(1.25, 1 + 0.05 * i);
const OPTS = { levelLength: 30 * BASE, firstRowAt: 60, startClear: 25, endClear: 20, spawnZ: 90,
               baseSpeed: BASE, speedMul, gapMin: [18, 13], gapMax: [25, 18], twoLaneChance: [0.45, 0.7],
               sidestepFrom: 3, sidestepChance: [0.4, 0.7], reactTime: 0.45, laneTime: 0.3,
               types: ['sidewalk', 'construction'] };
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };

// ---- rules on the generated rows ----
let rows = 0, three = 0, tight = 0, inClear = 0, emptyLevels = 0, badHome = 0, minSlack = Infinity;
let steps = 0, badSteps = 0;
const twoLaneShare = [0, 0, 0, 0, 0, 0].map(() => ({ two: 0, all: 0 }));
for (let roll = 1; roll <= 6; roll++) {
  for (let seed = 1; seed <= 300; seed++) {
    Level.start({ ...OPTS, roll, seed });
    const all = [];
    for (let d = 0; d < roll * OPTS.levelLength + 50; d += 1) all.push(...Level.update(1));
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
        const have = (r.pos - prev.pos) / (BASE * speedMul(r.level)), need = Level.neededTime(prev.free, r.free);
        minSlack = Math.min(minSlack, have - need);
        if (have + 1e-9 < need) tight++;
      }
    });
    emptyLevels += perLevel.filter((n) => n === 0).length;
  }
}
check('free lane: no row blocks 3 lanes', three === 0, `(${rows} rows)`);
check('reaction time at each level\'s speed: every gap is long enough', tight === 0, `(smallest spare time ${minSlack.toFixed(3)} s)`);
check('clear stretches: no rows at level starts/ends', inClear === 0);
check('every level has rows', emptyLevels === 0);
check('home after roll x levelLength metres', badHome === 0);
check('sidesteps only in sidewalk levels 3+, 1-person rows, to a neighbour lane', steps > 0 && badSteps === 0, `(${steps} sidesteps)`);
const share = twoLaneShare.map((s) => (100 * s.two / s.all).toFixed(0) + '%');
check('2-lane rows get more common level by level', twoLaneShare[5].two / twoLaneShare[5].all > twoLaneShare[0].two / twoLaneShare[0].all, `(levels 1-6: ${share.join(' ')})`);

// ---- fair bot: human limits, sees only where people actually are ----
let botHits = 0, botRuns = 0, minStepDone = Infinity, stepsSeen = 0;
const dt = 1 / 60, laneSpeed = LANE_W / OPTS.laneTime;
for (let roll of [3, 6]) {
  for (let seed = 1; seed <= 40; seed++) {
    Level.start({ ...OPTS, roll, seed }); Peds.reset({ seed }); Barriers.reset({ seed });
    let x = 0, target = 0, waitUntil = 0, t = 0, seen = '';
    const stepping = new Set();
    while (!Level.state().home) {
      t += dt;
      const speed = BASE * speedMul(Level.state().index);
      for (const row of Level.update(speed * dt)) (row.type === 'construction' ? Barriers : Peds).spawn(row.z, row.lanes, row.id, row.from);
      Peds.update(dt, speed); Barriers.update(dt, speed);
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
        }
      }
      const tx = target * LANE_W;
      x += Math.sign(tx - x) * Math.min(Math.abs(tx - x), laneSpeed * dt);
      if (Peds.collide(x, PZ, 0.22, 0.3) || Barriers.collide(x, PZ, 0.22, 0.3)) botHits++;
    }
    botRuns++;
  }
}
check('fair bot with human limits is never hit (all levels, own speeds)', botHits === 0, `(${botRuns} runs, ${botHits} hits)`);
check('every sidestep is over 25 m+ before Hrishi', stepsSeen > 0 && minStepDone >= 25, `(${stepsSeen} sidesteps, closest finished at ${minStepDone.toFixed(1)} m)`);

process.exit(failed ? 1 : 0);
