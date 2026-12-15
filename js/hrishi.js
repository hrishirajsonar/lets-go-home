// =====================================================================
// HRISHI — the player character module.
//
//   BODY      proportions in metres (~7.5 heads tall)
//   GAIT      run-cycle parameters
//   IK        two-bone leg solver (law of cosines)
//   update()  gait cycle → foot targets (feet locked to the road while planted),
//             pelvis bob/sway/yaw, counter-rotating shoulders, arm FK
//   draw()    contoured, shaded, outlined body parts drawn far-to-near
//
// The game only calls Hrishi.update(dt, speed, laneOffset) and
// Hrishi.draw(ctx, screenX, screenY, scale). Nothing here reads game globals.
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
  };
  // Look based on the reference art: messy black hair, charcoal jacket with rolled
  // sleeves, cream tee, brown crossbody satchel, olive cargo joggers with teal
  // patches, bare ankles, black sneakers with teal stripes, black wristband.
  const C = {
    line: "#16141b",
    skin: "#c58350", skinShade: "#9c6136", skinLight: "#dba071",
    hair: "#121214", hairLight: "#30333b",
    jacket: "#3b4047", jacketShade: "#2a2e34", jacketLight: "#5a616b88", jacketRoll: "#4a5058",
    tee: "#e4cfa6",
    pants: "#58612f", pantsShade: "#434a22", pantsLight: "#6f7a3f", pantsCuff: "#4a5226", patch: "#7fa59b",
    shoe: "#26282e", shoeShade: "#17181c", stripe: "#3fa6ad", sole: "#50535b", soleShade: "#3a3c43",
    strap: "#5a3d28", bag: "#634631", bagDark: "#46301f", band: "#141416", cord: "#2a2a2e",
  };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const v3 = () => ({ x: 0, y: 0, z: 0 });
  const sp = () => ({ x: 0, y: 0, k: 1 });

  // ---------------- state (allocated once, mutated every frame) ----------------
  let phase = 0, runAmt = 0, bob = 0, shift = 0, yaw = 0, lean = 0, roll = 0, look = 0;
  const feet = [-1, 1].map((side, i) => ({ side, off: i * 0.5, pos: v3(), z0: 0, planted: true }));
  const legs = feet.map((f) => ({ f, hip: v3(), knee: v3(), ankle: v3(), s: { hip: sp(), knee: sp(), ankle: sp() } }));
  const arms = [-1, 1].map((side) => ({ side, sh: v3(), el: v3(), hd: v3(), s: { sh: sp(), el: sp(), hd: sp() } }));
  const neck = v3(), head = v3(), sNeck = sp(), sHead = sp();
  feet[0].pos.z = 0.3; feet[1].pos.z = -0.3;

  // ---------------- IK: hip + foot target → knee (knee bends forward) ----------------
  function solveLeg(L) {
    const hip = L.hip, t = L.f.pos, L1 = BODY.thigh, L2 = BODY.shin;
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
  function update(dt, speed, laneOffset) {
    runAmt = clamp((speed - 4) / 9, 0, 1);
    const cyc = clamp(speed * GAIT.strideK, GAIT.strideMin, GAIT.strideMax);
    const duty = GAIT.dutyJog + (GAIT.dutyRun - GAIT.dutyJog) * runAmt;
    const a = (duty * cyc) / 2;                                    // landing point ahead of the hip
    phase = (phase + (speed * dt) / cyc) % 1;

    for (const f of feet) {
      const u = (phase + f.off) % 1;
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
    }

    // pelvis: lowest at mid-stance (twice per cycle), shifts over the planted foot,
    // yaws so the hip follows its swinging leg
    const ang = 2 * Math.PI * (phase - duty / 2);
    bob = -GAIT.bob * (0.5 + 0.5 * runAmt) * Math.cos(2 * ang);
    shift = -0.02 * Math.cos(ang);
    // one smooth wave drives hips, shoulders and arms together (no kinks at foot contact)
    const wave = Math.cos(2 * Math.PI * (phase - 0.08));            // +1 when the left leg is forward
    yaw = wave * (0.6 + 0.4 * runAmt);
    lean += (GAIT.lean * runAmt - lean) * Math.min(1, dt * 4);

    // lane change: lean into it, head glances first
    roll += (clamp(laneOffset * 0.09, -0.22, 0.22) - roll) * Math.min(1, dt * 10);
    look += (clamp(laneOffset * 0.025, -0.03, 0.03) - look) * Math.min(1, dt * 12);

    // hips
    const hipY = BODY.hipY - 0.04 * runAmt + bob;
    legs.forEach((L) => {
      const sd = L.f.side;
      L.hip.x = sd * BODY.hipHalf + shift; L.hip.y = hipY; L.hip.z = sd * -0.035 * yaw;
      solveLeg(L);
    });

    // spine (FK): lean forward, shoulders counter-rotate against the hips
    const shY = hipY + (BODY.shoulderY - BODY.hipY) * Math.cos(lean);
    const shZ = (BODY.shoulderY - BODY.hipY) * Math.sin(lean);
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
      const flex = 1.0 + 0.1 * runAmt + 0.3 * (0.5 - 0.5 * legFwd);
      A.el.x = A.sh.x + sd * 0.075; A.el.y = A.sh.y - BODY.upperArm * Math.cos(th); A.el.z = A.sh.z + BODY.upperArm * Math.sin(th);
      A.hd.x = A.el.x + sd * 0.01;  A.hd.y = A.el.y - BODY.forearm * Math.cos(th + flex); A.hd.z = A.el.z + BODY.forearm * Math.sin(th + flex);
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
    if (lifted) {                                                     // sole toward the camera
      ellipse(a.x, a.y + 0.03 * S * k, 0.07 * S * k, 0.13 * S * k, 0, C.sole);
      for (let i = -2; i <= 2; i++) curve(a.x - 0.045 * S * k, a.y + (0.03 + i * 0.03) * S * k, a.x, a.y + (0.04 + i * 0.03) * S * k, a.x + 0.045 * S * k, a.y + (0.03 + i * 0.03) * S * k, C.soleShade, 0.012);
      return;
    }
    const hx = a.x, hy = a.y + 0.015 * S * k, rw = 0.075 * S * k, rh = 0.07 * S * k;
    ctx.beginPath();
    ctx.moveTo(hx - rw, hy + rh * 0.6); ctx.lineTo(hx - rw * 0.95, hy - rh * 0.4);
    ctx.quadraticCurveTo(hx, hy - rh * 1.2, hx + rw * 0.95, hy - rh * 0.4);
    ctx.lineTo(hx + rw, hy + rh * 0.6); ctx.closePath();
    ctx.fillStyle = C.shoe; ctx.fill();
    ctx.save(); ctx.clip(); ctx.fillStyle = C.shoeShade; ctx.fillRect(hx + rw * 0.35, hy - rh * 2, rw, rh * 4); ctx.restore();
    ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.02 * S); ctx.stroke();
    for (const o of [-0.12, 0.12]) curve(hx - rw * 0.75, hy + rh * (o - 0.05), hx, hy + rh * (o + 0.3), hx + rw * 0.75, hy + rh * (o - 0.05), C.stripe, 0.014);
    ctx.fillStyle = C.sole; ctx.fillRect(hx - rw * 1.02, hy + rh * 0.55, rw * 2.04, rh * 0.42);
    ctx.strokeRect(hx - rw * 1.02, hy + rh * 0.55, rw * 2.04, rh * 0.42);
  }

  function drawLeg(L) {
    const s = L.s; proj(s.hip, L.hip); proj(s.knee, L.knee); proj(s.ankle, L.ankle);
    const a = s.ankle, cuff = along(s.knee, a, 0.78, q1), cuffEnd = along(s.knee, a, 0.88, q2);
    limb(cuff, a, 0.065, 0.065, 0.06, 0.5, C.skin, C.skinShade, null);                    // bare ankle
    limb(s.knee, cuff, 0.15, 0.16, 0.125, 0.4, C.pants, C.pantsShade, C.pantsLight);      // loose jogger calf
    limb(cuff, cuffEnd, 0.11, 0.11, 0.1, 0.5, C.pantsCuff, C.pantsShade, null);           // elastic cuff
    limb(s.hip, s.knee, 0.2, 0.205, 0.15, 0.35, C.pants, C.pantsShade, C.pantsLight);     // thigh
    // teal cargo patch on the outer thigh
    const dx = s.knee.x - s.hip.x, dy = s.knee.y - s.hip.y, len = Math.hypot(dx, dy) || 1e-6;
    let nx = -dy / len, ny = dx / len; if (nx * L.f.side < 0) { nx = -nx; ny = -ny; }
    const w = 0.2 * S * s.hip.k, p0 = along(s.hip, s.knee, 0.38, q1), p1 = along(s.hip, s.knee, 0.72, q2);
    ctx.beginPath();
    ctx.moveTo(p0.x + nx * w * 0.08, p0.y + ny * w * 0.08); ctx.lineTo(p1.x + nx * w * 0.08, p1.y + ny * w * 0.08);
    ctx.lineTo(p1.x + nx * w * 0.42, p1.y + ny * w * 0.42); ctx.lineTo(p0.x + nx * w * 0.44, p0.y + ny * w * 0.44); ctx.closePath();
    ctx.fillStyle = C.patch; ctx.fill(); ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(0.75, 0.012 * S); ctx.stroke();
    // creases behind the knee and where the jogger bunches above the cuff
    const kx = s.knee.x, ky = s.knee.y, kw = 0.055 * S;
    curve(kx - kw, ky - kw * 0.3, kx, ky + kw * 0.4, kx + kw, ky - kw * 0.3, C.pantsShade, 0.016);
    const b = along(s.knee, a, 0.62, q3);
    curve(b.x - kw * 0.8, b.y, b.x, b.y + kw * 0.35, b.x + kw * 0.7, b.y - kw * 0.1, C.pantsShade, 0.013);
    drawShoe(a, !L.f.planted && L.ankle.z < L.knee.z - 0.12 && L.ankle.y > 0.2);
  }

  function drawSeat() {
    const hY = legs[0].hip.y, sh = shift;
    const wl = pt(-0.18 + sh, hY + 0.1, 0), wlx = wl.x, wly = wl.y;
    const wr = pt(0.18 + sh, hY + 0.1, 0), wrx = wr.x;
    const bl = pt(-0.175 + sh, hY - 0.06, -0.03 * yaw), blx = bl.x, bly = bl.y;
    const br = pt(0.175 + sh, hY - 0.06, 0.03 * yaw), brx = br.x, bry = br.y;
    const cr = pt(sh, hY - 0.12, 0), crx = cr.x, cry = cr.y;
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
    curve(crx, wly, crx + 0.005 * S, (wly + cry) / 2, crx, cry - 0.02 * S, C.line, 0.012);
    for (const d of [-1, 1]) {                                        // flap back pockets
      const px = crx + d * 0.085 * S, py = wly + 0.06 * S, pw = 0.05 * S;
      ctx.strokeStyle = C.pantsShade; ctx.lineWidth = Math.max(0.75, 0.012 * S);
      ctx.strokeRect(px - pw, py, pw * 2, 0.07 * S);
      ctx.fillStyle = C.pantsShade; ctx.fillRect(px - pw, py, pw * 2, 0.02 * S);
    }
  }

  function drawArm(A) {
    const s = A.s; proj(s.sh, A.sh); proj(s.el, A.el); proj(s.hd, A.hd);
    limb(s.el, s.hd, 0.085, 0.095, 0.07, 0.3, C.skin, C.skinShade, C.skinLight);           // bare forearm
    limb(s.sh, s.el, 0.16, 0.165, 0.125, 0.3, C.jacket, C.jacketShade, C.jacketLight);       // sleeve
    const r0 = along(s.el, s.hd, 0.02, q1), r1 = along(s.el, s.hd, 0.16, q2);
    limb(r0, r1, 0.12, 0.125, 0.12, 0.5, C.jacketRoll, C.jacketShade, null);                // rolled cuff
    curve(r0.x - 0.05 * S, (r0.y + r1.y) / 2, (r0.x + r1.x) / 2, (r0.y + r1.y) / 2 + 0.015 * S, r1.x + 0.05 * S, (r0.y + r1.y) / 2, C.jacketShade, 0.012);
    if (A.side < 0) limb(along(s.el, s.hd, 0.8, q1), along(s.el, s.hd, 0.92, q2), 0.088, 0.088, 0.088, 0.5, C.band, C.band, null);  // wristband
    const hx = s.hd.x, hy = s.hd.y + 0.02 * S;
    ellipse(hx, hy, 0.05 * S * s.hd.k, 0.058 * S * s.hd.k, 0, C.skin);
    ellipse(hx + A.side * 0.012 * S, hy + 0.012 * S, 0.026 * S, 0.034 * S, 0, C.skinShade, false);
  }

  function drawTorso() {
    const hY = legs[0].hip.y, sY = arms[0].sh.y, sZ = arms[0].sh.z - arms[0].side * 0.06 * yaw, tw = 0.06 * yaw;
    const yl = (y) => hY + (y - BODY.hipY) * ((sY - hY) / (BODY.shoulderY - BODY.hipY));
    const zl = (y, d) => (sZ + d * tw) * ((y - BODY.hipY) / (BODY.shoulderY - BODY.hipY));
    const P = (x, y, d) => { const q = pt(x * d + shift * 0.6, yl(y), zl(y, d)); return [q.x, q.y]; };
    // cream tee below the jacket hem
    const [tlx, tly] = P(0.17, 0.93, -1), [trx] = P(0.17, 0.93, 1);
    ctx.fillStyle = C.tee; ctx.fillRect(tlx, tly - 0.06 * S, trx - tlx, 0.075 * S);
    ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.016 * S); ctx.strokeRect(tlx, tly - 0.06 * S, trx - tlx, 0.075 * S);
    // loose jacket silhouette
    const side = (d) => ({ hem: P(0.2, 0.97, d), lat: P(0.225, 1.2, d), pit: P(0.21, 1.33, d), del: P(0.25, 1.41, d), top: P(0.15, 1.495, d), nk: P(0.07, 1.53, d) });
    const L = side(-1), R = side(1);
    ctx.beginPath();
    ctx.moveTo(L.hem[0], L.hem[1]);
    ctx.quadraticCurveTo(L.lat[0], L.lat[1], L.pit[0], L.pit[1]);
    ctx.quadraticCurveTo(L.del[0] - 0.02 * S, L.del[1] + 0.02 * S, L.del[0], L.del[1] - 0.01 * S);
    ctx.quadraticCurveTo(L.top[0] - 0.04 * S, L.top[1] - 0.01 * S, L.top[0], L.top[1]);
    ctx.lineTo(L.nk[0], L.nk[1]); ctx.lineTo(R.nk[0], R.nk[1]); ctx.lineTo(R.top[0], R.top[1]);
    ctx.quadraticCurveTo(R.top[0] + 0.04 * S, R.top[1] - 0.01 * S, R.del[0], R.del[1] - 0.01 * S);
    ctx.quadraticCurveTo(R.del[0] + 0.02 * S, R.del[1] + 0.02 * S, R.pit[0], R.pit[1]);
    ctx.quadraticCurveTo(R.lat[0], R.lat[1], R.hem[0], R.hem[1]);
    ctx.quadraticCurveTo((L.hem[0] + R.hem[0]) / 2, R.hem[1] + 0.025 * S, L.hem[0], L.hem[1]);
    ctx.closePath();
    ctx.fillStyle = C.jacket; ctx.fill();
    ctx.save(); ctx.clip();
    const [mx, my] = P(0, 1.2, 1);
    ctx.fillStyle = C.jacketShade; ctx.beginPath(); ctx.ellipse(mx + 0.21 * S, my, 0.12 * S, 0.5 * S, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.jacketLight; ctx.beginPath(); ctx.ellipse(mx - 0.1 * S, my - 0.12 * S, 0.07 * S, 0.12 * S, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.024 * S); ctx.lineJoin = "round"; ctx.stroke();
    // yoke seam, shoulder blades, hem stitching, a few folds
    const [sbx, sby] = P(0, 1.3, 1), [ylx, yly] = P(0.2, 1.39, -1), [yrx, yry] = P(0.2, 1.39, 1), [hcx, hcy] = P(0, 1.0, 1);
    curve(ylx, yly, sbx, yly + 0.05 * S, yrx, yry, C.jacketShade, 0.013);
    curve(sbx - 0.06 * S, sby - 0.03 * S, sbx - 0.11 * S, sby + 0.05 * S, sbx - 0.05 * S, sby + 0.11 * S, C.jacketShade, 0.012);
    curve(sbx + 0.06 * S, sby - 0.03 * S, sbx + 0.11 * S, sby + 0.05 * S, sbx + 0.05 * S, sby + 0.11 * S, C.jacketShade, 0.012);
    curve(L.hem[0] + 0.01 * S, L.hem[1] - 0.03 * S, hcx, hcy + 0.005 * S, R.hem[0] - 0.01 * S, R.hem[1] - 0.03 * S, C.jacketShade, 0.01);
    for (const d of [-1, 1]) curve(hcx + d * 0.04 * S, hcy - 0.05 * S, hcx + d * 0.09 * S, hcy - 0.1 * S, hcx + d * 0.14 * S, hcy - 0.07 * S, C.jacketShade, 0.011);
    // popped stand collar
    const [clx, cly] = P(0.09, 1.54, -1), [crx, cry] = P(0.09, 1.54, 1);
    ctx.lineCap = "round"; ctx.strokeStyle = C.line; ctx.lineWidth = 0.085 * S;
    ctx.beginPath(); ctx.moveTo(clx, cly); ctx.quadraticCurveTo((clx + crx) / 2, cly + 0.025 * S, crx, cry); ctx.stroke();
    ctx.strokeStyle = C.jacketRoll; ctx.lineWidth = 0.06 * S; ctx.stroke();
    // crossbody satchel: strap from right shoulder to the bag on the left hip; the bag swings a little
    const [s1x, s1y] = P(0.12, 1.5, 1), [s2x, s2y] = P(0.2, 0.98, -1);
    ctx.strokeStyle = C.line; ctx.lineWidth = 0.06 * S; ctx.lineCap = "butt";
    ctx.beginPath(); ctx.moveTo(s1x, s1y); ctx.quadraticCurveTo((s1x + s2x) / 2 + 0.03 * S, (s1y + s2y) / 2, s2x, s2y); ctx.stroke();
    ctx.strokeStyle = C.strap; ctx.lineWidth = 0.04 * S; ctx.stroke();
    const swing = -shift * 2 + yaw * 0.02, [bx, by] = P(0.21, 0.9 + bob * 0.5, -1);
    ctx.save(); ctx.translate(bx + swing * S, by); ctx.rotate(swing * 3);
    const bw = 0.2 * S, bh = 0.17 * S;
    ctx.fillStyle = C.bag; ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.02 * S);
    ctx.beginPath(); ctx.roundRect(-bw / 2, -bh / 2, bw, bh, 0.025 * S); ctx.fill(); ctx.stroke();
    ctx.fillStyle = C.bagDark; ctx.beginPath(); ctx.roundRect(-bw / 2, -bh / 2, bw, bh * 0.45, 0.02 * S); ctx.fill(); ctx.stroke();
    ctx.fillStyle = C.strap; ctx.fillRect(-0.012 * S, -bh * 0.1, 0.024 * S, 0.035 * S);
    ctx.restore();
  }

  function drawHead() {
    proj(sNeck, neck); proj(sHead, head);
    const nx = sNeck.x, ny = sNeck.y, hx = sHead.x, hy = sHead.y;
    limb({ x: nx, y: ny + 0.01 * S, k: sNeck.k }, { x: (nx + hx) / 2, y: hy + 0.06 * S, k: sHead.k }, 0.1, 0.095, 0.085, 0.5, C.skin, C.skinShade, null);
    // necklace cord across the back of the neck
    curve(nx - 0.05 * S, ny - 0.04 * S, nx, ny - 0.01 * S, nx + 0.05 * S, ny - 0.04 * S, C.cord, 0.01);
    const rx = BODY.headRX * S, ry = BODY.headRY * S;
    for (const d of [-1, 1]) {                                        // ears
      ellipse(hx + d * 0.1 * S, hy + 0.02 * S, 0.028 * S, 0.044 * S, d * 0.15, C.skin);
      ellipse(hx + d * 0.103 * S, hy + 0.022 * S, 0.012 * S, 0.024 * S, d * 0.15, C.skinShade, false);
    }
    ctx.beginPath(); ctx.ellipse(hx, hy, rx, ry, 0, 0, Math.PI * 2); ctx.fillStyle = C.skin; ctx.fill();
    // messy black mop: tufts at the crown, covers the sides, ragged ends at the nape
    const flop = bob * 1.6;
    ctx.beginPath();
    ctx.moveTo(hx - rx * 1.08, hy + ry * 0.15);
    ctx.quadraticCurveTo(hx - rx * 1.2, hy - ry * 0.8, hx - rx * 0.55, hy - ry * (1.15 + flop));
    ctx.lineTo(hx - rx * 0.62, hy - ry * (1.45 + flop));
    ctx.lineTo(hx - rx * 0.2, hy - ry * (1.2 + flop));
    ctx.lineTo(hx + rx * 0.05, hy - ry * (1.55 + flop * 1.3));
    ctx.lineTo(hx + rx * 0.3, hy - ry * (1.18 + flop));
    ctx.lineTo(hx + rx * 0.75, hy - ry * (1.35 + flop));
    ctx.quadraticCurveTo(hx + rx * 1.25, hy - ry * 0.7, hx + rx * 1.08, hy + ry * 0.15);
    ctx.lineTo(hx + rx * 0.95, hy + ry * 0.55); ctx.lineTo(hx + rx * 0.7, hy + ry * 0.42);
    ctx.lineTo(hx + rx * 0.5, hy + ry * 0.85); ctx.lineTo(hx + rx * 0.2, hy + ry * 0.62);
    ctx.lineTo(hx - rx * 0.05, hy + ry * 0.95); ctx.lineTo(hx - rx * 0.3, hy + ry * 0.62);
    ctx.lineTo(hx - rx * 0.55, hy + ry * 0.88); ctx.lineTo(hx - rx * 0.75, hy + ry * 0.45);
    ctx.lineTo(hx - rx * 0.98, hy + ry * 0.6);
    ctx.closePath();
    ctx.fillStyle = C.hair; ctx.fill();
    ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.02 * S); ctx.lineJoin = "miter"; ctx.stroke(); ctx.lineJoin = "round";
    // sheen and strand lines
    ctx.fillStyle = C.hairLight; ctx.beginPath(); ctx.ellipse(hx - rx * 0.35, hy - ry * 0.55, rx * 0.4, ry * 0.16, -0.35, 0, Math.PI * 2); ctx.fill();
    for (let i = -2; i <= 2; i++) curve(hx + i * rx * 0.28, hy - ry * 0.9, hx + i * rx * 0.4, hy - ry * 0.1, hx + i * rx * 0.32, hy + ry * 0.5, "rgba(80,85,95,0.3)", 0.005);
  }

  // ---------------- DRAW ----------------
  const legOrder = [legs[0], legs[1]];
  function draw(c, x, y, scale) {
    ctx = c; OX = x; OY = y; S = scale;
    // shadow shrinks a little when the body is in the air
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath(); ctx.ellipse(x + shift * S, y + 0.02 * S, 0.33 * S * (1 - bob * 2), 0.085 * S, 0, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(roll);
    ctx.lineJoin = "round";
    // painter's order: further from the camera first
    if (legOrder[0].knee.z < legOrder[1].knee.z) { const t = legOrder[0]; legOrder[0] = legOrder[1]; legOrder[1] = t; }
    drawLeg(legOrder[0]); drawLeg(legOrder[1]);
    drawSeat();
    drawTorso();
    drawHead();
    // both arms sit at his sides, always drawn over the back so hands never vanish or pop;
    // the arm further from the camera goes first
    if (arms[0].el.z > arms[1].el.z) { drawArm(arms[0]); drawArm(arms[1]); }
    else { drawArm(arms[1]); drawArm(arms[0]); }
    ctx.restore();
  }

  return { update, draw, name: "Hrishi", _arms: arms };   // _arms: exposed for the smoothness test
})();
