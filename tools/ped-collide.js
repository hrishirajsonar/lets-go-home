// Dev test: collision between Hrishi and pedestrians.
//   node tools/ped-collide.js
// Uses the same numbers as CFG in index.html (playerZ 4, half width 0.22, depth 0.3).
const fs = require('fs'), path = require('path');
eval(fs.readFileSync(path.join(__dirname, '../js/pedestrians.js'), 'utf8') + ';globalThis.P=Peds;');

const PZ = 4, HALF = 0.22, DEPTH = 0.3, SPEED = 14 * 1.25;
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };

// One hand-placed pedestrian, no spawning; count hits as it walks past a runner standing at x.
function pass(pedX, runnerX, dt) {
  P.reset({ firstRowZ: 1e9, spawnZ: 0 });          // spawning off
  P.list.push({ row: 0, lane: 0, x: pedX, z: 20 + Math.random(), prevZ: 20, phase: 0, size: 1, longHair: false, look: {}, hit: false, knock: 0, vx: 0, dir: 0 });
  let hits = 0;
  for (let t = 0; t < 3; t += dt) { P.update(dt, SPEED); if (P.collide(runnerX, PZ, HALF, DEPTH)) hits++; }
  return hits;
}

check('same lane: exactly one hit', pass(0, 0, 1 / 60) === 1);
check('next lane: no hit', pass(2.2, 0, 1 / 60) === 0);
check('graze just inside (0.41 m apart): hit', pass(0.41, 0, 1 / 60) === 1);
check('graze just outside (0.43 m apart): no hit', pass(0.43, 0, 1 / 60) === 0);

// Slow frames: the game caps dt at 0.05 s, so a pedestrian moves ~0.95 m per frame.
let swept = 0, naive = 0;
for (let i = 0; i < 200; i++) {
  swept += pass(0, 0, 0.05);
  // what a check on the current z only would see
  P.reset({ firstRowZ: 1e9, spawnZ: 0 });
  const p = { x: 0, z: 20 + Math.random(), prevZ: 20, phase: 0, hit: false };
  P.list.push(p);
  let seen = false;
  for (let t = 0; t < 3; t += 0.05) { P.update(0.05, SPEED); if (Math.abs(p.z - PZ) <= DEPTH) seen = true; }
  if (seen) naive++;
}
check('slow frames: swept test catches 200 of 200', swept === 200, `(a current-z-only test caught ${naive} of 200)`);

// A bot that always stands in a free lane should never get hit: every row really is dodgeable.
let botHits = 0;
for (let seed = 1; seed <= 50; seed++) {
  P.reset({ seed, gapMin: 18, gapMax: 25, spawnZ: 90, firstRowZ: 60 });
  let lane = 0;
  for (let f = 0; f < 60 * 120; f++) {
    P.update(1 / 60, SPEED);
    const blocked = new Set(P.list.filter((p) => !p.hit && p.z > PZ - 1 && p.z < PZ + 8).map((p) => p.lane));
    if (blocked.has(lane)) lane = [-1, 0, 1].find((l) => !blocked.has(l));
    if (P.collide(lane * 2.2, PZ, HALF, DEPTH)) botHits++;
  }
}
check('bot in the free lane: no hits over 50 runs', botHits === 0, `(${botHits} hits)`);

process.exit(failed ? 1 : 0);
