// =====================================================================
// DAILY (M7.1): one roll and one street per day, the same for everyone.
// The local date ("2026-12-15") is hashed into a roll and a seed. The run itself is the ordinary
// game, which already builds the whole street from one seed: js/level.js and the hazard modules
// use seeded generators and place everything by distance along the route, not by time, so the
// frame rate can't change the street.
//   today()        { key, n, roll, seed } for today's local date
//   forDate(key)   the same for any "YYYY-MM-DD" (dev: index.html?date=2026-12-20)
//   dateKey(date)  "YYYY-MM-DD" for a Date, in local time
//   valid(key)     is this a real date in that format?
//   better(a, b)   is daily result a better than b? (home beats not home, then faster, then further)
//   shareText(...) the result as a short spoiler-free text, Wordle-style (M7.2)
// Nothing here reads game globals; Node loads it in tools/daily-check.js.
// =====================================================================
const Daily = (() => {
  "use strict";

  const LAUNCH = "2026-12-15";                    // Daily #1

  const pad = (n) => String(n).padStart(2, "0");
  // The LOCAL date, like Wordle: everyone's new daily arrives at their own midnight.
  const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  // Whole days since 1970 for a date key. Date.UTC counts calendar days with no time zone or
  // summer time, so neighbouring dates are always exactly 1 apart. NaN for "2026-02-31".
  function dayIndex(key) {
    const [y, m, d] = key.split("-").map(Number), t = Date.UTC(y, m - 1, d), back = new Date(t);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return NaN;
    return t / 86400000;
  }
  const valid = (key) => typeof key === "string" && /^\d{4}-\d{2}-\d{2}$/.test(key) && !isNaN(dayIndex(key));
  const number = (key) => dayIndex(key) - dayIndex(LAUNCH) + 1;

  // FNV-1a over the text, then murmur3's final mix, so neighbouring dates land far apart.
  function hash(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  // Roll and street from different hashes, so the roll doesn't tell you anything about the street.
  const forDate = (key) => ({ key, n: number(key), roll: 1 + (hash("roll:" + key) % 6), seed: hash("street:" + key) | 0 });

  // ---- results and sharing (M7.2) ----
  // A result: { home, time, medal (1-3, home only), levels (cleared), marks }. marks has one entry
  // per level: "clean", "bumped" (and survived), "ridden" (bike, no bump), "ended" (the run
  // stopped here) or "none" (not reached).
  const better = (a, b) => !b || (a.home !== b.home ? a.home : a.home ? a.time < b.time : a.levels > b.levels);

  const SQUARE = { clean: "\u{1F7E9}", bumped: "\u{1F7E8}", ridden: "\u{1F6B2}", ended: "\u{1F7E5}", none: "\u2B1B" };
  const MEDAL = ["", "\u{1F949}", "\u{1F948}", "\u{1F947}"];        // bronze, silver, gold
  // m:ss.s, rounded first so 59.96 s reads 1:00.0, not 0:60.0
  const fmt = (t) => { const d = Math.round(t * 10), m = Math.floor(d / 600), s = (d - m * 600) / 10; return `${m}:${s < 10 ? "0" : ""}${s.toFixed(1)}`; };

  // Let's Go Home #12 · 🎲4
  // 🥈 2:01.9 · par 2:01.9 · 3 tries
  // 🟩🟨🚲🟩
  // https://.../?daily
  // Nothing about lanes or where things are: the squares only say how each level went.
  function shareText({ n, roll, best, tries, par, url }) {
    const head = best.home ? `${MEDAL[best.medal]} ${fmt(best.time)} \u00b7 par ${fmt(par)}`
                           : `\u{1F3E0} not yet \u00b7 ${best.levels} of ${roll} level${roll > 1 ? "s" : ""}`;
    return [`Let's Go Home #${n} \u00b7 \u{1F3B2}${roll}`,
            `${head} \u00b7 ${tries} ${tries === 1 ? "try" : "tries"}`,
            best.marks.map((m) => SQUARE[m] || SQUARE.none).join(""),
            ...(url ? [url] : [])].join("\n");
  }

  return { today: () => forDate(dateKey()), forDate, dateKey, valid, number, LAUNCH, better, shareText, fmt };
})();
