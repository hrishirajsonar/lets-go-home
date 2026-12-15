// Dev test: collision between Hrishi and the hazards (pedestrians, barriers).
//   node tools/collide.js
// Uses the same numbers as CFG in index.html (playerZ 4, half width 0.22, depth 0.3).
const fs = require('fs'), path = require('path');
eval(fs.readFileSync(path.join(__dirname, '../js/pedestrians.js'), 'utf8') + ';globalThis.P=Peds;');
eval(fs.readFileSync(path.join(__dirname, '../js/barriers.js'), 'utf8') + ';globalThis.B=Barriers;');

const PZ = 4, HALF = 0.22, DEPTH = 0.3, SPEED = 14 * 1.25;
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };

// One hand-placed pedestrian, no spawning; count hits as it walks past a runner standing at x.
function pass(pedX, runnerX, dt) {
  P.reset({});
  P.list.push({ row: 0, lane: 0, x: pedX, z: 20 + Math.random(), prevZ: 20, phase: 0, size: 1, longHair: false, look: {}, hit: false, knock: 0, vx: 0, dir: 0, stepTo: null });
  let hits = 0;
  for (let t = 0; t < 3; t += dt) { P.update(dt, SPEED); if (P.collide(runnerX, PZ, HALF, DEPTH)) hits++; }
  return hits;
}

console.log('pedestrians');
check('same lane: exactly one hit', pass(0, 0, 1 / 60) === 1);
check('next lane: no hit', pass(2.2, 0, 1 / 60) === 0);
check('graze just inside (0.41 m apart): hit', pass(0.41, 0, 1 / 60) === 1);
check('graze just outside (0.43 m apart): no hit', pass(0.43, 0, 1 / 60) === 0);

// Slow frames: the game caps dt at 0.05 s, so a pedestrian moves ~0.95 m per frame.
let swept = 0, naive = 0;
for (let i = 0; i < 200; i++) {
  swept += pass(0, 0, 0.05);
  // what a check on the current z only would see
  P.reset({});
  const p = { x: 0, z: 20 + Math.random(), prevZ: 20, phase: 0, hit: false, stepTo: null };
  P.list.push(p);
  let seen = false;
  for (let t = 0; t < 3; t += 0.05) { P.update(0.05, SPEED); if (Math.abs(p.z - PZ) <= DEPTH) seen = true; }
  if (seen) naive++;
}
check('slow frames: swept test catches 200 of 200', swept === 200, `(a current-z-only test caught ${naive} of 200)`);

// ---- barriers: wide (half-width 0.85 m), static, same swept test ----
console.log('barriers');
function passB(kind, laneX, runnerX, dt) {
  B.reset({ coneChance: kind === 'cones' ? 1 : 0, seed: 3 });
  B.spawn(20, [0]); B.list[0].x = laneX;
  let hits = 0;
  for (let t = 0; t < 3; t += dt) { B.update(dt, SPEED); if (B.collide(runnerX, PZ, HALF, DEPTH)) hits++; }
  return hits;
}
for (const kind of ['barricade', 'cones']) {
  check(`${kind}: same lane, exactly one hit`, passB(kind, 0, 0, 1 / 60) === 1);
  check(`${kind}: next lane, no hit`, passB(kind, 2.2, 0, 1 / 60) === 0);
  check(`${kind}: half-way into its lane (1.0 m off centre) still hits`, passB(kind, 0, 1.0, 1 / 60) === 1);
  check(`${kind}: just clear (1.1 m off centre), no hit`, passB(kind, 0, 1.1, 1 / 60) === 0);
  let n = 0; for (let i = 0; i < 100; i++) n += passB(kind, 0, 0, 0.05);
  check(`${kind}: slow frames, 100 of 100 caught`, n === 100);
}

// (The free-lane bot lives in tools/level-rows.js, since js/level.js places the rows.)

process.exit(failed ? 1 : 0);
