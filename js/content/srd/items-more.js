/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice, V = () => Arena.Vision;
  const I = Arena.Items;
  const isType = I.helpers.isType;
  const named = (...ids) => w => ids.includes(w.id);

  const resKey = (c, name) => Object.keys(c.resources || {}).find(k => c.template.resourceNames?.[k] === name);

  const countOf = (inst, id, key) => { const c = (I.byId[id].counts || []).find(x => x.key === key); const v = inst.counts?.[key]; return Math.max(c?.min ?? 0, Math.min(c?.max ?? 99, Number.isFinite(v) ? v : c?.value ?? 0)); };

  const helmGems = (c, kind) => c.resources[resKey(c, `Helm of Brilliance ${kind}`)]?.left;
  function loseRubyResistance(c) { if (c._rubyGone) return; c._rubyGone = true; const i = c.resist.indexOf("fire"); if (i >= 0) c.resist.splice(i, 1); }
  const advSkill = (skill, label) => function (ctx) { if (ctx.skill === skill) ctx.adv(label); };
  const advVsPoison = label => function (ctx) { if (ctx.against === "poisoned") ctx.adv(label); };

  Arena.Effects.add({
    itemFlight: {
      name: "Flying (item)", tone: "good", label: e => `Flying (${e.data.name})`,
      flySpeed: (c, e) => e.data.speed === "walk" ? c.baseSpeed : e.data.speed,
      hover: (c, e) => !!e.data.hover,
      text: "A Fly Speed from a magic item. If it ends while the creature is aloft, it falls."
    },
    scintillating: {
      name: "Scintillating Colors", tone: "good",
      text: "Dazzling hues: creatures that can see it have Disadvantage on attack rolls against it. The robe sheds Bright Light in a 30-foot radius and Dim Light for 30 feet more.",
      light: { bright: 30, dim: 30 },
      targetMods(ctx) { if (V().canSee(ctx.battle, ctx.attacker, ctx.target)) ctx.dis("Robe of Scintillating Colors"); }
    },

    efreetiWish: {
      name: "Efreeti's Wish", tone: "good",
      text: "The efreeti will cast Wish once for you (no action, no stress for you). It leaves once it has granted it.",
      grantsActions(e) {
        const wish = Arena.Spells.byId.wish;
        if (!wish) return [];
        const a = Object.create(wish);
        Object.assign(a, {
          name: "Wish (the efreeti grants it)", cost: "free", slotless: true, freeResource: "efreetiWish", noStress: true, itemUid: "efreeti",
          castWith: { ...(wish.castWith || {}), noComponents: true },
          usable: () => true,
          async run(battle, actor, sel) {
            battle.removeEffect(actor, e);
            const ef = battle.byId(e.data.efreetiId);
            await wish.run.call(this, battle, actor, sel);
            if (ef && !ef.dead) battle.leaveBattle(ef, `Its wish granted, the efreeti vanishes in a flash of fire.`);
          }
        });
        return [a];
      }
    },
    acrobatDeflect: { name: "Attack Deflection", tone: "good", acBonus: 5, text: "+5 AC against the attack that triggered it." },
    staffTree: {
      name: "Staff of the Woodlands (tree)", tone: "neutral",
      text: "The staff stands as a tree on the battlefield. Touch it and take a Magic action to turn it back.",
      onRemove(battle, c, e) {
        const { x, y, type, look } = e.data;
        battle.grid.set(x, y, type, look || null);
        battle.grid.rev = (battle.grid.rev || 0) + 1;
        Arena.ItemState.on(battle, c, e.data.uid);
        battle.changed();
      }
    },
    swordDancing: {
      name: "Dancing Sword", tone: "good", label: e => `Dancing Sword (${e.data.attacks} of 4 attacks)`,
      text: "The sword hovers and fights on its own: a Bonus Action sends it to attack. It returns after its fourth attack.",
      onRemove(battle, c, e) { Arena.ItemState.on(battle, c, e.data.uid); }
    }
  });

  function flightAction(api, inst, { name, speed, hover = false, resource, toggle = false, text }) {
    return api.action({
      id: `fly-${inst.uid}`, name, cost: "action", resource, tags: ["item"], target: { type: "none" }, text,
      usable: (b, a) => toggle || !a.effects.some(e => e.key === "itemFlight" && e.data.uid === inst.uid) ? true : "Already flying",
      async run(b, a) {
        const on = a.effects.find(e => e.key === "itemFlight" && e.data.uid === inst.uid);
        if (on && toggle) { b.removeEffect(a, on); b.log(`${a.name} stops using the ${name.split(":")[0]}.`, { actor: a }); return; }
        b.addEffect(a, "itemFlight", { source: a, data: { uid: inst.uid, name: name.split(":")[0], speed, hover } });
        b.log(`${a.name} takes to the air (${name.split(":")[0]}).`, { actor: a });
      },

      estimate: (b, a) => R().canFly(a) ? 0 : a.actions.some(x => x.tags?.includes("ranged") || x.weapon?.range) ? 2 : 0.5
    });
  }

  function fissure(api, inst, { charges, label, weak, weakText }) {
    const key = api.resource(charges, `${label} charges`);
    api.action({
      id: `fissure-${inst.uid}`, name: label, cost: "action", resource: key, tags: ["item"],
      target: { type: "creature", who: "enemy", range: 120 },
      text: `Magic action, 1 charge: a creature on the ground within 120 ft makes a DC 20 Dexterity save (${weakText} have Disadvantage). Failure: it falls into a flaming fissure and is destroyed. Success: 4d6 Psychic damage.`,
      validTarget: (b, a, t) => (t.z || 0) > 0 ? "Not on the ground" : b.distance(a, t) <= 120 && V().canSee(b, a, t) ? true : "Out of range or unseen",
      async run(b, a, sel) {
        const t = sel.targets[0];
        b.log(`A flaming fissure opens under ${t.name}!`, { actor: a });
        const s = await b.savingThrow(t, "dex", 20, { label, by: a, mode: weak(t) ? "disadvantage" : null, disReason: weak(t) ? weakText : null });
        if (!s.success) b.kill(t, `${t.name} falls into the fissure and is destroyed, leaving no remains.`, { dust: true });
        else await b.applyDamageParts(t, [{ expr: "4d6", type: "psychic", label }], { attacker: a });
      },
      estimate: (b, a, sel) => { const t = sel.targets[0]; return b.failChance(t, "dex", 20) * (t.hp + 10) * (weak(t) ? 1.5 : 1) + 7; }
    });
  }

  const RULES = {

    "wand-of-polymorph": { arena: "full", compile(ctx, inst, api) { api.resource(7, "Wand of Polymorph charges"); api.spell("polymorph", { cost: 1, dc: 15 }); } },
    "staff-of-charming": {
      arena: "partial", missing: "Reflect Enchantment (turning a spell back on its caster), and Comprehend Languages.",

      compile(ctx, inst, api) {
        api.resource(10, "Staff of Charming charges");
        api.spell("charm-person", { cost: 1 }); api.spell("command", { cost: 1 });
        api.resource(1, "Staff of Charming (resist)", "resist");
      },

      rescueOptions(battle, c, info) {
        const k = resKey(c, "Staff of Charming (resist)"), r = k && c.resources[k];
        if (info.kind !== "save" || !(r?.left > 0) || info.source?.school !== "Enchantment" || !info.source?.tags?.includes("spell")) return [];
        if (battle.spellContext()?.soleTarget !== c.id) return [];
        return [{ id: "staff-charming", label: "Staff of Charming (succeed, once a day)", succeed: true, pay: () => { r.left--; } }];
      }
    },
    "staff-of-the-woodlands": {
      arena: "partial", missing: "Awaken, Locate Animals or Plants, Speak with Animals and Speak with Plants (not simulated), and climbing the tree.",
      compile(ctx, inst, api) {
        api.weapon({ bonus: 2, fixedBase: "quarterstaff" }); api.spellBonus({ attack: 2 });
        const key = api.resource(6, "Staff of the Woodlands charges");
        api.spell("animal-friendship", { cost: 1 }); api.spell("barkskin", { cost: 2 }); api.spell("pass-without-trace", { cost: 2 }); api.spell("wall-of-thorns", { cost: 6 });
        const tree = c => c.effects.find(e => e.key === "staffTree" && e.data.uid === inst.uid);

        api.action({
          id: `tree-form-${inst.uid}`, name: "Staff of the Woodlands: Tree Form", cost: "action", tags: ["item"], itemUid: inst.uid, resource: key,
          target: { type: "point", range: 5 },
          text: "Magic action, 1 charge: plant the staff in an empty square next to you and it becomes a 60-foot tree (it blocks movement and sight, and gives cover). While it's a tree, you can't use the staff.",
          validPoint(b, a, p) {
            const g = b.grid;
            if (!g.inBounds(p.x, p.y) || !["floor", "difficult"].includes(g.get(p.x, p.y))) return "Plant it in open ground";
            if (b.distance(a, { x: p.x, y: p.y, size: 1 }) > 5) return "Out of reach";
            if (g.doorAt?.(p.x, p.y) || Arena.Objects?.objectAt(g, p.x, p.y)) return "Something is in the way";
            if (b.creaturesAt(p.x, p.y).length) return "Someone is standing there";
            return true;
          },
          async run(b, a, sel) {
            const p = sel.point, g = b.grid;
            if (!p || this.validPoint(b, a, p) !== true) return;
            b.addEffect(a, "staffTree", { source: a, data: { uid: inst.uid, x: p.x, y: p.y, type: g.get(p.x, p.y), look: g.lookAt(p.x, p.y) } });
            g.set(p.x, p.y, "wall", "tree");
            g.rev = (g.rev || 0) + 1;
            Arena.ItemState.off(b, a, inst.uid, "The staff is a tree", { name: "Staff of the Woodlands", item: "staff-of-the-woodlands", spellAttack: 2 });
            b.log(`${a.name} plants the Staff of the Woodlands, and a great tree springs up.`, { actor: a });
            b.changed();
          },
          estimate: () => 0
        });
        api.action({
          id: `tree-back-${inst.uid}`, name: "Staff of the Woodlands: back to a staff", cost: "action", tags: ["item"], target: { type: "none" },
          text: "Magic action while touching the tree: it turns back into the staff, in your hand.",
          usable(b, a) { const e = tree(a); if (!e) return "The staff isn't a tree"; return b.distance(a, { x: e.data.x, y: e.data.y, size: 1 }) <= 5 ? true : "Touch the tree first"; },
          async run(b, a) { const e = tree(a); if (!e) return; b.removeEffect(a, e); b.log(`The tree shrinks back into ${a.name}'s staff.`, { actor: a }); },
          estimate: (b, a) => tree(a) ? 4 : 0
        });
      }
    },
    "robe-of-stars": {
      arena: "partial", missing: "Travelling to the Astral Plane.",
      compile(ctx, inst, api) { api.saves(1); api.resource(6, "Robe of Stars (stars)"); api.spell("magic-missile", { cost: 1, level: 5, label: "Magic Missile (Robe of Stars star, level 5)", noCounter: true }); }
    },
    "cape-of-the-mountebank": {
      arena: "partial", missing: "The cloud of smoke left behind.",
      compile(ctx, inst, api) { api.resource(1, "Cape of the Mountebank"); api.spell("dimension-door", { cost: 1 }); }
    },
    "helm-of-telepathy": {
      arena: "partial", missing: "Telepathy and Detect Thoughts.",
      compile(ctx, inst, api) { api.resource(1, "Helm of Telepathy (Suggestion)"); api.spell("suggestion", { cost: 1, dc: 13 }); }
    },
    "ring-of-animal-influence": {
      arena: "partial", missing: "Fear (Beasts only) and Speak with Animals.",
      compile(ctx, inst, api) { api.resource(3, "Ring of Animal Influence charges"); api.spell("animal-friendship", { cost: 1, dc: 13 }); }
    },
    "trident-of-fish-command": {
      arena: "partial", missing: "Dominate Beast should only work on Beasts with a Swim Speed.", base: { kind: "weapon", fixed: "trident" },
      compile(ctx, inst, api) { api.weapon({}); api.resource(3, "Trident of Fish Command charges"); api.spell("dominate-beast", { cost: 1, dc: 15 }); }
    },

    "ring-of-swimming": { arena: "full", swimSpeed: 40 },
    "cloak-of-the-manta-ray": { arena: "full", swimSpeed: 60 },

    "winged-boots": {
      arena: "full",
      compile(ctx, inst, api) { flightAction(api, inst, { name: "Winged Boots: fly", speed: 30, resource: api.resource(4, "Winged Boots charges"), text: "Magic action, 1 charge: a 30 ft Fly Speed for 1 hour." }); }
    },
    "wings-of-flying": {
      arena: "full",
      compile(ctx, inst, api) {
        flightAction(api, inst, { name: "Wings of Flying: spread", speed: 60, resource: api.resource(1, "Wings of Flying"), text: "Magic action: the cloak becomes wings, a 60 ft Fly Speed for 1 hour. Once per fight (they need 1d12 hours after)." });
        api.action({
          id: `fold-${inst.uid}`, name: "Wings of Flying: fold", cost: "action", tags: ["item"], target: { type: "none" },
          text: "Magic action: the wings turn back into a cloak (if you're aloft, you fall). They can't be used again this fight.",
          usable: (b, a) => a.effects.some(e => e.key === "itemFlight" && e.data.uid === inst.uid) ? true : "The wings aren't spread",
          async run(b, a) { const e = a.effects.find(x => x.key === "itemFlight" && x.data.uid === inst.uid); if (e) b.removeEffect(a, e); b.log(`${a.name} folds the wings back into a cloak.`, { actor: a }); },
          estimate: () => 0
        });
      }
    },
    "broom-of-flying": {
      arena: "partial", missing: "Sending the broom off on its own, and the slower speed with a heavy load.",
      compile(ctx, inst, api) { flightAction(api, inst, { name: "Broom of Flying: ride / land", speed: 50, hover: true, toggle: true, text: "Magic action: ride the broom, a 50 ft Fly Speed (it hovers under you). Another Magic action lands." }); }
    },
    "carpet-of-flying": {
      arena: "partial", missing: "Carrying passengers; you fly on it alone.",
      variants: [["small", "3 × 5 ft (Fly 80 ft)", 80], ["medium", "4 × 6 ft (Fly 60 ft)", 60], ["large", "5 × 7 ft (Fly 40 ft)", 40], ["huge", "6 × 9 ft (Fly 30 ft)", 30]].map(([id, name, fly]) => ({ id, name, fly })),
      compile(ctx, inst, api) { const v = api.variant; flightAction(api, inst, { name: "Carpet of Flying: fly / land", speed: v.fly, hover: true, toggle: true, text: `Magic action: the carpet carries you, a ${v.fly} ft Fly Speed (it hovers). Another Magic action lands it.` }); }
    },
    "cloak-of-the-bat": {
      arena: "partial", missing: "Flying in Dim Light or Darkness, and the Bat form.",
      compile() {}, checkMods: advSkill("stealth", "Cloak of the Bat")
    },

    "boots-of-elvenkind": { arena: "full", compile() {}, checkMods: advSkill("stealth", "Boots of Elvenkind") },
    "cloak-of-elvenkind": { arena: "partial", missing: "Disadvantage on Perception checks to find you.", compile() {}, checkMods: advSkill("stealth", "Cloak of Elvenkind") },
    "eyes-of-the-eagle": { arena: "full", compile() {}, checkMods: advSkill("perception", "Eyes of the Eagle") },
    "goggles-of-night": {
      arena: "full", compile() {},

      senses(c) {
        let d = c.template?.senses?.darkvision || 0;
        for (const f of c.features || []) if (f.id !== "item-goggles-of-night" && f.senses) d = Math.max(d, (typeof f.senses === "function" ? f.senses(c) : f.senses)?.darkvision || 0);
        return { darkvision: d + 60 };
      }
    },
    "robe-of-eyes": {
      arena: "partial", missing: "Being Blinded by Light or Daylight cast on the robe.", compile() {},
      senses: { darkvision: 120, truesight: 120 }, checkMods: advSkill("perception", "Robe of Eyes")
    },
    "gem-of-seeing": {
      arena: "full",
      compile(ctx, inst, api) {
        const key = api.resource(3, "Gem of Seeing charges");
        api.action({ id: `gem-seeing-${inst.uid}`, name: "Gem of Seeing", cost: "action", resource: key, tags: ["item"], target: { type: "none" },
          text: "Magic action, 1 charge: Truesight 120 ft for 10 minutes.",
          usable: (b, a) => R().hasEffect(a, "trueSeeing") ? "Already has Truesight" : true,
          async run(b, a) { b.addEffect(a, "trueSeeing", { source: a }); b.log(`${a.name} peers through the gem.`, { actor: a }); },
          estimate: (b, a) => R().hasEffect(a, "trueSeeing") ? 0 : b.enemiesOf(a).some(e => R().isActive(e) && !V().canSee(b, a, e)) ? 6 : 0 });
      }
    },

    "belt-of-dwarvenkind": {
      arena: "full", scores: () => ({ raise: { con: 2 }, max: 20 }),
      compile(ctx, inst, api) { api.resist(["poison"]); },
      senses: { darkvision: 60 }, saveMods: advVsPoison("Belt of Dwarvenkind")
    },
    "periapt-of-health": {
      arena: "full",
      compile(ctx, inst, api) {
        const key = api.resource(1, "Periapt of Health");
        api.action({ id: `periapt-health-${inst.uid}`, name: "Periapt of Health", cost: "action", resource: key, tags: ["item", "heal"], target: { type: "none" },
          text: "Magic action: regain 2d4 + 2 Hit Points. Once a day.",
          usable: (b, a) => a.hp < a.maxHp ? true : "Already at full health",
          async run(b, a) { const r = D().roll("2d4+2"); b.log(`${a.name}'s periapt glows.`, { actor: a, detail: r.text }); b.heal(a, r.total, "Periapt of Health"); },
          estimate: (b, a) => R().isBloodied(a) ? Math.min(7, a.maxHp - a.hp) * 0.7 : 0 });
      },
      saveMods: advVsPoison("Periapt of Health")
    },
    "necklace-of-adaptation": { arena: "partial", missing: "Breathing in any environment.", compile() {}, saveMods: advVsPoison("Necklace of Adaptation") },
    "shield-of-missile-attraction": {
      arena: "partial", missing: "The curse that draws ranged attacks aimed at creatures near you.",
      compile(ctx, inst, api) { api.shield({}); },
      reduceIncoming(battle, c, info) {
        if (!(info.fromAttack && info.isWeapon && info.attackMode === "ranged")) return;
        for (const t of Object.keys(info.byType)) info.byType[t] = Math.floor(info.byType[t] / 2);
        battle.log(`${c.name}'s shield pulls the missile in and blunts it (Resistance).`, { actor: c });
      }
    },
    "shield-of-the-cavalier": {
      arena: "partial", missing: "Forceful Bash and Protective Field.",
      compile(ctx, inst, api) { api.shield({ bonus: 2 }); }
    },

    "quarterstaff-of-the-acrobat": {
      arena: "partial", missing: "The light, the rod and pole forms, and throwing it.", base: { kind: "weapon", fixed: "quarterstaff" },
      compile(ctx, inst, api) {
        api.weapon({ bonus: 2 });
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
      checkMods: advSkill("acrobatics", "Quarterstaff of the Acrobat")
    },
    "dancing-sword": {
      arena: "partial", missing: "Where the sword hovers isn't shown: it can attack anything within 35 ft of you (30 ft of flight, then 5 ft).",
      base: { kind: "weapon", filter: named("greatsword", "longsword", "rapier", "scimitar", "shortsword") },
      compile(ctx, inst, api) {
        api.weapon({});
        const dancing = a => a.effects.find(e => e.key === "swordDancing" && e.data.uid === inst.uid);
        api.action({ id: `dance-${inst.uid}`, name: "Dancing Sword: dance", cost: "bonus", tags: ["item"], target: { type: "creature", who: "enemy", range: 35 },
          text: "Bonus Action: toss the sword (or send it on, if it's already hovering): it flies up to 30 ft and attacks a creature within 5 ft of itself, with your attack roll and damage. While it hovers you can't attack with it; it comes back to your hand after its fourth attack.",
          validTarget: (b, a, t, from = a) => b.distance({ ...a, x: from.x, y: from.y }, t) <= 35 ? true : "Out of range",
          weaponAction: a => a.actions.find(x => x.id === `item-${inst.uid}`),
          async run(b, a, sel) {
            const w = this.weaponAction(a), t = sel.targets[0];
            if (!w) return;
            let e = dancing(a);
            if (!e) {
              e = b.addEffect(a, "swordDancing", { source: a, data: { uid: inst.uid, attacks: 0 } });
              Arena.ItemState.off(b, a, inst.uid, "The sword is dancing (grab it back first)");
            }
            e.data.attacks++;
            b.log(`${a.name}'s sword dances through the air!`, { actor: a });
            await b.attack({ attacker: a, target: t, source: w, mode: "melee", bonus: w.attackBonus(a), damage: w.damageExpr(a), damageType: w.weapon?.type || w.damageType,
              abilityMod: R().abilityMod(a, w.abilityFor(a)), isWeapon: true });
            if (e.data.attacks >= 4 && dancing(a)) { b.removeEffect(a, e); b.log(`The sword flies back to ${a.name}'s hand.`, { actor: a }); }
          },
          estimate(b, a, sel) { const w = this.weaponAction(a); return w ? b.previewAttack(a, sel.targets[0], w).expectedDamage : 0; } });
        api.action({ id: `dance-grab-${inst.uid}`, name: "Dancing Sword: grab it back", cost: "free", tags: ["item"], target: { type: "none" },
          text: "Take the hovering sword back into your hand, to attack with it normally.",
          usable: (b, a) => dancing(a) ? true : "It isn't dancing",
          async run(b, a) { const e = dancing(a); if (e) { b.removeEffect(a, e); b.log(`${a.name} snatches the dancing sword out of the air.`, { actor: a }); } },
          estimate: () => 0 });
      }
    },
    "plate-armor-of-etherealness": {
      arena: "full", base: { kind: "armor", fixed: "plate-armor" },
      compile(ctx, inst, api) { api.armor({}); api.resource(1, "Plate Armor of Etherealness"); api.spell("etherealness", { cost: 1, label: "Etherealness (Plate Armor of Etherealness, once a day)" }); }
    },
    "talisman-of-pure-good": {
      arena: "partial", missing: "Harming Fiends and Undead that touch it.",
      compile(ctx, inst, api) { api.spellBonus({ attack: 2 }); fissure(api, inst, { charges: 7, label: "Pure Rebuke", weak: t => isType(t, "fiend|undead"), weakText: "Fiends and Undead" }); }
    },
    "talisman-of-ultimate-evil": {
      arena: "partial", missing: "Harming creatures that touch it.",
      compile(ctx, inst, api) { api.spellBonus({ attack: 2 }); fissure(api, inst, { charges: 6, label: "Ultimate End", weak: t => isType(t, "celestial"), weakText: "Celestials" }); }
    },

    "iron-bands": {
      arena: "partial", missing: "Releasing the target on command, and the 24-hour lockout after a failed escape.",
      compile(ctx, inst, api) {
        const key = api.resource(1, "Iron Bands");
        api.action({ id: `iron-bands-${inst.uid}`, name: "Iron Bands", cost: "action", resource: key, tags: ["item", "ranged"], target: { type: "creature", who: "enemy", range: 60 },
          text: "Magic action: throw it at a Huge or smaller creature within 60 ft (ranged attack, Dex + Proficiency Bonus). On a hit it's Restrained until it or a creature that can touch it breaks the bands (an action, DC 20 Strength (Athletics)). Once a day.",
          validTarget: (b, a, t, from = a) => t.size > 3 ? "Too big" : b.distance({ ...a, x: from.x, y: from.y }, t) <= 60 ? true : "Out of range",
          attackBonus: a => R().abilityMod(a, "dex") + a.prof,
          async run(b, a, sel) {
            const t = sel.targets[0];
            await b.attack({ attacker: a, target: t, source: this, mode: "ranged", bonus: this.attackBonus(a), damage: "0", damageType: "bludgeoning",
              onHit: async (bb, aa, tt) => { bb.addEffect(tt, "restrained", { source: aa, data: { name: "Iron Bands", escape: [{ ability: "str", skill: "athletics", dc: 20, label: "Break the iron bands", others: true }] } }); bb.log(`Iron bands wrap around ${tt.name}!`, { actor: aa }); } });
          },
          estimate: (b, a, sel) => R().hasEffect(sel.targets[0], "restrained") ? 0 : 8 });
      }
    },
    "rope-of-entanglement": {
      arena: "partial", missing: "Letting go or recalling the rope, and attacking the rope itself.",
      compile(ctx, inst, api) {
        api.action({ id: `rope-${inst.uid}`, name: "Rope of Entanglement", cost: "action", tags: ["item"], target: { type: "creature", who: "enemy", range: 20 },
          text: "Magic action: a creature within 20 ft makes a DC 15 Dexterity save or is Restrained (it escapes with an action and a DC 15 Strength (Athletics) or Dexterity (Acrobatics) check).",
          validTarget: (b, a, t, from = a) => b.distance({ ...a, x: from.x, y: from.y }, t) <= 20 ? true : "Out of range",
          usable: (b, a) => b.combatants.some(c => c.effects.some(e => e.key === "restrained" && e.sourceId === a.id && e.data.name === "Rope of Entanglement")) ? "The rope already holds someone" : true,
          async run(b, a, sel) {
            const t = sel.targets[0];
            b.log(`${a.name}'s rope darts toward ${t.name}.`, { actor: a });
            const s = await b.savingThrow(t, "dex", 15, { label: "Rope of Entanglement", by: a, against: "restrained" });
            if (!s.success) b.addEffect(t, "restrained", { source: a, data: { name: "Rope of Entanglement", escape: [{ ability: "str", skill: "athletics", dc: 15, label: "Break free" }, { ability: "dex", skill: "acrobatics", dc: 15, label: "Wriggle free" }] } });
          },
          estimate: (b, a, sel) => R().hasEffect(sel.targets[0], "restrained") ? 0 : b.failChance(sel.targets[0], "dex", 15) * 8 });
      }
    },
    "pipes-of-haunting": {
      arena: "full",
      compile(ctx, inst, api) {
        const key = api.resource(3, "Pipes of Haunting charges");

        const immune = t => !!t._pipesImmune?.[inst.uid];
        const a = api.action(Arena.Spells.builders.saveSpell({
          id: `pipes-${inst.uid}`, name: "Pipes of Haunting", level: 0, isSpell: false, resource: key,
          ability: "wis", condition: { key: "frightened", saveEnds: true }, area: { shape: "emanation", radius: 30 },
          filter: (t, actor, b) => !b.hostile(actor, t) ? "Not chosen" : immune(t) ? "Immune to these pipes" : true,
          text: "Magic action, 1 charge: creatures of your choice within 30 ft make a DC 15 Wisdom save or are Frightened for 1 minute (they repeat the save each turn). A creature that succeeds is immune to these pipes for 24 hours."
        }));
        a.casting = () => ({ dc: 15, mod: 0, attack: 0 });
        a.onSave = async (b, actor, t) => { (t._pipesImmune ||= {})[inst.uid] = true; };
      }
    },
    "robe-of-scintillating-colors": {
      arena: "full",
      compile(ctx, inst, api) {
        const key = api.resource(3, "Robe of Scintillating Colors charges");
        api.action({ id: `scintillate-${inst.uid}`, name: "Robe of Scintillating Colors", cost: "action", resource: key, tags: ["item"], target: { type: "none" },
          text: "Magic action, 1 charge: until the end of your next turn, attacks against you have Disadvantage, and each creature within 30 ft that can see you makes a DC 15 Wisdom save or is Stunned for that long.",
          usable: (b, a) => R().hasEffect(a, "scintillating") ? "Already dazzling" : true,
          async run(b, a) {
            const ends = { id: a.id, at: "end", skip: 1 };
            b.addEffect(a, "scintillating", { source: a, ends });
            b.log(`${a.name}'s robe flares with dazzling colors!`, { actor: a });
            for (const t of b.combatants.filter(c => !c.dead && c !== a && b.distance(a, c) <= 30 && V().canSee(b, c, a))) {
              const s = await b.savingThrow(t, "wis", 15, { label: "Scintillating Colors", by: a, against: "stunned" });
              if (!s.success) b.addEffect(t, "stunned", { source: a, ends });
            }
          },
          estimate: (b, a) => R().hasEffect(a, "scintillating") ? 0 : 3 + b.combatants.filter(c => !c.dead && c !== a && b.distance(a, c) <= 30).reduce((s, c) => s + (b.hostile(a, c) ? 8 : -8) * b.failChance(c, "wis", 15), 0) });
      }
    },
    "dust-of-disappearance": {
      arena: "full", stack: true,
      compile(ctx, inst, api) {
        const key = api.resource(Math.max(1, inst.qty || 1), "Dust of Disappearance");
        api.action({ id: `vanish-dust-${inst.uid}`, name: "Dust of Disappearance", cost: "action", resource: key, tags: ["item"], target: { type: "none" },
          text: "Utilize: you and each creature within 10 ft are Invisible for 2d4 minutes; each one's invisibility ends right after it attacks, deals damage or casts a spell.",
          async run(b, a) {
            b.log(`${a.name} throws the dust into the air!`, { actor: a });
            for (const t of b.combatants.filter(c => !c.dead && b.distance(a, c) <= 10)) b.addEffect(t, "invisibleSpell", { source: a });
          },
          estimate: (b, a) => R().hasEffect(a, "invisibleSpell") ? 0 : 3 + b.combatants.filter(c => !c.dead && c !== a && b.distance(a, c) <= 10).reduce((s, c) => s + (b.hostile(a, c) ? -3 : 3), 0) });
      }
    }
  };

  const mon = id => (Arena.Monsters || []).find(m => m.id === id);
  const GIANT_FLY = { id: "giant-fly", name: "Giant Fly", kind: "monster", size: 2, type: "Large Beast", ac: 11, hp: 19, speed: 30, fly: 60, prof: 2, cr: "0",
    abilities: { str: 14, dex: 13, con: 13, int: 2, wis: 10, cha: 3 }, senses: { darkvision: 60 }, actions: [] };

  function summonFromItem(b, a, ids, { label, hostile = false, kind = "item", link = false } = {}) {
    const out = [];
    let neutral = null;
    for (const id of ids) {
      const m = typeof id === "object" ? id : mon(id);
      if (!m) continue;
      if (hostile) {
        const spot = Arena.Summons.spotNear(b, a, m.size || 1);
        if (!spot) continue;
        const c = Arena.createCombatant({ ...m, ownInitiative: true }, { team: (neutral = neutral || b.neutralTeam()), controller: "ai", x: spot.x, y: spot.y });
        c.name = `${m.name} (from ${label})`;
        b.addCombatant(c, {});
        b.log(`${c.name} appears, and it's hostile!`, { actor: a });
        out.push(c);
        continue;
      }
      const c = Arena.Summons.summon(b, a, { ...m, alwaysCommanded: true, summonKind: kind }, a, { label: m.name, link });
      if (c) out.push(c);
    }
    return out;
  }

  function summonAction(api, inst, { name, pick, text, uses = 1, cost = "action", hostile = null, estimate = 8, concentration = false }) {
    const key = api.resource(uses, name);
    return api.action({ id: `summon-${inst.uid}`, name, cost, resource: key, tags: ["item", ...(concentration ? ["concentration"] : [])], target: { type: "none" }, text,
      async run(b, a) {
        const label = name.split(":")[0];
        if (concentration) { b.endConcentration(a, `switching to the ${label}`); b.startConcentration(a, label, []); }
        b.log(`${a.name} uses the ${label}.`, { actor: a });
        summonFromItem(b, a, pick(b, a), { label, hostile: hostile ? hostile(b, a) : false, link: concentration });
      },
      estimate: (b, a) => !b.enemiesOf(a).some(e => R().isActive(e)) ? 0 : concentration && a.concentration ? estimate / 2 : estimate });
  }
  const ELEMENTAL_RULE = (id, word) => ({
    arena: "partial", missing: `The ${word} the item needs isn't tracked; the elemental appears beside you.`,
    compile(ctx, inst, api) { summonAction(api, inst, { name: Arena.Items.byId[id]?.name || id, pick: () => [`${word === "water" ? "water" : word === "fire" ? "fire" : word === "air" ? "air" : "earth"}-elemental`],
      text: `Magic action: summon a ${cap(word)} Elemental that obeys you and acts right after you. Once a day.`, estimate: 12 }); }
  });
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const BAGS = {
    gray: ["weasel", "giant-rat", "badger", "boar", "panther", "giant-badger", "dire-wolf", "giant-elk"],
    rust: ["rat", "owl", "mastiff", "goat", "giant-goat", "giant-boar", "lion", "brown-bear"],
    tan: ["jackal", "ape", "baboon", "axe-beak", "black-bear", "giant-weasel", "giant-hyena", "tiger"]
  };
  const FIGURINES = [
    ["bronze-griffon", "Bronze Griffon", ["griffon"]], ["ebony-fly", "Ebony Fly", [GIANT_FLY]], ["golden-lions", "Golden Lions (pair)", ["lion", "lion"]],
    ["goat-of-travail", "Ivory Goat of Travail", ["giant-goat"]], ["marble-elephant", "Marble Elephant", ["elephant"]], ["obsidian-steed", "Obsidian Steed", ["nightmare"]],
    ["onyx-dog", "Onyx Dog", ["mastiff"]], ["serpentine-owl", "Serpentine Owl", ["giant-owl"]], ["silver-raven", "Silver Raven", ["raven"]]
  ].map(([id, name, ids]) => ({ id, name, ids }));
  const HORNS = [["silver", "Silver (2 spirits)", 2, null], ["brass", "Brass (3; Simple weapons)", 3, "simple"], ["bronze", "Bronze (4; Medium armor)", 4, "medium"], ["iron", "Iron (5; Martial weapons)", 5, "martial"]]
    .map(([id, name, n, req]) => ({ id, name, n, req }));

  Object.assign(RULES, {
    "horn-of-valhalla": {
      arena: "full", variants: HORNS,
      compile(ctx, inst, api) {
        const v = api.variant;

        const trained = !v.req || (v.req === "medium" ? ctx.armorTraining?.has("medium") : Arena.Equipment.weapons.filter(w => w.cat === v.req).every(w => ctx.isWeaponTrained?.(w)));
        if (!trained) ctx.warnings.push(`Horn of Valhalla (${v.id}): you don't meet its requirement, so the spirits will attack you.`);
        summonAction(api, inst, { name: "Horn of Valhalla", pick: () => Array(v.n).fill({ ...mon("berserker"), conditionImmune: [...(mon("berserker")?.conditionImmune || []), "charmed", "frightened"] }),
          hostile: () => !trained, estimate: trained ? 6 * v.n : 0,
          text: `Magic action: ${v.n} warrior spirits (Berserkers, immune to Charmed and Frightened) appear${trained ? " and follow your commands" : "; you don't meet the requirement, so they attack you"}. Once a week.` });
      }
    },
    "staff-of-the-python": {
      arena: "full",
      compile(ctx, inst, api) {
        summonAction(api, inst, { name: "Staff of the Python", pick: () => [{ ...mon("giant-constrictor-snake"), summonKind: `python-${inst.uid}` }], estimate: 9,
          text: "Magic action: throw the staff; it becomes a Giant Constrictor Snake under your control that acts right after you. If the snake drops to 0 HP, the staff is destroyed." });
        api.action({ id: `python-back-${inst.uid}`, name: "Staff of the Python: revert", cost: "bonus", tags: ["item"], target: { type: "none" },
          text: "Bonus Action: the snake turns back into the staff (it can't become a snake again for an hour).",
          usable: (b, a) => b.combatants.some(c => !c.dead && c.companionOf === a.id && /Giant Constrictor Snake/.test(c.name)) ? true : "No snake",
          async run(b, a) { const s = b.combatants.find(c => !c.dead && c.companionOf === a.id && /Giant Constrictor Snake/.test(c.name)); if (s) b.kill(s, `${s.name} turns back into a staff.`); },
          estimate: () => 0 });
      }
    },
    "figurine-of-wondrous-power": {
      arena: "partial", missing: "The Goat of Terror and Goat of Traveling, riding, and the Obsidian Steed's 10% chance to ignore you.",
      variants: FIGURINES,
      compile(ctx, inst, api) { const v = api.variant; summonAction(api, inst, { name: `Figurine: ${v.name}`, pick: () => v.ids, estimate: 7,
        text: `Magic action: throw the figurine; it becomes ${v.ids.length > 1 ? "two creatures" : "a creature"} that obeys you and acts right after you.` }); }
    },
    "bowl-of-commanding-water-elementals": ELEMENTAL_RULE("bowl-of-commanding-water-elementals", "water"),
    "brazier-of-commanding-fire-elementals": ELEMENTAL_RULE("brazier-of-commanding-fire-elementals", "fire"),
    "censer-of-controlling-air-elementals": ELEMENTAL_RULE("censer-of-controlling-air-elementals", "air"),
    "stone-of-controlling-earth-elementals": ELEMENTAL_RULE("stone-of-controlling-earth-elementals", "earth"),
    "elemental-gem": {
      arena: "full", stack: true,
      variants: [["blue-sapphire", "Blue Sapphire (Air)", "air"], ["emerald", "Emerald (Water)", "water"], ["red-corundum", "Red Corundum (Fire)", "fire"], ["yellow-diamond", "Yellow Diamond (Earth)", "earth"]].map(([id, name, el]) => ({ id, name, el })),
      compile(ctx, inst, api) { const v = api.variant; summonAction(api, inst, { name: `Elemental Gem (${v.name})`, uses: Math.max(1, inst.qty || 1), pick: () => [`${v.el}-elemental`], estimate: 12,
        text: `Utilize: break the gem and a${v.el === "air" || v.el === "earth" ? "n" : ""} ${cap(v.el)} Elemental appears; it obeys you and acts right after you.` }); }
    },
    "efreeti-bottle": {
      arena: "full",
      compile(ctx, inst, api) {
        const key = api.resource(1, "Efreeti Bottle");
        api.action({ id: `efreeti-${inst.uid}`, name: "Efreeti Bottle", cost: "action", resource: key, tags: ["item"], target: { type: "none" },
          text: "Magic action: open it. Roll 1d10: on a 1 the Efreeti attacks you; on a 10 it casts Wish once for you (you choose, and the stress isn't yours), then leaves; otherwise it obeys you for the fight.",
          async run(b, a) {
            const r = D().die(10);
            b.log(`${a.name} unstoppers the bottle; smoke pours out.`, { actor: a, detail: `1d10 = ${r}` });
            const [ef] = summonFromItem(b, a, ["efreeti"], { label: "Efreeti Bottle", hostile: r === 1 });
            if (r === 10 && Arena.Spells.byId.wish) {
              a.resources.efreetiWish = { max: 1, left: 1 };
              b.addEffect(a, "efreetiWish", { source: a, data: { efreetiId: ef?.id } });
              b.log(`"Speak your wish," the efreeti rumbles.`, { actor: a });
            }
          },
          estimate: (b, a) => b.enemiesOf(a).some(e => R().isActive(e)) ? 10 : 0 });
      }
    },
    "ring-of-djinni-summoning": {
      arena: "partial", missing: "The djinni appears beside you, not anywhere you choose within 120 ft.",
      compile(ctx, inst, api) { summonAction(api, inst, { name: "Ring of Djinni Summoning", pick: () => ["djinni"], estimate: 14, concentration: true,
        text: "Magic action: summon a Djinni that obeys you and acts right after you. It stays while you keep Concentration (up to 1 hour) or until it drops to 0 HP. Once a day." }); }
    },
    "bag-of-tricks": {
      arena: "full", variants: Object.keys(BAGS).map(id => ({ id, name: cap(id) })),
      compile(ctx, inst, api) {
        const list = BAGS[api.variant.id];
        summonAction(api, inst, { name: "Bag of Tricks", uses: 3, pick: () => [list[D().die(8) - 1]], estimate: 3,
          text: `Magic action: pull out a fuzzy ball and throw it; it becomes a random Beast (1d8: ${list.map(id => mon(id)?.name || id).join(", ")}) that fights on your side. Three a day.` });
      }
    },

    "helm-of-brilliance": {
      arena: "full",

      counts: [
        { key: "diamond", label: "Diamonds", min: 0, max: 10, value: 5 }, { key: "ruby", label: "Rubies", min: 0, max: 20, value: 11 },
        { key: "opal-fire", label: "Fire opals", min: 0, max: 30, value: 16 }, { key: "opal", label: "Opals", min: 0, max: 40, value: 22 }
      ],
      compile(ctx, inst, api) {
        const n = k => countOf(inst, "helm-of-brilliance", k);
        if (n("ruby") > 0) api.resist(["fire"]);
        if (n("diamond")) api.resource(n("diamond"), "Helm of Brilliance diamonds", "diamond");
        if (n("ruby")) api.resource(n("ruby"), "Helm of Brilliance rubies", "ruby");
        if (n("opal-fire")) api.resource(n("opal-fire"), "Helm of Brilliance fire opals", "opal-fire");
        if (n("opal")) api.resource(n("opal"), "Helm of Brilliance opals", "opal");
        const spell = (id, suffix, label) => { if (!n(suffix)) return; const k = `${api.key}-${suffix}`; ctx.actions.push({ spell: id, castWith: { dc: 18, ability: "int" }, freeResource: k, freeCost: 1, slotless: true, itemUid: inst.uid, label, source: "Helm of Brilliance" }); };
        spell("prismatic-spray", "diamond", "Prismatic Spray (Helm of Brilliance, a diamond)");
        spell("wall-of-fire", "ruby", "Wall of Fire (Helm of Brilliance, a ruby)");
        spell("fireball", "opal-fire", "Fireball (Helm of Brilliance, a fire opal)");
        spell("daylight", "opal", "Daylight (Helm of Brilliance, an opal)");
        api.action({ id: `brilliance-flame-${inst.uid}`, name: "Helm of Brilliance: flaming weapon", cost: "action", tags: ["item"], target: { type: "none" },
          text: "Magic action: your weapon bursts into flame; your hits with it deal an extra 1d6 Fire damage.",
          usable: (b, a) => R().hasEffect(a, "brilliantFlame") ? "Already ablaze" : helmGems(a, "fire opals") > 0 ? true : "No fire opals left",
          async run(b, a) { b.addEffect(a, "brilliantFlame", { source: a }); b.log(`${a.name}'s weapon bursts into flame.`, { actor: a }); },
          estimate: (b, a) => R().hasEffect(a, "brilliantFlame") || !a.actions.some(x => x.weapon) ? 0 : a.attacksPerAction * 2 });
      },

      afterCastSpell(battle, c) { if (!c._rubyGone && helmGems(c, "rubies") === 0) loseRubyResistance(c); },

      enemyTurnStart: async (battle, c, owner) => {
        if (!isType(c, "undead") || battle.distance(owner, c) > 30 || owner._helmBroken || !(helmGems(owner, "diamonds") > 0)) return;
        await battle.applyDamageParts(c, [{ expr: "1d6", type: "radiant", label: "Helm of Brilliance" }], { attacker: owner });
      },

      async onDamaged(battle, c, dealt, opts) {
        const failed = c._lastSave && !c._lastSave.success && c._lastSave.spell;
        if (c._helmBroken || !failed || opts.fromAttack || !opts.source?.tags?.includes("spell") || !(c._lastDamageByType?.fire > 0) || c.dead) return;
        c._lastSave = null;
        const roll = D().die(20);
        if (roll !== 1) return;
        const gems = ["diamonds", "rubies", "fire opals", "opals"].reduce((s, g) => s + (helmGems(c, g) || 0), 0);
        c._helmBroken = true;
        for (const k of Object.keys(c.resources)) if (/^Helm of Brilliance /.test(c.template.resourceNames?.[k] || "")) c.resources[k].left = 0;
        loseRubyResistance(c);
        const flame = c.effects.find(e => e.key === "brilliantFlame"); if (flame) battle.removeEffect(c, flame);
        battle.log(`${c.name}'s Helm of Brilliance flares and shatters, spraying beams of light!`, { actor: c, detail: "d20: 1" });
        for (const t of battle.combatants.filter(x => x !== c && !x.dead && R().isActive(x) && battle.distance(c, x) <= 60)) {
          const s = await battle.savingThrow(t, "dex", 17, { label: "Helm of Brilliance", by: c });
          if (!s.success && gems > 0) await battle.applyDamageParts(t, [{ expr: String(gems), type: "radiant", label: "Helm of Brilliance" }], { attacker: c });
        }
      }
    },
    "gem-of-brightness": {
      arena: "partial", missing: "Its light.",
      compile(ctx, inst, api) {
        const key = api.resource(50, "Gem of Brightness charges");
        const beam = api.action(Arena.Spells.builders.saveSpell({ id: `gem-beam-${inst.uid}`, name: "Gem of Brightness: beam", level: 0, isSpell: false, resource: key, range: 60,
          ability: "con", condition: { key: "blinded", saveEnds: true }, conditionValue: 6,
          text: "Magic action, 1 charge: a creature within 60 ft makes a DC 15 Constitution save or is Blinded for 1 minute (it repeats the save each turn)." }));
        beam.casting = () => ({ dc: 15, mod: 0, attack: 0 });
        const flare = api.action(Arena.Spells.builders.saveSpell({ id: `gem-flare-${inst.uid}`, name: "Gem of Brightness: flare (5 charges)", level: 0, isSpell: false, resource: key, resourceCost: 5,
          ability: "con", condition: { key: "blinded", saveEnds: true }, area: { shape: "cone", size: 30 },
          text: "Magic action, 5 charges: each creature in a 30-foot Cone makes a DC 15 Constitution save or is Blinded for 1 minute." }));
        flare.casting = () => ({ dc: 15, mod: 0, attack: 0 });
        flare.resourceCost = 5;
      }
    },
    "ring-of-feather-falling": { arena: "full", compile() {}, safeFall: true },

    "ring-of-jumping": { arena: "full", compile(ctx, inst, api) { api.resource(99, "Ring of Jumping"); api.spell("jump", { selfOnly: true, label: "Jump (Ring of Jumping)" }); } },
    "ring-of-warmth": {
      arena: "full", compile() {},
      reduceIncoming(battle, c, info) {
        if (!(info.byType.cold > 0)) return;
        const r = D().roll("2d8");
        info.byType.cold = Math.max(0, info.byType.cold - r.total);
        battle.log(`${c.name}'s ring blunts the cold.`, { actor: c, detail: `${r.text} less Cold damage` });
      }
    },
    "boots-of-the-winterlands": { arena: "partial", missing: "Ignoring icy or snowy Difficult Terrain (maps don't mark it).", compile(ctx, inst, api) { api.resist(["cold"]); } },
    "cloak-of-arachnida": {
      arena: "partial", missing: "The doubled Web area.",
      compile(ctx, inst, api) { api.resist(["poison"]); api.resource(1, "Cloak of Arachnida (Web)"); api.spell("web", { cost: 1, dc: 13 }); },

      climbs: true, ignoresWebs: true
    },
    "rod-of-rulership": {
      arena: "partial", missing: "Commanding the charmed creatures: here they just won't attack you.",
      compile(ctx, inst, api) {
        const key = api.resource(1, "Rod of Rulership");
        const a = api.action(Arena.Spells.builders.saveSpell({ id: `rulership-${inst.uid}`, name: "Rod of Rulership", level: 0, isSpell: false, resource: key,
          ability: "wis", condition: { key: "charmedSpell" }, area: { shape: "emanation", radius: 120 },
          filter: (t, actor, b) => b.hostile(actor, t) && V().canSee(b, actor, t) ? true : "Not chosen",
          text: "Magic action: each creature of your choice you can see within 120 ft makes a DC 15 Wisdom save or is Charmed by you (it ends if you or your allies harm it). Once a day." }));
        a.casting = () => ({ dc: 15, mod: 0, attack: 0 });
      }
    },
    "necklace-of-prayer-beads": {
      arena: "partial", missing: "The Bead of Wind Walking: Wind Walk takes a minute to cast and isn't for fights.",

      counts: [
        { key: "bless", label: "Blessing", min: 0, max: 6, value: 2 }, { key: "cure", label: "Curing", min: 0, max: 6, value: 1 },
        { key: "favor", label: "Favor", min: 0, max: 6, value: 1 }, { key: "smite", label: "Smiting", min: 0, max: 6, value: 1 },
        { key: "summons", label: "Summons", min: 0, max: 6, value: 0 }, { key: "wind", label: "Wind Walking", min: 0, max: 6, value: 0 }
      ],
      compile(ctx, inst, api) {
        const n = k => countOf(inst, "necklace-of-prayer-beads", k);
        const total = ["bless", "cure", "favor", "smite", "summons", "wind"].reduce((s, k) => s + n(k), 0);
        if (total < 3 || total > 6) ctx.warnings.push(`Necklace of Prayer Beads: it has 1d4 + 2 magic beads (3 to 6), not ${total}.`);
        const bead = (spell, suffix, label, extra = {}) => {
          if (!n(suffix) || !Arena.Spells.byId[spell] || Arena.Spells.get(spell).notSimulated) return;
          const k = api.resource(n(suffix), `Prayer Beads (${label})`, suffix);
          ctx.actions.push({ spell, freeResource: k, freeCost: 1, slotless: true, itemUid: inst.uid, actionCost: "bonus", label: `${Arena.Spells.get(spell).name} (Bead of ${label}, Bonus Action)`, source: "Necklace of Prayer Beads", ...extra });
        };
        bead("bless", "bless", "Blessing");
        bead("cure-wounds", "cure", "Curing", { castLevel: 2 });
        bead("greater-restoration", "favor", "Favor");
        bead("shining-smite", "smite", "Smiting");
        bead("guardian-of-faith", "summons", "Summons");
      }
    },
    "oil-of-slipperiness": {
      arena: "partial", missing: "Pouring it as Grease.", stack: true,
      compile() {},
      onBattleStart(battle, c) { battle.addEffect(c, "freedomOfMovement", { source: c }); battle.log(`${c.name} is slick with Oil of Slipperiness (Freedom of Movement).`, { actor: c }); }
    },
    "lantern-of-revealing": {
      arena: "partial", missing: "Lowering the hood: it's lit for the whole fight.",
      compile() {}, revealsInvisible: 30, light: { bright: 30, dim: 30 }
    },
    "eversmoking-bottle": {
      arena: "partial", missing: "The cloud growing each minute, and closing the bottle.",
      compile(ctx, inst, api) {
        const key = api.resource(1, "Eversmoking Bottle");
        api.action({ id: `smoke-${inst.uid}`, name: "Eversmoking Bottle", cost: "action", resource: key, tags: ["item"], target: { type: "none" },
          text: "Magic action: open the bottle; smoke fills a 60-foot Emanation around you, Heavily Obscured.",
          async run(b, a) { b.addZone({ owner: a, x: a.x, y: a.y, z: 0, affectsAll: true, enter: false, endTurn: false, name: "Eversmoking Bottle", radius: 60, obscures: "heavy" }); b.log(`Thick smoke billows from ${a.name}'s bottle.`, { actor: a }); },
          estimate: () => 0 });
      }
    },
    "pipes-of-the-sewers": {
      arena: "partial", missing: "Calling one to three swarms with separate charges (each use calls one), rats being Indifferent to you, and how many rats are nearby (there always are).",
      compile(ctx, inst, api) {
        const key = api.resource(3, "Pipes of the Sewers charges");
        api.action({ id: `sewer-pipes-${inst.uid}`, name: "Pipes of the Sewers", cost: "action", resource: key, tags: ["item"], target: { type: "none" },
          text: "Magic action, 1 charge: a Swarm of Rats answers the music. It makes a DC 15 Wisdom save: on a failure it obeys you and acts right after you; on a success it scurries off.",
          async run(b, a) {
            b.log(`${a.name} plays the pipes; rats pour out of the cracks.`, { actor: a });
            const [sw] = summonFromItem(b, a, ["swarm-of-rats"], { label: "Pipes of the Sewers" });
            if (!sw) return;
            const s = await b.savingThrow(sw, "wis", 15, { label: "Pipes of the Sewers", by: a });
            if (s.success) b.kill(sw, `${sw.name} ignores the tune and scurries away.`);
          },
          estimate: (b, a) => b.enemiesOf(a).some(e => R().isActive(e)) ? 3 : 0 });
      }
    },
    "potion-of-animal-friendship": {
      arena: "partial", missing: "Drinking and casting are one Magic action here.", stack: true,
      compile(ctx, inst, api) { api.resource(Math.max(1, inst.qty || 1), "Potion of Animal Friendship"); api.spell("animal-friendship", { cost: 1, level: 3, dc: 13, label: "Animal Friendship (Potion, level 3)" }); }
    }
  });
  Arena.Effects.add({
    brilliantFlame: {
      name: "Flaming weapon (Helm of Brilliance)", tone: "good", text: "Weapon hits deal an extra 1d6 Fire damage.",
      onAttackHit(h) { if (h.opts.isWeapon) h.extraDamage.push({ expr: "1d6", type: "fire", label: "Helm of Brilliance" }); }
    }
  });

  function potion(id, o) {
    const def = I.byId[id];
    if (!def) return;
    Object.assign(def, {
      arena: o.arena || "full", missing: o.missing, stack: true,
      compile(ctx, inst, api) {
        const key = api.resource(Math.max(1, inst.qty || 1), def.name);
        api.action({
          id: `potion-${inst.uid}`, name: `Drink / give: ${def.name}`, cost: "bonus", resource: key, tags: ["item"],
          target: { type: "creature", who: "ally", range: 5 }, text: `${o.text} Bonus Action, on you or a creature within 5 ft.`,
          validTarget: (b, a, t, from = a) => b.distance({ ...a, x: from.x, y: from.y }, t) <= 5 ? true : "Out of reach",
          async run(b, a, sel) { const t = sel.targets?.[0] || a; b.log(`${t === a ? `${a.name} drinks` : `${a.name} gives ${t.name}`} a ${def.name}.`, { actor: a }); await o.effect(b, a, t); },
          estimate: (b, a, sel) => o.estimate ? o.estimate(b, a, sel.targets?.[0] || a) : 0
        });
      }
    });
  }
  potion("potion-of-flying", { text: "A Fly Speed equal to its Speed for 1 hour, and it can hover.",
    effect: async (b, a, t) => { b.addEffect(t, "itemFlight", { source: a, data: { uid: `potion-${t.id}`, name: "Potion of Flying", speed: "walk", hover: true } }); },
    estimate: (b, a, t) => R().canFly(t) ? 0 : t === a && a.actions.some(x => x.tags?.includes("ranged") || x.weapon?.range) ? 1.5 : 0 });
  potion("potion-of-gaseous-form", { text: "The effect of Gaseous Form for 1 hour (no Concentration); a Bonus Action ends it early.",
    effect: async (b, a, t) => { b.addEffect(t, "gaseous", { source: a, data: { potion: true } }); } });
  potion("potion-of-diminution", { text: "The reduce effect of Enlarge/Reduce for 1d4 hours: one size smaller, Disadvantage on Strength checks and saves, weapon damage 1d4 lower.",
    effect: async (b, a, t) => { const old = t.size; if (old > 0) b.resize(t, old - 1); b.addEffect(t, "reduced", { source: a, data: { oldSize: old } }); } });

  const HOOKS = ["onAttackHit", "attackerMods", "targetMods", "saveMods", "checkMods", "rescueOptions", "initiativeMods", "onTurnStart", "onBattleStart", "reduceIncoming", "senses", "swimSpeed", "safeFall", "enemyTurnStart", "revealsInvisible", "light", "onDamaged", "afterCastSpell", "climbs", "ignoresWebs"];
  const features = [];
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
