// Dev test: the homecoming tune (js/tune.js), checked as a score, no audio needed.
//   node tools/tune-check.js
// Over many runs (every roll, medal, bike or not, many run times):
//   1. SAME RUN, SAME TUNE; different run times give different melodies
//   2. IN KEY: every pitched note below the bell is in the tune's major key
//   3. LENGTH: more levels never make a shorter tune; 4-12 s; nothing plays past the end
//   4. MOOD: gold is faster than silver, silver faster than bronze
//   5. ENDING: the last melody note is the root; gold runs up to it
//   6. LOUDNESS: the notes sounding at once never add up to more than 1.2 (x master 0.5 = 0.6)
//   7. BIKE: the bell appears only when the bike was used
//   8. RANGE: no note above two octaves over the root (shrill)
const fs = require('fs'), path = require('path');
eval(fs.readFileSync(path.join(__dirname, '../js/tune.js'), 'utf8') + ';globalThis.Tune=Tune;');

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };
const hzToMidi = (f) => 69 + 12 * Math.log2(f / 440);
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const isBell = (n) => n.bell === true;
let tooHigh = 0;

let same = true, differ = 0, pairs = 0, outOfKey = 0, notesChecked = 0, tooLong = 0, lenBad = 0, monotonic = true;
let badEnd = 0, maxLoud = 0, bellWrong = 0;
const lengths = [];
for (let roll = 1; roll <= 6; roll++) for (let medal = 1; medal <= 3; medal++) for (const bike of [false, true]) {
  let prevMelody = null;
  for (let i = 0; i < 40; i++) {
    const run = { roll, medal, bike, time: 20 + i * 3.37 };
    const a = Tune.compose(run), b = Tune.compose(run);
    if (JSON.stringify(a) !== JSON.stringify(b)) same = false;
    const melody = a.notes.filter((n) => n.type === 'triangle').map((n) => Math.round(hzToMidi(n.f))).join(',');
    if (prevMelody !== null) { pairs++; if (melody !== prevMelody) differ++; }
    prevMelody = melody;
    for (const n of a.notes) {
      if (n.noise || n.f2 || isBell(n)) continue;             // drums and bells have no key
      notesChecked++;
      const step = ((Math.round(hzToMidi(n.f)) - a.root) % 12 + 12) % 12;
      if (!MAJOR.includes(step)) outOfKey++;
      if (Math.abs(hzToMidi(n.f) - Math.round(hzToMidi(n.f))) > 0.01) outOfKey++;   // in tune
      if (Math.round(hzToMidi(n.f)) > a.root + 24) tooHigh++;
    }
    if (a.notes.some((n) => n.t + n.d > a.length + 0.3)) tooLong++;
    if (a.length < 4 || a.length > 12.5) lenBad++;
    if (i === 0) lengths[roll * 10 + medal] = a.length;
    // ending: the last melody (triangle) note starts the final hold and is the root
    const mel = a.notes.filter((n) => n.type === 'triangle');
    const last = mel[mel.length - 1];
    if ((Math.round(hzToMidi(last.f)) - a.root) % 12 !== 0) badEnd++;
    if (medal === 3 && mel.slice(-5, -1).map((n) => Math.round(hzToMidi(n.f)) - a.root - 12).join(',') !== '0,4,7,12') badEnd++;
    // loudness: sample every 10 ms, sum notes sounding (attack + decay, as the player plays them)
    for (let t = 0; t < a.length; t += 0.01) {
      let sum = 0;
      for (const n of a.notes) if (t >= n.t && t < n.t + (n.a || 0.01) + n.d) sum += n.v;
      maxLoud = Math.max(maxLoud, sum);
    }
    if (a.notes.some(isBell) !== bike) bellWrong++;
  }
}
for (let medal = 1; medal <= 3; medal++) for (let roll = 2; roll <= 6; roll++) if (lengths[roll * 10 + medal] < lengths[(roll - 1) * 10 + medal]) monotonic = false;
const bpm = [1, 2, 3].map((m) => Tune.compose({ roll: 3, medal: m }).bpm);
const fmt = (m) => [1, 6].map((r) => lengths[r * 10 + m].toFixed(1) + ' s').join(' to ');

check('same run gives the same tune', same);
check('different run times give different melodies', differ / pairs > 0.9, `(${differ} of ${pairs} neighbouring runs differ)`);
check('every note is in key and in tune', outOfKey === 0, `(${notesChecked} notes)`);
check('nothing plays past the end of the tune', tooLong === 0);
check('tunes last 4-12 s, never shorter for a higher roll', lenBad === 0 && monotonic, `(bronze ${fmt(1)}, silver ${fmt(2)}, gold ${fmt(3)})`);
check('gold faster than silver, silver faster than bronze', bpm[2] > bpm[1] && bpm[1] > bpm[0], `(${bpm.join(' / ')} bpm)`);
check('the melody ends on the root; gold runs up the chord first', badEnd === 0);
check('notes at once never add up past 1.2', maxLoud <= 1.2, `(loudest moment ${maxLoud.toFixed(2)})`);
check('bike bell only when the bike was used', bellWrong === 0);
check('no note more than two octaves above the root', tooHigh === 0);
process.exit(failed ? 1 : 0);
