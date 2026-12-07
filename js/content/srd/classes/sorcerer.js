/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const K = Arena.ClassKit, R = () => Arena.Rules, D = () => Arena.Dice;
  const lvl = c => K.lvl(c, "sorcerer");
  const has = (c, id) => c.features.some(f => f.id === id);
  const cha = c => R().abilityMod(c, "cha");
  const spellDc = c => 8 + cha(c) + c.prof + (c.template.spellDcBonus || 0);
  const points = c => c.resources.sorceryPoints?.left || 0;
  const cap = s => s[0].toUpperCase() + s.slice(1);
  const TRANSMUTABLE = ["acid", "cold", "fire", "lightning", "poison", "thunder"];

  const sorcererSpell = a => a?.classId === "sorcerer" || (!a?.classId && !!a?.classes?.includes("sorcerer"));

  Arena.ResourceNames = Object.assign(Arena.ResourceNames || {}, {
    sorceryPoints: "Sorcery Points", innateSorcery: "Innate Sorcery", dragonWings: "Dragon Wings",
    dragonCompanion: "Dragon Companion (free Summon Dragon)"
  });

  const MM = {
    careful: { name: "Careful Spell", cost: 1, text: "Allies (up to your Charisma modifier) in the spell's area automatically succeed and take no damage.",
      fits: a => a.tags?.includes("save") && !!a.areaCells,
      ai: (b, c, a, sel) => (a.affected?.(b, c, sel) || []).some(t => !b.hostile(c, t) && t !== c) ? 10 : 0 },

    distant: { name: "Distant Spell", cost: 1, text: "Double the spell's range (a touch spell reaches 30 ft).", preTarget: true,
      fits: a => ["creature", "multi", "sphere", "square"].includes(a.target?.type) && (a.target.range || 0) >= 5, ai: () => 0 },
    empowered: { name: "Empowered Spell", cost: 1, text: "Reroll up to your Charisma modifier in damage dice (low ones). Can be combined with another Metamagic.", extra: true,
      fits: a => !!(a.damageExpr && (a.damageType || a.saveAbility)),
      ai: (b, c, a) => a.level >= 1 && points(c) >= 3 ? 4 : 0 },
    extended: { name: "Extended Spell", cost: 1, text: "Double the duration; Advantage on saves to keep Concentration on it.",
      fits: a => a.tags?.includes("concentration"), ai: (b, c) => points(c) >= 3 ? 3 : 0 },
    heightened: { name: "Heightened Spell", cost: 2, text: "One target has Disadvantage on its first save against the spell.",
      fits: a => a.tags?.includes("save"), ai: (b, c, a) => (a.level >= 2 || a.tags?.includes("concentration")) && points(c) >= 3 ? 8 : 0 },

    quickened: { name: "Quickened Spell", cost: 2, text: "Cast a spell that takes an action as a Bonus Action. Not if you've cast a level 1+ spell this turn, and no level 1+ spell after it.",
      fits: (a, c) => a.cost === "action" && (c.turn?.bonusLeft || 0) > 0 && !c.turn?.leveledSpellCast && !c.turn?.quickenedCast,

      ai: (b, c, a) => a.level >= 1 && points(c) >= 3 && c.actions.some(x => x.level === 0 && x.tags?.includes("spell") && x.damageType) ? 6 : 0 },
    subtle: { name: "Subtle Spell", cost: 1, text: "Cast without components: it can't be Counterspelled.",
      fits: () => true,
      ai: (b, c, a) => a.level >= 3 && b.enemiesOf(c).some(e => R().isActive(e) && b.actionsOf(e).some(x => x.trigger === "spellCast")) ? 7 : 0 },
    transmuted: { name: "Transmuted Spell", cost: 1, text: "Change the damage type (Acid, Cold, Fire, Lightning, Poison or Thunder).",
      fits: a => TRANSMUTABLE.includes(a.damageType),
      ai: (b, c, a, sel) => (sel.targets || []).some(t => b.damageMultiplier(t, a.damageType, c) < 1) ? 5 : 0 },
    twinned: { name: "Twinned Spell", cost: 1, text: "A spell that can target more creatures when upcast gets one more target.",
      fits: a => a.target?.type === "multi" && a.target.distinct && a.level > 0,
      ai: (b, c, a, sel) => extraTargets(b, c, a, sel).length ? 7 : 0 },
    seeking: { name: "Seeking Spell", cost: 1, text: "After you miss with a spell attack, reroll the d20 (you'll be asked).", fits: () => false, ai: () => 0 }
  };

  const extraTargets = (b, c, a, sel) => b.combatants.filter(t => !t.dead && !(sel.targets || []).includes(t) && Arena.Actions.isValidTarget(b, c, a, t) === true);

  Arena.Metamagic = {
    options: MM,
    name: id => MM[id]?.name || id,

    cost: list => list.includes("crystal") ? 0 : list.reduce((s, id) => s + (MM[id]?.cost || 0), 0),

    known: c => c.features.filter(f => f.metamagic).map(f => f.metamagic),

    canQuicken(battle, c, action) {
      if (!this.known(c).includes("quickened") || !MM.quickened.fits(action, c)) return false;
      const free = has(c, "arcane-apotheosis") && R().hasEffect(c, "innateSorcery") && !battle.usedThisTurn(c, "apotheosis");
      return free || points(c) >= MM.quickened.cost;
    },

    preTarget(c, action) { return this.known(c).filter(id => MM[id].preTarget && MM[id].fits(action, c) && MM[id].cost <= points(c)); },

    async choose(battle, c, action, sel) {
      if (sel.metamagic?.includes("crystal")) return;
      const known = this.known(c);

      const free = has(c, "arcane-apotheosis") && R().hasEffect(c, "innateSorcery") && !battle.usedThisTurn(c, "apotheosis");
      if (!known.length || (!points(c) && !free)) return;
      const affordable = id => MM[id].cost <= points(c) + (free ? MM[id].cost : 0);
      const fits = id => !MM[id].preTarget && MM[id].fits(action, c) && affordable(id);
      const chosen = [...(sel.metamagic || [])];

      const needQuick = action.cost === "action" && (c.turn?.actionsLeft || 0) < 1 && !chosen.includes("quickened") && battle.costOf(c, action, {}) === "action";

      const max = has(c, "sorcery-incarnate") && R().hasEffect(c, "innateSorcery") ? 2 : 1;
      for (let round = 0; round < max + 1; round++) {
        const extraOnly = chosen.filter(id => !MM[id].extra).length >= max;
        const quickOnly = needQuick && !chosen.includes("quickened");
        const opts = known.filter(id => fits(id) && !chosen.includes(id) && (!extraOnly || MM[id].extra) && (!quickOnly || id === "quickened") && this.cost([...chosen, id]) <= points(c) + (free ? 99 : 0));
        if (!opts.length) break;
        const best = opts.map(id => ({ id, v: quickOnly ? 20 : MM[id].ai(battle, c, action, sel) })).sort((x, y) => y.v - x.v)[0];
        const pick = await battle.ask(c, {
          title: "Metamagic", text: quickOnly ? `${action.name}: you've used your action, so this needs Quickened Spell. (${points(c)} Sorcery Points)`
            : `${action.name}: use Metamagic? (${points(c)} Sorcery Points${free ? "; one option is free (Arcane Apotheosis)" : ""})`,
          options: [{ id: "none", label: quickOnly ? "Don't cast it" : "No Metamagic", primary: !(best.v > 0) }, ...opts.map(id => ({ id, label: `${MM[id].name} (${MM[id].cost})`, primary: id === best.id && best.v > 0 }))],
          ai: () => (best.v > 0 ? best.id : "none")
        });
        if (pick === "none" || !MM[pick]) break;
        chosen.push(pick);
        if (pick === "transmuted") {
          const t0 = (sel.targets || [])[0];
          const types = TRANSMUTABLE.filter(t => t !== action.damageType);
          const aiType = t0 ? types.reduce((x, y) => (battle.damageMultiplier(t0, y, c) > battle.damageMultiplier(t0, x, c) ? y : x)) : types[0];
          sel.transmuteTo = await battle.ask(c, { title: "Transmuted Spell", text: "Change the damage type to:", options: types.map(t => ({ id: t, label: cap(t), primary: t === aiType })), ai: () => aiType });
        }
        if (pick === "twinned") {
          const extra = extraTargets(battle, c, action, sel);
          const hostile = action.target.who !== "ally";
          const aiPick = (hostile ? extra.filter(t => battle.hostile(c, t)).sort((x, y) => x.hp - y.hp)[0] : extra.filter(t => !battle.hostile(c, t)).sort((x, y) => battle.distance(c, x) - battle.distance(c, y))[0]) || extra[0];
          const t = battle.byId(await battle.ask(c, { title: "Twinned Spell", text: "Add which creature?", options: extra.map(x => ({ id: x.id, label: x.name, primary: x === aiPick })), ai: () => aiPick.id }));
          if (t) sel.targets = [...(sel.targets || []), t];
        }
      }
      if (!chosen.length) return;
      sel.metamagic = chosen;
      if (free) { sel.metamagicDiscount = Math.max(...chosen.map(id => MM[id].cost)); battle.oncePerTurn(c, "apotheosis"); }
    }
  };

  const mmFeature = id => ({ id: `mm-${id}`, name: `Metamagic: ${MM[id].name}`, metamagic: id, text: `${MM[id].text} (${MM[id].cost} Sorcery Point${MM[id].cost > 1 ? "s" : ""}.) ${MM[id].preTarget ? `Pick the "${MM[id].name.replace(/ Spell$/, "").toLowerCase()}" chip on a spell's button before aiming.` : "You're asked as you cast."}` });

  Arena.Features.add([
    ...Object.keys(MM).map(mmFeature),
    {
      id: "mm-seeking", name: "Metamagic: Seeking Spell", metamagic: "seeking",
      text: "After you miss with a spell attack, spend 1 Sorcery Point to reroll the d20 (you'll be asked).",
      rescueOptions(battle, c, info) {
        if (info.kind !== "attack" || !info.opts?.isSpell || points(c) < 1) return [];
        return [{ id: "seeking", label: "Seeking Spell (1 Sorcery Point: reroll)", reroll: true, pay: () => K.spend(c, "sorceryPoints") }];
      }
    },
    {
      id: "innate-sorcery", name: "Innate Sorcery",
      text: "Bonus Action (twice per Long Rest): for 1 minute, your spell save DC is 1 higher and you have Advantage on attack rolls with Sorcerer spells.",
      actions: [{
        id: "innate-sorcery", name: "Innate Sorcery", cost: "bonus", resource: "innateSorcery", tags: ["feature", "buff"], target: { type: "none" },
        text: "+1 spell save DC and Advantage on Sorcerer spell attacks for 1 minute.",
        usable: (b, a) => R().hasEffect(a, "innateSorcery") ? "Already active" : true,
        async run(battle, actor) { battle.addEffect(actor, "innateSorcery", { source: actor }); battle.log(`${actor.name} unleashes their innate sorcery.`, { actor }); },
        estimate: (b, a) => b.enemiesOf(a).some(e => R().isActive(e) && b.distance(a, e) <= 120) && (a.turn?.actionsLeft || 0) > 0 ? 4 : 0
      }]
    },
    {
      id: "font-of-magic", name: "Font of Magic",
      text: "Sorcery Points (one per sorcerer level). Bonus Action: turn points into a spell slot (2/3/5/6/7 points for levels 1–5). Free: turn a spell slot into points equal to its level.",
      actions: [
        {
          id: "create-spell-slot", name: "Create Spell Slot", cost: "bonus", tags: ["feature"], target: { type: "none" },
          text: "Spend Sorcery Points for a spell slot: level 1 costs 2, level 2 costs 3, level 3 costs 5, level 4 costs 6, level 5 costs 7.",
          usable: (b, a) => points(a) >= 2 ? true : "Not enough Sorcery Points",
          async run(battle, actor) {
            const costs = { 1: 2, 2: 3, 3: 5, 4: 6, 5: 7 };
            const ok = Object.keys(costs).map(Number).filter(l => costs[l] <= points(actor) && l <= Math.max(1, Math.ceil(lvl(actor) / 2)));
            const l = Number(await battle.ask(actor, { title: "Create Spell Slot", text: `Which level? (${points(actor)} Sorcery Points)`, options: ok.map((x, i) => ({ id: String(x), label: `Level ${x} (${costs[x]} points)`, primary: i === ok.length - 1 })), ai: () => String(ok[ok.length - 1]) }));
            K.spend(actor, "sorceryPoints", costs[l]);
            const s = actor.spellcasting.slots[l] || (actor.spellcasting.slots[l] = { max: 0, left: 0 });
            s.left++; s.max = Math.max(s.max, s.left);
            battle.log(`${actor.name} shapes raw sorcery into a level ${l} spell slot.`, { actor });
          },
          estimate: () => 0
        },
        {
          id: "convert-spell-slot", name: "Convert Spell Slot", cost: "free", tags: ["feature"], target: { type: "none" },
          text: "Expend a spell slot to gain Sorcery Points equal to its level.",
          usable: (b, a) => R().lowestSlot(a, 1) ? true : "No spell slots",
          async run(battle, actor) {
            const ls = Object.keys(actor.spellcasting.slots).map(Number).filter(l => actor.spellcasting.slots[l].left > 0);
            const l = Number(await battle.ask(actor, { title: "Convert Spell Slot", text: "Expend which slot?", options: ls.map((x, i) => ({ id: String(x), label: `Level ${x}`, primary: i === 0 })), ai: () => String(ls[0]) }));
            actor.spellcasting.slots[l].left--;
            const r = actor.resources.sorceryPoints;
            r.left += l; r.max = Math.max(r.max, r.left);
            battle.log(`${actor.name} turns a level ${l} slot into ${l} Sorcery Points.`, { actor });
          },
          estimate: () => 0
        }
      ]
    },
    K.text("metamagic", "Metamagic", "Twist your spells with the Metamagic options you know (picked under Classes). You're asked which to use as you cast; one per spell (Empowered Spell can join another)."),
    K.text("sorcerous-restoration", "Sorcerous Restoration", "Regain Sorcery Points on a Short Rest. (There are no rests between fights here.)"),
    {
      id: "sorcery-incarnate", name: "Sorcery Incarnate",
      text: "With no Innate Sorcery uses left, spend 2 Sorcery Points to use it. While it's active, you can use two Metamagic options on each spell.",
      actions: [{
        id: "innate-sorcery-points", name: "Innate Sorcery (2 Sorcery Points)", cost: "bonus", tags: ["feature", "buff"], target: { type: "none" },
        text: "Innate Sorcery for 2 Sorcery Points.",
        usable: (b, a) => R().hasEffect(a, "innateSorcery") ? "Already active" : K.has(a, "innateSorcery") ? "Use your free Innate Sorcery first" : points(a) < 2 ? "Not enough Sorcery Points" : true,
        async run(battle, actor) { K.spend(actor, "sorceryPoints", 2); battle.addEffect(actor, "innateSorcery", { source: actor }); battle.log(`${actor.name} unleashes their innate sorcery.`, { actor }); },
        estimate: (b, a) => b.enemiesOf(a).some(e => R().isActive(e) && b.distance(a, e) <= 120) && points(a) >= 6 ? 3 : 0
      }]
    },
    K.text("arcane-apotheosis", "Arcane Apotheosis", "While Innate Sorcery is active, one Metamagic option each turn costs no Sorcery Points."),

    K.text("draconic-resilience", "Draconic Resilience", "+1 hit point per sorcerer level, and without armor your AC is 10 + Dexterity + Charisma (already included)."),
    K.text("draconic-spells", "Draconic Spells", "Always-prepared spells of your draconic heritage."),
    {
      id: "elemental-affinity", name: "Elemental Affinity",
      text: "Resistance to your chosen damage type (already included), and you add your Charisma modifier to one damage roll of a spell that deals that type.",
      spellDamageBonus: (c, spell) => spell?.damageType && spell.damageType === c.template.elementalAffinity ? Math.max(0, cha(c)) : 0
    },
    {
      id: "dragon-wings", name: "Dragon Wings",
      text: "Bonus Action: sprout wings for 1 hour (Fly Speed 60 ft). Once per Long Rest, or 3 Sorcery Points.",
      actions: [{
        id: "dragon-wings", name: "Dragon Wings", cost: "bonus", tags: ["feature"], target: { type: "none" },
        text: "Fly Speed 60 ft for the rest of the fight. Uses 3 Sorcery Points once the free use is spent.",
        usable: (b, a) => R().hasEffect(a, "dragonWings") ? "Already flying" : K.has(a, "dragonWings") || points(a) >= 3 ? true : "No uses left",
        async run(battle, actor) { if (!K.spend(actor, "dragonWings")) K.spend(actor, "sorceryPoints", 3); battle.addEffect(actor, "dragonWings", { source: actor }); battle.log(`${actor.name} unfurls draconic wings!`, { actor }); },
        estimate: (b, a) => K.has(a, "dragonWings") && b.enemiesOf(a).some(e => R().isActive(e)) ? 3 : 0
      }]
    },
    K.text("dragon-companion", "Dragon Companion", "Summon Dragon without a material component, and once per Long Rest without a spell slot and without Concentration (its own button; the dragon then stays for the rest of the fight)."),

  ]);

  Arena.Effects.add({
    innateSorcery: {
      name: "Innate Sorcery", tone: "good",
      text: "Spell save DC +1 and Advantage on attack rolls with Sorcerer spells.",
      attackerMods(ctx) { if (ctx.action?.tags?.includes("spell") && sorcererSpell(ctx.action)) ctx.adv("Innate Sorcery"); }
    },
    dragonWings: { name: "Dragon Wings", tone: "good", flySpeed: 60, text: "Fly Speed 60 ft." }
  });

  const SKILLS = ["arcana", "deception", "insight", "intimidation", "persuasion", "religion"];
  const metamagicCount = l => K.byLevel(l, { 2: 2, 10: 4, 17: 6 }) || 0;
  const mod = s => Math.floor((s - 10) / 2);
  const ELEMENTS = ["acid", "cold", "fire", "lightning", "poison"];

  Arena.Classes.register({
    id: "sorcerer", name: "Sorcerer", hitDie: 6,

    startingEquipment: ["Spear, 2 Daggers, Arcane Focus (crystal), Dungeoneer's Pack, 28 GP", "50 GP"],
    primary: ["cha"], saves: ["con", "cha"], primaryText: "Charisma",
    skills: { count: 2, from: SKILLS },
    armor: [], weapons: "simple",
    multiclass: { armor: [] },
    subclassLevel: 3, asiLevels: [4, 8, 12, 16],
    spellcasting: {
      progression: "full", ability: "cha", list: "sorcerer",
      cantrips: K.column({ 1: 4, 4: 5, 10: 6 }),
      prepared: K.column({ 1: 2, 2: 4, 3: 6, 4: 7, 5: 9, 6: 10, 7: 11, 8: 12, 9: 14, 10: 15, 11: 16, 13: 17, 15: 18, 17: 19, 18: 20, 19: 21, 20: 22 })
    },
    features: {
      1: ["innate-sorcery"],
      2: ["font-of-magic", "metamagic"],
      5: ["sorcerous-restoration"],
      7: ["sorcery-incarnate"],
      20: ["arcane-apotheosis"]
    },
    choices: [{
      key: "metamagic", label: "Metamagic option", level: 2, count: l => metamagicCount(l),
      options: Object.entries(MM).map(([id, o]) => ({ id, name: `${o.name} (${o.cost})`, text: o.text, features: [`mm-${id}`] }))
    }],
    resources: l => ({ innateSorcery: 2, ...(l >= 2 ? { sorceryPoints: l } : {}) }),
    table: l => ({ "Sorcery Points": l >= 2 ? l : "—", "Metamagic": metamagicCount(l) || "—" }),
    color: "#B03A6B",

    subclasses: {
      draconic: {
        name: "Draconic Sorcery", source: "SRD",
        text: "Dragon blood: scales, elemental power and wings.",
        features: { 3: ["draconic-resilience", "draconic-spells"], 6: ["elemental-affinity"], 14: ["dragon-wings"], 18: ["dragon-companion"] },
        spells: { 3: ["alter-self", "chromatic-orb", "command", "dragon-s-breath"], 5: ["fear", "fly"], 7: ["arcane-eye", "charm-monster"], 9: ["legend-lore", "summon-dragon"] },
        choices: [{ key: "elementalAffinity", label: "Elemental Affinity damage type", level: 6, count: 1,
          options: ELEMENTS.map(t => ({ id: t, name: cap(t), text: `Resistance to ${cap(t)}; +Cha to ${cap(t)} spell damage.`, compile(ctx) { ctx.template.elementalAffinity = t; ctx.resist.push(t); } })) }],
        resources: l => ({ ...(l >= 14 ? { dragonWings: 1 } : {}), ...(l >= 18 ? { dragonCompanion: 1 } : {}) }),
        compile(ctx, e, l) {
          if (l >= 18) ctx.actions.push({ spell: "summon-dragon", castWith: { ability: "cha" }, freeResource: "dragonCompanion", slotless: true, noConcentration: true, label: "Summon Dragon (Dragon Companion)", source: "Dragon Companion", classId: "sorcerer" });
          ctx.hpBonus = (ctx.hpBonus || 0) + l;
          ctx.acOptions.push({ ac: s => 10 + mod(s.dex) + mod(s.cha), text: "Draconic Resilience 10 + Dex + Cha", shield: true });
        }
      },
    }
  });
})();
