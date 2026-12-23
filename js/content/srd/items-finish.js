/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice, G = () => Arena.Geometry, V = () => Arena.Vision;
  const I = Arena.Items;
  const isType = (c, word) => new RegExp(word, "i").test(c.template?.type || "");
  const withItem = (h, id) => h.opts.source?.weapon?.item === id;
  const fleeTurn = (...a) => Arena.Spells.helpers.fleeTurn(...a);
  const { saveSpell, areaMethods } = Arena.Spells.builders;
  const fixedDc = dc => () => ({ dc, mod: 0, attack: 0 });

  Arena.Effects.add({
    terrorFlee: {
      name: "Frightened (Mace of Terror)", tone: "bad", condition: true, conditionKey: "frightened", noOpportunityAttacks: true,
      text: "Frightened: it spends its turns getting as far from the mace's wielder as it can (Dash, or breaking free if held; Dodge if there's nowhere to go) and makes no Opportunity Attacks. It repeats the save at the end of each turn.",
      attackerMods(ctx) { ctx.dis("attacker is Frightened"); },
      checkMods(ctx) { ctx.dis("Frightened"); },
      overrideTurn(battle, c, e) { return fleeTurn(battle, c, battle.byId(e.sourceId), { stuck: "dodge" }); }
    },

    itemZone: {
      name: "Item area", tone: "neutral", label: e => e.data.name || "Item area",
      text: "An area made by a magic item; it lasts while this does.",
      onRemove(battle, c, e) { const z = battle.zones.find(x => x.id === e.data.zoneId); if (z) battle.removeZone(z); }
    },
    alertAura: {
      name: "Rod of Alertness planted", tone: "good",
      text: "The rod stands in the ground, shining: you and your allies in its Bright Light (60 ft) have +1 to AC and saving throws.",
      allyAcBonus(c, ally) { const e = ally.effects.find(x => x.key === "alertAura"); return e && G().distanceFt(c, { x: e.data.x, y: e.data.y, size: 1 }) <= 60 ? 1 : 0; },
      allySaveMods(ctx, ally, e) { if (G().distanceFt(ctx.creature, { x: e.data.x, y: e.data.y, size: 1 }) <= 60) ctx.flatBonus.push({ value: 1, label: "Rod of Alertness" }); },
      onRemove(battle, c, e) { const z = battle.zones.find(x => x.id === e.data.zoneId); if (z) battle.removeZone(z); }
    },

    berserk: {
      name: "Berserk (Berserker Axe)", tone: "bad", curse: true,
      text: "Berserk: on each of its turns it moves as close as it can to the nearest creature it can see (friend or foe) and attacks it with the axe. It ends when the creature starts a turn with no one it can see within 60 ft.",
      async overrideTurn(battle, c, e) {
        const near = () => battle.combatants.filter(o => o !== c && !o.dead && !R().isRemoved(o) && battle.distance(c, o) <= 60 && Arena.Vision.canSee(battle, c, o));
        if (!near().length) { battle.removeEffect(c, e); battle.log(`${c.name}'s rage subsides.`, { actor: c }); return false; }
        const nearest = () => { const l = near(); if (!l.length) return null; const d = Math.min(...l.map(o => battle.distance(c, o))); const tied = l.filter(o => battle.distance(c, o) === d); return tied[D().die(tied.length) - 1]; };
        let t = nearest();
        const axe = c.actions.find(a => a.weapon?.item === "berserker-axe" && !a.weapon.thrown);
        const map = battle.movementMapFor(c);
        const spot = battle.bestSquare(c, map, p => -battle.distance(p, t));
        if (spot && battle.distance(spot, t) < battle.distance(c, t)) await battle.moveAlong(c, map.pathTo(spot.x, spot.y, spot.z));
        battle.log(`${c.name} rages at ${t.name}.`, { actor: c });
        for (let i = 0; i < 6 && axe && R().isActive(c); i++) {
          if (!t || t.dead || battle.distance(c, t) > (axe.weapon.reach || 5)) t = nearest();
          if (!t || battle.distance(c, t) > (axe.weapon.reach || 5) || battle.canUse(c, axe) !== true) break;
          await battle.perform(c, axe, { targets: [t] });
        }
        return true;
      }
    },

    batCloak: {
      name: "Cloak of the Bat", tone: "good",
      text: "In Dim Light or Darkness it can grip the cloak's edges and fly (40 ft). In Bright Light the flight is lost.",
      flySpeed: c => c._battle && Arena.Vision.lightAt(c._battle, c).level < 2 ? 40 : 0
    }
  });

  const swimmingBeast = t => isType(t, "beast") && R().swimSpeed(t) > 0 ? true : "Only a Beast with a Swim Speed";

  const keepZone = (b, owner, zone, name, ends) => b.addEffect(owner, "itemZone", { source: owner, ends, data: { zoneId: zone.id, name } });

  function squareOutside(b, zone, c) {
    let best = null;
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
      const x = c.x + dx, y = c.y + dy;
      if (!b.grid.inBounds(x, y) || !b.canStandAt(c, x, y) || b.inZone(zone, c, { x, y, z: c.z })) continue;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      if (!best || d < best.d) best = { x, y, d };
    }
    return best;
  }

  const features = [
    {
      id: "item-cape-of-the-mountebank", name: "Cape of the Mountebank", text: "Its Dimension Door leaves a puff of smoke behind (magic item).",
      afterCastSpell(battle, c, action) {
        if (action.id !== "dimension-door" || action.sourceLabel !== "Cape of the Mountebank" || !c._teleportedFrom) return;
        const from = c._teleportedFrom;
        const zone = battle.addZone({ owner: c, name: "smoke", cells: G().footprint(from.x, from.y, from.size || 1), obscures: "light", affectsAll: true, enter: false, endTurn: false });
        keepZone(battle, c, zone, "Mountebank's smoke", battle.untilEndOfNextTurn(c));
        battle.log(`A cloud of brimstone smoke hangs where ${c.name} stood.`, { actor: c });
      }
    }
  ];

  const RULES = {
    "mace-of-terror": {
      arena: "full", missing: undefined, base: { kind: "weapon", fixed: "mace" },
      compile(ctx, inst, api) {
        api.weapon({});
        const key = api.resource(3, "Mace of Terror charges");
        api.action(saveSpell({
          id: `terror-${inst.uid}`, name: "Mace of Terror: wave of terror", level: 0, isSpell: false, resource: key,
          ability: "wis", condition: { key: "terrorFlee", saveEnds: true }, conditionValue: 10, area: { shape: "emanation", radius: 30 },
          filter: (t, actor, b) => b.hostile(actor, t) ? true : "Not chosen",
          text: "Magic action, 1 charge: each creature of your choice within 30 ft makes a DC 15 Wisdom save or is Frightened for 1 minute: it spends its turns fleeing from you (Dash, no Opportunity Attacks) and repeats the save at the end of each turn."
        })).casting = fixedDc(15);
      }
    },
    "wand-of-fear": {
      arena: "full", missing: undefined,
      compile(ctx, inst, api) {
        api.resource(7, "Wand of Fear charges");
        api.spell("command", { cost: 1, dc: 15, options: ["flee", "grovel"], label: "Command: Flee or Grovel (Wand of Fear, 1 charge)" });

        api.spell("fear", { cost: 3, dc: 15, label: "Fear, 60-foot Cone (Wand of Fear, 3 charges)", override: areaMethods({ shape: "cone", size: 60 }) });
      }
    },
    "thunderous-greatclub": {
      arena: "partial", missing: "The object and structure damage, and the Earthquake's fissure.", base: { kind: "weapon", fixed: "greatclub" },
      scores: () => ({ set: { str: 20 } }),
      compile(ctx, inst, api) {
        api.weapon({ extraDamage: [{ expr: "1d8", type: "thunder", label: "Thunder" }] });
        api.action(saveSpell({
          id: `clap-${inst.uid}`, name: "Thunderous Greatclub: Clap of Thunder", level: 0, isSpell: false, resource: api.resource(1, "Clap of Thunder", "clap"),
          ability: "str", condition: { key: "prone" }, area: { shape: "cone", size: 30 },
          text: "Magic action, once per day: a 30-foot Cone, DC 15 Strength save or Prone."
        })).casting = fixedDc(15);
        api.action(saveSpell({
          id: `quake-${inst.uid}`, name: "Thunderous Greatclub: Earthquake", level: 0, isSpell: false, resource: api.resource(1, "Earthquake (greatclub)", "quake"),
          ability: "dex", condition: { key: "prone" }, area: { shape: "sphere", radius: 50, range: 5 }, who: "any",
          filter: t => (t.z || 0) > 0 ? "Not on the ground" : true,
          text: "Magic action, once per day: strike the ground next to you. Each creature on the ground within 50 ft of that point (you and your allies too) makes a DC 20 Dexterity save or falls Prone; one that is Concentrating also makes a DC 20 Constitution save or loses it.",
          after: async (b, a, sel, targets) => {
            for (const t of targets) {
              if (t.dead || !t.concentration) continue;
              const s = await b.savingThrow(t, "con", 20, { label: "Earthquake (Concentration)", by: a });
              if (!s.success) b.endConcentration(t, "the earthquake");
            }
          }
        })).casting = fixedDc(20);
      }
    },
    "hammer-of-thunderbolts": {
      arena: "full", missing: undefined, base: { kind: "weapon", filter: w => ["maul", "warhammer"].includes(w.id) },

      scores(inst, items = []) {
        const giver = items.filter(x => ["belt-of-giant-strength", "gauntlets-of-ogre-power"].includes(x.def.id)).map(x => x.def.scores?.(x.inst)?.set?.str || 0);
        return giver.length ? { set: { str: Math.min(30, Math.max(...giver) + 4) } } : null;
      },
      compile(ctx, inst, api) {
        const bane = (ctx.build.items || []).some(i => i.attuned && ["belt-of-giant-strength", "gauntlets-of-ogre-power"].includes(i.id));
        api.weapon({ bonus: 1, flags: { giantsBane: bane } });
        api.weapon({ bonus: 1, thrown: [20, 60], nameSuffix: "thrown, 1 charge", resource: api.resource(5, "Hammer of Thunderbolts charges"), thunderclap: true, flags: { giantsBane: bane } });
      },
      onAttackHit(h) {
        if (!withItem(h, "hammer-of-thunderbolts")) return;
        const w = h.opts.source.weapon;
        if (w.giantsBane && h.result.roll.value === 20 && isType(h.target, "giant")) {
          h.afterDamage.push(async () => {
            const s = await h.battle.savingThrow(h.target, "con", 17, { label: "Giant's Bane", by: h.attacker });
            if (!s.success) h.battle.instantDeath(h.target, `${h.target.name} is felled by the Hammer of Thunderbolts!`);
          });
        }
        if (!w.thunderclap) return;
        h.afterDamage.push(async () => {
          for (const t of h.battle.combatants.filter(c => !c.dead && c !== h.attacker && h.battle.distance(h.target, c) <= 30)) {
            const s = await h.battle.savingThrow(t, "con", 17, { label: "Thunderclap", by: h.attacker });
            if (!s.success) h.battle.addEffect(t, "stunned", { source: h.attacker, ends: h.battle.untilEndOfNextTurn(h.attacker) });
          }
        });
      }
    },
    "energy-bow": {
      arena: "partial", missing: "The Energy Ladder (climbing walls isn't on maps), and Arrow of Transport on objects.", base: { kind: "weapon", filter: w => ["longbow", "shortbow"].includes(w.id) },
      compile(ctx, inst, api) {
        api.weapon({ bonus: 1, type: "force" });
        api.weapon({ bonus: 1, type: "force", nameSuffix: "Arrow of Restraint", idSuffix: "restraint", flags: { restraint: true } });
        api.action({
          id: `transport-${inst.uid}`, name: "Energy Bow: Arrow of Transport", cost: "action", tags: ["item", "magic"], target: { type: "creature", who: "ally", range: 60 },
          text: "Magic action: shoot an ally you can see within 60 ft (Medium or smaller, and willing). It teleports to a space you can see within 10 ft of you.",
          validTarget: (b, a, t, from = a) => t === a ? "Not yourself" : (t.size ?? 1) > 1 ? "Only Medium or smaller" : b.distance({ ...a, x: from.x, y: from.y }, t) > 60 ? "Out of range" : Arena.Vision.canSee(b, a, t, { viewerAt: from }) ? true : "Can't see it",
          async run(b, a, sel) {
            const t = sel.targets[0];
            const ok = (x, y) => b.canStandAt(t, x, y, 0) && G().distanceFt(a, { x, y, size: t.size ?? 1 }) <= 10 && Arena.Vision.canSee(b, a, { ...t, x, y, z: 0 }) ? true : "Not a free space you can see within 10 ft";
            const near = Arena.Summons.spotNear(b, a, t.size ?? 1);
            const p = await b.pickSquare(a, { title: "Arrow of Transport", text: `Where does ${t.name} appear (within 10 ft of you)?`, valid: ok, optional: false, ai: () => near });
            if (!p || ok(p.x, p.y) !== true) { b.log(`The energy arrow fizzles: no room near ${a.name}.`, { actor: a }); return; }
            b.log(`${a.name}'s golden arrow whisks ${t.name} to ${a.name}'s side.`, { actor: a });
            await b.teleport(t, p.x, p.y, 0);
          },

          estimate: (b, a, sel) => { const t = sel.targets?.[0]; return t && t.hp < t.maxHp * 0.35 && b.enemiesOf(t).some(e => R().isActive(e) && b.distance(e, t) <= 5) ? 4 : 0; }
        });
      },
      onAttackHit(h) {
        if (!withItem(h, "energy-bow") || !h.opts.source.weapon.restraint) return;
        h.noDamage = true;
        h.afterDamage.push(async () => {
          const b = h.battle, t = h.target;
          const s = await b.savingThrow(t, "str", 15, { label: "Arrow of Restraint", against: "restrained", by: h.attacker });
          if (s.success) { b.log(`${t.name} shrugs off the golden bonds.`, { actor: h.attacker }); return; }
          b.addEffect(t, "restrained", { source: h.attacker, ends: b.oneMinute(h.attacker), data: { name: "Arrow of Restraint", escape: [{ ability: "str", skill: "athletics", dc: 20, label: "Break the bonds" }] } });
          b.log(`Golden bonds hold ${t.name} fast (Restrained).`, { actor: h.attacker });
        });
      }
    },
    "staff-of-swarming-insects": {
      arena: "partial", missing: "A strong wind (Gust of Wind) doesn't disperse the Insect Cloud; the 1-in-20 chance to lose the staff with its last charge.",
      compile(ctx, inst, api) {
        const key = api.resource(10, "Staff of Swarming Insects charges");
        api.spell("giant-insect", { cost: 4 }); api.spell("insect-plague", { cost: 5 });
        const cloud = a => b => b.zones.find(z => z.ownerId === a.id && z.name === "Insect Cloud");
        api.action({
          id: `insect-cloud-${inst.uid}`, name: "Staff of Swarming Insects: Insect Cloud", cost: "action", resource: key, tags: ["item", "magic"], target: { type: "none" },
          text: "Magic action, 1 charge: harmless insects fill a 30-foot Emanation around you (it moves with you) for 10 minutes. It's Heavily Obscured for everyone but you.",
          usable: (b, a) => cloud(a)(b) ? "The swarm is already around you" : true,
          async run(b, a) {
            b.addZone({ owner: a, follow: true, radius: 30, name: "Insect Cloud", obscures: "heavy", clearFor: [a.id], affectsAll: true, enter: false, endTurn: false });
            b.log(`A buzzing cloud of insects swirls up around ${a.name}.`, { actor: a });
          },

          estimate: (b, a) => cloud(a)(b) ? 0 : b.enemiesOf(a).filter(e => R().isActive(e) && b.distance(a, e) > 5 && b.distance(a, e) <= 120).length * 2
        });
      }
    },
    "cape-of-the-mountebank": {
      arena: "full", missing: undefined,
      compile(ctx, inst, api) { api.resource(1, "Cape of the Mountebank"); api.spell("dimension-door", { cost: 1 }); api.feature("item-cape-of-the-mountebank"); }
    },
    "ring-of-shooting-stars": {
      arena: "partial", missing: "Lightning Spheres, and Dancing Lights and Light (no light from the ring).",
      compile(ctx, inst, api) {
        const key = api.resource(6, "Ring of Shooting Stars charges");
        api.spell("faerie-fire", { cost: 1 });
        const area = areaMethods({ shape: "square", size: 15, range: 60 });
        api.action({
          ...area,
          id: `shooting-stars-${inst.uid}`, name: "Ring of Shooting Stars: Shooting Stars", cost: "action", tags: ["item", "magic", "save"], itemUid: inst.uid,
          text: "Magic action, 1 to 3 charges: one mote of light per charge, each at a point within 60 ft. Each creature in a 15-foot Cube there makes a DC 15 Dexterity save: 5d4 Radiant damage, half on a success.",
          usable: (b, a) => (a.resources[key]?.left || 0) > 0 ? true : "No charges left",
          summary: () => "DC 15 DEX · 5d4 radiant per mote, half on save",
          async run(b, a, sel) {
            const left = a.resources[key]?.left || 0;
            const n = left <= 1 ? 1 : Number(await b.ask(a, { title: "Shooting Stars", text: "How many motes (1 charge each)?", options: [1, 2, 3].filter(k => k <= left).map(k => ({ id: String(k), label: `${k} mote${k > 1 ? "s" : ""}`, primary: k === Math.min(3, left) })), ai: () => String(Math.min(3, left)) }));
            a.resources[key].left -= n;
            const points = [sel.point];
            for (let i = 1; i < n; i++) {
              const p = await b.pickSquare(a, { title: `Shooting Stars: mote ${i + 1}`, text: "Where does the next mote land (within 60 ft)?", optional: false,
                valid: (x, y) => b.grid.inBounds(x, y) && G().distanceFt(a, { x, y, size: 1 }) <= 60 ? true : "Out of range", ai: () => sel.point });
              points.push(p || sel.point);
            }
            b.log(`${a.name} looses ${n} shooting star${n > 1 ? "s" : ""} from the ring.`, { actor: a });
            for (const p of points) {
              const roll = D().roll("5d4");
              for (const t of this.affected(b, a, { ...sel, point: p })) {
                if (t.dead) continue;
                const s = await b.savingThrow(t, "dex", 15, { label: "Shooting Star", by: a });
                const dmg = b.saveDamage(t, roll.total, s.success, true, "dex");
                if (dmg > 0) await b.damage(t, { radiant: dmg }, { attacker: a, source: this, detail: roll.text });
              }
            }
          },
          estimate(b, a, sel) {
            const hit = this.affected(b, a, sel).filter(t => R().isActive(t));
            const n = Math.min(3, a.resources[key]?.left || 0);
            return n * (hit.filter(t => b.hostile(a, t)).length - 1.5 * hit.filter(t => !b.hostile(a, t)).length) * 9;
          }
        });
      }
    },
    "rod-of-alertness": {
      arena: "partial", missing: "Detect Evil and Good, Detect Magic and Detect Poison and Disease (not simulated), and sensing Invisible creatures in its light.",
      compile(ctx, inst, api) {
        api.resource(1, "Rod of Alertness");
        api.spell("see-invisibility", { cost: 0 });
        const key = api.resource(1, "Rod of Alertness: Protective Aura", "aura");
        api.action({
          id: `alert-aura-${inst.uid}`, name: "Rod of Alertness: Protective Aura", cost: "action", resource: key, tags: ["item", "magic"], target: { type: "none" },
          text: "Magic action, once per day: plant the rod in the ground where you stand. It sheds Bright Light for 60 ft (Dim Light 60 ft more) for 10 minutes; you and your allies in the Bright Light have +1 to AC and saving throws.",
          async run(b, a) {
            const zone = b.addZone({ owner: a, x: a.x, y: a.y, radius: 60, name: "Rod of Alertness", light: { bright: 60, dim: 60 }, affectsAll: true, enter: false, endTurn: false });
            b.addEffect(a, "alertAura", { source: a, data: { x: a.x, y: a.y, zoneId: zone.id } });
            b.log(`${a.name} plants the Rod of Alertness; it blazes with protective light.`, { actor: a });
          },
          estimate: (b, a) => b.alliesOf(a, true).filter(o => R().isActive(o) && b.distance(a, o) <= 60).length * (b.enemiesOf(a).some(e => R().isActive(e)) ? 1.5 : 0)
        });
      },
      initiativeMods(ctx) { ctx.advantage = true; ctx.notes.push("Rod of Alertness (Advantage)"); },
      checkMods(ctx) { if (ctx.skill === "perception") ctx.adv("Rod of Alertness"); }
    },
    "dwarven-plate": {
      arena: "full", missing: undefined, base: { kind: "armor", filter: w => ["half-plate-armor", "plate-armor"].includes(w.id) },
      compile(ctx, inst, api) {
        api.armor({ bonus: 2 });
        api.action({
          id: `dwarven-plate-${inst.uid}`, name: "Dwarven Plate: stand firm", cost: "reaction", trigger: "forcedMove", tags: ["item", "reaction"], target: { type: "none" },
          text: "Reaction when something pushes or pulls you along the ground: you're moved up to 10 ft less.",
          relevant: (b, me, info) => info.feet >= 5,
          prompt: (b, me, info) => `${me.name} is about to be ${info.pull ? "pulled" : "pushed"} ${info.feet} ft. Brace in the Dwarven Plate (10 ft less)?`,
          aiWants: () => true,
          async react(b, me, info) { info.feet = Math.max(0, info.feet - 10); b.log(`${me.name} braces in the dwarven plate${info.feet ? "" : " and doesn't budge"}.`, { actor: me }); },
          async run() {}
        });
      }
    },
    "bead-of-force": {
      arena: "partial", stack: true, missing: "Pushing or carrying the sphere: the trapped creatures stay where they are.",
      compile(ctx, inst, api) {
        const key = api.resource(Math.max(1, inst.qty || 1), "Beads of Force");
        let failed = new Set();
        api.action(saveSpell({
          id: `bead-force-${inst.uid}`, name: "Bead of Force", level: 0, isSpell: false, resource: key, who: "any",
          ability: "dex", damage: "5d4", type: "force", area: { shape: "sphere", radius: 10, range: 60 },
          text: "Magic action: throw it up to 60 ft. Each creature in a 10-foot-radius Sphere makes a DC 15 Dexterity save or takes 5d4 Force damage. A sphere of force then encloses the area for 1 minute: those who failed are trapped inside (nothing passes its wall, attacks and spells included), the others are pushed out.",
          onFail: async (b, a, t) => { failed.add(t.id); },
          after: async (b, a, sel, targets) => {
            const zone = b.addZone({ owner: a, x: sel.point.x, y: sel.point.y, z: sel.point.z || 0, radius: 10, name: "sphere of force", affectsAll: true, enter: false, endTurn: false,
              barrier: true, globe: 9, globeBoth: true, noTeleportAcross: true, blocksEntry: () => true, blocksExit: () => true });
            keepZone(b, a, zone, "Bead of Force sphere", b.oneMinute(a));
            const trapped = [];
            for (const t of targets) {
              if (t.dead || !b.inZone(zone, t)) continue;
              if (failed.has(t.id)) { trapped.push(t.name); continue; }
              const spot = squareOutside(b, zone, t);
              if (spot) { t.x = spot.x; t.y = spot.y; b.log(`${t.name} is pushed out of the sphere.`, { actor: a }); }
            }
            failed = new Set();
            b.log(trapped.length ? `A sphere of force closes around ${trapped.join(", ")}.` : "A sphere of force closes over the empty space.", { actor: a });
            b.changed();
          }
        })).casting = fixedDc(15);
      }
    },

    "shield-of-the-cavalier": {
      arena: "partial", missing: "Protective Field against a saving throw from an area of effect (only attacks trigger it).",
      compile(ctx, inst, api) {
        api.shield({ bonus: 2 });
        api.action({
          id: `forceful-bash-${inst.uid}`, name: "Shield of the Cavalier: Forceful Bash", cost: "attack", tags: ["item", "melee"], target: { type: "creature", who: "enemy", range: 5 },
          text: "One of the attacks of your Attack action: bash a target within 5 ft with the shield (Proficiency Bonus + Strength). On a hit: 2d6 + 2 + Strength Force damage, and you can push it 10 ft away; a creature your size or smaller can also be knocked Prone.",
          validTarget: (b, a, t, from = a) => b.distance({ ...a, x: from.x, y: from.y }, t) <= 5 ? true : "Out of reach",
          async run(b, a, sel) {
            const t = sel.targets[0], str = R().abilityMod(a, "str");
            await b.attack({ attacker: a, target: t, source: this, mode: "melee", bonus: a.prof + str, damage: `2d6+${2 + str}`, damageType: "force", isWeapon: false, attackAction: true,
              onHit: async (bb, aa, tt) => {
                const push = await bb.ask(aa, { title: "Forceful Bash", text: `Push ${tt.name} 10 ft away?`, options: [{ id: "yes", label: "Push", primary: true }, { id: "no", label: "Don't" }], ai: () => "yes" });
                if (push === "yes") await bb.push(aa, tt, 10);
                if (!tt.dead && (tt.size ?? 1) <= (aa.size ?? 1) && !R().hasEffect(tt, "prone")) {
                  const down = await bb.ask(aa, { title: "Forceful Bash", text: `Knock ${tt.name} Prone?`, options: [{ id: "yes", label: "Knock it down", primary: true }, { id: "no", label: "Don't" }], ai: () => "yes" });
                  if (down === "yes") { bb.addEffect(tt, "prone", { source: aa }); bb.log(`${tt.name} is knocked down.`, { actor: aa }); }
                }
              } });
          },
          estimate: (b, a, sel) => { const t = sel.targets?.[0]; return t ? b.hitChance?.(a, t, a.prof + R().abilityMod(a, "str")) * (9 + R().abilityMod(a, "str")) || 6 : 0; }
        });
        api.action({
          id: `protective-field-${inst.uid}`, name: "Shield of the Cavalier: Protective Field", cost: "reaction", trigger: "attackDeclared", resource: api.resource(1, "Protective Field", "field"),
          tags: ["item", "reaction"], target: { type: "none" },
          text: "Reaction, once a day, when you or an ally you can see within 5 ft is targeted by an attack: a 5-foot Emanation of force rises around you (Concentration, up to 1 minute). The attack fails; nothing passes into or out of the field, and no attack or effect crosses it.",
          relevant: (b, me, info) => !me.concentration && b.hostile(me, info.attacker) && (info.target === me || (!b.hostile(me, info.target) && b.distance(me, info.target) <= 5 && Arena.Vision.canSee(b, me, info.target))),
          prompt: (b, me, info) => `${info.attacker.name} attacks ${info.target === me ? "you" : info.target.name}. Raise the Protective Field (Concentration)?`,
          aiWants: (b, me, info) => info.target.hp < info.target.maxHp * 0.5,
          async react(b, me, info) {
            const zone = b.addZone({ owner: me, x: me.x, y: me.y, z: me.z || 0, radius: 5, name: "Protective Field", affectsAll: true, enter: false, endTurn: false, concentration: true,
              barrier: true, globe: 9, globeBoth: true, noTeleportAcross: true, blocksEntry: () => true, blocksExit: () => true });
            for (const o of b.combatants) {
              if (o.dead || o === me || !b.inZone(zone, o)) continue;

              if (G().footprint(o.x, o.y, o.size || 1).some(cell => !b.inZone(zone, { x: cell.x, y: cell.y, z: o.z, size: 1 }))) {
                const spot = squareOutside(b, zone, o);
                if (spot) { o.x = spot.x; o.y = spot.y; b.log(`${o.name} is pushed out of the field.`, { actor: me }); }
              }
            }
            b.startConcentration(me, "Protective Field", []);
            if (b.inZone(zone, info.target)) info.ctx.lost = "Protective Field";
            b.log(`${me.name} raises the Shield of the Cavalier: a field of force springs up.`, { actor: me });
            b.changed();
          },
          async run() {}
        });
      }
    },
    "berserker-axe": {
      arena: "full", missing: undefined, base: { kind: "weapon", filter: w => ["battleaxe", "greataxe", "halberd"].includes(w.id) },
      compile(ctx, inst, api) { api.weapon({ bonus: 1 }); ctx.hpBonus = (ctx.hpBonus || 0) + ctx.totalLevel; },

      attackerMods(ctx) { const w = ctx.action?.weapon; if (w && w.item !== "berserker-axe") ctx.dis("Berserker Axe's curse"); },
      async onDamaged(battle, c, dealt, opts) {
        if (!opts?.attacker || opts.attacker === c || c.dead || R().hasEffect(c, "berserk")) return;
        const s = await battle.savingThrow(c, "wis", 15, { label: "Berserker Axe's curse", by: opts.attacker });
        if (!s.success) { battle.addEffect(c, "berserk", { source: c }); battle.log(`${c.name} goes berserk!`, { actor: c }); }
      }
    },
    "demon-armor": {
      arena: "full", missing: undefined, base: { kind: "armor", filter: a => a.cat !== "shield" },
      compile(ctx, inst, api) { api.armor({ bonus: 1 }); ctx.unarmedOptions.push({ damage: "1d8", ability: "str", text: "Demon Armor claws", type: "slashing", attackBonusExtra: 1, damageBonus: 1 }); },
      attackerMods(ctx) { if (isType(ctx.target, "demon")) ctx.dis("Demon Armor's curse"); },
      saveMods(ctx) { if (ctx.by && isType(ctx.by, "demon")) ctx.dis("Demon Armor's curse"); }
    },
    "shield-of-missile-attraction": {
      arena: "full", missing: undefined,
      compile(ctx, inst, api) {
        api.shield({});
        api.action({
          id: `missile-attraction-${inst.uid}`, name: "Shield of Missile Attraction (curse)", cost: "reaction", trigger: "rangedAttackAimed", noReactionCost: true, automatic: true,
          tags: ["item", "reaction"], target: { type: "none" },
          text: "Curse: whenever an attack with a Ranged weapon targets a creature within 10 ft of you, you become the target instead.",
          relevant: (b, me, info) => info.opts?.isWeapon && info.target !== me && b.distance(me, info.target) <= 10,
          prompt: () => "",
          async react(b, me, info) { b.log(`${me.name}'s cursed shield draws the shot aimed at ${info.target.name}.`, { actor: me }); info.target = me; },
          async run() {}
        });
      },
      reduceIncoming(battle, c, info) {
        if (!(info.fromAttack && info.isWeapon && info.attackMode === "ranged")) return;
        for (const t of Object.keys(info.byType)) info.byType[t] = Math.floor(info.byType[t] / 2);
        battle.log(`${c.name}'s shield pulls the missile in and blunts it (Resistance).`, { actor: c });
      }
    },
    "oathbow": {
      arena: "partial", missing: "Advantage, no long-range Disadvantage and ignoring cover apply to every shot, not only at the sworn enemy; you're assumed to have the oath ready (no dawn timing).",
      base: { kind: "weapon", filter: w => ["longbow", "shortbow"].includes(w.id) },
      compile(ctx, inst, api) { api.weapon({ longRangeOk: true }); },
      attackerMods(ctx) {
        const sworn = ctx.target?.effects?.some(e => e.key === "swornEnemy" && e.sourceId === ctx.attacker.id);
        if (ctx.action?.weapon?.item === "oathbow" && sworn) ctx.adv("Sworn enemy");

        if (ctx.action?.weapon && ctx.action.weapon.item !== "oathbow" && ctx.attacker._battle?.combatants.some(c => !c.dead && c.effects.some(e => e.key === "swornEnemy" && e.sourceId === ctx.attacker.id))) ctx.dis("Oathbow: your sworn enemy lives");
      },
      async onAttackHit(h) {
        if (!withItem(h, "oathbow")) return;
        const sworn = h.battle.combatants.find(c => !c.dead && c.effects.some(e => e.key === "swornEnemy" && e.sourceId === h.attacker.id));
        if (sworn === h.target) h.extraDamage.push({ expr: "3d6", type: "piercing", label: "Oathbow" });

        else if (!sworn && !h.attacker._oathSworn) { h.attacker._oathSworn = true; h.battle.addEffect(h.target, "swornEnemy", { source: h.attacker }); h.battle.log(`${h.target.name} becomes ${h.attacker.name}'s sworn enemy.`, { actor: h.attacker }); }
      }
    },
    "trident-of-fish-command": {
      arena: "full", missing: undefined, base: { kind: "weapon", fixed: "trident" },
      compile(ctx, inst, api) { api.weapon({}); api.resource(3, "Trident of Fish Command charges"); api.spell("dominate-beast", { cost: 1, dc: 15, targetFilter: swimmingBeast }); }
    },
    "ring-of-animal-influence": {
      arena: "partial", missing: "Speak with Animals.",
      compile(ctx, inst, api) {
        api.resource(3, "Ring of Animal Influence charges");
        api.spell("animal-friendship", { cost: 1, dc: 13 });
        api.spell("fear", { cost: 1, dc: 13, targetFilter: t => isType(t, "beast") || "Only Beasts", label: "Fear, Beasts only (Ring of Animal Influence, 1 charge)" });
      }
    },
    "cloak-of-elvenkind": {
      arena: "full", missing: undefined, compile() {}, hardToPerceive: true,
      checkMods(ctx) { if (ctx.skill === "stealth") ctx.adv("Cloak of Elvenkind"); }
    },
    "cloak-of-the-bat": {
      arena: "partial", missing: "The Bat form (Polymorph into a Bat).",
      compile() {},
      checkMods(ctx) { if (ctx.skill === "stealth") ctx.adv("Cloak of the Bat"); },
      onBattleStart(b, c) { b.addEffect(c, "batCloak", { source: c }); }
    },
    "quarterstaff-of-the-acrobat": {
      arena: "partial", missing: "The light, and the rod and pole forms.", base: { kind: "weapon", fixed: "quarterstaff" },
      compile(ctx, inst, api) {
        api.weapon({ bonus: 2 });
        api.weapon({ bonus: 2, thrown: [30, 120], nameSuffix: "thrown, flies back" });
        const key = api.resource(1, "Quarterstaff of the Acrobat (deflection)");
        api.action({ id: `deflect-${inst.uid}`, name: "Attack Deflection", cost: "reaction", trigger: "hitByAttack", resource: key, tags: ["item", "reaction"], target: { type: "none" },
          text: "Reaction when hit by an attack: twirl the staff for +5 AC against it. Once per fight.",
          relevant: (b, me, info) => info.total < R().ac(me) + 5,
          prompt: (b, me, info) => `${info.attacker.name} hits you (${info.total} vs AC ${R().ac(me)}). Twirl the staff for +5 AC?`,
          aiWants: () => true,
          async react(b, me, info) {
            const e = b.addEffect(me, "acrobatDeflect", { source: me });
            (info.afterResolve = info.afterResolve || []).push(async () => b.removeEffect(me, e));
            b.log(`${me.name} twirls the quarterstaff to deflect the blow.`, { actor: me, kind: "save" });
          },
          async run() {} });
      },
      checkMods(ctx) { if (ctx.skill === "acrobatics") ctx.adv("Quarterstaff of the Acrobat"); }
    },
    "iron-bands": {
      arena: "full", missing: undefined,
      compile(ctx, inst, api) {
        const key = api.resource(1, "Iron Bands");
        const held = (b, a) => b.combatants.find(c => !c.dead && c.effects.some(e => e.key === "restrained" && e.sourceId === a.id && e.data.name === "Iron Bands"));
        api.action({ id: `iron-bands-${inst.uid}`, name: "Iron Bands", cost: "action", resource: key, tags: ["item", "ranged"], target: { type: "creature", who: "enemy", range: 60 },
          text: "Magic action: throw it at a Huge or smaller creature within 60 ft (ranged attack, Dex + Proficiency Bonus). On a hit it's Restrained until you release it (Bonus Action) or someone breaks the bands (an action, DC 20 Strength (Athletics); a creature that fails can't try again today). Once a day.",
          validTarget: (b, a, t, from = a) => t.size > 3 ? "Too big" : b.distance({ ...a, x: from.x, y: from.y }, t) > 60 ? "Out of range" : V().canSee(b, a, t, { viewerAt: from }) ? true : "You can't see it",
          attackBonus: a => R().abilityMod(a, "dex") + a.prof,
          async run(b, a, sel) {
            const t = sel.targets[0];
            await b.attack({ attacker: a, target: t, source: this, mode: "ranged", bonus: this.attackBonus(a), damage: "0", damageType: "bludgeoning",
              onHit: async (bb, aa, tt) => { bb.addEffect(tt, "restrained", { source: aa, data: { name: "Iron Bands", escape: [{ ability: "str", skill: "athletics", dc: 20, label: "Break the iron bands", others: true, oneTry: true }] } }); bb.log(`Iron bands wrap around ${tt.name}!`, { actor: aa }); } });
          },
          estimate: (b, a, sel) => R().hasEffect(sel.targets[0], "restrained") ? 0 : 8 });
        api.action({ id: `iron-bands-release-${inst.uid}`, name: "Iron Bands: release", cost: "bonus", tags: ["item"], target: { type: "none" },
          text: "Bonus Action: speak the command word; the bands let go and turn back into a sphere.",
          usable: (b, a) => held(b, a) ? true : "The bands hold no one",
          async run(b, a) { const t = held(b, a); if (!t) return; for (const e of t.effects.filter(e => e.key === "restrained" && e.sourceId === a.id && e.data.name === "Iron Bands")) b.removeEffect(t, e); b.log(`${a.name} releases ${t.name} from the iron bands.`, { actor: a }); },
          estimate: () => 0 });
      }
    },
    "rope-of-entanglement": {
      arena: "partial", missing: "Attacking the rope itself (AC 20, 20 HP).",
      compile(ctx, inst, api) {
        const held = (b, a) => b.combatants.find(c => !c.dead && c.effects.some(e => e.key === "restrained" && e.sourceId === a.id && e.data.name === "Rope of Entanglement"));
        api.action({ id: `rope-${inst.uid}`, name: "Rope of Entanglement", cost: "action", tags: ["item"], target: { type: "creature", who: "enemy", range: 20 },
          text: "Magic action: a creature within 20 ft makes a DC 15 Dexterity save or is Restrained (it escapes with an action and a DC 15 Strength (Athletics) or Dexterity (Acrobatics) check). A Bonus Action recalls the rope.",
          validTarget: (b, a, t, from = a) => b.distance({ ...a, x: from.x, y: from.y }, t) > 20 ? "Out of range" : V().canSee(b, a, t, { viewerAt: from }) ? true : "You can't see it",
          usable: (b, a) => held(b, a) ? "The rope already holds someone" : true,
          async run(b, a, sel) {
            const t = sel.targets[0];
            b.log(`${a.name}'s rope darts toward ${t.name}.`, { actor: a });
            const s = await b.savingThrow(t, "dex", 15, { label: "Rope of Entanglement", by: a, against: "restrained" });
            if (!s.success) b.addEffect(t, "restrained", { source: a, data: { name: "Rope of Entanglement", escape: [{ ability: "str", skill: "athletics", dc: 15, label: "Break free" }, { ability: "dex", skill: "acrobatics", dc: 15, label: "Wriggle free" }] } });
          },
          estimate: (b, a, sel) => R().hasEffect(sel.targets[0], "restrained") ? 0 : b.failChance(sel.targets[0], "dex", 15) * 8 });
        api.action({ id: `rope-recall-${inst.uid}`, name: "Rope of Entanglement: recall", cost: "bonus", tags: ["item"], target: { type: "none" },
          text: "Bonus Action: repeat the command; the rope lets go and coils back into your hand.",
          usable: (b, a) => held(b, a) ? true : "The rope holds no one",
          async run(b, a) { const t = held(b, a); if (!t) return; for (const e of t.effects.filter(e => e.key === "restrained" && e.sourceId === a.id && e.data.name === "Rope of Entanglement")) b.removeEffect(t, e); b.log(`${a.name}'s rope lets go of ${t.name} and coils back.`, { actor: a }); },
          estimate: () => 0 });
      }
    }
  };

  const HOOKS = ["onAttackHit", "attackerMods", "targetMods", "saveMods", "checkMods", "initiativeMods", "onTurnStart", "onBattleStart", "onDamaged", "reduceIncoming", "hardToPerceive"];
  for (const [id, r] of Object.entries(RULES)) {
    const def = I.byId[id];
    if (!def) continue;
    Object.assign(def, r);
    if (HOOKS.some(h => r[h] !== undefined)) {
      const f = { id: `item-${id}`, name: def.name, text: `${def.name} (magic item).` };
      for (const h of HOOKS) if (r[h] !== undefined) f[h] = r[h];
      features.push(f);
      const inner = r.compile;
      def.compile = (ctx, inst, api) => { api.feature(f.id); inner?.(ctx, inst, api); };
    }
  }
  Arena.Features.add(features);
})();
