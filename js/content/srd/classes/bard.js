/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const K = Arena.ClassKit, R = () => Arena.Rules, D = () => Arena.Dice;
  const lvl = c => K.lvl(c, "bard");
  const has = (c, id) => c.features.some(f => f.id === id);

  const dieFor = l => K.byLevel(l, { 1: "1d6", 5: "1d8", 10: "1d10", 15: "1d12" });
  const bardDie = c => c.template.bardDie || dieFor(lvl(c));
  const dieMax = expr => Number(String(expr).split("d")[1]) || 6;

  const sees = (b, me, c) => Arena.Vision.canSee(b, me, c);

  Arena.ResourceNames = Object.assign(Arena.ResourceNames || {}, {
    bardicInspiration: "Bardic Inspiration"
  });

  Arena.Features.add([
    {
      id: "bardic-inspiration", name: "Bardic Inspiration",
      text: "Bonus Action: give another creature within 60 ft a Bardic Inspiration die (d6; d8 at 5, d10 at 10, d12 at 15). When it fails a D20 Test, it can roll the die and add it. Charisma-modifier uses.",
      actions: [{
        id: "bardic-inspiration", name: "Bardic Inspiration", cost: "bonus", resource: "bardicInspiration", tags: ["feature"],
        target: { type: "creature", who: "ally", range: 60 },
        text: "Another creature within 60 ft gains a Bardic Inspiration die to add to a failed attack, save or check.",
        validTarget: (b, a, t, from = a) => t === a ? "Not yourself" : !R().isActive(t) ? "Down" : t.effects.some(e => e.key === "inspired") ? "Already inspired" : b.distance({ ...a, x: from.x, y: from.y }, t) <= 60 ? true : "Out of range",
        async run(battle, actor, sel) {
          const t = sel.targets[0];

          battle.addEffect(t, "inspired", { source: actor, data: { die: bardDie(actor), hooks: actor.features.filter(f => f.inspiration).map(f => f.id) } });
          battle.log(`${actor.name} inspires ${t.name} (${bardDie(actor)}).`, { actor });
          for (const f of actor.features) if (f.onGiveInspiration) await f.onGiveInspiration(battle, actor);
        },

        estimate: (b, a, sel) => b.enemiesOf(a).some(R().isActive) ? 2.5 + (sel.targets[0].attacksPerAction > 1 ? 1 : 0) : 0
      }]
    },
    { id: "jack-of-all-trades", name: "Jack of All Trades", text: "Add half your Proficiency Bonus (rounded down) to ability checks that don't already use it, Initiative included." },
    {
      id: "font-of-inspiration", name: "Font of Inspiration",
      text: "Bardic Inspiration comes back on a Short Rest, and you can spend a spell slot (no action) to regain one use.",
      actions: [{
        id: "font-of-inspiration", name: "Font of Inspiration (slot → Inspiration)", cost: "free", tags: ["feature"], target: { type: "none" },
        text: "Spend your lowest spell slot to regain one use of Bardic Inspiration.",
        usable: (b, a) => (a.resources.bardicInspiration?.left || 0) >= (a.resources.bardicInspiration?.max || 0) ? "Bardic Inspiration is full" : R().lowestSlot(a, 1) ? true : "No spell slots",
        async run(battle, actor) {
          const l = R().lowestSlot(actor, 1);
          actor.spellcasting.slots[l].left--;
          actor.resources.bardicInspiration.left++;
          battle.log(`${actor.name} turns a ${Arena.Spells.ORD[l]}-level slot into Bardic Inspiration.`, { actor });
        },
        estimate: (b, a) => a.resources.bardicInspiration?.left === 0 && R().lowestSlot(a, 1) === 1 ? 1 : 0
      }]
    },
    {
      id: "countercharm", name: "Countercharm",
      text: "Reaction: when you or a creature within 30 ft fails a save against being Charmed or Frightened, it rerolls with Advantage.",
      actions: [{
        id: "countercharm", name: "Countercharm", cost: "reaction", trigger: "saveFailed", tags: ["feature", "reaction"], target: { type: "none" },
        text: "Reroll a failed save against Charmed or Frightened, with Advantage.",
        relevant(b, me, info) {
          if (!info.against || b.hostile(me, info.creature) || b.distance(me, info.creature) > 30) return false;
          let key = info.against;
          try { key = Arena.Effects.def(info.against).conditionKey || info.against; } catch {   }
          return key === "charmed" || key === "frightened";
        },
        prompt: (b, me, info) => `${info.creature === me ? "You" : info.creature.name} failed a save against ${info.label}. Use Countercharm to reroll it with Advantage?`,
        aiWants: () => true,
        async react(battle, me, info) {
          const d = Math.max(D().die(20), D().die(20));
          info.total += d - info.d20; info.d20 = d;
          battle.log(`${me.name}'s Countercharm steadies ${info.creature.name}.`, { actor: me, detail: `new d20 (Advantage): ${d} → ${info.total}` });
        },
        async run() {}
      }]
    },
    K.text("magical-secrets", "Magical Secrets", "Your prepared spells can come from the Cleric, Druid and Wizard lists too."),
    {
      id: "superior-inspiration", name: "Superior Inspiration",
      text: "When the fight starts, you have at least two uses of Bardic Inspiration.",
      async onBattleStart(battle, c) { const r = c.resources.bardicInspiration; if (r && r.left < 2) { r.max = Math.max(r.max, 2); r.left = 2; } }
    },
    K.text("words-of-creation", "Words of Creation", "Power Word Heal and Power Word Kill are always prepared, and each can target a second creature."),

    K.text("bonus-proficiencies-lore", "Bonus Proficiencies", "Proficiency in three skills of your choice."),
    {
      id: "cutting-words", name: "Cutting Words",
      text: "Reaction, spending Bardic Inspiration: when a creature you can see within 60 ft hits with an attack, succeeds on an ability check or deals damage, roll the die and subtract it, possibly turning the success into a failure.",
      actions: [
        {
          id: "cutting-words-attack", name: "Cutting Words (attack)", cost: "reaction", trigger: "attackHit", resource: "bardicInspiration", tags: ["feature", "reaction"], target: { type: "none" },
          text: "Subtract your Bardic Inspiration die from an attack roll that hit.",
          relevant: (b, me, info) => b.hostile(me, info.attacker) && b.distance(me, info.attacker) <= 60 && sees(b, me, info.attacker) && info.total - info.needed < dieMax(bardDie(me)),
          prompt: (b, me, info) => `${info.attacker.name} hits ${info.target.name} with a ${info.total} (needed ${info.needed}). Use Cutting Words (−${bardDie(me)})?`,
          aiWants: (b, me, info) => info.total - info.needed < dieMax(bardDie(me)) / 2,
          async react(battle, me, info) {
            const r = D().roll(bardDie(me));
            info.total -= r.total;
            battle.log(`${me.name}'s Cutting Words distract ${info.attacker.name} (−${r.total}).`, { actor: me, detail: `${info.total} vs ${info.needed}` });
          },
          async run() {}
        },
        {
          id: "cutting-words-check", name: "Cutting Words (check)", cost: "reaction", trigger: "checkSucceeded", resource: "bardicInspiration", tags: ["feature", "reaction"], target: { type: "none" },
          text: "Subtract your Bardic Inspiration die from an ability check that succeeded.",
          relevant: (b, me, info) => b.hostile(me, info.creature) && b.distance(me, info.creature) <= 60 && sees(b, me, info.creature) && info.total - info.needed < dieMax(bardDie(me)),
          prompt: (b, me, info) => `${info.creature.name} succeeds on a ${info.label} with ${info.total} (DC ${info.needed}). Use Cutting Words (−${bardDie(me)})?`,
          aiWants: (b, me, info) => info.total - info.needed < dieMax(bardDie(me)) / 2,
          async react(battle, me, info) { const r = D().roll(bardDie(me)); info.total -= r.total; battle.log(`${me.name}'s Cutting Words fluster ${info.creature.name} (−${r.total}).`, { actor: me }); },
          async run() {}
        },
        {
          id: "cutting-words-damage", name: "Cutting Words (damage)", cost: "reaction", trigger: "allyDamaged", resource: "bardicInspiration", tags: ["feature", "reaction"], target: { type: "none" },
          text: "Subtract your Bardic Inspiration die from the damage an enemy deals to an ally.",
          relevant: (b, me, info) => info.attacker && b.hostile(me, info.attacker) && !b.hostile(me, info.target) && b.distance(me, info.attacker) <= 60 && sees(b, me, info.attacker),
          prompt: (b, me, info) => `${info.attacker.name} is about to hurt ${info.target.name}. Use Cutting Words to reduce the damage by ${bardDie(me)}?`,

          aiWants: (b, me, info) => Object.values(info.byType).reduce((s, v) => s + v, 0) >= info.target.hp,
          async react(battle, me, info) { const r = D().roll(bardDie(me)); info.reduce += r.total; battle.log(`${me.name}'s Cutting Words blunt the blow (−${r.total}).`, { actor: me }); },
          async run() {}
        },
        {

          id: "cutting-words-self", name: "Cutting Words (damage to you)", cost: "reaction", trigger: "incomingDamage", resource: "bardicInspiration", tags: ["feature", "reaction"], target: { type: "none" },
          text: "Subtract your Bardic Inspiration die from the damage an enemy is about to deal you.",
          relevant: (b, me, info) => info.attacker && b.hostile(me, info.attacker) && b.distance(me, info.attacker) <= 60 && sees(b, me, info.attacker),
          prompt: (b, me, info) => `${info.attacker.name} is about to deal you ${info.total ?? "some"} damage. Use Cutting Words to reduce it by ${bardDie(me)}?`,
          aiWants: (b, me, info) => (info.total ?? Object.values(info.byType).reduce((s, v) => s + v, 0)) >= me.hp,
          async react(battle, me, info) { const r = D().roll(bardDie(me)); info.reduce += r.total; battle.log(`${me.name}'s Cutting Words blunt the blow (−${r.total}).`, { actor: me }); },
          async run() {}
        }
      ]
    },
    K.text("magical-discoveries", "Magical Discoveries", "Two extra spells from the Cleric, Druid or Wizard lists, always prepared."),
    {
      id: "peerless-skill", name: "Peerless Skill",
      text: "When you fail an ability check or attack roll, you can add a Bardic Inspiration die; if you still fail, the use isn't spent.",
      rescueOptions(battle, c, info) {
        if ((info.kind !== "check" && info.kind !== "attack") || !K.has(c, "bardicInspiration")) return [];
        return [{ id: "peerless", label: `Peerless Skill (+${bardDie(c)})`, add: bardDie(c), pay: () => K.spend(c, "bardicInspiration"), refund: () => { c.resources.bardicInspiration.left++; } }];
      }
    },
  ]);

  const inspirationHooks = e => (e.data.hooks || []).map(id => Arena.Features.byId[id]?.inspiration).filter(Boolean);

  Arena.Effects.add({
    inspired: {
      name: "Bardic Inspiration", tone: "good",
      text: "Can add a Bardic Inspiration die to a failed attack roll, saving throw or ability check.",
      rescueOptions(battle, c, info, e) {
        return [{ id: "bardic", label: `Bardic Inspiration (+${e.data.die})`, add: e.data.die, pay: () => battle.removeEffect(c, e) }];
      },
      async onAttackHit(h, e) { for (const x of inspirationHooks(e)) if (x.onAttackHit) await x.onAttackHit(h, e); },
      grantsActions: (e) => inspirationHooks(e).flatMap(x => x.actions?.(e) || [])
    },
  });

  const PREPARED = K.column({ 1: 4, 2: 5, 3: 6, 4: 7, 5: 9, 6: 10, 7: 11, 8: 12, 9: 14, 10: 15, 11: 16, 13: 17, 15: 18, 17: 19, 18: 20, 19: 21, 20: 22 });

  const discoveries = l => {
    const max = Arena.BuildRules.maxSpellLevel("full", l);

    return Arena.Spells.list.filter(s => s.level >= 0 && s.level <= max && ["cleric", "druid", "wizard"].some(x => s.classes?.includes(x)))
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
      .map(s => ({ id: s.id, name: `${s.name} (${s.level ? Arena.Spells.ORD[s.level] : "cantrip"})`, text: `${(s.classes || []).filter(x => ["cleric", "druid", "wizard"].includes(x)).join(", ")}${s.notSimulated ? " · not simulated yet" : ""}`,
        compile(ctx) { ctx.spellActions.push({ spell: s.id, castWith: { ability: "cha" }, source: "Magical Discoveries", classId: "bard" }); } }));
  };

  Arena.Classes.register({
    id: "bard", name: "Bard", hitDie: 8,

    startingEquipment: ["Leather Armor, 2 Daggers, Musical Instrument (your choice), Entertainer's Pack, 19 GP", "90 GP"],
    primary: ["cha"], saves: ["dex", "cha"], primaryText: "Charisma",
    skills: { count: 3 },
    tools: { choice: { count: 3, from: ["instrument"], label: "Musical Instruments" } }, multiclassTools: { choice: { count: 1, from: ["instrument"], label: "Musical Instrument" } },
    multiclassSkills: 1,
    armor: ["light"], weapons: "simple", multiclass: { armor: ["light"] },
    subclassLevel: 3,
    spellcasting: {
      progression: "full", ability: "cha", list: "bard",
      cantrips: K.column({ 1: 2, 4: 3, 10: 4 }), prepared: PREPARED,
      extraLists: l => (l >= 10 ? ["cleric", "druid", "wizard"] : []),
      alwaysPrepared: l => (l >= 20 ? ["power-word-heal", "power-word-kill"] : [])
    },
    features: {
      1: ["bardic-inspiration"],
      2: ["expertise", "jack-of-all-trades"],
      5: ["font-of-inspiration"],
      7: ["countercharm"],
      9: ["expertise"],
      10: ["magical-secrets"],
      18: ["superior-inspiration"],
      20: ["words-of-creation"]
    },
    resources: (l, ctx) => ({ bardicInspiration: Math.max(1, ctx.mod("cha")) }),
    compile(ctx, e, l) {
      ctx.template.bardDie = dieFor(l);
      if (l >= 2) { ctx.halfProf = true; ctx.addSkillChoice({ key: "bard-expertise", label: "Expertise (Bard)", count: l >= 9 ? 4 : 2, kind: "expertise" }); }
    },
    table: l => ({ "Bardic die": dieFor(l) }),
    color: "#B0468C",

    subclasses: {
      lore: {
        name: "College of Lore", source: "SRD",
        text: "Collectors of knowledge and cutting remarks.",
        features: { 3: ["bonus-proficiencies-lore", "cutting-words"], 6: ["magical-discoveries"], 14: ["peerless-skill"] },
        choices: [{ key: "magicalDiscoveries", label: "Magical Discoveries", level: 6, count: 2, options: l => discoveries(l) }],
        compile(ctx) { ctx.addSkillChoice({ key: "lore-proficiencies", label: "Bonus Proficiencies (Lore)", count: 3 }); }
      },
    }
  });
})();
