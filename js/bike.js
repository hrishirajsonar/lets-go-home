// =====================================================================
// BIKE — the parked rental bike Hrishi can grab (M4).
//
//   reset(opts)
//   spawn(z, lane, id)     a parked bike in `lane` (-1 / 0 / 1) at distance z
//   update(dt, roadSpeed)  parked bikes don't move: the road carries them toward the camera
//   collide(x, z, halfWidth, depth)
//                          swept test like the hazards; returns the bike Hrishi rode into
//                          (he grabs it) or null
//   draw(ctx, b, screenX, screenY, scale, hazeRGB, hazeAmount, light)
//   list
//
// Where the bike goes is decided by js/level.js (one per level, with the rows around a ride
// planned at bike speed). The ride itself (speed, how long) belongs to the game.
// Parked side-on across the lane: two wheels read as "bike" from far away. A pulsing ring on
// the road marks it as something to pick up, not to avoid. Nothing here reads game globals.
// =====================================================================
const Bike = (() => {
  "use strict";

  const OPT = { laneWidth: 2.2 };
  const HALF = 0.7;                                // half-width for the grab test: most of the lane
  const list = [];
  let time = 0;

  function reset(opts) {
    Object.assign(OPT, opts || {});
    list.length = 0;
  }

  function spawn(z, lane, id = 0) {
    list.push({ id, lane, x: lane * OPT.laneWidth, z, prevZ: z, taken: false, gone: 0 });
  }

  function update(dt, roadSpeed) {
    time += dt;
    for (const b of list) {
      b.prevZ = b.z;
      b.z -= roadSpeed * dt;
      if (b.taken) b.gone += dt;
    }
    for (let i = list.length - 1; i >= 0; i--) if (list[i].z < 0.5 || list[i].gone > 0.3) list.splice(i, 1);
  }

  // Same swept test as pedestrians and barriers: did the bike pass through Hrishi's depth band
  // during this frame, while sideways close enough?
  function collide(x, z, halfWidth, depth) {
    for (const b of list) {
      if (b.taken) continue;
      if (Math.abs(b.x - x) > halfWidth + HALF) continue;
      if (b.z > z + depth || b.prevZ < z - depth) continue;
      b.taken = true;
      return b;
    }
    return null;
  }

  // ---------------- DRAW ----------------
  // Context scaled (k, -k): units are metres, y points up. Side-on, front wheel to the right.
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const C = {
    line: hex("#1d1c22"), frame: hex("#f2c230"), tyre: hex("#2a2b30"), seat: hex("#5a3b2a"),
    basket: hex("#3e8f8a"), metal: hex("#b9bcc4"),
  };
  let ctx, haze, hz, lt;
  const ch = (c, i) => (c[i] * lt[i] + (haze[i] - c[i] * lt[i]) * hz) | 0;
  const col = (c) => `rgb(${ch(c, 0)},${ch(c, 1)},${ch(c, 2)})`;

  const R = 0.33, REAR = -0.52, FRONT = 0.52;      // wheel radius, wheel centres (x)

  function stroke(points, color, w, ol) {
    ctx.beginPath(); ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = col(C.line); ctx.lineWidth = w + ol * 2; ctx.stroke();
    ctx.strokeStyle = col(color); ctx.lineWidth = w; ctx.stroke();
  }
  function wheel(cx, ol) {
    ctx.beginPath(); ctx.arc(cx, R, R, 0, Math.PI * 2);
    ctx.strokeStyle = col(C.line); ctx.lineWidth = 0.09 + ol * 2; ctx.stroke();
    ctx.strokeStyle = col(C.tyre); ctx.lineWidth = 0.09; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, R, 0.05, 0, Math.PI * 2); ctx.fillStyle = col(C.metal); ctx.fill();
  }

  function drawBike(ol) {
    wheel(REAR, ol); wheel(FRONT, ol);
    const crank = [-0.05, 0.3], seatTop = [-0.22, 0.88], head = [0.36, 0.84];
    stroke([[REAR, R], crank, head, [FRONT, R]], C.frame, 0.06, ol);         // step-through frame + fork
    stroke([[REAR, R], seatTop], C.frame, 0.05, ol);                         // seat stay
    stroke([crank, seatTop], C.frame, 0.06, ol);                              // seat tube
    stroke([[seatTop[0] - 0.13, 0.95], [seatTop[0] + 0.1, 0.95]], C.seat, 0.07, ol);   // saddle
    stroke([[seatTop[0], 0.88], [seatTop[0] - 0.02, 0.95]], C.metal, 0.03, ol);
    stroke([head, [0.32, 1.02], [0.2, 1.06]], C.metal, 0.035, ol);           // stem and handlebar
    // front basket
    ctx.beginPath(); ctx.rect(0.42, 0.78, 0.3, 0.22);
    ctx.fillStyle = col(C.basket); ctx.fill(); ctx.strokeStyle = col(C.line); ctx.lineWidth = ol; ctx.stroke();
    stroke([[-0.05, 0.3], [-0.12, 0.02]], C.metal, 0.03, ol);                // kickstand
  }

  function draw(c, b, sx, sy, scale, hazeRGB, hazeAmount, light = [1, 1, 1]) {
    ctx = c; haze = hazeRGB; hz = hazeAmount; lt = light;
    const ol = Math.max(1 / scale, 0.022);
    // pulsing ring on the road: "grab me". It glows, so it skips the light of the hour.
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    const a = (0.35 + 0.35 * pulse) * (1 - hz) * (b.taken ? Math.max(0, 1 - b.gone / 0.3) : 1);
    ctx.save();
    ctx.strokeStyle = `rgba(120,240,220,${a})`; ctx.lineWidth = Math.max(1.5, 0.08 * scale);
    ctx.beginPath(); ctx.ellipse(sx, sy, (0.85 + 0.08 * pulse) * scale, (0.13 + 0.02 * pulse) * scale, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = `rgba(120,240,220,${a * 0.25})`; ctx.fill();
    ctx.restore();
    if (b.taken) return;                           // grabbed: only the ring fades out
    ctx.fillStyle = `rgba(0,0,0,${0.2 * (1 - hz)})`;
    ctx.beginPath(); ctx.ellipse(sx, sy + 0.02 * scale, 0.8 * scale, 0.07 * scale, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.translate(sx, sy); ctx.scale(scale, -scale);
    drawBike(ol);
    ctx.restore();
  }

  return { reset, spawn, update, collide, draw, list };
})();
