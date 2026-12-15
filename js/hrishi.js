// =====================================================================
// HRISHI — the player character module.
//
//   BODY      proportions in metres (~7.5 heads tall)
//   GAIT      run-cycle parameters
//   IK        two-bone leg solver (law of cosines)
//   update()  gait cycle → foot targets (feet locked to the road while planted),
//             pelvis bob/sway/yaw, counter-rotating shoulders, arm FK
//   draw()    contoured, shaded, outlined body parts drawn far-to-near
//   RIDE      on the bike (M4.2): the same legs, solved toward the pedals instead of the road
//
// The game calls Hrishi.update(dt, speed, laneOffset, hurt, riding) and
// Hrishi.draw(ctx, screenX, screenY, scale, tint, light), plus Hrishi.stumble(seconds) on a bump.
//   hurt  0..1  how much he limps (the game decides when and for how long)
//   tint  0..1  how red he is drawn
//   light [r,g,b] 0..1  the light of the hour (dusk darkens him with the street)
//   riding  true while he's on the bike; getting on and off blends over RIDE.blend seconds
// Nothing here reads game globals.
// Local coords: x = right, y = up, z = forward (away from the camera).
// =====================================================================
const Hrishi = (() => {
  "use strict";

  const BODY = {
    hipY: 0.95, hipHalf: 0.085, thigh: 0.45, shin: 0.45, ankleY: 0.075,
    hemY: 0.98, shoulderY: 1.45, shoulderHalf: 0.19, neckY: 1.5,
    headRise: 0.15, headRX: 0.104, headRY: 0.124,
    upperArm: 0.29, forearm: 0.25,
  };
  const GAIT = {
    tilt: 0.38,            // how much depth shows as height (camera looks down)
    refZ: 4,               // runner's distance from camera, for perspective
    strideK: 0.36, strideMin: 1.5, strideMax: 5.0,   // metres per full cycle
    dutyRun: 0.2, dutyJog: 0.34,                      // share of cycle a foot is planted
    lift: 0.4,             // how high the heel kicks
    bob: 0.045,            // pelvis vertical travel
    lean: 0.16,            // forward torso lean (radians) at full run
    armSwing: 0.75,
    limpTiming: 0.07,      // hurt leg's stance is rushed, good leg's stance is held longer
    limpDrop: 0.06,        // pelvis drops when weight lands on the hurt (left) leg
    limpTilt: 0.07,        // shoulders tilt toward the hurt side on that step
  };
  // On the bike (local coords as above; the bike is a prop of the rig, like his shoes). Seen from
  // behind: rear wheel nearest the camera, between his legs; crank in front of the saddle; bars
  // ahead of his shoulders, grips sticking out either side of the hoodie.
  const RIDE = {
    blend: 0.25,           // seconds to get on / off
    hipY: 0.92, hipZ: -0.12,             // seated on the saddle
    bbY: 0.3, bbZ: 0.2, crank: 0.17,     // bottom bracket (crank centre) and crank length
    pedalX: 0.11, ankleUp: 0.07,         // pedal spacing; ankle sits this far above the pedal
    lean: 0.5,             // forward lean (radians)
    gripX: 0.35, gripY: 1.05, gripZ: 0.46,   // wide city bars: the ends show past his hands
    metresPerRev: 7,       // road metres per crank turn (a tall gear: legs don't spin silly fast)
    R: 0.33, rearZ: -0.5, frontZ: 0.6,   // wheel radius and centres
  };
  // Look from the reference sheet: green hoodie (#496B57) with the hood down on his back,
  // ribbed hem and cuffs, navy pants (#303746), chunky beige sneakers (#D9D0BD),
  // dark curly hair (#292B30).
  let C = {
    line: "#1d1c22",
    skin: "#c98a5c", skinShade: "#a46a40", skinLight: "#e0a679",
    hair: "#292b30", hairShade: "#222428", hairLight: "#4a4e57",
    hoodie: "#496b57", hood: "#53796a", hoodieShade: "#385444", hoodieLight: "#5f8670aa", rib: "#3f5e4c", hoodInner: "#2f4639",
    pants: "#303746", pantsShade: "#232835", pantsLight: "#434b5e",
    shoe: "#d9d0bd", shoeShade: "#bcb29c", shoeDetail: "#c7bda6", sole: "#f1ece0", soleShade: "#d4cdbd",
    // the rental bike (same colours as the parked one in js/bike.js); "bike*" keys never turn red
    bikeFrame: "#f2c230", bikeFrameShade: "#c99a1c", bikeTyre: "#2a2b30", bikeMetal: "#b9bcc4", bikeSeat: "#5a3b2a",
  };
  const REAR_LIGHT = "#ff4a3a";                                      // gives off light: no tint, no dusk

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // Palette = base colour x light, then mixed toward red by the hurt tint. Every colour except
  // the outline changes. Rebuilt only when tint or light change by a visible step, so in steady
  // light a healthy Hrishi costs nothing.
  const BASE = { ...C }, RED = [215, 45, 40];
  let paletteKey = "0|1,1,1";
  function setTint(t, light) {
    t = Math.round(t * 50) / 50;                                   // small steps: fewer rebuilds
    const L = light.map((v) => Math.round(v * 40) / 40);
    const key = t + "|" + L;
    if (key === paletteKey) return;
    paletteKey = key;
    const out = {};
    for (const key in BASE) {
      const h = BASE[key];
      if (key === "line") { out[key] = h; continue; }
      const tk = key.startsWith("bike") ? 0 : t;                   // the bike doesn't blush
      const c = [1, 3, 5].map((i, j) => Math.round(parseInt(h.slice(i, i + 2), 16) * L[j] * (1 - tk) + RED[j] * tk));
      out[key] = h.length > 7 ? `rgba(${c},${parseInt(h.slice(7, 9), 16) / 255})` : `rgb(${c})`;
    }
    C = out;
  }
  const v3 = () => ({ x: 0, y: 0, z: 0 });
  const sp = () => ({ x: 0, y: 0, k: 1 });

  // ---------------- state (allocated once, mutated every frame) ----------------
  let phase = 0, runAmt = 0, bob = 0, shift = 0, yaw = 0, lean = 0, roll = 0, look = 0;
  let limp = 0, limpRoll = 0;                                        // injured gait
  let stand = 0;                                                     // 0 = moving, 1 = standing still
  let stumbleT = 0, stumbleLen = 0.55, stum = 0;                     // bump reaction (0..1 envelope)
  let rideT = 0, ride = 0, crank = 0, hipZ = 0;                      // on the bike: 0 = running, 1 = riding
  const feet = [-1, 1].map((side, i) => ({ side, off: i * 0.5, pos: v3(), z0: 0, planted: true }));
  // t = where the ankle goes: the running foot (f.pos), blended toward the pedal when riding.
  // f.pos keeps its own state (stance moves it back with the road), so blending never disturbs it.
  const legs = feet.map((f) => ({ f, t: v3(), pedal: v3(), hip: v3(), knee: v3(), ankle: v3(), s: { hip: sp(), knee: sp(), ankle: sp() } }));
  const arms = [-1, 1].map((side) => ({ side, sh: v3(), el: v3(), hd: v3(), s: { sh: sp(), el: sp(), hd: sp() } }));
  const neck = v3(), head = v3(), sNeck = sp(), sHead = sp();
  feet[0].pos.z = 0.3; feet[1].pos.z = -0.3;

  // ---------------- IK: hip + foot target → knee (knee bends forward) ----------------
  function solveLeg(L) {
    const hip = L.hip, t = L.t, L1 = BODY.thigh, L2 = BODY.shin;
    let dy = t.y - hip.y, dz = t.z - hip.z, d = Math.hypot(dy, dz);
    const maxD = L1 + L2 - 1e-4;
    if (d > maxD) { dy *= maxD / d; dz *= maxD / d; d = maxD; }   // out of reach: heel rises
    L.ankle.x = t.x; L.ankle.y = hip.y + dy; L.ankle.z = hip.z + dz;
    const A = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
    const th = Math.atan2(dz, -dy) + A;                            // thigh angle from straight down
    L.knee.x = hip.x + (t.x - hip.x) * 0.45;
    L.knee.y = hip.y - L1 * Math.cos(th);
    L.knee.z = hip.z + L1 * Math.sin(th);
  }

  // ---------------- UPDATE ----------------
  // A bump: a short lurch forward with arms thrown out. The game calls this once per hit.
  function stumble(seconds) { stumbleLen = seconds || 0.55; stumbleT = stumbleLen; }

  const mixv = (a, b, k) => a + (b - a) * k;

  function update(dt, speed, laneOffset, hurt = 0, riding = false) {
    // getting on / off: a straight ramp, eased, so it's quick but has no corners
    rideT = clamp(rideT + (riding ? dt : -dt) / RIDE.blend, 0, 1);
    ride = rideT * rideT * (3 - 2 * rideT);
    crank = (crank + (2 * Math.PI * speed * dt) / RIDE.metresPerRev) % (2 * Math.PI);
    runAmt = clamp((speed - 4) / 9, 0, 1);
    const cyc = clamp(speed * GAIT.strideK, GAIT.strideMin, GAIT.strideMax);
    const duty = GAIT.dutyJog + (GAIT.dutyRun - GAIT.dutyJog) * runAmt;
    const a = (duty * cyc) / 2;                                    // landing point ahead of the hip
    phase = (phase + (speed * dt) / cyc) % 1;

    // LIMP: warp time inside the cycle. The left foot is planted around phase 0, the right
    // around 0.5. Adding a sine makes the clock run fast near 0 (hurt leg: get off it quickly)
    // and slow near 0.5 (good leg: lean on it). Feet stay locked to the road either way,
    // because stance still moves the foot back at road speed; only the timing changes.
    limp += (hurt - limp) * Math.min(1, dt * 6);
    const gp = (phase + limp * GAIT.limpTiming * Math.sin(2 * Math.PI * phase) + 1) % 1;

    // STUMBLE envelope: 0 -> 1 -> 0 over its length
    stumbleT = Math.max(0, stumbleT - dt);
    stum = stumbleT > 0 ? Math.sin(Math.PI * (1 - stumbleT / stumbleLen)) : 0;

    // STAND: below ~1.5 m/s the gait fades into standing, so stopping doesn't freeze him mid-stride
    stand += (clamp(1 - speed / 1.5, 0, 1) - stand) * Math.min(1, dt * 5);

    for (const f of feet) {
      const u = (gp + f.off) % 1;
      f.pos.x = f.side * 0.06;
      if (u < duty) {                                              // STANCE: glued to the road
        if (!f.planted) { f.planted = true; f.pos.z = a; }
        else f.pos.z -= speed * dt;                                // moves back exactly as fast as the road
        f.pos.y = BODY.ankleY;
      } else {                                                     // SWING: heel kicks up, foot reaches forward
        if (f.planted) { f.planted = false; f.z0 = f.pos.z; }
        const w = (u - duty) / (1 - duty), e = w * w * (3 - 2 * w);
        f.pos.z = f.z0 + (a - f.z0) * e - 0.3 * runAmt * Math.sin(Math.PI * w) * (1 - w);
        f.pos.y = BODY.ankleY + GAIT.lift * (0.45 + 0.55 * runAmt) * Math.pow(Math.sin(Math.PI * Math.pow(w, 0.75)), 1.4);
      }
      if (stand > 0) {                                             // both feet down, side by side
        f.pos.z += (f.side * 0.04 - f.pos.z) * stand;
        f.pos.y += (BODY.ankleY - f.pos.y) * stand;
      }
    }
    // RIDE: each ankle follows its pedal round the crank circle (pedals half a turn apart)
    for (const L of legs) {
      const a = crank + (L.f.side < 0 ? 0 : Math.PI);
      L.pedal.x = L.f.side * RIDE.pedalX;
      L.pedal.y = RIDE.bbY - RIDE.crank * Math.cos(a);
      L.pedal.z = RIDE.bbZ + RIDE.crank * Math.sin(a);
      L.t.x = mixv(L.f.pos.x, L.pedal.x, ride);
      L.t.y = mixv(L.f.pos.y, L.pedal.y + RIDE.ankleUp, ride);
      L.t.z = mixv(L.f.pos.z, L.pedal.z - 0.04, ride);
    }

    // pelvis: lowest at mid-stance (twice per cycle), shifts over the planted foot,
    // yaws so the hip follows its swinging leg
    const ang = 2 * Math.PI * (gp - duty / 2);
    bob = -GAIT.bob * (0.5 + 0.5 * runAmt) * Math.cos(2 * ang);
    // limp: extra drop and a shoulder tilt while the hurt (left) leg carries the weight
    const onHurt = Math.max(0, Math.cos(ang));
    bob -= limp * GAIT.limpDrop * onHurt * onHurt;
    bob *= (1 - stand) * (1 - ride);                               // seated: no running bob
    limpRoll = -limp * GAIT.limpTilt * Math.cos(ang);
    // shifts over the planted foot; on the bike, a small rock toward the pedal pushing down
    shift = mixv(-0.02 * Math.cos(ang), 0.012 * Math.sin(crank), ride);
    // one smooth wave drives hips, shoulders and arms together (no kinks at foot contact)
    const wave = Math.cos(2 * Math.PI * (phase - 0.08)) * (1 - stand) * (1 - ride);   // +1 when the left leg is forward
    yaw = wave * (0.6 + 0.4 * runAmt);
    lean += (GAIT.lean * runAmt - lean) * Math.min(1, dt * 4);
    const leanAll = mixv(lean, RIDE.lean, ride) + 0.5 * stum;     // stumble pitches him forward

    // lane change: lean into it (more on the bike: he and the bike tilt together), head glances first
    const maxRoll = 0.22 + 0.1 * ride;
    roll += (clamp(laneOffset * (0.09 + 0.05 * ride), -maxRoll, maxRoll) - roll) * Math.min(1, dt * 10);
    look += (clamp(laneOffset * 0.025, -0.03, 0.03) - look) * Math.min(1, dt * 12);

    // hips
    const hipY = mixv(BODY.hipY - 0.04 * runAmt, RIDE.hipY, ride) + bob - 0.07 * stum;
    hipZ = RIDE.hipZ * ride;
    legs.forEach((L) => {
      const sd = L.f.side;
      L.hip.x = sd * BODY.hipHalf + shift; L.hip.y = hipY; L.hip.z = hipZ + sd * -0.035 * yaw;
      solveLeg(L);
    });

    // spine (FK): lean forward, shoulders counter-rotate against the hips
    const shY = hipY + (BODY.shoulderY - BODY.hipY) * Math.cos(leanAll);
    const shZ = hipZ + (BODY.shoulderY - BODY.hipY) * Math.sin(leanAll);
    arms.forEach((A) => {
      const sd = A.side;
      // shoulders counter-rotate against the hips and dip slightly with the swing
      A.sh.x = sd * BODY.shoulderHalf + shift * 0.4;
      A.sh.y = shY - sd * 0.012 * yaw;
      A.sh.z = shZ + sd * 0.07 * yaw;
      // upper arm swings from the shoulder, opposite to the same-side leg (sd*wave: + = this arm's leg forward)
      const legFwd = sd < 0 ? wave : -wave;
      const th = -GAIT.armSwing * (0.55 + 0.45 * runAmt) * legFwd * 0.8 + lean * 0.4;
      // elbow stays bent the whole cycle; bends a touch more on the forward swing
      const flex = (1.0 + 0.1 * runAmt + 0.3 * (0.5 - 0.5 * legFwd)) * (1 - 0.75 * stand);   // arms relax when standing
      A.el.x = A.sh.x + sd * 0.075; A.el.y = A.sh.y - BODY.upperArm * Math.cos(th); A.el.z = A.sh.z + BODY.upperArm * Math.sin(th);
      A.hd.x = A.el.x + sd * 0.01;  A.hd.y = A.el.y - BODY.forearm * Math.cos(th + flex); A.hd.z = A.el.z + BODY.forearm * Math.sin(th + flex);
      // RIDE: hand on the grip; elbow found like a knee (two equal bones), bent out and down
      if (ride > 0) {
        const gx = sd * RIDE.gripX, gy = RIDE.gripY, gz = RIDE.gripZ;
        const dx = gx - A.sh.x, dy = gy - A.sh.y, dz = gz - A.sh.z, d = Math.hypot(dx, dy, dz);
        const half = (BODY.upperArm + BODY.forearm) / 2, h = Math.sqrt(Math.max(0, half * half - (d / 2) * (d / 2)));
        const ex = A.sh.x + dx / 2 + sd * 0.55 * h, ey = A.sh.y + dy / 2 - 0.8 * h, ez = A.sh.z + dz / 2;
        A.el.x = mixv(A.el.x, ex, ride); A.el.y = mixv(A.el.y, ey, ride); A.el.z = mixv(A.el.z, ez, ride);
        A.hd.x = mixv(A.hd.x, gx, ride); A.hd.y = mixv(A.hd.y, gy, ride); A.hd.z = mixv(A.hd.z, gz, ride);
      }
      // stumble: arms thrown out to the sides to catch his balance
      A.el.x += sd * 0.1 * stum; A.hd.x += sd * 0.2 * stum; A.hd.y += 0.16 * stum; A.el.y += 0.05 * stum;
    });

    // head stabilises: it rides only part of the bob
    neck.x = shift * 0.3 + look; neck.y = shY + 0.05 - bob * 0.3; neck.z = shZ + 0.01;
    head.x = neck.x + look; head.y = neck.y + BODY.headRise; head.z = neck.z + 0.025;
  }

  // ---------------- DRAWING HELPERS ----------------
  let ctx, OX, OY, S;
  function proj(out, v) {                                          // local → screen (around the feet)
    const k = GAIT.refZ / (GAIT.refZ + v.z);
    out.x = v.x * S * k; out.y = -(v.y + v.z * GAIT.tilt) * S * k; out.k = k;
    return out;
  }
  const tmp = v3(), tS = sp();
  function pt(x, y, z) { tmp.x = x; tmp.y = y; tmp.z = z; proj(tS, tmp); return tS; }

  // tapered limb with a muscle bulge: widths in metres at start, bulge point m, end
  function limbPath(a, b, w0, wm, w1, m) {
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1e-6;
    const nx = -dy / L, ny = dx / L, k = S * (a.k + b.k) / 2;
    const h0 = w0 * k / 2, h1 = w1 * k / 2, c = (wm - (w0 + w1) / 4) * k;
    const mx = a.x + dx * m, my = a.y + dy * m, an = Math.atan2(ny, nx);
    ctx.beginPath();
    ctx.moveTo(a.x + nx * h0, a.y + ny * h0);
    ctx.quadraticCurveTo(mx + nx * c, my + ny * c, b.x + nx * h1, b.y + ny * h1);
    ctx.arc(b.x, b.y, h1, an, an + Math.PI, true);
    ctx.quadraticCurveTo(mx - nx * c, my - ny * c, a.x - nx * h0, a.y - ny * h0);
    ctx.arc(a.x, a.y, h0, an + Math.PI, an, true);
    ctx.closePath();
  }
  // fill, shade the side away from the light (light from upper left), outline
  function limb(a, b, w0, wm, w1, m, base, shade, light) {
    limbPath(a, b, w0, wm, w1, m);
    ctx.fillStyle = base; ctx.fill();
    ctx.save(); ctx.clip();
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1e-6;
    let nx = -dy / L, ny = dx / L; if (nx < 0) { nx = -nx; ny = -ny; }
    const k = S * (a.k + b.k) / 2, o = wm * k * 0.42;
    ctx.lineCap = "round";
    ctx.strokeStyle = shade; ctx.lineWidth = wm * k * 0.45;
    ctx.beginPath(); ctx.moveTo(a.x + nx * o, a.y + ny * o); ctx.lineTo(b.x + nx * o, b.y + ny * o); ctx.stroke();
    if (light) {
      ctx.strokeStyle = light; ctx.lineWidth = wm * k * 0.14;
      ctx.beginPath(); ctx.moveTo(a.x - nx * o * 0.9, a.y - ny * o * 0.9); ctx.lineTo(b.x - nx * o * 0.9, b.y - ny * o * 0.9); ctx.stroke();
    }
    ctx.restore();
    limbPath(a, b, w0, wm, w1, m);
    ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.022 * S); ctx.stroke();
  }
  function ellipse(x, y, rx, ry, rot, fill, stroke = true) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.02 * S); ctx.stroke(); }
  }
  function curve(x1, y1, cx, cy, x2, y2, color, w) {
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(0.75, w * S); ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(cx, cy, x2, y2); ctx.stroke();
  }

  // ---------------- BODY PARTS ----------------
  const along = (a, b, t, out) => { out.x = a.x + (b.x - a.x) * t; out.y = a.y + (b.y - a.y) * t; out.k = a.k + (b.k - a.k) * t; return out; };
  const q1 = sp(), q2 = sp(), q3 = sp();

  function drawShoe(a, lifted) {
    const k = a.k;
    if (lifted) {                                                     // chunky sole toward the camera
      ellipse(a.x, a.y + 0.03 * S * k, 0.075 * S * k, 0.135 * S * k, 0, C.sole);
      ellipse(a.x, a.y + 0.03 * S * k, 0.05 * S * k, 0.1 * S * k, 0, C.soleShade, false);
      for (let i = -2; i <= 2; i++) curve(a.x - 0.04 * S * k, a.y + (0.03 + i * 0.03) * S * k, a.x, a.y + (0.04 + i * 0.03) * S * k, a.x + 0.04 * S * k, a.y + (0.03 + i * 0.03) * S * k, "rgba(0,0,0,0.18)", 0.01);
      return;
    }
    const hx = a.x, hy = a.y + 0.012 * S * k, rw = 0.08 * S * k, rh = 0.075 * S * k;
    ctx.beginPath();                                                  // rounded heel of a chunky sneaker
    ctx.moveTo(hx - rw, hy + rh * 0.5); ctx.lineTo(hx - rw * 0.95, hy - rh * 0.35);
    ctx.quadraticCurveTo(hx, hy - rh * 1.25, hx + rw * 0.95, hy - rh * 0.35);
    ctx.lineTo(hx + rw, hy + rh * 0.5); ctx.closePath();
    ctx.fillStyle = C.shoe; ctx.fill();
    ctx.save(); ctx.clip(); ctx.fillStyle = C.shoeShade; ctx.fillRect(hx + rw * 0.35, hy - rh * 2, rw, rh * 4); ctx.restore();
    ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.02 * S); ctx.stroke();
    curve(hx - rw * 0.55, hy - rh * 0.55, hx, hy - rh * 0.2, hx + rw * 0.55, hy - rh * 0.55, C.shoeDetail, 0.014);   // heel tab
    ctx.fillStyle = C.sole; ctx.beginPath(); ctx.roundRect(hx - rw * 1.05, hy + rh * 0.45, rw * 2.1, rh * 0.6, rh * 0.2); ctx.fill(); ctx.stroke();
  }

  function drawLeg(L) {
    const s = L.s; proj(s.hip, L.hip); proj(s.knee, L.knee); proj(s.ankle, L.ankle);
    const a = s.ankle;
    limb(s.knee, a, 0.145, 0.15, 0.13, 0.4, C.pants, C.pantsShade, C.pantsLight);       // straight-leg pants
    limb(s.hip, s.knee, 0.2, 0.205, 0.155, 0.35, C.pants, C.pantsShade, C.pantsLight);
    const kx = s.knee.x, ky = s.knee.y, kw = 0.055 * S;                                  // creases
    curve(kx - kw, ky - kw * 0.3, kx, ky + kw * 0.4, kx + kw, ky - kw * 0.3, C.pantsShade, 0.016);
    const b = along(s.knee, a, 0.75, q3);
    curve(b.x - kw * 0.8, b.y, b.x, b.y + kw * 0.35, b.x + kw * 0.7, b.y - kw * 0.1, C.pantsShade, 0.013);
    drawShoe(a, ride < 0.5 && !L.f.planted && L.ankle.z < L.knee.z - 0.12 && L.ankle.y > 0.2);
  }

  function drawSeat() {
    const hY = legs[0].hip.y, sh = shift, z = hipZ;
    const wl = pt(-0.18 + sh, hY + 0.1, z), wlx = wl.x, wly = wl.y;
    const wr = pt(0.18 + sh, hY + 0.1, z), wrx = wr.x;
    const bl = pt(-0.175 + sh, hY - 0.06, z - 0.03 * yaw), blx = bl.x, bly = bl.y;
    const br = pt(0.175 + sh, hY - 0.06, z + 0.03 * yaw), brx = br.x, bry = br.y;
    const cr = pt(sh, hY - 0.12, z), crx = cr.x, cry = cr.y;
    ctx.beginPath();
    ctx.moveTo(wlx, wly); ctx.lineTo(wrx, wly);
    ctx.quadraticCurveTo(wrx + 0.02 * S, (wly + bry) / 2, brx, bry);
    ctx.quadraticCurveTo((brx + crx) / 2 + 0.02 * S, cry + 0.03 * S, crx, cry - 0.02 * S);
    ctx.quadraticCurveTo((blx + crx) / 2 - 0.02 * S, cry + 0.03 * S, blx, bly);
    ctx.quadraticCurveTo(wlx - 0.02 * S, (wly + bly) / 2, wlx, wly);
    ctx.closePath();
    ctx.fillStyle = C.pants; ctx.fill();
    ctx.save(); ctx.clip(); ctx.fillStyle = C.pantsShade; ctx.fillRect(crx + 0.06 * S, wly, 0.2 * S, 0.3 * S); ctx.restore();
    ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.022 * S); ctx.stroke();
    curve(crx, wly, crx + 0.005 * S, (wly + cry) / 2, crx, cry - 0.02 * S, C.pantsShade, 0.014);
  }

  function drawArm(A) {
    const s = A.s; proj(s.sh, A.sh); proj(s.el, A.el); proj(s.hd, A.hd);
    // full, slightly baggy hoodie sleeve with a ribbed cuff at the wrist
    limb(s.el, s.hd, 0.135, 0.14, 0.105, 0.35, C.hoodie, C.hoodieShade, C.hoodieLight);
    limb(s.sh, s.el, 0.175, 0.18, 0.145, 0.3, C.hoodie, C.hoodieShade, C.hoodieLight);
    const ex = s.el.x, ey = s.el.y, w = 0.045 * S;                                       // elbow folds
    curve(ex - w, ey - w * 0.8, ex, ey - w * 0.2, ex + w, ey - w * 0.8, C.hoodieShade, 0.015);
    limb(along(s.el, s.hd, 0.76, q1), along(s.el, s.hd, 0.9, q2), 0.105, 0.105, 0.1, 0.5, C.rib, C.hoodieShade, null);
    const hx = s.hd.x, hy = s.hd.y + 0.025 * S;
    ellipse(hx, hy, 0.05 * S * s.hd.k, 0.058 * S * s.hd.k, 0, C.skin);
    ellipse(hx + A.side * 0.012 * S, hy + 0.012 * S, 0.026 * S, 0.034 * S, 0, C.skinShade, false);
  }

  // =====================================================================
  // UPPER BODY CLIPART — hoodie, hood and hair drawn as ONE fixed illustration
  // (like the reference picture). It doesn't deform; it rides on the body:
  // follows the hips, bobs with each step and sways slightly. Arms and legs animate on top.
  // Coordinates: metres, origin at the centre of the hips, y pointing DOWN (screen style).
  // =====================================================================
  const HOODIE = [   // body: hem → armpit → rounded shoulder → neckline, mirrored
    ["M", -0.205, 0.04], ["Q", -0.235, -0.15, -0.228, -0.34], ["Q", -0.27, -0.47, -0.17, -0.515],
    ["Q", 0, -0.545, 0.17, -0.515], ["Q", 0.27, -0.47, 0.228, -0.34], ["Q", 0.235, -0.15, 0.205, 0.04],
    ["Q", 0, 0.065, -0.205, 0.04], ["Z"]];
  const HOOD = [     // hood lying on the upper back, pointed at the bottom
    ["M", -0.165, -0.545], ["Q", -0.215, -0.36, 0, -0.255], ["Q", 0.215, -0.36, 0.165, -0.545],
    ["Q", 0, -0.62, -0.165, -0.545], ["Z"]];
  const HAIR_SHAPE = [  // back of the head: wide rounded crown, soft tufts, clean cut over the hood
    ["M", -0.13, -0.59], ["C", -0.15, -0.66, -0.15, -0.74, -0.115, -0.785],
    ["Q", -0.125, -0.82, -0.09, -0.83], ["Q", -0.07, -0.865, -0.03, -0.85],
    ["Q", -0.01, -0.885, 0.03, -0.86], ["Q", 0.07, -0.875, 0.085, -0.835],
    ["Q", 0.13, -0.83, 0.125, -0.785], ["C", 0.155, -0.74, 0.152, -0.66, 0.13, -0.59],
    ["Q", 0.115, -0.575, 0.095, -0.585], ["Q", 0.07, -0.57, 0.045, -0.583], ["Q", 0.015, -0.568, -0.015, -0.582],
    ["Q", -0.045, -0.568, -0.07, -0.583], ["Q", -0.1, -0.572, -0.13, -0.59], ["Z"]];

  function shape(cmds) {             // turn a command list into a Path2D in screen pixels
    const p = new Path2D();
    for (const c of cmds) {
      if (c[0] === "M") p.moveTo(c[1] * S, c[2] * S);
      else if (c[0] === "L") p.lineTo(c[1] * S, c[2] * S);
      else if (c[0] === "Q") p.quadraticCurveTo(c[1] * S, c[2] * S, c[3] * S, c[4] * S);
      else if (c[0] === "C") p.bezierCurveTo(c[1] * S, c[2] * S, c[3] * S, c[4] * S, c[5] * S, c[6] * S);
      else p.closePath();
    }
    return p;
  }
  function art(path, fill, shadeFn) { // flat fill + one shade + outline: clipart style
    ctx.fillStyle = fill; ctx.fill(path);
    if (shadeFn) { ctx.save(); ctx.clip(path); shadeFn(); ctx.restore(); }
    ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1.2, 0.022 * S); ctx.lineJoin = "round"; ctx.stroke(path);
  }
  const line = (x1, y1, cx, cy, x2, y2, color, w) => curve(x1 * S, y1 * S, cx * S, cy * S, x2 * S, y2 * S, color, w);

  function drawUpper() {
    const hip = pt(shift, legs[0].hip.y, hipZ);
    ctx.save();
    ctx.translate(hip.x, hip.y);
    ctx.rotate(yaw * 0.035);                                   // gentle sway with the stride
    // seen from behind, pitching forward makes the back look shorter (riding: leaning over the bars)
    ctx.scale(1, Math.cos(lean + 0.5 * stum) / Math.cos(lean) * (1 - 0.07 * ride));

    // hoodie body
    art(shape(HOODIE), C.hoodie, () => {
      ctx.fillStyle = C.hoodieShade;                           // shade on the right flank
      ctx.beginPath(); ctx.ellipse(0.2 * S, -0.2 * S, 0.09 * S, 0.4 * S, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.rib;                                   // ribbed waistband
      ctx.fillRect(-0.3 * S, -0.045 * S, 0.6 * S, 0.12 * S);
      ctx.strokeStyle = "rgba(0,0,0,0.18)"; ctx.lineWidth = Math.max(0.6, 0.006 * S);
      for (let x = -0.2; x < 0.2; x += 0.024) { ctx.beginPath(); ctx.moveTo(x * S, -0.04 * S); ctx.lineTo(x * S, 0.06 * S); ctx.stroke(); }
    });
    line(-0.205, -0.045, 0, -0.035, 0.205, -0.045, C.line, 0.014);                  // band seam
    line(-0.1, -0.08, -0.06, -0.13, -0.01, -0.1, C.hoodieShade, 0.013);             // folds above the band
    line(0.03, -0.1, 0.08, -0.14, 0.13, -0.09, C.hoodieShade, 0.013);
    line(-0.205, -0.44, -0.22, -0.4, -0.225, -0.34, C.hoodieShade, 0.012);          // shoulder seams
    line(0.205, -0.44, 0.22, -0.4, 0.225, -0.34, C.hoodieShade, 0.012);

    // hood
    art(shape(HOOD), C.hood, () => {
      ctx.fillStyle = C.hoodieShade;
      ctx.beginPath(); ctx.ellipse(0.11 * S, -0.42 * S, 0.07 * S, 0.17 * S, 0.35, 0, Math.PI * 2); ctx.fill();
    });
    line(0, -0.265, 0.004, -0.4, 0, -0.5, C.hoodieShade, 0.014);                    // centre seam
    line(-0.13, -0.53, -0.1, -0.44, -0.04, -0.38, C.hoodieShade, 0.011);            // a soft fold

    // head: ears peek out, then the hair shape covers the back of the head
    const hb = -bob * 0.25;                                    // head steadies itself a little
    ctx.translate(look * S, hb * S);
    for (const d of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(d * 0.145 * S, -0.69 * S, 0.024 * S, 0.038 * S, d * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = C.skin; ctx.fill(); ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.018 * S); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(d * 0.148 * S, -0.688 * S, 0.01 * S, 0.02 * S, d * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = C.skinShade; ctx.fill();
    }
    art(shape(HAIR_SHAPE), C.hair, () => {
      ctx.fillStyle = C.hairShade;                             // darker lower-right, lighter sheen top-left
      ctx.beginPath(); ctx.ellipse(0.1 * S, -0.65 * S, 0.07 * S, 0.11 * S, 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.hairLight;
      ctx.beginPath(); ctx.ellipse(-0.06 * S, -0.77 * S, 0.055 * S, 0.02 * S, -0.5, 0, Math.PI * 2); ctx.fill();
    });
    line(-0.08, -0.8, -0.05, -0.7, -0.075, -0.61, C.hairShade, 0.01);               // a few strand lines
    line(0.01, -0.82, 0.03, -0.72, 0.01, -0.61, C.hairShade, 0.01);
    line(0.08, -0.8, 0.1, -0.71, 0.085, -0.62, C.hairShade, 0.01);
    ctx.restore();
  }

  // ---------------- THE BIKE HE RIDES ----------------
  // Seen from behind most of a bike is edge-on, so each part is a projected line with a width.
  function bar(pts, color, w) {                    // outlined stroke through 3D points
    ctx.beginPath();
    pts.forEach((p, i) => { const q = pt(p[0], p[1], p[2]); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = C.line; ctx.lineWidth = (w + 0.03) * S; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = w * S; ctx.stroke();
  }
  function wheel(zc) {                             // edge-on: a tall thin tyre
    const pts = [];
    for (let i = 0; i <= 16; i++) { const a = (i / 16) * 2 * Math.PI; pts.push([0, RIDE.R + RIDE.R * Math.sin(a), zc + RIDE.R * Math.cos(a)]); }
    bar(pts, C.bikeTyre, 0.05);
  }
  // far parts: front wheel, fork, bars, frame, saddle, cranks (drawn before his legs)
  function drawBikeBack() {
    const R = RIDE, head = [0, 0.86, R.gripZ + 0.02];
    wheel(R.frontZ);
    bar([[0, R.R, R.frontZ], head], C.bikeMetal, 0.035);                                   // fork
    bar([[-R.gripX - 0.03, R.gripY, R.gripZ - 0.03], [-0.12, R.gripY + 0.03, R.gripZ + 0.04], [0, R.gripY + 0.01, R.gripZ + 0.05],
         [0.12, R.gripY + 0.03, R.gripZ + 0.04], [R.gripX + 0.03, R.gripY, R.gripZ - 0.03]], C.bikeMetal, 0.03);   // handlebar
    bar([[0, R.gripY + 0.01, R.gripZ + 0.05], head], C.bikeMetal, 0.035);                  // stem
    for (const sd of [-1, 1]) {
      bar([[sd * (R.gripX - 0.04), R.gripY, R.gripZ - 0.03], [sd * (R.gripX + 0.07), R.gripY - 0.005, R.gripZ - 0.04]], C.bikeTyre, 0.045);   // grips
      bar([[sd * (R.gripX - 0.07), R.gripY + 0.02, R.gripZ - 0.01], [sd * (R.gripX + 0.02), R.gripY - 0.04, R.gripZ - 0.12]], C.bikeMetal, 0.018);   // brake levers
    }
    bar([head, [0, R.bbY, R.bbZ], [0, R.hipY - 0.1, R.hipZ - 0.02]], C.bikeFrame, 0.05);   // down tube, seat tube
    bar([[-0.08, R.hipY - 0.06, R.hipZ - 0.06], [0.08, R.hipY - 0.06, R.hipZ - 0.06]], C.bikeSeat, 0.07);   // saddle
    for (const L of legs) bar([[L.f.side * 0.05, R.bbY, R.bbZ], [L.pedal.x, L.pedal.y, L.pedal.z]], C.bikeMetal, 0.03);   // cranks
    for (const L of legs) bar([[L.pedal.x - 0.05, L.pedal.y, L.pedal.z], [L.pedal.x + 0.05, L.pedal.y, L.pedal.z]], C.bikeTyre, 0.035);   // pedals
  }
  // near parts: rear wheel between his legs, mudguard, rack and a rear light (drawn last)
  function drawBikeFront() {
    const R = RIDE;
    wheel(R.rearZ);
    const guard = [];
    for (let i = 0; i <= 6; i++) { const a = Math.PI * (0.55 + 0.35 * i / 6); guard.push([0, R.R + (R.R + 0.04) * Math.sin(a), R.rearZ - (R.R + 0.04) * Math.cos(a)]); }
    bar(guard, C.bikeFrame, 0.055);                                                          // mudguard, back half of the wheel
    bar([[-0.09, R.R * 2 + 0.07, R.rearZ + 0.05], [0.09, R.R * 2 + 0.07, R.rearZ + 0.05]], C.bikeMetal, 0.03);   // rack
    const l = pt(0, R.R + 0.2, R.rearZ - R.R - 0.02);                                       // rear light on the guard
    ctx.fillStyle = REAR_LIGHT; ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.015 * S);
    ctx.beginPath(); ctx.roundRect(l.x - 0.035 * S, l.y - 0.025 * S, 0.07 * S, 0.05 * S, 0.01 * S); ctx.fill(); ctx.stroke();
  }

  // ---------------- DRAW ----------------
  const legOrder = [legs[0], legs[1]];
  function draw(c, x, y, scale, tint = 0, light = [1, 1, 1]) {
    ctx = c; OX = x; OY = y; S = scale;
    setTint(tint, light);
    // shadow shrinks a little when the body is in the air
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath(); ctx.ellipse(x + shift * S, y + 0.02 * S, 0.33 * S * (1 - bob * 2) * (1 - 0.35 * ride), 0.085 * S * (1 + 1.2 * ride), 0, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    // lean pivot: his feet when running; where the rear tyre meets the road when riding
    // (that point sits lower on screen, because it's nearer the camera)
    const pivot = 0.2 * S * ride;
    ctx.translate(x, y + pivot);
    ctx.rotate(roll + limpRoll - 0.08 * stum);
    ctx.translate(0, -pivot);
    ctx.lineJoin = "round";
    // painter's order: further from the camera first
    if (legOrder[0].knee.z < legOrder[1].knee.z) { const t = legOrder[0]; legOrder[0] = legOrder[1]; legOrder[1] = t; }
    // the bike appears with him: it fades in while he gets on (no pop), fades out as he gets off
    if (ride > 0) { ctx.globalAlpha = ride; drawBikeBack(); ctx.globalAlpha = 1; }
    drawLeg(legOrder[0]); drawLeg(legOrder[1]);
    drawSeat();
    drawUpper();
    // both arms sit at his sides, always drawn over the back so hands never vanish or pop;
    // the arm further from the camera goes first
    if (arms[0].el.z > arms[1].el.z) { drawArm(arms[0]); drawArm(arms[1]); }
    else { drawArm(arms[1]); drawArm(arms[0]); }
    if (ride > 0) { ctx.globalAlpha = ride; drawBikeFront(); ctx.globalAlpha = 1; }
    ctx.restore();
  }

  return { update, draw, stumble, name: "Hrishi", _arms: arms, _legs: legs };   // _arms: exposed for the smoothness test
})();
