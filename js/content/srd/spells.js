/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const D = () => Arena.Dice, G = () => Arena.Geometry, R = () => Arena.Rules;
  const ORD = ["Cantrip", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th"];

  const hasFeature = (c, id) => c.features.some(f => f.id === id);

  const cantripMult = actor => { const l = R().charLevel(actor); return 1 + (l >= 5) + (l >= 11) + (l >= 17); };

  const mm = (sel, id) => !!sel?.metamagic?.includes(id);

  const empowerDice = (actor, sel) => !mm(sel, "empowered") ? 0 : mm(sel, "crystal") ? 3 : Math.max(1, R().abilityMod(actor, "cha"));
  const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  function inRange(battle, actor, target, range, from = actor) {
    const r = Arena.Spells.distantRange(actor._distant || actor._aimDistant, range);

    const origins = [{ x: from.x, y: from.y, z: from.z ?? actor.z, size: actor.size, spaceSize: actor.spaceSize }];
    for (const f of actor.features || []) if (f.extraSpellOrigins) origins.push(...f.extraSpellOrigins(battle, actor));

    const mapLink = !!target.effects && actor.effects?.some(e => e.key === "atlasMap" && target.effects.some(x => x.key === "atlasMap" && x.sourceId === e.sourceId));
    let why = "Out of range";
    for (const pos of origins) {
      if (G().distanceFt(pos, target) > r) continue;
      if (!mapLink && !G().lineOfSight(battle.grid, pos, target)) { why = "No line of sight"; continue; }

      const blocked = !mapLink && (target.effects || target.effectLine) && G().effectBlocked(battle.grid, pos, target);
      if (blocked) { why = G().BLOCKED_BY[blocked]; continue; }
      return true;
    }
    return why;
  }

  function rollDamage(expr, { crit = false, empowered = 0, minFace = 0 } = {}) {
    let r = D().roll(expr, { crit, minFace });
    if (empowered > 0) {
      let left = empowered;
      for (const d of r.dice) for (let i = 0; i < d.results.length && left > 0; i++) {
        if (d.results[i] <= d.sides / 2) { const nv = D().die(d.sides); r.total += nv - d.results[i]; d.results[i] = nv; left--; }
      }
      r.text += ` (Empowered)`;
    }
    return r;
  }

  function maxRoll(expr) {
    return D().parse(expr).reduce((sum, t) => sum + t.sign * (t.flat !== undefined ? t.flat : t.count * t.sides), 0);
  }

  function endSpellOn(battle, g) {
    const caster = battle.byId(g.spell.casterId);
    for (const e of g.effects) {
      const owner = battle.byId(e.ownerId);
      battle.removeEffect(owner, e);
      if (caster?.concentration) caster.concentration.links = caster.concentration.links.filter(l => l.effect !== e);
    }
    for (const z of g.zones) battle.removeZone(z);
    battle.log(`${g.spell.name} ends${g.owner ? ` on ${g.owner.name}` : ""}.`, { kind: "save" });
    const conc = caster?.concentration;
    if (conc?.spell?.uid === g.spell.uid && (g.zones.length || !conc.links.length || conc.links.every(l => !battle.byId(l.target?.id)))) battle.endConcentration(caster, "dispelled");
  }

  async function pickBonusTarget(battle, actor, spell, type, candidates) {
    const parts = (actor?.features || []).map(f => [f, f.spellTargetBonus ? f.spellTargetBonus(battle, actor, spell, type) || 0 : 0]).filter(([, n]) => n);
    const amount = parts.reduce((s, [, n]) => s + n, 0), label = parts.map(([f]) => f.name).join(" + ");
    const foes = [...new Set(candidates)].filter(t => t && !t.dead && battle.hostile(actor, t));
    if (!amount || !foes.length) return null;
    let target = foes[0];
    if (foes.length > 1) {
      const kill = foes.find(t => t.hp <= amount + 6);
      const aiPick = (kill || foes.reduce((a, b) => (b.hp > a.hp ? b : a))).id;
      const id = await battle.ask(actor, {
        title: label, text: `Which target takes +${amount} damage from ${spell.name}?`,
        options: foes.map(t => ({ id: t.id, label: `${t.name} (${t.hp} HP)`, primary: t.id === aiPick })), ai: () => aiPick
      });
      target = battle.byId(id) || target;
    }
    for (const f of actor.features) f.useSpellTargetBonus?.(battle, actor);
    return { target, amount, label };
  }

  function spellRangeBonus(actor, spell, range) {
    return (actor?.features || []).reduce((s, f) => s + (f.spellRangeBonus ? f.spellRangeBonus(actor, spell, range) || 0 : 0), 0);
  }

  function cantripBonus(actor, action) {
    let b = 0;
    for (const f of actor?.features || []) if (f.cantripDamageBonus) b += f.cantripDamageBonus(actor, action) || 0;
    return b;
  }

  function base(o) {
    return {
      id: o.id || slug(o.name), name: o.name, level: o.level, cost: o.cost || "action",
      concentration: !!o.concentration, text: o.text, classes: o.classes, school: o.school,
      tags: ["spell", ...(o.concentration ? ["concentration"] : []), ...(o.tags || [])],

      casting(actor) { return R().casting(actor, this); }
    };
  }

  function pointZ(battle, point) {
    if (point.z !== undefined) return point.z;
    return battle.creatureAt?.(point.x, point.y)?.z || 0;
  }

  function verticalGap(c, z) {
    const cz = Math.round((c.z || 0) / 5), lz = Math.round(z / 5), s = c.size || 1;
    return Math.max(0, lz - (cz + s - 1), cz - lz) * 5;
  }

  const spanHits = (c, lo, hi) => G().spansOverlap(c.z || 0, G().heightFt(c), lo, hi - lo);

  function areaMethods(area) {
    const pointed = area.shape === "sphere" || area.shape === "square";

    const heightOk = (battle, actor, point, from, c) => {
      const oz = from.z ?? actor.z ?? 0, pz = pointZ(battle, point);
      switch (area.shape) {
        case "sphere": return verticalGap(c, pz) <= area.radius;
        case "square": { const n = Math.max(1, Math.round(area.size / 5)); const lo = Math.max(0, pz - Math.floor((n - 1) / 2) * 5); return spanHits(c, lo, lo + n * 5); }
        case "cube": return spanHits(c, oz, oz + area.size);
        case "cone": case "line": {
          const o = { x: from.x, y: from.y, size: actor.size, spaceSize: actor.spaceSize };
          const dAim = Math.max(5, G().distanceFt(o, { x: point.x, y: point.y, size: 1 }));
          const d = G().distanceFt(o, { x: c.x, y: c.y, size: c.size, spaceSize: c.spaceSize });
          const axis = oz + (pz - oz) * Math.min(1, d / dAim);
          const half = area.shape === "cone" ? d / 2 : 0;
          return spanHits(c, axis - half, axis + half + 5);
        }
      }
      return true;
    };
    return {
      target: area.shape === "emanation" ? { type: "none" }
        : pointed ? { type: area.shape, size: area.radius || area.size, range: area.range }
        : { type: area.shape, size: area.size, range: area.size },
      areaCells(battle, actor, point, from = actor) {
        const origin = { x: from.x, y: from.y, size: actor.size, spaceSize: actor.spaceSize };
        switch (area.shape) {
          case "cone": return G().coneCells(battle.grid, origin, point, area.size);
          case "line": return G().lineCells(battle.grid, origin, point, area.size);
          case "cube": return G().cubeCells(battle.grid, origin, point, area.size);
          case "sphere": return G().sphereCells(battle.grid, point, area.radius);
          case "square": return G().squareCells(battle.grid, point, area.size);
        }
        return [];
      },

      validPoint(battle, actor, point, from = actor) {
        if (!pointed) return true;
        if (battle.grid.isWall(point.x, point.y)) return "That's a wall";
        return inRange(battle, actor, { x: point.x, y: point.y, z: pointZ(battle, point), size: 1, effectLine: true }, area.range, from);
      },

      saveOrigin(battle, actor, sel, from = actor) {
        if (pointed && sel.point) return { x: sel.point.x, y: sel.point.y, z: pointZ(battle, sel.point), point: true };
        return { x: from.x, y: from.y, z: from.z ?? actor.z, size: actor.size, spaceSize: actor.spaceSize };
      },

      affected(battle, actor, sel, from = actor) {
        if (area.shape === "emanation") {
          return battle.combatants.filter(c => !c.dead && c !== actor && !R().isRemoved(c) && battle.distance({ x: from.x, y: from.y, z: from.z ?? actor.z, size: actor.size, spaceSize: actor.spaceSize }, c) <= area.radius);
        }
        if (!sel.point) return [];
        const cells = this.areaCells(battle, actor, sel.point, from);
        return battle.combatants.filter(c => !c.dead && (pointed || c !== actor) && !R().isRemoved(c) &&
          cells.some(cell => battle.covers(c, cell.x, cell.y)) && heightOk(battle, actor, sel.point, from, c));
      }
    };
  }

  function spellAttack(o) {
    const rays = o.rays || (() => 1);
    const multi = o.multi || rays(o.level, null) > 1 || !!o.raysByLevel;
    const spell = {
      ...base(o),
      tags: ["spell", "attack", o.melee ? "melee" : "ranged", ...(o.concentration ? ["concentration"] : []), ...(o.tags || [])],
      damageType: o.type || o.types?.[0],
      attackMode: o.melee ? "melee" : "ranged",
      reach: o.reach,
      target: multi
        ? { type: "multi", who: "enemy", range: o.range, distinct: false, count: (actor, slot) => rays(slot || o.level, actor) }
        : { type: "creature", who: "enemy", range: o.range },
      attackBonus(actor) { return this.casting(actor).attack + (o.attackBonus ? o.attackBonus(actor) : 0); },
      damageExpr(actor, slot = o.level) {
        let expr = D().addDice(o.damage, (o.upcastDice || 0) * Math.max(0, (slot || o.level) - o.level));
        if (o.level === 0 && !o.noCantripScaling) expr = D().scaleDice(expr, cantripMult(actor));
        const flat = (o.flatBonus ? o.flatBonus(actor, this) : 0) + (o.level === 0 ? cantripBonus(actor, this) : 0);
        return flat ? `${expr}+${flat}` : expr;
      },
      summary(actor) { return `${R().signed(this.attackBonus(actor))} to hit · ${this.damageExpr(actor)} ${o.type || o.types.join("/")}${multi ? ` × ${rays(o.level, actor)}` : ""}`; },
      validTarget: (battle, actor, target, from) => {
        const range = typeof o.range === "function" ? o.range(actor) : o.range;

        return inRange(battle, actor, target, range + (range >= 10 ? Math.max(0, ...(actor?.features || []).map(f => f.attackSpellRange || 0)) : 0) + spellRangeBonus(actor, spell, range), from);
      },
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || o.level;
        battle.log(`${actor.name} casts ${o.name}${o.level ? ` (${ORD[slot]} level)` : ""}.`, { actor });
        let type = sel.transmuteTo || o.type;
        if (o.randomTypes) { type = o.randomTypes[D().die(o.randomTypes.length) - 1]; battle.log(`The bolt crackles with ${type} energy.`, { actor }); }
        if (o.types) {
          const t0 = sel.targets[0];
          const best = [...o.types].sort((a, b) => battle.damageMultiplier(t0, b) - battle.damageMultiplier(t0, a))[0];
          type = await battle.ask(actor, {
            title: o.name, text: `Choose the damage type.`,
            options: o.types.map(ty => ({ id: ty, label: ty[0].toUpperCase() + ty.slice(1), primary: ty === best })),
            ai: () => best
          });
        }
        let seekingUsed = !mm(sel, "seeking");
        await battle.runHooks("beforeSpellDamage", actor, this, sel);
        if (sel.transmuteTo) type = sel.transmuteTo;
        let spellBonus = actor.features.reduce((s, f) => s + (f.spellDamageBonus ? f.spellDamageBonus(actor, this) : 0), 0);
        let rs = await pickBonusTarget(battle, actor, this, type, sel.targets);
        for (const target of sel.targets) {
          if (target.dead) continue;
          let flatDamageBonus = spellBonus; spellBonus = 0;
          const rsHere = rs && rs.target === target ? rs.amount : 0;
          const result = await battle.attack({
            flatDamageBonus: flatDamageBonus + rsHere, maxDamage: !!sel.overchannel,
            attacker: actor, target, source: this,
            mode: o.melee ? "melee" : "ranged",
            bonus: this.attackBonus(actor),
            damage: this.damageExpr(actor, slot),
            damageType: type,
            isSpell: true, spellLevel: o.level, empowered: empowerDice(actor, sel),
            explode: o.explode ? { face: o.explode, max: Math.max(0, this.casting(actor).mod) } : undefined,
            seeking: !seekingUsed ? () => { seekingUsed = true; return true; } : null,
            onHit: o.onHit ? (b, a, t, r) => o.onHit(b, a, t, r, sel) : null,

            onMiss: o.level === 0 && hasFeature(actor, "potent-cantrip")
              ? async (b, a, t) => {
                  b.log(`Potent Cantrip: ${t.name} still takes half damage.`, { actor: a });
                  await b.applyDamageParts(t, [{ expr: this.damageExpr(a, slot), type, label: o.name }], { attacker: a, half: true });
                }
              : o.onMiss ? (b, a, t, r) => o.onMiss(b, a, t, r, sel) : null
          });
          if (rsHere && result?.hit) rs = null;
          if (o.after) await o.after(battle, actor, target, result, sel);
        }
      },
      estimate(battle, actor, sel, from) {

        return sel.targets.reduce((sum, t) => sum + battle.previewAttack(actor, t, this, from, sel.slotLevel).expectedDamage, 0) + (o.estimateBonus || 0);
      }
    };
    return spell;
  }

  function saveSpell(o) {
    const isSpell = o.isSpell !== false;
    const count = o.count;
    const action = {
      ...base(o),
      tags: [...(isSpell ? ["spell"] : ["feature"]), "save", ...(o.concentration ? ["concentration"] : []), ...(o.tags || [])],
      damageType: o.type,
      saveAbility: o.ability,
      onDown: o.onDown,
      resource: o.resource,
      castWith: o.castWith,
      target: count
        ? { type: "multi", who: o.who || "enemy", range: o.range, distinct: true, count: (actor, slot) => count(slot || o.level) }
        : { type: "creature", who: o.who || "enemy", range: o.range },
      ...(o.area ? areaMethods(o.area) : {}),
      damageExpr(actor, slot = o.level) {
        if (!o.damage) return "0";
        if (o.scaleDamage) return o.scaleDamage(actor);
        let expr = D().addDice(o.damage, (o.upcastDice || 0) * Math.max(0, (slot || o.level) - o.level));
        if (o.level === 0 && isSpell) expr = D().scaleDice(expr, cantripMult(actor));
        const bonus = o.level === 0 && isSpell ? cantripBonus(actor, this) : 0;
        return bonus ? `${expr}+${bonus}` : expr;
      },
      summary(actor) {
        const dmg = o.damage ? ` · ${this.damageExpr(actor)} ${o.type}${o.damage2 ? ` + ${o.damage2} ${o.type2}` : ""}${o.half ? ", half on save" : ""}` : "";
        const cond = o.condition ? ` · ${Arena.Effects.def(o.condition.key).name}` : "";
        return `DC ${this.casting(actor).dc} ${o.ability.toUpperCase()}${dmg}${cond}`;
      },
      validTarget(battle, actor, target, from) {
        if (o.filter) { const f = o.filter(target, actor, battle); if (f !== true) return f; }
        return inRange(battle, actor, target, (o.range ?? 5) + spellRangeBonus(actor, this, o.range ?? 5), from);
      }
    };
    if (!o.area) action.affected = (battle, actor, sel) => sel.targets;

    if (!o.area) action.saveOrigin = (battle, actor, sel, from = actor) => o.ignoreCover ? null : { x: from.x, y: from.y, z: from.z ?? actor.z, size: actor.size, spaceSize: actor.spaceSize };

    action.run = async function (battle, actor, sel) {
      const slot = sel.slotLevel || o.level;
      const dc = this.casting(actor).dc + (isSpell && R().hasEffect(actor, "innateSorcery") ? 1 : 0);
      const targets = this.affected(battle, actor, sel).filter(t => (!o.filter || o.filter(t, actor, battle) === true) && (!this.castWith?.targetFilter || this.castWith.targetFilter(t) === true));
      battle.log(`${actor.name} ${isSpell ? "casts" : "uses"} ${o.name}${o.level ? ` (${ORD[slot]} level)` : ""}${o.area ? `, catching ${targets.length} creature${targets.length === 1 ? "" : "s"}` : ""}.`, { actor });

      const empowered = empowerDice(actor, sel);
      if (o.damage && isSpell) await battle.runHooks("beforeSpellDamage", actor, this, sel);

      const minFace = isSpell && [...(actor.template.elementalAdept || []), ...(actor.template.spellMinFace2 || [])].includes(sel.transmuteTo || o.type) ? 2 : 0;
      let roll = o.damage ? (sel.overchannel ? { total: maxRoll(this.damageExpr(actor, slot)), text: `${this.damageExpr(actor, slot)} (Overchannel: maximum)` } : rollDamage(this.damageExpr(actor, slot), { empowered, minFace })) : null;

      const spellBonus = roll && isSpell ? actor.features.reduce((s, f) => s + (f.spellDamageBonus ? f.spellDamageBonus(actor, this) : 0), 0) : 0;
      if (spellBonus) roll = { ...roll, total: roll.total + spellBonus, text: `${roll.text} + ${spellBonus}` };
      const roll2 = o.damage2 ? D().roll(D().addDice(o.damage2, (o.upcastDice2 || 0) * Math.max(0, slot - o.level))) : null;
      const type = sel.transmuteTo || o.type;
      const links = [];
      const rs = roll && isSpell ? await pickBonusTarget(battle, actor, this, type, targets) : null;
      let heightenedUsed = !mm(sel, "heightened");

      const crystal = mm(sel, "crystal");
      let careful = mm(sel, "careful") ? (crystal ? 3 : Math.max(1, R().abilityMod(actor, "cha"))) : 0;
      if (actor.turn && isSpell) actor.turn.forcedSave = true;
      const origin = this.saveOrigin(battle, actor, sel);
      for (const t of targets) {
        if (t.dead) continue;

        let autoSave = false;
        if (careful > 0 && !battle.hostile(actor, t)) {
          careful--;
          if (!crystal) { battle.log(`${t.name} is shielded by Careful Spell.`, { actor }); continue; }
          autoSave = true; battle.log(`${t.name} is shielded by the Careful crystal.`, { actor });
        }

        if (hasFeature(actor, "sculpt-spells") && this.school === "Evocation" && !battle.hostile(actor, t) && t !== actor) { battle.log(`${t.name} is spared (Sculpt Spells).`, { actor }); continue; }
        const mode = !heightenedUsed && battle.hostile(actor, t) ? (heightenedUsed = true, "disadvantage") : null;
        const save = autoSave ? { success: true } : await battle.savingThrow(t, o.ability, dc, { label: o.name, against: o.condition?.key || o.against, by: actor, mode, source: isSpell ? this : null, advReason: o.saveAdvantage, origin });
        const myRoll = o.damageFor ? rollDamage(o.damageFor(actor, t, slot), { empowered }) : roll;
        if (myRoll) {
          const roll = myRoll;
          const amount = battle.saveDamage(t, roll.total + (o.flatBonus ? o.flatBonus(actor, t) : 0) + (rs?.target === t ? rs.amount : 0), save.success, o.half || (o.level === 0 && isSpell && hasFeature(actor, "potent-cantrip")), o.ability);
          const parts = { [type]: amount };
          if (roll2) parts[o.type2] = (parts[o.type2] || 0) + battle.saveDamage(t, roll2.total, save.success, o.half, o.ability);
          if (Object.values(parts).some(v => v > 0)) await battle.damage(t, parts, { attacker: actor, source: this, detail: roll.text + (rs?.target === t ? ` + ${rs.amount} ${rs.label}` : "") + (roll2 ? " + " + roll2.text : "") + (amount < roll.total ? " → reduced by save" : "") });
        }

        if (save.success) { const onSave = this.onSave || o.onSave; if (onSave && !t.dead) await onSave.call(this, battle, actor, t, sel); continue; }
        if (o.condition && !t.dead) {
          const c = o.condition;
          const ends = c.ends === "endOfNextTurn" ? battle.untilEndOfNextTurn(actor) : c.ends === "startOfNextTurn" ? { id: actor.id, at: "start" } : c.ends === "targetEndOfNextTurn" ? { id: t.id, at: "end", skip: battle.current() === t ? 1 : 0 } : c.ends === "oneMinute" ? battle.oneMinute(actor) : null;
          const e = battle.addEffect(t, c.key, { source: actor, ends, data: { ...(c.data || {}), ...(c.saveEnds ? { saveEnds: { ability: c.saveAbility || o.ability, dc } } : {}) } });
          if (e) { links.push({ target: t, effect: e }); battle.log(`${t.name} is ${Arena.Effects.def(c.key).name}.`, { actor }); }
        }
        const onFail = this.onFail || o.onFail;
        if (onFail && !t.dead) await onFail.call(this, battle, actor, t, sel);
      }

      if (o.area && roll && !o.damageFor) {
        const objParts = { [type]: roll.total };
        if (roll2) objParts[o.type2] = (objParts[o.type2] || 0) + roll2.total;
        Arena.Objects?.areaDamage(battle, this, actor, sel, objParts);
      }

      if (o.concentration && isSpell && !(o.noConcentrationAt && slot >= o.noConcentrationAt)) battle.startConcentration(actor, o.name, links);
      if (o.after) await o.after(battle, actor, sel, targets);
    };

    action.estimate = function (battle, actor, sel, from) {
      const avg = o.damage ? D().average(this.damageExpr(actor, sel.slotLevel || o.level)) + (o.damage2 ? D().average(o.damage2) : 0) : 0;
      const dc = this.casting(actor).dc;
      if (o.concentration && actor.concentration && !(o.noConcentrationAt && (sel.slotLevel || o.level) >= o.noConcentrationAt)) return 0;
      const origin = o.ability === "dex" ? this.saveOrigin(battle, actor, sel, from) : null;
      return this.affected(battle, actor, sel, from).reduce((sum, t) => {
        if (t.hp <= 0) return sum;
        if (o.filter && o.filter(t, actor, battle) !== true) return sum;
        const fail = battle.failChance(t, o.ability, dc, o.condition?.key || o.against, actor, origin);
        const halfOnSave = o.half || (isSpell && o.level === 0 && hasFeature(actor, "potent-cantrip"));
        let exp = avg * (fail + (1 - fail) * (halfOnSave ? 0.5 : 0)) * battle.damageMultiplier(t, o.type, actor);
        exp = Math.min(exp, Math.max(t.hp, 1) + 2);
        if (o.condition) exp += fail * (o.conditionValue ?? 6) * (t.hp > 10 ? 1 : 0.4);
        if (o.onFail && !o.condition) exp += fail * 2;
        return sum + (battle.hostile(actor, t) ? exp : -exp * 1.5);
      }, 0);
    };
    return action;
  }

  function healSpell(o) {
    const multi = (o.count || 1) > 1;
    return {
      ...base(o),
      tags: ["spell", "heal"],
      target: multi
        ? { type: "multi", who: "ally", range: o.range, distinct: true, count: () => o.count }
        : { type: "creature", who: "ally", range: o.range },
      summary(actor) { return o.flat ? `Heals ${o.flat}` : `Heals ${o.dice}${R().signed(this.casting(actor).mod)}${multi ? `, up to ${o.count} creatures` : ""}`; },
      validTarget(battle, actor, target, from) {
        if (target.hp >= target.maxHp) return "Already at full health";
        return inRange(battle, actor, target, o.range, from);
      },
      healExpr(actor, slot) {
        if (o.flat) return String(o.flat + (o.flatUpcast || 0) * Math.max(0, slot - o.level));
        const expr = D().addDice(o.dice, (o.upcastDice || 0) * Math.max(0, slot - o.level));
        let flat = o.noMod ? 0 : this.casting(actor).mod;
        if (hasFeature(actor, "disciple-of-life") && slot > 0) flat += 2 + slot;
        return `${expr}${flat >= 0 ? "+" : ""}${flat}`;
      },
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || o.level;
        battle.log(`${actor.name} casts ${o.name} on ${sel.targets.map(t => t.name).join(", ")}.`, { actor });

        let healBonus = actor.features.reduce((s, f) => s + (f.spellHealBonus ? f.spellHealBonus(actor, this) : 0), 0);
        for (const t of sel.targets) {
          const expr = this.healExpr(actor, slot) + (healBonus ? `+${healBonus}` : "");
          healBonus = 0;

          const roll = actor.features.some(f => f.maxHealingDice) || R().hasEffect(t, "beacon") ? { total: maxRoll(expr), text: `${expr} (maximum)` } : D().roll(expr, { rerollOnes: hasFeature(actor, "healer"), minFace: Arena.Familiar?.soothing(battle, actor) ? 3 : 0 });
          battle.log(`${o.name} on ${t.name}`, { detail: roll.text });
          battle.heal(t, roll.total, o.name);
          if (o.after) await o.after(battle, actor, t, sel);
          await battle.runHooks("afterHealing", actor, t, slot, roll.total);
        }
      },
      estimate(battle, actor, sel) {
        const avg = D().average(this.healExpr(actor, sel.slotLevel || o.level));

        return sel.targets.reduce((s, t) => {
          if (t.hp <= 0) return s + 25 + avg;
          if (!R().isBloodied(t)) return s;
          return s + Math.min(avg, t.maxHp - t.hp) * 0.9;
        }, 0);
      }
    };
  }

  function buffSpell(o) {
    const multi = !!o.count;
    return {
      ...base(o),
      tags: ["spell", "buff", ...(o.concentration ? ["concentration"] : [])],
      target: o.self ? { type: "self" } : multi
        ? { type: "multi", who: "ally", range: o.range, distinct: true, count: (actor, slot) => o.count(slot || o.level) }
        : { type: "creature", who: "ally", range: o.range },
      summary: () => o.summary || o.text,
      validTarget(battle, actor, target, from) {
        if (!R().isActive(target)) return "Target is down";
        if (target.effects.some(e => e.key === o.effect && e.sourceId === actor.id)) return "Already affected";
        return inRange(battle, actor, target, o.range ?? 5, from);
      },
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || o.level;
        const ends = o.ends === "startOfNextTurn" ? { id: actor.id, at: "start" } : o.ends === "endOfNextTurn" ? battle.untilEndOfNextTurn(actor) : null;
        const links = sel.targets.map(t => ({ target: t, effect: battle.addEffect(t, o.effect, { source: actor, ends, data: o.data ? o.data(actor, slot, this) : {} }) }));
        if (o.concentration && !this.noConcentration) battle.startConcentration(actor, o.name, links);
        battle.log(`${actor.name} casts ${o.name}${sel.targets.length && !o.self ? ` on ${sel.targets.map(t => t.name).join(", ")}` : ""}.`, { actor });
        if (o.after) await o.after(battle, actor, sel);
      },
      estimate(battle, actor, sel) {
        if (o.concentration && actor.concentration) return 0;
        if (o.aiWhen && !o.aiWhen(battle, actor)) return 0;
        return sel.targets.filter(t => !R().hasEffect(t, o.effect)).length * (o.value ?? 2.5);
      }
    };
  }

  function smite(o) {
    return {
      ...base({ ...o, cost: "bonus" }),
      tags: ["spell", "smite", ...(o.concentration ? ["concentration"] : [])],
      smite: o, noButton: true,
      target: { type: "none" },
      summary: () => `After a hit: +${o.dice} ${o.type}`,
      usable: () => "Cast right after you hit with a weapon",
      async run() {}
    };
  }

  function utility(o) {
    return { ...base(o), tags: ["spell", "utility"], noArena: true, target: { type: "none" }, async run() {} };
  }

  const isHumanoid = c => c.template.type ? /humanoid/i.test(c.template.type) : c.kind === "hero";

  Arena.Effects.add({
    hexed: {
      name: "Hexed", tone: "bad",
      text: "The caster deals an extra 1d6 Necrotic damage when they hit it, and it has Disadvantage on ability checks with the hexed ability (and on saving throws with it too, with Eldritch Hex).",
      targetHitExtra(h, e) {
        if (h.attacker.id === e.sourceId) h.extraDamage.push({ expr: "1d6", type: "necrotic", label: "Hex" });

        else if (h.attacker.thrallOf === e.sourceId && h.battle.oncePerTurn(h.attacker, "thrallHex")) h.extraDamage.push({ expr: "1d6", type: "psychic", label: "Create Thrall" });
      },
      saveMods(ctx, e) { if (e.data?.saves && e.data.ability && ctx.ability === e.data.ability) ctx.dis("Eldritch Hex"); },
      checkMods(ctx, e) { if (e.data?.ability && ctx.ability === e.data.ability) ctx.dis("Hex"); }
    },
    huntersMark: {
      name: "Hunter's Mark", tone: "bad",
      text: "The hunter deals extra Force damage when they hit it (1d6, 1d10 with Foe Slayer).",
      targetHitExtra(h, e) {
        if (h.attacker.id !== e.sourceId) return;
        h.extraDamage.push({ expr: h.attacker.features.some(f => f.id === "foe-slayer") ? "1d10" : "1d6", type: "force", label: "Hunter's Mark" });
      },
      targetMods(ctx, e) { if (ctx.attacker.id === e.sourceId && ctx.attacker.features.some(f => f.id === "precise-hunter")) ctx.adv("Precise Hunter"); }
    },
    markHolder: {
      name: "Quarry", tone: "good",
      text: "You can move your mark to a new target with a Bonus Action if the current one drops.",
      grantsActions: (e) => [{
        id: "move-mark", name: `Move ${e.data.label}`, cost: "bonus", tags: ["feature"],
        target: { type: "creature", who: "enemy", range: 90 },
        text: `Move ${e.data.label} to another creature (after the marked one drops to 0 HP).`,
        usable(battle, actor) {
          const cur = battle.combatants.find(c => c.effects.some(x => x.key === e.data.markKey && x.sourceId === actor.id));
          return cur && R().isActive(cur) ? "Your mark is still standing" : true;
        },
        validTarget: (battle, actor, t, from) => inRange(battle, actor, t, 90, from),
        async run(battle, actor, sel) {
          const t = sel.targets[0];
          const mark = battle.addEffect(t, e.data.markKey, { source: actor, data: { ...(e.data.markData || {}) } });
          if (actor.concentration) actor.concentration.links.push({ target: t, effect: mark });
          battle.log(`${actor.name} moves ${e.data.label} to ${t.name}.`, { actor });
        },
        estimate: () => 4
      }]
    },
    mockery: {
      name: "Mocked", tone: "bad",
      text: "Disadvantage on its next attack roll (Vicious Mockery).",
      attackerMods(ctx, e) { ctx.dis("Vicious Mockery"); ctx.consume(e); }
    },
    baned: {
      name: "Bane", tone: "bad",
      text: "Subtracts 1d4 from attack rolls and saving throws.",
      attackerMods(ctx) { ctx.bonusDice.push({ expr: "-1d4", label: "Bane" }); },
      saveMods(ctx) { ctx.bonusDice.push({ expr: "-1d4", label: "Bane" }); }
    },
    faerieFire: {
      name: "Faerie Fire", tone: "bad",
      text: "Outlined in light: it sheds Dim Light in a 10-foot radius, attack rolls against it have Advantage, and it can't be Invisible.",
      light: { bright: 0, dim: 10 }, noInvisible: true,
      targetMods(ctx) { if (Arena.Vision.canSee(ctx.battle, ctx.attacker, ctx.target)) ctx.adv("Faerie Fire"); }
    },
    enfeebled: {
      name: "Enfeebled", tone: "bad",
      text: "Disadvantage on Strength-based attacks and saves; subtracts 1d8 from its damage rolls (Ray of Enfeeblement).",
      attackerMods(ctx) { if (ctx.mode === "melee") ctx.dis("Ray of Enfeeblement"); },
      saveMods(ctx) { if (ctx.ability === "str") ctx.dis("Ray of Enfeeblement"); },
      checkMods(ctx) { if (ctx.ability === "str") ctx.dis("Ray of Enfeeblement"); },
      onAttackHit(h) { h.flatDamage.push({ value: -D().roll("1d8").total, type: h.main.type, label: "Ray of Enfeeblement" }); }
    },
    blurred: {
      name: "Blur", tone: "good",
      text: "Attack rolls against it have Disadvantage.",
      targetMods(ctx) { ctx.dis("target is Blurred"); }
    },
    mirrorImage: {
      name: "Mirror Image", tone: "good",
      text: "Illusory duplicates may take hits instead (d6 per duplicate: 3+ means a duplicate is hit).",
      interceptHit(battle, c, info, e) {
        const rolls = Array.from({ length: e.data.images }, () => D().die(6));
        if (rolls.some(r => r >= 3)) {
          e.data.images--;
          battle.log(`The attack strikes one of ${c.name}'s mirror images!`, { kind: "save", detail: `d6: ${rolls.join(", ")} · ${e.data.images} left` });
          if (e.data.images <= 0) battle.removeEffect(c, e);
          return true;
        }
        return false;
      }
    },
    heroism: {
      name: "Heroism", tone: "good", conditionImmune: ["frightened"],
      text: "Immune to Frightened; gains temporary hit points at the start of each turn.",
      onTurnStart(battle, c, e) { battle.giveTempHp(c, e.data.amount, "Heroism"); }
    },
    divineFavor: {
      name: "Divine Favor", tone: "good",
      text: "Weapon hits deal an extra 1d4 Radiant damage.",
      onAttackHit(h) { if (h.opts.isWeapon) h.extraDamage.push({ expr: "1d4", type: "radiant", label: "Divine Favor" }); }
    },
    shillelagh: {
      name: "Shillelagh", tone: "good",
      text: "Club and Quarterstaff attacks use your spellcasting ability, with a bigger damage die."
    },
    hasted: {
      name: "Hasted", tone: "good", acBonus: 2, speedBonus: c => c.baseSpeed,
      text: "+2 AC, double Speed, Advantage on Dexterity saves, and an extra limited action each turn.",
      saveMods(ctx) { if (ctx.ability === "dex") ctx.adv("Haste"); },
      onTurnStart(battle, c) { if (c.turn) c.turn.hasteAction = true; },
      grantsActions: () => [{
        id: "haste-attack", name: "Hasted action: one attack or Dash", cost: "free", tags: ["feature"], target: { type: "none" },
        text: "Use your Haste action: Dash, or make one weapon attack (it adds one attack to your turn).",
        usable: (b, a) => a.turn?.hasteAction ? true : "Haste action already used",
        async run(battle, actor) {
          actor.turn.hasteAction = false;
          const choice = await battle.ask(actor, {
            title: "Hasted action", text: "Use it to make one weapon attack or to Dash?",
            options: [{ id: "attack", label: "One weapon attack", primary: true }, { id: "dash", label: "Dash" }],
            ai: () => "attack"
          });
          if (choice === "dash") { actor.turn.dashFeet += R().speed(actor); battle.log(`${actor.name} uses the hasted action to Dash.`, { actor }); }
          else { actor.turn.attacksLeft++; battle.log(`${actor.name} gains a hasted attack.`, { actor }); }
        },
        estimate: (b, a) => b.enemiesOf(a).some(R().isActive) ? 5 : 0
      }],
      onRemove(battle, c, e) {
        if (c.dead || e?.data?.noLethargy) return;
        battle.addEffect(c, "lethargic", { source: c, ends: { id: c.id, at: "end", skip: battle.current() === c ? 1 : 0 } });
        battle.log(`${c.name} is overcome by lethargy as Haste ends.`, { actor: c });
      }
    },
    lethargic: {
      name: "Lethargic", tone: "bad", incapacitated: true, speedZero: true,
      text: "Incapacitated with Speed 0 until the end of its next turn (Haste ended)."
    },
    slowSpell: {
      name: "Slowed (spell)", tone: "bad", acBonus: -2, noReactions: true, actionOrBonus: true, oneAttack: true, speedPenalty: c => Math.floor(c.baseSpeed / 2),
      text: "Speed halved, −2 AC and Dexterity saves, no reactions. On its turn, either an action or a Bonus Action, not both, and only one attack with the Attack action.",
      saveMods(ctx) { if (ctx.ability === "dex") ctx.flatBonus.push({ value: -2, label: "Slow" }); }
    },
    mesmerized: {
      name: "Mesmerized", tone: "bad", incapacitated: true, speedZero: true, endsOnDamage: true, wakeable: true, condition: true, conditionKey: "charmed",
      text: "Charmed and Incapacitated with Speed 0 (Hypnotic Pattern). Ends if it takes damage or someone takes an action to shake it out of its stupor."
    },
    laughing: {
      name: "Hideous Laughter", tone: "bad", incapacitated: true, condition: true, conditionKey: "incapacitated",
      text: "Prone and Incapacitated, laughing. Repeats the Wisdom save at the end of each turn.",
      targetMods(ctx) { if (ctx.distance <= 5) ctx.adv("target is Prone"); else ctx.dis("target is Prone"); }
    },
    asleep: {
      name: "Drowsy", tone: "bad", incapacitated: true, endsOnDamage: true, wakeable: true, magicSleep: true, condition: true, conditionKey: "incapacitated",
      text: "Incapacitated by Sleep. At the end of its next turn it saves again or falls Unconscious. Ends if it takes damage or someone within 5 ft shakes it (an action).",
      async onTurnEnd(battle, c, e) {
        const s = await battle.savingThrow(c, "wis", e.data.dc, { label: "Sleep" });
        battle.removeEffect(c, e);
        if (!s.success) { battle.addEffect(c, "sleeping", { source: battle.byId(e.sourceId) }); battle.log(`${c.name} falls asleep.`, { actor: c }); }
      }
    },
    sleeping: {
      name: "Asleep", tone: "bad", incapacitated: true, speedZero: true, endsOnDamage: true, wakeable: true, magicSleep: true,
      text: "Unconscious from Sleep: attacks against it have Advantage, and hits within 5 feet are critical. Wakes if damaged or shaken awake (an action from someone within 5 ft).",
      targetMods(ctx) { ctx.adv("target is Asleep"); if (ctx.distance <= 5) ctx.autoCritWithin5 = true; },
      saveMods(ctx) { if (ctx.ability === "str" || ctx.ability === "dex") ctx.autoFail = true; }
    },
    halted: {
      name: "Halted", tone: "bad", incapacitated: true, speedZero: true,
      text: "Obeys a Command: it doesn't move or act on its next turn."
    },
    ensnared: {
      name: "Ensnared", tone: "bad", speedZero: true, condition: true, conditionKey: "restrained",
      text: "Restrained by vines; takes Piercing damage at the start of its turns. It or a creature within reach can take an action to tear the vines away (Strength (Athletics) check).",
      attackerMods(ctx) { ctx.dis("attacker is Restrained"); },
      targetMods(ctx) { ctx.adv("target is Restrained"); },
      async onTurnStart(battle, c, e) { const r = D().roll(e.data.damage); await battle.dealDamage(c, r.total, "piercing", { attacker: battle.byId(e.sourceId), detail: `Ensnaring vines: ${r.text}` }); }
    },
    spiritualWeapon: {
      name: "Spiritual Weapon", tone: "good",
      text: "A spectral weapon you can move 20 feet and attack with as a Bonus Action.",
      grantsActions: (e) => [{
        id: "spiritual-weapon-attack", name: "Spiritual Weapon: attack", cost: "bonus", tags: ["spell-sustain", "melee"],
        target: { type: "creature", who: "enemy", range: 85 },
        text: "Move the weapon up to 20 feet and attack a creature within 5 feet of it.",
        damageType: "force", attackMode: "melee",
        attackBonus(actor) { return e.data.attack; },
        damageExpr() { return e.data.damage; },
        validTarget(battle, actor, t) {
          const p = e.data.pos || actor;
          return battle.distance({ x: p.x, y: p.y, size: 1 }, t) <= 25 ? true : "Too far from the weapon (it moves 20 ft)";
        },
        usable: (b, a) => a.turn?.used.spiritualWeaponCast ? "Already attacked with it this turn" : true,
        async run(battle, actor, sel) {
          const t = sel.targets[0];
          e.data.pos = { x: t.x, y: t.y };
          await battle.attack({ attacker: actor, target: t, source: { name: "Spiritual Weapon" }, mode: "melee", bonus: e.data.attack, damage: e.data.damage, damageType: "force", isSpell: true });
        },
        estimate(battle, actor, sel) { return battle.previewAttack(actor, sel.targets[0], this).expectedDamage; }
      }]
    },
    vampiricTouch: {
      name: "Vampiric Touch", tone: "good",
      text: "You can repeat the draining touch as a Magic action each turn.",
      grantsActions: (e) => [{
        id: "vampiric-touch-again", name: "Vampiric Touch: drain", cost: "action", tags: ["spell-sustain", "melee"],
        target: { type: "creature", who: "enemy", range: 5 },
        text: "Melee spell attack: necrotic damage, and you heal half of it.",
        damageType: "necrotic", attackMode: "melee",
        attackBonus: () => e.data.attack, damageExpr: () => e.data.damage,
        validTarget: (b, a, t, from) => inRange(b, a, t, 5, from),
        async run(battle, actor, sel) { await vampiricHit(battle, actor, sel.targets[0], e.data); },
        estimate(battle, actor, sel) { return battle.previewAttack(actor, sel.targets[0], this).expectedDamage * 1.4; }
      }]
    },
    callLightning: {
      name: "Call Lightning", tone: "good",
      text: "A storm cloud overhead: call down another bolt as a Magic action each turn.",
      grantsActions: (e) => [{
        ...areaMethods({ shape: "sphere", radius: 5, range: 120 }),
        id: "call-lightning-again", name: "Call Lightning: bolt", cost: "action", tags: ["spell-sustain", "save"],
        text: "Each creature within 5 feet of a point makes a Dexterity save: lightning damage, half on a success.",
        saveAbility: "dex",
        async run(battle, actor, sel) {
          const roll = D().roll(e.data.damage);
          battle.log(`${actor.name} calls down lightning.`, { actor });
          for (const t of this.affected(battle, actor, sel)) {
            const s = await battle.savingThrow(t, "dex", e.data.dc, { label: "Call Lightning", by: actor });
            const amt = battle.saveDamage(t, roll.total, s.success, true, "dex");
            if (amt) await battle.dealDamage(t, amt, "lightning", { attacker: actor, detail: roll.text });
          }
        },
        estimate(battle, actor, sel) {
          return this.affected(battle, actor, sel).reduce((s, t) => s + (battle.hostile(actor, t) ? 1 : -1.5) * D().average(e.data.damage) * 0.75, 0);
        }
      }]
    },
    movableZone: {
      name: "Controls an area", tone: "good",
      text: "You can move your spell's area.",
      grantsActions: (e) => [{
        id: "move-zone-" + e.data.zoneId, name: `Move ${e.data.name}`, cost: e.data.cost, tags: ["spell-sustain"],
        target: { type: "point", range: e.data.move + 200 },
        text: `Move ${e.data.name} up to ${e.data.move} feet.`,

        usable: (b, a) => e.data.cost === "free" && a.turn?.used["moveZone" + e.data.zoneId] ? "Already moved it this turn" : true,
        validPoint(battle, actor, p) {
          const z = battle.zones.find(z => z.id === e.data.zoneId);
          if (!z) return "The area is gone";
          return battle.distance({ x: z.x, y: z.y, size: 1 }, { x: p.x, y: p.y, size: 1 }) <= e.data.move ? true : `More than ${e.data.move} feet`;
        },
        async run(battle, actor, sel) {
          const z = battle.zones.find(z => z.id === e.data.zoneId);
          if (!z) return;
          z.x = sel.point.x; z.y = sel.point.y;
          if (actor.turn) actor.turn.used["moveZone" + e.data.zoneId] = true;
          battle.log(`${actor.name} moves ${e.data.name}.`, { actor });
          for (const t of battle.enemiesOf(actor)) if (battle.inZone(z, t)) await battle.zoneHit(z, t);
        },

        candidatePoints: (battle, actor) => battle.enemiesOf(actor).filter(R().isActive).map(t => ({ x: t.x, y: t.y })),
        estimate(battle, actor, sel) {
          const z = battle.zones.find(z => z.id === e.data.zoneId);
          if (!z || !z.damage) return 0;
          const count = p => Math.min(z.maxTargets || 99, battle.enemiesOf(actor).filter(t => R().isActive(t) && battle.inZone({ ...z, x: p.x, y: p.y }, t)).length);
          return (count(sel.point) - count(z)) * D().average(z.damage) * 0.6;
        }
      }]
    },
  });

  async function vampiricHit(battle, actor, target, data) {
    const before = target.hp;
    const r = await battle.attack({ attacker: actor, target, source: { name: "Vampiric Touch" }, mode: "melee", bonus: data.attack, damage: data.damage, damageType: "necrotic", isSpell: true });
    if (r.hit) { const dealt = Math.max(0, before - target.hp); if (dealt) battle.heal(actor, Math.floor(dealt / 2), "Vampiric Touch"); }
  }

  function markSpell(o) {
    return {
      ...base({ ...o, cost: "bonus", concentration: true }),
      tags: ["spell", "concentration", "mark"],
      target: { type: "creature", who: "enemy", range: 90 },
      summary: () => o.summary,
      validTarget: (battle, actor, t, from) => inRange(battle, actor, t, 90, from),
      async run(battle, actor, sel) {
        const t = sel.targets[0];

        let data = {};
        if (o.markKey === "hexed") {
          const eldritch = hasFeature(actor, "eldritch-hex");

          const best = eldritch ? ["wis", "con", "dex", "str", "int", "cha"].sort((x, y) => R().saveBonus(t, x) - R().saveBonus(t, y))[0]
            : R().abilityMod(t, "dex") > R().abilityMod(t, "str") ? "dex" : "str";
          data.ability = await battle.ask(actor, {
            title: "Hex", text: `Choose the ability to hex. ${t.name} has Disadvantage on ability checks with it${eldritch ? " and on saving throws with it (Eldritch Hex)" : ""}.`,
            options: ["str", "dex", "con", "int", "wis", "cha"].map(a => ({ id: a, label: R().ABILITY_NAMES[a], primary: a === best })),
            ai: () => best
          });
          if (eldritch) data.saves = true;
        }
        const mark = battle.addEffect(t, o.markKey, { source: actor, data });
        const holder = battle.addEffect(actor, "markHolder", { source: actor, data: { markKey: o.markKey, label: o.name, markData: data } });
        battle.startConcentration(actor, o.name, [{ target: t, effect: mark }, { target: actor, effect: holder }]);
        if (o.relentless && actor.features.some(f => f.id === "relentless-hunter")) actor.concentration.unbreakable = true;
        battle.log(`${actor.name} casts ${o.name} on ${t.name}.`, { actor });
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        const t = sel.targets[0];
        if (t.hp < 10) return 0;
        const attacks = actor.attacksPerAction + 0.5;
        return 3.5 * attacks * 0.6 + 2;
      }
    };
  }

  const list = [

    spellAttack({ name: "Fire Bolt", level: 0, range: 120, damage: "1d10", type: "fire", text: "Ranged spell attack, 120 ft. 1d10 Fire damage." }),
    spellAttack({
      name: "Ray of Frost", level: 0, range: 60, damage: "1d8", type: "cold",
      text: "Ranged spell attack, 60 ft. 1d8 Cold damage, and the target's Speed drops by 10 ft until the start of your next turn.",
      onHit: async (b, a, t) => b.addEffect(t, "rayOfFrost", { source: a, ends: { id: a.id, at: "start" } })
    }),
    spellAttack({
      name: "Shocking Grasp", level: 0, range: 5, melee: true, damage: "1d8", type: "lightning",
      text: "Melee spell attack. 1d8 Lightning damage, and the target can't make Opportunity Attacks until the start of its next turn.",
      onHit: async (b, a, t) => b.addEffect(t, "shockingGrasp", { source: a, ends: { id: t.id, at: "start" } })
    }),
    spellAttack({
      name: "Chill Touch", level: 0, range: 5, melee: true, damage: "1d10", type: "necrotic",
      text: "Melee spell attack. 1d10 Necrotic damage, and the target can't regain hit points until the end of your next turn.",
      onHit: async (b, a, t) => b.addEffect(t, "chillTouch", { source: a, ends: b.untilEndOfNextTurn(a) })
    }),
    spellAttack({ name: "Poison Spray", level: 0, range: 30, damage: "1d12", type: "poison", text: "Ranged spell attack, 30 ft. 1d12 Poison damage." }),
    spellAttack({
      name: "Starry Wisp", level: 0, range: 60, damage: "1d8", type: "radiant",
      text: "Ranged spell attack, 60 ft. 1d8 Radiant damage; the target sheds Dim Light in a 10-foot radius and can't benefit from being Invisible until the end of your next turn.",
      onHit: async (b, a, t) => b.addEffect(t, "starryWisp", { source: a, ends: b.untilEndOfNextTurn(a) })
    }),
    spellAttack({ name: "Produce Flame", level: 0, range: 60, damage: "1d8", type: "fire", text: "Hurl a flame (simplified to one action): ranged spell attack, 60 ft, 1d8 Fire damage." }),
    {
      ...spellAttack({
        name: "Sorcerous Burst", level: 0, range: 120, damage: "1d8", types: ["acid", "cold", "fire", "lightning", "poison", "psychic", "thunder"],
        explode: 8,
        text: "Ranged spell attack, 120 ft. 1d8 damage of a type you choose. Each 8 rolled on its d8s adds another d8, up to your spellcasting modifier in extra dice."
      })
    },
    spellAttack({
      name: "Eldritch Blast", level: 0, range: 120, damage: "1d10", type: "force", noCantripScaling: true, raysByLevel: true,
      rays: (slot, actor) => actor ? 1 + (R().charLevel(actor) >= 5) + (R().charLevel(actor) >= 11) + (R().charLevel(actor) >= 17) : 1,

      text: "One beam (two at level 5, three at 11, four at 17); each is a ranged spell attack for 1d10 Force damage. Aim the beams at one creature or several."
    }),
    saveSpell({ name: "Sacred Flame", level: 0, range: 60, ability: "dex", damage: "1d8", type: "radiant", ignoreCover: true, text: "One creature within 60 ft makes a Dexterity save or takes 1d8 Radiant damage. Cover doesn't help." }),
    saveSpell({
      name: "Acid Splash", level: 0, ability: "dex", damage: "1d6", type: "acid",
      area: { shape: "sphere", radius: 5, range: 60 },
      text: "A bubble of acid bursts in a 5-foot-radius sphere within 60 ft. Each creature there makes a Dexterity save or takes 1d6 Acid damage."
    }),
    saveSpell({
      name: "Vicious Mockery", level: 0, range: 60, ability: "wis", damage: "1d6", type: "psychic",
      text: "A creature within 60 ft makes a Wisdom save or takes 1d6 Psychic damage and has Disadvantage on its next attack roll.",
      onFail: async (b, a, t) => b.addEffect(t, "mockery", { source: a, ends: b.untilEndOfNextTurn(t) })
    }),
    {
      ...base({ name: "Shillelagh", level: 0, cost: "bonus", text: "Bonus Action: your Club or Quarterstaff uses your spellcasting ability, and its damage die becomes a d8 (d10 at level 5, d12 at 11, 2d6 at 17)." }),
      tags: ["spell", "buff"],
      target: { type: "self" },
      summary: () => "Club/Quarterstaff: spell ability, d8 damage",
      usable: (b, a) => !a.actions.some(x => x.weapon && /club|quarterstaff/i.test(x.weapon.name) && !x.weapon.offhand) ? "Needs a Club or Quarterstaff" : R().hasEffect(a, "shillelagh") ? "Already active" : true,
      async run(battle, actor) {
        const l = R().charLevel(actor);
        battle.addEffect(actor, "shillelagh", { source: actor, data: { ability: this.casting(actor).ability, die: l >= 17 ? "2d6" : l >= 11 ? "1d12" : l >= 5 ? "1d10" : "1d8" } });
        battle.log(`${actor.name}'s weapon swells with nature's power (Shillelagh).`, { actor });
      },
      estimate: (b, a) => R().hasEffect(a, "shillelagh") || a.attacksPerAction < 1 ? 0 : 3
    },
    {
      ...base({ name: "True Strike", level: 0, text: "Make one attack with a weapon using your spellcasting ability; extra Radiant damage from level 5 (1d6, 2d6 at 11, 3d6 at 17)." }),
      tags: ["spell", "attack"],
      target: { type: "creature", who: "enemy", range: 120 },
      summary: () => "One weapon attack with your spell ability",
      weaponFor(battle, actor, target, from = actor) {
        return actor.actions.filter(a => a.weapon && !a.weapon.offhand && a.validTarget(battle, actor, target, from) === true)[0];
      },
      validTarget(battle, actor, t, from) { return this.weaponFor(battle, actor, t, from) ? true : "No weapon can reach"; },
      async run(battle, actor, sel) {
        const t = sel.targets[0], w = this.weaponFor(battle, actor, t);
        const l = R().charLevel(actor);
        battle.log(`${actor.name} casts True Strike.`, { actor });
        await w.run(battle, actor, { ...sel, trueStrike: { mod: this.casting(actor).mod, extra: l >= 17 ? "3d6" : l >= 11 ? "2d6" : l >= 5 ? "1d6" : null } });
      },
      estimate(battle, actor, sel, from) {
        const w = this.weaponFor(battle, actor, sel.targets[0], from);
        return w ? w.estimate(battle, actor, sel, from) + (R().charLevel(actor) >= 5 ? 3.5 : 0) : 0;
      }
    },
    {
      ...base({ name: "Spare the Dying", level: 0, text: "A creature within 15 ft that has 0 hit points becomes stable. Range 30 ft from level 5." }),
      target: { type: "creature", who: "ally", range: 15 },
      summary: () => "Stabilize a dying creature",
      validTarget(battle, actor, t, from) {
        if (t.hp > 0) return "Not dying";
        if (t.stable) return "Already stable";
        return inRange(battle, actor, t, R().charLevel(actor) >= 5 ? 30 : 15, from);
      },
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        battle.stabilize(t);
        battle.log(`${actor.name} casts Spare the Dying: ${t.name} is stable.`, { actor, kind: "heal" });
      },
      estimate: (b, a, sel) => sel.targets[0].hp <= 0 && !sel.targets[0].stable ? 4 : 0
    },

    {
      ...base({ name: "Magic Missile", level: 1, text: "Three glowing darts that always hit, each dealing 1d4+1 Force damage. Aim them at one creature or several. One more dart per slot level above 1st." }),
      target: { type: "multi", who: "enemy", range: 120, distinct: false, count: (actor, slot) => 2 + (slot || 1) }, damaging: true,
      summary: () => "3 darts · 1d4+1 force each, auto-hit",
      validTarget: (battle, actor, target, from) => inRange(battle, actor, target, 120, from),
      async run(battle, actor, sel) {
        battle.log(`${actor.name} casts Magic Missile: ${sel.targets.length} darts.`, { actor });

        const bonus = actor.features.some(f => f.id === "empowered-evocation") ? R().abilityMod(actor, "int") : 0;
        let first = true;
        for (const t of sel.targets) {
          const roll = D().roll("1d4+1");
          const extra = first ? bonus : 0; first = false;
          if (!t.dead) await battle.dealDamage(t, roll.total + extra, sel.transmuteTo || "force", { attacker: actor, source: this, detail: `dart: ${roll.text}${extra ? ` + ${extra} Empowered Evocation` : ""} force` });
        }
      },
      estimate(battle, actor, sel) { return sel.targets.reduce((s, t) => s + 3.5 * battle.damageMultiplier(t, "force"), 0); }
    },
    saveSpell({
      name: "Burning Hands", level: 1, ability: "dex", damage: "3d6", type: "fire", half: true, upcastDice: 1,
      area: { shape: "cone", size: 15 },
      text: "15-foot cone. Each creature in it makes a Dexterity save: 3d6 Fire damage, half on a success. Careful with allies! +1d6 per slot level above 1st."
    }),
    saveSpell({
      name: "Thunderwave", level: 1, ability: "con", damage: "2d8", type: "thunder", half: true, upcastDice: 1,
      area: { shape: "cube", size: 15 },
      text: "15-foot cube next to you. Each creature in it makes a Constitution save: 2d8 Thunder damage and pushed 10 ft away on a failure, half damage on a success. +1d8 per slot level above 1st.",
      onFail: async (b, a, t) => b.push(a, t, 10)
    }),
    saveSpell({
      name: "Color Spray", level: 1, ability: "con", area: { shape: "cone", size: 15 },
      condition: { key: "blinded", ends: "endOfNextTurn" }, conditionValue: 5,
      text: "15-foot cone. Each creature in it makes a Constitution save or is Blinded until the end of your next turn."
    }),
    spellAttack({
      name: "Guiding Bolt", level: 1, range: 120, damage: "4d6", type: "radiant", upcastDice: 1,
      text: "Ranged spell attack, 120 ft. 4d6 Radiant damage, and the next attack roll against the target before the end of your next turn has Advantage. +1d6 per slot level above 1st.",
      onHit: async (b, a, t) => b.addEffect(t, "guidingBolt", { source: a, ends: b.untilEndOfNextTurn(a) })
    }),
    spellAttack({
      name: "Ray of Sickness", level: 1, range: 60, damage: "2d8", type: "poison", upcastDice: 1,
      text: "Ranged spell attack, 60 ft. 2d8 Poison damage, and the target is Poisoned until the end of your next turn. +1d8 per slot level above 1st.",
      onHit: async (b, a, t) => { b.addEffect(t, "poisoned", { source: a, ends: b.untilEndOfNextTurn(a) }); }
    }),
    spellAttack({
      name: "Chromatic Orb", level: 1, range: 90, damage: "3d8", types: ["acid", "cold", "fire", "lightning", "poison", "thunder"], upcastDice: 1,
      text: "Ranged spell attack, 90 ft. 3d8 damage of a type you choose: Acid, Cold, Fire, Lightning, Poison or Thunder. +1d8 per slot level above 1st."
    }),
    spellAttack({
      name: "Ice Knife", level: 1, range: 60, damage: "1d10", type: "piercing",
      text: "Ranged spell attack, 60 ft: 1d10 Piercing. Hit or miss, it explodes: the target and creatures within 5 ft make a Dexterity save or take 2d6 Cold damage (+1d6 per slot level above 1st).",
      after: async (b, a, t, r, sel) => {
        const dice = `${2 + (sel.slotLevel || 1) - 1}d6`;
        const roll = D().roll(dice);
        const dc = R().casting(a, Arena.Spells.get("ice-knife")).dc;
        for (const c of b.combatants.filter(c => !c.dead && b.distance(c, t) <= 5)) {
          const s = await b.savingThrow(c, "dex", dc, { label: "Ice Knife", by: a });
          if (!s.success) await b.dealDamage(c, roll.total, "cold", { attacker: a, detail: `shards: ${roll.text}` });
        }
      }
    }),
    saveSpell({
      name: "Inflict Wounds", level: 1, range: 5, ability: "con", damage: "2d10", type: "necrotic", half: true, upcastDice: 1,
      text: "Touch a creature: it makes a Constitution save, taking 2d10 Necrotic damage, half on a success. +1d10 per slot level above 1st."
    }),
    saveSpell({
      name: "Dissonant Whispers", level: 1, range: 60, ability: "wis", damage: "3d6", type: "psychic", half: true, upcastDice: 1,
      text: "A creature within 60 ft makes a Wisdom save: 3d6 Psychic damage, half on a success. On a failure it uses its reaction to run away from you.",
      onFail: async (b, a, t) => { if (R().canReact(t)) { t.reactionAvailable = false; await b.push(a, t, Math.min(R().speed(t), 30)); } }
    }),
    saveSpell({
      name: "Bane", level: 1, range: 30, ability: "cha", count: slot => 2 + slot, concentration: true,
      condition: { key: "baned" }, conditionValue: 3,
      text: "Concentration. Up to three creatures within 30 ft make a Charisma save or subtract 1d4 from attack rolls and saves. One more creature per slot level above 1st."
    }),
    saveSpell({
      name: "Faerie Fire", level: 1, ability: "dex", concentration: true,
      area: { shape: "square", size: 20, range: 60 },
      condition: { key: "faerieFire" }, conditionValue: 5,
      text: "Concentration. Each creature in a 20-foot cube within 60 ft makes a Dexterity save or is outlined: attacks against it have Advantage."
    }),
    saveSpell({
      name: "Entangle", level: 1, ability: "str", concentration: true,
      area: { shape: "square", size: 20, range: 90 },
      condition: { key: "restrained", saveEnds: true, saveAbility: "str" }, conditionValue: 6,
      text: "Concentration. Each creature in a 20-foot square within 90 ft makes a Strength save or is Restrained (it can try to break free each turn)."
    }),
    saveSpell({
      name: "Hideous Laughter", level: 1, range: 30, ability: "wis", concentration: true,
      condition: { key: "laughing", saveEnds: true }, conditionValue: 9,
      text: "Concentration. A creature within 30 ft makes a Wisdom save or falls Prone and Incapacitated with laughter. It repeats the save at the end of each turn.",
      onFail: async (b, a, t) => { b.addEffect(t, "prone", { source: a }); }
    }),
    saveSpell({
      name: "Sleep", level: 1, ability: "wis", concentration: true,
      area: { shape: "sphere", radius: 5, range: 60 },
      condition: { key: "asleep", data: {} }, conditionValue: 8,
      filter: t => R().sleepless(t) ? "Doesn't sleep" : true,
      text: "Concentration. Each creature in a 5-foot-radius sphere within 60 ft makes a Wisdom save or is Incapacitated; at the end of its next turn it saves again or falls asleep. Damage wakes it.",
      after: async (b, a, sel, targets) => { for (const t of targets) for (const e of t.effects) if (e.key === "asleep") e.data.dc = R().casting(a, Arena.Spells.get("sleep")).dc; }
    }),
    saveSpell({
      name: "Command", level: 1, range: 60, ability: "wis",
      text: "A creature within 60 ft makes a Wisdom save or obeys a one-word command on its next turn: Flee (spends the turn moving away from you as fast as it can), Grovel (falls Prone and ends its turn) or Halt (doesn't move or act).",
      onFail: async function (b, a, t) {

        const words = [{ id: "halt", label: "Halt!" }, { id: "grovel", label: "Grovel!" }, { id: "flee", label: "Flee!" }].filter(w => !this.castWith?.options || this.castWith.options.includes(w.id));
        words[0].primary = true;
        const c = await b.ask(a, { title: "Command", text: `What do you command ${t.name} to do?`, options: words, ai: () => words[0].id });
        const ends = { id: t.id, at: "end", skip: b.current() === t ? 1 : 0 };
        if (c === "flee") b.addEffect(t, "commandFlee", { source: a, ends });
        else {
          if (c === "grovel") b.addEffect(t, "prone", { source: a });
          b.addEffect(t, "halted", { source: a, ends });
        }
        b.log(`${t.name} obeys: ${({ halt: "Halt", grovel: "Grovel", flee: "Flee" })[c]}!`, { actor: a });
      }
    }),
    healSpell({ name: "Cure Wounds", level: 1, range: 5, dice: "2d8", upcastDice: 2, text: "Touch a creature: it regains 2d8 + your spellcasting modifier hit points. +2d8 per slot level above 1st." }),
    healSpell({ name: "Healing Word", level: 1, cost: "bonus", range: 60, dice: "2d4", upcastDice: 2, text: "Bonus Action, 60 ft: a creature you can see regains 2d4 + your spellcasting modifier hit points. +2d4 per slot level above 1st." }),
    buffSpell({
      name: "Bless", level: 1, range: 30, effect: "blessed", count: slot => 2 + slot, concentration: true, value: 2.5,
      summary: "+1d4 to attacks and saves, 3 allies",
      text: "Concentration. Up to three creatures within 30 ft add 1d4 to their attack rolls and saving throws. One more creature per slot level above 1st."
    }),
    buffSpell({
      name: "Shield of Faith", level: 1, cost: "bonus", range: 60, effect: "shieldOfFaith", concentration: true, value: 3,
      summary: "+2 AC, concentration",
      text: "Bonus Action, concentration. A creature within 60 ft gains +2 AC."
    }),
    buffSpell({
      name: "Heroism", level: 1, range: 5, effect: "heroism", count: slot => slot, concentration: true, value: 2,
      data: actor => ({ amount: Math.max(1, R().casting(actor, Arena.Spells.byId.heroism).mod) }),
      summary: "Immune to fear, temp HP each turn",
      text: "Concentration. A creature you touch is immune to Frightened and gains temporary hit points equal to your spellcasting modifier at the start of each of its turns. One more creature per slot level above 1st."
    }),
    buffSpell({
      name: "Divine Favor", level: 1, cost: "bonus", self: true, effect: "divineFavor", value: 4,
      summary: "Weapon hits +1d4 radiant",
      text: "Bonus Action. For 1 minute, your weapon hits deal an extra 1d4 Radiant damage.",
      aiWhen: (b, a) => !R().hasEffect(a, "divineFavor")
    }),
    markSpell({ name: "Hunter's Mark", level: 1, markKey: "huntersMark", relentless: true, summary: "+1d6 force on your hits vs. the target", text: "Bonus Action, concentration. Mark a creature within 90 ft: your attacks that hit it deal an extra 1d6 Force damage. If it drops to 0 HP, move the mark with a Bonus Action." }),
    markSpell({ name: "Hex", level: 1, markKey: "hexed", summary: "+1d6 necrotic on your hits vs. the target", text: "Bonus Action, concentration. Curse a creature within 90 ft: your attacks that hit it deal an extra 1d6 Necrotic damage, and it has Disadvantage on ability checks with an ability you choose. If it drops to 0 HP, move the curse with a Bonus Action." }),
    {
      ...base({ name: "Shield", level: 1, cost: "reaction", text: "Reaction when you're hit by an attack: +5 AC until the start of your next turn, including against that attack." }),
      tags: ["spell", "reaction"],
      trigger: "hitByAttack",
      target: { type: "none" },
      summary: () => "Reaction · +5 AC",
      relevant: (battle, c, info) => info.total < R().ac(c) + 5,
      prompt: (battle, c, info) => `${info.attacker.name}'s attack hits you with a ${info.total} against AC ${R().ac(c)}. Cast Shield to raise your AC to ${R().ac(c) + 5}?`,
      aiWants: (battle, c, info) => info.total < R().ac(c) + 5,
      async react(battle, c) {
        battle.addEffect(c, "shielded", { source: c, ends: { id: c.id, at: "start" } });
        battle.log(`${c.name} casts Shield! (AC ${R().ac(c)})`, { actor: c, kind: "save" });
      },
      async run() {}
    },
    {
      ...base({ name: "Hellish Rebuke", level: 1, cost: "reaction", text: "Reaction when a creature within 60 ft damages you: it makes a Dexterity save, taking 2d10 Fire damage, half on a success." }),
      tags: ["spell", "reaction"],
      trigger: "afterDamaged",
      target: { type: "none" },
      summary(actor) { return `Reaction · DC ${this.casting(actor).dc} DEX · 2d10 fire`; },
      relevant: (battle, c, info) => info.attacker && !info.attacker.dead && battle.hostile(c, info.attacker) && battle.distance(c, info.attacker) <= 60 && Arena.Vision.canSee(battle, c, info.attacker),
      prompt: (battle, c, info) => `${info.attacker.name} just hurt you. Answer with Hellish Rebuke (2d10 fire, Dexterity save for half)?`,
      async react(battle, c, info) {
        const t = info.attacker, dc = this.casting(c).dc;
        battle.log(`${c.name} casts Hellish Rebuke at ${t.name}!`, { actor: c });
        const roll = D().roll("2d10");
        const save = await battle.savingThrow(t, "dex", dc, { label: "Hellish Rebuke", by: c });
        const amt = battle.saveDamage(t, roll.total, save.success, true, "dex");
        if (amt) await battle.dealDamage(t, amt, "fire", { attacker: c, detail: roll.text });
      },
      async run() {}
    },
    {
      ...base({ name: "False Life", level: 1, text: "You gain 2d4 + 4 temporary hit points. +5 per slot level above 1st." }),
      target: { type: "self" },
      summary: () => "2d4+4 temporary HP",
      async run(battle, actor, sel) {
        const roll = D().roll(`2d4+${4 + 5 * ((sel.slotLevel || 1) - 1)}`);
        battle.log(`${actor.name} casts False Life.`, { actor, detail: roll.text });
        battle.giveTempHp(actor, roll.total, "False Life");
      },
      estimate: (b, a) => a.tempHp ? 0 : R().isBloodied(a) ? 6 : 1
    },
    {
      ...base({ name: "Mage Armor", level: 1, text: "Touch a willing creature that isn't wearing armor: its base AC becomes 13 + its Dexterity modifier for 8 hours. (The builder can cast it before the fight.)" }),
      target: { type: "creature", who: "ally", range: 5 },
      summary: () => "AC 13 + Dex, no armor",
      validTarget(battle, actor, t, from) {
        if (t.template.wearsArmor) return "Wearing armor";
        if (t.mageArmor) return "Already protected";
        return inRange(battle, actor, t, 5, from);
      },
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        const newAc = 13 + R().abilityMod(t, "dex") + (t.template.shieldBonus || 0);
        t.mageArmor = true;
        if (newAc > t.baseAc) t.baseAc = newAc;
        battle.log(`${actor.name} casts Mage Armor on ${t.name} (AC ${R().ac(t)}).`, { actor });
      },
      estimate: () => 0
    },
    buffSpell({ name: "Longstrider", level: 1, range: 5, effect: "longstrider", value: 0, summary: "+10 ft Speed", text: "Touch a creature: its Speed increases by 10 feet for 1 hour." }),
    smite({ name: "Divine Smite", level: 1, dice: "2d8", type: "radiant", upcastDice: 1, text: "Bonus Action right after you hit with a melee weapon or Unarmed Strike: +2d8 Radiant damage (+1d8 against Fiends and Undead; +1d8 per slot level above 1st)." }),
    smite({
      name: "Searing Smite", level: 1, dice: "1d6", type: "fire", upcastDice: 1,
      text: "After a melee hit: +1d6 Fire damage, and the target burns (1d6 Fire at the start of each of its turns until it makes a Constitution save).",
      rider: async (b, a, t, slot, dc) => b.addEffect(t, "burning", { source: a, data: { damage: `${slot}d6`, saveEnds: { ability: "con", dc } } })
    }),
    smite({
      name: "Ensnaring Strike", level: 1, dice: "0", type: "piercing", upcastDice: 0, ranged: "any", concentration: true,
      text: "After a weapon hit: the target makes a Strength save (Advantage if Large or larger) or is Restrained by vines, taking 1d6 Piercing damage at the start of each of its turns. It or a creature within reach can take an action to make a Strength (Athletics) check against your spell save DC to end the spell.",
      rider: async (b, a, t, slot, dc) => {
        const s = await b.savingThrow(t, "str", dc, { label: "Ensnaring Strike", against: "restrained", by: a, mode: t.size >= 2 ? "advantage" : null });
        if (!s.success) {
          const e = b.addEffect(t, "ensnared", { source: a, data: { damage: `${slot}d6`, name: "Ensnaring vines", escape: [{ ability: "str", skill: "athletics", dc, label: "Tear the vines away", others: true }] } });
          b.startConcentration(a, "Ensnaring Strike", [{ target: t, effect: e }]);
        }
      }
    }),

    spellAttack({
      name: "Scorching Ray", level: 2, range: 120, damage: "2d6", type: "fire", multi: true,
      rays: slot => 3 + Math.max(0, slot - 2),
      text: "Three rays, each a ranged spell attack for 2d6 Fire damage. Aim them at one creature or several. One more ray per slot level above 2nd."
    }),
    spellAttack({
      name: "Acid Arrow", level: 2, range: 90, damage: "4d4", type: "acid", upcastDice: 1,
      text: "Ranged spell attack, 90 ft: 4d4 Acid damage now and 2d4 more at the end of its next turn; on a miss, half the first damage only. Both increase by 1d4 per slot level above 2nd.",
      onHit: async (b, a, t, r, sel) => b.addEffect(t, "acidArrow", { source: a, ends: b.untilEndOfNextTurn(t), data: { damage: `${2 + Math.max(0, (sel?.slotLevel || 2) - 2)}d4` } }),
      onMiss: async (b, a, t, r, sel) => {
        const roll = D().roll(`${4 + Math.max(0, (sel?.slotLevel || 2) - 2)}d4`), amt = Math.floor(roll.total / 2);
        if (amt) await b.dealDamage(t, amt, "acid", { attacker: a, detail: `splash: ${roll.text} → halved` });
      }
    }),
    saveSpell({
      name: "Shatter", level: 2, ability: "con", damage: "3d8", type: "thunder", half: true, upcastDice: 1,
      area: { shape: "sphere", radius: 10, range: 60 },
      text: "A 10-foot-radius sphere within 60 ft. Each creature in it makes a Constitution save: 3d8 Thunder damage, half on a success. +1d8 per slot level above 2nd."
    }),
    saveSpell({
      name: "Hold Person", level: 2, range: 60, ability: "wis", concentration: true, count: slot => slot - 1,
      filter: t => isHumanoid(t) ? true : "Only works on Humanoids",
      condition: { key: "paralyzed", saveEnds: true }, conditionValue: 14,
      text: "Concentration. A Humanoid within 60 ft makes a Wisdom save or is Paralyzed. It repeats the save at the end of each of its turns. One more target per slot level above 2nd."
    }),
    saveSpell({
      name: "Ray of Enfeeblement", level: 2, range: 60, ability: "con", concentration: true,
      condition: { key: "enfeebled", saveEnds: true }, conditionValue: 5,
      text: "Concentration. A creature within 60 ft makes a Constitution save or is weakened: Disadvantage on Strength-based attacks, checks and saves, and 1d8 less damage on its attack hits (it repeats the save each turn). On a success, it has Disadvantage on its next attack roll before the start of your next turn.",
      onSave: async (b, a, t) => b.addEffect(t, "enfeeblementGlance", { source: a, ends: { id: a.id, at: "start" } })
    }),
    {
      ...base({ name: "Misty Step", level: 2, cost: "bonus", text: "Bonus Action: teleport up to 30 feet to an unoccupied space you can see." }),
      target: { type: "point", range: 30 },
      summary: () => "Teleport 30 ft",
      validPoint(battle, actor, point) {
        if (!battle.canStandAt(actor, point.x, point.y)) return "Occupied";
        return inRange(battle, actor, { x: point.x, y: point.y, size: 1 }, 30);
      },
      async run(battle, actor, sel) {
        battle.log(`${actor.name} casts Misty Step.`, { actor });
        await battle.teleport(actor, sel.point.x, sel.point.y);
        await battle.runHooks("afterMistyStep", actor);
      }
    },
    {
      ...base({ name: "Lesser Restoration", level: 2, cost: "bonus", text: "Bonus Action. Touch a creature: end the Blinded, Deafened, Paralyzed or Poisoned condition on it." }),
      target: { type: "creature", who: "ally", range: 5 },
      summary: () => "End Blinded, Paralyzed or Poisoned",
      validTarget: (battle, actor, t, from) => t.effects.some(e => ["poisoned", "paralyzed", "blinded", "deafened"].includes(e.key)) ? inRange(battle, actor, t, 5, from) : "Nothing to cure",
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        const e = t.effects.find(x => ["paralyzed", "poisoned", "blinded", "deafened"].includes(x.key));
        battle.removeEffect(t, e);
        battle.log(`${actor.name} casts Lesser Restoration: ${t.name} is no longer ${Arena.Effects.def(e.key).name}.`, { actor, kind: "heal" });
      },
      estimate: (b, a, sel) => sel.targets[0].effects.some(e => e.key === "paralyzed") ? 12 : 3
    },
    {
      ...base({ name: "Aid", level: 2, text: "Up to three creatures within 30 ft gain 5 to their hit point maximum and current hit points. +5 per slot level above 2nd." }),
      tags: ["spell", "buff"],
      target: { type: "multi", who: "ally", range: 30, distinct: true, count: () => 3 },
      summary: () => "+5 max HP to 3 allies",
      validTarget: (battle, actor, target, from) => inRange(battle, actor, target, 30, from),
      async run(battle, actor, sel) {
        const amount = 5 * (1 + (sel.slotLevel || 2) - 2);
        battle.log(`${actor.name} casts Aid.`, { actor });
        for (const t of sel.targets) {

          const extra = Math.max(0, amount - (t.aidBonus || 0));
          t.aidBonus = Math.max(t.aidBonus || 0, amount);
          t.maxHp += extra;
          battle.heal(t, extra, "Aid");
        }
      },
      estimate(battle, actor, sel) { return sel.targets.reduce((s, t) => s + (t.hp <= 0 ? 20 : t.aidBonus ? 0 : 3), 0); }
    },
    buffSpell({ name: "Blur", level: 2, self: true, effect: "blurred", concentration: true, value: 5, summary: "Attacks against you have Disadvantage", text: "Concentration. Attack rolls against you have Disadvantage.", aiWhen: (b, a) => b.enemiesOf(a).some(e => R().isActive(e) && b.distance(a, e) <= 30) }),
    buffSpell({ name: "Mirror Image", level: 2, self: true, effect: "mirrorImage", value: 6, data: () => ({ images: 3 }), summary: "Three duplicates soak hits", text: "Three illusory duplicates: each time you're hit, roll a d6 per duplicate; on a 3+ a duplicate is destroyed instead of you being hit.", aiWhen: (b, a) => !R().hasEffect(a, "mirrorImage") }),
    buffSpell({ name: "Invisibility", level: 2, range: 5, effect: "invisibleSpell", concentration: true, count: slot => slot - 1, value: 3, summary: "Invisible until you attack or cast", text: "Concentration. A creature you touch is Invisible until it attacks or casts a spell. One more creature per slot level above 2nd.", aiWhen: () => false }),
    {
      ...base({ name: "Spiritual Weapon", level: 2, cost: "bonus", concentration: true, text: "Bonus Action, concentration. A spectral weapon appears within 60 ft and attacks: melee spell attack, 1d8 + your spellcasting modifier Force damage. On later turns, a Bonus Action moves it 20 ft and attacks again. +1d8 per slot level above 2nd." }),
      tags: ["spell", "attack", "concentration"],
      target: { type: "creature", who: "enemy", range: 65 },
      damageType: "force", attackMode: "melee",
      attackBonus(actor) { return this.casting(actor).attack; },
      damageExpr(actor, slot = 2) { return `${slot - 1}d8+${Math.max(0, this.casting(actor).mod)}`; },
      summary(actor) { return `${R().signed(this.attackBonus(actor))} to hit · ${this.damageExpr(actor)} force`; },
      validTarget: (b, a, t, from) => inRange(b, a, t, 65, from),
      async run(battle, actor, sel) {
        const t = sel.targets[0], slot = sel.slotLevel || 2;
        const data = { attack: this.attackBonus(actor), damage: this.damageExpr(actor, slot), pos: { x: t.x, y: t.y } };
        const e = battle.addEffect(actor, "spiritualWeapon", { source: actor, data });
        if (!this.noConcentration) battle.startConcentration(actor, "Spiritual Weapon", [{ target: actor, effect: e }]);
        actor.turn.used.spiritualWeaponCast = true;
        battle.log(`${actor.name} summons a Spiritual Weapon.`, { actor });
        await battle.attack({ attacker: actor, target: t, source: { name: "Spiritual Weapon" }, mode: "melee", bonus: data.attack, damage: data.damage, damageType: "force", isSpell: true });
      },
      estimate(battle, actor, sel) { return (actor.concentration && !this.noConcentration) || R().hasEffect(actor, "spiritualWeapon") ? 0 : battle.previewAttack(actor, sel.targets[0], this).expectedDamage * 2.5; }
    },
    {
      ...base({ name: "Moonbeam", level: 2, concentration: true, text: "Concentration. A 5-foot-radius beam of moonlight within 120 ft. Creatures that enter it or end their turn there make a Constitution save: 2d10 Radiant damage, half on a success. A Magic action moves it 60 ft. +1d10 per slot level above 2nd." }),
      ...areaMethods({ shape: "sphere", radius: 5, range: 120 }),
      tags: ["spell", "concentration", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} CON · 2d10 radiant zone`; },
      async run(battle, actor, sel) { await makeZoneSpell(battle, actor, sel, this, { name: "Moonbeam", radius: 5, save: "con", damage: `${sel.slotLevel || 2}d10`, type: "radiant", half: true, move: 60, moveCost: "action" }); },
      estimate(battle, actor, sel) { return actor.concentration ? 0 : zoneEstimate(battle, actor, this, sel, 11 * 0.75, 2.5); }
    },
    {
      ...base({ name: "Flaming Sphere", level: 2, concentration: true, text: "Concentration. A sphere of fire within 60 ft. Creatures that end their turn within 5 ft of it make a Dexterity save: 2d6 Fire damage, half on a success. A Bonus Action rolls it 30 ft. +1d6 per slot level above 2nd." }),
      ...areaMethods({ shape: "sphere", radius: 5, range: 60 }),
      tags: ["spell", "concentration", "zone"],
      summary(actor) { return `DC ${this.casting(actor).dc} DEX · 2d6 fire zone`; },
      async run(battle, actor, sel) { await makeZoneSpell(battle, actor, sel, this, { name: "Flaming Sphere", radius: 5, save: "dex", damage: `${sel.slotLevel || 2}d6`, type: "fire", half: true, move: 30, moveCost: "bonus", enter: false, hitNow: false }); },
      estimate(battle, actor, sel) { return actor.concentration ? 0 : zoneEstimate(battle, actor, this, sel, 7 * 0.7, 2.5); }
    },
    smite({
      name: "Shining Smite", level: 2, dice: "2d6", type: "radiant", upcastDice: 1, concentration: true,
      text: "After a melee hit: +2d6 Radiant damage, and attacks against the target have Advantage while you concentrate.",
      rider: async (b, a, t) => { const e = b.addEffect(t, "faerieFire", { source: a }); b.startConcentration(a, "Shining Smite", [{ target: t, effect: e }]); }
    }),

    saveSpell({
      name: "Fireball", level: 3, ability: "dex", damage: "8d6", type: "fire", half: true, upcastDice: 1,
      area: { shape: "sphere", radius: 20, range: 150 },
      text: "A 20-foot-radius sphere within 150 ft. Each creature in it makes a Dexterity save: 8d6 Fire damage, half on a success. +1d6 per slot level above 3rd."
    }),
    saveSpell({
      name: "Lightning Bolt", level: 3, ability: "dex", damage: "8d6", type: "lightning", half: true, upcastDice: 1,
      area: { shape: "line", size: 100 },
      text: "A 100-foot line, 5 feet wide. Each creature in it makes a Dexterity save: 8d6 Lightning damage, half on a success. +1d6 per slot level above 3rd."
    }),
    saveSpell({
      name: "Fear", level: 3, ability: "wis", concentration: true,
      area: { shape: "cone", size: 30 },
      condition: { key: "fearFlee", saveEnds: true }, conditionValue: 6,
      text: "Concentration. Each creature in a 30-foot cone makes a Wisdom save or is Frightened: on each of its turns it Dashes away from you by the safest route. It saves again only when it ends a turn where it can't see you.",

      after: async (b, a, sel, targets) => { for (const t of targets) for (const e of t.effects) if (e.key === "fearFlee" && e.sourceId === a.id && e.data.saveEnds) { e.data.dc = e.data.saveEnds.dc; delete e.data.saveEnds; } }
    }),
    saveSpell({
      name: "Hypnotic Pattern", level: 3, ability: "wis", concentration: true,
      area: { shape: "square", size: 30, range: 120 },
      condition: { key: "mesmerized" }, conditionValue: 12,
      text: "Concentration. Each creature in a 30-foot cube within 120 ft makes a Wisdom save or is Charmed and Incapacitated with Speed 0. Taking damage ends it."
    }),
    saveSpell({
      name: "Slow", level: 3, ability: "wis", concentration: true,
      area: { shape: "square", size: 40, range: 120 },
      condition: { key: "slowSpell", saveEnds: true }, conditionValue: 8,
      text: "Concentration. Creatures of your choice in a 40-foot cube make a Wisdom save or are slowed: half Speed, −2 AC and Dex saves, no reactions, an action or a Bonus Action (not both) and only one attack with the Attack action."
    }),
    buffSpell({
      name: "Haste", level: 3, range: 30, effect: "hasted", concentration: true, value: 10,
      summary: "+2 AC, double speed, extra attack or Dash",
      text: "Concentration. A willing creature gets +2 AC, double Speed, Advantage on Dex saves and an extra limited action each turn. When it ends, the creature is lethargic for a turn."
    }),
    healSpell({ name: "Mass Healing Word", level: 3, cost: "bonus", range: 60, dice: "2d4", upcastDice: 1, count: 6, text: "Bonus Action: up to six creatures within 60 ft regain 2d4 + your spellcasting modifier hit points. +1d4 per slot level above 3rd." }),
    {
      ...base({ name: "Revivify", level: 3, text: "Touch the body of a creature on your side that died within the last minute (10 rounds): it returns to life with 1 hit point. (The 300 GP diamond isn't tracked.)" }),
      tags: ["spell", "heal"],
      targetDead: true,
      target: { type: "creature", who: "ally", range: 5 },
      summary: () => "Bring back an ally who died within 10 rounds",
      validTarget(battle, actor, t, from = actor) {
        const ok = Arena.Bodies.canRevive(battle, actor, t, { minute: true });
        if (ok !== true) return ok;
        return G().distanceFt({ x: from.x, y: from.y, z: from.z ?? actor.z, size: actor.size, spaceSize: actor.spaceSize }, t) <= 5 ? true : "Out of reach (touch)";
      },
      async run(battle, actor, sel) {
        battle.log(`${actor.name} casts Revivify on ${sel.targets[0].name}.`, { actor });
        battle.revive(sel.targets[0], "Revivify");
      },
      estimate: (battle, actor, sel) => sel.targets?.[0] ? Arena.Bodies.worth(sel.targets[0]) : 0
    },
    {
      ...base({ name: "Spirit Guardians", level: 3, concentration: true, text: "Concentration. Spirits surround you in a 15-foot emanation. Enemies there have their Speed halved; when one enters the area or ends its turn there, it makes a Wisdom save, taking 3d8 Radiant damage, half on a success. +1d8 per slot level above 3rd." }),
      tags: ["spell", "concentration"],
      target: { type: "self" },
      summary(actor) { return `DC ${this.casting(actor).dc} WIS · 3d8 radiant aura`; },
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || 3;
        const e = battle.addEffect(actor, "spiritGuardians", { source: actor });
        battle.startConcentration(actor, "Spirit Guardians", [{ target: actor, effect: e }]);
        battle.addZone({ owner: actor, follow: true, radius: 15, name: "Spirit Guardians", save: { ability: "wis", dc: this.casting(actor).dc }, damage: `${slot}d8`, type: "radiant", half: true, slows: true, concentration: true });
        battle.log(`${actor.name} casts Spirit Guardians. Spectral guardians circle them.`, { actor });
      },
      estimate(battle, actor) {
        if (actor.concentration) return 0;
        return battle.enemiesOf(actor).filter(e => R().isActive(e) && battle.distance(actor, e) <= 25).length * 7;
      }
    },
    {
      ...base({ name: "Call Lightning", level: 3, concentration: true, text: "Concentration. A storm cloud forms overhead. A bolt strikes a point within 120 ft: each creature within 5 ft makes a Dexterity save, 3d10 Lightning damage, half on a success. Call another bolt as a Magic action each turn. +1d10 per slot level above 3rd." }),
      ...areaMethods({ shape: "sphere", radius: 5, range: 120 }),
      tags: ["spell", "concentration", "save"],
      saveAbility: "dex",
      summary(actor) { return `DC ${this.casting(actor).dc} DEX · 3d10 lightning, repeatable`; },
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || 3, dc = this.casting(actor).dc;
        const e = battle.addEffect(actor, "callLightning", { source: actor, data: { dc, damage: `${slot}d10` } });
        battle.startConcentration(actor, "Call Lightning", [{ target: actor, effect: e }]);
        const bolt = Arena.Effects.def("callLightning").grantsActions(e)[0];
        await bolt.run(battle, actor, sel);
      },
      estimate(battle, actor, sel) {
        if (actor.concentration) return 0;
        return this.affected(battle, actor, sel).reduce((s, t) => s + (battle.hostile(actor, t) ? 1 : -1.5) * 16.5 * 0.75, 0) + 6;
      }
    },
    {
      ...base({ name: "Vampiric Touch", level: 3, concentration: true, text: "Concentration. Melee spell attack: 3d6 Necrotic damage, and you regain half the damage dealt. Repeat the attack as a Magic action on later turns. +1d6 per slot level above 3rd." }),
      tags: ["spell", "attack", "melee", "concentration"],
      target: { type: "creature", who: "enemy", range: 5 },
      damageType: "necrotic", attackMode: "melee",
      attackBonus(actor) { return this.casting(actor).attack; },
      damageExpr(actor, slot = 3) { return `${slot}d6`; },
      summary(actor) { return `${R().signed(this.attackBonus(actor))} to hit · 3d6 necrotic, heal half`; },
      validTarget: (b, a, t, from) => inRange(b, a, t, 5, from),
      async run(battle, actor, sel) {
        const data = { attack: this.attackBonus(actor), damage: this.damageExpr(actor, sel.slotLevel || 3) };
        const e = battle.addEffect(actor, "vampiricTouch", { source: actor, data });
        battle.startConcentration(actor, "Vampiric Touch", [{ target: actor, effect: e }]);
        battle.log(`${actor.name} casts Vampiric Touch.`, { actor });
        await vampiricHit(battle, actor, sel.targets[0], data);
      },
      estimate(battle, actor, sel) { return actor.concentration ? 0 : battle.previewAttack(actor, sel.targets[0], this).expectedDamage * 2; }
    },

    {
      ...base({ name: "Counterspell", level: 3, cost: "reaction", classes: ["sorcerer", "warlock", "wizard"], school: "Abjuration",
        text: "Reaction when a creature within 60 ft casts a spell with components: it makes a Constitution save. On a failure the spell fails, the action is wasted, and a spell slot isn't spent." }),
      tags: ["spell", "reaction"],
      trigger: "spellCast",
      target: { type: "none" },
      summary: () => "Reaction · interrupt a spell (Con save)",
      relevant: (b, c, info) => b.hostile(c, info.caster) && b.distance(c, info.caster) <= 60 && Arena.Vision.canSee(b, c, info.caster),
      prompt: (b, c, info) => `${info.caster.name} is casting ${info.spell.name}${info.slotLevel ? ` (level ${info.slotLevel})` : " (a cantrip)"}. Counterspell it? ${info.caster.name} makes a Constitution save.`,

      aiWants(b, c, info) {
        const lvl = info.slotLevel || 0;
        if (info.spell.id === "counterspell" || lvl >= 2) return true;
        const spare = Object.entries(c.spellcasting?.slots || {}).filter(([l, s]) => Number(l) >= 3).reduce((n, [, s]) => n + s.left, 0);
        return lvl === 1 && spare >= 2;
      },
      async react(battle, c, info) {
        const dc = this.casting(c).dc;
        battle.log(`${c.name} casts Counterspell at ${info.caster.name}!`, { actor: c });
        const s = await battle.savingThrow(info.caster, "con", dc, { label: "Counterspell", by: c, source: this });
        if (!s.success) info.countered = true;
      },
      async run() {}
    },
    {
      ...base({ name: "Dispel Magic", level: 3, classes: ["bard", "cleric", "druid", "paladin", "ranger", "sorcerer", "warlock", "wizard"], school: "Abjuration",
        text: "Choose a creature or a spell's area within 120 ft. Spells of level 3 or lower on it end; for higher ones you make a spellcasting check (DC 10 + the spell's level). A higher slot ends spells up to its level automatically." }),
      tags: ["spell"],
      target: { type: "point", range: 120 },
      summary: () => "End spells on a creature or area",

      dispellables(battle, actor, p) {
        const found = new Map();
        const add = (sp, part, item, owner) => {
          if (!sp) return;
          const g = found.get(sp.uid) || { spell: sp, owner, effects: [], zones: [] };
          g[part].push(item); found.set(sp.uid, g);
        };
        const t = battle.creatureAt(p.x, p.y);
        if (t && !t.dead) {
          for (const e of t.effects) {

            let sp = e.spell;
            if (!sp) { const holder = battle.combatants.find(o => o.concentration?.links.some(l => l.effect === e)); sp = holder?.concentration?.spell; }
            add(sp, "effects", e, t);
          }
          for (const z of battle.zones) if (z.follow && z.ownerId === t.id) add(z.spell, "zones", z, t);
        }

        for (const z of battle.zones) if (!z.onDispel && !z.noDispel && !(z.follow && t && z.ownerId === t.id) && battle.inZone(z, { size: 1 }, { x: p.x, y: p.y })) add(z.spell, "zones", z, null);
        return [...found.values()];
      },
      validPoint(battle, actor, p, from = actor) {
        const r = inRange(battle, actor, { x: p.x, y: p.y, size: 1 }, 120, from);
        if (r !== true) return r;
        return this.dispellables(battle, actor, p).length || this.selfDispelling(battle, p).length ? true : "No spell to dispel there";
      },

      selfDispelling(battle, p) {
        return battle.zones.filter(z => typeof z.onDispel === "function" && battle.inZone(z, { size: 1 }, { x: p.x, y: p.y }));
      },

      candidatePoints(battle) {
        return [...battle.combatants.filter(c => !c.dead).map(c => ({ x: c.x, y: c.y })), ...battle.zones.map(z => battle.zoneCenter(z)).filter(Boolean).map(c => ({ x: c.x, y: c.y }))];
      },
      async run(battle, actor, sel) {
        const slot = sel.slotLevel || 3;
        const mod = this.casting(actor).mod;
        battle.log(`${actor.name} casts Dispel Magic${slot > 3 ? ` (level ${slot})` : ""}.`, { actor });
        for (const z of this.selfDispelling(battle, sel.point)) if (battle.zones.includes(z)) await z.onDispel(battle, actor);
        for (const g of this.dispellables(battle, actor, sel.point)) {

          const needs = Math.max(0, ...g.effects.map(e => Arena.Effects.def(e.key).dispelSlot || 0));
          if (slot < needs) { battle.log(`${g.spell.name} holds: only a level ${needs} Dispel Magic can end it.`, { actor }); continue; }
          let ok = g.spell.level <= Math.max(3, slot);
          if (!ok) {

            const caster = battle.byId(g.spell.casterId);

            const breaker = actor.features?.some(f => f.dispelAddsProf) ? actor.prof : 0;
            ok = (await battle.abilityCheck(actor, this.casting(actor).ability, 10 + g.spell.level, { label: `unravel ${g.spell.name}`, by: caster, bonus: breaker })).success;
          }
          if (ok) endSpellOn(battle, g);
        }
      },
      estimate(battle, actor, sel) {
        const slot = sel.slotLevel || 3, mod = this.casting(actor).mod;
        return this.dispellables(battle, actor, sel.point).reduce((sum, g) => {
          const chance = g.spell.level <= Math.max(3, slot) ? 1 : Math.max(0, Math.min(1, (21 - (10 + g.spell.level - mod)) / 20));
          const caster = battle.byId(g.spell.casterId);
          const theirs = caster && battle.hostile(actor, caster);

          let v = 0;
          for (const e of g.effects) {
            const d = Arena.Effects.def(e.key), owner = battle.byId(e.ownerId);
            const good = d.tone === "good";
            if (owner && battle.hostile(actor, owner) === good) v += d.incapacitated ? 14 : 5;
          }
          if (g.zones.length && theirs) v += 8;
          if (!theirs && !v) v = -5;
          return sum + v * chance;
        }, 0);
      }
    },
  ];

  async function makeZoneSpell(battle, actor, sel, spell, z) {
    const dc = spell.casting(actor).dc;
    battle.endConcentration(actor, `switching to ${z.name}`);
    const zone = battle.addZone({ owner: actor, x: sel.point.x, y: sel.point.y, radius: z.radius, name: z.name, save: { ability: z.save, dc }, damage: z.damage, type: z.type, half: z.half, concentration: true, enter: z.enter !== false });
    const links = [];
    if (z.move) links.push({ target: actor, effect: battle.addEffect(actor, "movableZone", { source: actor, data: { zoneId: zone.id, name: z.name, move: z.move, cost: z.moveCost } }) });
    battle.startConcentration(actor, z.name, links);
    battle.log(`${actor.name} casts ${z.name}.`, { actor });
    if (z.hitNow !== false) for (const t of battle.enemiesOf(actor)) if (battle.inZone(zone, t)) await battle.zoneHit(zone, t);
  }
  function zoneEstimate(battle, actor, spell, sel, perHit, turns) {
    return spell.affected(battle, actor, sel).reduce((s, t) => s + (battle.hostile(actor, t) ? perHit * turns : -perHit * 2), 0);
  }

  Arena.Effects.add({
    enfeeblementGlance: {
      name: "Ray of Enfeeblement", tone: "bad",
      text: "Disadvantage on its next attack roll (it shrugged off a Ray of Enfeeblement).",
      attackerMods(ctx, e) { ctx.dis("Ray of Enfeeblement"); ctx.consume(e); }
    },
    starryWisp: {
      name: "Starry Wisp", tone: "bad", light: { bright: 0, dim: 10 }, noInvisible: true,
      text: "Sheds Dim Light in a 10-foot radius and can't benefit from being Invisible."
    },
    acidArrow: {
      name: "Acid Arrow", tone: "bad",
      text: "Takes more Acid damage at the end of its next turn.",
      async onTurnEnd(battle, c, e) {
        const r = D().roll(e.data.damage || "2d4");
        battle.removeEffect(c, e);
        await battle.dealDamage(c, r.total, "acid", { detail: `${e.data.label || "Acid Arrow"}: ${r.text}` });
      }
    },
    invisibleSpell: {
      name: "Invisible", tone: "good", condition: true, conditionKey: "invisible", endsOnAttack: true,
      text: "Invisible until it makes an attack roll, deals damage or casts a spell: its attacks have Advantage, attacks against it have Disadvantage.",
      attackerMods(ctx) { ctx.adv("attacker is Invisible"); },
      targetMods(ctx) { ctx.dis("target is Invisible"); }
    },
  });

  const byId = {};
  const all = [];
  const Spells = {
    list: all, byId, ORD,
    get(id) {
      if (!byId[id]) throw new Error(`Unknown spell "${id}"`);
      return byId[id];
    },
    add(spells) { for (const s of spells) { if (byId[s.id]) all.splice(all.indexOf(byId[s.id]), 1); byId[s.id] = s; all.push(s); } },

    prettyId: id => id.split("-").map(w => w[0].toUpperCase() + w.slice(1)).join(" "),

    finalize() {
      for (const [name, level, school, classes, cast, range, conc] of Arena.SpellIndex || []) {
        const id = slug(name);
        const cls = classes.split(",");
        const s = byId[id];
        if (s) {

          if (/^Touch\b/.test(range)) s.touch = true;
          if (/Ritual/.test(cast)) s.ritual = true;
          s.classes = s.classes || cls;
          s.school = s.school || school;
          if (s.level !== level) console.warn(`Spell level mismatch for ${name}: ${s.level} vs SRD ${level}`);
        } else {
          Spells.add([utility({
            id, name, level, school, classes: cls, concentration: !!conc,
            text: `${level ? Arena.Spells.ORD[level] + "-level" : "Cantrip"} ${school.toLowerCase()} · ${cast} · ${range}. Not simulated in the arena yet.`
          })]);
          byId[id].notSimulated = true;
        }
      }
      for (const s of all) if (!s.classes) console.warn(`Spell ${s.name} has no class list.`);
    },

    distantRange: (how, range) => !how ? range : range <= 5 ? 30 : how === "crystal" ? range + 100 : range * 2,
    builders: { spellAttack, saveSpell, healSpell, utility, areaMethods, buffSpell, smite, markSpell, base, inRange, rollDamage },
    helpers: { cantripMult, isHumanoid, mm, makeZoneSpell, zoneEstimate, maxRoll, cantripBonus }
  };
  Spells.add(list);
  Arena.Spells = Spells;
})();
