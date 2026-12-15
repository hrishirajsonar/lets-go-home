// Dev test: the daily challenge (M7.1).
//   node tools/daily-check.js
// 1. DATES: #1 is the launch day; neighbouring dates are exactly one number apart, across
//    summer-time changes and leap years; impossible dates are rejected
// 2. SAME DAY, SAME RUN: a date always gives the same roll and seed
// 3. FAIR DICE: over ten years every roll comes up about 1/6 of the time; no two days share a seed
// 4. SAME STREET: for many dailies, the street (every row, pedestrian and barrier: lane, route
//    position, looks, sidestep) is identical at 30, 60 and 144 fps, with a jittery frame rate,
//    and when the player bumps into everything (bump effects must not change what comes later)
// 5. DIFFERENT DAYS, DIFFERENT STREETS
// 6. RESULTS AND SHARING: which result is better; the share text for every roll and outcome
// 7. STREAK: days in a row at home, still alive before today's daily is played
// Uses the same numbers as CFG in index.html.
const fs = require('fs'), path = require('path');
const load = (f, name) => eval(fs.readFileSync(path.join(__dirname, '..', f), 'utf8') + `;globalThis.${name}=${name};`);
load('js/daily.js', 'Daily'); load('js/level.js', 'Level'); load('js/pedestrians.js', 'Peds'); load('js/barriers.js', 'Barriers');

const BASE = 14, LANE_W = 2.2, PZ = 4, CAM_H = 4.93;
const speedMul = (i) => Math.min(1.25, 1 + 0.05 * i);
const OPTS = { levelLength: 30 * BASE, firstRowAt: 60, startClear: 25, endClear: 20, spawnZ: 90,
               baseSpeed: BASE, speedMul, gapMin: [18, 13], gapMax: [25, 18], twoLaneChance: [0.45, 0.7],
               sidestepFrom: 3, sidestepChance: [0.4, 0.7], reactTime: 0.45, laneTime: 0.3,
               types: ['sidewalk', 'construction'],
               bikeMul: 1.6, rideLength: 250, rideTail: 30, bikeFrom: [40, 80], bikeClear: 10 };
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };

// ---- 1. dates ----
const addDays = (key, n) => { const [y, m, d] = key.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d + n)); return t.toISOString().slice(0, 10); };
let badStep = 0;
for (let i = 0, key = Daily.LAUNCH; i < 3653; i++, key = addDays(key, 1)) if (Daily.number(key) !== i + 1) badStep++;
check('#1 on launch day, then one number per day for ten years', Daily.number(Daily.LAUNCH) === 1 && badStep === 0, `${Daily.LAUNCH} = #${Daily.number(Daily.LAUNCH)}`);
check('summer time and leap days don\'t skip or repeat a number',
  Daily.number('2027-03-29') - Daily.number('2027-03-28') === 1 && Daily.number('2027-10-31') - Daily.number('2027-10-30') === 1
  && Daily.number('2028-03-01') - Daily.number('2028-02-28') === 2 && Daily.valid('2028-02-29') && !Daily.valid('2027-02-29'));
check('impossible or badly written dates are rejected',
  ['2026-02-31', '2026-13-01', '2026-1-5', 'today', '', null].every((k) => !Daily.valid(k)) && Daily.valid('2026-12-15'));
const local = Daily.dateKey(new Date(2027, 2, 28, 0, 30));      // just after local midnight
check('dateKey uses the local date', local === '2027-03-28', local);

// ---- 2 and 3. same day same run; fair dice ----
const days = [];
for (let i = 0, key = Daily.LAUNCH; i < 3653; i++, key = addDays(key, 1)) days.push(Daily.forDate(key));
check('a date always gives the same roll and seed', days.every((d) => JSON.stringify(Daily.forDate(d.key)) === JSON.stringify(d)));
const counts = [0, 0, 0, 0, 0, 0, 0];
days.forEach((d) => counts[d.roll]++);
const shares = counts.slice(1).map((c) => c / days.length);
check('every roll about 1/6 of days (within 2.5 points)', shares.every((s) => Math.abs(s - 1 / 6) < 0.025),
  shares.map((s, i) => `${i + 1}: ${(s * 100).toFixed(1)}%`).join('  '));
check('no two days share a street seed', new Set(days.map((d) => d.seed)).size === days.length);

