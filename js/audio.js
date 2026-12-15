// =====================================================================
// SOUND — every sound in the game, made in code with Web Audio (no sound files).
// (Named Sound, not Audio: window.Audio is the browser's own <audio> constructor.)
//
//   unlock()        call from every input handler. Browsers keep sound off until the player
//                   taps or presses a key; the first call creates the audio context inside
//                   that gesture, later calls just resume it if the browser suspended it.
//   muted / toggleMute()   saved in the browser (lgh.muted)
//   suspend()       silence everything at once (the page is hidden or paused); unlock() resumes
//   dice()          one click of the tumbling die (the game calls it on every face change)
//   diceLand()      the clack when it settles
//   bump(onBike)    a soft thud (plus a rattle of the bike on the bike)
//   bell()          bike bell, ring-ring, on pickup
//   chime()         two rising notes: a new level
//   sting()         three falling notes: the run is over
//   siren(on)       call every frame; a two-tone siren fades in while `on`, out when not
//   tick()          a coin tick (M5.3)
//   play(notes)     schedule a list of { t, f, d, v, type, a, f2, noise } notes (the homecoming
//                   tune, js/tune.js); returns stop(fade) to fade that tune out early
//   render(fn, seconds)  dev/test: render a sound offline and return its peak and loudness
//
// Every sound goes: sources -> its own gain envelope -> master -> speakers. Muting sets the
// master gain to 0 (with a short ramp, so it doesn't click). Nothing here reads game globals.
// =====================================================================
const Sound = (() => {
  "use strict";

  let ac = null, master = null, noiseBuf = null;
  let muted = false;
  try { muted = localStorage.getItem("lgh.muted") === "1"; } catch {}
  const VOLUME = 0.5;

  function setup(context) {
    ac = context;
    master = ac.createGain();
    master.gain.value = muted ? 0 : VOLUME;
    master.connect(ac.destination);
    // one second of white noise, reused by every noisy sound (clicks, thuds, rattles)
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  function unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;                                  // no Web Audio: the game stays silent
    if (!ac) setup(new AC());
    if (ac.state === "suspended") ac.resume();
  }
  const ready = () => ac && ac.state !== "closed";
  function suspend() { if (ac && ac.state === "running") ac.suspend(); }

  function toggleMute() {
    muted = !muted;
    try { localStorage.setItem("lgh.muted", muted ? "1" : "0"); } catch {}
    if (master) master.gain.setTargetAtTime(muted ? 0 : VOLUME, ac.currentTime, 0.02);
  }

  // ---------------- building blocks ----------------
  // An envelope: silent -> peak in `attack` seconds -> exponential fade over `decay` seconds.
  // `out` is where it goes: the master volume, or a tune's own bus.
  function env(t0, peak, attack, decay, out = master) {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    g.connect(out);
    return g;
  }
  // one oscillator note: frequency f (Hz) from t0, optional slide to f2
  function tone(t0, f, peak, attack, decay, type = "sine", f2 = 0, out = master) {
    const o = ac.createOscillator(), g = env(t0, peak, attack, decay, out);
    o.type = type;
    o.frequency.setValueAtTime(f, t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + attack + decay);
    o.connect(g); o.start(t0); o.stop(t0 + attack + decay + 0.05);
  }
  // a burst of filtered noise
  function noise(t0, peak, attack, decay, filterType, freq, q = 1, out = master) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = env(t0, peak, attack, decay, out);
    s.buffer = noiseBuf;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;   // no two clicks exactly alike
    f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    s.connect(f); f.connect(g);
    s.start(t0, Math.random() * 0.5); s.stop(t0 + attack + decay + 0.05);
  }
  const now = () => ac.currentTime + 0.005;

  // ---------------- the sounds ----------------
  function dice() {
    if (!ready()) return;
    const t = now();
    noise(t, 0.35, 0.002, 0.04, "bandpass", 2400 + Math.random() * 1200, 3);   // plastic click
    tone(t, 900 + Math.random() * 300, 0.06, 0.002, 0.03, "triangle");
  }
  function diceLand() {
    if (!ready()) return;
    const t = now();
    noise(t, 0.5, 0.002, 0.09, "bandpass", 1500, 2);
    tone(t, 180, 0.25, 0.003, 0.12, "sine", 110);                               // body of the clack
    noise(t + 0.09, 0.15, 0.002, 0.04, "bandpass", 2600, 3);                    // a small bounce
  }
  function bump(onBike = false) {
    if (!ready()) return;
    const t = now();
    tone(t, 140, 0.7, 0.005, 0.22, "sine", 45);                                 // thud
    noise(t, 0.35, 0.003, 0.12, "lowpass", 900);
    if (onBike) {                                                               // the bike rattles
      for (let i = 0; i < 4; i++) noise(t + 0.03 + i * 0.045, 0.18, 0.002, 0.05, "bandpass", 3200 + i * 300, 4);
    }
  }
  // the front door: a latch click as it opens; a soft wooden thud and the click as it shuts
  function door(shut = false) {
    if (!ready()) return;
    const t = now();
    if (shut) {
      tone(t, 120, 0.4, 0.004, 0.2, "sine", 55);
      noise(t, 0.22, 0.003, 0.1, "lowpass", 700);
    }
    noise(t + (shut ? 0.05 : 0), 0.14, 0.001, 0.035, "bandpass", 2600, 3);
    tone(t + (shut ? 0.06 : 0.01), 1400, 0.04, 0.001, 0.04, "square");
  }
  function bell() {
    if (!ready()) return;
    const t = now();
    for (const dt of [0, 0.16]) {                                               // ring-ring
      // a bell's overtones aren't whole multiples of its pitch: that's what makes it a bell
      for (const [f, v] of [[2350, 0.22], [3720, 0.12], [5290, 0.06]]) tone(t + dt, f, v, 0.002, 0.45, "sine");
    }
  }
  function chime() {
    if (!ready()) return;
    const t = now();
    tone(t, 659.3, 0.2, 0.01, 0.35, "triangle");                                // E5
    tone(t + 0.12, 987.8, 0.2, 0.01, 0.5, "triangle");                          // B5
  }
  function sting() {
    if (!ready()) return;
    const t = now();
    [523.3, 440, 349.2].forEach((f, i) => tone(t + i * 0.18, f, 0.22, 0.01, i === 2 ? 0.7 : 0.25, "triangle"));   // C5 A4 F4
  }
  function tick() {
    if (!ready()) return;
    const t = now();
    tone(t, 1760, 0.08, 0.002, 0.06, "square");
  }

  // Siren: one oscillator whose pitch jumps between two tones twice a second ("nee-naw"),
  // softened by a low-pass filter. Created once, then only its volume changes.
  let sirenOsc = null, sirenGain = null, sirenOn = false;
  function siren(on) {
    if (!ready()) return;
    if (on === sirenOn) return;
    sirenOn = on;
    if (!sirenOsc) {
      sirenOsc = ac.createOscillator(); sirenOsc.type = "sawtooth";
      const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1800;
      sirenGain = ac.createGain(); sirenGain.gain.value = 0;
      sirenOsc.connect(lp); lp.connect(sirenGain); sirenGain.connect(master);
      // pitch: a slow square wave (an LFO) added to the base frequency flips it between two tones
      sirenOsc.frequency.value = 860;
      const lfo = ac.createOscillator(), depth = ac.createGain();
      lfo.type = "square"; lfo.frequency.value = 1.1; depth.gain.value = 95;    // 860 +- 95 Hz
      lfo.connect(depth); depth.connect(sirenOsc.frequency);
      sirenOsc.start(); lfo.start();
    }
    sirenGain.gain.setTargetAtTime(on ? 0.09 : 0, ac.currentTime, on ? 0.15 : 0.4);
  }

  // A list of notes, timed from now: { t: seconds, f: Hz, d: seconds, v: volume, type,
  // a: attack, f2: slide to this pitch, noise: a hi-hat }. All of them go through one bus, so
  // the returned stop() can fade the whole tune out (when the player leaves the home screen).
  function play(notes) {
    if (!ready()) return () => {};
    const t0 = now() + 0.05, bus = ac.createGain();
    bus.connect(master);
    for (const n of notes) {
      if (n.noise) noise(t0 + n.t, n.v, 0.002, n.d, "highpass", n.f || 6000, 1, bus);
      else tone(t0 + n.t, n.f, n.v, n.a || 0.01, n.d, n.type || "triangle", n.f2 || 0, bus);
    }
    return (fade = 0.4) => bus.gain.setTargetAtTime(0, ac.currentTime, fade / 3);
  }

  // Dev/test: render a sound into an offline context (no speakers, faster than real time)
  // and measure it. Returns { peak, rms } of the whole render.
  async function render(fn, seconds = 1) {
    const saved = [ac, master, noiseBuf, sirenOsc, sirenGain, sirenOn, muted];
    const off = new OfflineAudioContext(1, Math.ceil(44100 * seconds), 44100);
    muted = false; sirenOsc = null; sirenOn = false;
    setup(off);
    fn();                                             // schedules the sound in the offline graph...
    [ac, master, noiseBuf, sirenOsc, sirenGain, sirenOn, muted] = saved;   // ...then hand the live state back
    const buf = await off.startRendering();           // (the game loop keeps running meanwhile)
    const d = buf.getChannelData(0);
    let peak = 0, sum = 0;
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; sum += d[i] * d[i]; }
    return { peak: +peak.toFixed(3), rms: +Math.sqrt(sum / d.length).toFixed(4) };
  }

  return {
    unlock, suspend, toggleMute, get muted() { return muted; }, get running() { return !!ac && ac.state === "running"; },
    dice, diceLand, bump, bell, door, chime, sting, tick, siren, play, render,
  };
})();
