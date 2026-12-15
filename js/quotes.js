// =====================================================================
// QUOTES — one line on the home screen when Hrishi makes it (M5.3).
// Our own lines (no famous quotes, no copyright questions). Edit freely: one string each,
// short enough for two lines on a phone (about 70 characters at most).
//
//   pick(recent)   a random line whose index isn't in `recent` (the last few shown);
//                  returns { index, text }. The game remembers the recent ones.
// Nothing here reads game globals.
// =====================================================================
const Quotes = (() => {
  "use strict";

  const LINES = [
    "The best part of any trip is the last few steps.",
    "Shoes off. Kettle on. Mission complete.",
    "Home: where the Wi-Fi connects by itself.",
    "Every street leads somewhere. This one led here.",
    "You dodged half the city to sit on your own sofa. Worth it.",
    "Nobody claps when you get home. Consider this applause.",
    "The city is big. Your couch is exactly the right size.",
    "Home is the only finish line with snacks.",
    "Late, tired, and home. Two out of three isn't bad.",
    "Every pedestrian you dodged is someone else's problem now.",
    "The fridge light came on just for you.",
    "Out there: traffic. In here: socks.",
    "You can rest now. The cones will be fine without you.",
    "A good day ends with the door closing behind you.",
    "Somewhere a barricade is still blinking. Not your problem.",
    "Home doesn't ask how long it took.",
    "The streetlights walked you the last bit of the way.",
    "Dinner tastes better after a long roll of the dice.",
    "Every level was worth it for this hallway.",
    "The sunset was nice. The sofa is nicer.",
    "You made it. The plants are relieved.",
    "Tomorrow there will be more sidewalks. Tonight there are pyjamas.",
    "Keys found, door opened, day won.",
    "No more lanes to change. Just the channel.",
    "Home is where the hoodie finally comes off.",
    "Every journey ends with the same happy sigh.",
    "The smell of dinner caught you before anyone else could.",
    "The road was long. The welcome mat was worth it.",
    "Rolled the dice, beat the street, found the door.",
    "The day is done. The tea is not.",
  ];

  function pick(recent = []) {
    const options = LINES.map((_, i) => i).filter((i) => !recent.includes(i));
    const index = options[Math.floor(Math.random() * options.length)];
    return { index, text: LINES[index] };
  }

  return { pick, count: LINES.length, LINES };
})();
