/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const ENERGY = ["acid", "cold", "fire", "force", "lightning", "necrotic", "poison", "psychic", "radiant", "thunder"];
  const typeVariants = list => list.map(t => ({ id: t, name: cap(t), type: t }));
  const plusVariants = (label = "") => [1, 2, 3].map(n => ({ id: `+${n}`, name: `+${n}${label}`, bonus: n }));
  const isType = (c, word) => new RegExp(word, "i").test(c.template.type || "");

  const withItem = (h, id) => h.opts.source?.weapon?.item === id;
  const anyWeapon = () => true;
  const meleeWeapon = w => w.kind === "melee";
  const named = (...ids) => w => ids.includes(w.id);

  const list = [], byId = {};
  function define(def) {
    const old = byId[def.id];
    if (old) Object.assign(old, def); else { list.push(def); byId[def.id] = def; }
    return byId[def.id];
  }

  Arena.Effects.add({
    ablaze: { name: "Flaming weapon", tone: "good", text: "Its Flame Tongue is ablaze: +2d6 Fire damage on a hit." },
    bootsOfSpeed: {
      name: "Boots of Speed", tone: "good", speedBonus: c => c.baseSpeed,
      text: "Speed doubled; Opportunity Attacks against it have Disadvantage.",
      targetMods(ctx) { if (ctx.opts?.opportunity) ctx.dis("Boots of Speed"); }
    },

    displaced: { name: "Displacement", tone: "good", text: "Attacks against it have Disadvantage (Cloak of Displacement), except while its Speed is 0.", targetMods(ctx) { if (R().speed(ctx.target) > 0) ctx.dis("Cloak of Displacement"); } },
    giantStrength: {
      name: "Giant Strength", tone: "good", text: "Strength raised by a Potion of Giant Strength.",
      onRemove(battle, c, e) { if (e.data.old !== undefined) c.abilities.str = e.data.old; }
    },
    invulnerable: { name: "Invulnerable", tone: "good", text: "Resistance to all damage (Potion of Invulnerability).", resist: () => ENERGY.concat(["bludgeoning", "piercing", "slashing"]) },
    resistant: { name: "Resistance", tone: "good", text: "Resistance to a damage type (potion).", resist: (c, e) => e.data.types || [] },
    metalShell: { name: "Metal Shell", tone: "good", text: "Immunity to Bludgeoning, Piercing and Slashing damage.", immune: () => ["bludgeoning", "piercing", "slashing"] },
    enlarged: {
      name: "Enlarged", tone: "good", text: "Weapon attacks deal +1d4 damage; Advantage on Strength checks and saves.",
      onAttackHit(h) { if (h.opts.isWeapon) h.extraDamage.push({ expr: "1d4", type: h.opts.damageType, label: "Enlarged" }); },
      saveMods(ctx) { if (ctx.ability === "str") ctx.adv("Enlarged"); },
      checkMods(ctx) { if (ctx.ability === "str") ctx.adv("Enlarged"); },
      onRemove(battle, c, e) { if (e.data?.oldSize && c.size !== e.data.oldSize) battle.resize(c, e.data.oldSize); }
    },
    woundingCurse: { name: "Wounded", tone: "bad", noHealing: true, text: "Can't regain hit points (Sword of Wounding). Saves at the end of each of its turns." },
    withered: {
      name: "Withered", tone: "bad", text: "Disadvantage on Strength and Constitution checks and saves for 1 hour (Staff of Withering).",
      saveMods(ctx) { if (ctx.ability === "str" || ctx.ability === "con") ctx.dis("Staff of Withering"); },
      checkMods(ctx) { if (ctx.ability === "str" || ctx.ability === "con") ctx.dis("Staff of Withering"); }
    },
    swornEnemy: { name: "Sworn Enemy", tone: "bad", text: "The Oathbow's wielder has Advantage on ranged attacks against it, and deals +3d6 Piercing damage." },
    defenderAc: { name: "Defender", tone: "good", acBonus: (c, e) => e.data.ac || 0, text: "Part of the Defender's bonus moved to AC." },

    itemLost: {
      name: "Item lost", tone: "bad", label: e => `Lost: ${Object.values(e.data.items || {}).map(x => x.name).join(", ")}`,
      text: "An item's bonuses are gone (it was destroyed, or is out of reach for now).",
      acBonus: (c, e) => -Object.values(e.data.items || {}).reduce((s, x) => s + (x.ac || 0), 0),
      saveMods(ctx, e) { const n = Object.values(e.data.items || {}).reduce((s, x) => s + (x.saves || 0), 0); if (n) ctx.flatBonus.push({ value: -n, label: "item lost" }); },
      attackerMods(ctx, e) {
        if (!ctx.action?.tags?.includes("spell")) return;
        const n = Object.values(e.data.items || {}).reduce((s, x) => s + (x.spellAttack || 0), 0);
        if (n) ctx.flatBonus.push({ value: -n, label: "item lost" });
      }
    },
    shieldAnimated: {
      name: "Animated Shield", tone: "good", freesHand: true,
      text: "The shield hovers and protects you on its own, leaving your hands free: a Versatile weapon deals its two-handed damage.",
      onTurnStart(battle, c, e) { if (R().isIncapacitated(c)) battle.removeEffect(c, e); }
    },
    sneezing: { name: "Sneezing", tone: "bad", incapacitated: true, condition: true, conditionKey: "incapacitated", text: "Incapacitated and choking (Dust of Sneezing and Choking). Saves at the end of each of its turns." }
  });

  const ItemState = {
    off(battle, c, uid, reason, lost = null) {
      c._itemOff = { ...(c._itemOff || {}), [uid]: { reason, item: lost?.item } };
      if (lost) {
        let e = c.effects.find(x => x.key === "itemLost");
        if (!e) e = battle.addEffect(c, "itemLost", { data: { items: {} } });
        if (e) e.data.items[uid] = lost;
      }
      battle.changed?.();
    },
    on(battle, c, uid) {
      if (c._itemOff) delete c._itemOff[uid];
      const e = c.effects.find(x => x.key === "itemLost");
      if (e?.data.items[uid]) { delete e.data.items[uid]; if (!Object.keys(e.data.items).length) battle.removeEffect(c, e); }
      battle.changed?.();
    },
    isOff: (c, uid) => !!c._itemOff?.[uid],

    itemOff: (c, id) => Object.values(c._itemOff || {}).some(x => x.item === id)
  };
  Arena.ItemState = ItemState;
  const resKey = (c, name) => Object.keys(c.resources || {}).find(k => c.template.resourceNames?.[k] === name);

  async function retributiveStrike(b, a, { uid, key, per, name, lost, charges }) {
    const n = charges ?? (a.resources[key]?.left || 0);
    if (a.resources[key]) a.resources[key].left = 0;
    b.log(`${a.name} breaks the ${name}: its magic explodes in a blast of force!`, { actor: a });
    b.fx?.({ type: "burst", x: a.x, y: a.y, radius: 30, color: "force" });
    const caught = b.combatants.filter(t => t !== a && !t.dead && R().isActive(t) && b.distance(a, t) <= 30 && !R().effectDefs(t).some(x => x.def.untargetable));
    ItemState.off(b, a, uid, `The ${name} is destroyed`, lost);
    const escaped = D().die(100) <= 50;
    for (const t of caught) {
      const s = await b.savingThrow(t, "dex", 17, { label: "Retributive Strike", by: a });
      if (n > 0) await b.applyDamageParts(t, [{ expr: String(per * n), type: "force", label: "Retributive Strike" }], { attacker: a, half: s.success });
    }
    if (escaped) b.leaveBattle(a, `${a.name} is flung to another plane of existence, escaping the blast.`);
    else if (n > 0) await b.applyDamageParts(a, [{ expr: String(16 * n), type: "force", label: "Retributive Strike" }], { attacker: a });
  }

  function retributiveValue(b, a, key, per) {
    const n = a.resources[key]?.left || 0;
    if (!n || a.hp > a.maxHp / 4) return 0;
    const near = b.combatants.filter(t => t !== a && R().isActive(t) && b.distance(a, t) <= 30);
    const foes = near.filter(t => b.hostile(a, t)).reduce((s, t) => s + Math.min(t.hp, per * n * 0.75), 0);
    const friends = near.filter(t => !b.hostile(a, t)).reduce((s, t) => s + Math.min(t.hp, per * n * 0.75), 0);
    return Math.max(0, foes - friends * 1.5 - a.hp);
  }
  function retributiveAction(api, inst, { name, key, per, lost }) {
    api.action({
      id: `retributive-${inst.uid}`, name: `${name}: Retributive Strike`, cost: "action", tags: ["item"], target: { type: "none" }, itemUid: inst.uid,
      text: `Magic action: break the staff. Everyone else within 30 ft makes a DC 17 Dexterity save, taking ${per} × the charges left in Force damage (half on a success). You have a 50% chance to vanish to another plane; otherwise you take 16 × the charges.`,
      usable: (b, a) => (a.resources[key]?.left || 0) > 0 ? true : "No charges left",
      async run(b, a) { await retributiveStrike(b, a, { uid: inst.uid, key, per, name, lost }); },
      estimate: (b, a) => retributiveValue(b, a, key, per)
    });
  }

  const RULES = {

    "weapon-1-2-or-3": { arena: "full", base: { kind: "weapon", filter: anyWeapon }, variants: plusVariants(), compile(ctx, inst, api) { api.weapon({ bonus: api.variant.bonus }); } },
    "flame-tongue": {
      arena: "full", base: { kind: "weapon", filter: meleeWeapon },
      compile(ctx, inst, api) {
        api.weapon({});
        api.action({
          id: `ignite-${inst.uid}`, name: "Flame Tongue: ignite / douse", cost: "bonus", tags: ["item"], target: { type: "none" },
          text: "Toggle the flames: while ablaze, the weapon deals +2d6 Fire damage on a hit.",
          async run(b, a) { const e = a.effects.find(x => x.key === "ablaze"); if (e) { b.removeEffect(a, e); b.log(`${a.name}'s blade goes dark.`, { actor: a }); } else { b.addEffect(a, "ablaze", { source: a }); b.log(`${a.name}'s blade bursts into flame!`, { actor: a }); } },
          estimate: (b, a) => R().hasEffect(a, "ablaze") ? 0 : 6
        });
      },
      onAttackHit(h) { if (withItem(h, "flame-tongue") && R().hasEffect(h.attacker, "ablaze")) h.extraDamage.push({ expr: "2d6", type: "fire", label: "Flame Tongue" }); }
    },
    "frost-brand": {
      arena: "full", base: { kind: "weapon", filter: named("glaive", "greatsword", "longsword", "rapier", "scimitar", "shortsword") }, missing: "Putting out flames.",
      compile(ctx, inst, api) { api.weapon({ extraDamage: [{ expr: "1d6", type: "cold", label: "Frost Brand" }] }); api.resist(["fire"]); }
    },
    "sun-blade": {
      arena: "full", base: { kind: "weapon", fixed: "longsword" }, missing: "Its sunlight.",
      compile(ctx, inst, api) { api.weapon({ bonus: 2, type: "radiant", finesse: true }); },
      onAttackHit(h) { if (withItem(h, "sun-blade") && isType(h.target, "undead")) h.extraDamage.push({ expr: "1d8", type: "radiant", label: "Sun Blade" }); }
    },
    "dragon-slayer": {
      arena: "full", base: { kind: "weapon", filter: anyWeapon }, compile(ctx, inst, api) { api.weapon({ bonus: 1 }); },
      onAttackHit(h) { if (withItem(h, "dragon-slayer") && isType(h.target, "dragon")) h.extraDamage.push({ expr: "3d6", type: h.opts.damageType, label: "Dragon Slayer" }); }
    },
    "giant-slayer": {
      arena: "full", base: { kind: "weapon", filter: anyWeapon }, compile(ctx, inst, api) { api.weapon({ bonus: 1 }); },
      onAttackHit(h) {
        if (!withItem(h, "giant-slayer") || !isType(h.target, "giant")) return;
        h.extraDamage.push({ expr: "2d6", type: h.opts.damageType, label: "Giant Slayer" });
        h.afterDamage.push(async () => { const s = await h.battle.savingThrow(h.target, "str", 15, { label: "Giant Slayer", by: h.attacker }); if (!s.success) h.battle.addEffect(h.target, "prone", { source: h.attacker }); });
      }
    },
    "holy-avenger": {
      arena: "full", base: { kind: "weapon", filter: anyWeapon }, compile(ctx, inst, api) { api.weapon({ bonus: 3 }); api.feature("item-holy-avenger"); },
      onAttackHit(h) { if (withItem(h, "holy-avenger") && (isType(h.target, "fiend") || isType(h.target, "undead"))) h.extraDamage.push({ expr: "2d10", type: "radiant", label: "Holy Avenger" }); },

      allySaveMods(ctx, owner) { if (ctx.source?.tags?.includes("spell") && ctx.battle.distance(owner, ctx.creature) <= ((owner.template.classLevels?.paladin || 0) >= 17 ? 30 : 10)) ctx.adv("Holy Avenger"); }
    },
    "javelin-of-lightning": {
      arena: "full", base: { kind: "weapon", fixed: "javelin" },
      compile(ctx, inst, api) {
        api.weapon({});
        const key = api.resource(1, "Javelin of Lightning (bolt)");
        api.action(Arena.Spells.builders.saveSpell({
          id: `lightning-javelin-${inst.uid}`, name: "Javelin of Lightning: bolt", level: 0, isSpell: false, cost: "attack", resource: key,
          ability: "dex", damage: "4d6", type: "lightning", half: true, area: { shape: "line", size: 120 },
          text: "Instead of an attack roll: a 120-foot Line, Dexterity save DC 13, 4d6 Lightning damage (half on a success). Once per day."
        })).casting = () => ({ dc: 13, mod: 0, attack: 0 });
      }
    },
    "mace-of-disruption": {
      arena: "full", base: { kind: "weapon", fixed: "mace" }, missing: "Its light.",
      compile(ctx, inst, api) { api.weapon({}); },
      onAttackHit(h) {
        if (!withItem(h, "mace-of-disruption") || !(isType(h.target, "fiend") || isType(h.target, "undead"))) return;
        h.extraDamage.push({ expr: "2d6", type: "radiant", label: "Disruption" });
        h.afterDamage.push(async () => {
          if (h.target.hp > 25) return;
          const s = await h.battle.savingThrow(h.target, "wis", 15, { label: "Mace of Disruption", by: h.attacker });
          if (!s.success) h.battle.kill(h.target, `${h.target.name} is destroyed by the Mace of Disruption!`);
          else h.battle.addEffect(h.target, "frightened", { source: h.attacker, ends: h.battle.untilEndOfNextTurn(h.attacker) });
        });
      }
    },
    "mace-of-smiting": {
      arena: "full", base: { kind: "weapon", fixed: "mace" }, compile(ctx, inst, api) { api.weapon({ bonus: 1 }); },
      attackerMods(ctx) { if (ctx.action?.weapon?.item === "mace-of-smiting" && isType(ctx.target, "construct")) ctx.flatBonus.push({ value: 2, label: "vs Construct" }); },
      onAttackHit(h) {
        if (!withItem(h, "mace-of-smiting")) return;
        const construct = isType(h.target, "construct");
        if (construct) h.flatDamage.push({ value: 2, type: "bludgeoning", label: "vs Construct" });
        if (h.result.roll.value === 20) {
          h.flatDamage.push({ value: construct ? 14 : 7, type: "bludgeoning", label: "Smiting" });
          if (construct) h.afterDamage.push(() => { if (h.target.hp <= 25 && !h.target.dead) h.battle.kill(h.target, `${h.target.name} is shattered!`); });
        }
      }
    },
    "mace-of-terror": {
      arena: "partial", missing: "Fleeing: Frightened creatures just suffer the condition.", base: { kind: "weapon", fixed: "mace" },
      compile(ctx, inst, api) {
        api.weapon({});
        const key = api.resource(3, "Mace of Terror charges");
        const a = api.action(Arena.Spells.builders.saveSpell({
          id: `terror-${inst.uid}`, name: "Mace of Terror: wave of terror", level: 0, isSpell: false, resource: key,
          ability: "wis", condition: { key: "frightened", saveEnds: true }, area: { shape: "emanation", radius: 30 },
          text: "Magic action, 1 charge: each creature within 30 ft makes a DC 15 Wisdom save or is Frightened (it repeats the save each turn)."
        }));
        a.casting = () => ({ dc: 15, mod: 0, attack: 0 });
      }
    },
    "dagger-of-venom": {
      arena: "full", base: { kind: "weapon", fixed: "dagger" },
      compile(ctx, inst, api) {
        api.weapon({ bonus: 1 });
        const key = api.resource(1, "Dagger of Venom");
        api.action({
          id: `venom-${inst.uid}`, name: "Dagger of Venom: coat the blade", cost: "bonus", resource: key, tags: ["item"], target: { type: "none" },
          text: "The next hit with it: DC 15 Constitution save or 2d10 Poison damage and Poisoned. Once per day.",
          async run(b, a) { b.addEffect(a, "coated", { source: a, ends: b.oneMinute(a), data: { poison: "dagger-of-venom", item: "dagger-of-venom" } }); b.log(`${a.name}'s dagger drips with venom.`, { actor: a }); },
          estimate: (b, a) => R().hasEffect(a, "coated") ? 0 : 5
        });
      }
    },
    "vicious-weapon": {
      arena: "full", base: { kind: "weapon", filter: anyWeapon },
      compile(ctx, inst, api) { api.weapon({}); },
      onAttackHit(h) { if (withItem(h, "vicious-weapon")) h.extraDamage.push({ expr: "2d6", type: h.opts.damageType, label: "Vicious" }); }
    },
    "sword-of-sharpness": {
      arena: "partial", missing: "The object damage.", base: { kind: "weapon", filter: named("glaive", "greatsword", "longsword", "scimitar") },
      compile(ctx, inst, api) { api.weapon({}); },

      onAttackHit(h) {
        if (!withItem(h, "sword-of-sharpness") || h.result.roll.value !== 20) return;
        h.flatDamage.push({ value: 14, type: "slashing", label: "Sharpness" });
        h.afterDamage.push(async () => { h.battle.addExhaustion(h.target, 1, h.attacker); });
      }
    },
    "vorpal-sword": {
      arena: "full", base: { kind: "weapon", filter: named("glaive", "greatsword", "longsword", "scimitar") },
      compile(ctx, inst, api) { api.weapon({ bonus: 3 }); api.feature("item-vorpal-sword"); },
      ignoresResistance: (type, source) => type === "slashing" && source?.weapon?.item === "vorpal-sword",
      onAttackHit(h) {
        if (!withItem(h, "vorpal-sword") || h.result.roll.value !== 20) return;
        const t = h.target;
        const headless = /ooze|elemental/i.test(t.template.type || "") || R().immunities(t).includes("slashing");
        const lr = t.resources?.legendaryResistance;
        if (headless || lr?.left > 0) {
          if (lr?.left > 0 && !headless) { lr.left--; h.battle.log(`${t.name} spends a Legendary Resistance to keep its head.`, { actor: t }); }
          h.flatDamage.push({ value: 30, type: "slashing", label: "Vorpal" });
        } else h.afterDamage.push(() => { if (!t.dead) h.battle.kill(t, `${h.attacker.name}'s Vorpal Sword takes ${t.name}'s head!`); });
      }
    },
    "sword-of-wounding": {
      arena: "full", base: { kind: "weapon", filter: named("glaive", "greatsword", "longsword", "rapier", "scimitar", "shortsword") },
      compile(ctx, inst, api) { api.weapon({ extraDamage: [{ expr: "2d6", type: "necrotic", label: "Wounding" }] }); },
      onAttackHit(h) {
        if (!withItem(h, "sword-of-wounding")) return;
        h.afterDamage.push(async () => {
          const s = await h.battle.savingThrow(h.target, "con", 15, { label: "Sword of Wounding", by: h.attacker });
          if (!s.success) h.battle.addEffect(h.target, "woundingCurse", { source: h.attacker, data: { saveEnds: { ability: "con", dc: 15 } } });
        });
      }
    },
    "sword-of-life-stealing": {
      arena: "full", base: { kind: "weapon", filter: named("glaive", "greatsword", "longsword", "rapier", "scimitar", "shortsword") },
      compile(ctx, inst, api) { api.weapon({}); },
      onAttackHit(h) {
        if (!withItem(h, "sword-of-life-stealing") || h.result.roll.value !== 20 || isType(h.target, "construct") || isType(h.target, "undead")) return;
        h.flatDamage.push({ value: 15, type: "necrotic", label: "Life Stealing" });
        h.afterDamage.push(() => h.battle.giveTempHp(h.attacker, 15, "Sword of Life Stealing"));
      }
    },
    "scimitar-of-speed": {
      arena: "full", base: { kind: "weapon", fixed: "scimitar" },
      compile(ctx, inst, api) { api.weapon({ bonus: 2 }); api.weapon({ bonus: 2, bonusAction: true }); }
    },
    "defender": {
      arena: "partial", missing: "The split between attack and AC is chosen in the builder, not each turn.", base: { kind: "weapon", filter: meleeWeapon },
      variants: [0, 1, 2, 3].map(n => ({ id: `ac${n}`, name: `+${3 - n} weapon, +${n} AC`, ac: n })),
      compile(ctx, inst, api) { api.weapon({ bonus: 3 - api.variant.ac }); if (api.variant.ac) api.ac(api.variant.ac); }
    },
    "berserker-axe": {
      arena: "partial", missing: "The curse (berserk rage, Disadvantage with other weapons).", base: { kind: "weapon", filter: named("battleaxe", "greataxe", "halberd") },
      compile(ctx, inst, api) { api.weapon({ bonus: 1 }); ctx.hpBonus = (ctx.hpBonus || 0) + ctx.totalLevel; }
    },
    "dwarven-thrower": {
      arena: "full", base: { kind: "weapon", fixed: "warhammer" },
      compile(ctx, inst, api) { api.weapon({ bonus: 3, thrown: [20, 60] }); },
      onAttackHit(h) { if (withItem(h, "dwarven-thrower") && h.opts.mode === "ranged") h.extraDamage.push({ expr: isType(h.target, "giant") ? "2d8" : "1d8", type: "force", label: "Dwarven Thrower" }); }
    },
    "nine-lives-stealer": {
      arena: "full", base: { kind: "weapon", filter: anyWeapon },
      compile(ctx, inst, api) { api.weapon({ bonus: 2 }); api.resource(9, "Nine Lives Stealer charges"); },
      onAttackHit(h) {
        if (!withItem(h, "nine-lives-stealer") || h.result.roll.value !== 20 || h.target.hp >= 100 || isType(h.target, "construct") || isType(h.target, "undead")) return;
        const key = h.opts.source.weapon.itemKey, r = h.attacker.resources[key];
        if (!(r?.left > 0)) return;
        h.afterDamage.push(async () => {
          const s = await h.battle.savingThrow(h.target, "con", 15, { label: "Life Stealing", by: h.attacker });
          if (!s.success) { r.left--; h.battle.instantDeath(h.target, `The Nine Lives Stealer tears out ${h.target.name}'s life force!`); }
        });
      }
    },
    "luck-blade": {
      arena: "full", base: { kind: "weapon", filter: named("glaive", "greatsword", "longsword", "rapier", "scimitar", "sickle", "shortsword") },

      counts: [{ key: "wish", label: "Wish charges", min: 0, max: 3, value: 2 }],
      compile(ctx, inst, api) {
        api.weapon({ bonus: 1 }); api.saves(1); api.resource(1, "Luck Blade (luck)"); api.feature("item-luck-blade");
        const n = Math.max(0, Math.min(3, Number.isFinite(inst.counts?.wish) ? inst.counts.wish : 2));
        if (n > 0 && Arena.Spells.byId.wish) {
          const k = api.resource(1, "Luck Blade (Wish)", "wish");
          ctx.actions.push({ spell: "wish", castWith: { ability: ctx.casters[0]?.ability || "cha" }, freeResource: k, freeCost: 1, slotless: true, itemUid: inst.uid, label: `Wish (Luck Blade, ${n} charge${n > 1 ? "s" : ""} left)`, source: "Luck Blade" });
        }
      },
      rescueOptions(battle, c) {
        const key = Object.keys(c.resources).find(k => c.template.resourceNames?.[k] === "Luck Blade (luck)"); const r = key && c.resources[key];
        return r?.left > 0 && !R().isIncapacitated(c) ? [{ id: "luck-blade", label: "Luck Blade (reroll)", reroll: true, pay: () => r.left-- }] : [];
      }
    },
    "weapon-of-warning": {
      arena: "full", missing: "Waking sleepers.", base: { kind: "weapon", filter: anyWeapon },
      compile(ctx, inst, api) { api.weapon({}); api.feature("item-weapon-of-warning"); },
      allyInitiativeAdvantage: 30
    },
    "thunderous-greatclub": {
      arena: "partial", missing: "Earthquake and the object damage.", base: { kind: "weapon", fixed: "greatclub" },
      scores: () => ({ set: { str: 20 } }),
      compile(ctx, inst, api) {
        api.weapon({ extraDamage: [{ expr: "1d8", type: "thunder", label: "Thunder" }] });
        const key = api.resource(1, "Clap of Thunder");
        api.action(Arena.Spells.builders.saveSpell({
          id: `clap-${inst.uid}`, name: "Thunderous Greatclub: Clap of Thunder", level: 0, isSpell: false, resource: key,
          ability: "str", condition: { key: "prone" }, area: { shape: "cone", size: 30 },
          text: "Magic action, once per day: a 30-foot Cone, DC 15 Strength save or Prone."
        })).casting = () => ({ dc: 15, mod: 0, attack: 0 });
      }
    },
    "hammer-of-thunderbolts": {
      arena: "partial", missing: "Giant's Bane (the Strength boost and slaying giants).", base: { kind: "weapon", filter: named("maul", "warhammer") },
      compile(ctx, inst, api) { api.weapon({ bonus: 1 }); api.weapon({ bonus: 1, thrown: [20, 60], nameSuffix: "thrown, 1 charge", resource: api.resource(5, "Hammer of Thunderbolts charges"), thunderclap: true }); },
      onAttackHit(h) {
        if (!withItem(h, "hammer-of-thunderbolts") || !h.opts.source.weapon.thunderclap) return;
        h.afterDamage.push(async () => {
          for (const t of h.battle.combatants.filter(c => !c.dead && c !== h.attacker && h.battle.distance(h.target, c) <= 30)) {
            const s = await h.battle.savingThrow(t, "con", 17, { label: "Thunderclap", by: h.attacker });
            if (!s.success) h.battle.addEffect(t, "stunned", { source: h.attacker, ends: h.battle.untilEndOfNextTurn(h.attacker) });
          }
        });
      }
    },
    "energy-bow": {
      arena: "partial", missing: "Arrow of Restraint and Arrow of Transport.", base: { kind: "weapon", filter: named("longbow", "shortbow") },
      compile(ctx, inst, api) { api.weapon({ bonus: 1, type: "force" }); }
    },
    "oathbow": {
      arena: "partial", missing: "Choosing a new sworn enemy only after it dies.", base: { kind: "weapon", filter: named("longbow", "shortbow") },
      compile(ctx, inst, api) { api.weapon({ longRangeOk: true }); },
      attackerMods(ctx) { if (ctx.action?.weapon?.item === "oathbow" && ctx.target.effects.some(e => e.key === "swornEnemy" && e.sourceId === ctx.attacker.id)) ctx.adv("Sworn enemy"); },
      async onAttackHit(h) {
        if (!withItem(h, "oathbow")) return;
        const sworn = h.battle.combatants.find(c => !c.dead && c.effects.some(e => e.key === "swornEnemy" && e.sourceId === h.attacker.id));
        if (sworn === h.target) h.extraDamage.push({ expr: "3d6", type: "piercing", label: "Oathbow" });
        else if (!sworn) { h.battle.addEffect(h.target, "swornEnemy", { source: h.attacker }); h.battle.log(`${h.target.name} becomes ${h.attacker.name}'s sworn enemy.`, { actor: h.attacker }); }
      }
    },
    "ammunition-1-2-or-3": {
      arena: "partial", missing: "Ammunition counts: every shot with a bow, crossbow or sling gets the bonus.", stack: true, variants: plusVariants(),
      compile(ctx, inst, api) { ctx.weaponMods.push((o, d) => { if (d.kind === "ranged" && /bow|sling|crossbow/i.test(d.name)) { o.attackBonusExtra += api.variant.bonus; o.damageBonus = (o.damageBonus || 0) + api.variant.bonus; } }); }
    },
    "ammunition-of-slaying": {
      arena: "partial", missing: "Each piece working only once.", stack: true,
      variants: ["Aberration", "Beast", "Celestial", "Construct", "Dragon", "Elemental", "Humanoid", "Fey", "Fiend", "Giant", "Monstrosity", "Ooze", "Plant", "Undead"].map(t => ({ id: t.toLowerCase(), name: t, creature: t })),
      compile(ctx, inst, api) { ctx.template.slaying = [...(ctx.template.slaying || []), api.variant.creature]; api.feature("item-ammunition-of-slaying"); },
      onAttackHit(h) {
        const t = (h.attacker.template.slaying || []).find(x => isType(h.target, x));
        if (!t || h.opts.mode !== "ranged" || !h.opts.isWeapon) return;
        h.afterDamage.push(async () => {
          const s = await h.battle.savingThrow(h.target, "con", 17, { label: "Ammunition of Slaying", by: h.attacker });
          await h.battle.applyDamageParts(h.target, [{ expr: "6d10", type: "force", label: "Slaying" }], { attacker: h.attacker, half: s.success });
        });
      }
    },

    "armor-1-2-or-3": { arena: "full", base: { kind: "armor", filter: a => a.cat !== "shield" }, variants: plusVariants(), compile(ctx, inst, api) { api.armor({ bonus: api.variant.bonus }); } },
    "shield-1-2-or-3": { arena: "full", variants: plusVariants(), compile(ctx, inst, api) { api.shield({ bonus: api.variant.bonus }); } },
    "adamantine-armor": { arena: "full", base: { kind: "armor", filter: a => ["medium", "heavy"].includes(a.cat) && a.id !== "hide-armor" }, compile(ctx, inst, api) { api.armor({}); api.feature("item-adamantine-armor"); }, noCriticals: true },
    "mithral-armor": { arena: "full", base: { kind: "armor", filter: a => ["medium", "heavy"].includes(a.cat) && a.id !== "hide-armor" }, compile(ctx, inst, api) { api.armor({ noStr: true, noStealth: true }); } },
    "elven-chain": { arena: "full", base: { kind: "armor", filter: named("chain-mail", "chain-shirt") }, compile(ctx, inst, api) { api.armor({ bonus: 1, trained: true }); } },
    "dwarven-plate": { arena: "partial", missing: "Reducing forced movement.", base: { kind: "armor", filter: named("half-plate-armor", "plate-armor") }, compile(ctx, inst, api) { api.armor({ bonus: 2 }); } },
    "glamoured-studded-leather": { arena: "full", base: { kind: "armor", fixed: "studded-leather-armor" }, compile(ctx, inst, api) { api.armor({ bonus: 1 }); } },
    "dragon-scale-mail": {
      arena: "partial", missing: "Sensing dragons.", base: { kind: "armor", fixed: "scale-mail" },
      variants: [["black", "acid"], ["blue", "lightning"], ["brass", "fire"], ["bronze", "lightning"], ["copper", "acid"], ["gold", "fire"], ["green", "poison"], ["red", "fire"], ["silver", "cold"], ["white", "cold"]].map(([c, t]) => ({ id: c, name: `${cap(c)} (${t})`, type: t })),
      compile(ctx, inst, api) { api.armor({ bonus: 1 }); api.resist([api.variant.type]); api.feature("item-dragon-scale-mail"); },
      saveMods(ctx) { if (/breath/i.test(ctx.source?.name || "") && isType(ctx.by || { template: {} }, "dragon")) ctx.adv("Dragon Scale Mail"); }
    },
    "demon-armor": {
      arena: "partial", missing: "The curse.", base: { kind: "armor", filter: a => a.cat !== "shield" },
      compile(ctx, inst, api) { api.armor({ bonus: 1 }); ctx.unarmedOptions.push({ damage: "1d8", ability: "str", text: "Demon Armor claws", type: "slashing", attackBonusExtra: 1, damageBonus: 1 }); }
    },
    "armor-of-invulnerability": {
      arena: "full", base: { kind: "armor", fixed: "plate-armor" },
      compile(ctx, inst, api) {
        api.armor({}); api.resist(["bludgeoning", "piercing", "slashing"]);
        const key = api.resource(1, "Metal Shell");
        api.action({ id: `shell-${inst.uid}`, name: "Armor of Invulnerability: Metal Shell", cost: "action", resource: key, tags: ["item"], target: { type: "none" },
          text: "Immunity to Bludgeoning, Piercing and Slashing damage for 10 minutes. Once per day.",
          async run(b, a) { b.addEffect(a, "metalShell", { source: a }); b.log(`${a.name}'s armor turns to an unbreakable shell.`, { actor: a }); },
          estimate: (b, a) => R().hasEffect(a, "metalShell") ? 0 : b.enemiesOf(a).filter(e => R().isActive(e) && b.distance(a, e) <= 10).length * 3 });
      }
    },
    "armor-of-resistance": { arena: "full", base: { kind: "armor", filter: a => a.cat !== "shield" }, variants: typeVariants(ENERGY), compile(ctx, inst, api) { api.armor({}); api.resist([api.variant.type]); } },
    "armor-of-vulnerability": {
      arena: "full", base: { kind: "armor", filter: a => a.cat !== "shield" }, variants: typeVariants(["bludgeoning", "piercing", "slashing"]),
      compile(ctx, inst, api) { api.armor({}); api.resist([api.variant.type]); ctx.template.vuln = [...(ctx.template.vuln || []), ...["bludgeoning", "piercing", "slashing"].filter(t => t !== api.variant.type)]; }
    },
    "sentinel-shield": { arena: "full", compile(ctx, inst, api) { api.shield({}); api.feature("item-sentinel-shield"); }, initiativeMods(ctx) { ctx.advantage = true; ctx.notes.push("Sentinel Shield (Advantage)"); } },
    "arrow-catching-shield": {
      arena: "full",
      compile(ctx, inst, api) {
        api.shield({}); api.feature("item-arrow-catching-shield");
        api.action({
          id: `arrow-catch-${inst.uid}`, name: "Arrow-Catching Shield", cost: "reaction", trigger: "rangedAttackAimed", tags: ["item", "reaction"], target: { type: "none" },
          text: "Reaction when a ranged attack roll targets a creature within 5 ft of you: you become the target instead.",
          relevant: (b, c, info) => info.target === info.original && info.target !== c && !b.hostile(c, info.target) && b.hostile(c, info.attacker) && b.distance(c, info.target) <= 5,
          prompt: (b, c, info) => `${info.attacker.name} takes aim at ${info.target.name}. Step in with the Arrow-Catching Shield and take the attack yourself?`,

          aiWants: (b, c, info) => c.hp / c.maxHp > 0.5 && info.target.hp / info.target.maxHp < c.hp / c.maxHp,
          async react(b, c, info) { info.target = c; b.log(`${c.name} raises the Arrow-Catching Shield and draws the attack.`, { actor: c }); },
          async run() {}
        });
      },
      targetMods(ctx) { if (ctx.mode === "ranged" && ctx.target.shieldBonus) ctx.flatBonus.push({ value: -2, label: "Arrow-Catching Shield" }); }
    },
    "spellguard-shield": {
      arena: "full", compile(ctx, inst, api) { api.shield({}); api.feature("item-spellguard-shield"); },
      saveMods(ctx) { if (ctx.source?.tags?.includes("spell")) ctx.adv("Spellguard Shield"); },
      targetMods(ctx) { if (ctx.action?.tags?.includes("spell")) ctx.dis("Spellguard Shield"); }
    },
    "animated-shield": {
      arena: "partial", missing: "Hands are only tracked for Versatile weapons (and the warning for Two-Handed ones): animating the shield gives a Versatile weapon its two-handed damage.",
      compile(ctx, inst, api) {
        api.shield({});
        ctx.shieldAnimates = true;
        api.action({
          id: `animate-shield-${inst.uid}`, name: "Animated Shield", cost: "bonus", tags: ["item"], target: { type: "none" },
          text: "Bonus Action: the shield hovers in your space and protects you for 1 minute, leaving your hands free (a Versatile weapon deals its two-handed damage). It drops if you're Incapacitated.",
          usable: (b, a) => R().hasEffect(a, "shieldAnimated") ? "Already animated" : true,
          async run(b, a) { b.addEffect(a, "shieldAnimated", { source: a, ends: b.oneMinute(a) }); b.log(`${a.name}'s shield leaps into the air and hovers beside them.`, { actor: a }); },
          estimate: (b, a) => !R().hasEffect(a, "shieldAnimated") && a.actions.some(x => x.weapon?.versatileFree) ? 2 * (a.attacksPerAction || 1) : 0
        });
      }
    },

    "ring-of-protection": { arena: "full", compile(ctx, inst, api) { api.ac(1); api.saves(1); } },
    "ring-of-resistance": { arena: "full", variants: typeVariants(ENERGY), compile(ctx, inst, api) { api.resist([api.variant.type]); } },
    "ring-of-evasion": {
      arena: "full", compile(ctx, inst, api) { api.resource(3, "Ring of Evasion charges"); api.feature("item-ring-of-evasion"); },
      rescueOptions(battle, c, info) {
        const key = Object.keys(c.resources).find(k => c.template.resourceNames?.[k] === "Ring of Evasion charges"); const r = key && c.resources[key];
        if (info.kind !== "save" || info.ability !== "dex" || !(r?.left > 0) || !R().canReact(c)) return [];
        return [{ id: "ring-evasion", label: `Ring of Evasion (succeed, ${r.left} charges)`, succeed: true, pay: () => { r.left--; c.reactionAvailable = false; } }];
      }
    },
    "ring-of-free-action": {
      arena: "full", compile(ctx, inst, api) { api.conditionImmune(["paralyzed", "restrained"]); api.feature("item-ring-of-free-action"); },
      ignoresDifficultTerrain: true
    },
    "ring-of-invisibility": {
      arena: "full",
      compile(ctx, inst, api) {
        api.action({ id: `ring-invis-${inst.uid}`, name: "Ring of Invisibility", cost: "action", tags: ["item"], target: { type: "none" },
          text: "Become Invisible until you choose to become visible (attacking doesn't end it).",
          usable: (b, a) => R().hasEffect(a, "invisible") ? "Already invisible" : true,
          async run(b, a) { b.addEffect(a, "invisible", { source: a }); b.log(`${a.name} turns the ring and vanishes.`, { actor: a }); },
          estimate: (b, a) => R().hasEffect(a, "invisible") ? 0 : 6 });
      }
    },
    "ring-of-the-ram": {
      arena: "partial", missing: "Breaking objects.",
      compile(ctx, inst, api) {
        const key = api.resource(3, "Ring of the Ram charges");
        for (const n of [1, 2, 3]) {
          const a = api.action(Arena.Spells.builders.spellAttack({
            id: `ram-${n}-${inst.uid}`, name: `Ring of the Ram (${n} charge${n > 1 ? "s" : ""})`, level: 0, range: 60, damage: `${2 * n}d10`, type: "force", noCantripScaling: true,
            text: `Ranged attack +7 within 60 ft: ${2 * n}d10 Force damage and pushed ${5 * n} feet.`,
            onHit: async (b, actor, t) => { await b.push(actor, t, 5 * n); }
          }));
          a.tags = ["item", "attack", "ranged"]; a.resource = key; a.resourceCost = n; a.attackBonus = () => 7; a.isRam = true;
        }
      }
    },
    "ring-of-spell-turning": {
      arena: "partial", missing: "Deflecting a spell back at its caster.", compile(ctx, inst, api) { api.feature("item-ring-of-spell-turning"); },
      saveMods(ctx) { if (ctx.source?.tags?.includes("spell")) ctx.adv("Ring of Spell Turning"); }
    },
    "ring-of-shooting-stars": {
      arena: "partial", missing: "Lightning Spheres and Shooting Stars.",
      compile(ctx, inst, api) { api.resource(6, "Ring of Shooting Stars charges"); api.spell("faerie-fire", { cost: 1, dc: undefined }); }
    },

    "wand-of-magic-missiles": { arena: "full", compile(ctx, inst, api) { api.resource(7, "Wand of Magic Missiles charges"); for (const n of [1, 2, 3]) api.spell("magic-missile", { cost: n, level: n }); } },
    "wand-of-fireballs": { arena: "full", compile(ctx, inst, api) { api.resource(7, "Wand of Fireballs charges"); for (const n of [1, 2, 3]) api.spell("fireball", { cost: n, level: 2 + n, dc: 15 }); } },
    "wand-of-lightning-bolts": { arena: "full", compile(ctx, inst, api) { api.resource(7, "Wand of Lightning Bolts charges"); for (const n of [1, 2, 3]) api.spell("lightning-bolt", { cost: n, level: 2 + n, dc: 15 }); } },
    "wand-of-paralysis": {
      arena: "full",
      compile(ctx, inst, api) {
        const key = api.resource(7, "Wand of Paralysis charges");
        api.action(Arena.Spells.builders.saveSpell({
          id: `paralysis-${inst.uid}`, name: "Wand of Paralysis", level: 0, isSpell: false, resource: key, range: 60,
          ability: "con", condition: { key: "paralyzed", saveEnds: true, ends: "oneMinute" }, conditionValue: 18,
          text: "Magic action, 1 charge: a creature within 60 ft makes a DC 15 Constitution save or is Paralyzed for 1 minute (it repeats the save at the end of each of its turns)."
        })).casting = () => ({ dc: 15, mod: 0, attack: 0 });
      }
    },
    "wand-of-fear": { arena: "partial", missing: "Command is limited to flee or grovel (here it knocks Prone).", compile(ctx, inst, api) { api.resource(7, "Wand of Fear charges"); api.spell("command", { cost: 1, dc: 15 }); api.spell("fear", { cost: 3, dc: 15 }); } },
    "wand-of-binding": { arena: "full", compile(ctx, inst, api) { api.resource(7, "Wand of Binding charges"); api.spell("hold-person", { cost: 2, dc: 17 }); api.spell("hold-monster", { cost: 5, dc: 17 }); } },
    "wand-of-the-war-mage-1-2-or-3": { arena: "full", variants: plusVariants(), compile(ctx, inst, api) { api.spellBonus({ attack: api.variant.bonus }); } },
    "wand-of-web": { arena: "full", compile(ctx, inst, api) { api.resource(7, "Wand of Web charges"); api.spell("web", { cost: 1, dc: 13 }); } },

    "staff-of-fire": { arena: "full", compile(ctx, inst, api) { api.resist(["fire"]); api.resource(10, "Staff of Fire charges"); api.spell("burning-hands", { cost: 1 }); api.spell("fireball", { cost: 3 }); api.spell("wall-of-fire", { cost: 4 }); } },
    "staff-of-frost": { arena: "full", compile(ctx, inst, api) { api.resist(["cold"]); api.resource(10, "Staff of Frost charges"); api.spell("cone-of-cold", { cost: 5 }); api.spell("ice-storm", { cost: 4 }); api.spell("fog-cloud", { cost: 1 }); api.spell("wall-of-ice", { cost: 4 }); } },
    "staff-of-healing": { arena: "full", compile(ctx, inst, api) { api.resource(10, "Staff of Healing charges"); for (const n of [1, 2, 3, 4]) api.spell("cure-wounds", { cost: n, level: n }); api.spell("lesser-restoration", { cost: 2 }); api.spell("mass-cure-wounds", { cost: 5 }); } },
    "staff-of-power": {
      arena: "partial", missing: "Rolling a d20 when the last charge is spent.",
      compile(ctx, inst, api) {
        api.weapon({ bonus: 2, fixedBase: "quarterstaff" }); api.ac(2); api.saves(2); api.spellBonus({ attack: 2 });
        const key = api.resource(20, "Staff of Power charges");
        api.spell("cone-of-cold", { cost: 5 }); api.spell("fireball", { cost: 5, level: 5 }); api.spell("globe-of-invulnerability", { cost: 6 }); api.spell("hold-monster", { cost: 5 }); api.spell("lightning-bolt", { cost: 5, level: 5 });
        api.spell("magic-missile", { cost: 1 }); api.spell("ray-of-enfeeblement", { cost: 1 });
        api.spell("levitate", { cost: 2 }); api.spell("wall-of-force", { cost: 5 });
        retributiveAction(api, inst, { name: "Staff of Power", key, per: 4, lost: { name: "Staff of Power", item: "staff-of-power", ac: 2, saves: 2, spellAttack: 2 } });
      }
    },
    "staff-of-striking": {
      arena: "full",
      compile(ctx, inst, api) { api.weapon({ bonus: 3, fixedBase: "quarterstaff" }); api.resource(10, "Staff of Striking charges"); },
      async onAttackHit(h) {
        if (!withItem(h, "staff-of-striking") || h.opts.mode !== "melee") return;
        const key = h.opts.source.weapon.itemKey, r = h.attacker.resources[key];
        if (!(r?.left > 0)) return;
        const max = Math.min(3, r.left);
        const n = Number(await h.battle.ask(h.attacker, { title: "Staff of Striking", text: `Spend charges for extra Force damage? (${r.left} left)`,
          options: [...Array.from({ length: max }, (_, i) => ({ id: String(i + 1), label: `${i + 1} charge${i ? "s" : ""}: +${i + 1}d6`, primary: i === 0 })), { id: "0", label: "None" }],
          ai: () => (h.result.crit || h.target.hp > 15) && r.left > 3 ? "1" : "0" }));
        if (n > 0) { r.left -= n; h.extraDamage.push({ expr: `${n}d6`, type: "force", label: "Staff of Striking" }); }
      }
    },
    "staff-of-thunder-and-lightning": {
      arena: "full",
      compile(ctx, inst, api) {
        api.weapon({ bonus: 2, fixedBase: "quarterstaff" });
        api.resource(1, "Staff: Lightning"); api.resource(1, "Staff: Thunder", "thunder"); api.resource(1, "Staff: Thunder and Lightning", "both");
        const strike = api.action(Arena.Spells.builders.saveSpell({
          id: `lightning-strike-${inst.uid}`, name: "Staff: Lightning Strike", level: 0, isSpell: false, resource: api.resource(1, "Staff: Lightning Strike", "strike"),
          ability: "dex", damage: "9d6", type: "lightning", half: true, area: { shape: "line", size: 120 },
          text: "Magic action, once a day: a bolt of lightning in a 120-foot Line, 5 feet wide. Each creature in it makes a DC 17 Dexterity save: 9d6 Lightning damage, half on a success."
        }));
        strike.casting = () => ({ dc: 17, mod: 0, attack: 0 }); strike.itemUid = inst.uid;
        const clap = api.action(Arena.Spells.builders.saveSpell({
          id: `thunderclap-${inst.uid}`, name: "Staff: Thunderclap", level: 0, isSpell: false, resource: api.resource(1, "Staff: Thunderclap", "clap"),
          ability: "con", damage: "2d6", type: "thunder", half: true, who: "any", area: { shape: "emanation", radius: 60 }, condition: { key: "deafened" },
          text: "Magic action, once a day: every other creature within 60 ft makes a DC 17 Constitution save: 2d6 Thunder damage and Deafened for 1 minute on a failure, half damage only on a success."
        }));
        clap.casting = () => ({ dc: 17, mod: 0, attack: 0 }); clap.itemUid = inst.uid;
      },
      async onAttackHit(h) {
        if (!withItem(h, "staff-of-thunder-and-lightning") || h.opts.mode !== "melee") return;
        const a = h.attacker, res = name => a.resources[resKey(a, name)];
        const L = res("Staff: Lightning"), T = res("Staff: Thunder"), B = res("Staff: Thunder and Lightning");
        let lightning = false, thunder = false;

        if (B?.left > 0 && a.turn?.bonusLeft > 0 && h.battle.current?.() === a
          && await Arena.ClassKit.askUse(h.battle, a, "Staff: Thunder and Lightning", "Bonus Action: Lightning (+2d6) and Thunder (DC 17 Con save or Stunned) together, without spending their daily uses?", () => h.target.hp > 30 && !(L?.left > 0 && T?.left > 0))) {
          B.left--; a.turn.bonusLeft--; lightning = thunder = true;
        }
        if (!lightning && L?.left > 0 && await Arena.ClassKit.askUse(h.battle, a, "Staff: Lightning", "Add 2d6 Lightning damage (once per day)?", () => h.result.crit || h.target.hp > 20)) { L.left--; lightning = true; }
        if (!thunder && T?.left > 0 && await Arena.ClassKit.askUse(h.battle, a, "Staff: Thunder", "Thunder: the target makes a DC 17 Con save or is Stunned (once per day)?", () => h.target.hp > 30)) { T.left--; thunder = true; }
        if (lightning) h.extraDamage.push({ expr: "2d6", type: "lightning", label: "Lightning" });
        if (thunder) h.afterDamage.push(async () => { const s = await h.battle.savingThrow(h.target, "con", 17, { label: "Thunder", by: a }); if (!s.success) h.battle.addEffect(h.target, "stunned", { source: a, ends: h.battle.untilEndOfNextTurn(a) }); });
      }
    },
    "staff-of-withering": {
      arena: "full",
      compile(ctx, inst, api) { api.weapon({ fixedBase: "quarterstaff" }); api.resource(3, "Staff of Withering charges"); },
      async onAttackHit(h) {
        if (!withItem(h, "staff-of-withering")) return;
        const r = h.attacker.resources[h.opts.source.weapon.itemKey];
        if (!(r?.left > 0) || !await Arena.ClassKit.askUse(h.battle, h.attacker, "Staff of Withering", `Spend a charge for +2d10 Necrotic? (${r.left} left)`, () => h.target.hp > 12)) return;
        r.left--;
        h.extraDamage.push({ expr: "2d10", type: "necrotic", label: "Withering" });
        h.afterDamage.push(async () => { const s = await h.battle.savingThrow(h.target, "con", 15, { label: "Withering", by: h.attacker }); if (!s.success) h.battle.addEffect(h.target, "withered", { source: h.attacker }); });
      }
    },
    "staff-of-swarming-insects": { arena: "partial", missing: "Insect Cloud.", compile(ctx, inst, api) { api.resource(10, "Staff of Swarming Insects charges"); api.spell("giant-insect", { cost: 4 }); api.spell("insect-plague", { cost: 5 }); } },
    "staff-of-the-magi": {
      arena: "partial", missing: "Detect Magic (not simulated), the d20 roll when the last charge is spent, and absorbing a spell cast without components (it can't be noticed).",
      compile(ctx, inst, api) {
        api.weapon({ bonus: 2, fixedBase: "quarterstaff" }); api.spellBonus({ attack: 2 }); api.feature("item-staff-of-the-magi");
        const key = api.resource(50, "Staff of the Magi charges");
        for (const [id, cost, level] of [["arcane-lock", 0], ["conjure-elemental", 7], ["dispel-magic", 3], ["enlarge-reduce", 0], ["fireball", 7, 7], ["flaming-sphere", 2], ["ice-storm", 4],
          ["invisibility", 2], ["knock", 2], ["light", 0], ["lightning-bolt", 7, 7], ["mage-hand", 0], ["passwall", 5], ["plane-shift", 7], ["protection-from-evil-and-good", 0],
          ["telekinesis", 5], ["wall-of-fire", 4], ["web", 2]]) api.spell(id, { cost, level });
        const lost = { name: "Staff of the Magi", item: "staff-of-the-magi", spellAttack: 2 };
        retributiveAction(api, inst, { name: "Staff of the Magi", key, per: 6, lost });

        api.action({
          id: `magi-absorb-${inst.uid}`, name: "Staff of the Magi: Spell Absorption", cost: "reaction", trigger: "spellCast", tags: ["item", "reaction"], target: { type: "none" }, itemUid: inst.uid,
          text: "Reaction when another creature casts a spell that targets only you: the staff cancels it and gains charges equal to its level. Going above 50 charges sets off its Retributive Strike.",
          relevant(b, c, info) {
            const sp = info.spell, t = info.sel?.targets || [];
            if (sp.areaCells || sp.area || ["point", "self", "none", "square"].includes(sp.target?.type)) return false;
            return t.length === 1 && t[0] === c && info.caster !== c;
          },
          prompt: (b, c, info) => `${info.caster.name} casts ${info.spell.name} at ${c.name}. Absorb it with the Staff of the Magi?${(c.resources[key]?.left || 0) + (info.slotLevel || 0) > 50 ? " (The staff would go above 50 charges and explode!)" : ""}`,
          aiWants: (b, c, info) => b.hostile(c, info.caster) && (c.resources[key]?.left || 0) + (info.slotLevel || 0) <= 50,
          async react(b, c, info) {
            info.absorbed = true;
            const r = c.resources[key], total = (r?.left || 0) + (info.slotLevel || 0);
            b.log(`${c.name}'s Staff of the Magi drinks in the ${info.spell.name}${info.slotLevel ? ` (+${info.slotLevel} charge${info.slotLevel > 1 ? "s" : ""})` : ""}.`, { actor: c });
            if (total > 50) { b.log(`The staff can't hold that much magic!`, { actor: c }); await retributiveStrike(b, c, { uid: inst.uid, key, per: 6, name: "Staff of the Magi", lost, charges: total }); return; }
            if (r) r.left = total;
          },
          async run() {}
        });
      },
      saveMods(ctx) { if (ctx.source?.tags?.includes("spell") && !Object.values(ctx.creature?._itemOff || {}).some(x => x.item === "staff-of-the-magi")) ctx.adv("Staff of the Magi"); }
    },
    "rod-of-alertness": { arena: "partial", missing: "Its spells and Protective Aura.", compile(ctx, inst, api) { api.feature("item-rod-of-alertness"); }, initiativeMods(ctx) { ctx.advantage = true; ctx.notes.push("Rod of Alertness (Advantage)"); } },
    "rod-of-lordly-might": { arena: "partial", missing: "The six buttons and the other properties.", compile(ctx, inst, api) { api.weapon({ bonus: 3, fixedBase: "mace" }); } },

    "amulet-of-health": { arena: "full", scores: () => ({ set: { con: 19 } }) },
    "gauntlets-of-ogre-power": { arena: "full", scores: () => ({ set: { str: 19 } }) },
    "headband-of-intellect": { arena: "full", scores: () => ({ set: { int: 19 } }) },
    "belt-of-giant-strength": {
      arena: "full", variants: [["hill", 21], ["frost", 23], ["stone", 23], ["fire", 25], ["cloud", 27], ["storm", 29]].map(([g, s]) => ({ id: g, name: `${cap(g)} giant (Str ${s})`, score: s })),
      scores: inst => ({ set: { str: (byId["belt-of-giant-strength"].variants.find(v => v.id === inst.variant) || { score: 21 }).score } })
    },
    "manual-of-bodily-health": { arena: "full", scores: () => ({ raise: { con: 2 }, max: 30 }), missing: "Read before the fight; it just raises the score." },
    "manual-of-gainful-exercise": { arena: "full", scores: () => ({ raise: { str: 2 }, max: 30 }) },
    "manual-of-quickness-of-action": { arena: "full", scores: () => ({ raise: { dex: 2 }, max: 30 }) },
    "tome-of-clear-thought": { arena: "full", scores: () => ({ raise: { int: 2 }, max: 30 }) },
    "tome-of-leadership-and-influence": { arena: "full", scores: () => ({ raise: { cha: 2 }, max: 30 }) },
    "tome-of-understanding": { arena: "full", scores: () => ({ raise: { wis: 2 }, max: 30 }) },
    "ioun-stone": {
      arena: "partial", missing: "Absorption, Awareness's Perception, Regeneration, Reserve and Sustenance.",
      variants: [["agility", "dex"], ["fortitude", "con"], ["insight", "wis"], ["intellect", "int"], ["leadership", "cha"], ["strength", "str"]].map(([v, a]) => ({ id: v, name: `${cap(v)} (+2 ${a.toUpperCase()})`, ability: a }))
        .concat([{ id: "protection", name: "Protection (+1 AC)" }, { id: "mastery", name: "Mastery (+1 Proficiency Bonus)" }, { id: "awareness", name: "Awareness (Advantage on Initiative)" }]),
      scores: inst => { const v = byId["ioun-stone"].variants.find(x => x.id === inst.variant); return v?.ability ? { raise: { [v.ability]: 2 }, max: 20 } : null; },
      compile(ctx, inst, api) {
        if (inst.variant === "protection") api.ac(1);
        if (inst.variant === "mastery") ctx.profBonus = (ctx.profBonus || 0) + 1;
        if (inst.variant === "awareness") api.feature("item-rod-of-alertness");
      }
    },
    "bracers-of-defense": { arena: "full", compile(ctx, inst, api) { api.ac(2, { noArmor: true, noShield: true }); } },
    "bracers-of-archery": {
      arena: "full",
      compile(ctx, inst, api) {
        api.weaponTraining(w => ["longbow", "shortbow"].includes(w.id));
        ctx.weaponMods.push((o, d) => { if (["longbow", "shortbow"].includes(d.id)) o.damageBonus = (o.damageBonus || 0) + 2; });
      }
    },
    "cloak-of-protection": { arena: "full", compile(ctx, inst, api) { api.ac(1); api.saves(1); } },
    "cloak-of-displacement": {
      arena: "full", compile(ctx, inst, api) { api.feature("item-cloak-of-displacement"); },

      onTurnStart(battle, c) { if (!R().hasEffect(c, "displaced") && R().speed(c) > 0) battle.addEffect(c, "displaced", { source: c }); },
      onBattleStart(battle, c) { battle.addEffect(c, "displaced", { source: c }); },
      reduceIncoming(battle, c, info) { if (info.total > 0 || Object.values(info.byType).some(v => v > 0)) { const e = c.effects.find(x => x.key === "displaced"); if (e) battle.removeEffect(c, e); } }
    },
    "brooch-of-shielding": { arena: "full", compile(ctx, inst, api) { api.resist(["force"]); api.feature("item-brooch-of-shielding"); }, reduceIncoming(battle, c, info) { if (info.source?.id === "magic-missile") { info.byType = {}; battle.log(`${c.name}'s brooch absorbs the Magic Missile.`, { actor: c }); } } },
    "boots-of-speed": {
      arena: "full",
      compile(ctx, inst, api) {
        api.action({ id: `boots-${inst.uid}`, name: "Boots of Speed", cost: "bonus", tags: ["item"], target: { type: "none" },
          text: "Click your heels: double Speed, and Opportunity Attacks against you have Disadvantage (click again to stop).",
          async run(b, a) { const e = a.effects.find(x => x.key === "bootsOfSpeed"); if (e) b.removeEffect(a, e); else { b.addEffect(a, "bootsOfSpeed", { source: a }); b.log(`${a.name}'s boots hum with speed.`, { actor: a }); } },
          estimate: (b, a) => R().hasEffect(a, "bootsOfSpeed") ? 0 : 3 });
      }
    },
    "periapt-of-wound-closure": {
      arena: "full", compile(ctx, inst, api) { api.feature("item-periapt-of-wound-closure"); ctx.template.doubleHitDice = true; },
      rescueOptions(battle, c, info) { return info.kind === "save" && info.ability === "death" && info.d20 <= 9 ? [{ id: "periapt", label: "Periapt of Wound Closure (make it a 10)", setD20: 10 }] : []; }
    },
    "periapt-of-proof-against-poison": { arena: "full", compile(ctx, inst, api) { api.immune(["poison"]); api.conditionImmune(["poisoned"]); } },
    "mantle-of-spell-resistance": { arena: "full", compile(ctx, inst, api) { api.feature("magic-resistance"); } },
    "stone-of-good-luck-luckstone": { arena: "full", compile(ctx, inst, api) { api.saves(1); ctx.template.checkBonus = (ctx.template.checkBonus || 0) + 1; } },
    "scarab-of-protection": {
      arena: "full", compile(ctx, inst, api) { api.ac(1); api.feature("magic-resistance"); api.resource(12, "Scarab of Protection charges"); api.feature("item-scarab-of-protection"); },
      rescueOptions(battle, c, info) {
        const key = Object.keys(c.resources).find(k => c.template.resourceNames?.[k] === "Scarab of Protection charges"); const r = key && c.resources[key];

        const spell = info.source?.tags?.includes("spell") ? info.source : Arena.Spells.byId[battle.spellContext()?.id];
        const fromUndead = (info.by && isType(info.by, "undead")) || spell?.school === "Necromancy";
        if (info.kind !== "save" || !(r?.left > 0) || !R().canReact(c) || !fromUndead) return [];
        return [{ id: "scarab", label: `Scarab of Protection (succeed, ${r.left} charges)`, succeed: true, pay: () => { r.left--; c.reactionAvailable = false; } }];
      }
    },
    "robe-of-the-archmagi": { arena: "full", compile(ctx, inst, api) { ctx.acOptions.push({ ac: s => 15 + Math.floor((s.dex - 10) / 2), text: "Robe of the Archmagi 15 + Dex", shield: true }); api.feature("magic-resistance"); api.spellBonus({ attack: 2, dc: 2 }); } },
    "gloves-of-missile-snaring": {
      arena: "full",
      compile(ctx, inst, api) {
        api.action({ id: `snare-${inst.uid}`, name: "Gloves of Missile Snaring", cost: "reaction", trigger: "incomingDamage", tags: ["item", "reaction"], target: { type: "none" },
          text: "Reaction when hit by a ranged or thrown weapon: reduce the damage by 1d10 + Dexterity modifier.",
          relevant: (b, c, info) => info.fromAttack && info.isWeapon && info.attackMode === "ranged",
          prompt: (b, c, info) => `A missile hits you for ${info.total}. Snare it (reduce by 1d10 + Dex)?`,
          async react(b, c, info) { const r = D().roll(`1d10+${Math.max(0, R().abilityMod(c, "dex"))}`); info.reduce += r.total; b.log(`${c.name} snatches at the missile.`, { actor: c, detail: `${r.text} less damage` }); },
          async run() {} });
      }
    },
    "necklace-of-fireballs": {
      arena: "full", stack: true, missing: "Each bead is one charge; throwing several at once isn't offered.",
      compile(ctx, inst, api) { api.resource(Math.max(1, inst.qty || 6), "Necklace of Fireballs beads"); api.spell("fireball", { cost: 1, level: 3, dc: 15, label: "Necklace of Fireballs: bead (Fireball)", noCounter: true }); }
    },
    "bead-of-force": {
      arena: "partial", stack: true, missing: "The force sphere that traps creatures.",
      compile(ctx, inst, api) {
        const key = api.resource(Math.max(1, inst.qty || 1), "Beads of Force");
        api.action(Arena.Spells.builders.saveSpell({ id: `bead-force-${inst.uid}`, name: "Bead of Force", level: 0, isSpell: false, resource: key,
          ability: "dex", damage: "5d4", type: "force", area: { shape: "sphere", radius: 10, range: 60 },
          text: "Magic action: throw it up to 60 ft. Each creature in a 10-foot-radius Sphere makes a DC 15 Dexterity save or takes 5d4 Force damage." })).casting = () => ({ dc: 15, mod: 0, attack: 0 });
      }
    },
    "horn-of-blasting": {
      arena: "full",
      compile(ctx, inst, api) {
        const a = api.action(Arena.Spells.builders.saveSpell({ id: `horn-${inst.uid}`, name: "Horn of Blasting", level: 0, isSpell: false,
          ability: "con", damage: "5d8", type: "thunder", half: true, condition: { key: "deafened", ends: "oneMinute" }, area: { shape: "cone", size: 30 },
          text: "Magic action: a 30-foot Cone, DC 15 Constitution save: 5d8 Thunder damage and Deafened for 1 minute (half and not Deafened on a success). Each use has a 20% chance to explode for 10d6 Force damage to you.",
          after: async (b, actor) => { if (D().die(100) <= 20) { b.log("The horn explodes!", { actor }); await b.applyDamageParts(actor, [{ expr: "10d6", type: "force", label: "Horn explodes" }], {}); actor.actions = actor.actions.filter(x => x.id !== `horn-${inst.uid}`); } } }));
        a.casting = () => ({ dc: 15, mod: 0, attack: 0 });
      }
    },
    "circlet-of-blasting": { arena: "full", compile(ctx, inst, api) { api.resource(1, "Circlet of Blasting"); api.spell("scorching-ray", { cost: 1, attack: 5 }); } },
    "cloak-of-invisibility": {
      arena: "full",
      compile(ctx, inst, api) {
        const key = api.resource(3, "Cloak of Invisibility charges");
        api.action({ id: `cloak-invis-${inst.uid}`, name: "Cloak of Invisibility", cost: "action", resource: key, tags: ["item"], target: { type: "none" },
          text: "1 charge: Invisible for 1 hour (attacking doesn't end it).",
          usable: (b, a) => R().hasEffect(a, "invisible") ? "Already invisible" : true,
          async run(b, a) { b.addEffect(a, "invisible", { source: a }); b.log(`${a.name} pulls up the hood and vanishes.`, { actor: a }); },
          estimate: (b, a) => R().hasEffect(a, "invisible") ? 0 : 6 });
      }
    },
    "dust-of-sneezing-and-choking": {
      arena: "full", stack: true,
      compile(ctx, inst, api) {
        const key = api.resource(Math.max(1, inst.qty || 1), "Dust of Sneezing and Choking");
        api.action({ id: `sneeze-${inst.uid}`, name: "Dust of Sneezing and Choking", cost: "action", resource: key, tags: ["item"], target: { type: "none" },
          text: "Utilize: you and every creature within 30 ft make a DC 15 Constitution save or are Incapacitated, sneezing (they repeat the save each turn). Constructs, Elementals, Oozes, Plants and Undead are unaffected.",
          async run(b, a) {
            b.log(`${a.name} throws the dust into the air!`, { actor: a });
            for (const t of b.combatants.filter(c => !c.dead && b.distance(a, c) <= 30)) {
              if (/construct|elemental|ooze|plant|undead/i.test(t.template.type || "")) continue;
              const s = await b.savingThrow(t, "con", 15, { label: "Dust of Sneezing", by: a });
              if (!s.success) b.addEffect(t, "sneezing", { source: a, data: { saveEnds: { ability: "con", dc: 15 } } });
            }
          },
          estimate: (b, a) => b.combatants.filter(c => !c.dead && b.distance(a, c) <= 30 && c !== a).reduce((s, c) => s + (b.hostile(a, c) ? 6 : -6), -4) });
      }
    },
    "pearl-of-power": {
      arena: "full",
      compile(ctx, inst, api) {
        const key = api.resource(1, "Pearl of Power");
        api.action({ id: `pearl-${inst.uid}`, name: "Pearl of Power", cost: "action", resource: key, tags: ["item"], target: { type: "none" },
          text: "Regain one expended spell slot of level 3 or lower. Once per day.",
          usable: (b, a) => Object.entries(a.spellcasting?.slots || {}).some(([l, s]) => Number(l) <= 3 && s.left < s.max) ? true : "No spent slot of level 3 or lower",
          async run(b, a) { const [l, s] = Object.entries(a.spellcasting.slots).filter(([lv, x]) => Number(lv) <= 3 && x.left < x.max).sort((x, y) => y[0] - x[0])[0]; s.left++; b.log(`${a.name}'s pearl restores a level ${l} slot.`, { actor: a }); },
          estimate: () => 2 });
      }
    },

    "eyes-of-charming": { arena: "full", compile(ctx, inst, api) { api.resource(3, "Eyes of Charming charges"); for (const n of [1, 2, 3]) api.spell("charm-person", { cost: n, level: n, dc: 13 }); } },
    "boots-of-striding-and-springing": { arena: "full", compile(ctx, inst, api) { ctx.minSpeed = Math.max(ctx.minSpeed || 0, 30); ctx.armorNoStr = true; ctx.template.ignoresOverload = true; api.feature("jump-boost"); } }
  };

  const HOOKS = ["onAttackHit", "attackerMods", "targetMods", "saveMods", "allySaveMods", "rescueOptions", "initiativeMods", "onTurnStart", "onBattleStart", "reduceIncoming", "ignoresResistance", "noCriticals", "ignoresDifficultTerrain", "allyInitiativeAdvantage"];
  const features = [];

  for (const d of Arena.MagicItemData || []) {
    const r = RULES[d.id] || {};
    const def = define({ kind: "magic", ...d, arena: r.arena || "none", ...r });
    if (d.category === "Potion") def.stack = true;
    if (HOOKS.some(h => r[h] !== undefined)) {
      const f = { id: `item-${d.id}`, name: d.name, text: `${d.name} (magic item).` };
      for (const h of HOOKS) if (r[h] !== undefined) f[h] = r[h];
      features.push(f);

      const oldCompile = def.compile;
      def.compile = (ctx, inst, api) => { api.feature(f.id); oldCompile?.(ctx, inst, api); };
    }
  }
  Arena.Features.add(features);

  Arena.Items = {
    list, byId, define,
    get: id => byId[id],
    ENERGY,

    CATEGORIES: ["Gear", "Poison", "Potion", "Weapon", "Armor", "Ring", "Wand", "Staff", "Rod", "Wondrous Item", "Scroll"],

    SCROLL: { 0: [13, 5], 1: [13, 5], 2: [13, 5], 3: [15, 7], 4: [15, 7], 5: [17, 9], 6: [17, 9], 7: [18, 10], 8: [18, 10], 9: [19, 11] },
    helpers: { withItem, isType, plusVariants, typeVariants }
  };
})();
