// =====================================================================
// DICE — the die on the title screen.
//
//   reset()            back to idle (gently bobbing, waiting for a tap)
//   roll(result)       start tumbling; it will land on `result` (1..6)
//   update(dt)
//   draw(ctx, cx, cy, size)
//   phase              "idle" | "tumble" | "done"
//   doneT              seconds since it landed
//
// The result is decided BEFORE the animation starts (the game picks it); the tumble is
// only theatre. That keeps the randomness in one place and lets ?roll=N force a result.
// Nothing here reads game globals.
// =====================================================================
const Dice = (() => {
  "use strict";

  const TUMBLE = 1.3;                  // seconds of tumbling
  // pip positions on a face, in units of the face half-size
  const P = { tl: [-0.5, -0.5], tr: [0.5, -0.5], ml: [-0.5, 0], c: [0, 0], mr: [0.5, 0], bl: [-0.5, 0.5], br: [0.5, 0.5] };
  const FACES = [null, ["c"], ["tl", "br"], ["tl", "c", "br"], ["tl", "tr", "bl", "br"],
                 ["tl", "tr", "c", "bl", "br"], ["tl", "tr", "ml", "mr", "bl", "br"]];

  let phase = "idle", t = 0, doneT = 0, face = 5, result = 1, nextFlip = 0, spins = 0;

  function reset() { phase = "idle"; t = 0; doneT = 0; }

  function roll(r) {
    result = r; phase = "tumble"; t = 0; nextFlip = 0;
    spins = (Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 1.5);   // full turns while tumbling
  }

  function update(dt) {
    t += dt;
    if (phase === "tumble") {
      // the face changes fast at first, then slower and slower, like a die losing energy
      if (t >= nextFlip) {
        let f; do { f = 1 + Math.floor(Math.random() * 6); } while (f === face);
        face = f;
        nextFlip = t + 0.05 + 0.2 * (t / TUMBLE) * (t / TUMBLE);
      }
      if (t >= TUMBLE) { phase = "done"; face = result; doneT = 0; }
    } else if (phase === "done") doneT += dt;
  }

  function draw(ctx, cx, cy, size) {
    let ang = 0, lift = 0, scale = 1;
    if (phase === "idle") {
      lift = Math.sin(t * 2.5) * 0.06;                          // waiting: a slow bob
      ang = Math.sin(t * 1.3) * 0.08;
    } else if (phase === "tumble") {
      const k = t / TUMBLE, ease = 1 - Math.pow(1 - k, 3);      // fast start, slow finish
      ang = spins * Math.PI * 2 * (1 - ease);
      lift = Math.abs(Math.sin(k * Math.PI * 3)) * (1 - k) * 0.9;   // three shrinking bounces
    } else {
      scale = 1 + 0.15 * Math.max(0, 1 - doneT / 0.25);         // little pop when it lands
    }
    const s = size * scale, y = cy - lift * size;

    // shadow on the "table": smaller and fainter the higher the die is
    ctx.fillStyle = `rgba(0,0,0,${0.3 * (1 - lift * 0.6)})`;
    ctx.beginPath(); ctx.ellipse(cx, cy + size * 0.62, size * 0.5 * (1 - lift * 0.4), size * 0.1, 0, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    ctx.translate(cx, y); ctx.rotate(ang);
    const h = s / 2, r = s * 0.2;
    // body: white with a darker lower-right edge for a bit of depth, comic outline
    ctx.beginPath(); ctx.roundRect(-h, -h, s, s, r);
    ctx.fillStyle = "#fbf7ee"; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = "#e2dccd"; ctx.beginPath(); ctx.roundRect(-h + s * 0.1, -h + s * 0.1, s, s, r); ctx.fill();
    ctx.fillStyle = "#fbf7ee"; ctx.beginPath(); ctx.roundRect(-h, -h, s * 0.9, s * 0.9, r * 0.9); ctx.fill();
    ctx.restore();
    ctx.lineWidth = Math.max(2, s * 0.05); ctx.strokeStyle = "#1d1c22";
    ctx.beginPath(); ctx.roundRect(-h, -h, s, s, r); ctx.stroke();
    // pips
    const off = -s * 0.05, pr = s * 0.085;
    ctx.fillStyle = face === 1 ? "#d64545" : "#1d1c22";          // the 1 is red, like real dice
    for (const k of FACES[face]) {
      const [px, py] = P[k];
      ctx.beginPath(); ctx.arc(off + px * h * 0.95, off + py * h * 0.95, face === 1 ? pr * 1.5 : pr, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  return { reset, roll, update, draw, get phase() { return phase; }, get doneT() { return doneT; }, get face() { return face; } };
})();