// ---- 4. same street at any frame rate, with or without bumps ----
// Plays the route like the game does (speed by level, the director hands out rows, the hazard
// modules place and move them) and records every hazard as it appears: its lane, ROUTE position
// (road travelled + z, which doesn't depend on the frame), looks and sidestep. Positions are
// rounded to a micrometre: adding the road up in different step sizes differs in the last bits.
function street(day, dts, bump) {
  Level.start({ ...OPTS, roll: day.roll, seed: day.seed });
  Peds.reset({ laneWidth: LANE_W, walkSpeed: 1.4, seed: day.seed ^ 0x5bd1e995 });
  Barriers.reset({ laneWidth: LANE_W, coneChance: 0.4, seed: day.seed ^ 0x27d4eb2f });
  const out = [], total = day.roll * OPTS.levelLength, r6 = (v) => Math.round(v * 1e6) / 1e6;
  const record = (kind, obj, run) => {
    const o = { kind };
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'z') o.routeZ = r6(run + v);
      else if (k === 'prevZ') continue;
      else o[k] = typeof v === 'number' ? r6(v) : v;
    }
    out.push(JSON.stringify(o));
  };
  let run = 0, i = 0;
  while (run < total + 5) {
    const dt = dts(i++), lv = Level.state(), speed = BASE * speedMul(lv.index), d = speed * dt;
    run += d;
    for (const row of Level.update(d)) {
      if (row.type === 'bike') { out.push(JSON.stringify({ kind: 'bike', lane: row.lane, pos: r6(row.pos) })); continue; }
      const mod = row.type === 'construction' ? Barriers : Peds, n0 = mod.list.length;
      mod.spawn(row.z, row.lanes, row.id, row.from);
      for (const obj of mod.list.slice(n0)) record(row.type === 'construction' ? 'barrier' : 'ped', obj, run);
    }
    Peds.update(dt, speed); Barriers.update(dt, speed);
    if (bump) {                                            // run into everything that reaches him
      for (const p of Peds.list) if (!p.hit && p.z < PZ + 0.5 && p.z > PZ - 0.5) Peds.collide(p.x, PZ, 0.3, 0.6, CAM_H);
      for (const b of Barriers.list) if (!b.hit && b.z < PZ + 0.5 && b.z > PZ - 0.5) Barriers.collide(b.x, PZ, 0.3, 0.6);
    }
  }
  return out;
}
let rnd = 7;
const jitter = () => { rnd = (rnd * 16807) % 2147483647; return 0.004 + (rnd / 2147483647) * 0.046; };
const variants = [['30 fps', () => 1 / 30, false], ['144 fps', () => 1 / 144, false], ['jittery frames', jitter, false],
                  ['bumping into everything', () => 1 / 60, true], ['jittery and bumping', jitter, true]];
const tested = days.slice(0, 40);
let hazards = 0;
for (const [name, dts, bump] of variants) {
  let same = 0, firstBad = '';
  for (const day of tested) {
    const a = street(day, () => 1 / 60, false), b = street(day, dts, bump);
    hazards += a.length;
    if (a.length === b.length && a.every((s, k) => s === b[k])) same++;
    else if (!firstBad) {
      const k = a.findIndex((s, j) => s !== b[j]);
      firstBad = `#${day.n} (roll ${day.roll}) differs at hazard ${k}: ${a[k]}  vs  ${b[k]}`;
    }
  }
  check(`same street at 60 fps and ${name}`, same === tested.length, firstBad || `${tested.length} dailies`);
}
console.log(`     (${hazards} hazards compared)`);

// ---- 5. different days, different streets ----
let alike = 0;
for (let k = 1; k < tested.length; k++) {
  const a = street(tested[k - 1], () => 1 / 60, false).slice(0, 12).join(), b = street(tested[k], () => 1 / 60, false).slice(0, 12).join();
  if (a === b) alike++;
}
check('neighbouring days get different streets', alike === 0);

// ---- 6. results and the share text (M7.2) ----
const R = (home, time, levels, marks, medal = 2) => ({ home, time, levels, marks, medal: home ? medal : 0 });
const homeFast = R(true, 100, 3, ['clean', 'clean', 'clean']), homeSlow = R(true, 110, 3, ['clean', 'bumped', 'clean'], 1);
const far = R(false, 50, 2, ['clean', 'bumped', 'ended']), near = R(false, 80, 0, ['ended', 'none', 'none']);
check('better: home beats not home, faster beats slower, further beats nearer, anything beats nothing',
  Daily.better(homeSlow, far) && !Daily.better(far, homeSlow) && Daily.better(homeFast, homeSlow) && !Daily.better(homeSlow, homeFast)
  && Daily.better(far, near) && !Daily.better(near, far) && Daily.better(near, null) && !Daily.better(homeFast, homeFast));
