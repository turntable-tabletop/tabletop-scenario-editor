/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice, G = () => Arena.Geometry;
  const I = Arena.Items;
  const resKey = (c, name) => Object.keys(c.resources || {}).find(k => c.template.resourceNames?.[k] === name);
  const isType = (c, word) => new RegExp(word, "i").test(c.template?.type || "");

  Arena.Effects.add({
    candleLit: {
      name: "Candle of Invocation", tone: "good",
      text: "The Candle of Invocation burns, shedding Dim Light in a 30-foot radius: Advantage on D20 Tests (attack rolls, saving throws and ability checks).",
      light: { bright: 0, dim: 30 },
      attackerMods(ctx) { ctx.adv("Candle of Invocation"); },
      saveMods(ctx) { ctx.adv("Candle of Invocation"); },
      checkMods(ctx) { ctx.adv("Candle of Invocation"); }
    },
    horseshoes: {
      name: "Horseshoes of Speed", tone: "good", speedBonus: 30,
      text: "Wears Horseshoes of Speed: its Speed is 30 ft higher."
    },
    horseshoesZephyr: {
      name: "Horseshoes of a Zephyr", tone: "good", waterWalk: true,
      text: "Wears Horseshoes of a Zephyr: it floats just above the ground, walking on water and ignoring Difficult Terrain."
    },
    horseshoesPartial: {
      name: "Horseshoes (being fitted)", tone: "neutral", label: e => `Horseshoes: ${e.data.n} of 4 on`,
      text: "Some of a set of magic horseshoes are on. They work once all four are."
    },
    featherWhip: {
      name: "Feather Token whip", tone: "good",
      text: "A floating whip from a Feather Token: a Bonus Action sends it up to 20 ft to lash a creature within 10 ft of it (+9 to hit, 1d6 + 5 Force). It vanishes if you're Incapacitated.",
      onTurnStart(battle, c, e) { if (R().isIncapacitated(c)) { battle.removeEffect(c, e); battle.log(`${c.name}'s floating whip vanishes.`, { actor: c }); } }
    }
  });

  const shoeKey = kind => kind === "zephyr" ? "horseshoesZephyr" : "horseshoes";
  function shoe(b, mount, kind, by) {
    const old = mount.effects.find(e => e.key === "horseshoesPartial" && e.data.kind === kind);
    if (old) b.removeEffect(mount, old);
    b.addEffect(mount, shoeKey(kind), { source: by, data: { kind } });

    if (kind === "zephyr" && !mount.features.some(f => f.id === "horseshoes-zephyr")) mount.features.push({ id: "horseshoes-zephyr", name: "Horseshoes of a Zephyr", text: "Ignores Difficult Terrain (magic horseshoes).", ignoresDifficultTerrain: true });
    b.log(`${mount.name} wears all four ${kind === "zephyr" ? "Horseshoes of a Zephyr" : "Horseshoes of Speed"}.`, { actor: mount });
  }

  const canWearShoes = t => t.kind !== "hero" && (t.size || 1) >= 2 && isType(t, "beast|monstrosity") && !((R().flySpeed?.(t) || 0) > 0 && !(t.baseSpeed > 10));

  const FEATHERS = [["anchor", "Anchor"], ["bird", "Bird"], ["fan", "Fan"], ["swan-boat", "Swan Boat"], ["tree", "Tree"], ["whip", "Whip"]];
  function horseshoeRule(kind) {
    const name = kind === "zephyr" ? "Horseshoes of a Zephyr" : "Horseshoes of Speed";
    return {
      arena: "full",
      compile(ctx, inst, api) {
        api.feature(`item-horseshoes-${kind}`);
        api.action({
          id: `horseshoe-${inst.uid}`, name: `${name}: fit a shoe`, cost: "action", tags: ["item"], target: { type: "creature", who: "ally", range: 5 }, itemUid: inst.uid,
          text: `Magic action: fit one of the four horseshoes to a horse or similar creature next to you (a Large or bigger Beast or Monstrosity). Once all four are on, ${kind === "zephyr" ? "it walks on water and ignores Difficult Terrain" : "its Speed rises by 30 ft"}. (If you start the fight mounted, your mount already wears them.)`,
          usable: (b, a) => a._shoesOn?.[inst.uid] ? "All four are already on" : true,
          validTarget: (b, a, t, from = a) => !canWearShoes(t) ? "Only a horse or similar creature" : b.distance({ ...a, x: from.x, y: from.y }, t) <= 5 ? true : "Out of reach",
          async run(b, a, sel) {
            const t = sel.targets[0];
            let e = t.effects.find(x => x.key === "horseshoesPartial" && x.data.kind === kind);
            if (!e) e = b.addEffect(t, "horseshoesPartial", { source: a, data: { kind, n: 0 } });
            e.data.n++;
            b.log(`${a.name} fits a horseshoe to ${t.name} (${e.data.n} of 4).`, { actor: a });
            if (e.data.n >= 4) { shoe(b, t, kind, a); a._shoesOn = { ...(a._shoesOn || {}), [inst.uid]: t.id }; }
          },
          estimate: () => 0
        });
      }
    };
  }
  const features = [
    { id: "item-horseshoes-speed", name: "Horseshoes of Speed", text: "Its mount wears Horseshoes of Speed (magic item).",
      onBattleStart(b, c) { const m = b.mountOf?.(c); if (m) shoe(b, m, "speed", c); } },
    { id: "item-horseshoes-zephyr", name: "Horseshoes of a Zephyr", text: "Its mount wears Horseshoes of a Zephyr (magic item).",
      onBattleStart(b, c) { const m = b.mountOf?.(c); if (m) shoe(b, m, "zephyr", c); } }
  ];

  const RULES = {
    "ring-of-three-wishes": {
      arena: "full",
      compile(ctx, inst, api) { api.resource(3, "Ring of Three Wishes charges"); api.spell("wish", { cost: 1, label: "Wish (Ring of Three Wishes, 1 charge)" }); }
    },
    "cubic-gate": {
      arena: "full",
      compile(ctx, inst, api) { api.resource(3, "Cubic Gate charges"); api.spell("gate", { cost: 1 }); api.spell("plane-shift", { cost: 1 }); }
    },
    "candle-of-invocation": {
      arena: "partial", missing: "A Cleric or Druid in its light casting level 1 spells without slots, and allies in its light getting the Advantage too.",
      compile(ctx, inst, api) {
        const key = api.resource(1, "Candle of Invocation");
        api.action({
          id: `candle-${inst.uid}`, name: "Candle of Invocation: light it", cost: "action", resource: key, tags: ["item", "magic"], target: { type: "none" }, itemUid: inst.uid,
          text: "Magic action: light the candle. While it burns (all fight) you have Advantage on D20 Tests.",
          async run(b, a) { b.addEffect(a, "candleLit", { source: a }); b.log(`${a.name} lights the Candle of Invocation.`, { actor: a }); },
          estimate: (b, a) => b.enemiesOf(a).some(e => R().isActive(e)) ? 8 : 0
        });

        api.spell("gate", { cost: 1, label: "Gate (Candle of Invocation: destroys the candle)" });
      }
    },
    "ring-of-water-walking": {
      arena: "full",
      compile(ctx, inst, api) { api.resource(99, "Ring of Water Walking"); api.spell("water-walk", { cost: 0, selfOnly: true, label: "Water Walk (Ring of Water Walking, on yourself)" }); }
    },
    "rod-of-resurrection": {
      arena: "partial", missing: "Resurrection takes an hour, so it can't be cast from the rod in a fight (Wish can duplicate it).",
      compile(ctx, inst, api) { api.resource(5, "Rod of Resurrection charges"); api.spell("heal", { cost: 1 }); }
    },
    "horseshoes-of-speed": horseshoeRule("speed"),
    "horseshoes-of-a-zephyr": horseshoeRule("zephyr"),
    "feather-token": {
      arena: "partial", missing: "The Anchor, Fan and Swan Boat (ships and boats aren't on maps) and the Bird (a flying mount that can't attack).", stack: true,
      variants: FEATHERS.map(([id, name]) => ({ id, name })), variantLabel: "Token",
      compile(ctx, inst, api) {
        const v = api.variant.id;
        const key = api.resource(Math.max(1, inst.qty || 1), `Feather Token (${api.variant.name})`);
        if (v === "whip") {
          const whip = a => a.effects.find(e => e.key === "featherWhip" && e.data.uid === inst.uid);
          api.action({
            id: `feather-whip-${inst.uid}`, name: "Feather Token (Whip): throw it", cost: "action", resource: key, tags: ["item", "magic"], target: { type: "point", range: 10 },
            text: "Magic action: throw the token to a point within 10 ft; a floating whip appears there. Then a Bonus Action lashes a creature within 10 ft of the whip.",
            validPoint: (b, a, p) => !b.grid.inBounds(p.x, p.y) ? "Off the map" : G().distanceFt(a, { x: p.x, y: p.y, size: 1 }) <= 10 ? true : "Out of range",
            async run(b, a, sel) { b.addEffect(a, "featherWhip", { source: a, data: { uid: inst.uid, x: sel.point.x, y: sel.point.y } }); b.log(`${a.name} tosses a feather; it becomes a floating whip.`, { actor: a }); },
            estimate: (b, a) => whip(a) ? 0 : b.enemiesOf(a).some(e => R().isActive(e) && b.distance(a, e) <= 30) ? 4 : 0
          });
          api.action({
            id: `feather-lash-${inst.uid}`, name: "Feather Token whip: lash", cost: "bonus", tags: ["item", "magic"], target: { type: "creature", who: "enemy", range: 120 },
            text: "Bonus Action: the whip makes a melee spell attack (+9) against a creature within 10 ft of it: 1d6 + 5 Force damage. After its first attack, it can fly up to 20 ft before each one.",
            usable: (b, a) => whip(a) ? true : "Throw the token first",

            validTarget(b, a, t) { const e = whip(a); if (!e) return "No whip"; const reach = e.data.lashed ? 30 : 10; return G().distanceFt({ x: e.data.x, y: e.data.y, size: 1 }, t) <= reach ? true : e.data.lashed ? "Too far from the whip (20 ft of flight, then 10 ft)" : "More than 10 ft from the whip"; },
            async run(b, a, sel) {
              const e = whip(a), t = sel.targets[0];
              if (!e || !t) return;
              if (e.data.lashed && G().distanceFt({ x: e.data.x, y: e.data.y, size: 1 }, t) > 10) {
                const spot = Arena.Summons.spotNear(b, t, 1) || t;
                e.data.x = spot.x; e.data.y = spot.y;
              }
              e.data.lashed = true;
              const spot = { x: e.data.x, y: e.data.y };
              await b.attack({ attacker: a, target: t, source: this, mode: "melee", bonus: 9, damage: "1d6+5", damageType: "force", isSpell: false, from: { x: spot.x, y: spot.y, size: 1 } });
            },
            estimate: (b, a, sel) => whip(a) && sel.targets?.[0] ? 8.5 * 0.6 : 0
          });
        } else if (v === "tree") {
          api.action({
            id: `feather-tree-${inst.uid}`, name: "Feather Token (Tree)", cost: "action", resource: key, tags: ["item", "magic"], target: { type: "point", range: 5 },
            text: "Magic action, outdoors: touch the token to the ground next to you; a 60-foot oak springs up there (a tree that blocks movement and sight).",
            validPoint(b, a, p) {
              const g = b.grid;
              if (g.theme === "indoors" || g.theme === "underground") return "Only outdoors";
              if (!g.inBounds(p.x, p.y) || !["floor", "difficult"].includes(g.get(p.x, p.y))) return "Choose open ground";
              if (G().distanceFt(a, { x: p.x, y: p.y, size: 1 }) > 5) return "Out of reach";
              if (b.creaturesAt(p.x, p.y).length || g.doorAt?.(p.x, p.y) || Arena.Objects?.objectAt(g, p.x, p.y)) return "Something is in the way";
              return true;
            },
            async run(b, a, sel) {
              const p = sel.point;
              if (this.validPoint(b, a, p) !== true) return;
              b.grid.set(p.x, p.y, "wall", "tree"); b.grid.rev = (b.grid.rev || 0) + 1;
              b.log(`${a.name} touches a feather to the ground, and an oak tree bursts up.`, { actor: a });
              b.changed();
            },
            estimate: () => 0
          });
        }
      }
    }
  };

  for (const [id, r] of Object.entries(RULES)) if (I.byId[id]) Object.assign(I.byId[id], r);
  Arena.Features.add(features);
  Arena.ItemsSpells = { shoe, canWearShoes };
})();
