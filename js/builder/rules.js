(function () {
  "use strict";

  const FULL = {
    1: [2], 2: [3], 3: [4, 2], 4: [4, 3], 5: [4, 3, 2], 6: [4, 3, 3], 7: [4, 3, 3, 1], 8: [4, 3, 3, 2],
    9: [4, 3, 3, 3, 1], 10: [4, 3, 3, 3, 2], 11: [4, 3, 3, 3, 2, 1], 12: [4, 3, 3, 3, 2, 1],
    13: [4, 3, 3, 3, 2, 1, 1], 14: [4, 3, 3, 3, 2, 1, 1], 15: [4, 3, 3, 3, 2, 1, 1, 1], 16: [4, 3, 3, 3, 2, 1, 1, 1],
    17: [4, 3, 3, 3, 2, 1, 1, 1, 1], 18: [4, 3, 3, 3, 3, 1, 1, 1, 1], 19: [4, 3, 3, 3, 3, 2, 1, 1, 1], 20: [4, 3, 3, 3, 3, 2, 2, 1, 1]
  };

  function slotsFor(casterLevel) {
    const row = FULL[Math.min(20, casterLevel)] || [];
    return Object.fromEntries(row.map((n, i) => [i + 1, n]));
  }

  function casterLevel(progression, level, multiclass) {
    if (progression === "full") return level;
    if (progression === "half") return Math.ceil(level / 2);
    if (progression === "third") return multiclass ? Math.floor(level / 3) : Math.ceil(level / 3);
    return 0;
  }

  const pactSlots = lvl => ({ count: lvl >= 17 ? 4 : lvl >= 11 ? 3 : lvl >= 2 ? 2 : 1, level: Math.min(5, Math.ceil(lvl / 2)) });

  function maxSpellLevel(progression, level) {
    if (progression === "pact") return pactSlots(level).level;
    const s = slotsFor(casterLevel(progression, level, false));
    return Math.max(0, ...Object.keys(s).map(Number));
  }

  const profBonus = lvl => 2 + Math.floor((lvl - 1) / 4);

  const species = Arena.Content.species;
  const backgrounds = Arena.Content.backgrounds;

  const feats = Arena.FeatList;
  const feat = id => feats.find(f => f.id === id);

  const fightingStyleOptions = feats.filter(f => f.category === "fightingStyle").map(f => ({ id: f.id, name: f.name, text: f.text, features: [f.id], source: f.source }));

  const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
  const POINT_BUY_COST = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };

  const classes = {};
  const Classes = {
    register(def) {
      def.subclasses = def.subclasses || {};
      for (const [id, s] of Object.entries(def.subclasses)) s.id = id;
      classes[def.id] = def;
    },

    addSubclass(classId, id, def) {
      def.id = id;
      classes[classId].subclasses[id] = def;
    },
    get: id => classes[id],
    all: () => Object.values(classes),

    subclass: (classId, subId) => classes[classId]?.subclasses[subId] || null
  };

  Arena.Classes = Classes;
  Arena.BuildRules = {
    FULL, slotsFor, casterLevel, pactSlots, maxSpellLevel, profBonus,
    species, backgrounds, feats, feat, fightingStyleOptions,
    STANDARD_ARRAY, POINT_BUY_COST, MAX_LEVEL: 20
  };
})();