const URL_ = 'https://hrishirajsonar.github.io/lets-go-home/?daily';
let badText = '';
for (let roll = 1; roll <= 6; roll++) for (const home of [true, false]) for (const medal of [1, 2, 3]) for (const tries of [1, 2, 17]) {
  const marks = Array.from({ length: roll }, (_, i) => home ? ['clean', 'bumped', 'ridden'][i % 3] : i < roll - 1 ? 'clean' : 'ended');
  const best = R(home, 60 + roll * 25.37, home ? roll : roll - 1, marks, medal);
  const text = Daily.shareText({ n: 12, roll, best, tries, par: roll * 30.2, url: URL_ }), lines = text.split('\n');
  const squares = [...lines[2]];                    // one character per emoji (code points)
  const problems = [
    lines.length !== 4 && 'four lines',
    lines[0] !== `Let's Go Home #12 \u00b7 \u{1F3B2}${roll}` && 'title line',
    !lines[1].endsWith(tries === 1 ? '1 try' : `${tries} tries`) && 'tries',
    home && !lines[1].startsWith(['', '\u{1F949}', '\u{1F948}', '\u{1F947}'][medal] + ' ') && 'medal',
    home && !lines[1].includes(Daily.fmt(best.time)) && 'time',
    !home && !lines[1].includes(`${roll - 1} of ${roll} level`) && 'levels',
    squares.length !== roll && 'one square per level',
    lines[3] !== URL_ && 'link',
    /lane|left|right|middle|\d+ ?m\b/i.test(text) && 'gives away the street',
  ].filter(Boolean);
  if (problems.length && !badText) badText = `roll ${roll} home ${home} medal ${medal} tries ${tries}: ${problems.join(', ')}\n${text}`;
}
check('share text: title, medal and time (or levels), tries, one square per level, link, no spoilers', !badText, badText);
check('times: 59.96 s reads 1:00.0', Daily.fmt(59.96) === '1:00.0' && Daily.fmt(61.25) === '1:01.3' && Daily.fmt(0.04) === '0:00.0',
  [59.96, 61.25, 0.04].map(Daily.fmt).join(' '));
// ---- 7. streak (M7.3) ----
// A fake browser storage: which days got home, which were played but not home.
const days_ = (homes, misses = []) => {
  const recs = {};
  for (const k of homes) recs[k] = { tries: 1, best: { home: true } };
  for (const k of misses) recs[k] = { tries: 2, best: { home: false, levels: 1 } };
  return (k) => recs[k] || null;
};
const S = (rec, key) => Daily.streak(rec, key);
const cases = [
  ['nothing played', S(days_([]), '2027-01-10'), { days: 0, today: false, alive: false }],
  ['home today only', S(days_(['2027-01-10']), '2027-01-10'), { days: 1, today: true, alive: true }],
  ['three days in a row up to today', S(days_(['2027-01-08', '2027-01-09', '2027-01-10']), '2027-01-10'), { days: 3, today: true, alive: true }],
  ['not played yet today: the streak from yesterday is still alive', S(days_(['2027-01-08', '2027-01-09']), '2027-01-10'), { days: 2, today: false, alive: true }],
  ['played today but not home yet: still alive from yesterday', S(days_(['2027-01-09'], ['2027-01-10']), '2027-01-10'), { days: 1, today: false, alive: true }],
  ['missed yesterday: streak over', S(days_(['2027-01-07', '2027-01-08']), '2027-01-10'), { days: 0, today: false, alive: false }],
  ['a gap breaks it: only the days after the gap count', S(days_(['2027-01-05', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10']), '2027-01-10'), { days: 4, today: true, alive: true }],
  ['a day played but not home breaks it', S(days_(['2027-01-08', '2027-01-10'], ['2027-01-09']), '2027-01-10'), { days: 1, today: true, alive: true }],
  ['across a year end and a leap day', S(days_(['2027-12-30', '2027-12-31', '2028-01-01']), '2028-01-01').days === 3 && S(days_(['2028-02-28', '2028-02-29', '2028-03-01']), '2028-03-01').days === 3, true],
];
let streakBad = '';
for (const [name, got, want] of cases) if (JSON.stringify(got) !== JSON.stringify(want) && !streakBad) streakBad = `${name}: got ${JSON.stringify(got)}`;
const longRec = days_(Array.from({ length: 400 }, (_, i) => Daily.shift('2027-06-01', -i)));
check('streak: counts back from today (or yesterday before you play), breaks on a gap or a day without home', !streakBad && S(longRec, '2027-06-01').days === 400, streakBad || `${cases.length} cases, and a 400-day streak`);

console.log('\n' + Daily.shareText({ n: 12, roll: 4, best: R(true, 118.33, 4, ['clean', 'bumped', 'ridden', 'clean'], 3), tries: 3, par: 121.94, url: URL_ }).replace(/^/gm, '     '));

process.exit(failed ? 1 : 0);
