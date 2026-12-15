// Dev test: the level director's rules.
//   node tools/level-rows.js
// Uses the same numbers as CFG in index.html. For every roll (1..6) and many seeds:
//   1. FREE LANE: no row blocks 3 lanes
//   2. REACTION TIME: from every free lane of a row, a free lane of the next row is reachable
//      in reactTime + lanes * laneTime at top speed
//   3. CLEAR STRETCHES: no row in a level's first/last metres; every level gets rows
//   4. HOME: the run ends after roll * levelLength metres
// Then a BOT plays at top speed with the same limits the rule assumes (reacts reactTime after
// a row passes, crosses one lane per laneTime) against real pedestrians. It must never be hit.
const fs = require('fs'), path = require('path');
const load = (f, name) => eval(fs.readFileSync(path.join(__dirname, '..', f), 'utf8') + `;globalThis.${name}=${name};`);
load('js/level.js', 'Level'); load('js/pedestrians.js', 'Peds'); load('js/barriers.js', 'Barriers');

const BASE = 14, TOP = BASE * 1.25, LANE_W = 2.2, PZ = 4;
const OPTS = { levelLength: 30 * BASE, firstRowAt: 60, startClear: 25, endClear: 20, spawnZ: 90,
               gapMin: 18, gapMax: 25, twoLaneChance: 0.45, topSpeed: TOP, reactTime: 0.45, laneTime: 0.3,
               types: ['sidewalk', 'construction'] };
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };

// ---- rules on the generated rows ----
let rows = 0, three = 0, tight = 0, inClear = 0, emptyLevels = 0, badHome = 0, minSlack = Infinity;
for (let roll = 1; roll <= 6; roll++) {
  for (let seed = 1; seed <= 300; seed++) {
    Level.start({ ...OPTS, roll, seed });
    const all = [];
    for (let d = 0; d < roll * OPTS.levelLength + 50; d += 1) all.push(...Level.update(1));
    if (!Level.state().home) badHome++;
    const perLevel = new Array(roll).fill(0);
    all.forEach((r, i) => {
      rows++; perLevel[r.level]++;
      if (r.lanes.length > 2) three++;
      const lvStart = r.level * OPTS.levelLength, lvEnd = lvStart + OPTS.levelLength;
      const first = r.level === 0 ? OPTS.firstRowAt : lvStart + OPTS.startClear;
      if (r.pos < first - 1e-6 || r.pos > lvEnd - OPTS.endClear + 1e-6) inClear++;
      const prev = all[i - 1];
      if (prev && prev.level === r.level) {
        const have = (r.pos - prev.pos) / TOP, need = Level.neededTime(prev.free, r.free);
        minSlack = Math.min(minSlack, have - need);
        if (have + 1e-9 < need) tight++;
      }
    });
    emptyLevels += perLevel.filter((n) => n === 0).length;
  }
}
check('free lane: no row blocks 3 lanes', three === 0, `(${rows} rows)`);
check('reaction time: every gap is long enough', tight === 0, `(smallest spare time ${minSlack.toFixed(3)} s)`);
check('clear stretches: no rows at level starts/ends', inClear === 0);
check('every level has rows', emptyLevels === 0);
check('home after roll x levelLength metres', badHome === 0);

// ---- bot with human limits against real pedestrians and barriers ----
let botHits = 0, botRuns = 0; const typesSeen = new Set();
const dt = 1 / 60, laneSpeed = LANE_W / OPTS.laneTime;
for (let roll of [2, 6]) {
  for (let seed = 1; seed <= 40; seed++) {
    Level.start({ ...OPTS, roll, seed }); Peds.reset({ seed }); Barriers.reset({ seed });
    const upcoming = [];                       // rows handed out, not yet passed
    let x = 0, target = 0, waitUntil = 0, t = 0;
    const plan = () => {                       // head for the free lane of the next row nearest to x
      const next = upcoming[0];
      if (next) target = next.free.reduce((b, l) => (Math.abs(l * LANE_W - x) < Math.abs(b * LANE_W - x) ? l : b));
    };
    while (!Level.state().home) {
      t += dt;
      for (const row of Level.update(TOP * dt)) {
        (row.type === 'construction' ? Barriers : Peds).spawn(row.z, row.lanes, row.id);
        typesSeen.add(row.type); upcoming.push(row); if (upcoming.length === 1) plan();
      }
      Peds.update(dt, TOP); Barriers.update(dt, TOP);
      // a row has passed once all its pedestrians are behind Hrishi
      const hazards = [...Peds.list, ...Barriers.list];
      if (upcoming.length && !hazards.some((p) => p.row === upcoming[0].id && p.z > PZ - 0.5)) {
        upcoming.shift(); waitUntil = t + OPTS.reactTime;
      }
      if (t >= waitUntil) plan();
      const tx = target * LANE_W;
      x += Math.sign(tx - x) * Math.min(Math.abs(tx - x), laneSpeed * dt);
      if (Peds.collide(x, PZ, 0.22, 0.3) || Barriers.collide(x, PZ, 0.22, 0.3)) botHits++;
    }
    botRuns++;
  }
}
check('bot with human limits is never hit (sidewalk + construction)', botHits === 0 && typesSeen.size === 2,
      `(${botRuns} runs, ${botHits} hits, level types: ${[...typesSeen].join(', ')})`);

process.exit(failed ? 1 : 0);
