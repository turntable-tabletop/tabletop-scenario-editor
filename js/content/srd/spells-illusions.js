/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, V = () => Arena.Vision;
  const { base, inRange, areaMethods } = Arena.Spells.builders;

  Arena.Effects.add({
    phantasm: {
      name: "Phantasmal Force", tone: "bad",
      text: "Believes in a phantasm only it can perceive, and takes 2d8 Psychic damage from it on each of the caster's turns. A Study action (Intelligence (Investigation) check) sees through it and ends the spell.",

      onRemove(battle, c, e) {
        const caster = battle.byId(e.sourceId);
        if (caster?.concentration?.name === "Phantasmal Force" && caster.concentration.links.some(l => l.effect === e)) battle.endConcentration(caster, `${c.name} saw through the phantasm`);
      }
    },

    phantasmMaker: {
      name: "Phantasmal Force (caster)", tone: "good",
      text: "Your phantasm deals 2d8 Psychic damage to its victim at the start of each of your turns.",
      async onTurnStart(battle, c, e) {
        const t = battle.byId(e.data.targetId);
        if (!t || t.dead || !t.effects.some(x => x.key === "phantasm" && x.sourceId === c.id)) return;
        const r = Arena.Dice.roll(e.data.damage || "2d8");
        await battle.dealDamage(t, r.total, "psychic", { attacker: c, detail: `Phantasmal Force: ${r.text}` });
      }
    }
  });

  function illusion(battle, actor, spell, cells, { name, concentration }) {
    const dc = spell.casting(actor).dc;
    const zone = battle.addZone({
      owner: actor, name, cells, concentration, affectsAll: true, enter: true, endTurn: false, obscures: "heavy",
      illusion: { dc, seen: [actor.id] },

      async onHit(b, t, z) {
        if (z.illusion.seen.includes(t.id)) return;
        z.illusion.seen.push(t.id);
        b.log(`${t.name} passes right through the ${name}: it's an illusion!`, { actor: t });
        b.changed();
      },

      actionsFor(b, c) {
        return [{
          id: `study-illusion-${zone.id}`, name: `Study the ${name}`, cost: "action", tags: ["basic", "study"], target: { type: "none" },
          text: `Intelligence (Investigation) check, DC ${dc}: on a success you see the ${name} for the illusion it is.`,
          usable: (bb, a) => zone.illusion.seen.includes(a.id) ? "You've seen through it" : true,
          async run(bb, a) {
            const r = await bb.abilityCheck(a, "int", dc, { skill: "investigation", label: `Study the ${name}` });
            if (!r.success) return;
            zone.illusion.seen.push(a.id);
            bb.log(`${a.name} sees through the ${name}.`, { actor: a });
            bb.changed();
          },

          estimate(bb, a) {
            if (zone.illusion.seen.includes(a.id)) return 0;
            const hidden = bb.enemiesOf(a).filter(e => R().isActive(e) && !V().canSee(bb, a, e)).length;
            return hidden ? 3 * hidden * bb.checkChance(a, [{ ability: "int", skill: "investigation" }], dc) : 0;
          }
        }];
      }
    });
    return zone;
  }

  Arena.Features.add([{ id: "illusory-double", name: "Illusion", sharesSpace: true, text: "An intangible illusion: creatures pass through it, and nothing that strikes it does anything." }]);
  Arena.Effects.add({
    illusoryDouble: {
      name: "Illusory Double", tone: "neutral",
      text: "An illusion of its maker. It lasts while they concentrate.",
      onRemove(battle, c) { if (!c.departed && !c._fading) { c._fading = true; battle.leaveBattle(c, `${c.name} fades away.`); } }
    },
    doubleMaker: {
      name: "Illusory Double", tone: "good", label: e => e.data.spell,
      text: "Your illusory double is on the field. A Magic action moves it.",
      grantsActions: (e, c) => [{
        id: `move-double-${e.data.spell.toLowerCase().replace(/ /g, "-")}`, name: `Move the double (${e.data.spell})`, cost: "action", tags: ["spell-effect"],
        target: { type: "point", range: 5280 },
        text: `Your double moves up to ${e.data.move} ft to a square you choose.`,
        usable: (b, a) => b.byId(e.data.doubleId) && !b.byId(e.data.doubleId).dead ? true : "The double is gone",
        validPoint(b, a, p) {
          const d = b.byId(e.data.doubleId);
          if (!d) return "The double is gone";
          if (!b.grid.inBounds(p.x, p.y) || b.grid.isWall(p.x, p.y)) return "Not there";
          return Arena.Geometry.distanceFt(d, { x: p.x, y: p.y, size: 1 }) <= e.data.move ? true : `Up to ${e.data.move} ft`;
        },
        async run(b, a, sel) {
          const d = b.byId(e.data.doubleId);
          if (!d) return;
          d.x = sel.point.x; d.y = sel.point.y;
          b.log(`${a.name}'s double moves.`, { actor: a });
          b.changed();
        },
        estimate: () => 0
      }]
    }
  });

  function makeDouble(battle, actor, x, y, { spell, fragile, move }) {
    const dc = Arena.Spells.byId[spell.toLowerCase().replace(/ /g, "-")].casting(actor).dc;
    const T = actor.template;
    const reveal = (b, d, team) => {
      if (!team || d.revealedTo.includes(team)) return;
      d.revealedTo.push(team);
      b.changed();
    };
    const tpl = {
      id: `${T.id}-double`, name: `${actor.name} (double)`, kind: "monster", type: T.type || "Medium Humanoid", size: actor.size,
      color: T.color, art: T.art || Arena.TokenArt?.monsters?.[T.id], mainClass: T.mainClass,
      ac: R().ac(actor), hp: 1, speed: actor.baseSpeed, abilities: { ...actor.abilities }, prof: actor.prof,
      actions: [], features: ["illusory-double"], illusory: true, inert: true,
      text: `An illusion made by ${actor.name}'s ${spell}.`,
      async onStruck(b, d, attacker) {
        b.log(`It passes right through ${d.name}: it's an illusion!`, { actor: d });
        if (attacker) reveal(b, d, attacker.team);
        if (fragile) { const owner = b.byId(d.ownerOfDouble); if (owner?.concentration) b.endConcentration(owner, "the image was struck"); else b.leaveBattle(d, `${d.name} vanishes.`); }
      }
    };
    const d = Arena.createCombatant(tpl, { team: actor.team, controller: actor.controller, x, y, z: actor.z || 0 });
    d.revealedTo = [];
    d.ownerOfDouble = actor.id;
    battle.addCombatant(d, { companionOf: actor });
    battle.order = battle.order.filter(o => o !== d);

    const link = { key: "illusoryDouble", sourceId: actor.id, data: {} };
    d.effects.push(link);

    battle.addZone({
      owner: actor, name: `${actor.name}'s double`, cells: [], concentration: true, affectsAll: true, enter: false, endTurn: false,
      actionsFor(b, c) {
        if (!b.hostile(actor, c)) return [];
        return [{
          id: `study-double-${d.id}`, name: `Study ${d.name}`, cost: "action", tags: ["basic", "study"], target: { type: "none" },
          text: `Intelligence (Investigation) check, DC ${dc}: on a success your side sees ${d.name} for the illusion it is.`,
          usable: () => d.dead ? "It's gone" : d.revealedTo.includes(c.team) ? "Already seen through" : true,
          async run(bb, a) {
            const r = await bb.abilityCheck(a, "int", dc, { skill: "investigation", label: `Study ${d.name}` });
            if (!r.success) return;
            reveal(bb, d, a.team);
            bb.log(`${a.name} sees that ${d.name} is an illusion.`, { actor: a });
          },
          estimate(bb, a) { return d.dead || d.revealedTo.includes(a.team) ? 0 : 2 * bb.checkChance(a, [{ ability: "int", skill: "investigation" }], dc); }
        }];
      }
    });
    return { double: d, link };
  }

  function illusionValue(battle, actor, cells) {
    const covered = c => cells.some(k => battle.covers(c, k.x, k.y));
    const allies = battle.alliesOf(actor, true).filter(a => R().isActive(a) && covered(a));
    if (battle.combatants.some(c => !c.dead && battle.hostile(actor, c) && covered(c))) return 0;
    const shooters = battle.enemiesOf(actor).filter(e => R().isActive(e) && e.actions.some(a => a.weapon?.range || a.tags?.includes("spell")));
    return allies.length && shooters.length ? allies.reduce((s, a) => s + (a.hp < a.maxHp / 2 ? 4 : 2), 0) : 0;
  }

  function imageSpell(o) {
    return {
      ...base({ name: o.name, level: o.level, concentration: o.concentration, text: o.text }),
      ...areaMethods({ shape: "square", size: o.size, range: o.range }),
      tags: ["spell", "zone", ...(o.concentration ? ["concentration"] : [])],
      summary: () => o.summary,
      async run(battle, actor, sel) {
        const conc = typeof o.concentration === "function" ? o.concentration(sel.slotLevel || o.level) : o.concentration;
        if (conc) battle.startConcentration(actor, o.name, []);
        const cells = this.areaCells(battle, actor, sel.point);

        if (o.replaces) battle.zones = battle.zones.filter(z => !(z.ownerId === actor.id && z.name === o.object && z.illusion));
        illusion(battle, actor, this, cells, { name: o.object, concentration: conc });
        battle.log(`${actor.name} casts ${o.name}: ${o.appears}.`, { actor });
      },
      estimate(battle, actor, sel) {
        if (o.concentration && actor.concentration) return 0;
        return illusionValue(battle, actor, this.areaCells(battle, actor, sel.point));
      }
    };
  }

  const doubleSpell = o => ({
    ...base({ name: o.name, level: o.level, concentration: true, text: o.text }),
    tags: ["spell", "concentration"],
    target: o.anywhere ? { type: "point", range: 5280 } : { type: "self" },
    ...(o.anywhere ? { validPoint: (b, a, p) => b.grid.inBounds(p.x, p.y) && !b.grid.isWall(p.x, p.y) ? true : "Not there" } : {}),
    summary: () => o.summary,
    async run(battle, actor, sel) {
      battle.endConcentration(actor, `switching to ${o.name}`);
      const at = o.anywhere && sel.point ? sel.point : actor;
      const { double: d, link } = makeDouble(battle, actor, at.x, at.y, { spell: o.name, fragile: o.fragile, move: o.move });
      const links = [{ target: d, effect: link }];
      const maker = battle.addEffect(actor, "doubleMaker", { source: actor, data: { spell: o.name, doubleId: d.id, move: o.move === "double" ? 2 * R().speed(actor) : o.move } });
      if (maker) links.push({ target: actor, effect: maker });
      if (o.invisible) { const inv = battle.addEffect(actor, "invisibleSpell", { source: actor }); if (inv) links.push({ target: actor, effect: inv }); }
      battle.log(`${actor.name} casts ${o.name}: ${o.appears}.`, { actor });
      battle.startConcentration(actor, o.name, links);
    },
    estimate(battle, actor) {
      if (actor.concentration) return 0;
      const foes = battle.enemiesOf(actor).filter(e => R().isActive(e)).length;
      return foes ? o.value : 0;
    }
  });

  const list = [
    doubleSpell({
      name: "Mislead", level: 5, invisible: true, move: "double", value: 10, summary: "Invisible, and a double appears",
      appears: "it turns invisible as an illusory double appears where it stood",
      text: "Concentration, up to 1 hour. You become Invisible (until you attack or cast a spell) as an illusory double of you appears in your space. The double lasts for the duration; as a Magic action you can move it up to twice your Speed. It's intangible: attacks and spells pass through it, and a creature that strikes it, or takes the Study action and passes an Intelligence (Investigation) check against your spell save DC, sees through it (its whole side does). (Seeing through its eyes isn't simulated.)"
    }),
    doubleSpell({
      name: "Project Image", level: 7, anywhere: true, fragile: true, move: 60, value: 4, summary: "An illusory copy of you, anywhere",
      appears: "an illusory copy of it appears",
      text: "Concentration, up to 1 day. An illusory copy of you appears at a point you choose (anywhere on the battlefield). As a Magic action you can move it up to 60 ft. It's intangible: if it's struck by an attack or any damage, it vanishes and the spell ends. A creature that strikes it, or takes the Study action and passes an Intelligence (Investigation) check against your spell save DC, sees through it (its whole side does). (Seeing and hearing through it, and casting spells as if from its space, aren't simulated.)"
    }),
    imageSpell({
      name: "Minor Illusion", level: 0, size: 5, range: 30, object: "illusory crate", replaces: true, appears: "an illusory crate appears", summary: "A 5-ft illusory object to hide in",
      text: "For 1 minute, the image of an object no larger than a 5-foot cube appears within 30 ft. It blocks sight, so a creature can hide inside or behind it. Anyone who touches it, or takes the Study action and succeeds on an Intelligence (Investigation) check against your spell save DC, sees through it. Casting it again ends the earlier illusion. (The sound option has no arena effect.)"
    }),
    imageSpell({
      name: "Silent Image", level: 1, size: 15, range: 60, concentration: true, object: "silent image", appears: "an illusory object appears", summary: "A 15-ft illusory object (Concentration)",
      text: "Concentration. For up to 10 minutes, the image of an object or phenomenon no larger than a 15-foot cube appears within 60 ft. It blocks sight. Anyone who touches it, or takes the Study action and succeeds on an Intelligence (Investigation) check against your spell save DC, sees through it. (Moving the image isn't offered.)"
    }),
    imageSpell({
      name: "Major Image", level: 3, size: 20, range: 120, concentration: slot => slot < 4, object: "major image", appears: "a vivid illusion appears", summary: "A 20-ft illusion with sound and smell",
      text: "Concentration (none when cast with a level 4+ slot: it lasts until dispelled). The image of an object or phenomenon no larger than a 20-foot cube appears within 120 ft, with sound, smell and temperature. It blocks sight. Anyone who touches it, or takes the Study action and succeeds on an Intelligence (Investigation) check against your spell save DC, sees through it. (Moving the image isn't offered.)"
    }),
    {
      ...base({ name: "Phantasmal Force", level: 2, concentration: true, text: "Concentration. A creature within 60 ft makes an Intelligence save. On a failure, for up to 1 minute it believes in a phantasm only it can perceive, which deals 2d8 Psychic damage to it at the start of each of your turns. It can take the Study action to see through it (Intelligence (Investigation) check against your spell save DC), which ends the spell. (The phantasm's other uses, such as a fake bridge, aren't simulated.)" }),
      tags: ["spell", "concentration"],
      target: { type: "creature", who: "enemy", range: 60 },
      validTarget: (b, a, t, from) => inRange(b, a, t, 60, from),
      summary(actor) { return `DC ${this.casting(actor).dc} INT · 2d8 Psychic each turn`; },
      async run(battle, actor, sel) {
        const t = sel.targets[0], dc = this.casting(actor).dc;
        battle.log(`${actor.name} casts Phantasmal Force on ${t.name}.`, { actor });
        battle.startConcentration(actor, "Phantasmal Force", []);
        const s = await battle.savingThrow(t, "int", dc, { label: "Phantasmal Force", by: actor });
        if (s.success) { battle.endConcentration(actor, "the target saw through it"); return; }
        const e = battle.addEffect(t, "phantasm", { source: actor, data: { dc, damage: "2d8", escape: [{ ability: "int", skill: "investigation", dc, label: "Study the phantasm" }] } });
        if (actor.concentration && e && !e.blocked) {
          actor.concentration.links.push({ target: t, effect: e });
          const m = battle.addEffect(actor, "phantasmMaker", { source: actor, data: { targetId: t.id, damage: "2d8" } });
          if (m) actor.concentration.links.push({ target: actor, effect: m });
        }
      },
      estimate(battle, actor, sel) {
        const t = sel.targets[0];
        if (actor.concentration || R().hasEffect(t, "phantasm")) return 0;
        return battle.failChance(t, "int", this.casting(actor).dc) * 9 * 2;
      }
    }
  ];
  Arena.Spells.add(list);
})();
