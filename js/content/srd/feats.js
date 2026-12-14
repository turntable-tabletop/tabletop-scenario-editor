/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice;
  const ALL = ["str", "dex", "con", "int", "wis", "cha"];
  const MENTAL = ["int", "wis", "cha"];
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const has = (c, id) => c.features.some(f => f.id === id);
  const plus1 = (choose, max = 20) => ({ choose, amount: 1, max });
  const epic = (choose = ALL) => ({ choose, amount: 1, max: 30 });

  async function askYes(battle, c, title, text, ai = true) {
    return (await battle.ask(c, {
      title, text,
      options: [{ id: "yes", label: "Yes", primary: true }, { id: "no", label: "No" }],
      ai: () => (typeof ai === "function" ? ai() : ai) ? "yes" : "no"
    })) === "yes";
  }

  const list = [

    { id: "alert", name: "Alert", category: "origin", source: "SRD", arena: "full",
      text: "Add your Proficiency Bonus to Initiative. Right after rolling Initiative, you can swap yours with a willing ally's (neither of you Incapacitated)." },
    { id: "magic-initiate", name: "Magic Initiate", category: "origin", source: "SRD", arena: "full", repeatable: true,
      text: "Two cantrips and a level 1 spell (free once per Long Rest) from the Cleric, Druid or Wizard list. Take it again for a different list." },
    { id: "savage-attacker", name: "Savage Attacker", category: "origin", source: "SRD", arena: "full",
      text: "Once per turn, roll a weapon's damage dice twice and use the better roll." },
    { id: "skilled", name: "Skilled", category: "origin", source: "SRD", arena: "full", repeatable: true,
      text: "Proficiency in any three skills or tools, in any mix.",
      compile(ctx, choice, api) { api.skillsOrTools(3); } },

    { id: "ability-score-improvement", name: "Ability Score Improvement", category: "general", source: "SRD", arena: "full", repeatable: true,
      text: "+2 to one ability score, or +1 to two (max 20)." },
    { id: "grappler", name: "Grappler", category: "general", source: "SRD", arena: "full", plus: plus1(["str", "dex"]), needs: { abilities: ["str", "dex"], min: 13 },
      text: "Once per turn, an Unarmed Strike hit can also grapple. Advantage on attacks against creatures you grapple. Moving a grappled creature your size or smaller costs no extra movement." },

    { id: "fs-archery", name: "Archery", category: "fightingStyle", source: "SRD", arena: "full", needs: { fightingStyle: true }, text: "+2 to attack rolls with ranged weapons." },
    { id: "fs-defense", name: "Defense", category: "fightingStyle", source: "SRD", arena: "full", needs: { fightingStyle: true }, text: "+1 AC while wearing armor." },
    { id: "fs-gwf", name: "Great Weapon Fighting", category: "fightingStyle", source: "SRD", arena: "full", needs: { fightingStyle: true }, text: "Treat 1s and 2s on damage dice as 3s with two-handed melee weapons." },
    { id: "fs-twf", name: "Two-Weapon Fighting", category: "fightingStyle", source: "SRD", arena: "full", needs: { fightingStyle: true }, text: "Add your ability modifier to the Light weapon extra attack." },

    { id: "boon-of-combat-prowess", name: "Boon of Combat Prowess", category: "epic", source: "SRD", arena: "full", plus: epic(),
      text: "When you miss with an attack roll, you can hit instead (once per round)." },
    { id: "boon-of-dimensional-travel", name: "Boon of Dimensional Travel", category: "epic", source: "SRD", arena: "full", plus: epic(),
      text: "After the Attack or Magic action, teleport up to 30 feet." },
    { id: "boon-of-fate", name: "Boon of Fate", category: "epic", source: "SRD", arena: "full", plus: epic(),
      text: "Once per fight, roll 2d4 and add it to a failed d20 Test of yours or an ally's within 60 ft, or subtract it from an enemy's success against your side.",
      compile(ctx) { ctx.addResource("boonOfFate", 1); } },
    { id: "boon-of-irresistible-offense", name: "Boon of Irresistible Offense", category: "epic", source: "SRD", arena: "full", plus: epic(["str", "dex"]),
      text: "Your Bludgeoning, Piercing and Slashing damage ignores Resistance. A natural 20 deals extra damage equal to the boosted score." },
    { id: "boon-of-spell-recall", name: "Boon of Spell Recall", category: "epic", source: "SRD", arena: "full", plus: epic(MENTAL), needs: { spellcasting: true },
      text: "When you cast with a level 1–4 slot, roll 1d4: if it matches the slot's level, the slot isn't spent." },
    { id: "boon-of-the-night-spirit", name: "Boon of the Night Spirit", category: "epic", source: "SRD", plus: epic(),
      text: "In Dim Light or Darkness: a Bonus Action makes you Invisible until you take an action, a Bonus Action or a Reaction, and you have Resistance to all damage except Psychic and Radiant." },
    { id: "boon-of-truesight", name: "Boon of Truesight", category: "epic", source: "SRD", plus: epic(),
      text: "Truesight 60 feet." }
  ];

  Arena.Effects.add({
    shadowyForm: {
      name: "Shadowy Form", tone: "good",
      text: "In Dim Light or Darkness: Resistance to all damage except Psychic and Radiant.",
      resist: (c) => c._battle && Arena.Vision.lightAt(c._battle, c).level < 2
        ? ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "slashing", "thunder"] : []
    },
    mergedWithShadows: {
      name: "Merge with Shadows", tone: "good", condition: true, conditionKey: "invisible", endsOnAttack: true, endsOnActing: true,
      text: "Invisible until it takes an action, a Bonus Action or a Reaction.",
      attackerMods(ctx) { ctx.adv("attacker is Invisible"); },
      targetMods(ctx) { ctx.dis("target is Invisible"); }
    }
  });

  const text = (id, name, t) => ({ id, name, text: t });
  const featText = id => { const f = list.find(x => x.id === id); return f.text + (f.missing ? ` (Not simulated: ${f.missing})` : ""); };

  const features = [

    {
      id: "alert", name: "Alert", text: featText("alert"),
      initiativeMods(ctx) { ctx.bonus += ctx.creature.prof; ctx.notes.push(`Alert ${R().signed(ctx.creature.prof)}`); }
    },
    text("magic-initiate", "Magic Initiate", featText("magic-initiate")),
    text("savage-attacker", "Savage Attacker", featText("savage-attacker")),
    text("skilled", "Skilled", featText("skilled")),

    text("ability-score-improvement", "Ability Score Improvement", featText("ability-score-improvement")),

    {
      id: "grappler", name: "Grappler", text: featText("grappler"), fastWrestler: true,
      attackerMods(ctx) { if (ctx.target.effects.some(e => e.key === "grappled" && e.sourceId === ctx.attacker.id)) ctx.adv("Grappler"); },

      async onAttackHit(h) {
        const { battle, attacker: a, target } = h;
        if (!h.opts.isUnarmed || !h.opts.attackAction || battle.usedThisTurn(a, "punchGrab") || target.size > a.size + 1) return;
        if (target.effects.some(e => e.key === "grappled" && e.sourceId === a.id)) return;
        if (!await askYes(battle, a, "Punch and Grab", `Also try to grapple ${target.name}?`, true)) return;
        battle.oncePerTurn(a, "punchGrab");
        h.afterDamage.push(async () => {
          const dc = Arena.Actions.unarmedDc(a);
          const s = await battle.savingThrow(target, Arena.Actions.bestOf(target), dc, { label: "Grapple", by: a, against: "grappled" });
          if (!s.success && battle.addEffect(target, "grappled", { source: a, data: { dc } })) battle.log(`${target.name} is Grappled.`, { actor: a });
        });
      }
    },

    {
      id: "boon-of-combat-prowess", name: "Boon of Combat Prowess", text: featText("boon-of-combat-prowess"),
      rescueOptions(battle, c, info) {
        if (info.kind !== "attack" || c._prowessRound === battle.round) return [];
        return [{ id: "prowess", label: "Peerless Aim (hit instead)", flat: Math.max(0, info.needed - info.total), pay: () => { c._prowessRound = battle.round; } }];
      }
    },
    {
      id: "boon-of-dimensional-travel", name: "Boon of Dimensional Travel", text: featText("boon-of-dimensional-travel"),
      actions: [{
        id: "blink-steps", name: "Blink Steps", cost: "free", tags: ["feature"], target: { type: "point", range: 30 },
        text: "Teleport up to 30 feet (after the Attack or Magic action).",
        usable: (b, a) => !(a.turn.attackActionUsed || a.turn.magicActionUsed) ? "Use the Attack or Magic action first" : a.turn.used.blink ? "Already used this turn" : true,
        validPoint(b, a, p) {
          if (!b.canStandAt(a, p.x, p.y)) return "Occupied";
          if (b.distance(a, { x: p.x, y: p.y, size: 1 }) > 30) return "Out of range";
          return Arena.Geometry.lineOfSight(b.grid, a, { x: p.x, y: p.y, size: 1 }) ? true : "No line of sight";
        },
        async run(b, a, sel) { a.turn.used.blink = true; await b.teleport(a, sel.point.x, sel.point.y); }
      }]
    },
    {
      id: "boon-of-fate", name: "Boon of Fate", text: featText("boon-of-fate"),
      rescueOptions(battle, c) {
        const r = c.resources.boonOfFate;
        return r?.left > 0 ? [{ id: "fate", label: "Improve Fate (+2d4)", add: "2d4", pay: () => r.left-- }] : [];
      },

      actions: ["attackMissed", "saveFailed", "checkFailed", "attackHit", "saveSucceeded", "checkSucceeded"].map(trigger => {
        const helps = /Missed|Failed/.test(trigger);
        return {
          id: `improve-fate-${trigger}`, name: "Improve Fate", cost: "reaction", trigger, noReactionCost: true, resource: "boonOfFate", tags: ["feature"], target: { type: "none" },
          text: "Roll 2d4 and add it to, or subtract it from, a d20 Test of a creature within 60 ft (once per fight).",
          relevant(b, me, info) {
            const roller = info.creature || info.attacker;
            if (!roller || roller === me || b.distance(me, roller) > 60) return false;
            if (helps ? b.hostile(me, roller) : !b.hostile(me, roller)) return false;
            if (info.kind === "attack" && (info.d20 === 20 || info.d20 === 1)) return false;
            const gap = helps ? info.needed - info.total : info.total - info.needed + 1;
            return gap > 0 && gap <= 8;
          },
          prompt: (b, me, info) => `${(info.creature || info.attacker).name} rolled ${info.total} against ${info.needed}. Use Improve Fate (${helps ? "+" : "−"}2d4, once per fight)?`,
          aiWants: (b, me, info) => (helps ? info.needed - info.total : info.total - info.needed + 1) <= 4,
          async react(battle, me, info) {
            const r = D().roll("2d4");
            info.total += helps ? r.total : -r.total;
            battle.log(`${me.name} bends fate: ${helps ? "+" : "−"}${r.total}.`, { actor: me, detail: `now ${info.total} against ${info.needed}` });
          },
          async run() {}
        };
      })
    },
    {
      id: "boon-of-irresistible-offense", name: "Boon of Irresistible Offense", text: featText("boon-of-irresistible-offense"),
      ignoresResistance: type => ["bludgeoning", "piercing", "slashing"].includes(type),
      onAttackHit(h) {
        if (h.result.roll.value === 20 && (h.opts.isWeapon || h.opts.isUnarmed)) {
          const a = h.attacker.abilities;
          h.flatDamage.push({ value: Math.max(a.str, a.dex), type: h.opts.damageType, label: "Overwhelming Strike" });
        }
      }
    },
    {
      id: "boon-of-spell-recall", name: "Boon of Spell Recall", text: featText("boon-of-spell-recall"),
      async afterCastSpell(battle, c, action, sel) {
        if (sel.free || !sel.slotLevel || sel.slotLevel > 4) return;
        const d = D().die(4);
        if (d === sel.slotLevel) { c.spellcasting.slots[d].left++; battle.log(`${c.name}'s Spell Recall keeps the slot.`, { actor: c, detail: `d4: ${d}` }); }
      }
    },
    {
      id: "boon-of-the-night-spirit", name: "Boon of the Night Spirit", text: featText("boon-of-the-night-spirit"),

      onBattleStart(battle, c) { if (!R().hasEffect(c, "shadowyForm")) battle.addEffect(c, "shadowyForm", { source: c }); },
      actions: [{
        id: "merge-with-shadows", name: "Merge with Shadows", cost: "bonus", tags: ["feature", "buff"], target: { type: "none" },
        text: "In Dim Light or Darkness: become Invisible until you take an action, a Bonus Action or a Reaction.",
        usable: (b, a) => R().hasEffect(a, "mergedWithShadows") ? "Already merged with the shadows" : Arena.Vision.lightAt(b, a).level >= 2 ? "Needs Dim Light or Darkness" : true,
        async run(battle, actor) { battle.addEffect(actor, "mergedWithShadows", { source: actor }); battle.log(`${actor.name} merges with the shadows.`, { actor }); },
        estimate: (b, a) => b.enemiesOf(a).some(e => R().isActive(e) && b.distance(a, e) <= 60) ? 3 : 0
      }]
    },
    { id: "boon-of-truesight", name: "Boon of Truesight", senses: { truesight: 60 }, text: featText("boon-of-truesight") }
  ];
  Arena.Features.add(features);

  Arena.FeatList = list;
})();
