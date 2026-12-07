(function () {
  "use strict";

  const samples = [
    {
      version: 2, id: "sample-fighter", name: "Fighter", color: "#3E6FB0",
      classes: [{ id: "fighter", level: 3, subclass: "champion", choices: { fightingStyle: ["fs-defense"] } }],
      speciesId: "human", backgroundId: "soldier", bgBonus: { mode: "2-1", plus2: "str", plus1: "con" },
      abilityMethod: "array", base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
      humanFeat: { id: "alert" },
      skills: { class: ["perception", "survival"], species: ["acrobatics"] },
      masteries: ["longsword", "javelin", "greatsword"],
      armor: "chain-mail", shield: true,
      weapons: [{ id: "longsword" }, { id: "javelin" }]
    },
    {
      version: 2, id: "sample-rogue", name: "Rogue", color: "#6B4FA0",
      classes: [{ id: "rogue", level: 3, subclass: "thief" }],
      speciesId: "halfling", backgroundId: "criminal", bgBonus: { mode: "2-1", plus2: "dex", plus1: "con" },
      abilityMethod: "array", base: { str: 8, dex: 15, con: 14, int: 12, wis: 13, cha: 10 },
      skills: { class: ["acrobatics", "deception", "perception", "investigation"], "rogue-expertise": ["stealth", "perception"] },
      masteries: ["rapier", "shortbow"],
      armor: "studded-leather-armor", shield: false,
      weapons: [{ id: "rapier" }, { id: "shortbow" }, { id: "dagger" }]
    },
    {
      version: 2, id: "sample-cleric", name: "Cleric", color: "#B0883E",
      classes: [{
        id: "cleric", level: 3, subclass: "life", choices: { divineOrder: ["protector"] },
        cantrips: ["sacred-flame", "light", "thaumaturgy"],
        prepared: ["healing-word", "guiding-bolt", "shield-of-faith", "inflict-wounds", "hold-person", "spiritual-weapon"]
      }],
      speciesId: "dwarf", backgroundId: "acolyte", bgBonus: { mode: "2-1", plus2: "wis", plus1: "cha" },
      bgFeat: { ability: "wis", cantrips: ["spare-the-dying", "guidance"], spell: "healing-word" },
      skills: { class: ["medicine", "history"] },
      abilityMethod: "array", base: { str: 13, dex: 10, con: 14, int: 8, wis: 15, cha: 12 },
      armor: "chain-mail", shield: true,
      weapons: [{ id: "mace" }]
    },
    {
      version: 2, id: "sample-wizard", name: "Wizard", color: "#B04E4E",
      classes: [{
        id: "wizard", level: 3, subclass: "evoker",
        cantrips: ["fire-bolt", "ray-of-frost", "shocking-grasp"],
        prepared: ["magic-missile", "burning-hands", "shield", "mage-armor", "scorching-ray", "misty-step"]
      }],
      speciesId: "elf", speciesOption: "high", speciesCasting: "int",
      backgroundId: "sage", bgBonus: { mode: "2-1", plus2: "int", plus1: "con" },
      bgFeat: { ability: "int", cantrips: ["chill-touch", "mage-hand"], spell: "thunderwave" },
      skills: { class: ["investigation", "medicine"], species: ["perception"], "wizard-scholar": ["arcana"] },
      abilityMethod: "array", base: { str: 8, dex: 13, con: 14, int: 15, wis: 12, cha: 10 },
      armor: null, shield: false, mageArmor: true,
      weapons: [{ id: "dagger" }]
    },

    {
      version: 2, id: "sample-warlock", name: "Warlock", color: "#5B3E8C",
      classes: [{
        id: "warlock", level: 3, subclass: "fiend",
        choices: { invocations: ["agonizing-blast:eldritch-blast", "repelling-blast:eldritch-blast", "armor-of-shadows"] },
        cantrips: ["eldritch-blast", "chill-touch"],
        prepared: ["hex", "hellish-rebuke", "hold-person", "misty-step"]
      }],
      speciesId: "tiefling", speciesOption: "infernal", speciesCasting: "cha",
      backgroundId: "acolyte", bgBonus: { mode: "2-1", plus2: "cha", plus1: "wis" },
      bgFeat: { ability: "cha", cantrips: ["guidance", "sacred-flame"], spell: "bless" },
      skills: { class: ["arcana", "intimidation"] },
      abilityMethod: "array", base: { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 15 },
      armor: null, shield: false, mageArmor: true,
      weapons: [{ id: "dagger" }]
    },

    {
      version: 2, id: "sample-paladin", name: "Paladin", color: "#C9A227",
      classes: [{
        id: "paladin", level: 3, subclass: "devotion", choices: { fightingStyle: ["fs-defense"] },
        prepared: ["bless", "cure-wounds", "searing-smite", "shield-of-faith"]
      }],
      speciesId: "human", backgroundId: "soldier", bgBonus: { mode: "2-1", plus2: "str", plus1: "con" },
      abilityMethod: "array", base: { str: 15, dex: 10, con: 13, int: 8, wis: 12, cha: 14 },
      humanFeat: { id: "alert" },
      skills: { class: ["persuasion", "religion"], species: ["medicine"] },
      masteries: ["longsword", "javelin"],
      armor: "chain-mail", shield: true,
      weapons: [{ id: "longsword" }, { id: "javelin" }]
    },

    {
      version: 2, id: "sample-bard", name: "Bard", color: "#B0468C",
      classes: [{
        id: "bard", level: 3, subclass: "lore",
        cantrips: ["vicious-mockery", "starry-wisp"],
        prepared: ["healing-word", "dissonant-whispers", "faerie-fire", "sleep", "shatter", "hold-person"]
      }],
      speciesId: "gnome", backgroundId: "acolyte", bgBonus: { mode: "2-1", plus2: "cha", plus1: "wis" },
      bgFeat: { ability: "cha", cantrips: ["guidance", "spare-the-dying"], spell: "bless" },
      abilityMethod: "array", base: { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 15 },
      skills: { class: ["persuasion", "deception", "performance"], "lore-proficiencies": ["perception", "arcana", "stealth"], "bard-expertise": ["persuasion", "perception"] },
      armor: "leather-armor", shield: false,
      weapons: [{ id: "dagger" }, { id: "shortbow" }]
    }
  ];

  Arena.SampleBuilds = samples;
  Arena.Heroes = samples.map(b => {
    const { template, errors } = Arena.compileBuild(b);
    if (errors.length) console.warn(`Sample ${b.name} has build errors:`, errors);
    template.id = b.id;
    return template;
  });
})();
