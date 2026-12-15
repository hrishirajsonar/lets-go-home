// =====================================================================
// LEVEL — the level director. Owns the route home and the hazard rows.
//
//   start(opts)        new run: opts.roll levels, seeded patterns
//   update(dRoad)      Hrishi moved dRoad metres along the road; returns the rows that
//                      should appear now: [{ id, pos, z, lanes, free, level, type, from }]
//                      (lanes = the BLOCKED lanes, -1 / 0 / 1; from = a sidestepper's
//                      starting lane, see SIDESTEP below). A bike pickup comes through the
//                      same list as { id, pos, z, type: "bike", lane, level }.
//   state()            { index, count, type, levelFrac, totalFrac, home }
//   params(i)          difficulty of level i (0-based): gaps, 2-lane chance, sidestep chance
//
// The director decides WHERE hazards go; the hazard modules (js/pedestrians.js, later
// js/barriers.js) only decide what they look like and how they move. That keeps the two
// rules in one place:
//   1. FREE LANE: a row blocks 1 or 2 lanes, never 3.
//   2. REACTION TIME: from any free lane of one row, a free lane of the next row must be
//      reachable in time. Each lane to cross costs laneTime seconds, plus reactTime to
//      notice. If the random gap is too short for that, the gap is stretched.
//
// DIFFICULTY ramps with the level number (not the roll): level i runs at
// baseSpeed * speedMul(i), and gaps shrink / 2-lane rows grow from the first level to the
// sixth. Rule 2 is always checked at that level's own speed, so tighter levels just mean
// the rule stretches more gaps.
//
// SIDESTEP (sidewalk levels from level 3): a 1-person row can be planned as "starts in lane
// A, steps into neighbouring lane B". The rules are applied to the FINAL lanes. A 1-person
// row leaves 2 lanes free, so after the step one is still free (rule 1). js/pedestrians.js
// makes the step happen far away (50-60 m), so it is over well before the row arrives.
//
// BIKE (M4): one bike per level, parked in a lane early in the level. Riding it is
// bikeMul times faster for rideLength metres, so rows planned for running speed would come too
// fast to dodge. The director places the bike itself, so it knows where a ride could happen:
// every gap that overlaps [bike, bike + rideLength + rideTail] is planned at BIKE speed (the
// tail covers slowing down after the ride). Skipping the bike makes that stretch a little
// easier on foot; that's fine. The bike goes rideClear metres after a row, in one of that
// row's free lanes (so it's reachable), and the next row keeps rideClear metres after it.
// The whole stretch ends inside the level, before its end clearance.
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
    baseSpeed: 14,
    speedMul: (i) => Math.min(1.25, 1 + 0.05 * i),   // road speed of level i, times baseSpeed
    // difficulty from the first level to the sixth: [first, sixth], straight line between
    gapMin: [18, 13], gapMax: [25, 18],
    twoLaneChance: [0.45, 0.7],
    sidestepFrom: 3,     // first level (1-based) where pedestrians may sidestep
    sidestepChance: [0.4, 0.7],
    bikeMul: 1.6,        // bike speed, times the level's speed
    rideLength: 250,     // metres one bike ride lasts
    rideTail: 30,        // metres after a ride still planned at bike speed (slowing down)
    bikeFrom: [40, 80],  // the bike goes after the first row this far into a level (random in range)
    bikeClear: 10,       // free road before and after the parked bike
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
  let bikeFrom = [], bikes = [], bikeQueue = [];   // per level: where to look for a spot; placed bikes

  function start(opts) {
    Object.assign(OPT, opts || {});
    seed = OPT.seed | 0;
    run = 0; rowId = 0; prev = null;
    total = OPT.roll * OPT.levelLength;
    bikeFrom = []; bikes = []; bikeQueue = [];
    for (let i = 0; i < OPT.roll; i++) {
      bikeFrom.push(i * OPT.levelLength + OPT.bikeFrom[0] + rnd() * (OPT.bikeFrom[1] - OPT.bikeFrom[0]));
    }
    pending = makeRow(null, OPT.firstRowAt);
  }

  // the stretch (row positions) where Hrishi might be on the bike, for each placed bike
  const stretchOf = (b) => [b.pos, b.pos + OPT.rideLength + OPT.rideTail];
  // is any part of the gap [a, b] inside a possible ride? Then plan it at bike speed.
  const onBike = (a, b) => bikes.some((k) => { const [s, e] = stretchOf(k); return a < e && b > s; });

  const levelAt = (pos) => Math.min(OPT.roll - 1, Math.floor(pos / OPT.levelLength));
  const typeOf = (i) => OPT.types[i % OPT.types.length];

  // difficulty of level i: each [first, sixth] pair read at i / 5
  const ramp = (pair, i) => pair[0] + (pair[1] - pair[0]) * Math.min(1, i / 5);
  function params(i) {
    return {
      speed: OPT.baseSpeed * OPT.speedMul(i),
      gapMin: ramp(OPT.gapMin, i), gapMax: ramp(OPT.gapMax, i),
      twoLaneChance: ramp(OPT.twoLaneChance, i),
      sidestepChance: typeOf(i) === "sidewalk" && i + 1 >= OPT.sidestepFrom ? ramp(OPT.sidestepChance, i) : 0,
    };
  }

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
    // the level we're filling (a long gap can carry pos past its end, handled below)
    const lv = after ? after.level : levelAt(at), P = params(lv);
    const lanes = [-1, 0, 1];
    for (let i = 2; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [lanes[i], lanes[j]] = [lanes[j], lanes[i]]; }
    const count = rnd() < P.twoLaneChance ? 2 : 1;               // rule 1: never 3
    let blocked = lanes.slice(0, count), from;
    if (count === 1 && rnd() < P.sidestepChance) {               // planned sidestep to a neighbour lane
      from = blocked[0];
      const options = [from - 1, from + 1].filter((l) => l >= -1 && l <= 1);
      blocked = [options[Math.floor(rnd() * options.length)]];
    }
    const free = [-1, 0, 1].filter((l) => !blocked.includes(l)); // rules use the FINAL lanes
    let pos = at;
    if (after) {
      // the level's bike: right after the first row past bikeFrom, in one of its free lanes
      if (!bikes.some((k) => k.level === lv) && after.pos >= bikeFrom[lv]) {
        const bpos = after.pos + OPT.bikeClear;
        if (bpos + OPT.rideLength + OPT.rideTail <= (lv + 1) * OPT.levelLength - OPT.endClear) {
          const bike = { id: rowId++, pos: bpos, type: "bike", lane: after.free[Math.floor(rnd() * after.free.length)], level: lv };
          bikes.push(bike); bikeQueue.push(bike);
        }
      }
      const gap = P.gapMin + rnd() * (P.gapMax - P.gapMin);
      const need = neededTime(after.free, free);                 // rule 2, in seconds...
      pos = after.pos + Math.max(gap, need * P.speed);           // ...as a distance at this level's speed
      if (onBike(after.pos, pos)) pos = after.pos + Math.max(gap, need * P.speed * OPT.bikeMul);   // or at bike speed
      const bike = bikes.find((k) => k.pos > after.pos && k.pos < pos + OPT.bikeClear);
      if (bike) pos = Math.max(pos, bike.pos + OPT.bikeClear);   // keep the parked bike clear
    }
    // keep rows out of the clear stretches; past a level's end, start the next level fresh
    const lvEnd = (lv + 1) * OPT.levelLength;
    if (pos > lvEnd - OPT.endClear) {
      if (lv + 1 >= OPT.roll) return null;                       // that was the last level
      return makeRow(null, lvEnd + OPT.startClear);
    }
    return { id: rowId++, pos, lanes: blocked, free, level: lv, type: typeOf(lv), from };
  }

  function update(dRoad) {
    run += dRoad;
    const out = [];
    while (bikeQueue.length && bikeQueue[0].pos - run < OPT.spawnZ) {
      const b = bikeQueue.shift();
      b.z = b.pos - run;
      out.push(b);
    }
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

  // bikes placed so far (tests read this to check the stretches)
  return { start, update, state, params, neededTime, bikes: () => bikes, opt: OPT };
})();
