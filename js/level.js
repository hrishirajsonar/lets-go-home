// =====================================================================
// LEVEL — the level director. Owns the route home and the hazard rows.
//
//   start(opts)        new run: opts.roll levels, seeded patterns
//   update(dRoad)      Hrishi moved dRoad metres along the road; returns the rows that
//                      should appear now: [{ id, pos, z, lanes, level, type }]
//                      (lanes = the BLOCKED lanes, -1 / 0 / 1)
//   state()            { index, count, type, levelFrac, totalFrac, home }
//
// The director decides WHERE hazards go; the hazard modules (js/pedestrians.js, later
// js/barriers.js) only decide what they look like and how they move. That keeps the two
// rules in one place:
//   1. FREE LANE: a row blocks 1 or 2 lanes, never 3.
//   2. REACTION TIME: from any free lane of one row, a free lane of the next row must be
//      reachable in time. Each lane to cross costs laneTime seconds, plus reactTime to
//      notice. If the random gap is too short for that, the gap is stretched.
//
// Positions: a row's `pos` is a distance along the road, measured like `dRoad`. The row is
// handed out when it is spawnZ metres ahead; its z (distance from the camera) is pos - run.
// Pedestrians also walk toward Hrishi, but that doesn't change WHEN rows reach him relative
// to each other: every row is spawned at the same z and moves the same way.
// Nothing here reads game globals.
// =====================================================================
const Level = (() => {
  "use strict";

  const OPT = {
    roll: 3,
    levelLength: 420,    // metres per level (~30 s at base speed)
    types: ["sidewalk"], // repeats: ["sidewalk", "construction"] alternates
    firstRowAt: 60,      // first row of the run: a moment to settle in
    startClear: 25,      // clear road at the start of each later level (after the banner)
    endClear: 20,        // clear road at the end of each level
    spawnZ: 90,          // rows are handed out this far ahead (inside the fog)
    gapMin: 18, gapMax: 25,
    twoLaneChance: 0.45,
    topSpeed: 17.5,      // fastest road speed the rows must be dodgeable at (m/s)
    reactTime: 0.45,     // seconds to notice a row
    laneTime: 0.3,       // seconds per lane crossed (swipe + slide)
    seed: 1,
  };

  let seed = 1;
  function rnd() {                                       // mulberry32, same as js/pedestrians.js
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  let run = 0, total = 0, rowId = 0, pending = null, prev = null;

  function start(opts) {
    Object.assign(OPT, opts || {});
    seed = OPT.seed | 0;
    run = 0; rowId = 0; prev = null;
    total = OPT.roll * OPT.levelLength;
    pending = makeRow(null, OPT.firstRowAt);
  }

  const levelAt = (pos) => Math.min(OPT.roll - 1, Math.floor(pos / OPT.levelLength));
  const typeOf = (i) => OPT.types[i % OPT.types.length];

  // Seconds needed between two rows (rule 2): the worst free lane of the earlier row,
  // moving to the nearest free lane of the later row.
  function neededTime(prevFree, free) {
    let worst = 0;
    for (const a of prevFree) {
      let best = Infinity;
      for (const b of free) best = Math.min(best, OPT.reactTime + Math.abs(a - b) * OPT.laneTime);
      worst = Math.max(worst, best);
    }
    return worst;
  }

  // Build the next row after `after` (null = first row of a level, placed at `at`).
  function makeRow(after, at) {
    const lanes = [-1, 0, 1];
    for (let i = 2; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [lanes[i], lanes[j]] = [lanes[j], lanes[i]]; }
    const count = rnd() < OPT.twoLaneChance ? 2 : 1;             // rule 1: never 3
    const blocked = lanes.slice(0, count), free = lanes.slice(count);
    let pos = at;
    if (after) {
      const gap = OPT.gapMin + rnd() * (OPT.gapMax - OPT.gapMin);
      const need = neededTime(after.free, free) * OPT.topSpeed;  // rule 2, as a distance
      pos = after.pos + Math.max(gap, need);
    }
    // keep rows out of the clear stretches; past a level's end, start the next level fresh
    // measure against the level we're filling (a long gap can carry pos past its end)
    const lv = after ? after.level : levelAt(pos), lvEnd = (lv + 1) * OPT.levelLength;
    if (pos > lvEnd - OPT.endClear) {
      if (lv + 1 >= OPT.roll) return null;                       // that was the last level
      return makeRow(null, lvEnd + OPT.startClear);
    }
    return { id: rowId++, pos, lanes: blocked, free, level: lv, type: typeOf(lv) };
  }

  function update(dRoad) {
    run += dRoad;
    const out = [];
    while (pending && pending.pos - run < OPT.spawnZ) {
      pending.z = pending.pos - run;
      out.push(pending);
      prev = pending;
      pending = makeRow(prev, 0);
    }
    return out;
  }

  function state() {
    const home = run >= total;
    const index = home ? OPT.roll - 1 : levelAt(run);
    return {
      index, count: OPT.roll, type: typeOf(index), home,
      levelFrac: home ? 1 : (run - index * OPT.levelLength) / OPT.levelLength,
      totalFrac: Math.min(1, run / total),
    };
  }

  return { start, update, state, neededTime, opt: OPT };
})();
