/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const D = () => Arena.Dice, R = () => Arena.Rules;
  const { text, askUse } = Arena.Features;

  Arena.Features.add([
    { id: "darkvision", name: "Darkvision", senses: { darkvision: 60 }, text: "Within 60 feet you see in Dim Light as if it were Bright Light, and in Darkness as if it were Dim Light." },
    { id: "darkvision-120", name: "Darkvision", senses: { darkvision: 120 }, text: "Within 120 feet you see in Dim Light as if it were Bright Light, and in Darkness as if it were Dim Light." },
    { id: "superior-darkvision", name: "Drow Darkvision", senses: { darkvision: 120 }, text: "Your Darkvision reaches 120 feet." },

    text("draconic-ancestry", "Draconic Ancestry", "Your dragon ancestry sets your breath weapon's damage type and your resistance."),
    text("breath-weapon", "Breath Weapon", "Replace one attack of the Attack action with a 15-ft cone or 30-ft line of energy: Dexterity save (DC 8 + Con + proficiency), 1d10 damage (2d10 at level 5, 3d10 at 11, 4d10 at 17), half on a success."),
    text("draconic-resistance", "Damage Resistance", "Resistance to your ancestry's damage type (already included)."),

    {
      id: "dwarven-resilience", name: "Dwarven Resilience",
      text: "Resistance to Poison damage, and Advantage on saves to avoid or end the Poisoned condition.",
      saveMods(ctx) { if (ctx.against === "poisoned") ctx.adv("Dwarven Resilience"); }
    },
    text("dwarven-toughness", "Dwarven Toughness", "+1 hit point maximum per level (already included)."),
    text("stonecunning", "Stonecunning", "Tremorsense on stone. (Not simulated.)"),

    {
      id: "fey-ancestry", name: "Fey Ancestry",
      text: "Advantage on saves to avoid or end the Charmed condition.",
      saveMods(ctx) { if (ctx.against === "charmed") ctx.adv("Fey Ancestry"); }
    },
    text("keen-senses", "Keen Senses", "Proficiency in Insight, Perception or Survival."),
    { id: "trance", name: "Trance", noMagicSleep: true, text: "You don't need to sleep, and magic can't put you to sleep. You can finish a Long Rest in 4 hours of meditation." },
    text("elven-lineage", "Elven Lineage", "Spells from your lineage (shown with your actions). Wood elves also move 35 ft."),

    {
      id: "gnomish-cunning", name: "Gnomish Cunning",
      text: "Advantage on Intelligence, Wisdom and Charisma saving throws.",
      saveMods(ctx) { if (["int", "wis", "cha"].includes(ctx.ability)) ctx.adv("Gnomish Cunning"); }
    },
    text("gnomish-lineage", "Gnomish Lineage", "Minor magic from your lineage. No effect in combat."),

    {
      id: "stones-endurance", name: "Giant Ancestry: Stone's Endurance",
      text: "Reaction when you take damage: reduce it by 1d12 + your Constitution modifier.",
      actions: [{
        id: "stones-endurance", name: "Stone's Endurance", cost: "reaction", trigger: "incomingDamage", resource: "giantAncestry", tags: ["feature", "reaction"],
        target: { type: "none" }, text: "Reduce incoming damage by 1d12 + Con.",
        relevant: (b, c, info) => info.total >= 5,
        prompt: (b, c, info) => `You're about to take ${info.total} damage. Use Stone's Endurance to reduce it by 1d12 + ${R().abilityMod(c, "con")}?`,
        aiWants: (b, c, info) => info.total >= 8,
        async react(battle, c, info) {
          const roll = D().roll(`1d12+${R().abilityMod(c, "con")}`);
          info.reduce += roll.total;
          battle.log(`${c.name} braces with Stone's Endurance.`, { actor: c, kind: "save", detail: `reduces damage by ${roll.text}` });
        },
        async run() {}
      }]
    },
    {
      id: "hills-tumble", name: "Giant Ancestry: Hill's Tumble",
      text: "When you hit a Large or smaller creature with an attack and deal damage, you can knock it Prone.",
      async onAttackHit(h) {
        const { battle, attacker, target } = h;
        const r = attacker.resources.giantAncestry;
        if (!r?.left || target.size > 2 || R().hasEffect(target, "prone")) return;
        if (!await askUse(battle, attacker, "Hill's Tumble", `Knock ${target.name} Prone? (${r.left} use${r.left === 1 ? "" : "s"} left)`)) return;
        r.left--;
        h.afterDamage.push(async () => { battle.addEffect(target, "prone", { source: attacker }); battle.log(`${target.name} tumbles Prone (Hill's Tumble).`, { actor: attacker }); });
      }
    },
    {
      id: "fires-burn", name: "Giant Ancestry: Fire's Burn",
      text: "When you hit with an attack and deal damage, you can add 1d10 Fire damage.",
      async onAttackHit(h) {
        const r = h.attacker.resources.giantAncestry;
        if (!r?.left) return;
        if (!await askUse(h.battle, h.attacker, "Fire's Burn", `Add 1d10 fire damage to this hit? (${r.left} use${r.left === 1 ? "" : "s"} left)`)) return;
        r.left--;
        h.extraDamage.push({ expr: "1d10", type: "fire", label: "Fire's Burn" });
      }
    },
    {
      id: "frosts-chill", name: "Giant Ancestry: Frost's Chill",
      text: "When you hit with an attack and deal damage, you can add 1d6 Cold damage and reduce the target's Speed by 10 ft until the start of your next turn.",
      async onAttackHit(h) {
        const { battle, attacker, target } = h;
        const r = attacker.resources.giantAncestry;
        if (!r?.left) return;
        if (!await askUse(battle, attacker, "Frost's Chill", `Add 1d6 cold damage and slow ${target.name}? (${r.left} use${r.left === 1 ? "" : "s"} left)`)) return;
        r.left--;
        h.extraDamage.push({ expr: "1d6", type: "cold", label: "Frost's Chill" });
        h.afterDamage.push(async () => battle.addEffect(target, "frostsChill", { source: attacker, ends: { id: attacker.id, at: "start" } }));
      }
    },
    {
      id: "storms-thunder", name: "Giant Ancestry: Storm's Thunder",
      text: "Reaction when a creature within 60 ft damages you: it takes 1d8 Thunder damage.",
      actions: [{
        id: "storms-thunder", name: "Storm's Thunder", cost: "reaction", trigger: "afterDamaged", resource: "giantAncestry", tags: ["feature", "reaction"],
        target: { type: "none" }, text: "Deal 1d8 Thunder damage to a creature that just damaged you.",
        relevant: (b, c, info) => info.attacker && !info.attacker.dead && b.hostile(c, info.attacker) && b.distance(c, info.attacker) <= 60,
        prompt: (b, c, info) => `${info.attacker.name} damaged you. Strike back with Storm's Thunder (1d8 thunder)?`,
        async react(battle, c, info) {
          const roll = D().roll("1d8");
          battle.log(`${c.name} answers with Storm's Thunder!`, { actor: c });
          await battle.dealDamage(info.attacker, roll.total, "thunder", { attacker: c, detail: roll.text });
        },
        async run() {}
      }]
    },
    {
      id: "clouds-jaunt", name: "Giant Ancestry: Cloud's Jaunt",
      text: "Bonus Action: teleport up to 30 feet to an unoccupied space you can see.",
      actions: [{
        id: "clouds-jaunt", name: "Cloud's Jaunt", cost: "bonus", resource: "giantAncestry", tags: ["feature"],
        target: { type: "point", range: 30 }, text: "Teleport up to 30 ft.",
        validPoint(battle, actor, point) {
          if (!battle.canStandAt(actor, point.x, point.y)) return "Occupied";
          if (battle.distance(actor, { x: point.x, y: point.y, size: 1 }) > 30) return "Out of range";
          return Arena.Geometry.lineOfSight(battle.grid, actor, { x: point.x, y: point.y, size: 1 }) ? true : "No line of sight";
        },
        async run(battle, actor, sel) { await battle.teleport(actor, sel.point.x, sel.point.y); }
      }]
    },
    {
      id: "draconic-flight", name: "Draconic Flight",
      text: "Level 5: once per Long Rest, a Bonus Action gives you spectral wings for 10 minutes: a Fly Speed equal to your Speed.",
      actions: [{
        id: "draconic-flight", name: "Draconic Flight", cost: "bonus", resource: "draconicFlight", tags: ["feature"], target: { type: "none" },
        text: "Spectral wings: fly at your Speed for the rest of the fight.",
        usable: (b, a) => R().hasEffect(a, "draconicFlight") ? "Already flying" : true,
        async run(battle, actor) { battle.addEffect(actor, "draconicFlight", { source: actor }); battle.log(`${actor.name} spreads spectral wings.`, { actor }); }
      }]
    },
    {
      id: "large-form", name: "Large Form",
      text: "Level 5: Bonus Action to become Large for 10 minutes (if there's room): Advantage on Strength checks and +10 ft Speed.",
      actions: [{
        id: "large-form", name: "Large Form", cost: "bonus", resource: "largeForm", tags: ["feature"], target: { type: "none" },
        text: "Become Large: +10 ft Speed and Advantage on Strength checks for the rest of the fight.",
        usable: (b, a) => R().hasEffect(a, "largeForm") ? "Already Large" : true,
        async run(battle, actor) {
          const oldSize = actor.size || 1;
          if (oldSize < 2 && !battle.resize(actor, 2)) {

            actor.resources.largeForm.left++;
            if (actor.turn) actor.turn.bonusLeft++;
            battle.log(`There's no room for ${actor.name} to grow.`, { actor });
            return;
          }
          battle.addEffect(actor, "largeForm", { source: actor, data: { oldSize } });
          battle.log(`${actor.name} grows to giant size!`, { actor });
        }
      }]
    },
    text("powerful-build", "Powerful Build", "Count as one size larger for carrying capacity."),

    {
      id: "brave", name: "Brave",
      text: "Advantage on saves to avoid or end the Frightened condition.",
      saveMods(ctx) { if (ctx.against === "frightened") ctx.adv("Brave"); }
    },
    { id: "luck", name: "Luck", text: "When you roll a 1 on the d20 of an attack, save or check, reroll it and use the new roll.", rerollOnes: true },
    { id: "halfling-nimbleness", name: "Halfling Nimbleness", passThroughLarger: true, text: "You can move through the space of any creature that is a size larger than you, but you can't stop in the same space." },
    { id: "naturally-stealthy", name: "Naturally Stealthy", hideBehindLarger: true, text: "You can try to Hide when a creature at least one size larger than you blocks an enemy's view of you." },

    {
      id: "resourceful", name: "Resourceful",

      text: "Start each fight with Heroic Inspiration: reroll a missed attack or failed save. You'll be asked when it could help."
    },
    text("skillful", "Skillful", "Proficiency in one extra skill."),
    text("versatile", "Versatile", "An extra Origin feat."),

    {
      id: "adrenaline-rush", name: "Adrenaline Rush",
      text: "Bonus Action: Dash and gain temporary hit points equal to your proficiency bonus.",
      actions: [{
        id: "adrenaline-rush", name: "Adrenaline Rush", cost: "bonus", resource: "adrenalineRush", tags: ["feature"], target: { type: "none" },
        text: "Dash and gain temporary hit points equal to your proficiency bonus.",
        async run(battle, actor) {
          actor.turn.dashFeet += R().speed(actor);
          battle.log(`${actor.name} surges forward (Adrenaline Rush).`, { actor });
          battle.giveTempHp(actor, actor.prof, "Adrenaline Rush");
        }
      }]
    },
    {
      id: "relentless-endurance", name: "Relentless Endurance",
      text: "Once per long rest, when you drop to 0 HP but aren't killed outright, you drop to 1 HP instead.",
      async onDropToZero(battle, c, info) {
        const r = c.resources.relentless;
        if (!r?.left || info.overflow >= c.maxHp) return false;
        r.left--;
        c.hp = 1;
        battle.log(`${c.name} refuses to fall (Relentless Endurance)!`, { kind: "save" });
        return true;
      }
    },

    text("fiendish-legacy", "Fiendish Legacy", "Resistance from your legacy (already included) and its spells, shown with your actions."),
    text("otherworldly-presence", "Otherworldly Presence", "You know Thaumaturgy.")
  ]);

  Arena.Content.addSpecies({
    dragonborn: {
      name: "Dragonborn", source: "SRD", speed: 30, size: "Medium",
      features: ["draconic-ancestry", "breath-weapon", "draconic-resistance", "darkvision"],
      optionLabel: "Draconic ancestry",
      options: {
        black: { name: "Black (acid)", damage: "acid" }, blue: { name: "Blue (lightning)", damage: "lightning" },
        brass: { name: "Brass (fire)", damage: "fire" }, bronze: { name: "Bronze (lightning)", damage: "lightning" },
        copper: { name: "Copper (acid)", damage: "acid" }, gold: { name: "Gold (fire)", damage: "fire" },
        green: { name: "Green (poison)", damage: "poison" }, red: { name: "Red (fire)", damage: "fire" },
        silver: { name: "Silver (cold)", damage: "cold" }, white: { name: "White (cold)", damage: "cold" }
      },
      levelFeatures: { 5: ["draconic-flight"] },
      resources: (lvl, prof) => ({ breathWeapon: prof, ...(lvl >= 5 ? { draconicFlight: 1 } : {}) }),

      compile(ctx, { level, option }) {
        if (!option) return;
        ctx.resist.push(option.damage);
        const dice = `${1 + (level >= 5) + (level >= 11) + (level >= 17)}d10`;
        for (const shape of [{ shape: "cone", size: 15, label: "Cone" }, { shape: "line", size: 30, label: "Line" }]) {
          ctx.actions.push(Arena.Spells.builders.saveSpell({
            id: `breath-${shape.shape}`, name: `Breath Weapon (${shape.label})`, level: 0, cost: "attack",
            ability: "dex", damage: dice, type: option.damage, half: true, isSpell: false,
            resource: "breathWeapon", castWith: { ability: "con" }, scaleDamage: () => dice,
            area: { shape: shape.shape, size: shape.size },
            text: `Replaces one attack. ${shape.size}-foot ${shape.label.toLowerCase()}: Dexterity save, ${dice} ${option.damage} damage, half on a success.`
          }));
        }
      }
    },
    dwarf: {
      name: "Dwarf", source: "SRD", speed: 30, size: "Medium",
      features: ["darkvision-120", "dwarven-resilience", "dwarven-toughness", "stonecunning"],
      resist: ["poison"], hpPerLevel: 1
    },
    elf: {
      name: "Elf", source: "SRD", speed: 30, size: "Medium",
      features: ["darkvision", "elven-lineage", "fey-ancestry", "keen-senses", "trance"],
      skillChoice: { count: 1, from: ["insight", "perception", "survival"], label: "Keen Senses" },
      optionLabel: "Elven lineage",
      options: {
        drow: { name: "Drow", feature: "superior-darkvision", spells: { 1: "dancing-lights", 3: "faerie-fire", 5: "darkness" } },
        high: { name: "High Elf", spells: { 1: "prestidigitation", 5: "misty-step" }, notSimulated: { 3: "Detect Magic (level 3) has no effect in combat." } },
        wood: { name: "Wood Elf", speed: 35, spells: { 1: "druidcraft", 3: "longstrider", 5: "pass-without-trace" } }
      },
      castingChoice: true,
      label: opt => opt ? opt.name : "Elf"
    },
    gnome: {
      name: "Gnome", source: "SRD", speed: 30, size: "Small",
      features: ["darkvision", "gnomish-cunning", "gnomish-lineage"]
    },
    goliath: {
      name: "Goliath", source: "SRD", speed: 35, size: "Medium",
      features: ["powerful-build"],
      optionLabel: "Giant ancestry",
      options: {
        cloud: { name: "Cloud's Jaunt", feature: "clouds-jaunt" },
        fire: { name: "Fire's Burn", feature: "fires-burn" },
        frost: { name: "Frost's Chill", feature: "frosts-chill" },
        hill: { name: "Hill's Tumble", feature: "hills-tumble" },
        stone: { name: "Stone's Endurance", feature: "stones-endurance" },
        storm: { name: "Storm's Thunder", feature: "storms-thunder" }
      },
      levelFeatures: { 5: ["large-form"] },
      resources: (lvl, prof) => ({ giantAncestry: prof, ...(lvl >= 5 ? { largeForm: 1 } : {}) })
    },
    halfling: {
      name: "Halfling", source: "SRD", speed: 30, size: "Small",
      features: ["brave", "halfling-nimbleness", "luck", "naturally-stealthy"]
    },
    human: {
      name: "Human", source: "SRD", speed: 30, size: "Medium", sizes: ["Medium", "Small"],
      features: ["resourceful", "skillful", "versatile"],
      skillChoice: { count: 1, label: "Skillful" },
      extraOriginFeat: true,
      resources: () => ({ heroicInspiration: 1 })
    },
    orc: {
      name: "Orc", source: "SRD", speed: 30, size: "Medium",
      features: ["adrenaline-rush", "darkvision-120", "relentless-endurance"],
      resources: (lvl, prof) => ({ adrenalineRush: prof, relentless: 1 })
    },
    tiefling: {
      name: "Tiefling", source: "SRD", speed: 30, size: "Medium", sizes: ["Medium", "Small"],
      features: ["darkvision", "fiendish-legacy", "otherworldly-presence"],
      optionLabel: "Fiendish legacy",
      options: {
        abyssal: { name: "Abyssal", resist: ["poison"], spells: { 1: "poison-spray", 3: "ray-of-sickness", 5: "hold-person" } },
        chthonic: { name: "Chthonic", resist: ["necrotic"], spells: { 1: "chill-touch", 3: "false-life", 5: "ray-of-enfeeblement" } },
        infernal: { name: "Infernal", resist: ["fire"], spells: { 1: "fire-bolt", 3: "hellish-rebuke", 5: "darkness" } }
      },
      bonusCantrips: ["thaumaturgy"],
      castingChoice: true,
      label: opt => opt ? `${opt.name} Tiefling` : "Tiefling"
    }
  });
})();
