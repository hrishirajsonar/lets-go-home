// =====================================================================
// TUNE — the homecoming tune, composed from the run (M5.2).
//
//   compose({ roll, time, medal, bike })  ->  { notes, length, bpm, bars, root, seed }
//     roll   1..6   how long the tune is (more levels, more bars)
//     medal  1..3   the mood: bronze gentle and slow, silver bright, gold fast with a fanfare
//     bike   bool   a bike-bell motif after the first bar and on the last chord
//     time   run time in seconds; seeds the melody, so every run sounds a little different
//   notes: [{ t, f, d, v, type, f2?, noise? }]   t = start (s), f = Hz, d = length (s),
//          v = volume, f2 = slide to this pitch (the kick drum), noise = a hi-hat, bell = the bike bell
//   The melody stays within two octaves above the root (no shrill notes).
//
// This module only writes the notes down, like a score; js/audio.js plays them. Keeping the
// two apart means a Node test can check the music without any audio (tools/tune-check.js).
//
// How it's built (a little music theory):
//   - KEY: a major key; the root note moves up with the medal (C, D, E: higher sounds brighter).
//   - CHORDS: I - V - vi - IV, the most common progression in pop songs, then I to finish.
//   - MELODY: a random walk on the PENTATONIC scale (5 notes: 1 2 3 5 6 of the major scale).
//     It has no semitone clashes, so almost any order of its notes sounds pleasant. On strong
//     beats the walk snaps to a note of the current chord, so melody and chords agree.
//   - RHYTHM: picked per medal from small patterns (bronze: long notes; gold: quick ones).
//   - ENDING: the melody lands on the root and holds; gold runs up the chord first.
// Same inputs give the same tune (seeded random). Nothing here reads game globals.
// =====================================================================
const Tune = (() => {
  "use strict";

  const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const PENTA = [0, 2, 4, 7, 9];                    // pentatonic steps above the root (semitones)
  const CHORDS = [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]];   // I V vi IV, as semitones above the root
  const MOOD = [null,
    { name: "bronze", bpm: 100, rootUp: 0, rhythms: [[2, 2], [1, 1, 2], [2, 1, 1], [3, 1]], hats: false, kick: false, pad: 0.05 },
    { name: "silver", bpm: 116, rootUp: 2, rhythms: [[1, 1, 1, 1], [1, 0.5, 0.5, 2], [0.5, 0.5, 1, 2], [1.5, 0.5, 2]], hats: true, kick: false, pad: 0.045 },
    { name: "gold",   bpm: 132, rootUp: 4, rhythms: [[0.5, 0.5, 0.5, 0.5, 1, 1], [1, 0.5, 0.5, 1, 1], [0.5, 0.5, 1, 0.5, 0.5, 1], [0.75, 0.25, 0.5, 0.5, 2]], hats: true, kick: true, pad: 0.04 },
  ];

  function rng(seed) {                              // mulberry32, as in the other modules
    let s = seed | 0;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function compose({ roll = 1, time = 0, medal = 1, bike = false } = {}) {
    roll = Math.max(1, Math.min(6, roll | 0)); medal = Math.max(1, Math.min(3, medal | 0));
    const M = MOOD[medal];
    const seed = (Math.round(time * 100) * 31 + roll * 7919 + medal * 104729 + (bike ? 1 : 0)) | 0;
    const rnd = rng(seed);
    const beat = 60 / M.bpm, bar = 4 * beat;
    const body = 1 + Math.ceil(roll / 2);           // 2..4 bars of melody, then 1 ending bar
    const bars = body + 1;
    const root = 60 + M.rootUp;                     // MIDI note number: 60 = middle C
    const notes = [];

    // melody positions: indexes into the pentatonic scale over two octaves
    const scale = [];
    for (const oct of [0, 12, 24]) for (const p of PENTA) scale.push(root + oct + p);
    let pos = 5 + Math.floor(rnd() * 3);             // start around the octave above the root

    for (let b = 0; b < body; b++) {
      const chord = CHORDS[b % CHORDS.length], t0 = b * bar;
      // bass: chord root, one octave down; bronze holds it, the others play beats 1 and 3
      const bassNote = midiToHz(root - 12 + (chord[0] % 12));
      if (medal === 1) notes.push({ t: t0, f: bassNote, d: bar * 0.95, v: 0.16, type: "sine" });
      else for (const k of [0, 2]) notes.push({ t: t0 + k * beat, f: bassNote, d: beat * 1.6, v: 0.16, type: "sine" });
      // pad: the chord held softly under everything
      for (const c of chord) notes.push({ t: t0, f: midiToHz(root + c), d: bar * 0.98, v: M.pad, type: "sine", a: 0.08 });
      // melody: a rhythm pattern, each note a step or two from the last
      const rhythm = M.rhythms[Math.floor(rnd() * M.rhythms.length)];
      let at = 0;
      for (const len of rhythm) {
        const strong = at === 0 || at === 2;
        const step = [-2, -1, -1, 1, 1, 2][Math.floor(rnd() * 6)];
        pos = Math.max(3, Math.min(10, pos + step));    // scale[3] = the 5th above the root .. scale[10] = root + 2 octaves
        let m = scale[pos];
        if (strong) {                                // snap to the nearest chord tone
          let best = m, dist = 99;
          for (const c of chord) for (const o of [0, 12, 24]) {
            const cand = root + (c % 12) + o;
            if (Math.abs(cand - m) < dist) { dist = Math.abs(cand - m); best = cand; }
          }
          while (best > root + 24) best -= 12;     // the snap can jump an octave: stay in range
          m = best;
          pos = nearestIndex(scale, m);
        }
        notes.push({ t: t0 + at * beat, f: midiToHz(m), d: len * beat * 0.9, v: 0.17, type: "triangle" });
        at += len;
      }
      // drums: hi-hat on every eighth (silver, gold), kick on 1 and 3 (gold)
      if (M.hats) for (let e = 0; e < 8; e++) notes.push({ t: t0 + e * beat / 2, noise: true, f: 7000, d: 0.03, v: e % 2 ? 0.03 : 0.05 });
      if (M.kick) for (const k of [0, 2]) notes.push({ t: t0 + k * beat, f: 140, f2: 45, d: 0.16, v: 0.35, type: "sine", a: 0.003 });
    }

    // ENDING bar: gold runs up the tonic chord first; everyone lands on the root and holds
    const tEnd = body * bar;
    let land = tEnd;
    if (medal === 3) {
      [0, 4, 7, 12].forEach((s, i) => notes.push({ t: tEnd + i * beat / 2, f: midiToHz(root + 12 + s), d: beat * 0.45, v: 0.16, type: "triangle" }));
      land = tEnd + 2 * beat;
    }
    const hold = tEnd + bar - land;
    notes.push({ t: land, f: midiToHz(root + 12), d: hold, v: 0.18, type: "triangle", a: 0.01 });
    for (const c of [0, 4, 7]) notes.push({ t: land, f: midiToHz(root + c), d: hold, v: 0.06, type: "sine", a: 0.02 });
    notes.push({ t: land, f: midiToHz(root - 12), d: hold, v: 0.18, type: "sine" });
    if (M.kick) notes.push({ t: land, f: 140, f2: 45, d: 0.2, v: 0.35, type: "sine", a: 0.003 });

    // BIKE: ring-ring (a bell's overtones aren't whole multiples, like the pickup sound)
    if (bike) for (const tb of [bar - beat, land + beat * 0.5]) {
      for (const dt of [0, 0.14]) for (const [f, v] of [[2350, 0.07], [3720, 0.035]]) notes.push({ t: tb + dt, f, d: 0.35, v, type: "sine", a: 0.002, bell: true });
    }

    notes.sort((a, b) => a.t - b.t);
    return { notes, length: tEnd + bar, bpm: M.bpm, bars, root, seed, mood: M.name };
  }

  function nearestIndex(scale, m) {
    let best = 0;
    for (let i = 1; i < scale.length; i++) if (Math.abs(scale[i] - m) < Math.abs(scale[best] - m)) best = i;
    return best;
  }

  return { compose, midiToHz, PENTA };
})();
