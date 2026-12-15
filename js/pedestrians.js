// =====================================================================
// PEDS — pedestrians walking toward Hrishi on the busy sidewalk level.
//
//   reset(opts)   clear everyone; opts come from the game's CONFIG
//   spawn(z, lanes, row, from)
//                 put one pedestrian in each of `lanes` (-1 / 0 / 1) at distance z.
//                 from (optional, 1-person rows): start in lane `from` and sidestep into
//                 lanes[0] while still far away (stepStartZ), finishing well before Hrishi
//   update(dt, roadSpeed, walking = true)
//                 move everyone toward the camera, drop the ones behind the camera.
//                 walking = false: everyone stops in place (game over); the road still carries them
//   draw(ctx, ped, screenX, screenY, scale, hazeRGB, hazeAmount, light)
//                 light = [r,g,b] 0..1, the light of the hour (multiplies every colour)
//                 one front-facing clipart figure, feet at (screenX, screenY)
//   collide(x, z, halfWidth, depth, aimY)
//                 swept hit test against a body at (x, z); returns the pedestrian hit or null.
//                 aimY = camera height: a bumped pedestrian is thrown so they fly past the camera.
//   list          the live pedestrians (the game reads x, z to sort them for drawing)
//
// Like js/hrishi.js, nothing here reads game globals. World units are metres,
// z = distance in front of the camera.
//
// WHERE pedestrians appear is decided by js/level.js (free-lane and reaction-time rules).
// Everyone walks at the same speed, so rows handed out in order never merge.
// =====================================================================
const Peds = (() => {
  "use strict";

  const OPT = {
    laneWidth: 2.2,
    walkSpeed: 1.4,      // m/s toward the camera, on top of the road speed
    stepStartZ: [50, 60],// a sidestep starts somewhere in this distance range...
    stepTime: 0.7,       // ...and takes this long. At top speed that's over by ~37 m away.
    seed: 1,             // looks only (colours, height, hair); positions come from js/level.js
    // bumped: thrown up and toward the camera, tumbling, out past the side of the screen
    flySide: 2.4,        // m/s sideways, away from Hrishi
    flyToward: 6,        // m/s toward the camera (slower than the road: stays on screen longer)
    gravity: 12,         // m/s²
    spin: 7,             // radians per second of tumble
  };

  // Small seeded random generator (mulberry32): same seed, same street.
  // Lets the node test replay a run exactly.
  let seed = 1;
  function rnd() {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

  // Looks: each pedestrian gets one entry from every list.
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const LOOK = {
    top:   ["#c8553d", "#2f6690", "#e0a458", "#7d5ba6", "#d1cfc7", "#b33951", "#4f7c6b", "#e07a5f"].map(hex),
    pants: ["#2b2d42", "#5c4d3c", "#3d5a80", "#6b705c", "#26262b", "#8c7b65"].map(hex),
    skin:  ["#f1c27d", "#e0ac69", "#c68642", "#8d5524", "#f5d0b0"].map(hex),
    hair:  ["#1b1b1b", "#3b2f2f", "#6a4e42", "#b08d57", "#8a8a8a"].map(hex),
    shoe:  ["#efefef", "#2a2a2a", "#8b5a2b", "#c9c2b4"].map(hex),
  };
  const LINE = hex("#1d1c22"), EYE = hex("#1d1c22");

  const list = [];

  function reset(opts) {
    Object.assign(OPT, opts || {});
    seed = OPT.seed | 0;
    list.length = 0;
  }

  function spawn(z, lanes, row = 0, from) {
    for (const target of lanes) {
      const lane = from === undefined ? target : from;
      list.push({
        row, lane,
        stepTo: from === undefined ? null : target,           // sidestepper: where they're going
        stepAt: OPT.stepStartZ[0] + rnd() * (OPT.stepStartZ[1] - OPT.stepStartZ[0]),
        stepT: -1, x0: 0,
        x: lane * OPT.laneWidth + (rnd() - 0.5) * 0.3,       // not perfectly centred: looks less robotic
        z: z + (rnd() - 0.5) * 1.2,
        phase: rnd(),                                        // walk cycles out of step
        size: 0.94 + rnd() * 0.12,                           // a little height variety
        longHair: rnd() < 0.35,
        look: { top: pick(LOOK.top), pants: pick(LOOK.pants), skin: pick(LOOK.skin), hair: pick(LOOK.hair), shoe: pick(LOOK.shoe) },
        prevZ: z,                                            // z last frame, for the swept hit test
        hit: false, knock: 0, vx: 0, vy: 0, y: 0, dir: 0,    // set when Hrishi bumps into them
      });
    }
  }

  function update(dt, roadSpeed, walking = true) {
    const walk = walking ? OPT.walkSpeed : 0;
    const closing = roadSpeed + walk;              // how fast they approach the camera
    for (const p of list) {
      p.prevZ = p.z;
      if (p.hit) {                                 // flying: simple projectile, no longer walking
        p.knock += dt;
        p.z -= OPT.flyToward * dt;
        p.x += p.vx * dt;
        p.vy -= OPT.gravity * dt;
        p.y = Math.max(0, p.y + p.vy * dt);
      } else {
        p.z -= closing * dt;
        p.phase = (p.phase + (walk * dt) / 1.3) % 1;   // 1.3 m per full walk cycle
        if (p.stepTo !== null && walking) sidestep(p, dt);
      }
    }
    // drop the ones behind the camera (array is small, so filtering in place is fine)
    for (let i = list.length - 1; i >= 0; i--) if (list[i].z < 0.5) list.splice(i, 1);
  }

  // Sidestep: once close enough, slide into the target lane with an ease in and out.
  // The lane number only changes when the step is done: until then they're in the old lane.
  function sidestep(p, dt) {
    if (p.stepT < 0) { if (p.z > p.stepAt) return; p.stepT = 0; p.x0 = p.x; }
    if (p.stepT >= OPT.stepTime) return;
    p.stepT = Math.min(OPT.stepTime, p.stepT + dt);
    const k = p.stepT / OPT.stepTime, e = k * k * (3 - 2 * k);
    p.x = p.x0 + (p.stepTo * OPT.laneWidth - p.x0) * e;
    if (k >= 1) p.lane = p.stepTo;
  }

  // ---------------- COLLISION ----------------
  // A body standing at (x, z). Sideways: overlap of the two bodies. In depth: SWEPT, i.e. did
  // the pedestrian's front pass through the body's depth band at any time during the last frame?
  // Testing only the current z would miss hits on slow frames: at 19 m/s and dt = 0.05 s a
  // pedestrian moves ~0.95 m per frame, which is more than the band is deep.
  const PED_HALF = 0.2;                            // half a pedestrian's shoulder width, metres
  function collide(x, z, halfWidth, depth, aimY = 4) {
    for (const p of list) {
      if (p.hit) continue;                         // already bumped: can't count twice
      if (Math.abs(p.x - x) > halfWidth + PED_HALF) continue;
      if (p.z > z + depth || p.prevZ < z - depth) continue;
      p.hit = true;
      // Bump effects use Math.random, not rnd(): rnd() builds the street, and drawing from it
      // here would change every pedestrian after a bump (the daily street must be the same for all)
      p.dir = p.x === x ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(p.x - x);   // pushed away from Hrishi
      p.vx = p.dir * OPT.flySide;
      // Aim at the camera. The camera looks down from aimY metres, so something only rises
      // on screen once it is higher than the camera. Pick the upward speed that puts the
      // pedestrian's middle at camera height when they reach z = 0.8, just before the lens:
      //   y(T) = vy*T - g*T²/2 = aimY   =>   vy = (aimY + g*T²/2) / T
      const T = Math.max(0.2, (p.z - 0.8) / OPT.flyToward);
      p.vy = (aimY - 0.9 + OPT.gravity * T * T / 2) / T;
      p.y = 0; p.knock = 0;
      return p;
    }
    return null;
  }

  // ---------------- DRAW ----------------
  // The context is scaled by (k, -k): one unit = one metre, and y points UP,
  // so every number below reads like a real body measurement (head at ~1.6 m).
  let ctx, haze, hz, lt;
  // colour under the light, then faded into the haze (same recipe as fogged() in index.html)
  const ch = (c, i) => (c[i] * lt[i] + (haze[i] - c[i] * lt[i]) * hz) | 0;
  const col = (c) => `rgb(${ch(c, 0)},${ch(c, 1)},${ch(c, 2)})`;
  const dark = (c, f) => [c[0] * f, c[1] * f, c[2] * f];

  // Outlined limb: a fat stroke in the outline colour, then a thinner one in the fill colour.
  function limb(pts, w, fill, outline) {
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.strokeStyle = col(LINE); ctx.lineWidth = w + outline * 2; ctx.stroke();
    ctx.strokeStyle = fill; ctx.lineWidth = w; ctx.stroke();
  }
  function blob(x, y, rx, ry, fill, outline) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = fill; ctx.fill();
    if (outline) { ctx.strokeStyle = col(LINE); ctx.lineWidth = outline; ctx.stroke(); }
  }

  function draw(c, p, sx, sy, scale, hazeRGB, hazeAmount, light = [1, 1, 1]) {
    ctx = c; haze = hazeRGB; hz = hazeAmount; lt = light;
    const k = scale * p.size, L = p.look;
    const th = p.phase * Math.PI * 2;
    const bob = -0.02 * Math.cos(2 * th);              // highest at mid-stance, twice per cycle
    const ol = Math.max(1 / k, 0.022);                 // outline: never thinner than 1 px

    // shadow (screen space, before the flip); none while flying
    if (!p.hit) {
      ctx.fillStyle = `rgba(0,0,0,${0.25 * (1 - hz)})`;
      ctx.beginPath(); ctx.ellipse(sx, sy + 0.02 * k, 0.24 * k, 0.065 * k, 0, 0, Math.PI * 2); ctx.fill();
    }

    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(k, -k);
    if (p.stepTo !== null && p.stepT > 0 && p.stepT < OPT.stepTime) {   // lean into the sidestep
      ctx.rotate(-Math.sign(p.stepTo - p.lane) * 0.14 * Math.sin(Math.PI * p.stepT / OPT.stepTime));
    }
    if (p.hit) {                                   // tumble around the middle of the body, away from Hrishi
      ctx.translate(0, 0.9); ctx.rotate(-p.dir * p.knock * OPT.spin); ctx.translate(0, -0.9);
    }

    // legs: seen from the front, the forward leg's foot is nearer the camera so it sits lower;
    // the leg swinging forward lifts its foot. Draw the back leg first.
    const legs = [-1, 1].map((side, i) => {
      const a = th + i * Math.PI, fwd = Math.sin(a);
      return { side, fwd, fx: side * 0.095, fy: 0.06 + 0.06 * Math.max(0, Math.cos(a)) - 0.04 * fwd };
    }).sort((a, b) => a.fwd - b.fwd);
    for (const g of legs) {
      limb([g.side * 0.085, 0.88 + bob, g.fx, g.fy + 0.05], 0.13, col(L.pants), ol);
      blob(g.fx, g.fy, 0.065 * (1 + 0.1 * g.fwd), 0.045, col(L.shoe), ol);
    }

    // long hair hangs behind the shoulders, so it goes before the body
    if (p.longHair) {
      ctx.beginPath(); ctx.roundRect(-0.12, 1.3 + bob, 0.24, 0.34, 0.06);
      ctx.fillStyle = col(L.hair); ctx.fill(); ctx.strokeStyle = col(LINE); ctx.lineWidth = ol; ctx.stroke();
    }

    // hips (pants) and torso (top)
    ctx.beginPath(); ctx.roundRect(-0.16, 0.8 + bob, 0.32, 0.14, 0.04);
    ctx.fillStyle = col(L.pants); ctx.fill(); ctx.strokeStyle = col(LINE); ctx.lineWidth = ol; ctx.stroke();
    const b = bob, torso = new Path2D();
    torso.moveTo(-0.165, 0.86 + b); torso.lineTo(-0.19, 1.3 + b);
    torso.quadraticCurveTo(-0.21, 1.44 + b, -0.11, 1.46 + b); torso.lineTo(0.11, 1.46 + b);
    torso.quadraticCurveTo(0.21, 1.44 + b, 0.19, 1.3 + b); torso.lineTo(0.165, 0.86 + b); torso.closePath();
    ctx.fillStyle = col(L.top); ctx.fill(torso);
    ctx.save(); ctx.clip(torso);                       // shade the right flank (light from upper left)
    ctx.fillStyle = col(dark(L.top, 0.78)); ctx.fillRect(0.09, 0.8 + b, 0.2, 0.7);
    ctx.restore();
    ctx.strokeStyle = col(LINE); ctx.lineWidth = ol; ctx.stroke(torso);

    // arms swing opposite to the legs: a hand coming forward sits a little lower
    for (const side of [-1, 1]) {
      const fwd = -Math.sin(th + (side < 0 ? 0 : Math.PI));
      const hy = 0.9 + b - 0.04 * fwd;
      limb([side * 0.18, 1.38 + b, side * 0.235, 1.12 + b, side * 0.225, hy + 0.05], 0.09, col(L.top), ol);
      blob(side * 0.225, hy, 0.038, 0.042, col(L.skin), ol);
    }

    // neck and head
    ctx.fillStyle = col(L.skin); ctx.fillRect(-0.035, 1.42 + b, 0.07, 0.08);
    const hy = 1.585 + b;
    blob(0, hy, 0.095, 0.115, col(L.skin), 0);
    ctx.save();                                        // hair cap: clip to the head, fill the top part
    ctx.beginPath(); ctx.ellipse(0, hy, 0.095, 0.115, 0, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = col(L.hair); ctx.fillRect(-0.12, hy + 0.035, 0.24, 0.12);
    if (p.longHair) { ctx.fillRect(-0.12, hy - 0.1, 0.035, 0.2); ctx.fillRect(0.085, hy - 0.1, 0.035, 0.2); }
    ctx.restore();
    ctx.beginPath(); ctx.ellipse(0, hy, 0.095, 0.115, 0, 0, Math.PI * 2);
    ctx.strokeStyle = col(LINE); ctx.lineWidth = ol; ctx.stroke();
    blob(-0.034, hy - 0.005, 0.011, 0.014, col(EYE), 0);
    blob(0.034, hy - 0.005, 0.011, 0.014, col(EYE), 0);

    ctx.restore();
  }

  return { reset, spawn, update, collide, draw, list };
})();
