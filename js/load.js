(function () {
  "use strict";
  const here = document.currentScript.src;
  const base = here.slice(0, here.lastIndexOf("/") + 1);

  const CONTENT = {
    srd: {
      data: [
        "content/srd/features.js",
        "content/srd/tools.js",
        "content/srd/weights.js",
        "content/srd/species.js",
        "content/srd/backgrounds.js",
        "content/srd/spell-index.js",
        "content/srd/spell-meta.js",
        "content/srd/spells.js",
        "content/srd/spells-support.js",
        "content/srd/spells-utility.js",
        "content/srd/spells-more.js",
        "content/srd/spells-control.js",
        "content/srd/spells-summons.js",
        "content/srd/spells-prefight.js",
        "content/srd/spells-vision.js",
        "content/srd/spells-walls.js",
        "content/srd/spells-doors.js",
        "content/srd/spells-field.js",
        "content/srd/spells-illusions.js",
        "content/srd/spells-revival.js",
        "content/srd/spells-travel.js",
        "content/srd/spells-shelter.js",
        "content/srd/spells-calling.js",
        "content/srd/spells-wish.js",
        "content/srd/spells-minds.js",
        "content/srd/spells-high.js",
        "content/srd/feats.js",
        "content/srd/equipment.js",
        "content/srd/items-srd.js",
        "content/srd/items.js",
        "content/srd/gear.js",
        "content/srd/items-more.js",
        "content/srd/items-leftovers.js",
        "content/srd/items-spells.js",
        "content/srd/items-finish.js",
        "content/srd/items-objects.js",
        "content/srd/monsters-srd.js",
        "content/srd/monsters.js",
        "content/srd/monsters-swallow.js",
        "content/srd/monsters-shapeshift.js",
        "content/srd/monsters-traits.js",
        "content/srd/monsters-traits2.js",
        "content/srd/monsters-traits3.js",
        "content/srd/monsters-traits4.js"
      ],
      classes: [
        "content/srd/classes/fighter.js",
        "content/srd/classes/rogue.js",
        "content/srd/classes/cleric.js",
        "content/srd/classes/wizard.js",
        "content/srd/classes/warlock.js",
        "content/srd/classes/paladin.js",
        "content/srd/classes/bard.js",
        "content/srd/classes/barbarian.js",
        "content/srd/classes/monk.js",
        "content/srd/classes/ranger.js",
        "content/srd/classes/sorcerer.js",
        "content/srd/classes/druid.js"
      ]
    }
  };

  const SOURCES = ["srd"];

  const files = [

    "core/dice.js", "core/grid.js", "core/teams.js",
    "rules/effects.js", "rules/combatant.js", "rules/vision.js", "rules/actions.js", "rules/hiding.js", "rules/objects.js", "rules/bodies.js", "rules/siege.js", "rules/lights.js", "rules/features.js", "rules/jumping.js", "rules/trails.js", "rules/swallow.js", "rules/ready.js", "rules/content.js",
    ...SOURCES.flatMap(s => CONTENT[s].data),
    "data/maps.js",

    "builder/rules.js", "builder/compile.js", "builder/class-kit.js", "builder/starting-kit.js",
    ...SOURCES.flatMap(s => CONTENT[s].classes),

    "builder/storage.js", "data/heroes.js",

    "engine/battle.js", "engine/mounts.js", "engine/ai.js"
  ];
  for (const f of files) document.write(`<script src="${base}${f}"><\/script>`);
})();
