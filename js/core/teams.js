(function () {
  "use strict";
  const PLAYABLE = [
    { id: "blue", name: "Blue" },
    { id: "red", name: "Red" },
    { id: "green", name: "Green", extra: true },
    { id: "purple", name: "Purple", extra: true }
  ];
  const HIDDEN = [1, 2, 3, 4].map(n => ({ id: `neutral-${n}`, name: `Neutral ${n}`, hidden: true }));
  const ALL = [...PLAYABLE, ...HIDDEN];
  const get = id => ALL.find(t => t.id === id) || null;
  Arena.Teams = {
    PLAYABLE, HIDDEN, ALL, get,

    name: id => get(id)?.name || String(id),
    isHidden: id => !!get(id)?.hidden
  };
})();
