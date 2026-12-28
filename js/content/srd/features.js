/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const D = () => Arena.Dice, R = () => Arena.Rules;

  Arena.ResourceNames = Object.assign(Arena.ResourceNames || {}, {
    relentless: "Relentless Endurance", boonOfFate: "Boon of Fate"
  });
  const lvl = c => c.template.level || 1;
  const text = (id, name, t) => ({ id, name, text: t });

  const { askUse } = Arena.Features;

  const list = [

    text("weapon-mastery", "Weapon Mastery", "Uses the mastery property of the weapons you've mastered (shown on each attack)."),
    text("extra-attack", "Extra Attack", "Attack twice whenever you take the Attack action."),
    text("expertise", "Expertise", "Double your proficiency bonus on some skills you're proficient in (picked under Skills)."),
    text("evasion", "Evasion", "When a Dexterity save would halve damage, you take none on a success and half on a failure."),
    text("ability-score-improvement", "Ability Score Improvement", "Ability scores increased (already included)."),

    text("fs-defense", "Fighting Style: Defense", "+1 AC while wearing armor (already included)."),
    text("fs-archery", "Fighting Style: Archery", "+2 to attack rolls with ranged weapons (already included)."),
    text("fs-gwf", "Fighting Style: Great Weapon Fighting", "Damage dice showing 1 or 2 count as 3 for melee weapons held in two hands."),
    text("fs-twf", "Fighting Style: Two-Weapon Fighting", "Add your ability modifier to the damage of the extra attack from the Light property."),

    {
      id: "legendary-resistance", name: "Legendary Resistance",
      text: "A few times per day, turn a failed saving throw into a success.",
      rescueOptions(battle, c, info) {
        const r = c.resources.legendaryResistance;
        return info.kind === "save" && r?.left > 0 ? [{ id: "legres", label: `Legendary Resistance (succeed instead, ${r.left} left)`, succeed: true, pay: () => r.left-- }] : [];
      }
    },
    { id: "flyby", name: "Flyby", text: "Doesn't provoke Opportunity Attacks when it flies out of reach.", noOpportunityAttacks: true },
    { id: "monster-spider-climb", name: "Spider Climb", climbs: true, text: "Climbs up, down and across walls and along ceilings at its Speed." },
    {

      id: "monster-bless-vulnerable", name: "Vulnerable to blessed weapons",
      text: "Vulnerable to Piercing damage from weapons wielded by creatures under the effect of a Bless spell.",
      vulnerableTo: (type, attacker, source) => type === "piercing" && !!(source?.weapon || source?.tags?.includes("weapon")) && !!attacker?.effects?.some(e => e.key === "blessed")
    },
    { id: "monster-web-walker", name: "Web Walker", ignoresWebs: true, text: "Webs never Restrain it (the Web spell and other webbing)." },
    { id: "incorporeal-movement", name: "Incorporeal Movement", text: "Moves through other creatures as if they were Difficult Terrain. (Walls stay solid in the arena.)", passThroughCreatures: true },
    {
      id: "regeneration", name: "Regeneration",
      text: "Regains hit points at the start of each of its turns, unless it took one of the listed damage types since its last turn.",
      onTurnStart(battle, c) {
        const g = c.template.regeneration, took = c._damageTypes || new Set();
        c._damageTypes = new Set();
        if (!g || c.hp <= 0 || c.hp >= c.maxHp) return;
        if (g.stop.some(t => took.has(t))) { battle.log(`${c.name} doesn't regenerate (it took ${g.stop.filter(t => took.has(t)).join(" or ")} damage).`, { actor: c }); return; }
        battle.heal(c, g.amount, "Regeneration");
      }
    },
    {
      id: "death-burst", name: "Death Burst",
      text: "Explodes when it dies, forcing a saving throw on creatures around it.",
      async onDeath(battle, c) { const a = c.template.deathBurst; if (a) { battle.log(`${c.name} bursts!`, { actor: c }); await a.run(battle, c, { targets: [] }); } }
    },

    {
      id: "magic-resistance", name: "Magic Resistance",
      text: "Advantage on saving throws against spells and other magical effects.",
      saveMods(ctx) { if (ctx.source?.tags?.includes("spell")) ctx.adv("Magic Resistance"); }
    },

    {
      id: "lit-torch", name: "Torch",
      text: "Your lit torch sheds Bright Light in a 20-foot radius and Dim Light for 20 feet more (when the map isn't already brightly lit). You can put it out (free).",
      light: c => c._torchOut || Arena.Vision.ambient(c._battle?.grid) === 2 ? null : { bright: 20, dim: 20 },
      actions: [{
        id: "douse-torch", name: "Put out the torch", cost: "free", tags: ["feature"], target: { type: "none" },
        text: "Put out your torch for the rest of the fight, so you aren't lit up in the dark.",
        usable: (b, a) => a._torchOut ? "Already out" : Arena.Vision.ambient(b.grid) === 2 ? "Not needed in Bright Light" : true,
        async run(b, a) { a._torchOut = true; b.changed(); b.log(`${a.name} puts out the torch.`, { actor: a }); },
        estimate: () => 0
      }]
    },
    {

      id: "armor-stealth-disadvantage", name: "Noisy armor",
      text: "Your armor gives you Disadvantage on Dexterity (Stealth) checks.",
      checkMods(ctx) { if (ctx.skill === "stealth") ctx.dis("armor (Stealth)"); }
    },
    {
      id: "sunlight-sensitivity", name: "Sunlight Sensitivity", sunlightSensitive: true,
      text: "While in sunlight, Disadvantage on ability checks and attack rolls.",
      attackerMods(ctx) { if (Arena.Vision.inSunlight(ctx.battle, ctx.attacker)) ctx.dis("in sunlight"); },
      checkMods(ctx) { if (Arena.Vision.inSunlight(ctx.battle, ctx.creature)) ctx.dis("in sunlight"); }
    },
    {
      id: "bloodied-fury", name: "Bloodied Fury",
      text: "Advantage on attack rolls while it's Bloodied.",
      attackerMods(ctx) { if (R().isBloodied(ctx.attacker)) ctx.adv("Bloodied Fury"); }
    },
    {
      id: "blood-frenzy", name: "Blood Frenzy",
      text: "Advantage on attack rolls against a creature that's missing any Hit Points.",
      attackerMods(ctx) { if (ctx.target && ctx.target.hp < ctx.target.maxHp) ctx.adv("Blood Frenzy"); }
    },
    {
      id: "displacement", name: "Displacement",
      text: "Attack rolls against it have Disadvantage (an illusion shows it a little off its real spot), unless it's Incapacitated.",
      targetMods(ctx) { if (!R().isIncapacitated(ctx.target)) ctx.dis("Displacement"); }
    },

    { id: "avoidance", name: "Avoidance", anySaveEvasion: true, text: "When a saving throw would halve damage, it takes none on a success and half on a failure, unless it's Incapacitated." },
    {
      id: "pack-tactics", name: "Pack Tactics",
      text: "Advantage on an attack roll against a creature if at least one of its allies is within 5 feet of that creature and isn't Incapacitated.",
      attackerMods(ctx) {
        const b = ctx.battle;
        if (b.alliesOf(ctx.attacker).some(a => R().isActive(a) && !R().isIncapacitated(a) && b.distance(a, ctx.target) <= 5)) ctx.adv("Pack Tactics");
      }
    },
    {
      id: "nimble-escape", name: "Nimble Escape",
      text: "Bonus Action: Disengage or Hide.",
      actions: [Arena.Hiding.hideAction({ id: "nimble-hide", name: "Hide (Nimble Escape)", cost: "bonus", tags: ["feature"], label: "Nimble Escape" }), {
        id: "nimble-escape", name: "Disengage (Nimble Escape)", cost: "bonus", tags: ["feature", "disengage"], target: { type: "none" },
        text: "Your movement doesn't provoke Opportunity Attacks this turn.",
        usable: (b, a) => a.turn.disengaged ? "Already disengaged" : true,
        async run(battle, actor) { actor.turn.disengaged = true; battle.log(`${actor.name} slips away (Nimble Escape).`, { actor }); }
      }]
    },
    {
      id: "undead-fortitude", name: "Undead Fortitude",
      text: "If damage reduces it to 0 HP, it makes a Constitution save (DC 5 + the damage taken) unless the damage is Radiant or from a critical hit. On a success, it drops to 1 HP instead.",
      async onDropToZero(battle, c, info) {
        if (info.type === "radiant" || info.crit) return false;
        const save = await battle.savingThrow(c, "con", 5 + info.damage, { label: "Undead Fortitude" });
        if (!save.success) return false;
        c.hp = 1;
        battle.log(`${c.name} refuses to fall!`, { kind: "save" });
        return true;
      }
    }
  ];

  Arena.Features.add(list);
})();
