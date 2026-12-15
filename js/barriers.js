// =====================================================================
// BARRIERS — fixed obstacles on the construction level.
//
//   reset(opts)
//   spawn(z, lanes, row)   one barrier in each of `lanes` (-1 / 0 / 1) at distance z
//   update(dt, roadSpeed)  barriers don't move: the road carries them toward the camera
//   collide(x, z, halfWidth, depth)
//                          swept hit test like js/pedestrians.js; returns the barrier hit or null
//   draw(ctx, b, screenX, screenY, scale, hazeRGB, hazeAmount, light)
//   list
//
// Two kinds, both filling most of a lane (so a half-finished lane change still hits):
//   barricade  striped A-frame with a blinking lamp; bumped, it falls over backwards
//   cones      three traffic cones; bumped, they scatter
// Where barriers go is decided by js/level.js. Nothing here reads game globals.
// =====================================================================
const Barriers = (() => {
  "use strict";

  const OPT = {
    laneWidth: 2.2,
    seed: 1,
    coneChance: 0.4,     // share of barriers that are cone rows instead of barricades
    gravity: 12,
  };
  const HALF = { barricade: 0.85, cones: 0.85 };   // half-width for collision, metres

  let seed = 1, time = 0;
  function rnd() {                                 // mulberry32, as in the other modules
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  const list = [];

  function reset(opts) {
    Object.assign(OPT, opts || {});
    seed = OPT.seed | 0;
    list.length = 0;
  }

  function spawn(z, lanes, row = 0) {
    for (const lane of lanes) {
      const kind = rnd() < OPT.coneChance ? "cones" : "barricade";
      const b = {
        row, lane, kind, x: lane * OPT.laneWidth, z: z + (rnd() - 0.5) * 0.6, prevZ: z,
        hit: false, knock: 0, dir: 0, blink: rnd() * 6,
        cones: kind === "cones" ? [-0.6, 0, 0.6].map((cx) => ({ x: cx + (rnd() - 0.5) * 0.12, y: 0, vx: 0, vy: 0, spin: 0, rot: 0 })) : null,
      };
      list.push(b);
    }
  }

  function update(dt, roadSpeed) {
    time += dt;
    for (const b of list) {
      b.prevZ = b.z;
      b.z -= roadSpeed * dt;
      if (!b.hit) continue;
      b.knock += dt;
      if (b.cones) for (const c of b.cones) {      // each cone is a little projectile
        if (c.y <= 0 && c.vy <= 0 && b.knock > 0.05) {          // landed: slide to a stop
          c.vx *= Math.exp(-6 * dt); c.x += c.vx * dt; continue;
        }
        c.x += c.vx * dt; c.vy -= OPT.gravity * dt; c.y = Math.max(0, c.y + c.vy * dt);
        c.rot += c.spin * dt;
      }
    }
    for (let i = list.length - 1; i >= 0; i--) if (list[i].z < 0.5) list.splice(i, 1);
  }

  // Same swept test as pedestrians (see js/pedestrians.js for why it's swept).
  function collide(x, z, halfWidth, depth) {
    for (const b of list) {
      if (b.hit) continue;
      if (Math.abs(b.x - x) > halfWidth + HALF[b.kind]) continue;
      if (b.z > z + depth || b.prevZ < z - depth) continue;
      b.hit = true; b.knock = 0;
      // Math.random, not rnd(): rnd() builds the street, and a bump mustn't change what comes later
      b.dir = b.x === x ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(b.x - x);   // away from Hrishi
      if (b.cones) for (const c of b.cones) {
        const away = Math.sign(c.x - (x - b.x)) || b.dir;               // each cone flies away from where he hit
        c.vx = away * (1.5 + Math.random() * 2); c.vy = 2.5 + Math.random() * 2; c.spin = away * (6 + Math.random() * 6);
      }
      return b;
    }
    return null;
  }

  // ---------------- DRAW ----------------
  // Like pedestrians: context scaled (k, -k), so units are metres and y points up.
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const C = {
    line: hex("#1d1c22"), orange: hex("#f08a24"), white: hex("#f4f1ea"), leg: hex("#4a4d57"),
    lampOn: hex("#ffc93c"), lampOff: hex("#9a7a2a"), coneBase: hex("#2b2d33"),
  };
  let ctx, haze, hz, lt;
  // colour under the light, then faded into the haze (same recipe as fogged() in index.html)
  const ch = (c, i) => (c[i] * lt[i] + (haze[i] - c[i] * lt[i]) * hz) | 0;
  const col = (c) => `rgb(${ch(c, 0)},${ch(c, 1)},${ch(c, 2)})`;
  // things that give off light (the lamp) ignore the light of the hour
  const glow = (c) => `rgb(${(c[0] + (haze[0] - c[0]) * hz * 0.5) | 0},${(c[1] + (haze[1] - c[1]) * hz * 0.5) | 0},${(c[2] + (haze[2] - c[2]) * hz * 0.5) | 0})`;

  function rect(x, y, w, h, fill, ol) {
    ctx.beginPath(); ctx.rect(x, y, w, h);
    ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = col(C.line); ctx.lineWidth = ol; ctx.stroke();
  }
  // a board with diagonal orange / white stripes
  function stripedBoard(x, y, w, h, ol) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = col(C.white); ctx.fillRect(x, y, w, h);
    ctx.fillStyle = col(C.orange);
    for (let sx = x - h; sx < x + w; sx += 0.36) {
      ctx.beginPath(); ctx.moveTo(sx, y); ctx.lineTo(sx + 0.18, y); ctx.lineTo(sx + 0.18 + h, y + h); ctx.lineTo(sx + h, y + h); ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = col(C.line); ctx.lineWidth = ol; ctx.strokeRect(x, y, w, h);
  }

  function drawBarricade(b, ol) {
    // bumped: falls over backwards; from the front that looks like it gets shorter and slides a bit
    const fall = b.hit ? Math.min(1, b.knock / 0.3) : 0;
    ctx.translate(b.dir * 0.3 * fall, 0);
    ctx.scale(1, 1 - 0.8 * fall * fall);
    for (const lx of [-0.72, 0.72]) {              // A-frame legs, splayed
      ctx.beginPath(); ctx.moveTo(lx - 0.12, 0); ctx.lineTo(lx, 1.02); ctx.lineTo(lx + 0.12, 0);
      ctx.strokeStyle = col(C.line); ctx.lineWidth = 0.09 + ol * 2; ctx.lineCap = "round"; ctx.stroke();
      ctx.strokeStyle = col(C.leg); ctx.lineWidth = 0.09; ctx.stroke();
    }
    stripedBoard(-0.88, 0.78, 1.76, 0.24, ol);     // top board
    stripedBoard(-0.88, 0.42, 1.76, 0.2, ol);      // lower board
    // lamp on the corner, blinking (off once it's knocked over)
    const on = !b.hit && Math.sin((time + b.blink) * 6) > 0;
    rect(0.56, 1.02, 0.06, 0.08, col(C.leg), ol);
    ctx.beginPath(); ctx.arc(0.59, 1.17, 0.075, 0, Math.PI * 2);
    ctx.fillStyle = on ? glow(C.lampOn) : col(C.lampOff); ctx.fill();
    ctx.strokeStyle = col(C.line); ctx.lineWidth = ol; ctx.stroke();
    if (on) {                                      // soft glow
      ctx.fillStyle = `rgba(255,201,60,${0.25 * (1 - hz)})`;
      ctx.beginPath(); ctx.arc(0.59, 1.17, 0.18, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawCone(c, ol) {
    ctx.save();
    ctx.translate(c.x, c.y + 0.03); ctx.rotate(-c.rot);
    rect(-0.22, -0.03, 0.44, 0.06, col(C.coneBase), ol);        // square rubber base
    ctx.beginPath(); ctx.moveTo(-0.17, 0.03); ctx.lineTo(-0.035, 0.7); ctx.lineTo(0.035, 0.7); ctx.lineTo(0.17, 0.03); ctx.closePath();
    ctx.fillStyle = col(C.orange); ctx.fill();
    ctx.save(); ctx.clip();                                       // reflective white band
    ctx.fillStyle = col(C.white); ctx.fillRect(-0.2, 0.3, 0.4, 0.13);
    ctx.fillStyle = "rgba(0,0,0,0.12)"; ctx.fillRect(0.02, 0, 0.2, 0.75);   // shaded right side
    ctx.restore();
    ctx.strokeStyle = col(C.line); ctx.lineWidth = ol; ctx.stroke();
    ctx.restore();
  }

  function draw(c, b, sx, sy, scale, hazeRGB, hazeAmount, light = [1, 1, 1]) {
    ctx = c; haze = hazeRGB; hz = hazeAmount; lt = light;
    const ol = Math.max(1 / scale, 0.022);
    if (!(b.hit && b.cones)) {                                    // shadow (scattered cones leave none)
      ctx.fillStyle = `rgba(0,0,0,${0.22 * (1 - hz)})`;
      ctx.beginPath(); ctx.ellipse(sx, sy + 0.02 * scale, 0.95 * scale, 0.09 * scale, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.save();
    ctx.translate(sx, sy); ctx.scale(scale, -scale);
    ctx.lineJoin = "round";
    if (b.kind === "barricade") drawBarricade(b, ol);
    else for (const cone of b.cones) drawCone(cone, ol);
    ctx.restore();
  }

  return { reset, spawn, update, collide, draw, list };
})();
