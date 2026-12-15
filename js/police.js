// =====================================================================
// POLICE — the car that chases Hrishi after a bump on the bike (M4.3). Visual only: it never
// collides with anything; the game's danger timer decides what a chase means.
//
//   reset()
//   chase(x)          a chase starts: the car rises in behind Hrishi, at x
//   caught()          the run ended in a chase: the car pulls right up behind him
//   update(dt, active, targetX, playerZ)
//                     active = the chase is still on; without it the car drops back and leaves
//   draw(ctx, project, light)    project(x, y, z) -> { x, y, s } is the game's camera
//   drawLights(ctx, W, H)        red / blue light flashing up from the bottom corners
//   visible           true while any of the car is on screen
//
// Where it is: the camera is ~4.9 m up and Hrishi is 4 m ahead of it, so a car right behind him
// is mostly BELOW the screen; only the front of its hood shows, just under his feet. Its light
// bar is off-screen, so its flashing is drawn as light spilling up from the bottom corners.
// The car is drawn in world space (with the game's project()), so it follows his lane with a
// lag and leans out of view in perspective, like everything else. Nothing here reads game globals.
// =====================================================================
const Police = (() => {
  "use strict";

  const OPT = {
    behind: 0.95,        // metres between the car's front and Hrishi during a chase (on his tail)
    hidden: 2.6,         // ...and when it has dropped back out of view
    caughtGap: 0.75,     // pulled up close when he's caught (his rear wheel ends ~0.8 m behind him)
    follow: 2.2,         // how quickly it follows his lane (lower = more lag)
    approach: 2.5,       // how quickly it closes in / drops back
  };
  const car = { x: 0, gap: OPT.hidden, on: false, caught: false, t: 0, show: 0 };

  function reset() { car.on = false; car.caught = false; car.gap = OPT.hidden; car.show = 0; }
  function chase(x) { car.on = true; car.caught = false; car.x = x; car.gap = OPT.hidden; }
  function caught() { car.on = true; car.caught = true; }

  function update(dt, active, targetX) {
    car.t += dt;
    if (!active && !car.caught) car.on = false;
    const want = car.caught ? OPT.caughtGap : car.on ? OPT.behind : OPT.hidden;
    car.gap += (want - car.gap) * Math.min(1, dt * OPT.approach);
    car.x += (targetX - car.x) * Math.min(1, dt * OPT.follow);
    car.show += ((car.on ? 1 : 0) - car.show) * Math.min(1, dt * 3);   // light flashes fade in / out
  }

  // ---------------- DRAW ----------------
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const C = { body: hex("#1e2230"), white: hex("#eef0f4"), glass: hex("#22303e"), line: hex("#121318") };
  let lt;
  const col = (c) => `rgb(${(c[0] * lt[0]) | 0},${(c[1] * lt[1]) | 0},${(c[2] * lt[2]) | 0})`;

  // which light is on: red and blue take turns, each with a quick double flash
  function flash() {
    const k = (car.t * 2.2) % 1, double = (k % 0.5) < 0.12 || ((k % 0.5) > 0.2 && (k % 0.5) < 0.32);
    return { red: k < 0.5 && double, blue: k >= 0.5 && double };
  }

  function quad(ctx, project, pts, fill) {
    ctx.beginPath();
    // the car's back end is behind the camera; a point there would project flipped, so every
    // point is kept just in front of the lens (it lands far below the screen, which is right)
    pts.forEach((p, i) => { const q = project(p[0], p[1], Math.max(0.3, p[2])); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = col(C.line); ctx.lineWidth = 2; ctx.stroke();
  }

  // playerZ: where Hrishi stands. The car's front is `gap` metres behind him, its body runs
  // back toward the camera (and off the bottom of the screen).
  function draw(ctx, project, light = [1, 1, 1], playerZ = 4) {
    lt = light;
    const zf = playerZ - car.gap;
    if (zf < 1.5) return;                           // entirely below the screen
    const x = car.x, w = 0.95, hood = 1.15;        // a tall SUV hood: more of it shows above the screen edge
    // headlight glow on the road ahead of the car (it gives off light: no dusk multiply)
    const g0 = project(x, 0, zf + 1.6), r = 2.0 * g0.s;
    const g = ctx.createRadialGradient(g0.x, g0.y, 0, g0.x, g0.y, r);
    g.addColorStop(0, "rgba(255,246,214,0.28)"); g.addColorStop(1, "rgba(255,246,214,0)");
    ctx.save(); ctx.translate(g0.x, g0.y); ctx.scale(1, 0.3); ctx.translate(-g0.x, -g0.y);
    ctx.fillStyle = g; ctx.fillRect(g0.x - r, g0.y - r, 2 * r, 2 * r); ctx.restore();
    // sides (only the near one shows), then the hood on top: black body, white front
    for (const sd of [-1, 1]) quad(ctx, project, [[x + sd * w, 0.35, zf], [x + sd * w, hood - 0.05, zf], [x + sd * w, hood - 0.05, zf - 3], [x + sd * w, 0.35, zf - 3]], col(C.body));
    quad(ctx, project, [[x - w + 0.05, hood, zf], [x + w - 0.05, hood, zf], [x + w, hood - 0.04, zf - 0.5], [x + w, hood - 0.04, zf - 3], [x - w, hood - 0.04, zf - 3], [x - w, hood - 0.04, zf - 0.5]], col(C.white));
    quad(ctx, project, [[x - w, hood - 0.04, zf - 0.75], [x + w, hood - 0.04, zf - 0.75], [x + w, hood - 0.04, zf - 3], [x - w, hood - 0.04, zf - 3]], col(C.body));
    // windscreen rising toward the camera (mostly off-screen)
    quad(ctx, project, [[x - w + 0.12, hood, zf - 1.3], [x + w - 0.12, hood, zf - 1.3], [x + w - 0.2, 1.45, zf - 2.1], [x - w + 0.2, 1.45, zf - 2.1]], col(C.glass));
    // POLICE across the hood, laid flat on it
    const a = project(x, hood, zf - 0.42), b = project(x, hood, zf - 0.22);
    ctx.save();
    ctx.translate(a.x, (a.y + b.y) / 2);
    ctx.scale(1, Math.max(0.2, (a.y - b.y) / (0.2 * a.s)) * 0.9);
    ctx.fillStyle = col(C.body); ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = `800 ${0.3 * a.s}px system-ui, sans-serif`;
    ctx.fillText("POLICE", 0, 0);
    ctx.restore();
    // red / blue reflections of the light bar on the hood
    const f = flash();
    if (f.red || f.blue) {
      const side = f.red ? -1 : 1, p = project(x + side * 0.45, hood, zf - 0.6);
      const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 0.7 * p.s);
      const c = f.red ? "255,50,50" : "60,120,255";
      rg.addColorStop(0, `rgba(${c},0.45)`); rg.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = rg; ctx.fillRect(p.x - 0.7 * p.s, p.y - 0.7 * p.s, 1.4 * p.s, 1.4 * p.s);
    }
  }

  // the light bar itself is off-screen: its light floods up from the bottom corners
  function drawLights(ctx, W, H) {
    if (car.show < 0.02) return;
    const f = flash();
    for (const [on, c, cx] of [[f.red, "255,40,40", 0], [f.blue, "50,110,255", W]]) {
      if (!on) continue;
      const r = Math.max(W, H) * 0.65;
      const g = ctx.createRadialGradient(cx, H, 0, cx, H, r);
      g.addColorStop(0, `rgba(${c},${0.6 * car.show})`); g.addColorStop(0.4, `rgba(${c},${0.25 * car.show})`); g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
  }

  return { reset, chase, caught, update, draw, drawLights, get visible() { return car.gap < OPT.hidden - 0.3; } };
})();
