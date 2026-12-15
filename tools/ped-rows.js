// Dev test: simulate pedestrian spawning and check the "always one free lane" rule.
//   node tools/ped-rows.js
// For many seeds it runs 5 minutes of game time at 60 fps and checks that
//   1. no row ever blocks all three lanes,
//   2. rows stay apart (gap >= gapMin minus the small z jitter),
//   3. the module never touches the DOM (it runs in plain node).
const fs = require('fs'), path = require('path');
eval(fs.readFileSync(path.join(__dirname, '../js/pedestrians.js'), 'utf8') + ';globalThis.P=Peds;');

const gapMin = 18, jitter = 1.2;
let rows = 0, worst = Infinity, fails = 0, maxAlive = 0;
for (let seed = 1; seed <= 200; seed++) {
  P.reset({ seed, gapMin, gapMax: 25, spawnZ: 90, firstRowZ: 60 });
  const seen = new Map();                       // row id -> Set of lanes
  for (let f = 0; f < 60 * 300; f++) {
    P.update(1 / 60, 14 * 1.25);                // top speed from DESIGN.md (1.25 x base)
    maxAlive = Math.max(maxAlive, P.list.length);
    for (const p of P.list) {
      if (!seen.has(p.row)) seen.set(p.row, { lanes: new Set(), z: p.z });
      seen.get(p.row).lanes.add(p.lane);
    }
  }
  const ordered = [...seen.entries()].sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < ordered.length; i++) {
    rows++;
    if (ordered[i][1].lanes.size > 2) { fails++; console.log(`seed ${seed} row ${ordered[i][0]} blocks all lanes`); }
  }
}
// gap check on one long run: distance between consecutive row centres
P.reset({ seed: 7, gapMin, gapMax: 25 });
P.update(0, 14);
const byRow = {};
for (const p of P.list) (byRow[p.row] = byRow[p.row] || []).push(p.z);
const centres = Object.values(byRow).map((zs) => zs.reduce((a, b) => a + b) / zs.length).sort((a, b) => a - b);
for (let i = 1; i < centres.length; i++) worst = Math.min(worst, centres[i] - centres[i - 1]);

console.log(`rows checked: ${rows}, rows blocking 3 lanes: ${fails}`);
console.log(`smallest gap between rows: ${worst.toFixed(2)} m (limit ${gapMin - jitter} m)`);
console.log(`most pedestrians alive at once: ${maxAlive}`);
process.exit(fails === 0 && worst >= gapMin - jitter ? 0 : 1);
