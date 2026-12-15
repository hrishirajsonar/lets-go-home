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
  // Look from the reference sheet: green hoodie (#496B57) with the hood down on his back,
  // ribbed hem and cuffs, navy pants (#303746), chunky beige sneakers (#D9D0BD),
  // dark curly hair (#292B30).
  const C = {
    line: "#1d1c22",
    skin: "#c98a5c", skinShade: "#a46a40", skinLight: "#e0a679",
    hair: "#292b30", hairShade: "#1b1c20", hairLight: "#454850",
    hoodie: "#496b57", hood: "#53796a", hoodieShade: "#385444", hoodieLight: "#5f8670aa", rib: "#3f5e4c", hoodInner: "#2f4639",
    pants: "#303746", pantsShade: "#232835", pantsLight: "#434b5e",
    shoe: "#d9d0bd", shoeShade: "#bcb29c", shoeDetail: "#c7bda6", sole: "#f1ece0", soleShade: "#d4cdbd",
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

  function drawTorso() {
    const hY = legs[0].hip.y, sY = arms[0].sh.y, sZ = arms[0].sh.z - arms[0].side * 0.07 * yaw, tw = 0.07 * yaw;
    const yl = (y) => hY + (y - BODY.hipY) * ((sY - hY) / (BODY.shoulderY - BODY.hipY));
    const zl = (y, d) => (sZ + d * tw) * ((y - BODY.hipY) / (BODY.shoulderY - BODY.hipY));
    const P = (x, y, d) => { const q = pt(x * d + shift * 0.6, yl(y), zl(y, d)); return [q.x, q.y]; };
    // roomy hoodie body
    const side = (d) => ({ hem: P(0.2, 0.93, d), lat: P(0.235, 1.18, d), pit: P(0.215, 1.33, d), del: P(0.26, 1.41, d), top: P(0.15, 1.5, d), nk: P(0.07, 1.54, d) });
    const L = side(-1), R = side(1);
    const torso = new Path2D();
    torso.moveTo(L.hem[0], L.hem[1]);
    torso.quadraticCurveTo(L.lat[0], L.lat[1], L.pit[0], L.pit[1]);
    torso.quadraticCurveTo(L.del[0] - 0.02 * S, L.del[1] + 0.02 * S, L.del[0], L.del[1] - 0.01 * S);
    torso.quadraticCurveTo(L.top[0] - 0.04 * S, L.top[1] - 0.01 * S, L.top[0], L.top[1]);
    torso.lineTo(L.nk[0], L.nk[1]); torso.lineTo(R.nk[0], R.nk[1]); torso.lineTo(R.top[0], R.top[1]);
    torso.quadraticCurveTo(R.top[0] + 0.04 * S, R.top[1] - 0.01 * S, R.del[0], R.del[1] - 0.01 * S);
    torso.quadraticCurveTo(R.del[0] + 0.02 * S, R.del[1] + 0.02 * S, R.pit[0], R.pit[1]);
    torso.quadraticCurveTo(R.lat[0], R.lat[1], R.hem[0], R.hem[1]);
    torso.quadraticCurveTo((L.hem[0] + R.hem[0]) / 2, R.hem[1] + 0.02 * S, L.hem[0], L.hem[1]);
    torso.closePath();
    ctx.fillStyle = C.hoodie; ctx.fill(torso);
    ctx.save(); ctx.clip(torso);
    const [mx, my] = P(0, 1.2, 1);
    ctx.fillStyle = C.hoodieShade; ctx.beginPath(); ctx.ellipse(mx + 0.22 * S, my, 0.12 * S, 0.5 * S, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.hoodieLight; ctx.beginPath(); ctx.ellipse(mx - 0.11 * S, my - 0.02 * S, 0.07 * S, 0.12 * S, -0.3, 0, Math.PI * 2); ctx.fill();
    // ribbed waistband
    const [bx1, by1] = P(0.21, 1.01, -1), [bx2] = P(0.21, 1.01, 1);
    ctx.fillStyle = C.rib; ctx.fillRect(bx1, by1, bx2 - bx1, 0.12 * S);
    ctx.strokeStyle = "rgba(0,0,0,0.2)"; ctx.lineWidth = Math.max(0.6, 0.006 * S);
    for (let x = bx1; x < bx2; x += 0.025 * S) { ctx.beginPath(); ctx.moveTo(x, by1); ctx.lineTo(x, by1 + 0.1 * S); ctx.stroke(); }
    ctx.restore();
    ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.024 * S); ctx.lineJoin = "round"; ctx.stroke(torso);
    // band seam, side folds above the band, shoulder seams
    const [hcx, hcy] = P(0, 1.01, 1);
    curve(L.hem[0] + 0.01 * S, by1, hcx, by1 + 0.008 * S, R.hem[0] - 0.01 * S, by1, C.line, 0.012);
    for (const d of [-1, 1]) curve(hcx + d * 0.06 * S, hcy - 0.03 * S, hcx + d * 0.11 * S, hcy - 0.08 * S, hcx + d * 0.16 * S, hcy - 0.05 * S, C.hoodieShade, 0.012);
    for (const d of [-1, 1]) { const [ax, ay] = P(0.2, 1.42, d), [cx, cy] = P(0.23, 1.33, d); curve(ax, ay, cx + d * 0.01 * S, (ay + cy) / 2, cx, cy, C.hoodieShade, 0.012); }
    // the hood, lying down on the upper back
    const [hlx, hly] = P(0.165, 1.55, -1), [hrx, hry] = P(0.165, 1.55, 1), [hpx, hpy] = P(0, 1.2, 1);
    const [olx, oly] = P(0.215, 1.4, -1), [orx, ory] = P(0.215, 1.4, 1);
    const hood = new Path2D();
    hood.moveTo(hlx, hly - 0.03 * S);
    hood.quadraticCurveTo(olx - 0.01 * S, oly, hpx, hpy);
    hood.quadraticCurveTo(orx + 0.01 * S, ory, hrx, hry - 0.03 * S);
    hood.quadraticCurveTo((hlx + hrx) / 2, hly - 0.1 * S, hlx, hly - 0.03 * S);
    hood.closePath();
    ctx.fillStyle = C.hood; ctx.fill(hood);
    ctx.save(); ctx.clip(hood);
    ctx.fillStyle = C.hoodieShade; ctx.beginPath(); ctx.ellipse(hpx + 0.1 * S, (hly + hpy) / 2, 0.07 * S, 0.16 * S, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = C.line; ctx.lineWidth = Math.max(1, 0.022 * S); ctx.stroke(hood);
    curve(hpx, hpy - 0.02 * S, hpx + 0.004 * S, (hpy + hly) / 2, hpx, hly - 0.06 * S, C.hoodieShade, 0.014);   // centre seam
    // hood opening: dark inner rim around the neck
    ctx.strokeStyle = C.hoodInner; ctx.lineWidth = 0.07 * S; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(hlx + 0.03 * S, hly - 0.06 * S); ctx.quadraticCurveTo((hlx + hrx) / 2, hly - 0.11 * S, hrx - 0.03 * S, hry - 0.06 * S); ctx.stroke();
  }

  function drawHead() {
    proj(sNeck, neck); proj(sHead, head);
    const nx = sNeck.x, ny = sNeck.y, hx = sHead.x, hy = sHead.y;
    limb({ x: nx, y: ny + 0.01 * S, k: sNeck.k }, { x: (nx + hx) / 2, y: hy + 0.06 * S, k: sHead.k }, 0.1, 0.095, 0.085, 0.5, C.skin, C.skinShade, null);
    const rx = BODY.headRX * S, ry = BODY.headRY * S;
    for (const d of [-1, 1]) {                                        // ears
      ellipse(hx + d * 0.1 * S, hy + 0.025 * S, 0.028 * S, 0.044 * S, d * 0.15, C.skin);
      ellipse(hx + d * 0.103 * S, hy + 0.027 * S, 0.012 * S, 0.024 * S, d * 0.15, C.skinShade, false);
    }
    ctx.beginPath(); ctx.ellipse(hx, hy, rx, ry, 0, 0, Math.PI * 2); ctx.fillStyle = C.skin; ctx.fill();
    // curly mop: a cloud of overlapping curls, outlined first, then filled, then shaded
    const flop = bob * 1.6;
    const curls = HAIR;
    ctx.fillStyle = C.line;
    for (const c of curls) { ctx.beginPath(); ctx.arc(hx + c[0] * rx, hy + (c[1] - (c[1] < -0.6 ? flop : 0)) * ry, c[2] * rx + 0.02 * S, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = C.hair;
    for (const c of curls) { ctx.beginPath(); ctx.arc(hx + c[0] * rx, hy + (c[1] - (c[1] < -0.6 ? flop : 0)) * ry, c[2] * rx, 0, Math.PI * 2); ctx.fill(); }
    for (let i = -2; i <= 2; i++) curve(hx + i * rx * 0.3, hy - ry * 1.0, hx + i * rx * 0.5 + rx * 0.15, hy - ry * 0.3, hx + i * rx * 0.3, hy + ry * 0.55, C.hairShade, 0.01);  // wavy strands
    ctx.fillStyle = C.hairLight;
    ctx.beginPath(); ctx.ellipse(hx - rx * 0.4, hy - ry * 0.7, rx * 0.3, ry * 0.12, -0.4, 0, Math.PI * 2); ctx.fill();
  }

  // curl layout around the skull: [x, y, radius] in head radii; ends above the nape so the neck shows
  const HAIR = [
    [-0.9, -0.05, 0.42], [0.9, -0.05, 0.42], [-0.6, -0.7, 0.55], [0.55, -0.72, 0.55],
    [0, -0.85, 0.62], [0, -0.2, 0.75], [-0.5, 0.3, 0.45], [0.5, 0.3, 0.45], [0, 0.42, 0.42],
    [-1.05, 0.35, 0.22], [1.08, 0.3, 0.2], [-0.35, -1.25, 0.22], [0.45, -1.2, 0.2], [0.05, -1.38, 0.18],
    [-0.25, 0.75, 0.18], [0.3, 0.72, 0.18],
  ];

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
