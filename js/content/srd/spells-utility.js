/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const D = () => Arena.Dice, R = () => Arena.Rules, G = () => Arena.Geometry;
  const { saveSpell, buffSpell, base, inRange, areaMethods } = Arena.Spells.builders;
  const cap = s => s[0].toUpperCase() + s.slice(1);

  const LEVITATE = {
    name: "Levitating", levitates: true,
    text: "Hangs in the air. It can only move by pushing off a wall or the ceiling (climbing: double cost); if it cast the spell on itself, it can rise or sink up to 20 ft as part of its move. Floats gently down when the spell ends.",
    onRemove(battle, c) {
      if (!Arena.Geometry.aloft(c) || R().canFly(c)) return;
      c.z = battle.grid.standZ(c.x, c.y, c.size);
      if (!battle.canStandAt(c, c.x, c.y, 0)) { const spot = battle.nearestFreeSquare(c); if (spot) { c.x = spot.x; c.y = spot.y; } }
      battle.log(`${c.name} floats down to the ground.`, { actor: c });
    }
  };

  function levitateHeights(battle, t, lo, hi) {
    const out = [];
    for (let h = lo; h <= hi; h += 5) {
      const z = (t.z || 0) + h;
      if (z < 0 || z > battle.grid.maxZ(t.size)) continue;
      if (h === 0 || battle.canStandAt(t, t.x, t.y, z)) out.push(h);
    }
    return out;
  }

  const metalWeapons = c => c.actions.filter(a => c.kind === "hero"
    ? a.weapon && !a.weapon.unarmed && !/club|quarterstaff|sling|bow|dart|net|whip|blowgun/i.test(a.weapon.name)
    : /sword|axe|mace|spear|pike|halberd|glaive|dagger|scimitar|rapier|trident|morningstar|flail|hammer|lance|javelin|sickle|scythe/i.test(a.name));
  function hasMetal(c) {
    return (c.kind === "hero" && !!c.template.metalArmor) || metalWeapons(c).length > 0;
  }

  async function heatedObject(battle, actor, t) {
    const weapons = [...new Map(metalWeapons(t).map(a => [a.weapon?.name || a.name, a])).values()];
    const opts = [...(t.kind === "hero" && t.template.metalArmor ? [{ id: "armor", label: "Its metal armor" }] : []), ...weapons.map(a => ({ id: a.id, label: a.weapon?.name || a.name }))];
    if (!opts.length) return null;

    const id = opts.length === 1 ? opts[0].id : await battle.ask(actor, { title: "Heat Metal", text: `Which of ${t.name}'s metal objects?`, options: opts.map((o, i) => ({ ...o, primary: i === 0 })), ai: () => opts[0].id }) || opts[0].id;
    if (id === "armor") return { kind: "armor", name: "armor" };
    const w = weapons.find(a => a.id === id) || weapons[0];
    return { kind: "weapon", weaponId: w.id, name: w.weapon?.name || w.name };
  }

  Arena.Effects.add({

    heatDropped: {
      name: "Dropped Weapon", tone: "bad", label: e => `Dropped ${e.data.name}`,
      text: "It dropped its red-hot weapon (Heat Metal); picking it up takes its free object interaction within 5 ft of where it fell.",
      blocksAction: (a, e) => (a.id === e.data.weaponId || (a.weapon && a.weapon.name === e.data.name)) && `The ${e.data.name} is on the ground`,
      grantsActions: e => [{
        id: "pick-up-dropped", name: `Pick Up the ${e.data.name}`, cost: "free", tags: ["basic"], target: { type: "none" },
        text: "Pick up the weapon you dropped (your free object interaction; within 5 ft of where it fell). If it's still red-hot, the next burn hits you again.",
        usable: (b, c) => c.turn?.used?.interact ? "Already interacted with an object this turn" : b.distance(c, { x: e.data.x, y: e.data.y, z: 0, size: 1 }) > 5 ? "Too far from it" : true,
        async run(b, c) { if (c.turn?.used) c.turn.used.interact = true; b.removeEffect(c, e); b.log(`${c.name} picks up the ${e.data.name}.`, { actor: c }); },

        estimate: (b, c) => b.byId(e.sourceId)?.concentration?.name === "Heat Metal" ? 0 : 6
      }]
    },
    hotMetal: {
      name: "Heat Metal", tone: "bad",
      text: "Its metal gear is red-hot: Disadvantage on attack rolls and ability checks until the start of the caster's next turn (it didn't drop the object).",
      attackerMods(ctx) { ctx.dis("Heat Metal"); },
      checkMods(ctx) { ctx.dis("Heat Metal"); }
    },
    heatingMetal: {
      name: "Heat Metal (caster)", tone: "good",
      text: "Can make the heated object burn again with a Bonus Action.",
      grantsActions: (e) => [{
        id: "heat-metal-again", name: "Heat Metal: burn again", cost: "bonus", tags: ["spell-sustain"], target: { type: "none" },
        text: "The heated object deals its damage again.",
        usable: (b, a) => {
          if (a.turn?.heatMetalCast) return "Only on your later turns";
          const t = b.byId(e.data.targetId); return t && !t.dead && b.distance(a, t) <= 60 ? true : "The target is out of range";
        },
        async run(battle, actor) { await heatMetal(battle, actor, battle.byId(e.data.targetId), e.data.dice, e.data.dc, e.data.object); },
        estimate: () => 8
      }]
    },
    enlarged2: {
      name: "Enlarged", tone: "good",
      text: "One size larger, Advantage on Strength checks and saves, weapon attacks deal an extra 1d4 damage.",
      saveMods(ctx) { if (ctx.ability === "str") ctx.adv("Enlarged"); },
      checkMods(ctx) { if (ctx.ability === "str") ctx.adv("Enlarged"); },
      onAttackHit(h) { if (h.opts.isWeapon || h.opts.isUnarmed) h.extraDamage.push({ expr: "1d4", type: h.main.type, label: "Enlarge" }); },
      onRemove(battle, c, e) { battle.resize(c, e.data.oldSize); }
    },
    reduced: {
      name: "Reduced", tone: "bad",
      text: "One size smaller, Disadvantage on Strength checks and saves, weapon attacks deal 1d4 less damage (minimum 1).",
      saveMods(ctx) { if (ctx.ability === "str") ctx.dis("Reduced"); },
      checkMods(ctx) { if (ctx.ability === "str") ctx.dis("Reduced"); },
      onAttackHit(h) { if (h.opts.isWeapon || h.opts.isUnarmed) h.flatDamage.push({ value: -D().roll("1d4").total, type: h.main.type, label: "Reduce", floor1: true }); },
      onRemove(battle, c, e) { battle.resize(c, e.data.oldSize); }
    },
    flying: {
      name: "Fly", tone: "good",
      flySpeed: 60, hover: true,
      text: "A 60 ft Fly Speed, and it can hover. When the spell ends it falls if it's still aloft."
    },

    levitating: { ...LEVITATE, tone: "good" },
    levitated: { ...LEVITATE, tone: "bad" },

    jumping: { name: "Jump", tone: "good", jumpBoost: true, text: "Once on each of its turns, it can jump up to 30 ft by spending only 10 ft of movement." },
    levitateControl: {
      name: "Levitate (caster)", tone: "good",
      text: "Can raise or lower the levitating creature up to 20 ft with a Magic action.",
      grantsActions: (e) => [{
        id: "levitate-move", name: "Levitate: raise or lower", cost: "action", tags: ["spell-sustain"], target: { type: "none" },
        text: "Move the levitating creature up to 20 ft up or down (it must stay within 60 ft).",
        usable: (b, a) => { const t = b.byId(e.data.targetId); return t && !t.dead && R().levitation(t) ? (b.distance(a, t) <= 60 ? true : "Out of range") : "No one levitating"; },
        async run(battle, actor) {
          const t = battle.byId(e.data.targetId);
          const opts = levitateHeights(battle, t, -20, 20).filter(h => h !== 0);
          if (!opts.length) return battle.log(`${t.name} can't move up or down from there.`, { actor });
          const hostile = battle.hostile(actor, t);
          const best = hostile ? Math.max(...opts) : Math.min(...opts);
          const pick = Number(await battle.ask(actor, { title: "Levitate", text: `Move ${t.name} (now ${t.z || 0} ft up):`, options: opts.map(h => ({ id: String(h), label: h > 0 ? `${h} ft up` : `${-h} ft down`, primary: h === best })), ai: () => String(best) }));
          t.z = (t.z || 0) + pick;
          battle.log(`${actor.name} ${pick > 0 ? "raises" : "lowers"} ${t.name} ${Math.abs(pick)} ft.`, { actor });
          battle.changed();
        },
        estimate: () => 0
      }]
    },
    retreating: {
      name: "Expeditious Retreat", tone: "good",
      text: "Can Dash as a Bonus Action.",
      grantsActions: () => [{
        id: "retreat-dash", name: "Dash (Expeditious Retreat)", cost: "bonus", tags: ["spell-sustain"], target: { type: "none" },
        text: "Take the Dash action.",
        async run(battle, actor) { actor.turn.dashFeet += R().speed(actor); battle.log(`${actor.name} dashes.`, { actor }); },
        estimate: () => 0
      }]
    },
    wardingBond: {
      name: "Warding Bond", tone: "good", acBonus: 1,
      text: "+1 AC and saves, Resistance to all damage; the caster takes the same damage it does. Ends if they're more than 60 ft apart.",
      saveMods(ctx) { ctx.flatBonus.push({ value: 1, label: "Warding Bond" }); },
      resist: () => ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"],
      async onDamaged(battle, c, dealt, opts, e) {
        const caster = battle.byId(e.sourceId);
        if (!caster || caster.dead || caster.hp <= 0) { battle.removeEffect(c, e); return; }
        if (battle.distance(caster, c) > 60) { battle.removeEffect(c, e); battle.log(`The Warding Bond between ${caster.name} and ${c.name} breaks (too far apart).`, {}); return; }
        await battle.dealDamage(caster, dealt, null, { detail: `Warding Bond with ${c.name}`, reflected: true });
      }
    },
    sanctuary: {
      name: "Sanctuary", tone: "good",
      text: "A creature that attacks it or aims a damaging spell at it (not an area) must make a Wisdom save first, or the attack or spell is lost. Ends if it makes an attack roll, casts a spell, or deals damage.",
      wardsSpells: true,
      async beforeTargeted(battle, attacker, target, e) {
        if (!battle.hostile(attacker, target)) return true;
        const s = await battle.savingThrow(attacker, "wis", e.data.dc, { label: "Sanctuary", by: battle.byId(e.sourceId) });
        return s.success;
      },
      endsOnAttack: true
    },
    poisonWarded: {
      name: "Protection from Poison", tone: "good",
      text: "Advantage on saves against being Poisoned, and Resistance to Poison damage.",
      resist: () => ["poison"],
      saveMods(ctx) { if (ctx.against === "poisoned") ctx.adv("Protection from Poison"); }
    },
    blindedSpell: {
      name: "Blinded (spell)", tone: "bad", condition: true, conditionKey: "blinded",
      text: "Can't see: its attacks have Disadvantage; attacks against it have Advantage.",
      attackerMods(ctx) { ctx.dis("attacker is Blinded"); },
      targetMods(ctx) { ctx.adv("target is Blinded"); }
    },

    mindSpiked: {
      name: "Mind Spike", tone: "bad", knownToSource: true,
      text: "The caster always knows where it is: it can't hide from the caster, and being Invisible gives it nothing against the caster."
    },
    cloudkillDrift: {
      name: "Cloudkill", tone: "good",
      text: "The poison cloud drifts 10 ft away from you at the start of each of your turns.",
      onTurnStart(battle, c, e) {
        const z = battle.zones.find(x => x.id === e.data.zoneId);
        if (!z) return;

        const G = Arena.Geometry, from = G.cellCenter(c.x, c.y), at = G.cellCenter(z.x, z.y);
        const vx = at.x - from.x, vy = at.y - from.y;
        const to = G.rayCells(z, vx || vy ? vx : 1, vy, 2).pop() || z;
        z.x = Math.max(0, Math.min(battle.grid.width - 1, to.x));
        z.y = Math.max(0, Math.min(battle.grid.height - 1, to.y));
        battle.log("The Cloudkill drifts away.", {});
        battle.changed();
      }
    }
  });

  function restorations(t) {
    const out = [], key = e => Arena.Effects.def(e.key).conditionKey || e.key;
    for (const k of ["petrified", "charmed"]) {
      const e = t.effects.find(x => key(x) === k);
      if (e) out.push({ id: k, label: `End ${Arena.Effects.def(e.key).name}`, apply: b => { b.removeEffect(t, e); b.log(`${t.name} is no longer ${Arena.Effects.def(e.key).name}.`, {}); } });
    }
    const curse = t.effects.find(e => Arena.Effects.def(e.key).curse);
    if (curse) out.push({ id: "curse", label: `End a curse (${Arena.Effects.def(curse.key).name})`, apply: b => { b.removeEffect(t, curse); b.log(`${t.name} is freed of ${Arena.Effects.def(curse.key).name}.`, {}); } });
    if (t._maxHpLost > 0) out.push({ id: "maxhp", label: `Restore its Hit Point maximum (+${t._maxHpLost})`, apply: b => b.restoreMaxHp(t) });
    if (R().exhaustionLevel(t)) out.push({ id: "exhaustion", label: "Remove 1 Exhaustion level", apply: b => b.removeExhaustion(t, 1) });
    for (const [ab, n] of Object.entries(t._abilityLost || {})) if (n > 0) out.push({ id: "ability-" + ab, label: `Restore its ${R().ABILITY_NAMES[ab]} (+${n})`, apply: b => b.restoreAbility(t, ab) });
    return out;
  }

  async function heatMetal(battle, actor, t, dice, dc, object = { kind: "armor" }) {
    if (!t || t.dead) return;
    if (object.kind === "weapon" && t.effects.some(x => x.key === "heatDropped" && x.sourceId === actor.id)) { battle.log(`The red-hot ${object.name} lies on the ground: it burns no one.`, { actor }); return; }
    const r = D().roll(dice);
    await battle.dealDamage(t, r.total, "fire", { attacker: actor, detail: `Heat Metal: ${r.text}`, source: Arena.Spells.byId["heat-metal"] });
    if (t.dead) return;
    const s = await battle.savingThrow(t, "con", dc, { label: "Heat Metal", by: actor });
    if (!s.success && object.kind === "weapon") {
      battle.addEffect(t, "heatDropped", { source: actor, data: { weaponId: object.weaponId, name: object.name, x: t.x, y: t.y } });
      battle.log(`${t.name} drops the red-hot ${object.name}.`, { actor: t });
    } else battle.addEffect(t, "hotMetal", { source: actor, ends: { id: actor.id, at: "start" } });
  }

  function cellZone(battle, actor, spell, sel, o) {
    const cells = spell.areaCells(battle, actor, sel.point);
    return battle.addZone({ owner: actor, cells, name: spell.name, affectsAll: true, slows: true, obscures: o.obscures, concentration: !!o.concentration, endTurn: o.endTurn, startTurn: o.startTurn, onHit: o.onHit });
  }

  const list = [
    {
      ...base({ name: "Grease", level: 1, text: "Slick grease covers a 10-foot square within 60 ft for 1 minute: Difficult Terrain. A creature there when it appears, or that enters it or ends its turn there, makes a Dexterity save or falls Prone." }),
      ...areaMethods({ shape: "square", size: 10, range: 60 }),
      tags: ["spell", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} DEX · Prone, difficult terrain`; },
      async run(battle, actor, sel) {
        const dc = this.casting(actor).dc;
        const z = cellZone(battle, actor, this, sel, {
          onHit: async (b, t) => { if (R().hasEffect(t, "prone")) return; const s = await b.savingThrow(t, "dex", dc, { label: "Grease", against: "prone", by: actor }); if (!s.success) { b.addEffect(t, "prone", { source: actor }); b.log(`${t.name} slips and falls.`, {}); } }
        });
        battle.log(`${actor.name} casts Grease.`, { actor });
        for (const t of [...battle.combatants]) if (!t.dead && battle.inZone(z, t)) await battle.zoneHit(z, t);
      },
      estimate(battle, actor, sel) { return this.affected(battle, actor, sel).reduce((s, t) => s + (battle.hostile(actor, t) ? 3 * battle.failChance(t, "dex", this.casting(actor).dc) : -3), 0); }
    },
    {
      ...base({ name: "Web", level: 2, concentration: true, text: "Concentration. Sticky webs fill a 20-foot cube within 60 ft: Difficult Terrain and Lightly Obscured. A creature that starts its turn there or enters it makes a Dexterity save or is Restrained while it stays in the webs; it can use an action to try a Strength (Athletics) check against your spell save DC to break free." }),
      ...areaMethods({ shape: "square", size: 20, range: 60 }),
      tags: ["spell", "concentration", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} DEX · Restrained`; },
      async run(battle, actor, sel) {
        const dc = this.casting(actor).dc;
        const z = cellZone(battle, actor, this, sel, {
          concentration: true, endTurn: false, startTurn: true, obscures: "light",
          onHit: async (b, t) => {
            if (t.effects.some(e => e.key === "restrained" && e.data?.webZone === z.id)) return;

            if (t.features?.some(f => f.ignoresWebs)) return;
            const s = await b.savingThrow(t, "dex", dc, { label: "Web", against: "restrained", by: actor });
            if (s.success) return;
            const e = b.addEffect(t, "restrained", { source: actor, data: { name: "Web", webZone: z.id, escape: [{ ability: "str", skill: "athletics", dc, label: "Tear free" }] } });
            if (e && actor.concentration?.name === "Web") actor.concentration.links.push({ target: t, effect: e });
            if (e) b.log(`${t.name} is stuck in the web.`, {});
          }
        });
        battle.startConcentration(actor, "Web", []);
        battle.log(`${actor.name} casts Web.`, { actor });
      },
      estimate(battle, actor, sel) { return actor.concentration ? 0 : this.affected(battle, actor, sel).reduce((s, t) => s + (battle.hostile(actor, t) ? 5 * battle.failChance(t, "dex", this.casting(actor).dc) : -5), 0); }
    },
    {
      ...base({ name: "Heat Metal", level: 2, concentration: true, text: "Concentration. A metal weapon or a suit of Medium or Heavy metal armor a creature within 60 ft holds or wears glows red-hot: 2d8 Fire damage now, and again as a Bonus Action on each of your later turns. After the damage, it makes a Constitution save or drops the object if it can (a weapon; armor can't be dropped in a fight). If it doesn't drop it, it has Disadvantage on attack rolls and ability checks until the start of your next turn. A dropped weapon burns no one until it's picked up again. +1d8 per slot level above 2nd." }),
      target: { type: "creature", who: "enemy", range: 60 },
      summary: () => "2d8 fire each turn, Disadvantage on a failed Con save",
      validTarget: (b, a, t, from) => !hasMetal(t) ? "No metal gear" : inRange(b, a, t, 60, from),
      async run(battle, actor, sel) {
        const t = sel.targets[0], dice = `${(sel.slotLevel || 2)}d8`, dc = this.casting(actor).dc;
        const object = await heatedObject(battle, actor, t) || { kind: "armor", name: "armor" };
        battle.log(`${actor.name} casts Heat Metal on ${t.name}'s ${object.name}.`, { actor });
        battle.endConcentration(actor, "switching to Heat Metal");
        battle.startConcentration(actor, "Heat Metal", []);
        const e = battle.addEffect(actor, "heatingMetal", { source: actor, data: { targetId: t.id, dice, dc, object } });
        if (e) actor.concentration.links.push({ target: actor, effect: e });
        if (actor.turn) actor.turn.heatMetalCast = true;
        await heatMetal(battle, actor, t, dice, dc, object);
      },
      estimate: (b, a) => a.concentration ? 0 : 12
    },
    {
      ...base({ name: "Enlarge/Reduce", level: 2, concentration: true, text: "Concentration. A creature within 30 ft grows or shrinks one size (an unwilling one makes a Constitution save). Enlarged: Advantage on Strength checks and saves, +1d4 weapon damage. Reduced: Disadvantage on them, −1d4 weapon damage (minimum 1)." }),
      target: { type: "creature", who: "any", range: 30 },
      summary: () => "Grow or shrink a creature",
      validTarget: (b, a, t, from) => inRange(b, a, t, 30, from),
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        const grow = !battle.hostile(actor, t);
        if (!grow) {
          const s = await battle.savingThrow(t, "con", this.casting(actor).dc, { label: "Reduce", by: actor });
          if (s.success) { battle.log(`${t.name} resists shrinking.`, {}); return; }
        }
        const old = t.size;
        const size = grow ? old + 1 : Math.max(1, old - 1);
        if (grow && !battle.resize(t, size)) battle.log(`There's no room for ${t.name} to grow; it stays its size but still gains the other benefits.`, {});
        else if (!grow) battle.resize(t, size);
        const e = battle.addEffect(t, grow ? "enlarged2" : "reduced", { source: actor, data: { oldSize: old } });
        battle.startConcentration(actor, "Enlarge/Reduce", [{ target: t, effect: e }]);
        battle.log(`${actor.name} ${grow ? "enlarges" : "shrinks"} ${t.name}.`, { actor });
      },
      estimate(battle, actor, sel) {
        const t = sel.targets[0];
        if (actor.concentration || t.effects.some(e => e.key === "enlarged2" || e.key === "reduced")) return 0;
        return battle.hostile(actor, t) ? 4 * battle.failChance(t, "con", this.casting(actor).dc) : t.attacksPerAction * 2.5;
      }
    },
    buffSpell({
      name: "Fly", level: 3, range: 5, effect: "flying", count: slot => slot - 2, concentration: true, value: 1,
      summary: "60 ft fly speed (as walking)",
      text: "Concentration. A creature you touch gains a 60 ft fly speed. One more creature per slot level above 3rd. (Flight is treated as walking in the arena.)",
      aiWhen: () => false
    }),
    {
      ...base({ name: "Levitate", level: 2, concentration: true, text: "Concentration, 10 minutes. A creature you can see within 60 ft rises up to 20 ft and hangs there (an unwilling one makes a Constitution save to resist). It can only move by pushing off a wall or the ceiling, as climbing. If it's you, you can rise or sink up to 20 ft as part of your move; otherwise a Magic action raises or lowers it up to 20 ft. When the spell ends it floats gently down." }),
      tags: ["spell", "concentration", "save"],
      target: { type: "creature", who: "any", range: 60 },
      summary(actor) { return this.target.type === "self" ? "Rise up to 20 ft and hang there" : `Lift a creature 20 ft · DC ${this.casting(actor).dc} CON if unwilling`; },
      validTarget(battle, actor, t, from) {
        if (!R().isActive(t)) return "Target is down";
        if (R().levitation(t)) return "Already levitating";
        return inRange(battle, actor, t, 60, from);
      },
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        if (!t) return;
        battle.log(`${actor.name} casts Levitate${t === actor ? "" : ` on ${t.name}`}.`, { actor });
        if (battle.hostile(actor, t)) {
          const s = await battle.savingThrow(t, "con", this.casting(actor).dc, { label: "Levitate", by: actor });
          if (s.success) return battle.log(`${t.name} stays on the ground.`, { actor });
        }
        const self = t === actor;
        const e = battle.addEffect(t, battle.hostile(actor, t) ? "levitated" : "levitating", { source: actor, data: { self } });
        if (!e) return;
        const links = [{ target: t, effect: e }];
        if (!self) links.push({ target: actor, effect: battle.addEffect(actor, "levitateControl", { source: actor, data: { targetId: t.id } }) });
        if (!this.noConcentration) battle.startConcentration(actor, "Levitate", links);
        const opts = levitateHeights(battle, t, 5, 20);
        if (opts.length) {
          const best = Math.max(...opts);
          const rise = Number(await battle.ask(actor, { title: "Levitate", text: `How high does ${t.name} rise?`, options: opts.map(h => ({ id: String(h), label: `${h} ft`, primary: h === best })), ai: () => String(best) }));
          t.z = (t.z || 0) + rise;
          battle.log(`${t.name} rises ${rise} ft into the air.`, { actor });
        }
        battle.changed();
      },
      estimate(battle, actor, sel) {
        const t = sel.targets[0];
        if (!t || actor.concentration || !battle.hostile(actor, t) || R().canFly(t) || R().levitation(t)) return 0;

        if (t.actions.some(a => a.tags?.includes("ranged") || (a.tags?.includes("spell") && a.target?.range > 5))) return 0;
        const dmg = t.actions.filter(a => a.weapon).reduce((m, a) => Math.max(m, D().average(a.weapon.damage || "0")), 0) * (t.attacksPerAction || 1);
        return battle.failChance(t, "con", this.casting(actor).dc) * dmg * 2;
      }
    },
    buffSpell({
      name: "Jump", level: 1, cost: "bonus", range: 5, effect: "jumping", count: slot => slot, value: 0.5,
      summary: "Jump 30 ft for 10 ft of movement",
      text: "Bonus Action, 1 minute. A willing creature you touch can, once on each of its turns, jump up to 30 ft by spending only 10 ft of movement (player characters: the Long Jump action). One more creature per slot level above 1st.",
      aiWhen: () => false
    }),
    {
      ...buffSpell({
        name: "Expeditious Retreat", level: 1, cost: "bonus", self: true, effect: "retreating", concentration: true, value: 0,
        summary: "Dash now and as a Bonus Action",
        text: "Bonus Action, concentration. You Dash as part of casting it, and can Dash as a Bonus Action on each of your turns for 10 minutes.",
        after: async (battle, actor) => { if (actor.turn) actor.turn.dashFeet += R().speed(actor); },
        aiWhen: () => false
      })
    },
    {
      ...buffSpell({
        name: "Warding Bond", level: 2, range: 5, effect: "wardingBond", value: 5,
        summary: "+1 AC and saves, resistance; you share its damage",
        text: "You touch another creature: it gains +1 AC and saves and Resistance to all damage, and you take the same damage it takes. Ends if you're more than 60 ft apart or you drop to 0 HP."
      }),
      validTarget: (b, a, t, from) => t === a ? "Not yourself" : t.effects.some(e => e.key === "wardingBond") ? "Already bonded" : inRange(b, a, t, 5, from)
    },
    {
      ...buffSpell({
        name: "Sanctuary", level: 1, cost: "bonus", range: 30, effect: "sanctuary", value: 2,
        data: (actor, slot, spell) => ({ dc: R().casting(actor, spell).dc }),
        summary: "Attackers must pass a Wisdom save",
        text: "Bonus Action. A creature within 30 ft is warded for 1 minute: anyone who targets it with an attack must first make a Wisdom save, or the attack is lost. The same goes for a damaging spell aimed at it, like Magic Missile or Sacred Flame (areas of effect aren't stopped). It ends if the warded creature makes an attack roll, casts a spell, or deals damage.",
        aiWhen: (b, a) => b.alliesOf(a, true).some(x => x.hp > 0 && R().isBloodied(x))
      })
    },
    {
      ...buffSpell({
        name: "Protection from Poison", level: 2, range: 5, effect: "poisonWarded", value: 1.5,
        summary: "Cures Poisoned; poison resistance",
        text: "A creature you touch stops being Poisoned, and for 1 hour has Advantage on saves against being Poisoned and Resistance to Poison damage.",
        after: async (battle, actor, sel) => { for (const t of sel.targets) for (const e of t.effects.filter(x => (Arena.Effects.def(x.key).conditionKey || x.key) === "poisoned")) battle.removeEffect(t, e); }
      }),
      estimate: (b, a, sel) => sel.targets.reduce((s, t) => s + (R().hasEffect(t, "poisoned") ? 6 : 0), 0)
    },
    {
      ...base({ name: "Greater Restoration", level: 5, range: 5, text: "Touch a creature to remove one of these from it: 1 Exhaustion level, the Charmed or Petrified condition, a curse, a reduction of one ability score, or a reduction of its Hit Point maximum." }),
      tags: ["spell", "heal"],
      target: { type: "creature", who: "ally", range: 5 },
      summary: () => "Ends Charmed, Petrified, a curse, 1 Exhaustion level or a drain",
      validTarget(b, a, t, from) { return !restorations(t).length ? "Nothing to cure" : inRange(b, a, t, 5, from); },
      async run(battle, actor, sel) {
        const t = sel.targets[0], opts = restorations(t);
        if (!opts.length) return;

        const id = opts.length === 1 ? opts[0].id : await battle.ask(actor, { title: "Greater Restoration", text: `What do you remove from ${t.name}?`, options: opts.map((o, i) => ({ id: o.id, label: o.label, primary: i === 0 })), ai: () => opts[0].id });
        const pick = opts.find(o => o.id === id) || opts[0];
        battle.log(`${actor.name} casts Greater Restoration on ${t.name}.`, { actor });
        pick.apply(battle);
      },
      estimate: (b, a, sel) => restorations(sel.targets[0]).length ? 8 : 0
    },
    saveSpell({
      name: "Blindness/Deafness", level: 2, range: 120, ability: "con", count: slot => slot - 1,
      condition: { key: "blindedSpell", saveEnds: true }, conditionValue: 8,
      text: "A creature within 120 ft makes a Constitution save or is Blinded (or Deafened, your choice; the arena uses Blinded) for 1 minute, repeating the save at the end of each of its turns. One more target per slot level above 2nd."
    }),
    saveSpell({
      name: "Mind Spike", level: 2, range: 120, ability: "wis", damage: "3d8", type: "psychic", half: true, upcastDice: 1, concentration: true,
      condition: { key: "mindSpiked" }, conditionValue: 2,
      text: "Concentration. A creature within 120 ft makes a Wisdom save: 3d8 Psychic damage, half on a success; on a failure you always know where it is (it can't hide from you, and being Invisible gives it nothing against you). +1d8 per slot level above 2nd."
    }),
    {
      ...base({ name: "Cloudkill", level: 5, concentration: true, text: "Concentration. A 20-foot-radius sphere of poison fog within 120 ft. A creature makes a Constitution save when the fog appears around it, when it enters it, or when it ends its turn there: 5d8 Poison damage, half on a success (once per turn). The fog drifts 10 ft away from you at the start of each of your turns. +1d8 per slot level above 5th." }),
      ...areaMethods({ shape: "sphere", radius: 20, range: 120 }),
      tags: ["spell", "concentration", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} CON · 5d8 poison zone`; },
      async run(battle, actor, sel) {
        const dc = this.casting(actor).dc;
        const z = battle.addZone({ owner: actor, x: sel.point.x, y: sel.point.y, radius: 20, name: "Cloudkill", obscures: "heavy", save: { ability: "con", dc }, damage: `${sel.slotLevel || 5}d8`, type: "poison", half: true, concentration: true, affectsAll: true });
        const e = battle.addEffect(actor, "cloudkillDrift", { source: actor, data: { zoneId: z.id } });
        battle.startConcentration(actor, "Cloudkill", [{ target: actor, effect: e }]);
        battle.log(`${actor.name} casts Cloudkill.`, { actor });
        for (const t of [...battle.combatants]) if (!t.dead && battle.inZone(z, t)) await battle.zoneHit(z, t);
      },
      estimate(battle, actor, sel) { return actor.concentration ? 0 : this.affected(battle, actor, sel).reduce((s, t) => s + (battle.hostile(actor, t) ? 22 * 0.7 * 2 : -30), 0); }
    }
  ];

  Arena.Spells.add(list);
})();
