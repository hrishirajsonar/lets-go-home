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

  return { today: () => forDate(dateKey()), forDate, dateKey, valid, number, LAUNCH };
})();
