/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const K = Arena.ClassKit, R = () => Arena.Rules, D = () => Arena.Dice;
  const lvl = c => K.lvl(c, "warlock");
  const has = (c, id) => c.features.some(f => f.id === id);
  const chaDc = c => K.dc(c, "cha");
  const chaMod = c => R().abilityMod(c, "cha");
  const W = o => Arena.Actions.weapon(o);
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  const pactSlot = c => c.spellcasting?.slots?.[c.template.pactSlotLevel] || null;
  const hasPactSlot = c => (pactSlot(c)?.left || 0) > 0;

  function payOptionLabel(c, key) {
    if (K.has(c, key)) return "";
    if (hasPactSlot(c)) return ` (spends a level ${c.template.pactSlotLevel} Pact slot)`;
    return null;
  }
  function payUse(c, key) {
    if (K.spend(c, key)) return;
    const s = pactSlot(c);
    if (s?.left > 0) s.left--;
  }

  function damagingCantrips(entry, needAttack = false) {
    const ids = [...new Set([...(entry.cantrips || []), ...(entry.choices?.tomeCantrips || [])])];
    return ids.map(id => Arena.Spells.byId[id]).filter(s => s && s.level === 0 && !s.notSimulated && s.damageType && (!needAttack || s.tags.includes("attack")));
  }
  const hasInv = (entry, id) => (entry.choices?.invocations || []).includes(id);
  const needLevel = n => ({ level }) => level >= n ? true : `needs Warlock level ${n}`;
  const needPact = (n, pact, label) => ({ level, entry }) => level < n ? `needs Warlock level ${n}` : hasInv(entry, pact) ? true : `needs ${label}`;

  const extraDamageOnHit = (expr, type, after) => async (battle, fam, target) => {
    await battle.applyDamageParts(target, [{ expr, type, label: type }], { attacker: fam });
    if (after && !target.dead) await after(battle, fam, target);
  };
  const familiar = (id, name, o) => ({ id: `familiar-${id}`, name, kind: "monster", familiar: true, size: 1, prof: 2, cr: o.cr, type: o.type, color: "#7E6BA8", ...o });
  const FAMILIARS = {
    imp: familiar("imp", "Imp", {
      cr: "1", type: "Tiny Fiend (Devil)", ac: 13, hp: 21, speed: 20, fly: 40,
      abilities: { str: 6, dex: 17, con: 13, int: 11, wis: 12, cha: 14 },
      resist: ["cold"], immune: ["fire", "poison"], conditionImmune: ["poisoned"], features: ["magic-resistance"],
      actions: [W({ name: "Sting", bonus: 5, damage: "1d6+3", type: "piercing", text: "Plus 2d6 Poison damage", onHit: extraDamageOnHit("2d6", "poison") })],
      notes: "Starts the fight Invisible; Shape-Shift into a rat, raven (Fly 60 ft) or spider."
    }),
    pseudodragon: familiar("pseudodragon", "Pseudodragon", {
      cr: "1/4", type: "Tiny Dragon", ac: 14, hp: 10, speed: 15, fly: 60, attacksPerAction: 2,
      abilities: { str: 6, dex: 15, con: 13, int: 10, wis: 12, cha: 10 }, features: ["magic-resistance"],
      actions: [W({ name: "Bite", bonus: 4, damage: "1d4+2", type: "piercing" })],
      notes: "Sting: Con save or Poisoned and asleep."
    }),
    quasit: familiar("quasit", "Quasit", {
      cr: "1", type: "Tiny Fiend (Demon)", ac: 13, hp: 25, speed: 40,
      abilities: { str: 5, dex: 17, con: 10, int: 7, wis: 10, cha: 10 },
      resist: ["cold", "fire", "lightning"], immune: ["poison"], conditionImmune: ["poisoned"], features: ["magic-resistance"],
      actions: [W({
        name: "Rend", bonus: 5, damage: "1d4+3", type: "slashing", text: "The target is Poisoned until the start of the quasit's next turn",
        onHit: async (b, fam, t) => { b.addEffect(t, "poisoned", { source: fam, ends: { id: fam.id, at: "start" } }); }
      })],
      notes: "Starts the fight Invisible; Scare once per day; Shape-Shift into a bat (Fly 40 ft), centipede or toad."
    }),
    skeleton: { ...Arena.Monsters.find(m => m.id === "skeleton"), id: "familiar-skeleton", familiar: true, color: "#7E6BA8" },
    "sphinx-of-wonder": familiar("sphinx-of-wonder", "Sphinx of Wonder", {
      cr: "1", type: "Tiny Celestial", ac: 13, hp: 24, speed: 20, fly: 40,
      abilities: { str: 6, dex: 17, con: 13, int: 15, wis: 12, cha: 11 },
      resist: ["necrotic", "psychic", "radiant"], features: ["magic-resistance"],
      actions: [W({ name: "Rend", bonus: 5, damage: "1d4+3", type: "slashing", text: "Plus 2d6 Radiant damage", onHit: extraDamageOnHit("2d6", "radiant") })],
      notes: "Burst of Ingenuity: +2 to a check or save, twice per day."
    }),
    sprite: familiar("sprite", "Sprite", {
      cr: "1/4", type: "Tiny Fey", ac: 15, hp: 10, speed: 10, fly: 40,
      abilities: { str: 3, dex: 18, con: 10, int: 14, wis: 13, cha: 11 },
      actions: [
        W({ name: "Needle Sword", bonus: 6, damage: "1d4+4", type: "piercing" }),
        W({
          name: "Enchanting Bow", bonus: 6, damage: "1", type: "piercing", range: [40, 160], text: "The target is Charmed until the start of the sprite's next turn",
          onHit: async (b, fam, t) => { b.addEffect(t, "charmed", { source: fam, ends: { id: fam.id, at: "start" } }); }
        })
      ],
      notes: "Starts the fight Invisible. Heart Sight has no arena effect."
    }),
    "venomous-snake": familiar("venomous-snake", "Venomous Snake", {
      cr: "1/8", type: "Tiny Beast", ac: 12, hp: 5, speed: 30,
      abilities: { str: 2, dex: 15, con: 11, int: 1, wis: 10, cha: 3 },
      actions: [W({ name: "Bite", bonus: 4, damage: "1d4+2", type: "piercing", text: "Plus 1d6 Poison damage", onHit: extraDamageOnHit("1d6", "poison") })]
    })
  };

  async function goInvisible(battle, fam) {
    if (R().hasEffect(fam, "invisibleSpell")) return;
    const e = battle.addEffect(fam, "invisibleSpell", { source: fam });
    if (e) battle.startConcentration(fam, "Invisibility", [{ target: fam, effect: e }]);
    battle.log(`${fam.name} turns invisible.`, { actor: fam });
  }
  const invisibilityAction = () => ({
    id: "familiar-invisibility", name: "Invisibility", cost: "action", companionFree: true, tags: ["feature", "buff"], target: { type: "none" },
    text: "Cast Invisibility on itself (Concentration): Invisible until it attacks, deals damage or casts a spell.",
    usable: (b, a) => R().hasEffect(a, "invisibleSpell") ? "Already invisible" : true,
    async run(battle, actor) { await goInvisible(battle, actor); },
    estimate: (b, a) => R().hasEffect(a, "invisibleSpell") || a.concentration ? 0 : 3
  });

  const shapeShiftAction = forms => ({
    id: "familiar-shape-shift", name: "Shape-Shift", cost: "action", companionFree: true, tags: ["feature"], target: { type: "none" },
    text: `Turn into ${Object.values(forms).filter(f => f[0] !== "true form").map(f => `a ${f[0]} (Speed ${f[1]} ft${f[2] ? `, Fly ${f[2]} ft` : ""})`).join(", ")}, or back. Only its Speeds change.`,
    async run(battle, actor) {
      actor._trueForm = actor._trueForm || { speed: actor.baseSpeed, fly: actor.baseFly, name: actor.name };
      const pick = await battle.ask(actor, {
        title: "Shape-Shift", text: "Which form?",
        options: Object.entries(forms).map(([id, f]) => ({ id, label: `${f[0]}${f[2] ? ` (Fly ${f[2]} ft)` : ` (Speed ${f[1]} ft)`}`, primary: id === "true" })),
        ai: () => Object.entries(forms).sort((x, y) => (y[1][2] || 0) - (x[1][2] || 0))[0][0]
      });
      const f = forms[pick];
      if (!f) return;
      actor.baseSpeed = f[1]; actor.baseFly = f[2] || 0;
      battle.log(`${actor.name} ${pick === "true" ? "returns to its true form" : `takes the shape of a ${f[0]}`}.`, { actor });
      battle.changed();
      await battle.resolveFalls();
    },
    estimate: () => 0
  });
  const IMP_FORMS = { true: ["true form", 20, 40], rat: ["rat", 20, 0], raven: ["raven", 20, 60], spider: ["spider", 20, 0] };
  const QUASIT_FORMS = { true: ["true form", 40, 0], bat: ["bat", 10, 40], centipede: ["centipede", 40, 0], toad: ["toad", 40, 0] };

  function familiarSave(o) {
    const a = Arena.Spells.builders.saveSpell({ level: 0, isSpell: false, ...o });

    a.casting = actor => {
      const owner = actor.companionOf && actor._battle?.byId(actor.companionOf);
      return { dc: owner && has(owner, "investment-of-the-chain-master") ? chaDc(owner) : o.dc, mod: 0, attack: 0 };
    };
    a.companionFree = true;
    const run = a.run;

    a.run = async function (battle, actor, sel) {
      if (o.damage) { const inv = actor.effects.find(e => e.key === "invisibleSpell"); if (inv) battle.removeEffect(actor, inv); }
      return run.call(this, battle, actor, sel);
    };
    if (o.extraValue) { const est = a.estimate; a.estimate = function (...x) { const v = est.apply(this, x); return v > 0 ? v + o.extraValue : v; }; }
    return a;
  }

  FAMILIARS.imp.actions.push(invisibilityAction(), shapeShiftAction(IMP_FORMS));
  FAMILIARS.imp.startsInvisible = true;
  FAMILIARS.quasit.actions.push(invisibilityAction(), shapeShiftAction(QUASIT_FORMS), familiarSave({
    id: "quasit-scare", name: "Scare", range: 20, ability: "wis", dc: 10, resource: "scare",
    condition: { key: "frightened", saveEnds: true }, conditionValue: 6,
    text: "Once per day: a creature within 20 ft makes a DC 10 Wisdom save or is Frightened (it repeats the save at the end of each of its turns)."
  }));
  FAMILIARS.quasit.resources = { scare: 1 };
  FAMILIARS.quasit.startsInvisible = true;
  FAMILIARS.sprite.actions.push(invisibilityAction());
  FAMILIARS.sprite.startsInvisible = true;
  FAMILIARS.pseudodragon.actions.push(familiarSave({
    id: "pseudodragon-sting", name: "Sting", range: 5, ability: "con", dc: 12, damage: "2d4", type: "poison", extraValue: 6,
    text: "A creature within 5 ft makes a DC 12 Constitution save or takes 2d4 Poison damage and is Poisoned for 1 hour; while Poisoned this way it's also Unconscious, until it takes damage or someone wakes it.",
    onFail: async (battle, fam, t) => {
      if (R().conditionImmune(t, "poisoned")) return;
      battle.addEffect(t, "poisoned", { source: fam });
      battle.addEffect(t, "stingSleep", { source: fam });
      battle.log(`${t.name} slumps into a poisoned sleep.`, { actor: fam });
    }
  }));
  FAMILIARS["sphinx-of-wonder"].features = [...FAMILIARS["sphinx-of-wonder"].features, "burst-of-ingenuity"];
  FAMILIARS["sphinx-of-wonder"].resources = { burst: 2 };

  Arena.Effects.add({
    shadowCloak: {
      name: "One with Shadows", tone: "good", condition: true, conditionKey: "invisible", endsOnAttack: true, endsOnActing: true, endsOnMove: true,
      text: "Invisible until it moves or takes an action, a Bonus Action or a Reaction.",
      attackerMods(ctx) { ctx.adv("attacker is Invisible"); },
      targetMods(ctx) { ctx.dis("target is Invisible"); }
    },
    stingSleep: {
      name: "Asleep (Sting)", tone: "bad", incapacitated: true, speedZero: true, endsOnDamage: true, wakeable: true, condition: true, conditionKey: "unconscious",
      text: "Unconscious while Poisoned by a pseudodragon's Sting: attacks against it have Advantage, hits within 5 feet are critical. Wakes if damaged or if a creature within 5 feet takes an action to wake it.",
      targetMods(ctx) { ctx.adv("target is Unconscious"); if (ctx.distance <= 5) ctx.autoCritWithin5 = true; },
      saveMods(ctx) { if (ctx.ability === "str" || ctx.ability === "dex") ctx.autoFail = true; }
    }
  });
  const burstOk = (b, me, who) => K.has(me, "burst") && R().canReact(me) && (who === me || (!b.hostile(me, who) && b.distance(me, who) <= 30));
  Arena.Features.add([{
    id: "burst-of-ingenuity", name: "Burst of Ingenuity",
    text: "Twice per day, as a Reaction, add 2 to an ability check or saving throw made by the sphinx or a creature within 30 feet.",
    rescueOptions(battle, c, info) {
      if ((info.kind !== "check" && info.kind !== "save") || !burstOk(battle, c, c)) return [];
      return [{ id: "burst", label: "Burst of Ingenuity (+2, its Reaction)", flat: 2, pay: () => { K.spend(c, "burst"); c.reactionAvailable = false; } }];
    },
    actions: ["saveFailed", "checkFailed"].map(trigger => ({
      id: `burst-of-ingenuity-${trigger}`, name: "Burst of Ingenuity", cost: "reaction", trigger, resource: "burst", tags: ["feature", "reaction"], target: { type: "none" },
      text: "Add 2 to an ally's failed check or save within 30 ft.",
      relevant: (b, me, info) => info.creature && info.creature !== me && burstOk(b, me, info.creature) && info.needed - info.total <= 2,
      prompt: (b, me, info) => `${info.creature.name} failed a ${info.label} by ${info.needed - info.total}. Add +2 with Burst of Ingenuity?`,
      aiWants: () => true,
      async react(battle, me, info) {
        info.total += 2;
        battle.log(`${me.name}'s Burst of Ingenuity helps ${info.creature.name} (+2).`, { actor: me });
      },
      async run() {}
    }))
  }]);

  Arena.Familiars = FAMILIARS;

  const familiarOf = (battle, c) => battle.combatants.find(o => o.companionOf === c.id && o.template.familiar && !o.dead);

  function familiarAttack(battle, fam, target) {
    const options = fam.actions.filter(a => a.weapon && a.validTarget?.(battle, fam, target) === true);
    if (!options.length) return null;
    return options.reduce((x, y) => (x.estimate(battle, fam, { targets: [target] }) >= y.estimate(battle, fam, { targets: [target] }) ? x : y));
  }

  function besideOwner(battle, c, size = 1) {
    for (let r = 1; r <= 3; r++) for (const { x, y } of Arena.Geometry.ring(c.x, c.y, r)) {
      if (battle.canStandAt({ size, id: "_" }, x, y)) return { x, y };
    }
    return null;
  }

  Object.assign(Arena.ResourceNames, {
    darkOnesLuck: "Dark One's Own Luck", hurlThroughHell: "Hurl Through Hell",
    giftOfProtectors: "Gift of the Protectors"
  });

  const text = K.text;
  Arena.Features.add([

    text("eldritch-invocations", "Eldritch Invocations", "Pieces of forbidden lore, chosen in the builder. Each one is listed as its own feature."),
    text("pact-magic", "Pact Magic", "A few spell slots, all of your highest slot level. They return on a Short Rest (one fight in the arena)."),
    text("magical-cunning", "Magical Cunning", "A 1-minute rite regains half your Pact slots once per Long Rest. (Not usable during a fight.)"),
    text("contact-patron", "Contact Patron", "Contact Other Plane, free once per Long Rest. (No combat effect.)"),
    text("mystic-arcanum", "Mystic Arcanum", "One spell each of levels 6–9, cast once per Long Rest without a slot (shown with your spells)."),
    text("eldritch-master", "Eldritch Master", "Magical Cunning regains all your Pact slots. (Not usable during a fight.)"),

    {
      id: "agonizing-blast", name: "Agonizing Blast",
      text: "Add your Charisma modifier to the damage of the chosen cantrip(s).",
      cantripDamageBonus: (c, action) => (c.template.agonizing || []).includes(action?.id) ? Math.max(0, chaMod(c)) : 0
    },
    {
      id: "eldritch-spear", name: "Eldritch Spear",
      text: "The chosen cantrip(s) gain range: 30 feet × your Warlock level.",
      spellRangeBonus: (c, spell, range) => range >= 10 && (c.template.eldritchSpear || []).includes(spell?.id) ? 30 * lvl(c) : 0
    },
    {
      id: "repelling-blast", name: "Repelling Blast",
      text: "When the chosen cantrip hits a Large or smaller creature, you can push it 10 feet away.",
      onAttackHit(h) {
        if (!h.opts.isSpell || !(h.attacker.template.repelling || []).includes(h.opts.source?.id) || h.target.size > 2) return;
        h.afterDamage.push(() => h.battle.push(h.attacker, h.target, 10));
      }
    },
    text("armor-of-shadows", "Armor of Shadows", "Cast Mage Armor on yourself at will (tick it in Equipment; no slot is spent)."),
    text("ascendant-step", "Ascendant Step", "Cast Levitate on yourself at will, without a spell slot."),
    { id: "devils-sight", name: "Devil's Sight", senses: { devilsSight: 120 }, text: "You see normally in Dim Light and Darkness, magical or not, within 120 feet." },
    {
      id: "eldritch-mind", name: "Eldritch Mind",
      text: "Advantage on Constitution saves to keep Concentration.",
      saveMods(ctx) { if (ctx.against === "concentration") ctx.adv("Eldritch Mind"); }
    },
    {
      id: "eldritch-smite", name: "Eldritch Smite",
      text: "Once per turn when your pact weapon hits, spend a Pact slot: +1d8 Force per slot level (+1d8), and knock the target Prone if it's Huge or smaller.",
      async onAttackHit(h) {
        const { battle, attacker: a, target, result } = h;
        if (!h.opts.source?.weapon?.pact || !hasPactSlot(a) || battle.usedThisTurn(a, "eldritchSmite")) return;
        const n = 1 + a.template.pactSlotLevel;
        if (!await K.askUse(battle, a, "Eldritch Smite", `Spend a level ${a.template.pactSlotLevel} Pact slot for +${n}d8 Force damage and knock ${target.name} Prone?`,
          () => result.crit || target.hp > n * 4.5 || pactSlot(a).left > 1)) return;
        battle.oncePerTurn(a, "eldritchSmite");
        pactSlot(a).left--;
        h.extraDamage.push({ expr: `${n}d8`, type: "force", label: "Eldritch Smite" });
        if (target.size <= 4) h.afterDamage.push(() => { battle.addEffect(target, "prone", { source: a }); battle.log(`${target.name} is knocked Prone.`, { actor: a }); });
      }
    },
    {
      id: "fiendish-vigor", name: "Fiendish Vigor",
      text: "Cast False Life on yourself at will, taking the maximum: 12 temporary hit points.",
      actions: [{
        id: "fiendish-vigor", name: "Fiendish Vigor (False Life)", cost: "action", tags: ["spell", "feature"], target: { type: "none" },
        text: "Gain 12 temporary hit points (False Life, maximized, no slot).",
        async run(b, a) { b.log(`${a.name} casts False Life (Fiendish Vigor).`, { actor: a }); b.giveTempHp(a, 12, "Fiendish Vigor"); },
        estimate: (b, a) => a.tempHp < 4 && b.enemiesOf(a).some(e => R().isActive(e) && b.distance(a, e) <= 40) ? 5 : 0
      }]
    },
    text("gaze-of-two-minds", "Gaze of Two Minds", "Perceive through a willing creature's senses. (No combat effect yet.)"),
    { ...text("gift-of-the-depths", "Gift of the Depths", "Swim Speed equal to your Speed (breathing isn't tracked)."), swimSpeed: c => c.baseSpeed },
    {
      id: "gift-of-the-protectors", name: "Gift of the Protectors",
      text: "Allies named in your Book of Shadows (up to your Charisma modifier, you first) drop to 1 HP instead of 0, once per Long Rest for all of them.",
      async onBattleStart(battle, c) {
        const names = [c, ...battle.alliesOf(c).filter(a => !a.companionOf)].slice(0, Math.max(1, chaMod(c)));
        for (const a of names) battle.addEffect(a, "protectorsPage", { source: c });
        battle.log(`${names.map(a => a.name).join(", ")} ${names.length === 1 ? "is" : "are"} written in ${c.name}'s Book of Shadows.`, { actor: c });
      }
    },
    {
      id: "investment-of-the-chain-master", name: "Investment of the Chain Master",
      text: "Your familiar gains 40 ft of flight (treated as walking), can be commanded to take the Attack action as a Bonus Action, deals Necrotic or Radiant instead of physical damage, and you can use your Reaction to give it Resistance to damage.",
      actions: [
        {
          id: "familiar-quick-attack", name: "Familiar: Quick Attack", cost: "bonus", tags: ["feature"],
          target: { type: "creature", who: "enemy", range: 300 },
          text: "Your familiar takes the Attack action against a creature it can reach.",
          validTarget(b, a, t) { const f = familiarOf(b, a); if (!f) return "No familiar"; return familiarAttack(b, f, t) ? true : "Out of the familiar's reach"; },
          async run(b, a, sel) {
            const f = familiarOf(b, a), t = sel.targets[0];
            b.log(`${a.name} sends ${f.name} to attack.`, { actor: a });
            for (let i = 0; i < (f.attacksPerAction || 1) && !t.dead && R().isActive(f); i++) await familiarAttack(b, f, t)?.run(b, f, { targets: [t], opportunity: true });
          },
          estimate(b, a, sel) { const f = familiarOf(b, a); const w = f && familiarAttack(b, f, sel.targets[0]); return w ? w.estimate(b, f, sel) * (f.attacksPerAction || 1) : 0; }
        },
        {
          id: "familiar-resistance", name: "Shield your familiar", cost: "reaction", trigger: "allyDamaged", tags: ["feature", "reaction"],
          text: "Reaction: your familiar has Resistance to the damage it's about to take.",
          relevant: (b, me, info) => info.target.companionOf === me.id && info.target.template.familiar && info.total >= 3,
          prompt: (b, me, info) => `${info.target.name} is about to take ${info.total} damage. Use your Reaction to halve it?`,
          aiWants: (b, me, info) => info.total >= info.target.hp / 2,
          async react(b, me, info) {

            const now = b.current() || me;
            b.addEffect(info.target, "chainWard", { source: me, ends: { id: now.id, at: "end" }, data: { types: Object.keys(info.byType) } });
            b.log(`${me.name} shields ${info.target.name} with eldritch power.`, { actor: me });
          },
          async run() {}
        }
      ]
    },
    {
      id: "lifedrinker", name: "Lifedrinker",
      text: "Once per turn when your pact weapon hits, +1d6 Necrotic, Psychic or Radiant damage, and you can spend a Hit Point Die to heal (roll + Con).",
      async onAttackHit(h) {
        const { battle, attacker: a, target } = h;
        if (!h.opts.source?.weapon?.pact || !battle.oncePerTurn(a, "lifedrinker")) return;
        const type = ["necrotic", "radiant", "psychic"].sort((x, y) => battle.damageMultiplier(target, y) - battle.damageMultiplier(target, x))[0];
        h.extraDamage.push({ expr: "1d6", type, label: "Lifedrinker" });
        if (a.hitDice?.left > 0 && a.hp < a.maxHp && await K.askUse(battle, a, "Lifedrinker", `Spend a Hit Point Die to heal? (${a.hitDice.left} left)`, () => a.maxHp - a.hp >= a.hitDice.die)) {
          a.hitDice.left--;
          const r = D().roll(`1d${a.hitDice.die}`);
          h.afterDamage.push(() => { battle.heal(a, Math.max(1, r.total + R().abilityMod(a, "con")), "Lifedrinker"); });
        }
      }
    },
    text("mask-of-many-faces", "Mask of Many Faces", "Disguise Self at will. (No combat effect.)"),
    text("master-of-myriad-forms", "Master of Myriad Forms", "Alter Self at will, without a spell slot (in the arena: its Natural Weapons)."),
    text("misty-visions", "Misty Visions", "Silent Image at will, without a spell slot."),
    {
      id: "one-with-shadows", name: "One with Shadows",
      text: "While you're in Dim Light or Darkness, a Magic action makes you Invisible until you move or take an action, a Bonus Action or a Reaction.",
      actions: [{
        id: "one-with-shadows", name: "One with Shadows", cost: "action", tags: ["feature", "buff"], target: { type: "none" },
        text: "In Dim Light or Darkness: become Invisible until you move or take an action, a Bonus Action or a Reaction.",
        usable: (b, a) => R().hasEffect(a, "shadowCloak") ? "Already hidden in shadow" : Arena.Vision.lightAt(b, a).level >= 2 ? "Needs Dim Light or Darkness" : true,
        async run(battle, actor) { battle.addEffect(actor, "shadowCloak", { source: actor }); battle.log(`${actor.name} fades into the shadows.`, { actor }); },
        estimate: () => 0
      }]
    },
    text("otherworldly-leap", "Otherworldly Leap", "Cast Jump on yourself at will, without a spell slot."),
    text("pact-of-the-blade", "Pact of the Blade", "A conjured pact weapon, or a magic weapon bonded to your pact (tick \"Pact weapon\" on it in the Items section); you're proficient with it, attack and damage with Charisma, and choose its damage type (shown as \"(pact weapon)\" in your attacks)."),
    {
      id: "pact-of-the-chain", name: "Pact of the Chain",
      text: "A familiar fights beside you (summoned before the battle). Give up one attack of your Attack action to let it attack with its Reaction.",
      async onBattleStart(battle, c) {
        const t = FAMILIARS[c.template.familiarId];
        if (!t || familiarOf(battle, c)) return;
        const spot = besideOwner(battle, c);
        if (!spot) return;
        const base = has(c, "investment-of-the-chain-master")
          ? { ...t, speed: Math.max(t.speed, 40), features: [...(t.features || []), "chain-master-damage"] }
          : t;

        const perks = Arena.Familiar?.perks(c) || { resist: [], features: [], actions: [] };
        const extra = Arena.Familiar?.bonusHp(c) || 0;
        const tmpl = { ...base, ownInitiative: true, vanishes: true, hp: base.hp + extra, resist: [...new Set([...(base.resist || []), ...perks.resist])], features: [...(base.features || []), ...perks.features], actions: [...(base.actions || []), ...perks.actions] };
        const fam = Arena.createCombatant(tmpl, { team: c.team, controller: c.controller, x: spot.x, y: spot.y });
        fam.name = `${c.name}'s ${t.name}`;
        battle.addCombatant(fam, { companionOf: c });
        battle.log(`${fam.name} appears at ${c.name}'s side.`, { actor: c });
        if (t.startsInvisible) await goInvisible(battle, fam);
      },
      actions: [{
        id: "familiar-strike", name: "Familiar Strike", cost: "attack", tags: ["feature"],
        target: { type: "creature", who: "enemy", range: 300 },
        text: "Give up one of your attacks: your familiar attacks a creature it can reach, using its Reaction.",
        usable(b, a) { const f = familiarOf(b, a); return !f ? "No familiar" : !R().canReact(f) ? "Your familiar's Reaction is used" : true; },
        validTarget(b, a, t) { const f = familiarOf(b, a); if (!f) return "No familiar"; return familiarAttack(b, f, t) ? true : "Out of the familiar's reach"; },
        async run(b, a, sel) {
          const f = familiarOf(b, a), t = sel.targets[0];
          f.reactionAvailable = false;
          b.log(`${a.name} lets ${f.name} strike.`, { actor: a });
          await familiarAttack(b, f, t)?.run(b, f, { targets: [t], opportunity: true });
        },
        estimate(b, a, sel) {
          const f = familiarOf(b, a); const w = f && R().canReact(f) && familiarAttack(b, f, sel.targets[0]);
          if (!w) return 0;

          const mine = Math.max(0, ...b.actionsOf(a).filter(x => x.weapon && x.cost === "attack" && x.validTarget(b, a, sel.targets[0]) === true).map(x => x.estimate(b, a, sel)));
          return w.estimate(b, f, sel) > mine ? w.estimate(b, f, sel) : 0;
        }
      }]
    },
    {
      id: "chain-master-damage", name: "Eldritch Familiar",
      text: "Its Bludgeoning, Piercing and Slashing damage can be Necrotic or Radiant instead (whichever hurts more).",
      onAttackHit(h) {
        if (!["bludgeoning", "piercing", "slashing"].includes(h.main.type)) return;
        const best = ["necrotic", "radiant"].sort((x, y) => h.battle.damageMultiplier(h.target, y) - h.battle.damageMultiplier(h.target, x))[0];
        if (h.battle.damageMultiplier(h.target, best) >= h.battle.damageMultiplier(h.target, h.main.type)) h.main.type = best;
      }
    },
    text("pact-of-the-tome", "Pact of the Tome", "A Book of Shadows with three cantrips and two level 1 Ritual spells from any class (chosen in the builder)."),
    text("thirsting-blade", "Thirsting Blade", "When you take the Attack action and attack with your pact weapon, you can attack twice with it."),
    text("devouring-blade", "Devouring Blade", "Thirsting Blade gives three attacks with your pact weapon."),
    text("visions-of-distant-realms", "Visions of Distant Realms", "Arcane Eye at will. (No combat effect.)"),
    text("whispers-of-the-grave", "Whispers of the Grave", "Speak with Dead at will. (No combat effect.)"),
    { id: "witch-sight", name: "Witch Sight", senses: { truesight: 30 }, text: "Truesight 30 ft: you see Invisible creatures and through any darkness within 30 feet." },
    text("lessons-of-the-first-ones", "Lessons of the First Ones", "An extra Origin feat (listed with your features)."),

    {
      id: "dark-ones-blessing", name: "Dark One's Blessing",
      text: "When you reduce an enemy to 0 HP, or an enemy within 10 ft of you drops to 0, gain Cha + Warlock level temporary hit points.",
      onCreatureDown(battle, me, target, attacker) {
        if (!R().isActive(me) || !battle.hostile(me, target) || (attacker !== me && battle.distance(me, target) > 10)) return;
        battle.giveTempHp(me, Math.max(1, chaMod(me) + lvl(me)), "Dark One's Blessing");
      }
    },
    {
      id: "dark-ones-own-luck", name: "Dark One's Own Luck",
      text: "Add 1d10 to an ability check or saving throw after seeing the roll (Charisma-modifier times per Long Rest, once per roll).",
      rescueOptions(battle, c, info) {
        return (info.kind === "save" || info.kind === "check") && K.has(c, "darkOnesLuck") ? [{ id: "dark-luck", label: `Dark One's Own Luck (+1d10, ${c.resources.darkOnesLuck.left} left)`, add: "1d10", pay: () => K.spend(c, "darkOnesLuck") }] : [];
      }
    },
    text("fiendish-resilience", "Fiendish Resilience", "Resistance to one damage type of your choice (chosen in the builder; any but Force)."),
    {
      id: "hurl-through-hell", name: "Hurl Through Hell",
      text: "Once per turn when you hit with an attack roll: the target makes a Cha save or vanishes through the Lower Planes, taking 8d10 Psychic (unless it's a Fiend) and Incapacitated until the end of your next turn. Once per Long Rest, or spend a Pact slot.",
      async onAttackHit(h) {
        const { battle, attacker: a, target } = h;
        const pay = payOptionLabel(a, "hurlThroughHell");
        if (pay === null || battle.usedThisTurn(a, "hurl") || target.dead) return;
        if (!await K.askUse(battle, a, "Hurl Through Hell", `Hurl ${target.name} through the Lower Planes${pay}?`, () => target.hp > 25 || K.has(a, "hurlThroughHell"))) return;
        battle.oncePerTurn(a, "hurl");
        payUse(a, "hurlThroughHell");
        h.afterDamage.push(async () => {
          const s = await battle.savingThrow(target, "cha", chaDc(a), { label: "Hurl Through Hell", by: a });
          if (s.success) return;
          battle.log(`${target.name} vanishes into a nightmare landscape!`, { actor: a });
          if (!/fiend/i.test(target.template.type || "")) await battle.applyDamageParts(target, [{ expr: "8d10", type: "psychic", label: "Hurl Through Hell" }], { attacker: a });
          if (!target.dead) battle.addEffect(target, "hurled", { source: a, ends: battle.untilEndOfNextTurn(a) });
        });
      }
    },

  ]);

  Arena.Effects.add({
    taunted: {
      name: "Taunted", tone: "bad", text: "Disadvantage on attacks against anyone but the Archfey warlock (Taunting Step).",
      attackerMods(ctx, e) { if (ctx.target.id !== e.sourceId) ctx.dis("Taunting Step"); }
    },
    hurled: {
      name: "Hurled Through Hell", tone: "bad", incapacitated: true, speedZero: true,
      text: "Lost in the Lower Planes: Incapacitated until the end of the warlock's next turn. (It stays on its square in the arena.)"
    },
    chainWard: {
      name: "Eldritch Ward", tone: "good", label: e => `Resists ${e.data.types.join(", ")}`,
      text: "Resistance to this damage (Investment of the Chain Master).",
      resist: (c, e) => e.data.types
    },
    protectorsPage: {
      name: "Book of Shadows", tone: "good", text: "Gift of the Protectors: drops to 1 HP instead of 0 (once, for everyone on the page).",
      async onDropToZero(battle, c, info, e) {
        const w = battle.byId(e.sourceId);
        if (!w || !K.spend(w, "giftOfProtectors") || info.overflow >= c.maxHp) return false;
        c.hp = 1;
        battle.log(`${c.name}'s name glows in the Book of Shadows: they stay standing at 1 HP!`, { actor: w });
        return true;
      }
    },
  });

  const inv = (id, name, text, extra = {}) => ({ id, name, text, features: [id], ...extra });
  const RITUALS = ["alarm", "comprehend-languages", "detect-magic", "detect-poison-and-disease", "find-familiar", "identify", "illusory-script", "purify-food-and-drink", "speak-with-animals", "floating-disk", "unseen-servant"];

  function invocationOptions(l, entry, build) {
    const list = [
      inv("armor-of-shadows", "Armor of Shadows", "Mage Armor on yourself at will.", {
        compile(ctx) {
          ctx.actions.push({ spell: "mage-armor", castWith: { ability: "cha" }, freeResource: "armorOfShadows", slotless: true, source: "Armor of Shadows", classId: "warlock" });
          ctx.resources.armorOfShadows = 99;
          (ctx.atWill = ctx.atWill || []).push("mage-armor");
        }
      }),
      inv("ascendant-step", "Ascendant Step", "Levitate on yourself at will.", {
        prereq: needLevel(5),
        compile(ctx) {
          ctx.actions.push({ spell: "levitate", castWith: { ability: "cha" }, freeResource: "ascendantStep", slotless: true, selfOnly: true, label: "Levitate (Ascendant Step)", source: "Ascendant Step", classId: "warlock" });
          ctx.resources.ascendantStep = 99;
          (ctx.atWill = ctx.atWill || []).push("levitate");
        }
      }),
      inv("devils-sight", "Devil's Sight", "See normally in any darkness, even magical, within 120 ft.", { prereq: needLevel(2) }),
      inv("devouring-blade", "Devouring Blade", "Thirsting Blade gives two extra attacks.", { prereq: needPact(12, "thirsting-blade", "Thirsting Blade"), compile(ctx) { ctx.pactAttacks = Math.max(ctx.pactAttacks || 0, 3); } }),
      inv("eldritch-mind", "Eldritch Mind", "Advantage on Concentration saves."),
      inv("eldritch-smite", "Eldritch Smite", "Spend a Pact slot when your pact weapon hits: Force damage and Prone.", { prereq: needPact(5, "pact-of-the-blade", "Pact of the Blade") }),
      inv("fiendish-vigor", "Fiendish Vigor", "False Life at will, for the maximum.", { prereq: needLevel(2) }),
      inv("gaze-of-two-minds", "Gaze of Two Minds", "Share a creature's senses (no arena effect).", { prereq: needLevel(5) }),
      inv("gift-of-the-depths", "Gift of the Depths", "A Swim Speed equal to your Speed, and water breathing.", { prereq: needLevel(5) }),
      inv("gift-of-the-protectors", "Gift of the Protectors", "Allies in your book drop to 1 HP instead of 0, once.", { prereq: needPact(9, "pact-of-the-tome", "Pact of the Tome"), compile(ctx) { ctx.addResource("giftOfProtectors", 1); } }),
      inv("investment-of-the-chain-master", "Investment of the Chain Master", "A stronger familiar you can command.", { prereq: needPact(5, "pact-of-the-chain", "Pact of the Chain") }),
      inv("lifedrinker", "Lifedrinker", "Pact weapon hits deal +1d6 and can heal you.", { prereq: needPact(9, "pact-of-the-blade", "Pact of the Blade") }),
      inv("mask-of-many-faces", "Mask of Many Faces", "Disguise Self at will (no arena effect).", { prereq: needLevel(2) }),
      inv("master-of-myriad-forms", "Master of Myriad Forms", "Alter Self at will.", {
        prereq: needLevel(5),
        compile(ctx) {
          ctx.actions.push({ spell: "alter-self", castWith: { ability: "cha" }, freeResource: "myriadForms", slotless: true, source: "Master of Myriad Forms", classId: "warlock" });
          ctx.resources.myriadForms = 99;
        }
      }),
      inv("misty-visions", "Misty Visions", "Silent Image at will.", {
        prereq: needLevel(2),
        compile(ctx) {
          ctx.actions.push({ spell: "silent-image", castWith: { ability: "cha" }, freeResource: "mistyVisions", slotless: true, label: "Silent Image (Misty Visions)", source: "Misty Visions", classId: "warlock" });
          ctx.resources.mistyVisions = 99;
          (ctx.atWill = ctx.atWill || []).push("silent-image");
        }
      }),
      inv("one-with-shadows", "One with Shadows", "Invisible in Dim Light or Darkness until you move or act.", { prereq: needLevel(5) }),
      inv("otherworldly-leap", "Otherworldly Leap", "Jump on yourself at will.", {
        prereq: needLevel(2),
        compile(ctx) {
          ctx.actions.push({ spell: "jump", castWith: { ability: "cha" }, freeResource: "otherworldlyLeap", slotless: true, selfOnly: true, label: "Jump (Otherworldly Leap)", source: "Otherworldly Leap", classId: "warlock" });
          ctx.resources.otherworldlyLeap = 99;
          (ctx.atWill = ctx.atWill || []).push("jump");
        }
      }),
      inv("pact-of-the-blade", "Pact of the Blade", "A pact weapon that attacks with Charisma.", {
        prereq: ({ entry }) => ["pact-of-the-chain", "pact-of-the-tome"].some(p => hasInv(entry, p)) ? "only one Pact" : true
      }),
      inv("pact-of-the-chain", "Pact of the Chain", "A familiar that fights beside you.", {
        prereq: ({ entry }) => ["pact-of-the-blade", "pact-of-the-tome"].some(p => hasInv(entry, p)) ? "only one Pact" : true
      }),
      inv("pact-of-the-tome", "Pact of the Tome", "Three cantrips and two rituals from any class.", {
        prereq: ({ entry }) => ["pact-of-the-blade", "pact-of-the-chain"].some(p => hasInv(entry, p)) ? "only one Pact" : true
      }),
      inv("thirsting-blade", "Thirsting Blade", "Extra Attack with your pact weapon.", { prereq: needPact(5, "pact-of-the-blade", "Pact of the Blade"), compile(ctx) { ctx.pactAttacks = Math.max(ctx.pactAttacks || 0, 2); } }),
      inv("visions-of-distant-realms", "Visions of Distant Realms", "Arcane Eye at will (no arena effect).", { prereq: needLevel(9) }),
      inv("whispers-of-the-grave", "Whispers of the Grave", "Speak with Dead at will (no arena effect).", { prereq: needLevel(7) }),
      inv("witch-sight", "Witch Sight", "Truesight 30 ft.", { prereq: needLevel(15) })
    ];

    for (const s of damagingCantrips(entry)) {
      list.push(inv(`agonizing-blast:${s.id}`, `Agonizing Blast (${s.name})`, `Add your Charisma modifier to ${s.name}'s damage.`, {
        features: ["agonizing-blast"], prereq: needLevel(2),
        compile(ctx) { (ctx.template.agonizing = ctx.template.agonizing || []).push(s.id); }
      }));
      list.push(inv(`eldritch-spear:${s.id}`, `Eldritch Spear (${s.name})`, `${s.name} gains 30 ft of range per Warlock level.`, {
        features: ["eldritch-spear"], prereq: needLevel(2),
        compile(ctx) { (ctx.template.eldritchSpear = ctx.template.eldritchSpear || []).push(s.id); }
      }));
    }
    for (const s of damagingCantrips(entry, true)) {
      list.push(inv(`repelling-blast:${s.id}`, `Repelling Blast (${s.name})`, `${s.name} pushes Large or smaller creatures 10 ft on a hit.`, {
        features: ["repelling-blast"], prereq: needLevel(2),
        compile(ctx) { (ctx.template.repelling = ctx.template.repelling || []).push(s.id); }
      }));
    }

    for (const f of Arena.FeatList.filter(x => x.category === "origin" && x.id !== "magic-initiate")) {
      list.push(inv(`lessons:${f.id}`, `Lessons of the First Ones (${f.name})`, f.text, {
        features: ["lessons-of-the-first-ones", f.id],
        prereq: ({ level, build }) => level < 2 ? "needs Warlock level 2" : [Arena.BuildRules.backgrounds[build.backgroundId]?.feat, build.humanFeat?.id].includes(f.id) && !f.repeatable ? `you already have ${f.name}` : true,
        compile(ctx) {
          f.compile?.(ctx, { id: f.id }, {
            addWeaponTraining: ctx.addWeaponTraining, featSpell() {},
            skillChoice: o => ctx.addSkillChoice({ label: `${f.name} (Lessons of the First Ones)`, ...o, key: `lessons-${f.id}${o.suffix ? "-" + o.suffix : ""}` }),
            toolChoice: o => ctx.addToolChoice({ label: `${f.name} (Lessons of the First Ones, tools)`, ...o, from: ctx.toolPool(o.from), key: `lessons-${f.id}-tools${o.suffix ? "-" + o.suffix : ""}` }),

            skillsOrTools(n) {
              const key = `lessons-${f.id}`, label = `${f.name} (Lessons of the First Ones)`;
              const tp = Math.min(n, (ctx.build.tools?.[`${key}-tools`] || []).length), sp = Math.min(n, (ctx.build.skills?.[key] || []).length);
              ctx.addSkillChoice({ label, key, count: n - tp });
              ctx.addToolChoice({ label: `${label}, tools instead of skills`, key: `${key}-tools`, count: n - sp, from: ctx.toolPool(), optional: true });
            }
          });
        }
      }));
    }
    return list;
  }

  const meleeWeapons = () => Arena.Equipment.weapons.filter(w => w.kind === "melee").map(w => ({ id: w.id, name: w.name, text: `${w.damage}${w.versatile ? "/" + w.versatile : ""} ${w.type}${w.mastery ? " · " + cap(w.mastery) : ""}` }));
  const allCantrips = () => Arena.Spells.list.filter(s => s.level === 0).sort((a, b) => a.notSimulated - b.notSimulated || a.name.localeCompare(b.name)).map(s => ({ id: s.id, name: s.name + (s.notSimulated ? " (not simulated)" : ""), text: s.text }));
  const rituals = () => RITUALS.filter(id => Arena.Spells.byId[id]).map(id => ({ id, name: Arena.Spells.get(id).name + (Arena.Spells.get(id).notSimulated ? " (not simulated)" : ""), text: Arena.Spells.get(id).text }));

  (Arena.ClassHelpers = Arena.ClassHelpers || {}).warlock = { payOptionLabel, payUse };

  Arena.Classes.register({
    id: "warlock", name: "Warlock", hitDie: 8,

    startingEquipment: ["Leather Armor, Sickle, 2 Daggers, Arcane Focus (orb), Book (occult lore), Scholar's Pack, 15 GP", "100 GP"],
    primary: ["cha"], saves: ["wis", "cha"], primaryText: "Charisma",
    skills: { count: 2, from: ["arcana", "deception", "history", "intimidation", "investigation", "nature", "religion"] },
    armor: ["light"], weapons: "simple", multiclass: { armor: ["light"] },
    subclassLevel: 3,
    spellcasting: {
      progression: "pact", ability: "cha", list: "warlock",
      cantrips: K.column({ 1: 2, 4: 3, 10: 4 }),
      prepared: K.column({ 1: 2, 2: 3, 3: 4, 4: 5, 5: 6, 6: 7, 7: 8, 8: 9, 9: 10, 11: 11, 13: 12, 15: 13, 17: 14, 19: 15 }),
      arcanum: { 6: 11, 7: 13, 8: 15, 9: 17 }
    },
    features: {
      1: ["eldritch-invocations", "pact-magic"],
      2: ["magical-cunning"],
      9: ["contact-patron"],
      11: ["mystic-arcanum"],
      20: ["eldritch-master"]
    },
    choices: [
      {
        key: "invocations", label: "Eldritch Invocations", level: 1,
        text: "Pacts are invocations too: take at most one. Agonizing Blast, Eldritch Spear and Repelling Blast are listed once per damaging cantrip you know.",
        count: l => K.byLevel(l, { 1: 1, 2: 3, 5: 5, 7: 6, 9: 7, 12: 8, 15: 9, 18: 10 }),
        options: invocationOptions
      },
      {
        key: "pactWeapon", label: "Pact weapon", level: 1,
        text: "Pact of the Blade: the melee weapon you conjure. You're proficient with it and can attack with Charisma. (To bond a magic weapon instead, tick \"Pact weapon\" on it in the Items section: it then replaces this one.)",
        count: (l, e) => hasInv(e, "pact-of-the-blade") ? 1 : 0, options: meleeWeapons
      },
      {
        key: "pactDamage", label: "Pact weapon damage", level: 1,
        count: (l, e) => hasInv(e, "pact-of-the-blade") ? 1 : 0,
        options: [
          { id: "normal", name: "Its normal type", text: "Bludgeoning, Piercing or Slashing, as the weapon." },
          { id: "necrotic", name: "Necrotic", text: "" }, { id: "psychic", name: "Psychic", text: "" }, { id: "radiant", name: "Radiant", text: "" }
        ]
      },
      {
        key: "familiar", label: "Familiar", level: 1,
        text: "Pact of the Chain: the familiar summoned before the fight.",
        count: (l, e) => hasInv(e, "pact-of-the-chain") ? 1 : 0,
        options: () => Object.entries(FAMILIARS).map(([id, t]) => ({ id, name: t.name, text: `AC ${t.ac}, ${t.hp} HP. ${t.notes || ""}` }))
      },
      {
        key: "tomeCantrips", label: "Book of Shadows cantrips", level: 1,
        text: "Pact of the Tome: three cantrips from any class. They count as Warlock spells.",
        count: (l, e) => hasInv(e, "pact-of-the-tome") ? 3 : 0, options: allCantrips
      },
      {
        key: "tomeRituals", label: "Book of Shadows rituals", level: 1,
        text: "Pact of the Tome: two level 1 Ritual spells from any class. (Rituals don't come up in a fight.)",
        count: (l, e) => hasInv(e, "pact-of-the-tome") ? 2 : 0, options: rituals
      }
    ],
    compile(ctx, e, l) {

      const blade = hasInv(e, "pact-of-the-blade");
      const bonded = blade ? (ctx.itemList || []).filter(x => x.inst.pact && (x.def.base?.kind === "weapon" || x.def.category === "Weapon")) : [];
      if (bonded.length > 1) ctx.errors.push("Pact of the Blade: only one weapon can be bonded to your pact.");
      if (!blade && (ctx.itemList || []).some(x => x.inst.pact)) ctx.errors.push("Only a Pact of the Blade warlock can bond a weapon to their pact.");
      if (bonded.length) {
        const { inst, def: idef } = bonded[0];
        const baseId = idef.base?.fixed || inst.base;
        ctx.addWeaponTraining(w => w.id === baseId);
        const dmg = e.choices?.pactDamage?.[0];
        ctx.magicWeaponMods.push((o, w) => {
          if (w.inst.uid !== inst.uid) return;
          const usual = o.ability, own = o.abilityFn;
          o.pact = true;
          o.name = `${o.name} (pact weapon)`;
          if (dmg && dmg !== "normal") o.type = dmg;
          o.abilityFn = actor => {
            const base = own ? own(actor) : usual === "finesse" ? (R().abilityMod(actor, "dex") >= R().abilityMod(actor, "str") ? "dex" : "str") : (usual || (o.range ? "dex" : "str"));
            return R().abilityMod(actor, "cha") >= R().abilityMod(actor, base) ? "cha" : base;
          };
          if (usual === "finesse") o.ability = undefined;
        });
      }
      const wid = blade && !bonded.length && e.choices?.pactWeapon?.[0];
      const def = wid && Arena.Equipment.weapon(wid);
      if (def) {
        ctx.addWeaponTraining(w => w.id === def.id);
        const dmg = e.choices?.pactDamage?.[0];
        ctx.extraWeaponActions = ctx.extraWeaponActions || [];
        ctx.extraWeaponActions.push(weaponOptions => {
          const o = weaponOptions(def, false);
          const base = o.ability;
          return Arena.Actions.weapon({
            ...o, id: "pact-weapon", name: `${def.name} (pact weapon)`, pact: true,
            type: dmg && dmg !== "normal" ? dmg : o.type,
            ability: undefined,

            abilityFn: actor => {
              const usual = base === "finesse" ? (R().abilityMod(actor, "dex") >= R().abilityMod(actor, "str") ? "dex" : "str") : base;
              return R().abilityMod(actor, "cha") >= R().abilityMod(actor, usual) ? "cha" : usual;
            }
          });
        });
      }

      if (hasInv(e, "pact-of-the-chain")) ctx.template.familiarId = e.choices?.familiar?.[0] || "imp";

      if (hasInv(e, "pact-of-the-tome")) {
        for (const id of [...(e.choices?.tomeCantrips || []), ...(e.choices?.tomeRituals || [])]) {
          if (Arena.Spells.byId[id]) ctx.spellActions.push({ spell: id, castWith: { ability: "cha" }, source: "Book of Shadows", classId: "warlock" });
        }
      }
    },
    color: "#5B3E8C",

    subclasses: {
      fiend: {
        name: "Fiend Patron", source: "SRD",
        text: "A pact with the Lower Planes: fire, endurance and terror.",
        features: { 3: ["dark-ones-blessing"], 6: ["dark-ones-own-luck"], 10: ["fiendish-resilience"], 14: ["hurl-through-hell"] },
        spells: { 3: ["burning-hands", "command", "scorching-ray", "suggestion"], 5: ["fireball", "stinking-cloud"], 7: ["fire-shield", "wall-of-fire"], 9: ["geas", "insect-plague"] },
        choices: [{
          key: "fiendishResilience", label: "Fiendish Resilience", level: 10, count: 1,
          options: ["acid", "bludgeoning", "cold", "fire", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"].map(t => ({ id: t, name: cap(t), text: `Resistance to ${t} damage.` }))
        }],
        resources: (l, ctx) => ({ ...(l >= 6 ? { darkOnesLuck: Math.max(1, ctx.mod("cha")) } : {}), ...(l >= 14 ? { hurlThroughHell: 1 } : {}) }),
        compile(ctx, e, l) { const t = e.choices?.fiendishResilience?.[0]; if (l >= 10 && t) ctx.resist.push(t); }
      },
    }
  });
})();
