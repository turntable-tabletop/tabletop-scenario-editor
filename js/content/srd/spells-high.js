/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const D = () => Arena.Dice, R = () => Arena.Rules;
  const { spellAttack, saveSpell, healSpell, buffSpell, smite, utility, base, inRange, areaMethods } = Arena.Spells.builders;
  const { makeZoneSpell, zoneEstimate, isHumanoid } = Arena.Spells.helpers;
  const ORD = Arena.Spells.ORD;

  function sunbeam() {
    const o = {
      name: "Sunbeam", level: 6, ability: "con", damage: "6d8", type: "radiant", half: true, concentration: true,
      area: { shape: "line", size: 60 },
      condition: { key: "blinded", ends: "startOfNextTurn" }, conditionValue: 5,
      text: "Concentration, 1 minute. A 60-foot line of sunlight. Constitution save: 6d8 Radiant and Blinded until the start of your next turn on a failure, half damage on a success. Until the spell ends, a Magic action makes a new line."
    };
    const spell = saveSpell(o);
    const beam = saveSpell({ ...o, id: "sunbeam-line", name: "Sunbeam: New Line", level: 0, isSpell: false, concentration: false, cost: "action", text: "Magic action: another 60-foot line of sunlight (Constitution save: 6d8 Radiant and Blinded until the start of your next turn, half damage on a success)." });
    beam.casting = a => spell.casting(a);
    const run = spell.run;
    spell.run = async function (battle, actor, sel) {
      await run.call(this, battle, actor, sel);
      if (actor.concentration?.name !== "Sunbeam") return;
      const e = battle.addEffect(actor, "sunbeamActive", { source: actor, data: { beam } });
      if (e) actor.concentration.links.push({ target: actor, effect: e });
    };
    return spell;
  }

  async function dbfExplode(b, caster, e) {
    const { point, dc, dice, spell } = e.data;
    const area = areaMethods({ shape: "sphere", radius: 20, range: 9999 });
    const targets = area.affected(b, caster, { point });
    const roll = D().roll(`${dice}d6`);
    b.log(`The bead of fire explodes (${dice}d6)!`, { actor: caster });
    for (const t of targets) {
      if (t.dead) continue;
      const save = await b.savingThrow(t, "dex", dc, { label: "Delayed Blast Fireball", by: caster, source: spell, origin: { x: point.x, y: point.y, z: point.z || 0, point: true } });
      const amount = b.saveDamage(t, roll.total, save.success, true, "dex");
      if (amount > 0) await b.damage(t, { fire: amount }, { attacker: caster, source: spell, detail: roll.text + (amount < roll.total ? " → reduced by save" : "") });
    }
  }
  function delayedBlastFireball() {
    const area = { shape: "sphere", radius: 20, range: 150 };
    return {
      ...base({ name: "Delayed Blast Fireball", level: 7, concentration: true, text: "Concentration, 1 minute. A glowing bead of fire hangs at a point within 150 ft. When the spell ends (you stop concentrating, or your Concentration is broken), it explodes in a 20-foot radius: Dexterity save, 12d6 Fire, half on a success. The damage grows by 1d6 each time your turn ends before then. +1d6 per slot level above 7th. (A creature touching the bead isn't simulated.)" }),
      ...areaMethods(area),
      tags: ["spell", "concentration", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} DEX · 12d6 fire when it ends, +1d6 a turn`; },
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || 7, dc = this.casting(actor).dc;
        battle.startConcentration(actor, "Delayed Blast Fireball", []);
        battle.log(`${actor.name} casts Delayed Blast Fireball: a bead of fire hangs in the air.`, { actor });
        const z = battle.addZone({ owner: actor, x: sel.point.x, y: sel.point.y, z: sel.point.z || 0, radius: 20, name: "Delayed Blast Fireball (bead)", concentration: true, enter: false, endTurn: false });
        const e = battle.addEffect(actor, "dbfBead", { source: actor, data: { dice: 12 + slot - 7, dc, zoneId: z.id, point: { x: sel.point.x, y: sel.point.y, z: sel.point.z || 0 }, spell: this } });
        if (e) actor.concentration.links.push({ target: actor, effect: e });
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        return this.affected(battle, actor, sel).reduce((s2, t) => s2 + (battle.hostile(actor, t) ? 40 : -60), 0);
      }
    };
  }

  const PRISM = ["fire", "acid", "lightning", "poison", "cold"];
  const PRISM_NAMES = ["Red", "Orange", "Yellow", "Green", "Blue", "Indigo", "Violet"];
  function prismaticSpray() {
    return {
      ...base({ name: "Prismatic Spray", level: 7, text: "A 60-foot cone of rainbow rays. Each creature makes a Dexterity save, and a d8 picks the ray that strikes it: 1–5 Red (fire), Orange (acid), Yellow (lightning), Green (poison) or Blue (cold), 12d6 damage, half on a success; 6 Indigo: on a failure Restrained, then a Constitution save at the end of each of its turns, three successes end it and three failures turn it to stone; 7 Violet: on a failure Blinded, then a Wisdom save at the start of your next turn, a success ends it and a failure sends it to another plane (out of the fight); 8 two rays (rolling again, ignoring 8s)." }),
      ...areaMethods({ shape: "cone", size: 60 }),
      tags: ["spell", "save"],
      summary(actor) { return `DC ${this.casting(actor).dc} DEX · a random ray each (12d6, Restrained, Blinded)`; },
      async run(battle, actor, sel) {
        const dc = this.casting(actor).dc, targets = this.affected(battle, actor, sel), origin = this.saveOrigin(battle, actor, sel);
        battle.log(`${actor.name} casts Prismatic Spray, catching ${targets.length} creature${targets.length === 1 ? "" : "s"}.`, { actor });
        const rolls = {};
        for (const t of targets) {
          if (t.dead) continue;
          let rays = [D().die(8)];
          if (rays[0] === 8) { rays = []; while (rays.length < 2) { const d = D().die(8); if (d !== 8) rays.push(d); } }
          battle.log(`${t.name} is struck by the ${rays.map(r => PRISM_NAMES[r - 1]).join(" and ")} ray${rays.length > 1 ? "s" : ""}.`, { actor });
          const save = await battle.savingThrow(t, "dex", dc, { label: "Prismatic Spray", by: actor, source: this, origin });
          for (const r of rays) {
            if (t.dead) break;
            if (r <= 5) {
              const type = PRISM[r - 1], roll = rolls[type] ||= D().roll("12d6");
              const amount = battle.saveDamage(t, roll.total, save.success, true, "dex");
              if (amount > 0) await battle.damage(t, { [type]: amount }, { attacker: actor, source: this, detail: roll.text + (amount < roll.total ? " → reduced by save" : "") });
            } else if (save.success) continue;
            else if (r === 6) {
              if (battle.addEffect(t, "restrained", { source: actor })) {
                battle.addEffect(t, "prismaticIndigo", { source: actor, data: { dc, s: 0, f: 0, whileEffect: "restrained" } });
                battle.log(`${t.name} is Restrained by the indigo light.`, { actor });
              }
            } else if (battle.addEffect(t, "blinded", { source: actor })) {
              battle.addEffect(actor, "prismaticViolet", { source: t, data: { dc } });
              battle.log(`${t.name} is Blinded by the violet light.`, { actor });
            }
          }
        }
      },
      estimate(battle, actor, sel) {
        return this.affected(battle, actor, sel).reduce((s2, t) => s2 + (battle.hostile(actor, t) ? 1 : -1.5) * Math.min(t.hp + 3, 30), 0);
      }
    };
  }

  Arena.Effects.add({
    sunbeamActive: {
      name: "Sunbeam", tone: "good", text: "While you concentrate on Sunbeam, a Magic action makes a new line of sunlight.",
      grantsActions: e => [e.data.beam]
    },
    dbfBead: {
      name: "Delayed Blast Fireball", tone: "good", label: e => `Delayed Blast Fireball (${e.data.dice}d6)`,
      text: "A bead of fire hangs where you put it; it explodes when your Concentration ends, 1d6 stronger for each of your turns that ends first.",
      grantsActions: e => [{
        id: "dbf-detonate", name: "Detonate the Bead", cost: "free", tags: ["feature"], target: { type: "none" },
        text: "Stop concentrating: the bead explodes now.",
        async run(b, c) { b.endConcentration(c, "detonating the bead"); await b.flushLater(); },

        estimate(b, c) {
          const area = areaMethods({ shape: "sphere", radius: 20, range: 9999 });
          const net = area.affected(b, c, { point: e.data.point }).reduce((s2, t) => s2 + (b.hostile(c, t) ? 1 : -2), 0);
          return net > 0 && (e.data.dice >= 14 || c.hp < c.maxHp / 3) ? net * e.data.dice * 3 : 0;
        }
      }],
      onTurnEnd(b, c, e) { e.data.dice++; b.log(`The bead of fire grows (${e.data.dice}d6).`, { actor: c }); },
      onRemove(b, c, e) { b.later(() => dbfExplode(b, c, e)); }
    },
    prismaticIndigo: {
      name: "Indigo Ray", tone: "bad", label: e => `Indigo Ray (${e.data.s}✓ ${e.data.f}✗)`,
      text: "Restrained by Prismatic Spray's indigo ray. A Constitution save at the end of each of its turns: three successes end it, three failures turn it to stone (they needn't be in a row).",
      async onTurnEnd(b, c, e) {
        const src = b.byId(e.sourceId);
        const save = await b.savingThrow(c, "con", e.data.dc, { label: "Indigo Ray", against: "petrified", by: src });
        if (save.success) e.data.s++; else e.data.f++;
        if (e.data.s >= 3) { b.removeEffect(c, c.effects.find(x => x.key === "restrained" && x.sourceId === e.sourceId) || e); b.log(`${c.name} shakes off the indigo light.`, { actor: c }); }
        else if (e.data.f >= 3) {
          b.removeEffect(c, c.effects.find(x => x.key === "restrained" && x.sourceId === e.sourceId) || e);
          if (b.addEffect(c, "petrified", { source: src })) b.log(`${c.name} turns to stone!`, { actor: src });
        }
      }
    },

    prismaticViolet: {
      name: "Violet Ray", tone: "good", text: "A creature Blinded by your Prismatic Spray's violet ray makes a Wisdom save at the start of your next turn.",
      async onTurnStart(b, c, e) {
        b.removeEffect(c, e);
        const t = b.byId(e.sourceId);
        const blind = t && !t.dead && t.effects.find(x => x.key === "blinded" && x.sourceId === c.id);
        if (!blind) return;
        const save = await b.savingThrow(t, "wis", e.data.dc, { label: "Violet Ray", by: c });
        b.removeEffect(t, blind);
        if (save.success) { b.log(`${t.name} can see again.`, { actor: t }); return; }
        if (b.addEffect(t, "planeLost", { source: c })) b.log(`${t.name} is swept away to another plane of existence!`, { actor: c });
      }
    },
    planeLost: {
      name: "On Another Plane", tone: "bad", incapacitated: true, speedZero: true, untargetable: true, outOfFight: true,
      text: "Sent to another plane of existence (Prismatic Spray's violet ray): out of the fight."
    },
    fireShield: {
      name: "Fire Shield", tone: "good",
      text: "Resistance to Fire or Cold; creatures that hit it in melee take 2d8 damage of the other type.",
      resist: (c, e) => [e.data.resist],
      async afterHitBy(battle, c, attacker, info, e) {
        if (info.mode !== "melee" || battle.distance(c, attacker) > 5) return;
        const r = D().roll("2d8");
        await battle.dealDamage(attacker, r.total, e.data.damage, { attacker: c, detail: `Fire Shield: ${r.text}` });
      }
    },
    greaterInvisibility: {
      name: "Greater Invisibility", tone: "good", condition: true, conditionKey: "invisible",
      text: "Invisible, even while attacking: its attacks have Advantage, attacks against it have Disadvantage.",
      attackerMods(ctx) { ctx.adv("attacker is Invisible"); },
      targetMods(ctx) { ctx.dis("target is Invisible"); }
    },
    deathWard: {
      name: "Death Ward", tone: "good", negatesInstantDeath: true,
      text: "The first time it would drop to 0 hit points, it drops to 1 instead. It also negates one effect that would kill it outright without dealing damage."
    },
    phantasmalKiller: {
      name: "Phantasmal Killer", tone: "bad",
      text: "Haunted by a nightmare: Disadvantage on attack rolls and ability checks; at the end of each of its turns it makes a Wisdom save or takes 4d10 Psychic damage; success ends it.",
      targetMods() {},
      attackerMods(ctx) { ctx.dis("Phantasmal Killer"); },
      checkMods(ctx) { ctx.dis("Phantasmal Killer"); },
      async onTurnEnd(battle, c, e) {
        const s = await battle.savingThrow(c, "wis", e.data.dc, { label: "Phantasmal Killer" });
        if (s.success) { battle.removeEffect(c, e); return; }
        const r = D().roll(e.data.damage);
        await battle.dealDamage(c, r.total, "psychic", { attacker: battle.byId(e.sourceId), detail: r.text });
      }
    },
    banished: {
      name: "Banished", tone: "bad", incapacitated: true, speedZero: true, untargetable: true,
      text: "Banished to another plane (shown as Incapacitated here) while the caster concentrates.",
      targetMods(ctx) { ctx.dis("target is Banished (not really here)"); }
    },
    holyAura: {
      name: "Holy Aura", tone: "good",
      text: "Advantage on saving throws, and attack rolls against it have Disadvantage. A Fiend or Undead that hits it in melee makes a Constitution save or is Blinded until the end of its next turn.",
      saveMods(ctx) { ctx.adv("Holy Aura"); },
      targetMods(ctx) { ctx.dis("target has Holy Aura"); },
      async afterHitBy(battle, c, attacker, info, e) {
        if (info.mode !== "melee" || !e.data.dc || attacker.dead || !/fiend|undead/i.test(attacker.template.type || "")) return;
        const s = await battle.savingThrow(attacker, "con", e.data.dc, { label: "Holy Aura", by: battle.byId(e.sourceId), against: "blinded" });
        if (!s.success) { battle.addEffect(attacker, "blinded", { source: battle.byId(e.sourceId) || c, ends: battle.untilEndOfNextTurn(attacker) }); battle.log(`${attacker.name} is blinded by the holy light.`, { actor: attacker }); }
      }
    },
    incendiaryDrift: {
      name: "Incendiary Cloud", tone: "good",
      text: "At the start of each of your turns the cloud of embers drifts 10 feet away from you, in a direction you choose.",
      async onTurnStart(battle, c, e) {
        const z = battle.zones.find(z => z.id === e.data.zoneId);
        if (!z) { battle.removeEffect(c, e); return; }
        const names = { "0,-1": "north", "1,-1": "north-east", "1,0": "east", "1,1": "south-east", "0,1": "south", "-1,1": "south-west", "-1,0": "west", "-1,-1": "north-west" };
        const here = battle.distance(c, { x: z.x, y: z.y, size: 1 });
        const opts = Object.keys(names).map(k => { const [dx, dy] = k.split(",").map(Number); return { id: k, x: z.x + 2 * dx, y: z.y + 2 * dy }; })
          .filter(p => battle.grid.inBounds(p.x, p.y) && battle.distance(c, { x: p.x, y: p.y, size: 1 }) > here);
        if (!opts.length) return;

        const score = p => battle.combatants.filter(t => R().isActive(t) && battle.inZone({ ...z, x: p.x, y: p.y }, t)).reduce((s, t) => s + (battle.hostile(c, t) ? 1 : t === c ? -3 : -1), 0);
        const best = opts.reduce((a, b) => (score(b) > score(a) ? b : a));
        const pick = await battle.ask(c, { title: "Incendiary Cloud", text: "Which way does the cloud drift (10 ft away from you)?", options: opts.map(p => ({ id: p.id, label: names[p.id], primary: p === best })), ai: () => best.id });
        const to = opts.find(p => p.id === pick) || best;
        z.x = to.x; z.y = to.y;
        battle.log(`The Incendiary Cloud drifts ${names[to.id]}.`, { actor: c });
        battle.changed();
        for (const t of battle.combatants.filter(t => !t.dead && battle.inZone(z, t))) await battle.zoneHit(z, t);
      }
    },
    weirdTerror: {
      name: "Weird", tone: "bad", condition: true, conditionKey: "frightened",
      text: "Frightened by illusory terrors. At the end of each of its turns it makes a Wisdom save: a failure deals 5d10 Psychic damage, a success ends it.",
      attackerMods(ctx) { ctx.dis("Frightened"); },
      checkMods(ctx) { ctx.dis("Frightened"); },
      async onTurnEnd(battle, c, e) {
        const s = await battle.savingThrow(c, "wis", e.data.dc, { label: "Weird", by: battle.byId(e.sourceId) });
        if (s.success) { battle.removeEffect(c, e); return; }
        const r = D().roll("5d10");
        await battle.dealDamage(c, r.total, "psychic", { attacker: battle.byId(e.sourceId), detail: `Weird: ${r.text}` });
      }
    },
    foresight: {
      name: "Foresight", tone: "good",
      text: "Advantage on D20 Tests (attack rolls, ability checks and saving throws); attack rolls against it have Disadvantage.",
      attackerMods(ctx) { ctx.adv("Foresight"); },
      saveMods(ctx) { ctx.adv("Foresight"); },
      checkMods(ctx) { ctx.adv("Foresight"); },
      targetMods(ctx) { ctx.dis("target has Foresight"); }
    },
    rooted: {
      name: "Rooted", tone: "bad", speedZero: true,
      text: "Speed 0 until the start of the caster's next turn."
    },
  });

  Arena.Features.add([{
    id: "death-ward-check", name: "Death Ward", text: "",
    async onDropToZero(battle, c, info) {
      const e = c.effects.find(x => x.key === "deathWard");
      if (!e || info.overflow >= c.maxHp * 10) return false;
      battle.removeEffect(c, e);
      c.hp = 1;
      battle.log(`Death Ward keeps ${c.name} standing!`, { kind: "save" });
      return true;
    }
  }]);

  const list = [

    saveSpell({
      name: "Ice Storm", level: 4, ability: "dex", damage: "2d10", type: "bludgeoning", damage2: "4d6", type2: "cold", half: true, upcastDice: 1,
      area: { shape: "sphere", radius: 20, range: 300 },
      text: "Hail in a 20-foot radius within 300 ft. Dexterity save: 2d10 Bludgeoning + 4d6 Cold, half on a success. +1d10 Bludgeoning per slot level above 4th."
    }),
    saveSpell({
      name: "Blight", level: 4, range: 30, ability: "con", damage: "8d8", type: "necrotic", half: true, upcastDice: 1,
      text: "A creature within 30 ft makes a Constitution save: 8d8 Necrotic damage, half on a success. +1d8 per slot level above 4th."
    }),
    saveSpell({
      name: "Vitriolic Sphere", level: 4, ability: "dex", damage: "10d4", type: "acid", half: true, upcastDice: 2,
      area: { shape: "sphere", radius: 20, range: 150 },
      text: "A 20-foot-radius burst of acid within 150 ft. Dexterity save: 10d4 Acid and another 5d4 Acid at the end of its next turn on a failure, half the initial damage on a success. +2d4 initial damage per slot level above 4th.",
      onFail: async (b, a, t) => { b.addEffect(t, "acidArrow", { source: a, ends: b.untilEndOfNextTurn(t), data: { damage: "5d4", label: "Vitriolic Sphere" } }); }
    }),
    saveSpell({
      name: "Phantasmal Killer", level: 4, range: 120, ability: "wis", damage: "4d10", type: "psychic", half: true, upcastDice: 1, concentration: true,
      condition: { key: "phantasmalKiller" }, conditionValue: 12,
      text: "Concentration. A creature makes a Wisdom save: 4d10 Psychic damage and haunted (repeat the save each turn, taking 4d10 on a failure), half damage only on a success.",
      after: async (b, a, sel, targets) => { for (const t of targets) for (const e of t.effects) if (e.key === "phantasmalKiller") { e.data.dc = R().casting(a, Arena.Spells.byId["phantasmal-killer"]).dc; e.data.damage = `${4 + (sel.slotLevel || 4) - 4}d10`; } }
    }),
    {
      ...base({ name: "Fire Shield", level: 4, text: "Wreathe yourself in flames (or frost): resistance to Cold (or Fire), and creatures that hit you in melee take 2d8 Fire (or Cold) damage." }),
      target: { type: "self" },
      summary: () => "Resistance + 2d8 retaliation",
      async run(battle, actor) {
        const warm = await battle.ask(actor, { title: "Fire Shield", text: "Warm shield (resist cold, burn attackers) or chill shield (resist fire, freeze attackers)?", options: [{ id: "warm", label: "Warm", primary: true }, { id: "chill", label: "Chill" }], ai: () => "warm" });
        battle.addEffect(actor, "fireShield", { source: actor, data: warm === "warm" ? { resist: "cold", damage: "fire" } : { resist: "fire", damage: "cold" } });
        battle.log(`${actor.name} is wreathed in a ${warm} shield.`, { actor });
      },
      estimate: (b, a) => R().hasEffect(a, "fireShield") ? 0 : b.enemiesOf(a).some(e => R().isActive(e) && b.distance(a, e) <= 10) ? 7 : 0
    },
    buffSpell({ name: "Greater Invisibility", level: 4, range: 5, effect: "greaterInvisibility", concentration: true, value: 9, summary: "Invisible, even while attacking", text: "Concentration. A creature you touch is Invisible, even while it attacks or casts spells." }),
    buffSpell({ name: "Death Ward", level: 4, range: 5, effect: "deathWard", value: 2, summary: "Drop to 1 HP instead of 0, once", text: "Touch a creature: the first time it would drop to 0 hit points, it drops to 1 instead (or an effect that would kill it outright without damage fails), and the spell ends.",
      after: async (b, a, sel) => { for (const t of sel.targets) if (!t.features.some(f => f.id === "death-ward-check")) t.features.push(Arena.Features.get("death-ward-check")); } }),
    {
      ...base({ name: "Guardian of Faith", level: 4, text: "A spectral guardian appears within 30 ft. Enemies that move within 10 feet of it (first time on a turn) or start their turn there make a Dexterity save: 20 Radiant damage, half on a success. It vanishes after dealing 60 damage in total." }),
      ...areaMethods({ shape: "sphere", radius: 10, range: 30 }),
      tags: ["spell", "zone"],
      summary: () => "Guardian: 20 radiant to nearby enemies",
      async run(battle, actor, sel) {
        const dc = this.casting(actor).dc;
        let dealt = 0;
        battle.addZone({ owner: actor, x: sel.point.x, y: sel.point.y, radius: 10, name: "Guardian of Faith", damage: "20", type: "radiant", startTurn: true, endTurn: false,
          async onHit(b, t, zone) {
            const s = await b.savingThrow(t, "dex", dc, { label: "Guardian of Faith", by: actor });
            const amt = b.saveDamage(t, 20, s.success, true, "dex");
            if (amt > 0) dealt += (await b.dealDamage(t, amt, "radiant", { attacker: actor, detail: `Guardian of Faith: 20${amt < 20 ? " → halved" : ""}` })) || 0;
            if (dealt >= 60) { b.removeZone(zone); b.log("The Guardian of Faith vanishes.", { actor }); }
          } });
        battle.log(`${actor.name} summons a Guardian of Faith.`, { actor });
      },
      estimate(battle, actor, sel) { return zoneEstimate(battle, actor, this, sel, 15, 2); }
    },

    saveSpell({
      name: "Cone of Cold", level: 5, ability: "con", damage: "8d8", type: "cold", half: true, upcastDice: 1,
      area: { shape: "cone", size: 60 },
      text: "A 60-foot cone of cold. Constitution save: 8d8 Cold damage, half on a success. +1d8 per slot level above 5th."
    }),
    saveSpell({
      name: "Flame Strike", level: 5, ability: "dex", damage: "5d6", type: "fire", damage2: "5d6", type2: "radiant", half: true, upcastDice: 1,
      area: { shape: "sphere", radius: 10, range: 60 },
      text: "A 10-foot-radius column of divine fire within 60 ft. Dexterity save: 5d6 Fire + 5d6 Radiant, half on a success."
    }),
    saveSpell({
      name: "Insect Plague", level: 5, ability: "con", concentration: true, damage: "4d10", type: "piercing", half: true, upcastDice: 1,
      area: { shape: "sphere", radius: 20, range: 300 },
      text: "Concentration. A 20-foot-radius swarm within 300 ft: Difficult Terrain. Creatures inside when it appears, that enter it, or that end their turn there make a Constitution save: 4d10 Piercing, half on a success. +1d10 per slot level above 5th.",
      after: async (b, a, sel) => { b.addZone({ owner: a, x: sel.point.x, y: sel.point.y, radius: 20, name: "Insect Plague", save: { ability: "con", dc: R().casting(a, Arena.Spells.byId["insect-plague"]).dc }, damage: `${4 + (sel.slotLevel || 5) - 5}d10`, type: "piercing", half: true, concentration: true, slows: true, affectsAll: true }); }
    }),
    saveSpell({
      name: "Hold Monster", level: 5, range: 90, ability: "wis", concentration: true, count: slot => slot - 4,
      filter: t => /undead/i.test(t.template.type || "") ? "Doesn't work on Undead" : true,
      condition: { key: "paralyzed", saveEnds: true }, conditionValue: 20,
      text: "Concentration. A creature within 90 ft makes a Wisdom save or is Paralyzed, repeating the save at the end of each of its turns. One more target per slot level above 5th."
    }),
    healSpell({ name: "Mass Cure Wounds", level: 5, range: 60, dice: "5d8", upcastDice: 1, count: 6, text: "Up to six creatures in a 30-foot area within 60 ft regain 5d8 + your spellcasting modifier hit points. +1d8 per slot level above 5th." }),

    saveSpell({
      name: "Chain Lightning", level: 6, range: 150, ability: "dex", damage: "10d8", type: "lightning", half: true, count: slot => 4 + slot - 6,
      text: "Lightning arcs between up to four creatures (the first within 150 ft). Each makes a Dexterity save: 10d8 Lightning, half on a success. One more target per slot level above 6th."
    }),
    saveSpell({
      name: "Disintegrate", level: 6, range: 60, ability: "dex", damage: "10d6+40", type: "force", upcastDice: 3,
      text: "A green ray at a creature within 60 ft. Dexterity save or take 10d6 + 40 Force damage; reduced to 0 HP, it turns to dust. +3d6 per slot level above 6th.",

      async onDown(b, a, t) {
        if (t.hp > 0 || t.departed) return;
        if (!t.dead) b.kill(t, `${t.name} is disintegrated!`, { dust: true });
        else { t.dust = true; t.noBody = true; b.log(`${t.name} crumbles to gray dust.`, { kind: "death" }); }
      }
    }),
    saveSpell({
      name: "Harm", level: 6, range: 60, ability: "con", damage: "14d6", type: "necrotic", half: true,
      text: "A creature within 60 ft makes a Constitution save: 14d6 Necrotic damage, half on a success. On a failure its hit point maximum drops by the damage (not below 1).",
      onFail: async (b, a, t) => { b.reduceMaxHp(t, t._lastDamage || 0, a, { min: 1 }); }
    }),
    saveSpell({
      name: "Circle of Death", level: 6, ability: "con", damage: "8d8", type: "necrotic", half: true, upcastDice: 2,
      area: { shape: "sphere", radius: 60, range: 150 },
      text: "A 60-foot-radius sphere of negative energy within 150 ft. Constitution save: 8d8 Necrotic, half on a success."
    }),
    sunbeam(),
    saveSpell({
      name: "Freezing Sphere", level: 6, ability: "con", damage: "10d6", type: "cold", half: true, upcastDice: 1,
      area: { shape: "sphere", radius: 60, range: 300 },
      text: "A frigid globe bursts in a 60-foot radius within 300 ft. Constitution save: 10d6 Cold, half on a success."
    }),
    healSpell({ name: "Heal", level: 6, range: 60, flat: 70, flatUpcast: 10, noMod: true, text: "A creature within 60 ft regains 70 hit points and is cured of Blinded, Deafened and Poisoned. +10 per slot level above 6th.",
      after: async (b, a, t) => { for (const k of ["blinded", "poisoned"]) b.removeEffect(t, k); } }),

    saveSpell({
      name: "Finger of Death", level: 7, range: 60, ability: "con", damage: "7d8+30", type: "necrotic", half: true,
      text: "A creature within 60 ft makes a Constitution save: 7d8 + 30 Necrotic damage, half on a success. A Humanoid killed by it rises at the start of your next turn as a Zombie that obeys you.",
      async onDown(b, a, t) { if (t.dead) Arena.Revival?.zombieRises(b, a, t); }
    }),
    saveSpell({
      name: "Fire Storm", level: 7, ability: "dex", damage: "7d10", type: "fire", half: true,
      area: { shape: "square", size: 40, range: 150 },
      text: "Sheets of fire fill an area within 150 ft (simplified to a 40-foot square). Dexterity save: 7d10 Fire, half on a success."
    }),
    delayedBlastFireball(),
    prismaticSpray(),

    saveSpell({
      name: "Sunburst", level: 8, ability: "con", damage: "12d6", type: "radiant", half: true,
      area: { shape: "sphere", radius: 60, range: 150 },
      condition: { key: "blinded", saveEnds: true }, conditionValue: 5,
      text: "Brilliant light in a 60-foot radius within 150 ft. Constitution save: 12d6 Radiant and Blinded on a failure (repeat the save each turn), half damage on a success."
    }),
    saveSpell({
      name: "Incendiary Cloud", level: 8, ability: "dex", damage: "10d8", type: "fire", half: true, concentration: true,
      area: { shape: "sphere", radius: 20, range: 150 },
      text: "Concentration. A 20-foot-radius cloud of embers within 150 ft. Creatures inside, entering or ending their turn there make a Dexterity save: 10d8 Fire, half on a success. At the start of each of your turns it drifts 10 ft away from you in a direction you choose.",
      after: async (b, a, sel) => {
        const z = b.addZone({ owner: a, x: sel.point.x, y: sel.point.y, radius: 20, name: "Incendiary Cloud", obscures: "heavy", save: { ability: "dex", dc: R().casting(a, Arena.Spells.byId["incendiary-cloud"]).dc }, damage: "10d8", type: "fire", half: true, concentration: true });
        const e = b.addEffect(a, "incendiaryDrift", { source: a, data: { zoneId: z.id } });
        if (a.concentration && e) a.concentration.links.push({ target: a, effect: e });
      }
    }),
    {
      ...base({ name: "Power Word Stun", level: 8, text: "A creature within 60 ft with 150 hit points or fewer is Stunned (Constitution save at the end of each of its turns ends it). Otherwise its Speed is 0 until your next turn." }),
      target: { type: "creature", who: "enemy", range: 60 },
      summary: () => "Stun a creature with ≤150 HP",
      validTarget: (b, a, t, from) => inRange(b, a, t, 60, from),
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        battle.log(`${actor.name} speaks a Power Word: Stun!`, { actor });
        if (t.hp <= 150) battle.addEffect(t, "stunned", { source: actor, data: { saveEnds: { ability: "con", dc: this.casting(actor).dc } } });
        else battle.addEffect(t, "rooted", { source: actor, ends: { id: actor.id, at: "start" } });
      },
      estimate: (b, a, sel) => sel.targets[0].hp <= 150 && sel.targets[0].hp > 20 ? 25 : 0
    },
    buffSpell({
      name: "Holy Aura", level: 8, range: 30, effect: "holyAura", concentration: true, count: () => 8, value: 5,
      summary: "Allies within 30 ft: advantage on saves, attacks against them have disadvantage",
      data: (actor, slot, spell) => ({ dc: spell.casting(actor).dc }),
      text: "Concentration. Creatures of your choice within 30 ft have Advantage on saves, and attack rolls against them have Disadvantage. A Fiend or Undead that hits one of them in melee makes a Constitution save or is Blinded until the end of its next turn."
    }),

    saveSpell({
      name: "Meteor Swarm", level: 9, ability: "dex", damage: "20d6", type: "fire", damage2: "20d6", type2: "bludgeoning", half: true,
      area: { shape: "sphere", radius: 40, range: 1000 },
      text: "Blazing orbs strike (simplified to one 40-foot-radius area). Dexterity save: 20d6 Fire + 20d6 Bludgeoning, half on a success."
    }),
    saveSpell({
      name: "Weird", level: 9, ability: "wis", damage: "10d10", type: "psychic", half: true, concentration: true,
      area: { shape: "sphere", radius: 30, range: 120 },
      condition: { key: "weirdTerror" }, conditionValue: 6,
      filter: (t, actor, battle) => battle && !battle.hostile(actor, t) ? "Spares your allies (creatures of your choice)" : true,
      text: "Concentration. Creatures of your choice (your enemies) in a 30-foot radius within 120 ft make a Wisdom save: 10d10 Psychic and Frightened on a failure, half damage on a success. A Frightened creature repeats the save at the end of each of its turns: 5d10 Psychic on a failure, a success ends it.",
      after: async (b, a, sel, targets) => { const dc = R().casting(a, Arena.Spells.byId.weird).dc; for (const t of targets) for (const e of t.effects) if (e.key === "weirdTerror" && e.sourceId === a.id) e.data.dc = dc; }
    }),
    {
      ...base({ name: "Power Word Kill", level: 9, text: "A creature within 60 ft with 100 hit points or fewer dies. Otherwise it takes 12d12 Psychic damage. (A Bard's Words of Creation adds a second creature.)" }),
      target: { type: "multi", who: "enemy", range: 60, distinct: true, count: actor => actor.features.some(f => f.id === "words-of-creation") ? 2 : 1, validWith: (...x) => Arena.Spells.helpers.wordsOfCreation.validWith(...x) },
      summary: () => "Kill a creature with ≤100 HP",
      validTarget: (b, a, t, from) => inRange(b, a, t, 60, from),
      async run(battle, actor, sel) {
        battle.log(`${actor.name} speaks a Power Word: Kill!`, { actor });
        for (const t of Arena.Spells.helpers.wordsOfCreation(battle, sel.targets)) {
          if (t.dead) continue;
          if (t.hp <= 100) battle.instantDeath(t, `${t.name} dies instantly.`);
          else { const r = D().roll("12d12"); await battle.dealDamage(t, r.total, "psychic", { attacker: actor, detail: r.text }); }
        }
      },
      estimate: (b, a, sel) => sel.targets.reduce((s, t) => s + (t.hp <= 100 ? t.hp + 10 : 78), 0)
    },
    {
      ...base({ name: "Mass Heal", level: 9, text: "Restore up to 700 hit points, divided among creatures of your choice within 60 ft. Creatures it heals are cured of Blinded, Deafened and Poisoned." }),
      tags: ["spell", "heal"],
      target: { type: "none" },
      summary: () => "700 HP shared among allies",
      async run(battle, actor) {
        let pool = 700;
        battle.log(`${actor.name} casts Mass Heal.`, { actor });
        for (const c of battle.alliesOf(actor, true).filter(c => !c.dead && battle.distance(actor, c) <= 60).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)) {
          const give = Math.min(pool, c.maxHp - c.hp);
          if (give > 0) { battle.heal(c, give, "Mass Heal"); pool -= give; }
          if (give > 0 || c.effects.some(e => ["blinded", "deafened", "poisoned"].includes(e.key))) for (const k of ["blinded", "deafened", "poisoned"]) battle.removeEffect(c, k);
        }
      },
      estimate: (b, a) => b.alliesOf(a, true).filter(c => !c.dead && R().isBloodied(c)).length * 30
    },
    buffSpell({ name: "Foresight", level: 9, range: 5, effect: "foresight", value: 15, summary: "Advantage on attacks and saves; attacks against have Disadvantage", text: "A creature you touch has Advantage on D20 Tests (attacks, ability checks and saves), and attacks against it have Disadvantage." })
  ];
  Arena.Spells.add(list);

  Arena.Features.add([{
    id: "smite-casting", name: "Smite Spells",
    text: "After you hit with a weapon, you'll be offered the smite spells you know (they cost a Bonus Action and a spell slot).",
    async onAttackHit(h) {
      const { battle, attacker: a, target, opts, result } = h;
      if (!a.turn || battle.current() !== a || a.turn.bonusLeft < 1 || target.dead) return;
      if (!(opts.isWeapon || opts.isUnarmed)) return;
      const smites = battle.actionsOf(a).filter(s => s.smite && (s.smite.ranged === "any" ? opts.isWeapon : s.smite.ranged ? opts.mode === "ranged" && opts.isWeapon : opts.mode === "melee"));
      const options = [];
      for (const s of smites) {
        const freeOk = s.freeResource && a.resources[s.freeResource]?.left > 0;
        const lowest = R().lowestSlot(a, s.level);
        if (!a.turn.slotSpellCast && lowest && !s.slotless) {

          for (const l of Object.keys(a.spellcasting.slots).map(Number).filter(l => l >= lowest && a.spellcasting.slots[l].left > 0 && (l === lowest || s.smite.upcastDice))) {
            options.push({ id: `${s.id}@${l}`, label: `${s.name} (${ORD[l]})`, spell: s, slot: l });
          }
        }
        if (freeOk) options.push({ id: `${s.id}@free`, label: `${s.name} (free)`, spell: s, slot: s.level, free: true });
      }
      if (!options.length) return;
      const undeadOrFiend = /undead|fiend/i.test(target.template.type || "");
      const pick = await battle.ask(a, {
        title: "Smite?", text: `You hit ${target.name}${result.crit ? " with a critical hit (smite dice are doubled!)" : ""}. Cast a smite spell?`,
        options: [...options.map(o => ({ id: o.id, label: o.label, primary: true })), { id: "none", label: "No smite" }],

        ai: () => {
          const best = options.find(o => o.free) || options[0];
          const avg = D().average(D().addDice(best.spell.smite.aiDice || (best.spell.smite.dice === "0" ? "1d4" : best.spell.smite.dice), (best.spell.smite.upcastDice || 0) * (best.slot - best.spell.level)));
          return result.crit || undeadOrFiend || best.free || target.hp <= avg * 1.5 || (a.spellcasting?.slots[best.slot]?.left || 0) > 2 ? best.id : "none";
        }
      });
      if (pick === "none") return;
      const o = options.find(x => x.id === pick), s = o.spell;
      a.turn.bonusLeft--;
      if (o.free) a.resources[s.freeResource].left--;
      else { a.spellcasting.slots[o.slot].left--; a.turn.slotSpellCast = true; }
      battle.log(`${a.name} casts ${s.name}${o.free ? "" : ` (${ORD[o.slot]} level)`}!`, { actor: a });

      if (s.smite.replace) s.smite.replace(h, o.slot);
      if (s.smite.dice !== "0") {
        h.extraDamage.push({ expr: D().addDice(s.smite.dice, (s.smite.upcastDice || 0) * (o.slot - s.level)), type: s.smite.type, label: s.name });
        if (s.id === "divine-smite" && undeadOrFiend) h.extraDamage.push({ expr: "1d8", type: "radiant", label: "vs. Undead/Fiend" });
      }
      if (s.smite.rider) {
        const dc = s.casting(a).dc;
        h.afterDamage.push(async () => { battle.beginSpell(a, s, o.slot); try { await s.smite.rider(battle, a, target, o.slot, dc); } finally { battle.endSpell(); } });
      }
      await battle.runHooks("afterSmite", a, target, o.slot, h);
    }
  }]);

  Arena.Spells.finalize();
})();
