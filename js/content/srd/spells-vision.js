/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, V = () => Arena.Vision;
  const { base, inRange, areaMethods, buffSpell } = Arena.Spells.builders;

  function visionZone(battle, actor, sel, z) {
    return battle.addZone({ owner: actor, x: sel.point.x, y: sel.point.y, z: sel.point.z || 0, affectsAll: true, enter: false, endTurn: false, ...z });
  }

  const levelOf = zone => zone.spell?.level ?? zone.spellLevel ?? 99;

  const overlap = (battle, a, b) => {
    const ca = battle.zoneCenter(a), cb = battle.zoneCenter(b);
    const ra = (a.radius || 0) + (a.light ? (a.light.bright || 0) + (a.light.dim || 0) - (a.radius || 0) : 0);
    const rb = (b.radius || 0) + (b.light ? (b.light.bright || 0) + (b.light.dim || 0) - (b.radius || 0) : 0);
    return ca && cb && battle.distance(ca, cb) <= Math.max(a.radius || 0, ra) + Math.max(b.radius || 0, rb);
  };

  function dispelZone(battle, zone, why) {
    const owner = battle.byId(zone.ownerId);
    battle.removeZone(zone);
    if (zone.concentration && owner?.concentration?.name === zone.name) battle.endConcentration(owner, why);
    battle.log(`${zone.name} is dispelled (${why}).`, {});
  }

  const seesInDark = (c, magical) => { const s = V().senses(c); return magical ? (s.devilsSight || s.truesight || s.blindsight) > 0 : (s.darkvision || s.devilsSight || s.truesight || s.blindsight) > 0; };
  const sideSees = (battle, actor, magical) => {
    const mine = battle.alliesOf(actor, true).filter(R().isActive), theirs = battle.enemiesOf(actor).filter(R().isActive);
    return { mine: mine.filter(c => seesInDark(c, magical)).length / Math.max(1, mine.length), theirs: theirs.filter(c => seesInDark(c, magical)).length / Math.max(1, theirs.length) };
  };

  Arena.Effects.add({
    shedsLight: {
      name: "Glowing", tone: "good",
      text: "Something you carry sheds Bright Light and Dim Light around you.",
      light: (c, e) => e.data.light
    },
    darkvisionSpell: {
      name: "Darkvision", tone: "good",
      text: "Darkvision out to 150 feet.",
      senses: { darkvision: 150 }
    },
    passWithoutTrace: {
      name: "Pass without Trace", tone: "good", aura: { radius: 30 },
      text: "You and allies within 30 feet get +10 to Dexterity (Stealth) checks.",
      allyCheckMods(ctx, ally) { if (ctx.skill === "stealth" && ctx.battle.distance(ally, ctx.creature) <= 30) ctx.flatBonus.push({ value: 10, label: "Pass without Trace" }); }
    },
    stinkingNausea: {
      name: "Retching", tone: "bad", condition: true, conditionKey: "poisoned",
      text: "Poisoned by Stinking Cloud: no action or Bonus Action this turn.",
      attackerMods(ctx) { ctx.dis("attacker is Poisoned"); },
      checkMods(ctx) { ctx.dis("Poisoned"); }
    }
  });

  function carriedLight(o) {
    return {
      ...base(o),
      target: { type: "self" },
      tags: ["spell", "buff", "light"],
      summary: () => `Bright Light ${o.bright} ft, Dim Light ${o.dim} ft more, around you`,
      async run(battle, actor) {
        for (const e of actor.effects.filter(e => e.key === "shedsLight" && e.data.spell === o.name)) battle.removeEffect(actor, e);
        battle.addEffect(actor, "shedsLight", { source: actor, data: { spell: o.name, light: { bright: o.bright, dim: o.dim } } });
        battle.log(`${actor.name} casts ${o.name}: ${o.what}.`, { actor });
      },

      estimate(battle, actor) {
        if (actor.effects.some(e => e.key === "shedsLight")) return 0;
        const dark = battle.enemiesOf(actor).filter(R().isActive).some(e => !V().canSee(battle, actor, e) && battle.distance(actor, e) <= o.bright + o.dim + 30);
        return dark ? 4 : 0;
      }
    };
  }

  Arena.Spells.add([
    carriedLight({ name: "Light", level: 0, bright: 20, dim: 20, what: "the gear in hand glows",
      text: "An object you carry sheds Bright Light in a 20-foot radius and Dim Light for 20 feet more, for 1 hour. Casting it again moves the light." }),
    carriedLight({ name: "Continual Flame", level: 2, bright: 20, dim: 20, what: "a heatless flame springs from the gear in hand",
      text: "A flame springs from an object you carry: Bright Light in a 20-foot radius and Dim Light for 20 feet more, until dispelled." }),

    {
      ...base({ name: "Dancing Lights", level: 0, concentration: true, text: "Concentration. Glowing lights (one Medium form here) appear within 120 ft and shed Dim Light in a 10-foot radius. A Bonus Action moves them up to 60 feet." }),
      ...areaMethods({ shape: "sphere", radius: 10, range: 120 }),
      tags: ["spell", "concentration", "zone", "light"],
      summary: () => "Dim Light 10 ft, movable",
      async run(battle, actor, sel) {
        battle.endConcentration(actor, "switching to Dancing Lights");
        const zone = visionZone(battle, actor, sel, { name: "Dancing Lights", radius: 0, light: { bright: 0, dim: 10 }, concentration: true });
        const mover = battle.addEffect(actor, "movableZone", { source: actor, data: { zoneId: zone.id, name: "the Dancing Lights", move: 60, cost: "bonus" } });
        battle.startConcentration(actor, "Dancing Lights", [{ target: actor, effect: mover }]);
        battle.log(`${actor.name} casts Dancing Lights.`, { actor });
      },
      estimate(battle, actor, sel) {
        if (actor.concentration || V().ambient(battle.grid) === 2) return 0;
        const t = battle.creatureAt?.(sel.point.x, sel.point.y);
        return t && battle.hostile(actor, t) && !V().canSee(battle, actor, t) ? 3 : 0;
      }
    },

    {
      ...base({ name: "Darkness", level: 2, concentration: true, text: "Concentration. Magical Darkness fills a 15-foot-radius sphere within 60 ft for 10 minutes. Darkvision can't see through it and nonmagical light can't light it. It dispels light from spells of level 2 or lower that it overlaps." }),
      ...areaMethods({ shape: "sphere", radius: 15, range: 60 }),
      tags: ["spell", "concentration", "zone"],
      summary: () => "15-ft sphere of magical Darkness",
      async run(battle, actor, sel) {
        battle.endConcentration(actor, "switching to Darkness");
        const zone = visionZone(battle, actor, sel, { name: "Darkness", radius: 15, darkness: true, concentration: true, spellLevel: 2 });
        battle.startConcentration(actor, "Darkness", []);
        battle.log(`${actor.name} casts Darkness.`, { actor });

        for (const z of [...battle.zones]) if (z !== zone && z.light && levelOf(z) <= 2 && overlap(battle, z, zone)) dispelZone(battle, z, "Darkness");
        for (const c of battle.combatants) for (const e of c.effects.filter(e => e.key === "shedsLight" && ["Light", "Continual Flame"].includes(e.data.spell))) {
          if (battle.inZone(zone, c)) { battle.removeEffect(c, e); battle.log(`${c.name}'s ${e.data.spell} goes out.`, { actor: c }); }
        }
      },

      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const s = sideSees(battle, actor, true);
        if (s.mine <= s.theirs) return 0;
        const hit = this.affected(battle, actor, sel);
        return hit.filter(t => battle.hostile(actor, t)).length * 4 * (s.mine - s.theirs);
      }
    },

    {
      ...base({ name: "Daylight", level: 3, text: "For 1 hour, sunlight fills a 60-foot-radius sphere within 60 ft (Bright Light), with Dim Light 60 feet beyond. It dispels Darkness from spells of level 3 or lower that it overlaps." }),
      ...areaMethods({ shape: "sphere", radius: 60, range: 60 }),
      tags: ["spell", "zone", "light"],
      summary: () => "60-ft sphere of sunlight",
      async run(battle, actor, sel) {
        const zone = visionZone(battle, actor, sel, { name: "Daylight", radius: 0, light: { bright: 60, dim: 60 }, sunlight: true, spellLevel: 3 });
        battle.log(`${actor.name} casts Daylight.`, { actor });
        for (const z of [...battle.zones]) if (z !== zone && z.darkness && levelOf(z) <= 3 && overlap(battle, { ...zone, radius: 60 }, z)) dispelZone(battle, z, "Daylight");

        Arena.PrismaticWall?.daylight(battle);
      },
      estimate(battle, actor) {
        const dark = battle.zones.some(z => z.darkness && battle.hostile(actor, battle.byId(z.ownerId) || actor));
        const s = sideSees(battle, actor, false);
        const night = V().ambient(battle.grid) < 2 && s.mine < s.theirs;
        const sunHaters = battle.enemiesOf(actor).filter(e => e.features.some(f => f.sunlightSensitive)).length;
        return (dark ? 8 : 0) + (night ? 5 : 0) + sunHaters * 3;
      }
    },

    {
      ...base({ name: "Fog Cloud", level: 1, concentration: true, text: "Concentration. A 20-foot-radius sphere of fog within 120 ft, Heavily Obscured, for 1 hour. +20 ft radius per slot level above 1st." }),
      ...areaMethods({ shape: "sphere", radius: 20, range: 120 }),
      tags: ["spell", "concentration", "zone"],
      summary: () => "Heavily Obscured sphere of fog",
      async run(battle, actor, sel) {
        battle.endConcentration(actor, "switching to Fog Cloud");
        const r = 20 * (sel.slotLevel || 1);
        visionZone(battle, actor, sel, { name: "Fog Cloud", radius: r, obscures: "heavy", concentration: true });
        battle.startConcentration(actor, "Fog Cloud", []);
        battle.log(`${actor.name} casts Fog Cloud.`, { actor });
      },

      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const s = sideSees(battle, actor, true);
        const hit = this.affected(battle, actor, sel);
        const foes = hit.filter(t => battle.hostile(actor, t)).length;
        return s.mine > s.theirs ? foes * 3 * (s.mine - s.theirs) : 0;
      }
    },

    {
      ...base({ name: "Stinking Cloud", level: 3, concentration: true, text: "Concentration. A 20-foot-radius sphere of gas within 90 ft, Heavily Obscured, for 1 minute. A creature that starts its turn in it makes a Constitution save or is Poisoned until the end of that turn, and can't take an action or a Bonus Action." }),
      ...areaMethods({ shape: "sphere", radius: 20, range: 90 }),
      tags: ["spell", "concentration", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} CON · gas that stops actions`; },
      async run(battle, actor, sel) {
        battle.endConcentration(actor, "switching to Stinking Cloud");
        const dc = this.casting(actor).dc;
        visionZone(battle, actor, sel, {
          name: "Stinking Cloud", radius: 20, obscures: "heavy", concentration: true, startTurn: true,
          async onHit(b, t, zone) {
            if (R().conditionImmune(t, "poisoned")) return;
            const save = await b.savingThrow(t, "con", dc, { label: "Stinking Cloud", by: actor, against: "poisoned" });
            if (save.success) return;
            b.addEffect(t, "stinkingNausea", { source: actor, ends: { id: t.id, at: "end" } });
            if (t.turn) { t.turn.actionsLeft = 0; t.turn.bonusLeft = 0; }
            b.log(`${t.name} retches in the Stinking Cloud and can't act this turn.`, { actor: t });
          }
        });
        battle.startConcentration(actor, "Stinking Cloud", []);
        battle.log(`${actor.name} casts Stinking Cloud.`, { actor });
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const dc = this.casting(actor).dc;
        return this.affected(battle, actor, sel).reduce((s, t) => {
          const p = battle.failChance(t, "con", dc, "poisoned");
          return s + (battle.hostile(actor, t) ? 9 * p : -9 * p);
        }, 0);
      }
    },

    {
      ...base({ name: "Sleet Storm", level: 3, concentration: true, text: "Concentration. A 20-foot-radius, 40-foot-tall cylinder of sleet within 150 ft for 1 minute: Heavily Obscured and Difficult Terrain. A creature that enters it (first time on a turn) or starts its turn there makes a Dexterity save or falls Prone and loses Concentration. Exposed flames there are doused." }),
      ...areaMethods({ shape: "sphere", radius: 20, range: 150 }),
      tags: ["spell", "concentration", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} DEX · sleet: Prone, Difficult Terrain`; },
      async run(battle, actor, sel) {
        battle.endConcentration(actor, "switching to Sleet Storm");
        const dc = this.casting(actor).dc;
        const zone = visionZone(battle, actor, sel, {
          name: "Sleet Storm", radius: 20, obscures: "heavy", concentration: true, startTurn: true, enter: true, slows: true,
          async onHit(b, t) {

            if (!t._torchOut && t.features.some(f => f.id === "lit-torch")) { t._torchOut = true; b.changed(); b.log(`The sleet puts out ${t.name}'s torch.`, { actor: t }); }

            const save = await b.savingThrow(t, "dex", dc, { label: "Sleet Storm", by: actor });
            if (save.success) return;
            if (!R().hasEffect(t, "prone")) { b.addEffect(t, "prone", { source: actor }); b.log(`${t.name} slips and falls Prone.`, { actor: t }); }
            if (t.concentration) b.endConcentration(t, "Sleet Storm");
          }
        });
        battle.startConcentration(actor, "Sleet Storm", []);
        battle.log(`${actor.name} casts Sleet Storm.`, { actor });
        for (const t of battle.combatants.filter(t => !t.dead && t !== actor && battle.inZone(zone, t))) await battle.zoneHit(zone, t);
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        return this.affected(battle, actor, sel).reduce((s, t) => s + (t === actor ? -6 : battle.hostile(actor, t) ? 5 : -5), 0);
      }
    },

    {
      ...buffSpell({ name: "Pass without Trace", level: 2, self: true, effect: "passWithoutTrace", concentration: true, summary: "+10 Stealth for you and allies within 30 ft", text: "Concentration. For 1 hour, you and allies within 30 feet of you get +10 to Dexterity (Stealth) checks." }),

      estimate(battle, actor) {
        if (actor.concentration || R().hasEffect(actor, "passWithoutTrace")) return 0;
        const hiders = battle.alliesOf(actor, true).filter(a => R().isActive(a) && battle.distance(a, actor) <= 30 && a.actions.some(x => /hide/.test(x.id) && x.cost === "bonus")).length;
        return hiders * 2;
      }
    },
    {
      ...buffSpell({ name: "Darkvision", level: 2, range: 5, effect: "darkvisionSpell", summary: "Darkvision 150 ft for 8 hours", text: "A willing creature you touch gains Darkvision out to 150 feet for 8 hours." }),
      estimate(battle, actor, sel) {
        if (V().ambient(battle.grid) === 2) return 0;
        return sel.targets.filter(t => !R().hasEffect(t, "darkvisionSpell") && !(V().senses(t).darkvision >= 150)).length * 3;
      }
    }
  ]);
})();
