(function () {
  "use strict";
  const species = {};
  const backgrounds = {};
  Arena.Content = {
    species, backgrounds,
    addSpecies(defs) { for (const [id, d] of Object.entries(defs)) species[id] = { id, ...d }; },
    addBackgrounds(list) { for (const b of list) backgrounds[b.id] = b; }
  };
})();
