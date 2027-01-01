(function () {
  "use strict";
  const R = () => Arena.Rules;

  function weapon(o) {
    const ranged = !!o.range;

    const shillelagh = actor => (!o.offhand && /^(club|quarterstaff)$/i.test(o.name)) ? actor?.effects?.find(e => e.key === "shillelagh") : null;
    const props = [];
    if (o.finesse || o.ability === "finesse") props.push("Finesse");
    if (o.light) props.push("Light");
    if (o.heavy) props.push("Heavy");
    if (o.twoHanded) props.push(o.twoHandedUnlessMounted ? "Two-Handed (unless mounted)" : "Two-Handed");
    if (o.loading) props.push("Loading");
    if (o.thrown) props.push(`Thrown (${o.thrown[0]}/${o.thrown[1]})`);
    if (o.range) props.push(`Range ${o.range[0]}/${o.range[1]}`);
    if ((o.reach || 5) > 5) props.push("Reach");
    if (o.versatileUsed) props.push("two-handed grip");

    const reachFor = (battle, actor) => (o.reach || 5) + R().reachBonus(actor) + (o.turnReach && battle?.current?.() === actor ? o.turnReach : 0)
      + (o.unarmed ? R().effectDefs(actor).reduce((s, { def, effect }) => s + (R().val(def.unarmedReach, actor, effect) || 0), 0) : 0);

    const action = {
      id: o.id || (o.offhand ? "offhand-" : "weapon-") + o.name.toLowerCase().replace(/[^a-z]+/g, "-"),
      name: o.offhand ? `${o.name} (off-hand)` : o.name,
      cost: o.cost || (o.offhand ? "bonus" : "attack"),
      tags: [o.unarmed ? "unarmed" : "weapon", ranged ? "ranged" : "melee", ...(o.offhand ? ["offhand"] : []), ...(o.tags || [])],
      weapon: o,
      reachFor,
      target: { type: "creature", who: "enemy", range: ranged ? o.range[1] : o.thrown ? o.thrown[1] : (o.reach || 5) },

      abilityFor(actor) {
        const sh = shillelagh(actor);
        if (sh) return sh.data.ability;
        if (o.ability === "finesse") return R().abilityMod(actor, "dex") >= R().abilityMod(actor, "str") ? "dex" : "str";
        if (o.abilityFn) return o.abilityFn(actor);
        return o.ability || (ranged ? "dex" : "str");
      },
      attackBonus(actor) {
        return o.bonus ?? actor.prof + R().abilityMod(actor, this.abilityFor(actor)) + (o.attackBonusExtra || 0);
      },
      damageExpr(actor) {
        if (o.bonus !== undefined) return o.damage;
        if (o.noAbilityDamage) return o.damage;
        const m = R().abilityMod(actor, this.abilityFor(actor));

        const add = (o.offhand && !o.twf ? Math.min(0, m) : m) + (o.damageBonus || 0);

        const die = shillelagh(actor)?.data.die || (o.versatileFree && R().effectDefs(actor).some(x => x.def.freesHand) ? o.versatileFree : o.damage);
        return add ? `${die}${add > 0 ? "+" : ""}${add}` : die;
      },

      costFor(battle, actor) {
        if (o.offhand && o.mastery === "nick" && !actor.turn?.used.nick) return "free";
        return this.cost;
      },
      usable(battle, actor) {
        if (o.usable) { const u = o.usable(battle, actor); if (u !== true) return u; }
        if (!o.offhand) {
          if (o.loading && actor.turn?.loadingFired && actor.turn.attacksLeft > 0) return "Loading: one shot per action";
          return true;
        }
        const t = actor.turn;
        if (!t.lightAttackWith) return "Attack with a Light weapon first";
        if (t.lightAttackWith === o.name && !o.pair) return "Needs a different Light weapon";
        if (t.used.offhand) return "Already made the extra attack";
        return true;
      },

      modeAgainst(battle, actor, target, from = actor) {
        if (ranged) return "ranged";
        const d = Arena.Geometry.distanceFt({ ...actor, ...from }, target);
        return d <= reachFor(battle, actor) ? "melee" : "ranged";
      },

      summary(actor) {
        let dmg = this.damageExpr(actor);

        if (/^\d+([+-]\d+)*$/.test(dmg)) dmg = String(Math.max(0, dmg.match(/[+-]?\d+/g).reduce((s, n) => s + Number(n), 0)));
        return `${R().signed(this.attackBonus(actor))} to hit · ${dmg} ${o.type}`;
      },
      text: o.text || [props.join(", "), o.mastery ? `Mastery: ${cap(o.mastery)}` : ""].filter(Boolean).join(" · "),
      validTarget(battle, actor, target, from = actor) {
        const pos = { ...actor, ...from };
        const d = Arena.Geometry.distanceFt(pos, target);
        const max = ranged ? o.range[1] : Math.max(o.thrown ? o.thrown[1] : 0, reachFor(battle, actor));
        if (d > max) return "Out of range";
        if (!Arena.Geometry.lineOfSight(battle.grid, pos, target)) return "No line of sight";
        const blocked = Arena.Geometry.effectBlocked(battle.grid, pos, target);
        if (blocked) return Arena.Geometry.BLOCKED_BY[blocked];
        return true;
      },
      async run(battle, actor, sel) {
        const target = sel.targets[0];
        const t = actor.turn;
        if (t && !sel.opportunity) {
          if (o.offhand) { t.used.offhand = true; if (sel.paidCost === "free") t.used.nick = true; }
          else if (o.light && this.cost === "attack") t.lightAttackWith = o.name;
          if (o.loading) t.loadingFired = true;
          if ((o.unarmed || o.monk) && this.cost === "attack") t.usedMonkAttack = true;
        }
        if (o.beforeRun) await o.beforeRun(battle, actor, target, sel);

        const ts = sel.trueStrike;
        const bonus = ts ? actor.prof + ts.mod + (o.attackBonusExtra || 0) : this.attackBonus(actor);
        const damage = ts ? `${o.damage}${ts.mod >= 0 ? "+" : ""}${ts.mod}` : this.damageExpr(actor);
        await battle.attack({
          attacker: actor, target, source: this,
          mode: this.modeAgainst(battle, actor, target),
          bonus,
          damage,
          trueStrikeExtra: ts?.extra,
          damageType: o.type,
          abilityMod: R().abilityMod(actor, this.abilityFor(actor)),
          normalRange: ranged ? o.range[0] : o.thrown ? o.thrown[0] : null,
          isWeapon: !o.unarmed,
          isUnarmed: !!o.unarmed,
          opportunity: !!sel.opportunity,
          opportunityAttack: !!sel.opportunityAttack,

          attackAction: this.cost === "attack" && !sel.opportunity && !o.offhand,
          monk: !!(o.monk || o.unarmed),
          finesse: !!(o.finesse || o.ability === "finesse"),
          mastery: o.mastery,
          heavy: o.heavy,
          gwf: o.gwf || (o.gwfFree && R().effectDefs(actor).some(x => x.def.freesHand)),
          extraOnAdvantage: o.extraOnAdvantage,
          extraDamage: o.extraDamage,
          altDamage: o.altDamage,
          onHit: o.onHit,
          onMiss: o.onMiss
        });
      },
      estimate(battle, actor, sel, from) {
        const target = sel.targets[0];
        const p = battle.previewAttack(actor, target, this, from);
        return p.expectedDamage;
      }
    };
    return action;
  }

  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  function offhand(o) {
    return weapon({ ...o, offhand: true, thrown: o.thrown });
  }

  function unarmed(o = {}) {
    return weapon({ id: "unarmed", name: "Unarmed Strike", unarmed: true, damage: "1", type: "bludgeoning", ability: "str", ...o });
  }

  const standCost = actor => actor.features.some(f => f.quickStand) ? 5 : Math.floor(R().speed(actor) / 2);

  const unarmedDc = actor => 8 + R().abilityMod(actor, "str") + actor.prof;

  const bestOf = t => R().saveBonus(t, "str") >= R().saveBonus(t, "dex") ? "str" : "dex";

  const shoveGrapple = [
    {
      id: "shove", name: "Unarmed Strike: Shove", cost: "attack", tags: ["basic", "unarmed"],
      target: { type: "creature", who: "enemy", range: 5 },
      text: "Replace an attack: the target makes a Strength or Dexterity save (DC 8 + your Str + proficiency) or is pushed 5 feet or knocked Prone.",
      validTarget(battle, actor, t, from = actor) {
        if (R().sizeRank(t) > R().sizeRank(actor) + 1) return "Too big to shove";
        return battle.distance({ ...actor, x: from.x, y: from.y }, t) <= 5 ? true : "Out of reach";
      },
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        battle.log(`${actor.name} tries to shove ${t.name}.`, { actor });

        const disReason = actor.features.map(f => f.shoveDisadvantage?.(battle, actor, t)).find(Boolean) || null;
        const s = await battle.savingThrow(t, bestOf(t), unarmedDc(actor), { label: "Shove", by: actor, disReason });
        if (s.success) return;
        const choice = await battle.ask(actor, {
          title: "Shove", text: `${t.name} gives way. Knock it Prone or push it 5 feet?`,
          options: [{ id: "prone", label: "Knock Prone", primary: true }, { id: "push", label: "Push 5 feet" }],
          ai: () => "prone"
        });
        if (choice === "prone") { battle.addEffect(t, "prone", { source: actor }); battle.log(`${t.name} is knocked Prone.`, { actor }); }
        else await battle.push(actor, t, 5);
      },
      estimate(battle, actor, sel) {

        const t = sel.targets[0];
        if (R().hasEffect(t, "prone") || t.hp <= 0) return 0;
        const allies = battle.alliesOf(actor).filter(a => R().isActive(a) && battle.distance(a, t) <= 5).length;
        return allies ? battle.failChance(t, bestOf(t), unarmedDc(actor)) * 4 * allies : 0;
      }
    },
    {
      id: "grapple", name: "Unarmed Strike: Grapple", cost: "attack", tags: ["basic", "unarmed"],
      target: { type: "creature", who: "enemy", range: 5 },
      text: "Replace an attack: the target makes a Strength or Dexterity save (DC 8 + your Str + proficiency) or is Grappled (Speed 0) until it escapes. When you move, you drag it along (each foot costs 1 extra unless it's Tiny or two sizes smaller).",
      validTarget(battle, actor, t, from = actor) {
        if (R().sizeRank(t) > R().sizeRank(actor) + 1) return "Too big to grapple";
        if (t.effects.some(e => e.key === "grappled" && e.sourceId === actor.id)) return "Already grappled";
        return battle.distance({ ...actor, x: from.x, y: from.y }, t) <= 5 ? true : "Out of reach";
      },
      async run(battle, actor, sel) {
        const t = sel.targets[0], dc = unarmedDc(actor);
        battle.log(`${actor.name} tries to grapple ${t.name}.`, { actor });
        const s = await battle.savingThrow(t, bestOf(t), dc, { label: "Grapple", by: actor, against: "grappled" });
        if (!s.success && battle.addEffect(t, "grappled", { source: actor, data: { dc } })) battle.log(`${t.name} is Grappled.`, { actor });
      }
    }
  ];

  const within5 = (battle, actor, t, from = actor) => battle.distance({ ...actor, x: from.x, y: from.y }, t) <= 5;
  const wakeableOn = t => t.effects.filter(e => Arena.Effects.def(e.key)?.wakeable);

  const freeableOn = t => t.effects.flatMap(e => (e.data?.escape || []).filter(x => x.others).map(x => [e, x]));
  const needyAlly = (battle, actor, has) => battle.alliesOf(actor).some(t => !R().isRemoved(t) && within5(battle, actor, t) && has(t).length);
  const skillOf = x => x.skill || ({ str: "athletics", dex: "acrobatics" })[x.ability] || null;

  const assists = [
    {
      id: "wake-ally", name: "Shake Awake", cost: "action", tags: ["basic", "help"], hideUnusable: true,
      target: { type: "creature", who: "ally", range: 5 },
      text: "Shake an ally within 5 ft out of a magical sleep or stupor (Sleep, Hypnotic Pattern, Eyebite…). No check needed.",
      usable: (battle, actor) => needyAlly(battle, actor, wakeableOn) ? true : "No ally nearby to wake",
      validTarget: (battle, actor, t, from = actor) => !wakeableOn(t).length ? "Nothing to wake it from" : within5(battle, actor, t, from) ? true : "Out of reach",
      async run(battle, actor, sel) {
        const t = sel.targets[0], list = wakeableOn(t);
        if (!list.length) return;
        for (const e of list) battle.removeEffect(t, e);
        battle.log(`${actor.name} shakes ${t.name} out of ${list.map(e => Arena.Effects.def(e.key).name).join(" and ")}.`, { actor });
      },

      estimate: (battle, actor, sel) => wakeableOn(sel.targets[0]).length ? 7 : 0
    },
    {
      id: "free-ally", name: "Free an Ally", cost: "action", tags: ["basic", "help"], hideUnusable: true,
      target: { type: "creature", who: "ally", range: 5 },
      text: "Help an ally within 5 ft out of a Net, Ensnaring Strike's vines or similar: make the check it would make to escape. On a success it's free.",
      usable: (battle, actor) => needyAlly(battle, actor, freeableOn) ? true : "No ally nearby to free",
      validTarget: (battle, actor, t, from = actor) => !freeableOn(t).length ? "Nothing to free it from" : within5(battle, actor, t, from) ? true : "Out of reach",
      async run(battle, actor, sel) {
        const t = sel.targets[0], opts = freeableOn(t);
        if (!opts.length) return;
        const nameOf = e => e.data.name || Arena.Effects.def(e.key).name;
        const label = ([e, x]) => `${nameOf(e)}: ${R().ABILITY_NAMES[x.ability]}${skillOf(x) ? ` (${R().SKILL_NAMES[skillOf(x)]})` : ""}, DC ${x.dc}`;
        let pick = opts[0];
        if (opts.length > 1) {
          const best = opts.reduce((p, o) => battle.checkChance(actor, [{ ability: o[1].ability, skill: skillOf(o[1]) }], o[1].dc) > battle.checkChance(actor, [{ ability: p[1].ability, skill: skillOf(p[1]) }], p[1].dc) ? o : p);
          const id = await battle.ask(actor, { title: "Free an Ally", text: `What do you free ${t.name} from?`, options: opts.map((o, i) => ({ id: String(i), label: label(o), primary: o === best })), ai: () => String(opts.indexOf(best)) });
          pick = opts[+id] || best;
        }
        const [e, x] = pick;
        const r = await battle.abilityCheck(actor, x.ability, x.dc, { skill: skillOf(x), label: `Free ${t.name} (${nameOf(e)})` });
        if (!r.success) { battle.log(`${actor.name} can't free ${t.name}.`, { actor }); return; }
        battle.breakFree(t, e);
        battle.log(`${actor.name} frees ${t.name} from the ${nameOf(e)}.`, { actor });
      },
      estimate: (battle, actor, sel) => {
        const o = freeableOn(sel.targets[0])[0];
        return o ? 5 * battle.checkChance(actor, [{ ability: o[1].ability, skill: skillOf(o[1]) }], o[1].dc) : 0;
      }
    }
  ];

  function standard() {
    return [
      {

        id: "release-grapple", name: "Release Grapple", cost: "free", tags: ["basic"], target: { type: "creature", who: "any", range: 15 },
        text: "Let go of a creature you're grappling (no action needed).",
        usable: (battle, actor) => battle.combatants.some(t => t.effects.some(e => e.key === "grappled" && e.sourceId === actor.id)) ? true : "You aren't grappling anyone",
        validTarget: (battle, actor, t) => t.effects.some(e => e.key === "grappled" && e.sourceId === actor.id) ? true : "You aren't grappling it",
        async run(battle, actor, sel) {
          const t = sel.targets[0], e = t?.effects.find(e => e.key === "grappled" && e.sourceId === actor.id);
          if (!e) return;
          battle.removeEffect(t, e);
          battle.log(`${actor.name} lets go of ${t.name}.`, { actor });
        },
        estimate: () => 0
      },
      {

        id: "long-jump", name: "Long Jump", cost: "free", tags: ["movement"], heroOnly: true, target: { type: "point", range: 30 },
        text: "Leap up to your Strength score in feet after moving 10 ft (half that standing), over difficult terrain, water and pits. Each foot costs a foot of movement. Landing in difficult terrain: DC 10 Acrobatics or Prone.",
        summary: c => { const d = Arena.Jumping.distance(null, c); return `${d.feet} ft${d.running ? " running" : " standing"}${d.boost ? " · 30 ft for 10 ft once this turn" : ""}`; },
        rangeFor: (battle, c) => Arena.Jumping.distance(battle, c).feet,
        usable: (battle, actor) => {
          if (Arena.Geometry.aloft(actor)) return "You're in the air";
          if (R().hasEffect(actor, "prone")) return "Stand up first";
          return battle.walkLeft(actor) >= 5 ? true : "No movement left";
        },
        validPoint: (battle, actor, p) => Arena.Jumping.check(battle, actor, p),
        async run(battle, actor, sel) { await Arena.Jumping.jump(battle, actor, sel.point); },
        estimate: () => 0
      },
      {
        id: "drop-concentration", name: "Drop Concentration", cost: "free", tags: ["basic"], target: { type: "none" },
        text: "Stop concentrating on your spell (no action needed).",
        usable: (battle, actor) => actor.concentration ? true : "You aren't concentrating",
        async run(battle, actor) { battle.endConcentration(actor, "dropped it"); },
        estimate: () => 0
      },
      {
        id: "dash", name: "Dash", cost: "action", tags: ["basic"], target: { type: "none" },
        text: "Gain extra movement equal to your Speed for this turn.",
        async run(battle, actor) {

          const flat = actor.features.reduce((s, f) => s + (f.dashBonus || 0), 0);
          actor.turn.dashFeet += R().speed(actor) + flat;
          actor.turn.dashFlat = (actor.turn.dashFlat || 0) + flat;
          battle.log(`${actor.name} dashes.`, { actor });
        }
      },
      {
        id: "disengage", name: "Disengage", cost: "action", tags: ["basic"], target: { type: "none" },
        text: "Your movement doesn't provoke Opportunity Attacks for the rest of this turn.",
        usable: (b, a) => a.turn.disengaged ? "Already disengaged" : true,
        async run(battle, actor) {
          actor.turn.disengaged = true;
          battle.log(`${actor.name} disengages.`, { actor });
        }
      },
      {
        id: "dodge", name: "Dodge", cost: "action", tags: ["basic"], target: { type: "none" },
        text: "Until the start of your next turn, attack rolls against you have Disadvantage and you have Advantage on Dexterity saves.",
        async run(battle, actor) {
          battle.addEffect(actor, "dodging", { source: actor, ends: { id: actor.id, at: "start" } });
          battle.log(`${actor.name} takes the Dodge action.`, { actor });
        }
      },
      {

        id: "help", name: "Help", cost: "action", tags: ["basic"], replacedBy: "familiar-help",
        target: { type: "creature", who: "enemy", range: 5 },
        text: "Distract an enemy within 5 ft: the next attack roll one of your allies makes against it before the start of your next turn has Advantage.",
        validTarget: (b, a, t, from = a) => b.distance({ ...a, x: from.x, y: from.y }, t) <= 5 ? true : "Out of reach",
        async run(battle, actor, sel) {
          const t = sel.targets[0];
          battle.addEffect(t, "helped", { source: actor, ends: { id: actor.id, at: "start" }, data: { team: actor.team } });
          battle.log(`${actor.name} takes the Help action, distracting ${t.name}.`, { actor });
        },

        estimate(b, a, sel) {
          const t = sel.targets?.[0];
          if (!t) return 0;
          return b.alliesOf(a).some(x => x !== a && R().isActive(x) && !R().isIncapacitated(x) && b.distance(x, t) <= 10) ? 1.5 : 0;
        }
      },
      {

        id: "stabilize", name: "Stabilize (Medicine)", cost: "action", tags: ["basic", "heal"],
        target: { type: "creature", who: "ally", range: 5 }, targetDead: false,
        text: "Help a creature at 0 Hit Points within 5 ft: a DC 10 Wisdom (Medicine) check makes it stable.",
        validTarget: (b, a, t, from = a) => t.hp > 0 || t.dead ? "Not dying" : t.stable ? "Already stable" : b.distance({ ...a, x: from.x, y: from.y }, t) <= 5 ? true : "Out of reach",
        async run(battle, actor, sel) {
          const t = sel.targets[0];
          const r = await battle.abilityCheck(actor, "wis", 10, { skill: "medicine", label: `stabilize ${t.name}` });
          if (r.success) { battle.stabilize(t); battle.log(`${actor.name} stabilizes ${t.name}.`, { actor }); }
        },

        estimate: (b, a, sel) => { const t = sel.targets[0]; return t.hp <= 0 && !t.stable ? (2 + 3 * t.deathSaves.fail) * b.checkChance(a, [{ ability: "wis", skill: "medicine" }], 10) : 0; }
      },
      {

        id: "stand", name: "Stand Up", cost: "free", tags: ["basic"], target: { type: "none" }, movementOnly: true,
        text: "Stop being Prone. Costs half your Speed (5 feet with the Athlete feat).",
        usable(battle, actor) {
          if (!R().hasEffect(actor, "prone")) return "Not prone";
          if (R().speed(actor) <= 0) return "Speed 0: can't stand";
          if (battle.movementLeft(actor) < standCost(actor)) return "Not enough movement";
          return true;
        },
        async run(battle, actor) {
          actor.turn.moved += standCost(actor);
          battle.removeEffect(actor, "prone");
          battle.log(`${actor.name} stands up.`, { actor });
        }
      },
      ...shoveGrapple,
      ...assists
    ];
  }

  function needsSight(action) {
    if (action.needsSight !== undefined) return !!action.needsSight;
    return !!(action.tags?.includes("spell") && Arena.SpellMeta?.[action.spellId || action.id]?.s);
  }

  function isValidTarget(battle, actor, action, target, from = actor) {
    if (target.dead && !action.targetDead) return "Dead";
    if (action.targetDead && !target.dead) return "Not dead";
    if (target.lost) return "Gone (fell into a pit)";
    if (target.dead && !Arena.Bodies.isBody(target)) return target.dust ? "Turned to dust" : "No body left";

    const pa = R().pocketOf(actor), pt = target.effects ? R().pocketOf(target) : null;

    const insideTarget = (actor._insideOf && target.id === actor._insideOf) ||
      (target._insideOf === actor.id && target.effects?.some(e => (e.key === "swallowed" || e.key === "engulfed") && e.data?.eaterReaches));
    if (target !== actor && pa !== pt && !insideTarget) return pa ? (actor._insideOf ? "Can't reach out from inside" : "Can't reach out of the extradimensional space") : "Not on this plane right now";
    if (R().isRemoved(target) && target !== actor && !pa && !insideTarget) return "Not on this plane right now";

    if (target !== actor && target.effects) {
      const ward = battle.zones.find(z => z.barrier && battle.inZone(z, actor, from) !== battle.inZone(z, target) &&
        (!action.tags?.includes("spell") || (action.level ?? 0) <= (z.globe ?? 9)));
      if (ward) return `Blocked by the ${ward.name}`;
    }

    if (target !== actor && target.x !== undefined && action.tags?.includes("spell")) {
      const walls = battle.zones.filter(z => z.cells && (typeof z.blocksSpellsThrough === "function" ? z.blocksSpellsThrough(battle) : z.blocksSpellsThrough));
      const line = walls.length ? Arena.Geometry.cellsOnLine(from, target) : [];
      const wall = walls.find(z => line.some(p => z.cells.some(k => k.x === p.x && k.y === p.y) && !battle.covers(target, p.x, p.y) && !battle.covers(from, p.x, p.y)));
      if (wall) return `Spells can't be cast through the ${wall.name}`;
    }

    if (target !== actor && action.tags?.includes("spell") && R().effectDefs(actor).some(x => x.def.selfSpellsOnly)) return "Only on yourself right now";

    if (action.castWith?.targetFilter) { const f = action.castWith.targetFilter(target); if (f !== true) return f || "Not a valid target"; }
    const who = action.target?.who;
    if (who === "enemy" && !battle.hostile(actor, target)) return "Not an enemy";
    if (who === "ally" && battle.hostile(actor, target)) return "Not an ally";
    const check = from => {

      if (target !== actor && battle.hostile(actor, target) && Arena.Hiding?.isHidden(target) && !Arena.Vision.canSee(battle, actor, target, { viewerAt: from })) return "Hidden";

      if (target !== actor && target.effects && needsSight(action) && !Arena.Vision.canSee(battle, actor, target, { viewerAt: from })) return "Can't see it";
      if (action.validTarget) return action.validTarget(battle, actor, target, from);
      return true;
    };
    const ok = check(from);

    if (ok !== true && action.touch && target !== actor) {
      const fam = Arena.Familiar?.deliverer(battle, actor, from);
      if (fam && fam !== target && check(fam) === true) return true;
    }
    return ok;
  }

  function touchDeliverer(battle, actor, action, targets) {
    if (!action.touch) return null;
    const far = (targets || []).filter(t => t !== actor && !t.dead);
    const plain = t => { const saved = action.touch; action.touch = false; try { return isValidTarget(battle, actor, action, t) === true; } finally { action.touch = saved; } };
    if (far.every(plain)) return null;
    return Arena.Familiar?.deliverer(battle, actor) || null;
  }

  Arena.Actions = { weapon, offhand, unarmed, standard, isValidTarget, touchDeliverer, needsSight, unarmedDc, bestOf };
})();
