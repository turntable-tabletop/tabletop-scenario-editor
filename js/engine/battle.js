(function () {
  "use strict";
  const D = () => Arena.Dice, G = () => Arena.Geometry, R = () => Arena.Rules;

  const defaultSkill = ab => ({ str: "athletics", dex: "acrobatics" })[ab] || null;

  class BackOut extends Error { constructor() { super("Backed out of the action"); } }

  class Battle {
    constructor({ grid, combatants, ui }) {
      this.grid = grid;
      G().useGrid(grid);
      this.combatants = combatants;
      this.ui = ui;
      this.round = 0;
      this.order = [];
      this.turnIndex = -1;
      this.over = false;
      this.aborted = false;
      this.winner = null;
      this.entries = [];
      this.zones = [];
      this.speed = 1;
      this.busy = false;
      this._zoneId = 1;
      for (const c of combatants) c._battle = this;
    }

    log(text, opts = {}) {
      const entry = { text, kind: opts.kind || "info", detail: opts.detail || "", team: opts.actor?.team || null, round: this.round };
      this.entries.push(entry);
      this.ui.onLog?.(entry);
    }
    changed() { this.checkFalls(); this.ui.onChange?.(); }

    fx(event) { this.ui.onFx?.(event); }

    wait(ms) {
      if (!this.speed || this.aborted) return Promise.resolve();
      return new Promise(res => setTimeout(res, ms / this.speed));
    }

    current() { return (this.roundOrder || this.order)[this.turnIndex] || null; }
    hostile(a, b) { return a.team !== b.team; }

    neutralTeam() {
      const hidden = Arena.Teams.HIDDEN.map(t => t.id);
      const free = hidden.find(id => !this.combatants.some(c => !c.dead && c.team === id));
      return free || hidden[D().die(hidden.length) - 1];
    }

    makeNeutral(c, why = "") {
      if (Arena.Teams.isHidden(c.team)) return c.team;
      c.team = this.neutralTeam();
      c.controller = "ai";
      delete c.companionOf;
      this.log(`${c.name} is out of anyone's control and turns on everyone${why ? ` (${why})` : ""}.`, { actor: c });
      this.changed();
      this.checkVictory();
      return c.team;
    }

    enemiesOf(c) { return this.combatants.filter(o => this.hostile(c, o) && !o.dead && !o.revealedTo?.includes(c.team)); }
    alliesOf(c, includeSelf = false) { return this.combatants.filter(o => !this.hostile(c, o) && !o.dead && (includeSelf || o !== c)); }
    distance(a, b) { return G().distanceFt(a, b); }
    byId(id) { return this.combatants.find(c => c.id === id) || null; }
    covers(o, x, y) { return G().covers(o, x, y); }

    occupies(o, cell) { return this.covers(o, cell.x, cell.y) && G().spansOverlap(o.z || 0, G().heightFt(o), cell.z || 0, cell.h || 5); }

    creatureAt(x, y) {
      let best = null;

      for (const c of this.combatants) if (!c.dead && this.covers(c, x, y) && (!best || (c.z || 0) > (best.z || 0) || ((c.z || 0) === (best.z || 0) && c.mountedOn === best.id))) best = c;
      return best;
    }

    creaturesAt(x, y) { return this.combatants.filter(c => !c.dead && this.covers(c, x, y)); }

    corpseAt(x, y) { return Arena.Bodies.at(this, x, y)[0] || null; }

    bodiesAt(x, y) { return Arena.Bodies.at(this, x, y); }

    actionsOf(c) {
      const granted = [];
      for (const e of c.effects) {
        const d = Arena.Effects.def(e.key);
        if (d.grantsActions) granted.push(...(e._actions = e._actions || d.grantsActions(e, c)));

        if (e.data?.escape) granted.push(...(e._escape = e._escape || this.escapeActions(e)));
      }

      for (const z of this.zones) if (z.actionsFor) granted.push(...((z._actions ||= {})[c.id] ||= z.actionsFor(this, c)));

      const doors = [...(Arena.Objects?.actionsFor(this) || []), ...(Arena.Siege?.actionsFor(this) || []), ...(Arena.Lights?.actionsFor(this) || [])];
      return granted.length || doors.length ? [...c.actions, ...granted, ...doors] : c.actions;
    }

    escapeActions(e) {
      const name = e.data.name || Arena.Effects.def(e.key).name;
      return e.data.escape.map((x, i) => ({

        id: `escape-${e.key}-${i}`, name: `${x.label || "Escape"} (${name})`, cost: x.cost || "action", tags: ["basic", "escape", ...(x.ability === "int" ? ["study"] : [])], target: { type: "none" },
        text: `${R().ABILITY_NAMES[x.ability]} (${R().SKILL_NAMES[x.skill || defaultSkill(x.ability)]}) check, DC ${x.dc}: free yourself.`,

        usable: (battle, actor) => x.oneTry && e.data.failedBy?.includes(actor.id) ? "Already failed: no more tries today" : true,
        run: async (battle, actor) => {
          const r = await battle.abilityCheck(actor, x.ability, x.dc, { skill: x.skill || defaultSkill(x.ability), label: `${x.label || "Escape"} (${name})` });
          if (!r.success) { if (x.oneTry) (e.data.failedBy = e.data.failedBy || []).push(actor.id); return; }
          battle.breakFree(actor, e);
          battle.log(`${actor.name} breaks free of the ${name}.`, { actor });
        },

        estimate: (battle, actor) => (3 + (R().hasEffect(actor, "restrained") ? 3 : 0)) * battle.checkChance(actor, [{ ability: x.ability, skill: x.skill || defaultSkill(x.ability) }], x.dc) * 1.5
      }));
    }

    async wardHolds(attacker, target, opts = {}) {
      for (const { owner, effect } of R().hookSources(target)) {
        if (!owner.beforeTargeted || (opts.spell && !owner.wardsSpells)) continue;
        if (!(await owner.beforeTargeted(this, attacker, target, effect, opts))) return false;
      }
      return true;
    }

    isDamagingSpell(caster, action, sel = {}) {
      if (!action.tags?.includes("spell") || action.attackMode || action.area) return false;
      if (!["creature", "multi"].includes(action.target?.type)) return false;
      if (action.damaging !== undefined) return !!action.damaging;
      try { return typeof action.damageExpr === "function" && action.damageExpr(caster, sel.slotLevel) !== "0"; } catch { return false; }
    }

    breakFree(c, e) {
      this.removeEffect(c, e);
      for (const k of e.data?.alsoRemove || []) c.effects.filter(f => f.key === k && f.sourceId === e.sourceId).forEach(f => this.removeEffect(c, f));
    }

    checkContext(c, ability, skill, dc, by = null, { dis = null } = {}) {
      const ctx = {
        battle: this, creature: c, ability, skill, dc, by, advantages: [], disadvantages: [], bonusDice: [], flatBonus: [],
        adv(r) { this.advantages.push(r); }, dis(r) { this.disadvantages.push(r); }, consumed: [], consume(e) { this.consumed.push(e); },

        afterRoll: [], onRoll(fn) { this.afterRoll.push(fn); }
      };

      if (skill && c.template?.toolAdvantage?.[skill]) ctx.adv(c.template.toolAdvantage[skill]);
      for (const { owner, effect } of R().hookSources(c)) owner.checkMods?.call(owner, ctx, effect);
      this.allyHooks(c, "allyCheckMods", (owner, effect, ally) => owner.allyCheckMods(ctx, ally, effect));
      if (dis) ctx.dis(dis);
      ctx.rollMode = this.modeOf(ctx);
      return ctx;
    }

    bestCheck(c, options) {
      return options.reduce((best, o) => R().checkBonus(c, o.ability, o.skill) > R().checkBonus(c, best.ability, best.skill) ? o : best);
    }

    checkChance(c, options, dc) {
      const o = this.bestCheck(c, options);
      const ctx = this.checkContext(c, o.ability, o.skill, dc);
      const flat = ctx.flatBonus.reduce((s, b) => s + b.value, 0);
      return D().chanceToMeet({ bonus: R().checkBonus(c, o.ability, o.skill) + flat, needed: dc, mode: ctx.rollMode, extraDice: ctx.bonusDice.map(b => b.expr) });
    }

    async abilityCheck(c, ability, dc, { label = "", skill = null, options = null, by = null, bonus: extraBonus = 0, dis = null } = {}) {
      ({ ability, skill } = this.bestCheck(c, options || [{ ability, skill }]));
      const ctx = this.checkContext(c, ability, skill, dc, by, { dis });
      const roll = this.rollD20(c, ctx.rollMode);
      let d20 = roll.value, reliable = false;

      if (skill && d20 < 10 && R().skillProficient(c, skill) && c.features.some(f => f.reliableTalent)) { d20 = 10; reliable = true; }
      const bonus = R().checkBonus(c, ability, skill) + extraBonus;
      const extras = ctx.bonusDice.map(b => ({ ...b, roll: D().roll(b.expr) }));
      const flat = ctx.flatBonus.reduce((s, b) => s + b.value, 0);
      for (const e of ctx.consumed) this.removeEffect(null, e);
      for (const fn of ctx.afterRoll) fn();
      const name = `${R().ABILITY_NAMES[ability]}${skill ? ` (${R().SKILL_NAMES[skill]})` : ""} check`;
      const info = { kind: "check", d20, total: d20 + bonus + flat + extras.reduce((s, e) => s + e.roll.total, 0), needed: dc, ability, skill, label: `${name}${label ? ` (${label})` : ""}`, creature: c, by };
      if (info.total < dc) await this.rescueRoll(c, info);

      if (info.total < dc) await this.offerNearby("checkFailed", info, [c]);
      if (info.total >= dc && by && this.hostile(by, c)) await this.offerNearby("checkSucceeded", info, [c]);
      const success = info.total >= dc;
      const reasons = [...ctx.advantages.map(r => "adv: " + r), ...ctx.disadvantages.map(r => "dis: " + r)];
      this.log(`${c.name} ${success ? "succeeds on" : "fails"} a ${info.label}.`, {
        kind: "save",
        detail: `d20 ${roll.rolls.length > 1 ? `[${roll.rolls.join(", ")}]` : roll.value}${reliable ? " → 10 (Reliable Talent)" : ""}${info.d20 !== d20 ? ` → ${info.d20}` : ""}${reasons.length ? ` (${reasons.join("; ")})` : ""} ${R().signed(bonus)}${extras.map(e => ` + ${e.label} ${e.roll.total}`).join("")}${ctx.flatBonus.map(b => ` ${R().signed(b.value)} ${b.label}`).join("")} = ${info.total} vs DC ${dc}`
      });
      return { success, total: info.total };
    }

    oncePerTurn(c, key) {
      const stamp = `${this.round}:${this.turnIndex}`;
      c._once = c._once || {};
      if (c._once[key] === stamp) return false;
      c._once[key] = stamp;
      return true;
    }

    usedThisTurn(c, key) { return c._once?.[key] === `${this.round}:${this.turnIndex}`; }

    walkLeft(c) { return c.turn && R().walkSpeed(c) > 0 ? Math.max(0, R().walkSpeed(c) + this.dashFor(c, R().walkSpeed(c)) - c.turn.moved) : 0; }
    flyLeft(c) { return c.turn && R().flySpeed(c) > 0 ? Math.max(0, R().flySpeed(c) + this.dashFor(c, R().flySpeed(c)) - c.turn.moved) : 0; }
    swimLeft(c) { return c.turn && R().swimSpeed(c) > 0 ? Math.max(0, R().swimSpeed(c) + this.dashFor(c, R().swimSpeed(c)) - c.turn.moved) : 0; }

    dashFor(c, modeSpeed) {
      const feet = c.turn?.dashFeet || 0, flat = Math.min(feet, c.turn?.dashFlat || 0), best = R().speed(c);
      if (!feet || best <= 0) return feet;
      return Math.round((feet - flat) * modeSpeed / best) + flat;
    }
    movementLeft(c) { return Math.max(this.walkLeft(c), this.flyLeft(c), this.swimLeft(c)); }

    costOf(actor, action, sel = {}) {
      if (sel.metamagic?.includes("quickened") && action.cost === "action") return "bonus";

      if (action.cost === "action" && action.tags?.includes("study") && actor.features?.some(f => f.studyAsBonus)) return "bonus";

      if (action.level === 0 && action.cost === "action" && action.tags?.includes("spell") && actor.turn && !actor.turn.used.cantripAttack
        && actor.features.some(f => f.cantripReplacesAttack) && (actor.turn.attacksLeft > 0 || actor.attacksPerAction > 1)) return "attack";

      if (action.cost === "action" && action.tags?.includes("spell") && R().hookSources(actor).some(({ owner, effect }) => owner.castAsBonus?.(actor, action, effect))) return "bonus";
      return action.costFor ? action.costFor(this, actor) : action.cost;
    }

    immuneToSpell(c, id) { return !!id && R().effectDefs(c).some(x => x.def.immuneToSpell?.(x.effect) === id); }

    beginSpell(caster, action, level) {
      this._castStack = this._castStack || [];
      const meta = Arena.SpellMeta?.[action.id];
      const ctx = { uid: (this._spellUid = (this._spellUid || 0) + 1), id: action.id, name: action.name, level: level || action.level || 0, casterId: caster.id, instant: meta ? /^Instantaneous/.test(meta.d) : false };
      this._castStack.push(ctx);
      return ctx;
    }
    endSpell() { this._castStack?.pop(); }
    spellContext() { return this._castStack?.length ? this._castStack[this._castStack.length - 1] : null; }

    async counterCheck(caster, action, sel = {}) {
      if (!action.tags?.includes("spell")) return false;
      const meta = Arena.SpellMeta?.[action.id];
      if (action.castWith?.noComponents || (meta && meta.c === "") || sel.metamagic?.includes("subtle")) return false;

      if (caster.features.some(f => f.noComponents?.(action, sel))) return false;
      const info = { caster, spell: action, slotLevel: sel.slotLevel || action.level || 0, countered: false, sel };
      await this.offerNearby("spellCast", info, [caster]);

      return info.countered ? true : info.absorbed ? "absorbed" : false;
    }

    async legendaryWindow(justActed) {
      for (const m of [...this.combatants]) {
        const L = m.template.legendary;
        if (!L || m === justActed || this.over || !R().isActive(m) || R().isIncapacitated(m) || !(m.legendaryLeft > 0) || R().effectDefs(m).some(x => x.def.noActions)) continue;
        const plans = Arena.AI.legendaryPlans(this, m);
        if (!plans.length) continue;
        let plan = plans[0];
        if (m.controller === "player" && this.ui.ask) {
          const pick = await this.ask(m, {
            title: "Legendary action", text: `${m.name} can take a legendary action (${m.legendaryLeft} left).`,
            options: [...plans.map((p, i) => ({ id: String(i), label: p.label, primary: i === 0 })), { id: "none", label: "Not now" }]
          });
          if (pick === "none") continue;
          plan = plans[Number(pick)];
        }
        m.legendaryLeft--;
        if (plan.option.oncePerRound) (m._legendaryUsed = m._legendaryUsed || {})[plan.option.name] = this.round;
        this.log(`${m.name} takes a legendary action: ${plan.option.name}.`, { actor: m });
        this.busy = true;
        try {
          if (plan.move) {

            m.turn = { actionsLeft: 0, bonusLeft: 0, attacksLeft: 0, moved: Math.ceil(R().speed(m) / 2), dashFeet: 0, disengaged: false, used: {} };

            m._noOpportunityMove = !!plan.option.noOpportunity;
            try { await this.moveAlong(m, plan.move); } finally { m._noOpportunityMove = false; }
            m.turn = null;
          }
          for (let i = 0; i < (plan.count || 1) && R().isActive(m); i++) {
            const targets = (plan.sel.targets || []).filter(t => !t.dead);
            if (plan.sel.targets?.length && !targets.length) break;
            const sel = { ...plan.sel, targets };
            if (plan.action.tags?.includes("spell")) {
              if (await this.counterCheck(m, plan.action, sel)) { this.log(`${m.name}'s ${plan.action.name} dissipates.`, { actor: m }); break; }
              const ctx = this.beginSpell(m, plan.action, sel.slotLevel);
              try { await plan.action.run(this, m, sel); } finally { this.endSpell(); }
            } else await plan.action.run(this, m, sel);
          }
        } finally {
          m.turn = null;
          this.busy = false;
          this.changed();
        }
        this.checkVictory();
      }
    }

    async noteAct(a, b) {
      if (!a?.effects) return;
      for (const e of [...a.effects]) if (Arena.Effects.def(e.key).endsOnOwnAct && a.effects.includes(e)) this.removeEffect(a, e);
      if (!b?.effects || a === b || !this.hostile(a, b)) return;
      (a._fought ||= new Set()).add(b.team);
      (b._fought ||= new Set()).add(a.team);
      for (const { owner, effect } of R().hookSources(a)) if (owner.onHostileAct) await owner.onHostileAct(this, a, b, effect);
    }

    async runHooks(name, c, ...args) {
      for (const { owner, effect } of R().hookSources(c)) if (owner[name]) await owner[name](this, c, ...args, effect);
    }

    allyHooks(c, name, fn) {
      for (const ally of this.alliesOf(c, true)) {
        if (!R().isActive(ally)) continue;
        for (const { owner, effect } of R().hookSources(ally)) if (owner[name]) fn(owner, effect, ally);
      }
    }

    addZone(z) {
      const zone = { id: this._zoneId++, ownerId: z.owner.id, ...z };
      if (this.spellContext()) zone.spell = this.spellContext();
      delete zone.owner;
      this.zones.push(zone);
      this.changed();
      return zone;
    }

    startTimeStop(c, turns) {
      this._timeStop = { casterId: c.id, left: turns, broken: false };
      for (const o of this.combatants) if (o !== c) o._timeFrozen = true;
      const at = this.roundOrder ? this.roundOrder.indexOf(c, this.turnIndex) : -1;
      if (at >= 0) this.roundOrder.splice(at + 1, 0, ...Array(turns).fill(c));
    }
    endTimeStop() {
      if (!this._timeStop) return;
      this._timeStop = null;
      for (const o of this.combatants) o._timeFrozen = false;
      this.log("Time flows again.", {});
    }

    touchedDuringTimeStop(by, target) {
      const ts = this._timeStop;
      if (!ts || ts.broken || !by || !target || by.id !== ts.casterId || target === by) return;
      ts.broken = true;
      this.log(`${by.name} affects ${target.name}, and Time Stop ends.`, { actor: by });
      if (!ts.left) this.endTimeStop();
    }

    silenced(c) { return this.zones.some(z => z.silence && this.inZone(z, c)) || R().effectDefs(c).some(x => x.def.mute); }

    voiceless(c) { return this.silenced(c) || this.zones.some(z => z.noVerbal && this.inZone(z, c)); }

    needsVoice(action, sel = {}) {
      if (!action.tags?.includes("spell") || action.castWith?.noComponents || sel.metamagic?.includes("subtle")) return false;
      const meta = Arena.SpellMeta?.[action.id];
      return meta ? meta.c.includes("V") : true;
    }

    globeBlocks(target) {
      const ctx = this.spellContext();
      if (!ctx || !target?.effects) return false;
      const caster = this.byId(ctx.casterId);

      const across = z => z.globeBoth ? this.inZone(z, target) !== !!(caster && this.inZone(z, caster)) : this.inZone(z, target) && !(caster && this.inZone(z, caster));
      return this.zones.find(z => (z.antimagic && this.inZone(z, target)) || (z.globe != null && ctx.level <= z.globe && across(z)));
    }

    inAntimagic(c) { return this.zones.some(z => z.antimagic && this.inZone(z, c)); }

    sealed(c) { return !!c?.effects && R().effectDefs(c).some(({ def }) => def.sealed); }
    removeZone(zone) { this.zones = this.zones.filter(z => z !== zone); this.zoneGone(zone); this.changed(); }

    zoneGone(zone) {
      for (const o of this.combatants) for (const e of o.effects.filter(e => e.data?.zoneOf === zone.id)) this.removeEffect(o, e);
    }

    leftZones(c) {
      for (const e of c.effects.filter(e => e.data?.zoneOf != null)) {
        const z = this.zones.find(z => z.id === e.data.zoneOf);
        if (!z || !this.inZone(z, c)) this.removeEffect(c, e);
      }
    }

    later(fn) { (this._later ||= []).push(fn); }
    async flushLater() {
      while (this._later?.length) await this._later.shift()();
    }
    zoneCenter(z) {
      if (z.follow) { const o = this.byId(z.ownerId); return o ? { x: o.x, y: o.y, z: o.z, size: o.size } : null; }
      return { x: z.x, y: z.y, z: z.z || 0, size: 1 };
    }
    inZone(z, c, pos = c) {

      if (z.cells) return G().footprint(pos.x, pos.y, c.size || 1).some(cell => z.cells.some(k => k.x === cell.x && k.y === cell.y));
      const center = this.zoneCenter(z);
      return !!center && this.distance(center, { x: pos.x, y: pos.y, z: pos.z ?? c.z, size: c.size, spaceSize: pos.spaceSize ?? c.spaceSize }) <= z.radius;
    }

    hostileZones(c) {
      return this.zones.filter(z => { const o = this.byId(z.ownerId); return z.affectsAll || (o && !o.dead && this.hostile(o, c)); });
    }

    zoneCells(z) {
      if (z.cells) return z.cells;
      const center = this.zoneCenter(z);
      if (!center) return [];
      const out = [], b = G().boxAround(this.grid, center, z.radius);
      for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (this.distance(center, { x, y, z: center.z, size: 1 }) <= z.radius) out.push({ x, y });
      return out;
    }

    async zoneHit(zone, target) {
      if (!R().isActive(target) || R().isRemoved(target) || !this.oncePerTurn(target, "zone" + zone.id)) return;

      if (zone.spell && !zone.antimagic && this.inAntimagic(target)) return;
      if (zone.onHit) { await zone.onHit(this, target, zone); if (zone.once) this.removeZone(zone); return; }
      if (!zone.damage) return;
      const owner = this.byId(zone.ownerId);
      const roll = D().roll(zone.damage);
      let amount = roll.total, note = roll.text;
      if (zone.save) {
        const save = await this.savingThrow(target, zone.save.ability, zone.save.dc, { label: zone.name, by: owner });
        amount = this.saveDamage(target, roll.total, save.success, zone.half, zone.save.ability);
        if (amount !== roll.total) note += amount ? " → halved" : " → no damage";
      }

      if (amount > 0) await this.dealDamage(target, amount, zone.type, { attacker: owner, detail: `${zone.name}: ${note}`, source: zone.onDown ? { name: zone.name, onDown: zone.onDown } : undefined });
    }

    movementMapFor(c, maxCost = null, route = {}) {
      const others = this.combatants.filter(o => o !== c && !o.dead);
      const cov = (o, cell) => this.occupies(o, cell);

      const phase = c.features.some(f => f.passThroughCreatures) || R().effectDefs(c).some(x => x.def.passThroughCreatures);

      const rank = R().sizeRank, mine = rank(c), nimble = c.features.some(f => f.passThroughLarger);
      const blocker = o => this.hostile(c, o) && !this.sharesSpace(c, o) && !R().isIncapacitated(o) && rank(o) !== 0 && Math.abs(rank(o) - mine) < 2 && !(nimble && rank(o) > mine);
      const crowds = o => !this.sharesSpace(c, o) && (phase || (this.hostile(c, o) && rank(o) !== 0));
      const slowing = this.hostileZones(c).filter(z => z.slows);

      const barred = this.zones.filter(z => z.blocksEntry?.(c) && !this.inZone(z, c));

      const caged = this.zones.filter(z => z.blocksExit?.(c) && this.inZone(z, c));

      const walled = this.zones.filter(z => z.blocksPassing && z.cells);

      const limits = R().effectDefs(c).filter(x => x.def.moveLimit);
      const limited = cell => limits.some(x => x.def.moveLimit(this, c, cell, x.effect)) || walled.some(z => this.inZone(z, c, cell) && z.blocksPassing(c, cell, this));

      const winds = this.zones.filter(z => z.towardOwner && z.ownerId !== c.id);
      const windExtra = (cell, base, from) => from && winds.some(z => {
        const o = this.byId(z.ownerId);
        if (!o || !this.inZone(z, c, from)) return false;
        const d = p => this.distance(o, { x: p.x, y: p.y, z: p.z ?? 0, size: c.size });
        return d(cell) < d(from);
      }) ? base : 0;

      const fears = R().effectDefs(c).filter(x => (x.def.conditionKey || x.effect.key) === "frightened" && (x.effect.data?.fearFrom || (x.effect.sourceId && x.effect.sourceId !== c.id)))
        .map(x => x.effect.data?.fearFrom ? { ...x.effect.data.fearFrom, size: 1 } : this.byId(x.effect.sourceId)).filter(o => o && !o.dead);
      const fearStep = (cell, from) => from && fears.some(o => {
        const d = p => this.distance(o, { x: p.x, y: p.y, z: p.z ?? 0, size: c.size, spaceSize: c.spaceSize });
        return d(cell) < d(from);
      }) ? 1e6 : 0;

      const slowExtra = cell => Math.max(0, ...slowing.filter(z => this.inZone(z, c, cell) && !(z.groundOnly && Arena.Geometry.aloft({ ...cell, size: c.size }))).map(z => z.slows === true ? 1 : z.slows - 1));

      const fly = R().flySpeed(c) > 0, swim = R().swimSpeed(c) > 0;

      const air = maxCost ?? this.flyLeft(c), ground = R().walkSpeed(c) > 0 ? maxCost ?? this.walkLeft(c) : 0;

      const dragging = this.dragSlows(c);

      const lev = !fly && R().levitation(c);
      const z0 = c.turn?.startZ ?? (c.z || 0);

      const climb = !fly && !lev && R().climbing(c);
      const levitate = lev ? (lev.data.self ? { minZ: Math.max(0, Math.min(c.z || 0, z0 - 20)), maxZ: Math.max(c.z || 0, Math.min(this.grid.maxZ(c.size), z0 + 20)) } : { minZ: c.z || 0, maxZ: c.z || 0 })
        : climb ? { minZ: this.grid.lowestFloor(), maxZ: this.grid.maxZ(c.size), climb: true, noCeiling: climb === "walls" } : null;
      return G().movementMap(this.grid, c, {
        maxCost: fly ? Math.max(ground, air) : ground,
        fly, maxAirCost: levitate ? ground : air, maxZ: this.grid.maxZ(c.size), levitate,
        maxSwimCost: swim ? maxCost ?? this.swimLeft(c) : null,
        blocks: cell => barred.some(z => this.inZone(z, c, cell)) || caged.some(z => !this.inZone(z, c, cell)) || limited(cell) || (!phase && others.some(o => blocker(o) && cov(o, cell))),
        occupied: cell => others.some(o => !this.sharesSpace(c, o) && cov(o, cell)),

        extraCost: (cell, base, from) => base * slowExtra(cell) + (others.some(o => crowds(o) && cov(o, cell)) ? base : 0) + (dragging ? base : 0) + windExtra(cell, base, from) + fearStep(cell, from),

        ignoreDifficult: !!(c.turn?.dashFeet > 0 && c.features.some(f => f.dashIgnoresDifficult)) || c.features.some(f => f.ignoresDifficultTerrain) || R().effectDefs(c).some(x => x.def.ignoresDifficultTerrain),

        passDoor: d => Arena.Objects.opensOnTheWay(this, this.doorOpener(c), d) ? 0 : null,

        waterWalk: R().effectDefs(c).some(x => x.def.waterWalk),

        pitClimb: this.grid.lowestFloor() < 0 ? 10 : 0,
        ...route
      });
    }

    doorOpener(c) {
      const rider = this.riderOf?.(c);
      return rider && !Arena.Objects.handles(c) ? rider : c;
    }

    rollD20(c, mode) {
      let roll = D().d20({ advantage: mode === "advantage", disadvantage: mode === "disadvantage" });
      if (roll.value === 1 && c.features.some(f => f.rerollOnes)) {
        const rolls = roll.rolls.map(v => v === 1 ? D().die(20) : v);
        const value = mode === "advantage" ? Math.max(...rolls) : mode === "disadvantage" ? Math.min(...rolls) : rolls[0];
        this.log(`${c.name}'s Luck rerolls a natural 1.`, { actor: c, detail: `new roll ${rolls.join(", ")}` });
        roll = { value, rolls, mode };
      }
      return roll;
    }

    async rescueRoll(c, info) {
      const tried = new Set();
      for (let i = 0; i < 4 && info.total < info.needed && R().isActive(c); i++) {
        const options = [];
        for (const { owner, effect } of R().hookSources(c)) {
          if (owner.rescueOptions) options.push(...owner.rescueOptions(this, c, info, effect).filter(o => !tried.has(o.id)));
        }

        const hi = c.resources.heroicInspiration;
        if (hi?.left > 0 && !tried.has("heroic") && !options.some(o => o.id === "heroic")) options.push({ id: "heroic", label: "Heroic Inspiration (reroll)", reroll: true, pay: () => hi.left-- });

        if (info.kind === "attack" && info.d20 === 1) options.splice(0, options.length, ...options.filter(o => o.reroll));
        if (!options.length) break;
        const gap = info.needed - info.total;

        const choice = options.find(o => o.auto)?.id || await this.ask(c, {
          title: info.kind === "attack" ? "Missed!" : info.kind === "check" ? "Failed check" : "Failed save",
          text: `${info.label}: ${info.total} against ${info.needed}. Use something to change the result?`,
          options: [...options.map(o => ({ id: o.id, label: o.label, primary: true })), { id: "none", label: "Accept it" }],

          ai: () => (options.find(o => o.succeed || o.reroll || (o.add && D().average(o.add) * 2 - 1 >= gap) || (o.flat && o.flat >= gap)) || { id: "none" }).id
        });
        if (choice === "none") break;
        const opt = options.find(o => o.id === choice);
        tried.add(opt.id);
        opt.pay?.();
        if (opt.succeed) {
          info.total = Math.max(info.total, info.needed);
          this.log(`${c.name} uses ${opt.label}.`, { actor: c, detail: "the roll succeeds instead" });
        } else if (opt.setD20) {
          info.total += opt.setD20 - info.d20;
          info.d20 = opt.setD20;
          this.log(`${c.name} uses ${opt.label}.`, { actor: c, detail: `the roll becomes ${opt.setD20} → ${info.total}` });
        } else if (opt.reroll) {

          const d = opt.keepHigher ? Math.max(D().die(20), info.d20) : D().die(20);
          info.total += d - info.d20 + (opt.rerollBonus || 0);
          info.d20 = d;
          this.log(`${c.name} uses ${opt.label} to reroll.`, { actor: c, detail: `new d20: ${d} → ${info.total}` });
          if (opt.refund && info.total < info.needed) opt.refund();
        } else {
          const r = opt.add ? D().roll(opt.add) : { total: opt.flat, text: String(opt.flat) };
          info.total += r.total;
          this.log(`${c.name} uses ${opt.label}.`, { actor: c, detail: `+${r.text} → ${info.total}` });

          if (opt.refund && info.total < info.needed) { opt.refund(); this.log(`It isn't enough; the use isn't spent.`, { actor: c }); }
        }

        if (opt.after) await opt.after(info);
      }
      return info;
    }

    async run() {
      this.log("The battle begins!", { kind: "round" });

      for (const c of this.combatants) { c._initBonus = 0; c._initNotes = []; }
      for (const c of [...this.combatants]) for (const f of c.features) if (f.beforeInitiative && !c.dead) await f.beforeInitiative(this, c);
      for (const c of this.combatants) {
        if (c.companionOf) continue;

        const statInit = c.template.initiative;
        const ctx = { creature: c, bonus: statInit ?? R().abilityMod(c, "dex"), advantage: false, notes: [statInit !== undefined && statInit !== null ? "stat block" : "Dex"] };
        if (c.template.legendary) c.legendaryLeft = c.template.legendary.uses;
        for (const f of c.features) f.initiativeMods?.(ctx);

        for (const p of c.template.prefight || []) Arena.Spells.byId[p.spell]?.initiativeMods?.(ctx);
        if (c._initBonus) { ctx.bonus += c._initBonus; ctx.notes.push(...(c._initNotes?.length ? c._initNotes : ["bonus"])); }
        if (R().exhaustionLevel(c)) { ctx.bonus -= 2 * R().exhaustionLevel(c); ctx.notes.push("Exhaustion"); }

        if (c.template.halfProf && statInit == null && !c.features.some(f => f.id === "alert")) { ctx.bonus += c.template.halfProf; ctx.notes.push("Jack of All Trades"); }

        if (this.alliesOf(c, true).some(a => a.features.some(f => f.allyInitiativeAdvantage && this.distance(a, c) <= f.allyInitiativeAdvantage))) { ctx.advantage = true; ctx.notes.push("Weapon of Warning"); }
        const r = this.rollD20(c, ctx.advantage ? "advantage" : "normal");
        c.initiative = r.value + ctx.bonus;
        this.log(`${c.name} rolls ${c.initiative} for initiative.`, {
          actor: c, detail: `d20 ${r.rolls.length > 1 ? `[${r.rolls.join(", ")}]` : r.value} ${R().signed(ctx.bonus)} (${ctx.notes.join(", ")})`
        });
      }

      const sortOrder = () => { this.order = this.combatants.filter(c => !c.companionOf).sort((a, b) => b.initiative - a.initiative || b.abilities.dex - a.abilities.dex); };
      sortOrder();

      for (const c of [...this.order]) {
        if (c.dead || !c.features.some(f => f.id === "alert") || R().isIncapacitated(c)) continue;
        const allies = this.order.filter(o => o !== c && !o.dead && !this.hostile(c, o) && !R().isIncapacitated(o) && o.initiative !== c.initiative);
        if (!allies.length) continue;
        const pick = await this.ask(c, {
          title: "Alert", text: `You rolled ${c.initiative} for initiative. Swap it with an ally's?`,
          options: [{ id: "none", label: "Keep my initiative", primary: true }, ...allies.map(o => ({ id: o.id, label: `${o.name} (${o.initiative})` }))],
          ai: () => "none"
        });
        const o = allies.find(x => x.id === pick);
        if (!o) continue;
        [c.initiative, o.initiative] = [o.initiative, c.initiative];
        this.log(`${c.name} swaps initiative with ${o.name} (Alert).`, { actor: c, detail: `${c.name} ${c.initiative}, ${o.name} ${o.initiative}` });
        sortOrder();
      }

      this.extraTurns = this.combatants.filter(c => c.features.some(f => f.extraFirstTurn)).map(c => ({ c, init: c.initiative - 10 }));
      for (const comp of this.combatants.filter(c => c.companionOf)) this.insertAfterOwner(comp);

      await this.setupMounts?.();
      this.changed();

      for (const c of [...this.combatants]) if (!c.dead) await this.runHooks("onBattleStart", c);

      while (!this.over && !this.aborted) {
        this.round++;
        this.log(`Round ${this.round}`, { kind: "round" });

        const order = [...(this.round === 1 && this.extraTurns?.length ? this.withExtraTurns() : this.order)];
        this.roundOrder = order;
        for (this.turnIndex = 0; this.turnIndex < order.length; this.turnIndex++) {
          const c = order[this.turnIndex];
          if (c.dead || c.template.inert) continue;

          if (this.isControlledMount?.(c) || c._steedRound === this.round) continue;

          const ts = this._timeStop;
          if (ts && c.id === ts.casterId && order[this.turnIndex - 1] === c && ts.left > 0) {
            ts.left--;
            if (ts.broken) { if (!ts.left) this.endTimeStop(); continue; }
            this.log(`Time stands still: ${c.name} acts again (${ts.left} more).`, { actor: c });
          }
          await this.takeTurn(c);
          if (this._timeStop && this._timeStop.casterId === c.id && !this._timeStop.left) this.endTimeStop();
          if (this.over || this.aborted) break;
          if (this._timeStop) continue;
          await this.legendaryWindow(c);
          await this.resolveFalls();
          if (this.over || this.aborted) break;
        }
        this.roundOrder = this.order;
      }
    }

    withExtraTurns() {
      const list = [...this.order];
      for (const { c, init } of this.extraTurns) {
        const i = list.findIndex(o => o.initiative < init);
        list.splice(i < 0 ? list.length : i, 0, c);
      }
      return list;
    }

    insertAfterOwner(comp) {
      const owner = this.byId(comp.companionOf);

      if (comp.template.ownInitiative) {
        if (comp.initiative == null) {
          comp.initiative = D().die(20) + R().mod(comp.abilities.dex);
          this.log(`${comp.name} rolls ${comp.initiative} for initiative.`, { actor: comp });
        }
        const at = this.order.findIndex(o => o.initiative < comp.initiative);
        this.order.splice(at >= 0 ? at : this.order.length, 0, comp);
        return;
      }
      comp.initiative = owner?.initiative ?? 0;
      const i = this.order.indexOf(owner);
      this.order.splice(i >= 0 ? i + 1 : this.order.length, 0, comp);
    }

    addCombatant(c, opts = {}) {
      if (opts.companionOf) c.companionOf = opts.companionOf.id;
      c._battle = this;
      this.combatants.push(c);
      if (this.order.length) this.insertAfterOwner(c);
      this.changed();
      return c;
    }

    abort() {
      this.aborted = true;
      this._endPlayerTurn?.();
    }

    async takeTurn(c) {
      await this.startTurn(c);

      const steed = this.controlledMount?.(c);
      if (steed && !steed.turn) await this.startSteedTurn(c, steed);
      await this.resolveFalls();
      this.ui.onTurnStart?.(c);
      this.changed();
      if (c.dead || this.over) { if (!this.aborted) { await this.endTurn(c); await this.endSteedTurn?.(c); } return; }

      if (c.hp <= 0) {

        if (!c.stable) await this.deathSave(c);
        await this.wait(500);
      } else if (R().isIncapacitated(c) && (R().speed(c) <= 0 || c.controller === "ai" || R().effectDefs(c).some(x => x.def.wander))) {

        const wander = R().effectDefs(c).find(x => x.def.wander);
        if (R().speed(c) <= 0) this.log(`${c.name} is incapacitated and can't move: it loses its turn.`, { actor: c });
        else if (wander) await wander.def.wander(this, c, wander.effect);
        else { this.log(`${c.name} is incapacitated: it can move but not act.`, { actor: c }); await Arena.AI.incapacitatedTurn(this, c); }
        await this.wait(500);
      } else if (!R().isIncapacitated(c) && await this.overriddenTurn(c)) {
        await this.wait(400);
      } else if (c.controller === "ai") {
        await this.wait(250);
        await Arena.AI.takeTurn(this, c);
      } else {
        if (R().isIncapacitated(c)) this.log(`${c.name} is incapacitated: it can move but not act.`, { actor: c });

        await new Promise(res => { this._endPlayerTurn = res; this.ui.playerTurn?.(c); });
        this._endPlayerTurn = null;
      }
      if (!this.aborted) { await this.endTurn(c); await this.endSteedTurn?.(c); }
      await this.resolveFalls();
      this.checkVictory();
    }

    async overriddenTurn(c) {
      for (const { owner, effect } of R().hookSources(c)) {
        if (owner.overrideTurn && await owner.overrideTurn(this, c, effect)) return true;
        if (c.dead || this.over) return true;
      }
      return false;
    }

    endPlayerTurn() {
      const c = this.current();
      if (c?.turn) c.turn.ended = true;
      this._endPlayerTurn?.();
    }

    async startTurn(c) {
      await this.flushLater();
      c.reactionAvailable = true;

      c._spareOpportunity = c.features.reduce((n, f) => n + (f.opportunityReactions?.(c) || 0), 0);
      c._actedRound = this.round;
      c.turn = {
        actionsLeft: 1,
        bonusLeft: 1,
        attacksLeft: 0,
        moved: 0,
        dashFeet: 0,
        dashFlat: 0,
        disengaged: false,
        slotSpellCast: false,
        startZ: c.z || 0,
        leveledSpellCast: false,
        quickenedCast: false,
        lightAttackWith: null,
        loadingFired: false,
        attackedEnemy: false,
        forcedSave: false,
        used: {}
      };
      this.expireEffects(c.id, "start");

      for (const [key, min] of Object.entries(c.template.recharge || {})) {
        const r = c.resources[key];
        if (!r || r.left >= r.max) continue;
        const d = D().die(6);
        if (d >= min) { r.left = r.max; this.log(`${c.name}'s ${key.split("-").slice(0, -2).map(w => w[0].toUpperCase() + w.slice(1)).join(" ") || "ability"} recharges.`, { actor: c, detail: `d6: ${d}` }); }
      }
      if (c.template.legendary) c.legendaryLeft = c.template.legendary.uses;

      if (c.companionOf) {
        const owner = this.byId(c.companionOf);
        c.turn.commanded = !!c._commanded || !owner || owner.dead || R().isIncapacitated(owner) || !!c.template.alwaysCommanded;
        c._commanded = false;
        if (c._actionSpent) { c.turn.actionsLeft = 0; c._actionSpent = false; }
      }
      c.turn.visited = [{ x: c.x, y: c.y }];
      await this.runHooks("onTurnStart", c);

      for (const z of this.hostileZones(c)) if (z.startTurn && !c.dead && this.inZone(z, c)) await this.zoneHit(z, c);

      for (const o of [...this.combatants]) {
        if (o === c || o.dead || !R().isActive(o)) continue;
        const hook = this.hostile(o, c) ? "enemyTurnStart" : "allyTurnStart";
        for (const { owner, effect } of R().hookSources(o)) if (owner[hook] && !c.dead) await owner[hook](this, c, o, effect);
      }
    }

    async endTurn(c) {
      await this.flushLater();

      for (const e of [...c.effects]) {
        const se = e.data?.saveEnds;
        if (!se || c.dead || !c.effects.includes(e)) continue;
        const save = await this.savingThrow(c, se.ability, se.dc, { label: Arena.Effects.def(e.key).name, against: e.key, by: this.byId(e.sourceId) || null });
        if (save.success) {
          this.removeEffect(c, e);
          this.log(`${c.name} is no longer ${Arena.Effects.def(e.key).name}.`, { actor: c });
        }
      }

      for (const z of this.hostileZones(c)) if (z.endTurn !== false && this.inZone(z, c)) await this.zoneHit(z, c);
      if (!c.dead) await this.runHooks("onTurnEnd", c);

      for (const o of [...this.combatants]) if (!o.dead) for (const f of o.features) if (f.anyTurnEnd) await f.anyTurnEnd(this, o, c);

      if (!c.dead && !this.over) await this.offerNearby("turnEnded", { creature: c }, [c]);
      this.expireEffects(c.id, "end");
      Arena.Hiding.checkPlainView(this);
      c.turn = null;
      this.changed();
      this.checkVictory();
    }

    expireEffects(id, at) {
      for (const o of this.combatants) {
        const expired = [];
        for (const e of o.effects) {
          if (!e.ends || e.ends.id !== id || e.ends.at !== at) continue;
          if (e.ends.skip > 0) { e.ends.skip--; continue; }
          expired.push(e);
        }
        if (!expired.length) continue;

        o.effects = o.effects.filter(e => !expired.includes(e));
        for (const e of expired) Arena.Effects.def(e.key).onRemove?.(this, o, e);
        for (const e of expired) this.endLinked(o, e);
        this.changed();
      }
    }

    untilEndOfNextTurn(c) {
      return { id: c.id, at: "end", skip: this.current() === c ? 1 : 0 };
    }

    oneMinute(c) {
      return { id: c.id, at: "start", skip: this.current() === c ? 9 : 10 };
    }

    checkVictory() {

      const standing = new Set(this.combatants.filter(c => R().isActive(c) && !c.companionOf && !R().effectDefs(c).some(x => x.def.outOfFight)).map(c => c.team));
      if (standing.size <= 1 && !this.over) {
        this.over = true;
        this.winner = [...standing][0] || null;
        const name = !this.winner ? "Nobody" : Arena.Teams.isHidden(this.winner) ? `${Arena.Teams.name(this.winner)} (a creature on no one's side)` : `The ${Arena.Teams.name(this.winner).toLowerCase()} team`;
        this.log(`${name} wins after ${this.round} round${this.round === 1 ? "" : "s"}.`, { kind: "round" });
        this.ui.onEnd?.(this.winner);
        this._endPlayerTurn?.();
      }
      return this.over;
    }

    canUse(actor, action, opts = {}) {
      const t = actor.turn;
      if (!t) return "Not your turn";
      if (R().isIncapacitated(actor) && !action.movementOnly) return "Incapacitated";

      const offUid = action.itemUid || action.weapon?.itemUid;
      if (offUid && actor._itemOff?.[offUid]) return actor._itemOff[offUid].reason;

      for (const { def, effect } of R().effectDefs(actor)) { const why = def.blocksAction?.(action, effect); if (why) return why; }

      if (t.surgeActions && action.tags?.includes("spell") && this.costOf(actor, action, opts) === "action" && t.magicActionUsed && t.actionsLeft <= t.surgeActions) return "Action Surge's extra action can't be a Magic action";
      if (action.tags?.includes("spell") && R().effectDefs(actor).some(x => x.def.blocksSpells === true || (x.def.blocksSpells === "leveled" && action.level > 0))) return action.level > 0 && !R().effectDefs(actor).some(x => x.def.blocksSpells === true) ? "Only cantrips right now" : "Can't cast spells right now";
      if ((action.tags?.includes("attack") || action.weapon) && R().effectDefs(actor).some(x => x.def.noAttacks)) return "Can't attack right now";
      if (this.needsVoice(action, opts) && this.voiceless(actor)) return R().effectDefs(actor).some(x => x.def.mute) ? "Can't speak right now" : this.silenced(actor) ? "Can't speak in the Silence" : "Your voice can't be heard here";
      if (action.tags?.includes("spell") && this.inAntimagic(actor)) return "No spells inside the Antimagic Field";

      if (this.inAntimagic(actor) && !action.weapon && (action.itemUid || action.tags?.includes("magic"))) return "Magic doesn't work inside the Antimagic Field";
      if (actor.companionOf && !t.commanded && !["dodge", "dash", "disengage", "stand"].includes(action.id) && !action.companionFree) return "Needs a command from its owner";

      if (["action", "attack", "legendary"].includes(this.costOf(actor, action, opts)) && R().effectDefs(actor).some(x => x.def.noActions)) return "Can't take actions in this form";

      if (action.tags?.includes("spell") && !["self", "creature", "multi"].includes(action.target?.type || "none")) {
        if (R().effectDefs(actor).some(x => x.def.selfSpellsOnly)) return "Only spells on yourself right now";
        if (R().pocketOf(actor)) return "Can't reach out of the extradimensional space";
      }

      const only = R().effectDefs(actor).filter(x => x.def.onlyActions);
      if (only.length && this.costOf(actor, action, opts) !== "free" && !only.every(x => x.def.onlyActions.includes(action.id))) return "Can't do that in this form";
      switch (this.costOf(actor, action, opts)) {

        case "action": if (t.tookBonus && R().effectDefs(actor).some(x => x.def.actionOrBonus)) return "Took a Bonus Action: no action this turn";
          if (t.actionsLeft < 1 && !(action.tags?.includes("spell") && !opts.metamagicAsked && (Arena.Metamagic?.canQuicken?.(this, actor, action) || Arena.MindCrystal?.canQuicken(this, actor, action)))) return "No action left"; break;
        case "bonus":
          if (t.bonusLeft < 1) return "No bonus action left";
          if (R().effectDefs(actor).some(x => x.def.noBonusActions)) return "Can't take Bonus Actions right now";

          if (t.tookAction && R().effectDefs(actor).some(x => x.def.actionOrBonus)) return "Took an action: no Bonus Action this turn";
          break;
        case "attack":
          if (t.attacksLeft < 1 && t.actionsLeft < 1) return "No attacks left";
          if (t.attacksLeft < 1 && t.tookBonus && R().effectDefs(actor).some(x => x.def.actionOrBonus)) return "Took a Bonus Action: no action this turn";

          if (t.attacksLeft > 0 && t.attacksLeft - (t.pactOnlyLeft || 0) < 1 && !(action.weapon?.pact || action.pact)) return "Only your pact weapon (Thirsting Blade)";
          break;
        case "reaction": return "Used automatically when triggered";
        case "never": return "Used automatically";
      }
      if (action.level > 0 && t.quickenedCast) return "No level 1+ spell after a Quickened Spell";
      if (action.level > 0) {
        const free = opts.free ?? (action.slotless || !R().lowestSlot(actor, action.level));
        if (free) {
          const r = actor.resources[action.freeResource];
          if (!action.freeResource || !r || r.left < (action.freeCost ?? 1)) return action.freeResource ? (action.freeCost > 1 ? `Needs ${action.freeCost} charges` : "Free use already spent") : "No spell slots left";
        } else {
          if (t.slotSpellCast) return "Already used a spell slot this turn";
          const lvl = opts.slotLevel ?? R().lowestSlot(actor, action.level);
          if (!lvl || !(actor.spellcasting?.slots[lvl]?.left > 0)) return "No spell slots left";
        }
      }
      if (action.resource) {
        const r = actor.resources[action.resource];
        const need = action.resourceCost || 1;

        if ((!r || r.left < need) && !(action.resourceSlot && R().lowestSlot(actor, action.resourceSlot))) return action.resourceSlot ? `No uses or level ${action.resourceSlot}+ spell slots left` : "No uses left";
      }
      if (opts.metamagic?.length) {
        const cost = Math.max(0, (Arena.Metamagic?.cost(opts.metamagic, opts.slotLevel || action.level) || 0) - (opts.metamagicDiscount || 0));
        if ((actor.resources.sorceryPoints?.left || 0) < cost) return "Not enough sorcery points";
      }
      return action.usable ? action.usable(this, actor, opts) : true;
    }

    async perform(actor, action, sel = {}) {
      let ok = this.canUse(actor, action, sel);
      if (ok !== true) { this.log(`${actor.name} can't use ${action.name}: ${ok}.`, { actor }); return false; }

      if (action.tags?.includes("spell") && !sel.metamagicAsked && Arena.Metamagic?.choose) {
        await Arena.Metamagic.choose(this, actor, action, sel);

        if (Arena.MindCrystal) await Arena.MindCrystal.choose(this, actor, action, sel);
        sel.metamagicAsked = true;
        ok = this.canUse(actor, action, sel);
        if (ok !== true) { this.log(`${actor.name} can't use ${action.name}: ${ok}.`, { actor }); return false; }
      }
      this.busy = true;

      const prevBack = this._backable, snap = this.snapshotCost(actor), logMark = this.entries.length;
      this._backable = prevBack ? null : { actor, dice: D().rolled(), print: this.fingerprint() };
      try {
        const t = actor.turn;
        const cost = this.costOf(actor, action, sel);
        sel.paidCost = cost;

        t.lastRun = { feet: t.runUp || 0, path: (t.visited || []).slice(t.runFrom || 0) };
        if (action.id !== "long-jump") { t.runUp = 0; t.runFrom = Math.max(0, (t.visited?.length || 1) - 1); }

        if (cost === "action") { t.actionsLeft--; t.tookAction = true; }
        if (cost === "bonus") { t.bonusLeft--; t.tookBonus = true; }
        if (cost === "attack" && action.tags?.includes("spell")) t.used.cantripAttack = true;
        if (cost === "attack") {
          if (t.attacksLeft > 0) { t.attacksLeft--; if (t.pactOnlyLeft > 0 && (action.weapon?.pact || action.pact)) t.pactOnlyLeft--; }
          else {
            t.actionsLeft--; t.loadingFired = false; t.attackActionUsed = true; t.tookAction = true;

            const pact = (action.weapon?.pact || action.pact) ? (actor.template?.pactAttacks || 0) : 0;
            t.attacksLeft = Math.max(actor.attacksPerAction - 1, pact - 1);
            t.pactOnlyLeft = t.attacksLeft - (actor.attacksPerAction - 1);

            if (R().effectDefs(actor).some(x => x.def.oneAttack)) { t.attacksLeft = 0; t.pactOnlyLeft = 0; }
            t.attackTotal = t.attacksLeft + 1;
          }
        }
        if (action.level > 0) {
          sel.free = sel.free ?? (action.slotless || !R().lowestSlot(actor, action.level));
          if (sel.free) {
            actor.resources[action.freeResource].left -= action.freeCost ?? 1;
            sel.slotLevel = action.castLevel || action.level;
          } else {
            sel.slotLevel = sel.slotLevel ?? R().lowestSlot(actor, action.level);
            actor.spellcasting.slots[sel.slotLevel].left--;
            t.slotSpellCast = true;
          }
        }
        if (action.resource) {
          const r = actor.resources[action.resource], need = action.resourceCost || 1;
          if (action.resourceSlot && !(r?.left >= need)) {
            const l = R().lowestSlot(actor, action.resourceSlot);
            actor.spellcasting.slots[l].left--;
            this.log(`${actor.name} expends a level ${l} spell slot to use ${action.name} again.`, { actor });
          } else r.left -= need;
        }
        if (action.level > 0 && action.tags?.includes("spell")) t.leveledSpellCast = true;
        if (sel.metamagic?.includes("quickened")) t.quickenedCast = true;
        if (sel.metamagic?.includes("crystal")) Arena.MindCrystal.spend(this, actor, sel);
        else if (sel.metamagic?.length) {
          actor.resources.sorceryPoints.left -= Math.max(0, Arena.Metamagic.cost(sel.metamagic, sel.slotLevel || action.level) - (sel.metamagicDiscount || 0));
          this.log(`${actor.name} shapes the spell: ${sel.metamagic.map(m => Arena.Metamagic.name(m)).join(", ")}.`, { actor });
        }
        sel.targets = sel.targets || [];

        if (cost === "action" && action.tags?.includes("spell")) t.magicActionUsed = true;

        if (["action", "bonus", "attack", "reaction"].includes(cost)) for (const e of [...actor.effects]) if (Arena.Effects.def(e.key).endsOnActing) this.removeEffect(actor, e);

        if (action.tags?.includes("spell")) for (const e of [...actor.effects]) if (Arena.Effects.def(e.key).endsOnAttack) this.removeEffect(actor, e);

        if (action.tags?.includes("spell") && Arena.Hiding.isHidden(actor) && !action.castWith?.noComponents && !sel.metamagic?.includes("subtle") &&
          (Arena.SpellMeta?.[action.id]?.c ?? "V").includes("V") && !(actor.features.some(f => f.sneakyCasting) && Arena.Hiding.behindCover(this, actor)))
          Arena.Hiding.reveal(this, actor, "cast a spell aloud");

        const stopped = await this.counterCheck(actor, action, sel);
        if (stopped) {
          if (stopped === true && action.level > 0 && !sel.free && actor.spellcasting?.slots[sel.slotLevel]) { actor.spellcasting.slots[sel.slotLevel].left++; t.slotSpellCast = false; }
          this.log(`${actor.name}'s ${action.name} dissipates.`, { actor });
          return true;
        }

        const deliverer = Arena.Actions.touchDeliverer(this, actor, action, sel.targets);
        if (deliverer) {
          deliverer.reactionAvailable = false;
          actor._touchFrom = deliverer;
          this.log(`${deliverer.name} delivers the touch.`, { actor: deliverer });
        }

        if (this.isDamagingSpell(actor, action, sel) && sel.targets.length) {
          const lost = new Set();
          for (const tg of new Set(sel.targets)) if (!(await this.wardHolds(actor, tg, { spell: action }))) lost.add(tg);
          if (lost.size) {
            for (const tg of lost) this.log(`${actor.name}'s ${action.name} at ${tg.name} is lost.`, { actor });
            sel.targets = sel.targets.filter(tg => !lost.has(tg));
            if (!sel.targets.length) return true;
          }
        }
        actor._distant = sel.metamagic?.includes("distant") ? (sel.metamagic.includes("crystal") ? "crystal" : true) : false;
        const wasDisengaged = !!t?.disengaged;
        const spellCtx = action.tags?.includes("spell") ? this.beginSpell(actor, action, sel.slotLevel) : null;

        if (spellCtx) spellCtx.soleTarget = action.target?.type === "creature" && !action.area && sel.targets?.length === 1 ? sel.targets[0].id : null;

        try { await (sel.door ? Arena.Objects.strike(this, actor, action, sel.door, sel) : action.run(this, actor, sel)); } finally { actor._distant = false; actor._touchFrom = null; if (spellCtx) this.endSpell(); }

        if (sel.metamagic?.includes("extended") && !sel.metamagic.includes("crystal") && actor.concentration && actor.concentration.spell?.id === action.id) actor.concentration.extended = true;
        if (action.tags?.includes("spell")) await this.runHooks("afterCastSpell", actor, action, sel);

        if (!wasDisengaged && actor.turn?.disengaged && !actor.turn.quietDisengage && !this.over && R().isActive(actor))
          await this.offerNearby("disengaged", { creature: actor }, [actor]);
        await Arena.Objects?.resolveCollapses?.(this);
        await this.resolveFalls();
        await this.flushLater();
      } catch (err) {
        if (!(err instanceof BackOut)) throw err;

        this.restoreCost(actor, snap);
        this.entries.length = logMark;
        this.ui.onLogReset?.(this.entries);
        return false;
      } finally {
        this._backable = prevBack;
        this.busy = false;
        this.changed();
        this.checkVictory();
      }
      return true;
    }

    staysAloft(c) {
      if (!Arena.Geometry.aloft(c)) return true;
      if (R().levitation(c)) return true;
      if (R().effectDefs(c).some(x => x.def.aloft)) return true;
      if (R().climbing(c) && this.clingsAt(c, c, R().climbing(c) === "walls")) return true;

      if (c._clingAt === `${c.x},${c.y},${c.z}` && !R().hasEffect(c, "prone") && !R().isIncapacitated(c) && this.clingsAt(c, c, true, true)) return true;
      if (!R().canFly(c)) return false;
      if (R().canHover(c)) return true;
      return !(R().hasEffect(c, "prone") || R().isIncapacitated(c) || R().flySpeed(c) === 0);
    }

    clingsAt(c, pos = c, wallsOnly = false, edge = false) {
      const z = pos.z ?? c.z ?? 0, g = this.grid;
      if (!wallsOnly && g.ceiling != null && z >= g.maxZ(c.size) - 5) return true;

      for (let y = pos.y - 1; y <= pos.y + c.size; y++) for (let x = pos.x - 1; x <= pos.x + c.size; x++) if (g.inBounds(x, y) && (g.isWall(x, y) || g.groundAt(x, y) > z || edge && g.groundAt(x, y) >= z && !g.isPit(x, y))) return true;
      return false;
    }

    checkFalls() {
      if (this._checkingFalls) return;
      this._checkingFalls = true;
      try {
        for (const c of this.combatants) {

          if (this.grid.heights && !c.dead && (c.z || 0) < this.grid.standZ(c.x, c.y, c.size) && c.x >= 0) c.z = this.grid.standZ(c.x, c.y, c.size);
          if (!Arena.Geometry.aloft(c) || this.staysAloft(c)) continue;
          const ground = this.grid.standZ(c.x, c.y, c.size);
          const feet = c.z - ground;
          c.z = ground;
          if (c.dead && !Arena.Bodies.isBody(c)) continue;
          if (this.fullyOverPit(c)) { if (c.dead) c.lost = true; else this.fallIntoPit(c); continue; }
          if (c.dead) continue;
          if (!this.canStandAt(c, c.x, c.y, 0)) { const spot = this.nearestFreeSquare(c); if (spot) { c.x = spot.x; c.y = spot.y; c.z = this.grid.standZ(spot.x, spot.y, c.size); } }
          c._fallCount = (c._fallCount || 0) + 1;
          (this._falls = this._falls || []).push({ c, feet });
        }
      } finally { this._checkingFalls = false; }
    }

    nearestFreeSquare(c) {
      for (let r = 1; r < Math.max(this.grid.width, this.grid.height); r++) {

        for (const p of G().ring(c.x, c.y, r)) if (this.canStandAt(c, p.x, p.y, 0) && !G().footprint(p.x, p.y, c.size).some(k => this.grid.isPit(k.x, k.y))) return p;
      }
      return null;
    }

    async resolveFalls() {
      while (this._falls?.length) {
        const { c, feet } = this._falls.shift();
        const dice = Math.min(20, Math.floor(feet / 10));
        this.log(`${c.name} falls ${feet} ft${dice ? "" : " and lands safely"}.`, { actor: c });
        if (!dice || c.dead) { this.changed(); continue; }

        await this.offerNearby("creatureFalls", { creature: c, feet, falling: [c, ...this._falls.map(f => f.c)] });

        if (R().hookSources(c).some(({ owner }) => owner.safeFall)) { this.log(`${c.name} drifts down and lands unharmed.`, { actor: c }); this.changed(); continue; }

        let halved = false;
        if (R().canReact(c) && G().footprint(c.x, c.y, c.size).some(q => this.grid.isWater(q.x, q.y))) {
          const choice = await this.ask(c, {
            title: "Falling into water",
            text: `${c.name} is falling ${feet} ft into water. Use your Reaction to hit the surface head or feet first (DC 15 Strength (Athletics) or Dexterity (Acrobatics) check: half damage on a success)?`,
            options: [{ id: "yes", label: "Try it", primary: true }, { id: "no", label: "Don't" }],
            ai: () => "yes"
          });
          if (choice === "yes") {
            c.reactionAvailable = false;
            const how = this.bestCheck(c, [{ ability: "str", skill: "athletics" }, { ability: "dex", skill: "acrobatics" }]);
            halved = (await this.abilityCheck(c, how.ability, 15, { skill: how.skill, label: "Dive into the water" })).success;
          }
        }
        const r = D().roll(`${dice}d6`);
        const total = halved ? Math.floor(r.total / 2) : r.total;
        const dealt = await this.dealDamage(c, total, "bludgeoning", { source: { name: "Falling" }, detail: `Falling ${feet} ft: ${r.text}${halved ? " → halved (into water)" : ""}` });
        if (dealt > 0 && !c.dead && !R().hasEffect(c, "prone")) this.addEffect(c, "prone", { source: c });
      }
    }

    grappledBy(c) {
      return this.combatants.filter(t => t !== c && !t.dead && t.effects.some(e => e.key === "grappled" && e.sourceId === c.id) && this.distance(c, t) <= this.reachOf(c));
    }

    dragSlows(c) {
      const rank = R().sizeRank;

      const fast = c.features.some(f => f.fastWrestler);
      return this.grappledBy(c).some(t => !(rank(t) === 0 || rank(t) <= rank(c) - 2 || (fast && rank(t) <= rank(c))));
    }

    async dragAlong(c, before, dragged) {
      for (const t of dragged) {
        if (t.dead || !t.effects.some(e => e.key === "grappled" && e.sourceId === c.id)) continue;
        if (this.distance(c, t) <= this.reachOf(c)) continue;
        const z = t.z || 0;
        const near = p => this.distance(c, { x: p.x, y: p.y, z, size: t.size }) <= this.reachOf(c) && this.canStandAt(t, p.x, p.y, z);
        const ring = [1, 2].flatMap(r => G().ring(c.x, c.y, r)).filter(near)
          .sort((a, b) => this.distance(a, t) - this.distance(b, t));
        const spot = near(before) ? before : ring[0];
        if (!spot) {
          const e = t.effects.find(e => e.key === "grappled" && e.sourceId === c.id);
          this.removeEffect(t, e);
          this.log(`${c.name} can't drag ${t.name} along: the grapple ends.`, { actor: c });
          continue;
        }
        const from = { x: t.x, y: t.y, z: t.z, size: t.size };
        t.x = spot.x; t.y = spot.y;
        this.changed();
        await this.afterStep(t, from);
      }
    }

    checkGrapples() {
      for (const t of this.combatants) {
        for (const e of t.effects.filter(e => e.key === "grappled" && e.sourceId)) {
          const g = this.byId(e.sourceId);
          if (!g) continue;
          const why = g.dead || !R().isActive(g) || R().isIncapacitated(g) ? `${g.name} can't hold on` : !t.dead && this.distance(g, t) > this.reachOf(g) ? "out of reach" : null;
          if (why) { this.removeEffect(t, e); this.log(`${t.name} is no longer grappled (${why}).`, { actor: t }); }
        }
      }
    }

    reachOf(c) {
      return Math.max(5 + R().reachBonus(c), ...this.actionsOf(c).filter(a => a.tags?.includes("melee") && a.weapon).map(a => a.reachFor ? a.reachFor(this, c) : (a.weapon.reach || 5) + R().reachBonus(c)));
    }

    resize(c, size) {
      if (size === c.size) return true;
      const old = { x: c.x, y: c.y, size: c.size };
      const fits = (x, y) => G().footprint(x, y, size).every(cell => this.grid.inBounds(cell.x, cell.y) && this.grid.canHold(cell.x, cell.y, c.z || 0) &&
        !this.combatants.some(o => o !== c && !o.dead && !this.sharesSpace(c, o) && this.covers(o, cell.x, cell.y)));

      const spots = G().isHex() ? [0, 1, 2].flatMap(r => G().ring(old.x, old.y, r))
        : [[0, 0], [-1, 0], [0, -1], [-1, -1], [-2, 0], [0, -2], [-2, -2], [-2, -1], [-1, -2]].map(([dx, dy]) => ({ x: old.x + dx, y: old.y + dy }));
      for (const p of spots) {
        if (size < c.size && (p.x !== old.x || p.y !== old.y)) break;
        if (fits(p.x, p.y)) { c.x = p.x; c.y = p.y; c.size = size; this.changed(); return true; }
      }
      return false;
    }

    async moveAlong(c, path) {
      if (!path?.length) return;
      this.busy = true;
      try {
        let spent = 0;
        const fell0 = c._fallCount || 0;
        const dragged = this.grappledBy(c);
        for (const step of path) {
          const cost = step.cost - spent;
          if (cost > this.movementLeft(c) || !R().isActive(c) || this.aborted) break;

          if (this.grid.doors?.size) {
            const shut = G().footprint(step.x, step.y, c.size).map(k => this.grid.doorAt(k.x, k.y)).filter(d => d && !d.open);
            if (shut.some(d => !Arena.Objects.openOnTheWay(this, this.doorOpener(c), d))) break;
          }

          {
            const next = { x: step.x, y: step.y, z: step.z ?? c.z, size: c.size };
            for (const e of this.opportunityProvokers(c, next)) {
              await this.offerOpportunityAttack(e, c);
              await this.resolveFalls();
              if (!R().isActive(c) || this.over || (c._fallCount || 0) !== fell0) return;
            }

            const casters = this.alliesOf(c).filter(a => a !== c && !c.turn.disengaged && a.features.some(f => f.warCaster) &&
              R().isActive(a) && R().canReact(a) && this.distance(a, c) <= this.reachOf(a) && this.distance(a, next) > this.reachOf(a) &&
              Arena.Vision.canSee(this, a, c) && this.warCasterSpells(a, c).length);
            for (const a of casters) {
              await this.offerOpportunityAttack(a, c);
              await this.resolveFalls();
              if (!R().isActive(c) || this.over || (c._fallCount || 0) !== fell0) return;
            }
          }

          const before = { x: c.x, y: c.y, z: c.z, size: c.size };
          c.x = step.x; c.y = step.y; c.z = step.z ?? c.z;

          if (this.grid.lowestFloor() < 0 && !R().canFly(c) && !c._jumping && Arena.Geometry.aloft(c) && G().footprint(c.x, c.y, c.size).every(k => this.grid.pitDepth(k.x, k.y) > 0)) c._clingAt = `${c.x},${c.y},${c.z}`; else c._clingAt = null;
          Arena.Swallow?.sync(this, c);
          c.turn.moved += cost;

          if (!c._jumping) c.turn.runUp = Arena.Geometry.aloft(c) ? 0 : (c.turn.runUp || 0) + cost;
          if (Arena.Geometry.aloft(c)) c.turn.runFrom = c.turn.visited?.length || 0;
          c.turn.visited?.push({ x: c.x, y: c.y, z: c.z });
          spent = step.cost;
          this.changed();

          const rider = this.riderOf?.(c);
          if (rider && R().isActive(rider)) await this.afterStep(rider, { ...before, size: rider.size, spaceSize: c.size });
          if (dragged.length) await this.dragAlong(c, before, dragged);

          for (const e of this.enemiesOf(c)) {
            for (const f of e.features) {
              if (!f.onEnemyEntersReach || !R().canReact(e) || !R().isActive(c)) continue;
              await f.onEnemyEntersReach(this, e, c, before);
            }
          }
          if (!R().isActive(c) || this.over) return;

          if (c.x !== step.x || c.y !== step.y) break;
          await this.afterStep(c, before);
          await this.resolveFalls();
          if (!R().isActive(c) || this.over || (c._fallCount || 0) !== fell0) return;
          await this.wait(140);
        }
        await this.afterMove(c);
      } finally {
        this.busy = false;
        this.changed();
      }
    }

    carapaceRoll(target) {
      const uid = this.spellContext?.()?.uid ?? `${this.round}:${this.turnIndex}`;
      if (target._carapace?.uid !== uid) target._carapace = { uid, d: D().die(6) };
      return target._carapace.d;
    }

    spareOpportunity(c) {
      return c._spareOpportunity > 0 && !R().isIncapacitated(c) && !c._timeFrozen && !R().effectDefs(c).some(x => x.def.noReactions);
    }

    opportunityProvokers(c, next) {
      if (c.features.some(f => f.noOpportunityAttacks) || c._noOpportunityMove) return [];
      return this.enemiesOf(c).filter(e =>
        !(c.turn?.disengaged && (this.actingNow ? this.actingNow(c) : this.current() === c)) &&
        R().isActive(e) && (R().canReact(e) || this.spareOpportunity(e)) && !R().effectDefs(e).some(x => x.def.noOpportunityAttacks) && !e._insideOf && !c._insideOf &&
        this.distance(e, c) <= this.reachOf(e) && this.distance(e, next) > this.reachOf(e) &&
        Arena.Vision.canSee(this, e, c));
    }

    async afterMove(c) {
      Arena.Hiding.checkPlainView(this);
      await Arena.Ready?.afterMove(this, c);
      this.checkGrapples();
      this.leftZones(c);
      for (const z of this.zones.filter(z => z.retrace && z.ownerId === c.id)) z.retrace(this, z, c);
      if (!R().isActive(c)) return;

      for (const { owner, effect } of R().hookSources(c)) if (owner.onMoved) await owner.onMoved(this, c, effect);
      for (const o of this.alliesOf(c, true)) {
        if (!R().isActive(o)) continue;
        for (const f of o.features) if (f.allyMoved) await f.allyMoved(this, c, o);
      }

      for (const o of this.combatants) for (const f of o.features) if (f.anyoneMoved) await f.anyoneMoved(this, c, o);
    }

    async pickSquare(c, prompt) {
      if (c.controller === "ai" || !this.ui.pickSquare) return prompt.ai ? prompt.ai() : null;
      return this.ui.pickSquare(c, { optional: true, ...prompt });
    }

    async reactionMove(c, feet, o = {}) {
      if (!R().isActive(c) || feet < 5 || (R().speed(c) === 0 && !(R().flySpeed(c) > 0))) return false;
      const map = this.movementMapFor(c, feet);

      const straightPath = (x, y) => {
        const i = o.line.findIndex(q => q.x === x && q.y === y);
        if (i < 0) return null;
        let cost = 0;
        const path = [];
        for (const q of o.line.slice(0, i + 1)) {
          if (!map.pathTo(q.x, q.y, c.z)) return null;
          const wet = !R().swimSpeed(c) && !R().flySpeed(c) && !R().effectDefs(c).some(x => x.def.waterWalk);
          cost += !c.z && G().footprint(q.x, q.y, c.size).some(f => this.grid.isDifficult(f.x, f.y) || (wet && this.grid.isWater(f.x, f.y))) ? 10 : 5;
          if (cost > feet) return null;
          path.push({ x: q.x, y: q.y, z: c.z });
        }
        return path;
      };

      const valid = (x, y) => (x === c.x && y === c.y) ? "That's where you are" : !map.canStop(x, y) ? "Can't get there" : o.line && !straightPath(x, y) ? "Not in a straight line" : o.check ? o.check(x, y) : true;
      const p = await this.pickSquare(c, {
        title: o.title || "Move", text: o.text || `Move up to ${feet} ft.`, path: map,
        valid, ai: () => (o.ai ? o.ai(map, (x, y) => valid(x, y) === true) : null)
      });
      if (!p) return false;
      const path = o.line ? straightPath(p.x, p.y) : map.pathTo(p.x, p.y, p.z ?? c.z);
      if (!path?.length) return false;
      this.log(`${c.name} moves${o.title ? ` (${o.title})` : ""}${o.noOpportunity === false ? "" : ", without provoking Opportunity Attacks"}.`, { actor: c });
      const wasBusy = this.busy;
      this.busy = true;
      try {
        for (const step of path) {
          if (!R().isActive(c) || this.aborted) break;
          if (o.noOpportunity === false) {
            const next = { x: step.x, y: step.y, z: step.z, size: c.size };
            for (const e of this.opportunityProvokers(c, next)) {
              await this.offerOpportunityAttack(e, c);
              await this.resolveFalls();
              if (!R().isActive(c)) return true;
            }
          }
          const before = { x: c.x, y: c.y, z: c.z, size: c.size };
          c.x = step.x; c.y = step.y; c.z = step.z;
          this.changed();
          await this.afterStep(c, before);
          await this.resolveFalls();
          await this.wait(120);
        }
        await this.afterMove(c);
      } finally { this.busy = wasBusy; this.changed(); }
      return true;
    }

    squareAwayFromEnemies(c, map) { return this.bestSquare(c, map, p => Math.min(99, ...this.enemiesOf(c).filter(R().isActive).map(e => this.distance(p, e)))); }
    squareNearEnemies(c, map) { return this.bestSquare(c, map, p => -Math.min(99, ...this.enemiesOf(c).filter(R().isActive).map(e => this.distance(p, e)))); }
    bestSquare(c, map, score) {
      let best = null;
      for (const { x, y, z } of map.spaces()) {
        if (!map.canStop(x, y, z)) continue;
        const v = score({ x, y, z, size: c.size });
        if (!best || v > best.v) best = { x, y, z, v };
      }
      return best && (best.x !== c.x || best.y !== c.y || best.z !== c.z) ? { x: best.x, y: best.y, z: best.z } : null;
    }

    async afterStep(mover, before) {

      for (const e of [...mover.effects]) if (Arena.Effects.def(e.key).endsOnMove) this.removeEffect(mover, e);
      for (const z of [...this.zones]) {
        const owner = this.byId(z.ownerId);

        if (z.perStep && !mover._teleporting && !mover._jumping && R().isActive(mover) && this.inZone(z, mover)) await z.perStep(this, mover, z);

        if (z.ownerStep && owner === mover && this.zones.includes(z)) { await z.ownerStep(this, z, before); if (!this.zones.includes(z)) continue; }
        if ((!owner && !z.affectsAll) || z.enter === false) continue;
        if (z.affectsAll) {
          if (this.inZone(z, mover) && !this.inZone(z, mover, before)) await this.zoneHit(z, mover);
        } else if (z.follow && owner === mover) {

          for (const e of this.enemiesOf(mover)) {
            if (this.inZone(z, e) && this.distance(before, e) > z.radius) await this.zoneHit(z, e);
          }
        } else if (this.hostile(owner, mover) && this.inZone(z, mover) && !this.inZone(z, mover, before)) {
          await this.zoneHit(z, mover);
        }
      }
    }

    async teleport(c, x, y, z = R().canFly(c) || R().levitation(c) || R().climbing(c) ? Math.min(c.z || 0, this.grid.maxZ(c.size)) : 0) {

      const bound = R().effectDefs(c).find(x => x.def.noTeleport);
      if (bound) { this.log(`${c.name} can't teleport (${bound.def.name}).`, { actor: c }); return false; }

      const dest = { x, y, z };
      const ward = this.zones.find(zn => zn.noTeleportAcross && this.inZone(zn, c) !== this.inZone(zn, c, dest));
      if (ward) { this.log(`${c.name} can't teleport across the ${ward.name}.`, { actor: c }); return false; }

      const ward2 = this.zones.find(zn => zn.teleportInSave && zn.blocksEntry?.(c) && !this.inZone(zn, c) && this.inZone(zn, c, dest));
      if (ward2) {
        const s = await this.savingThrow(c, ward2.teleportInSave.ability, ward2.teleportInSave.dc, { label: ward2.name, by: this.byId(ward2.ownerId) || null });
        if (!s.success) { this.log(`${c.name} fails to teleport into the ${ward2.name}: the magic is wasted.`, { actor: c }); return false; }
      }
      const cage = this.zones.find(zn => zn.teleportOutSave && zn.blocksExit?.(c) && this.inZone(zn, c) && !this.inZone(zn, c, dest));
      if (cage) {
        const s = await this.savingThrow(c, cage.teleportOutSave.ability, cage.teleportOutSave.dc, { label: cage.name, by: this.byId(cage.ownerId) || null });
        if (!s.success) { this.log(`${c.name} fails to teleport out of the ${cage.name}: the magic is wasted.`, { actor: c }); return false; }
      }
      const before = { x: c.x, y: c.y, z: c.z, size: c.size };
      c._teleportedFrom = before;
      c.x = x; c.y = y; c.z = z;
      Arena.Swallow?.sync(this, c);
      this.log(`${c.name} teleports.`, { actor: c, detail: `(${before.x},${before.y}) → (${x},${y})` });
      this.changed();
      c._teleporting = true;
      try { await this.afterStep(c, before); } finally { c._teleporting = false; }
      await this.afterMove(c);
    }

    canStandAt(c, x, y, z = c.z && (R().canFly(c) || R().levitation(c) || R().climbing(c)) ? c.z : 0, { pitOk = false } = {}) {
      const h = G().heightFt(c);

      if (this.grid.heights && !z) { if (!this.grid.isLevel(x, y, c.size)) return false; z = this.grid.standZ(x, y, c.size); }
      return G().footprint(x, y, c.size).every(cell =>
        this.grid.inBounds(cell.x, cell.y) && (this.grid.canHold(cell.x, cell.y, z) || pitOk && this.grid.isPit(cell.x, cell.y)) &&
        !this.combatants.some(o => o !== c && !o.dead && !this.sharesSpace(c, o) && this.occupies(o, { x: cell.x, y: cell.y, z, h })));
    }

    sharesSpace(a, b) {

      if (a._insideOf || b._insideOf) return true;

      if ((a.mountedOn && a.mountedOn === b.id) || (b.mountedOn && b.mountedOn === a.id)) return true;

      const shares = c => c.features?.some(f => f.sharesSpace) || (c.effects && R().effectDefs(c).some(x => x.def.sharesSpace));
      return !!(shares(a) || shares(b));
    }

    warCasterSpells(reactor, mover) {
      if (!reactor.features.some(f => f.warCaster)) return [];
      if (reactor._warCasterOff && !this.hostile(reactor, mover)) return [];
      if (R().effectDefs(reactor).some(x => x.def.blocksSpells)) return [];
      return this.actionsOf(reactor).filter(a => a.tags?.includes("spell") && a.cost === "action" && ["creature", "multi"].includes(a.target?.type) &&
        a.target.who !== "self" && (a.level > 0 ? this.canAffordReaction(reactor, { level: a.level, slotless: a.slotless, freeResource: a.freeResource }) : true) &&
        Arena.Actions.isValidTarget(this, reactor, a, mover) === true);
    }

    async offerOpportunityAttack(reactor, mover) {
      const enemy = this.hostile(reactor, mover);

      const melee = enemy ? this.actionsOf(reactor).filter(a => a.tags?.includes("melee") && a.cost === "attack" && a.weapon) : [];
      const spells = this.warCasterSpells(reactor, mover);
      if (!melee.length && !spells.length) return;
      const wc = reactor.features.find(f => f.warCaster)?.name || "Reactive Spell";
      const est = a => a.estimate ? a.estimate(this, reactor, { targets: [mover] }) || 0 : 0;
      const best = melee.length ? melee.reduce((a, b) => (est(a) >= est(b) ? a : b)) : null;
      const bestSpell = spells.length ? spells.reduce((a, b) => (est(a) >= est(b) ? a : b)) : null;
      const options = [
        ...(best ? [{ id: "yes", label: `Attack (${best.name})`, primary: true }] : []),
        ...spells.map(s => ({ id: `spell:${s.id}`, label: `${wc}: cast ${s.name}${s.level > 0 ? ` (level ${s.level}+ slot)` : ""}`, primary: !best && s === bestSpell })),
        { id: "no", label: enemy ? "Let it go" : "Don't" },
        ...(enemy ? [] : [{ id: "off", label: "Don't ask again this fight" }])
      ];
      const choice = await this.ask(reactor, {
        title: enemy ? "Opportunity attack" : wc,
        text: enemy ? `${mover.name} is leaving your reach. ${spells.length ? `Attack, or cast a spell at it (${wc})?` : `Attack with ${best.name}?`}`
          : `${mover.name} (an ally) is leaving your reach. Cast a spell on it with your Reaction (${wc})?`,
        options,

        ai: () => !enemy ? "no" : bestSpell && (!best || est(bestSpell) > est(best) * 1.2) ? `spell:${bestSpell.id}` : best ? "yes" : "no"
      });
      if (choice === "off") { reactor._warCasterOff = true; return; }
      if (choice?.startsWith?.("spell:")) {
        const spell = spells.find(s => `spell:${s.id}` === choice);
        if (!spell) return;
        this.log(`${reactor.name} casts ${spell.name} as ${mover.name} leaves (${wc}).`, { actor: reactor });
        await this.castReactionSpell(reactor, spell, { targets: [mover], opportunity: true });
        if (enemy) await this.runHooks("afterOpportunityAttack", reactor, mover);
        this.changed();
        this.checkVictory();
        return;
      }
      if (choice !== "yes" || !best) return;
      if (this.spareOpportunity(reactor)) reactor._spareOpportunity--; else reactor.reactionAvailable = false;
      this.log(`${reactor.name} makes an opportunity attack!`, { actor: reactor });
      await best.run(this, reactor, { targets: [mover], opportunity: true, opportunityAttack: true });
      await this.runHooks("afterOpportunityAttack", reactor, mover);
      this.changed();
      this.checkVictory();
    }

    async castReactionSpell(c, action, sel) {
      c.reactionAvailable = false;
      if (action.level > 0) {
        const slot = action.slotless ? null : R().lowestSlot(c, action.level);
        if (slot) { c.spellcasting.slots[slot].left--; sel.slotLevel = slot; }
        else if (action.freeResource && c.resources[action.freeResource]?.left >= (action.freeCost ?? 1)) { c.resources[action.freeResource].left -= action.freeCost ?? 1; sel.free = true; sel.slotLevel = action.castLevel || action.level; }
        else return false;
      }
      if (Arena.Hiding.isHidden(c) && !action.castWith?.noComponents && (Arena.SpellMeta?.[action.id]?.c ?? "V").includes("V") &&
        !(c.features.some(f => f.sneakyCasting) && Arena.Hiding.behindCover(this, c))) Arena.Hiding.reveal(this, c, "cast a spell aloud");
      if (await this.counterCheck(c, action, sel)) {
        if (action.level > 0 && !sel.free && c.spellcasting?.slots[sel.slotLevel]) c.spellcasting.slots[sel.slotLevel].left++;
        this.log(`${c.name}'s ${action.name} dissipates.`, { actor: c });
        return true;
      }
      this.beginSpell(c, action, sel.slotLevel);
      try { await action.run(this, c, sel); } finally { this.endSpell(); }
      await this.runHooks("afterCastSpell", c, action, sel);
      await this.resolveFalls();
      return true;
    }

    async ask(c, prompt) {
      if (c.controller === "ai" || !this.ui.ask) return prompt.ai ? prompt.ai() : prompt.options[0].id;

      const back = this._backable;
      const canBack = !!back && back.actor === c && back.dice === D().rolled() && back.print === this.fingerprint();
      const pick = await this.ui.ask(c, canBack ? { ...prompt, canBack: true } : prompt);
      if (pick === Battle.BACK && canBack) throw new BackOut();
      return pick;
    }

    fingerprint() {
      return JSON.stringify([this.combatants.map(c => [c.id, c.hp, c.tempHp, c.x, c.y, c.z || 0, c.size, c.dead || false, c.effects.map(e => e.key), c.concentration?.name || null, c.reactionAvailable]), this.zones.length]);
    }

    snapshotCost(c) {
      const t = c.turn;
      return {
        turn: t ? { ...t, used: { ...(t.used || {}) } } : null,
        slots: c.spellcasting ? Object.fromEntries(Object.entries(c.spellcasting.slots).map(([l, s]) => [l, s.left])) : null,
        resources: Object.fromEntries(Object.entries(c.resources || {}).map(([k, r]) => [k, r.left]))
      };
    }
    restoreCost(c, snap) {
      if (snap.turn) { for (const k of Object.keys(c.turn)) if (!(k in snap.turn)) delete c.turn[k]; Object.assign(c.turn, snap.turn); }
      if (snap.slots) for (const [l, left] of Object.entries(snap.slots)) c.spellcasting.slots[l].left = left;
      for (const [k, left] of Object.entries(snap.resources)) if (c.resources[k]) c.resources[k].left = left;
    }

    payReaction(c, action) {
      if (!action.noReactionCost) c.reactionAvailable = false;
      let used = null;
      if (action.level > 0) {
        const slot = action.slotless ? null : R().lowestSlot(c, action.level);
        if (slot) { c.spellcasting.slots[slot].left--; used = slot; }
        else if (action.freeResource && c.resources[action.freeResource]) c.resources[action.freeResource].left -= action.freeCost ?? 1;
      }
      if (action.resource) c.resources[action.resource].left -= action.resourceCost || 1;
      return used;
    }
    canAffordReaction(c, action) {
      if (action.level > 0 && !(action.slotless ? false : R().lowestSlot(c, action.level)) && !(action.freeResource && (c.resources[action.freeResource]?.left || 0) >= (action.freeCost ?? 1))) return false;
      if (action.resource && !((c.resources[action.resource]?.left || 0) >= (action.resourceCost || 1))) return false;
      return true;
    }

    async offerReactions(trigger, c, info) {

      const able = a => a.noReactionCost ? R().isActive(c) && !R().isIncapacitated(c) : R().canReact(c);
      for (const action of this.actionsOf(c).filter(a => a.trigger === trigger || (Array.isArray(a.trigger) && a.trigger.includes(trigger)))) {
        if (!able(action) || !this.canAffordReaction(c, action)) continue;
        if (this.needsVoice(action) && this.voiceless(c)) continue;
        if (action.relevant && !action.relevant(this, c, info)) continue;

        const choice = action.automatic ? "yes" : await this.ask(c, {
          title: action.name,
          text: action.prompt(this, c, info),
          options: [{ id: "yes", label: `Use ${action.name}`, primary: true }, { id: "no", label: "Don't" }],
          ai: () => (action.aiWants ? (action.aiWants(this, c, info) ? "yes" : "no") : "yes")
        });
        if (choice !== "yes") continue;
        const slot = this.payReaction(c, action);
        if (action.tags?.includes("spell") && await this.counterCheck(c, action, { slotLevel: slot })) {
          if (slot && c.spellcasting?.slots[slot]) c.spellcasting.slots[slot].left++;
          this.log(`${c.name}'s ${action.name} dissipates.`, { actor: c });
          continue;
        }
        const spellCtx = action.tags?.includes("spell") ? this.beginSpell(c, action, slot || action.level) : null;
        try { await action.react(this, c, info); } finally { if (spellCtx) this.endSpell(); }
        this.changed();
      }
    }

    async offerNearby(trigger, info, exclude = []) {
      for (const o of this.combatants) {
        if (o.dead || exclude.includes(o)) continue;
        const acts = this.actionsOf(o).filter(a => a.trigger === trigger || (Array.isArray(a.trigger) && a.trigger.includes(trigger)));
        if (!acts.some(a => a.noReactionCost || R().canReact(o))) continue;
        await this.offerReactions(trigger, o, info);
      }
    }

    attackContext(attacker, target, mode, normalRange, from = attacker, action = null, opts = null) {

      const pos = { x: from.x, y: from.y, z: from.z ?? attacker.z, size: from.siege ? from.size : attacker.size, spaceSize: from.siege ? undefined : attacker.spaceSize };
      const ctx = {
        battle: this, attacker, target, mode, action, opts,
        distance: this.distance(pos, target),

        cover: opts?.arc || action?.siege?.arc ? { bonus: 0, degree: "none", extra: 0 } : this.coverAgainst(target, pos, { attacker, action }),
        advantages: [], disadvantages: [], bonusDice: [], flatBonus: [], consumed: [],
        autoCritWithin5: false,
        adv(reason) { this.advantages.push(reason); },
        dis(reason) { this.disadvantages.push(reason); },
        consume(effect) { this.consumed.push(effect); }
      };

      if (mode === "ranged") {

        const threatened = this.enemiesOf(attacker).some(e => R().isActive(e) && !R().isIncapacitated(e) && this.distance(pos, e) <= 5 && Arena.Vision.canSee(this, e, attacker, { targetAt: pos }));

        const waived = key => attacker.features.some(f => typeof f[key] === "function" ? f[key](action, attacker) : !!f[key]);
        if (threatened && !waived("ignoreRangedInMelee")) ctx.dis("enemy within 5 feet");
        if (normalRange && ctx.distance > normalRange && !waived("ignoreLongRange")) ctx.dis("long range");
      }

      const w = action?.weapon;
      if (w?.heavy && w.bonus === undefined) {
        const score = w.range ? attacker.abilities.dex : attacker.abilities.str;
        if (score < 13) ctx.dis(`Heavy weapon, ${w.range ? "Dex" : "Str"} below 13`);
      }
      for (const { owner, effect } of R().hookSources(attacker)) owner.attackerMods?.call(owner, ctx, effect);
      for (const { owner, effect } of R().hookSources(target)) owner.targetMods?.call(owner, ctx, effect);

      const riderOfTarget = this.riderOf?.(target);
      if (riderOfTarget) for (const f of riderOfTarget.features) f.mountTargetMods?.call(f, ctx);
      this.allyHooks(attacker, "allyAttackMods", (owner, effect, ally) => owner.allyAttackMods(ctx, ally, effect));
      this.allyHooks(target, "allyDefenseMods", (owner, effect, ally) => owner.allyDefenseMods(ctx, ally, effect));

      for (const z of this.zones) if (z.defenseMods && this.inZone(z, target)) z.defenseMods(ctx);

      ctx.disadvantages = ctx.disadvantages.filter(r => r !== "target is Invisible");
      ctx.advantages = ctx.advantages.filter(r => r !== "attacker is Invisible");
      const V = Arena.Vision;

      if (!ctx.disadvantages.includes("attacker is Blinded") && !V.canSee(this, attacker, target, { viewerAt: pos }) && !(opts?.spotted ?? action?.spottedBy?.(this, attacker, target))) {
        ctx.dis(`can't see ${target.name || "the target"}`);
      }
      if (!ctx.advantages.includes("target is Blinded") && target.effects && !V.canSee(this, target, attacker, { targetAt: pos })) {
        ctx.adv(`${target.name || "the target"} can't see ${attacker.name || "the attacker"}`);
      }
      ctx.rollMode = this.modeOf(ctx);
      return ctx;
    }

    coverAgainst(target, from, { point = false, attacker = null, action = null } = {}) {
      const none = { bonus: 0, degree: "none", extra: 0 };
      if (!target || target.x === undefined) return none;
      if (attacker?.features?.some(f => typeof f.ignoreCover === "function" ? f.ignoreCover(action, attacker) : !!f.ignoreCover)) return none;

      const pair = c => c?.mountedOn ? [this.byId(c.mountedOn)] : c?.id ? this.combatants.filter(o => o.mountedOn === c.id) : [];
      const skip = new Set([target, attacker, ...pair(target), ...pair(attacker)]);
      const blockers = this.combatants.filter(o => !o.dead && !skip.has(o));
      let c = G().coverBetween(this.grid, from, target, { blockers, point });

      if (c.bonus < 5 && this.grid.doors?.size && G().cellsOnLine(point ? { x: from.x, y: from.y, size: 1 } : from, target)
        .some(p => this.grid.isPortcullis(p.x, p.y) && !G().covers(target, p.x, p.y) && !(!point && G().covers(from, p.x, p.y)))) c = { bonus: 5, degree: "three-quarters" };

      if (c.bonus < 5) {
        const line = G().cellsOnLine(point ? { x: from.x, y: from.y, size: 1 } : from, target);
        for (const z of this.zones) {
          if (!z.cover || !z.cells || z.cover <= c.bonus) continue;

          if (z.coverFor && z.coverFor !== target.id) continue;
          if (z.coverFor && z.cells.some(k => point ? k.x === from.x && k.y === from.y : G().covers(from, k.x, k.y))) { c = { bonus: z.cover, degree: z.cover >= 5 ? "three-quarters" : "half" }; continue; }
          if (line.some(p => z.cells.some(k => k.x === p.x && k.y === p.y) && !G().covers(target, p.x, p.y) && !(!point && G().covers(from, p.x, p.y)))) c = { bonus: z.cover, degree: z.cover >= 5 ? "three-quarters" : "half" };
        }
      }
      if (!c.bonus) return none;
      return { ...c, extra: Math.max(0, c.bonus - R().grantedCover(target)) };
    }

    acWithCover(target, ctx) {
      const extra = ctx?.cover?.extra || 0;
      return extra ? { ac: R().ac(target) + extra, note: `, ${ctx.cover.degree} cover` } : { ac: R().ac(target), note: "" };
    }
    modeOf(ctx) {
      const adv = ctx.noAdvantage ? 0 : ctx.advantages.length;
      return adv && !ctx.disadvantages.length ? "advantage"
        : ctx.disadvantages.length && !adv ? "disadvantage" : "normal";
    }

    previewAttack(actor, target, action, from = actor, slotLevel) {
      const mode = action.modeAgainst ? action.modeAgainst(this, actor, target, from) : (action.attackMode || "ranged");
      const normalRange = action.normalRange ?? (action.weapon ? (action.weapon.range?.[0] ?? action.weapon.thrown?.[0] ?? null) : null);
      const ctx = this.attackContext(actor, target, mode, normalRange, action.attackFrom?.(this, actor) || from, action);
      const critOn = action.tags?.includes("weapon") ? Math.min(actor.critOn || 20, action.critOn || 20) : 20;
      const bonus = action.attackBonus(actor) + ctx.flatBonus.reduce((s, b) => s + b.value, 0);
      const chance = D().chanceToMeet({
        bonus, needed: this.acWithCover(target, ctx).ac, mode: ctx.rollMode,
        extraDice: ctx.bonusDice.map(b => b.expr), isAttack: true, critOn
      });
      let crit = D().critChance(ctx.rollMode, critOn);
      if (ctx.autoCritWithin5 && ctx.distance <= 5) crit = chance;
      const expr = action.damageExpr(actor, slotLevel);
      const mult = this.damageMultiplier(target, action.damageType || action.weapon?.type);

      let extra = 0;
      for (const { owner, effect } of R().hookSources(actor)) if (owner.previewDamage) extra += owner.previewDamage(this, actor, target, action, ctx, effect) || 0;
      const avg = (D().average(expr) + extra) * mult, avgCrit = (D().average(expr, { crit: true }) + extra * 1.6) * mult;
      return {
        chance, crit, mode: ctx.rollMode, cover: ctx.cover,
        reasons: { adv: ctx.advantages, dis: ctx.disadvantages },
        expectedDamage: (chance - crit) * avg + crit * avgCrit
      };
    }

    damageConditionMet(part, attacker, target, ctx) {
      switch (part.when) {
        case undefined: return true;
        case "advantage": return ctx.rollMode === "advantage";
        case "selfBloodied": return R().isBloodied(attacker);
        case "targetBloodied": return R().isBloodied(target);
        case "targetGrappledBySelf": return target.effects.some(e => e.key === "grappled" && e.sourceId === attacker.id);
        case "charge": return (attacker.turn?.moved || 0) >= (part.feet || 20);
        default: return false;
      }
    }

    async attack(opts) {
      const { attacker } = opts;
      let { target } = opts;

      if (opts.mode === "ranged" && attacker !== target && !opts.opportunity) {
        const aim = { attacker, target, original: target, opts };
        await this.offerNearby("rangedAttackAimed", aim, [attacker, target]);
        if (aim.target !== target && R().isActive(aim.target)) { target = aim.target; opts = { ...opts, target }; }
      }

      if (opts.isSpell && opts.mode === "ranged" && attacker !== target && !opts.reflected && target.features?.some(f => f.reflectsSpells)) {
        const d = this.carapaceRoll(target);
        if (d < 6) { this.log(`${target.name}'s carapace shrugs off the spell.`, { actor: target, detail: `d6: ${d}` }); return { hit: false, crit: false, lost: true }; }
        this.log(`${target.name}'s carapace reflects the spell back at ${attacker.name}!`, { actor: target, detail: "d6: 6" });
        target = attacker; opts = { ...opts, target, reflected: true };
      }

      if (attacker !== target && !opts.redirected) {
        const aim = { attacker, target, original: target, opts };
        await this.offerReactions("attackAimed", target, aim);
        if (aim.target !== target && R().isActive(aim.target)) { target = aim.target; opts = { ...opts, target, redirected: true }; }
      }

      const ctx = this.attackContext(attacker, target, opts.mode, opts.normalRange, (opts.isSpell && attacker._touchFrom) || opts.from || attacker, opts.source, opts);
      if (attacker.turn && this.hostile(attacker, target)) attacker.turn.attackedEnemy = true;
      await this.noteAct(attacker, target);

      for (const e of [...attacker.effects]) if (Arena.Effects.def(e.key).endsOnAttack) this.removeEffect(attacker, e);

      attacker._hiddenBeforeAttack = Arena.Hiding.isHidden(attacker) ? Arena.Hiding.hiddenDc(attacker) : 0;
      if (Arena.Hiding.isHidden(attacker) && !attacker.features.some(f => f.sniperHidden)) Arena.Hiding.reveal(this, attacker, "attacked");

      if (attacker !== target && (this.sealed(attacker) || this.sealed(target))) {
        this.log(`${attacker.name}'s attack on ${target.name} bounces off the sphere of force.`, { actor: attacker });
        return { hit: false, crit: false, lost: true };
      }

      const barrier = attacker !== target && this.zones.find(z => z.blocksAttack?.(this, attacker, target, opts));
      if (barrier) {
        this.log(`${attacker.name} can't reach ${target.name} through the ${barrier.name}.`, { actor: attacker });
        return { hit: false, crit: false, lost: true };
      }

      const blocked = G().effectBlocked(this.grid, attacker, target);
      if (blocked) {
        this.log(`${attacker.name}'s attack on ${target.name} is stopped by ${blocked === "portcullis" ? "a portcullis" : blocked === "force" ? "a Wall of Force" : "a wall"}.`, { actor: attacker });
        return { hit: false, crit: false, lost: true };
      }

      if (opts.mode === "ranged" && (opts.isWeapon || this.zones.some(z => typeof z.blocksMissiles === "function"))) {
        const magical = !!(opts.isSpell || opts.source?.weapon?.magic || opts.magical);
        const wall = this.zones.find(z => z.blocksMissiles && (typeof z.blocksMissiles === "function" ? z.blocksMissiles({ ...opts, magical }, this) : opts.isWeapon) && z.cells && G().cellsOnLine(attacker, target).some(p => z.cells.some(k => k.x === p.x && k.y === p.y)));
        if (wall) { this.log(`${attacker.name}'s shot at ${target.name} is swept away by the ${wall.name}.`, { actor: attacker }); return { hit: false, crit: false, lost: true }; }
      }

      if (!(await this.wardHolds(attacker, target))) {
        this.log(`${attacker.name}'s attack on ${target.name} is lost.`, { actor: attacker });
        return { hit: false, crit: false, lost: true };
      }

      for (const { owner, effect } of R().hookSources(attacker)) if (owner.beforeAttackRoll) await owner.beforeAttackRoll(this, attacker, ctx, effect);
      await this.offerNearby("attackDeclared", { attacker, target, ctx }, [attacker]);

      if (ctx.lost) { this.log(`${attacker.name}'s attack on ${target.name} is stopped (${ctx.lost}).`, { actor: attacker }); return { hit: false, crit: false, lost: true }; }
      ctx.rollMode = this.modeOf(ctx);

      const roll = ctx.fixedD20 ? { value: ctx.fixedD20, rolls: [ctx.fixedD20], mode: "fixed" } : this.rollD20(attacker, ctx.rollMode);
      const extras = ctx.bonusDice.map(b => ({ ...b, roll: D().roll(b.expr) }));
      const flat = ctx.flatBonus.reduce((s, b) => s + b.value, 0);
      const extraTotal = extras.reduce((s, e) => s + e.roll.total, 0) + flat;
      const critOn = opts.isWeapon || opts.isUnarmed ? attacker.critOn : 20;
      const info = { kind: "attack", d20: roll.value, total: roll.value + opts.bonus + extraTotal, needed: this.acWithCover(target, ctx).ac, label: `Attack on ${target.name}`, attacker, target, ctx, opts };

      for (const e of ctx.consumed) this.removeEffect(null, e);

      const judge = () => {
        if (info.forceMiss) return { crit: false, hit: false };
        info.needed = this.acWithCover(target, ctx).ac;
        const crit = info.d20 >= critOn;
        return { crit, hit: info.d20 !== 1 && (crit || info.total >= info.needed) };
      };
      let { hit, crit } = judge();

      if (!hit && opts.seeking && opts.seeking()) {
        const d = D().die(20);
        info.total += d - info.d20; info.d20 = d;
        this.log(`Seeking Spell: ${attacker.name} rerolls the attack.`, { actor: attacker, detail: `new d20: ${d}` });
        ({ hit, crit } = judge());
      }

      if (!hit) { await this.rescueRoll(attacker, info); ({ hit, crit } = judge()); }

      if (!hit && info.d20 !== 1) { await this.offerNearby("attackMissed", info, [attacker, target]); ({ hit, crit } = judge()); }

      const reasons = [...ctx.advantages.map(r => "adv: " + r), ...ctx.disadvantages.map(r => "dis: " + r)];
      const rollText = roll.rolls.length > 1 ? `[${roll.rolls.join(", ")}]` : roll.value;
      const detailFor = () => `d20 ${rollText}${info.d20 !== roll.value ? ` → ${info.d20}` : ""}${reasons.length ? ` (${reasons.join("; ")})` : ""} ${R().signed(opts.bonus)}${extras.map(e => ` + ${e.label} ${e.roll.total}`).join("")}${ctx.flatBonus.map(b => ` ${R().signed(b.value)} ${b.label}`).join("")} = ${info.total} vs AC ${this.acWithCover(target, ctx).ac}${this.acWithCover(target, ctx).note}`;

      if (hit && !crit) {
        await this.offerReactions("hitByAttack", target, info);
        await this.offerNearby("attackHit", info, [attacker]);
        ({ hit } = judge());
      }
      if (hit && ctx.autoCritWithin5 && ctx.distance <= 5) crit = true;

      if (crit && R().hookSources(target).some(({ owner }) => owner.noCriticals)) { crit = false; this.log(`${target.name}'s armor turns the critical hit into a normal hit.`, { actor: target }); }

      if (hit) for (const { owner, effect } of R().hookSources(target)) {
        if (owner.interceptHit && owner.interceptHit(this, target, info, effect)) { hit = false; crit = false; info.intercepted = true; break; }
      }

      if (hit && this.veer) { const v = await this.veer(target, info); if (v) { target = v; info.target = v; } }

      const verb = hit ? (crit ? "CRITS" : "hits") : "misses";
      this.log(`${attacker.name} ${verb} ${target.name} with ${opts.source?.name || "an attack"}.`,
        { actor: attacker, kind: hit ? "hit" : "miss", detail: detailFor() });
      this.fx({ type: "attack", attacker, target, hit, crit });

      const result = { hit, crit, total: info.total, roll, rollMode: ctx.rollMode, distance: ctx.distance, ctx };
      if (hit) {

        const main = { expr: opts.damage, type: opts.damageType, label: opts.source?.name, main: true, empowered: opts.empowered, explode: opts.explode };

        const alt = (opts.altDamage || []).find(p => this.damageConditionMet(p, attacker, target, ctx));
        if (alt) { main.expr = alt.expr; main.type = alt.type; }
        if (opts.gwf) main.minFace = 3;

        if (opts.isSpell && [...(attacker.template.elementalAdept || []), ...(attacker.template.spellMinFace2 || [])].includes(opts.damageType)) main.minFace = Math.max(main.minFace || 0, 2);

        if (opts.isUnarmed && attacker.features.some(f => f.unarmedRerollOnes)) main.rerollOnes = true;

        if (opts.isWeapon && attacker.features.some(f => f.id === "savage-attacker") && this.oncePerTurn(attacker, "savage")) main.rollTwice = true;
        const parts = [main];
        if (opts.extraOnAdvantage && ctx.rollMode === "advantage") parts.push({ expr: opts.extraOnAdvantage, type: opts.damageType, label: "advantage bonus" });
        if (opts.trueStrikeExtra) parts.push({ expr: opts.trueStrikeExtra, type: "radiant", label: "True Strike" });
        if (opts.extraDamage) parts.push(...opts.extraDamage.filter(p => this.damageConditionMet(p, attacker, target, ctx)));
        const hitCtx = { battle: this, attacker, target, opts, result, main, extraDamage: [], afterDamage: [], flatDamage: opts.flatDamageBonus ? [{ value: opts.flatDamageBonus, type: opts.damageType, label: "bonus" }] : [] };
        if (opts.maxDamage) main.max = true;
        for (const { owner, effect } of R().hookSources(attacker)) if (owner.onAttackHit) await owner.onAttackHit.call(owner, hitCtx, effect);
        for (const { owner, effect } of R().hookSources(target)) if (owner.targetHitExtra) owner.targetHitExtra.call(owner, hitCtx, effect);
        this.allyHooks(attacker, "allyHitExtra", (owner, effect, ally) => owner.allyHitExtra(hitCtx, ally, effect));
        parts.push(...hitCtx.extraDamage);
        const hadTempHp = target.tempHp > 0;

        if (!hitCtx.noDamage) await this.applyDamageParts(target, parts, { crit, attacker, source: opts.source, fromAttack: true, flat: hitCtx.flatDamage, attackMode: opts.mode, isWeapon: opts.isWeapon });

        if (!target.dead) for (const { owner, effect } of R().hookSources(target)) if (owner.afterHitBy) await owner.afterHitBy(this, target, attacker, { mode: opts.mode, hadTempHp, opts }, effect);

        if (opts.isWeapon && opts.mastery) await this.applyMastery(opts.mastery, attacker, target, opts, result);
        for (const fn of hitCtx.afterDamage) if (!target.dead) await fn();
        if (opts.onHit && !target.dead) await opts.onHit(this, attacker, target, result);
      } else {

        if (opts.isWeapon && opts.mastery === "graze" && opts.abilityMod > 0 && !info.intercepted) {
          this.log(`Graze: ${target.name} takes damage anyway.`, { actor: attacker });
          await this.dealDamage(target, opts.abilityMod, opts.damageType, { attacker, source: opts.source });
        }
        if (opts.onMiss) await opts.onMiss(this, attacker, target, result);
        await this.runHooks("onAttackMiss", attacker, target, info);
        if (!target.dead && this.hostile(attacker, target)) await this.offerReactions("missedBy", target, { attacker, opts, result });
      }

      for (const fn of [...(info.afterResolve || []), ...(ctx.afterResolve || [])]) await fn();

      if (!attacker.dead) await this.offerNearby("attackResolved", { ...info, hit }, [attacker]);
      this.changed();
      await this.resolveFalls();
      return result;
    }

    async applyDamageParts(target, parts, { crit = false, attacker, source, half = false, fromAttack = false, flat = [], attackMode, isWeapon } = {}) {
      const rolled = parts.map(p => {
        let roll = p.max ? { total: Arena.Spells.helpers.maxRoll(crit ? D().scaleDice(p.expr, 2) : p.expr), text: `${p.expr} (maximum)`, dice: [] }
          : p.empowered ? Arena.Spells.builders.rollDamage(p.expr, { crit, empowered: p.empowered }) : D().roll(p.expr, { crit: crit && !p.noCrit, minFace: p.minFace, rerollOnes: p.rerollOnes });
        let note = "";

        if (p.rerollLowest && roll.dice?.length) {
          let low = null;
          for (const d of roll.dice) d.results.forEach((v, i) => { if (v < (d.sides + 1) / 2 && (!low || v < low.v)) low = { d, i, v }; });
          if (low) {
            const nv = D().die(low.d.sides);
            low.d.results[low.i] = nv;
            roll = { ...roll, total: Math.max(0, roll.total + nv - low.v) };
            note += ` (${p.rerollLowest}: a ${low.v} rerolled to ${nv})`;
          }
        }

        if (p.explode && roll.dice?.length) {
          const { face, max } = p.explode, extra = [];
          let pending = roll.dice.filter(d => d.sides === face).reduce((n, d) => n + d.results.filter(v => v === face).length, 0);
          while (pending > 0 && extra.length < max) { pending--; const v = D().die(face); extra.push(v); if (v === face) pending++; }
          if (extra.length) { roll = { ...roll, total: roll.total + extra.reduce((a, b) => a + b, 0) }; note += ` (+${extra.length}d${face} for ${face}s [${extra.join(", ")}])`; }
        }
        if (p.rollTwice) {
          const second = D().roll(p.expr, { crit, minFace: p.minFace });
          note += ` (Savage Attacker: ${roll.total} or ${second.total})`;
          if (second.total > roll.total) roll = second;
        }
        return { ...p, roll, note };
      });
      const byType = {};
      for (const p of rolled) byType[p.type] = (byType[p.type] || 0) + p.roll.total;
      for (const f of flat) byType[f.type] = (byType[f.type] || 0) + f.value;

      for (const f of flat) if (f.floor1 && byType[f.type] < 1) byType[f.type] = 1;
      if (half) for (const k in byType) byType[k] = Math.floor(byType[k] / 2);
      const detail = rolled.map(p => `${p.label ? p.label + ": " : ""}${p.roll.text}${crit ? " (crit)" : ""} ${p.type}${p.note}`).join(" + ")
        + flat.map(f => ` + ${f.label} ${f.value} ${f.type}`).join("") + (half ? " → halved" : "");
      await this.damage(target, byType, { attacker, source, crit, detail, fromAttack, attackMode, isWeapon });
    }

    async applyMastery(mastery, attacker, target, opts, result) {
      if (target.dead) return;
      switch (mastery) {
        case "sap":
          this.addEffect(target, "sapped", { source: attacker, ends: { id: attacker.id, at: "start" } });
          break;
        case "slow":
          this.addEffect(target, "slowed", { source: attacker, ends: { id: attacker.id, at: "start" } });
          break;
        case "vex":
          this.addEffect(target, "vexed", { source: attacker, ends: this.untilEndOfNextTurn(attacker) });
          break;
        case "topple": {
          if (!R().isActive(target)) break;
          const dc = 8 + opts.abilityMod + attacker.prof;
          const save = await this.savingThrow(target, "con", dc, { label: "Topple", by: attacker });
          if (!save.success) { this.addEffect(target, "prone", { source: attacker }); this.log(`${target.name} is knocked Prone.`, { actor: attacker }); }
          break;
        }
        case "push": {
          if (target.size > 2) break;
          const from = { x: target.x, y: target.y };
          await this.push(attacker, target, 10);

          for (const f of attacker.features) if (f.onMasteryPush && !target.dead) await f.onMasteryPush(this, attacker, target, from);
          break;
        }
        case "cleave": {

          if (opts.mode !== "melee" || this.usedThisTurn(attacker, "cleave")) break;
          const others = this.enemiesOf(attacker).filter(e => e !== target && R().isActive(e) &&
            this.distance(e, target) <= 5 && this.distance(attacker, e) <= (opts.source.weapon.reach || 5));
          if (!others.length) break;
          const choice = await this.ask(attacker, {
            title: "Cleave",
            text: "Your swing can carry on into another enemy. Attack a second creature (no ability modifier to damage)?",
            options: [...others.map(o => ({ id: o.id, label: o.name, primary: true })), { id: "no", label: "No" }],
            ai: () => others[0].id
          });
          if (choice === "no") break;
          this.oncePerTurn(attacker, "cleave");
          const second = this.byId(choice);
          const m = opts.abilityMod > 0 ? opts.abilityMod : 0;
          await this.attack({ ...opts, target: second, mastery: null, damage: m ? `${opts.damage}-${m}` : opts.damage, source: { ...opts.source, name: `${opts.source.name} (Cleave)` } });
          break;
        }
      }
    }

    async push(source, target, feet, pull = false) {

      if (R().effectDefs(target).some(x => x.def.unmovable)) return;

      if (source !== target && !Arena.Geometry.aloft(target) && R().isActive(target)) {
        const info = { source, feet, pull };
        await this.offerReactions("forcedMove", target, info);
        feet = info.feet;
        if (feet < 5) return;
      }
      const a = G().center(source), b = G().center(target);
      const sign = pull ? -1 : 1;

      const line = G().rayCells(target, sign * (b.x - a.x), sign * (b.y - a.y), Math.floor(feet / 5));
      let moved = 0;

      const overPits = !Arena.Geometry.aloft(target) && !this.canTakeOff(target);
      for (const { x: nx, y: ny } of line) {
        if (!this.canStandAt(target, nx, ny, undefined, { pitOk: overPits })) break;
        const before = { x: target.x, y: target.y, size: target.size };
        target.x = nx; target.y = ny; moved += 5;
        this.changed();
        await this.afterStep(target, before);
        await this.wait(120);
        if (target.dead || overPits && this.fullyOverPit(target)) break;
      }
      if (moved) {
        this.log(`${target.name} is ${pull ? "pulled" : "pushed"} ${moved} feet.`, { actor: source });

        this.checkGrapples();
        this.leftZones(target);
      }
      if (overPits && !target.dead) this.pitAfterPush(target, source);
    }

    canTakeOff(c) {
      return R().canFly(c) && R().flySpeed(c) > 0 && !R().hasEffect(c, "prone") && !R().isIncapacitated(c);
    }

    fullyOverPit(c, x = c.x, y = c.y) {

      return G().footprint(x, y, c.size).every(cell => this.grid.isBottomless(cell.x, cell.y));
    }

    pitAfterPush(c, source) {
      if (c.dead || Arena.Geometry.aloft(c)) return;
      if (this.fullyOverPit(c)) return this.fallIntoPit(c, source);
      if (!this.canStandAt(c, c.x, c.y, 0)) {
        const spot = this.nearestFreeSquare(c);
        if (spot) { c.x = spot.x; c.y = spot.y; this.log(`${c.name} scrambles back from the edge.`, { actor: c }); this.changed(); }
      }
    }

    fallIntoPit(c, source) {
      c.lost = true;
      c.deathSaves = { success: 0, fail: 3 };
      this.kill(c, `${c.name} falls into the pit and is gone!`);
      if (source && source !== c && !source.dead && this.hostile(source, c)) this.log(`${source.name} sent ${c.name} over the edge.`, { actor: source });
    }

    damageMultiplier(target, type, attacker, source = null) {

      if (R().immunities(target).includes(type) && !attacker?.features.some(f => f.ignoresImmunity?.(type, source, attacker))) return 0;
      if (type === "thunder" && this.silenced(target)) return 0;
      let m = 1;
      const ignoresResistance = attacker?.features.some(f => f.ignoresResistance?.(type, source, attacker));
      if (R().resistances(target).includes(type) && !ignoresResistance && !target._ignoreResist) m *= 0.5;

      if (R().vulnerabilities(target).includes(type) || target.features.some(f => f.vulnerableTo?.(type, attacker, source))) m *= 2;
      return m;
    }

    saveDamage(target, amount, success, half, ability) {

      if (success && half && this.spellContext() && this.alliesOf(target, true).some(a => R().isActive(a) && a.effects.some(e => {
        const r = Arena.Effects.catalog[e.key]?.negateHalfSave;
        return r && this.distance(a, target) <= r;
      }))) return 0;
      const leader = this.alliesOf(target, true).some(a => a.features.some(f => f.sharesEvasion) && R().isActive(a) && !R().isIncapacitated(a) && this.distance(a, target) <= 5);

      const evasion = ((ability === "dex" && (target.features.some(f => f.id === "evasion") || leader || this.leapsAside?.(target))) || target.features.some(f => f.anySaveEvasion)) && !R().isIncapacitated(target);
      if (evasion && half) return success ? 0 : Math.floor(amount / 2);

      if (ability === "dex" && success && half && amount > 0 && target.shieldBonus && R().canReact(target) && target.features.some(f => f.interposeShield)) {
        target.reactionAvailable = false;
        this.log(`${target.name} ducks behind their shield (Interpose Shield) and takes no damage.`, { actor: target });
        return 0;
      }
      if (success) return half ? Math.floor(amount / 2) : 0;
      return amount;
    }

    dealDamage(target, amount, type, opts = {}) {
      return this.damage(target, { [type]: amount }, opts);
    }

    async damage(target, byType, opts = {}) {
      if (target.dead) return 0;

      if (target.template?.illusory) { await target.template.onStruck?.(this, target, opts.attacker); return 0; }

      if (opts.attacker && opts.attacker !== target && (this.sealed(target) || this.sealed(opts.attacker))) {
        this.log(`The sphere of force keeps the damage from ${target.name}.`, { actor: target });
        return 0;
      }
      const ward = this.globeBlocks(target);
      if (ward) {
        this.log(`The ${ward.name} keeps the spell from ${target.name}.`, { actor: target });
        return 0;
      }

      if (opts.source?.id === "magic-missile" && opts.attacker && opts.attacker !== target && !opts.reflected && target.features?.some(f => f.reflectsSpells)) {
        if (this.carapaceRoll(target) < 6) { this.log(`${target.name}'s carapace shrugs off the darts.`, { actor: target }); return 0; }
        return this.damage(opts.attacker, byType, { ...opts, reflected: true });
      }
      if (this.immuneToSpell(target, opts.source?.id)) { this.log(`${target.name} is immune to ${opts.source.name}.`, { actor: target }); return 0; }
      this.touchedDuringTimeStop(opts.attacker, target);
      const info = { target, attacker: opts.attacker, source: opts.source, byType: { ...byType }, fromAttack: !!opts.fromAttack, attackMode: opts.attackMode, isWeapon: opts.isWeapon, factor: 1, reduce: 0 };

      if (opts.attacker) for (const f of opts.attacker.features) f.addOutgoing?.(this, opts.attacker, target, info);

      for (const { owner, effect } of R().hookSources(target)) owner.reduceIncoming?.(this, target, info, effect);
      info.total = Object.values(info.byType).reduce((a, b) => a + b, 0);
      if (info.total > 0 && target.hp > 0) {
        await this.offerReactions("incomingDamage", target, info);
        await this.offerNearby("allyDamaged", info, [target, opts.attacker].filter(Boolean));
      }

      let reduce = info.reduce;
      const entries = Object.entries(info.byType).map(([t, a]) => [t, Math.floor(a * info.factor)]).sort((a, b) => b[1] - a[1]);
      for (const e of entries) { const r = Math.min(reduce, e[1]); e[1] -= r; reduce -= r; }

      let dealt = 0, first = true;
      const dealtByType = {};

      const conc = { taken: 0 };
      for (const [type, amount] of entries) {
        const d = await this.applyDamage(target, amount, type, { ...opts, detail: first ? opts.detail : "", concTaken: conc });
        dealt += d;
        if (d > 0) dealtByType[type] = (dealtByType[type] || 0) + d;
        first = false;
        if (target.dead) break;
      }
      if (conc.taken > 0 && target.concentration && !target.dead && target.hp > 0) await this.concentrationCheck(target, conc.taken, opts.attacker);
      target._lastDamageByType = dealtByType;

      if (dealt > 0) for (const { owner, effect } of R().hookSources(target)) if (owner.onDamaged) await owner.onDamaged(this, target, dealt, opts, effect);
      if (dealt > 0 && opts.attacker?.effects && opts.attacker !== target) await this.noteAct(opts.attacker, target);

      if (dealt > 0 && opts.attacker && !opts.reflected) {
        for (const f of target.features) if (f.afterDamagedBy) await f.afterDamagedBy(this, target, opts.attacker, dealtByType);
      }
      if (dealt > 0 && opts.attacker && R().isActive(target)) await this.offerReactions("afterDamaged", target, { ...info, dealt });
      await this.flushLater();
      return dealt;
    }

    async applyDamage(target, amount, type, { attacker, source, crit = false, detail = "", concTaken = null } = {}) {
      if (target.dead) return 0;
      let mult = this.damageMultiplier(target, type, attacker, source);

      if (source?.tags?.includes("spell") && mult > 0 && !R().resistances(target).includes(type) && target.features.some(f => f.resistsSpellDamage)) mult *= 0.5;
      let dmg = Math.floor(amount * mult);
      const note = mult === 0 ? " (immune)" : mult < 1 ? " (resisted)" : mult > 1 ? " (vulnerable)" : "";

      if (target.ward?.hp > 0 && dmg > 0) {
        const soak = Math.min(target.ward.hp, dmg);
        target.ward.hp -= soak;
        dmg -= soak;
        this.log(`${target.name}'s ${target.ward.name || "ward"} absorbs ${soak} (${target.ward.hp} left).`, { kind: "save" });
      }

      const taken = dmg;

      if (target.tempHp > 0 && dmg > 0) {
        const soak = Math.min(target.tempHp, dmg);
        target.tempHp -= soak;
        dmg -= soak;
        this.log(`${target.name}'s temporary hit points absorb ${soak}.`, { kind: "info" });
      }

      if (target.shape?.tempHpForm && target.tempHp <= 0) Arena.Transform?.revert(this, target);

      if (dmg > 0) for (const e of target.effects.filter(e => Arena.Effects.def(e.key).endsOnDamage && !(source?.keepsCharm && attacker && e.sourceId === attacker.id))) this.removeEffect(target, e);

      if (dmg > 0) for (const o of this.combatants) {
        if (o === target || o.dead || o.team !== target.team) continue;
        const ends = o.effects.filter(e => Arena.Effects.def(e.key).endsOnAllyDamaged);
        if (ends.length && Arena.Vision.canSee(this, o, target)) for (const e of ends) { this.removeEffect(o, e); this.log(`${o.name} sees ${target.name} hurt and snaps out of its calm.`, { actor: o }); }
      }

      if (taken > 0 && attacker && attacker !== target && !attacker.dead) for (const e of attacker.effects.filter(e => Arena.Effects.def(e.key).endsOnAttack)) this.removeEffect(attacker, e);
      if (dmg > 0) target.tookDamageThisRound = this.round;
      if (dmg > 0) (target._damageTypes = target._damageTypes || new Set()).add(type);

      if (target.hp <= 0) {
        if (dmg <= 0) { this.changed(); return 0; }
        if (dmg >= target.maxHp) return this.kill(target, `${target.name} is killed outright.`);
        target.deathSaves.fail += crit ? 2 : 1;
        target.stable = false;
        this.log(`${target.name} takes ${dmg} ${type && type !== "null" ? type + " " : ""}damage while down: ${crit ? "two failed death saves" : "a failed death save"}.`, { kind: "damage", detail });
        this.fx({ type: "damage", target, amount: dmg, dmgType: type, crit });
        if (target.deathSaves.fail >= 3) this.kill(target, `${target.name} dies.`);
        this.changed();
        return dmg;
      }

      target.hp -= dmg;
      target._lastDamage = dmg;
      this.log(`${target.name} takes ${dmg} ${type && type !== "null" ? type + " " : ""}damage${note}.`, { kind: "damage", detail });
      this.fx({ type: "damage", target, amount: dmg, dmgType: type, crit });

      if (target.hp <= 0) {
        const overflow = -target.hp;
        target.hp = 0;

        for (const { owner, effect } of R().hookSources(target)) {
          if (owner.onDropToZero && await owner.onDropToZero(this, target, { damage: dmg, type, crit, attacker, overflow }, effect)) break;
        }

        if (target.hp <= 0 && !target.departed) {
          outer: for (const o of [target, ...this.alliesOf(target)]) {
            const self = o === target;
            if (!self && !R().isActive(o)) continue;
            for (const f of o.features) if (f.allyDropToZero && await f.allyDropToZero(this, o, target, { damage: dmg, type, crit, attacker, overflow, self })) break outer;
          }
        }
        if (target.hp <= 0 && !target.departed) {
          await this.dropToZero(target, overflow);

          if (source?.onDown) await source.onDown(this, attacker, target);
          if (target.dead) for (const f of target.features) if (f.onDeath) await f.onDeath(this, target);
          if (attacker && !attacker.dead && this.hostile(attacker, target)) await this.runHooks("onReduceToZero", attacker, target);

          for (const o of [...this.combatants]) {
            if (o.dead) continue;
            for (const f of o.features) if (f.onCreatureDown) await f.onCreatureDown(this, o, target, attacker);
          }
        }
      } else if (target.concentration && taken > 0) {
        if (concTaken) concTaken.taken += taken;
        else await this.concentrationCheck(target, taken, attacker);
      }
      this.changed();
      return dmg;
    }

    async dropToZero(c, overflow) {

      if (c.form) Arena.WildShape?.revert(this, c, true);
      if (c.shape) Arena.Transform?.revert(this, c, true);
      this.endConcentration(c, "is down");
      for (const e of [...c.effects]) if (Arena.Effects.def(e.key).endsAtZero) this.removeEffect(c, e);
      if (c.kind !== "hero" || R().effectDefs(c).some(x => x.def.diesAtZero)) return this.kill(c, `${c.name} ${c.companionOf ? "falls" : "dies"}.`);
      if (overflow >= c.maxHp) return this.kill(c, `${c.name} is killed outright by massive damage.`);
      c.deathSaves = { success: 0, fail: 0 };
      c.stable = false;
      this.addEffect(c, "unconscious", { source: c });
      if (!R().hasEffect(c, "prone")) this.addEffect(c, "prone", { source: c });
      this.log(`${c.name} falls unconscious!`, { kind: "death" });
    }

    instantDeath(c, message, opts = {}) {
      const e = c.effects.find(x => Arena.Effects.def(x.key).negatesInstantDeath);
      if (e) { this.removeEffect(c, e); this.log(`${Arena.Effects.def(e.key).name} saves ${c.name} from death!`, { kind: "save" }); return false; }
      this.kill(c, message, opts);
      return true;
    }

    kill(c, message, opts = {}) {

      if (opts.dust) c.dust = true;
      c.noBody = !Arena.Bodies.leavesBody(c);
      c.diedRound = this.round;
      c.repose = null;
      c.exhaustionAtDeath = R().exhaustionLevel(c);
      c.dead = true;
      c.hp = 0;
      c.tempHp = 0;
      for (const e of c.effects) Arena.Effects.def(e.key).onRemove?.(this, c, e);
      c.effects = [];
      this.endConcentration(c, "died");
      this.log(message, { kind: "death" });
      this.changed();
      return 0;
    }

    leaveBattle(c, message) {
      this.endConcentration(c, "left the fight");
      for (const e of c.effects) Arena.Effects.def(e.key).onRemove?.(this, c, e);
      c.effects = [];

      for (const o of this.combatants) for (const e of [...o.effects]) if (e.sourceId === c.id && e.key === "grappled") this.removeEffect(o, e);
      c.departed = true; c.lost = true; c.dead = true;
      this.log(message, { actor: c });
      this.changed();
    }

    revive(c, source, opts = {}) {
      if (!Arena.Bodies.isBody(c)) return;
      c.dead = false;
      c.noBody = false; c.diedRound = null; c.repose = null;
      c.hp = Math.max(1, Math.min(c.maxHp, opts.hp || 1));
      c.deathSaves = { success: 0, fail: 0 };
      c.stable = false;
      c.effects = [];
      if (!this.canStandAt(c, c.x, c.y, c.z || 0)) {
        const spot = this.nearestFreeSquare(c);
        if (spot) { c.x = spot.x; c.y = spot.y; }
      }
      this.addEffect(c, "prone", { source: c });

      const tired = (c.exhaustionAtDeath || 0) - 1;
      c.exhaustionAtDeath = 0;
      if (tired > 0) this.addEffect(c, "exhaustion", { source: c, data: { level: tired, _direct: true } });
      this.log(`${c.name} returns to life with ${c.hp === 1 ? "1 hit point" : `${c.hp} hit points`}${source ? ` (${source})` : ""}!`, { kind: "heal" });
      this.changed();
    }

    async deathSave(c) {

      for (const o of [...this.combatants]) {
        if (o.dead || this.hostile(o, c) || !R().isActive(o)) continue;
        for (const f of o.features) if (f.beforeAllyDeathSave && await f.beforeAllyDeathSave(this, o, c)) return;
      }
      const ctx = this.saveContext(c, "death", 10, null);
      let r = this.rollD20(c, ctx.rollMode);

      const tired = -2 * R().exhaustionLevel(c);
      const info = { kind: "save", d20: r.value, total: r.value + tired, needed: 10, ability: "death", label: "Death saving throw" };
      if (info.total < 10) await this.rescueRoll(c, info);
      const v = info.total;
      const ds = c.deathSaves;
      let outcome;
      if (info.d20 === 20 || (c.features.some(f => f.id === "survivor") && v >= 18)) {
        c.hp = 1;
        this.removeEffect(c, "unconscious");
        ds.success = ds.fail = 0;
        outcome = "a natural 20! They regain 1 hit point";
      } else if (info.d20 === 1) { ds.fail += 2; outcome = "a natural 1: two failures"; }
      else if (v >= 10) { ds.success++; outcome = "a success"; }
      else { ds.fail++; outcome = "a failure"; }
      this.log(`${c.name} makes a death saving throw: ${outcome}.`, { kind: "save", actor: c, detail: `d20 ${r.rolls.join(", ")}${v !== r.value ? ` → ${v}` : ""} · ${ds.success} successes, ${ds.fail} failures` });
      if (ds.fail >= 3) this.kill(c, `${c.name} dies.`);
      else if (ds.success >= 3) { this.stabilize(c); this.log(`${c.name} is stable.`, { actor: c }); }
      this.changed();
    }

    stabilize(c) {
      c.stable = true;
      c.deathSaves = { success: 0, fail: 0 };
      this.changed();
    }

    heal(target, amount, source) {
      if (target.dead) return 0;
      if (R().cannotHeal(target)) { this.log(`${target.name} can't regain hit points right now.`, { kind: "info" }); return 0; }

      const fort = target.features.find(f => f.healingBonusCon);
      if (amount > 0 && fort && this.oncePerTurn(target, "fortitude")) {
        const extra = Math.max(0, R().abilityMod(target, "con"));
        if (extra) { amount += extra; source = `${source ? source + ", " : ""}+${extra} ${fort.name}`; }
      }
      const before = target.hp;
      target.hp = Math.min(target.maxHp, target.hp + amount);
      if (before <= 0 && target.hp > 0) {
        this.removeEffect(target, "unconscious");
        target.deathSaves = { success: 0, fail: 0 };
        target.stable = false;
        this.log(`${target.name} regains consciousness.`, { kind: "heal" });
      }
      const gained = target.hp - before;
      this.log(`${target.name} regains ${gained} hit points${source ? ` (${source})` : ""}.`, { kind: "heal" });
      if (gained > 0) this.fx({ type: "heal", target, amount: gained });

      if (gained > 0) for (const { owner, effect } of R().hookSources(target)) owner.onHealed?.(this, target, gained, source, effect);

      const healer = this.current();
      if (gained > 0 && healer && healer !== target && !healer.dead) for (const { owner, effect } of R().hookSources(healer)) owner.onHealOther?.(this, healer, target, gained, source, effect);
      this.changed();
      return gained;
    }

    giveTempHp(target, amount, source) {
      if (target.features?.some(f => f.noTempHp)) { this.log(`${target.name} can't gain temporary hit points.`, {}); return; }
      if (amount <= target.tempHp) { this.log(`${target.name} keeps their ${target.tempHp} temporary hit points.`, {}); return; }
      target.tempHp = amount;
      this.log(`${target.name} gains ${amount} temporary hit points${source ? ` (${source})` : ""}.`, { kind: "heal" });
      this.fx({ type: "heal", target, amount, temp: true });
      this.changed();
    }

    saveContext(c, ability, dc, against, by = null, source = null, origin = null) {
      const ctx = {
        battle: this, creature: c, ability, dc, against, by, source, advantages: [], disadvantages: [], bonusDice: [], flatBonus: [], autoFail: false, consumed: [],
        adv(r) { this.advantages.push(r); }, dis(r) { this.disadvantages.push(r); }, consume(e) { this.consumed.push(e); }
      };

      if (ability === "dex" && origin) {
        const cov = this.coverAgainst(c, origin, { point: !!origin.point, attacker: origin.point ? null : by });
        if (cov.extra) ctx.flatBonus.push({ value: cov.extra, label: cov.degree === "half" ? "Half Cover" : "Three-Quarters Cover" });
      }
      for (const { owner, effect } of R().hookSources(c)) owner.saveMods?.call(owner, ctx, effect);

      for (const z of this.zones) if (z.ownerId === c.id && z.ownerSaveMods) z.ownerSaveMods(ctx, z, this);
      this.allyHooks(c, "allySaveMods", (owner, effect, ally) => owner.allySaveMods(ctx, ally, effect));

      for (const o of this.combatants) if (!o.dead) for (const f of o.features) f.anySaveMods?.call(f, ctx, o);
      if (by) for (const { owner, effect } of R().hookSources(by)) owner.forcedSaveMods?.call(owner, ctx, effect);
      ctx.rollMode = this.modeOf(ctx);
      return ctx;
    }

    async savingThrow(c, ability, dc, { label = "", against = null, by = null, mode = null, source = null, disReason = null, advReason = null, origin = null } = {}) {
      if (by?.turn && this.hostile(by, c)) by.turn.forcedSave = true;
      if (by?.effects && by !== c) await this.noteAct(by, c);
      if (against && R().conditionImmune(c, against)) {
        this.log(`${c.name} is immune to being ${against}.`, { kind: "save" });
        return { success: true, total: 99 };
      }
      const ctx = this.saveContext(c, ability, dc, against, by, source, origin);
      if (mode === "disadvantage") ctx.dis("Heightened Spell");
      if (disReason) ctx.dis(disReason);
      if (advReason) ctx.adv(advReason);
      ctx.rollMode = this.modeOf(ctx);
      const roll = this.rollD20(c, ctx.rollMode);

      for (const e of ctx.consumed) this.removeEffect(null, e);
      const bonus = R().saveBonus(c, ability);
      const extras = ctx.bonusDice.map(b => ({ ...b, roll: D().roll(b.expr) }));
      const flat = ctx.flatBonus.reduce((s, b) => s + b.value, 0);
      const extraTotal = extras.reduce((s, e) => s + e.roll.total, 0) + flat;
      const info = { kind: "save", d20: roll.value, total: roll.value + bonus + extraTotal, needed: dc, ability, label: `${R().ABILITY_NAMES[ability]} save${label ? ` vs ${label}` : ""}` };
      info.creature = c; info.by = by; info.against = against; info.source = source;
      let success = !ctx.autoFail && info.total >= dc;
      if (!success && !ctx.autoFail) { await this.rescueRoll(c, info); success = info.total >= dc; }

      if (!ctx.autoFail) {
        if (!success) { await this.offerNearby("saveFailed", info, [c]); success = info.total >= dc; }
        else if (by && this.hostile(by, c)) { await this.offerNearby("saveSucceeded", info, [c]); success = info.total >= dc; }

        if (success && by && by !== c && this.hostile(by, c) && R().isActive(c)) await this.offerReactions("ownSaveSucceeded", c, info);

        else if (!success && by && by !== c && R().isActive(c)) await this.offerReactions("ownSaveFailed", c, info);
      }
      const abil = R().ABILITY_NAMES[ability];
      const reasons = [...ctx.advantages.map(r => "adv: " + r), ...ctx.disadvantages.map(r => "dis: " + r)];
      this.fx({ type: "save", creature: c, success, ability });
      this.log(`${c.name} ${success ? "succeeds on" : "fails"} a ${abil} save${label ? ` against ${label}` : ""}.`, {
        kind: "save",
        detail: ctx.autoFail ? "automatic failure" : `d20 ${roll.rolls.length > 1 ? `[${roll.rolls.join(", ")}]` : roll.value}${info.d20 !== roll.value ? ` → ${info.d20}` : ""}${reasons.length ? ` (${reasons.join("; ")})` : ""} ${R().signed(bonus)}${extras.map(e => ` + ${e.label} ${e.roll.total}`).join("")}${ctx.flatBonus.map(b => ` ${R().signed(b.value)} ${b.label}`).join("")} = ${info.total} vs DC ${dc}`
      });

      if (!success && by && by !== c && source?.tags?.includes("spell")) for (const f of by.features) if (f.onSpellSaveFailed) await f.onSpellSaveFailed(this, by, c, source);
      c._lastSave = { success, spell: !!source?.tags?.includes("spell") };
      return { success, total: info.total };
    }

    failChance(c, ability, dc, against = null, by = null, origin = null) {
      if (against && R().conditionImmune(c, against)) return 0;
      const ctx = this.saveContext(c, ability, dc, against, by, null, origin);
      if (ctx.autoFail) return 1;
      const flat = ctx.flatBonus.reduce((s, b) => s + b.value, 0);
      return 1 - D().chanceToMeet({ bonus: R().saveBonus(c, ability) + flat, needed: dc, mode: ctx.rollMode, extraDice: ctx.bonusDice.map(b => b.expr) });
    }

    addEffect(target, key, { source, ends = null, data = {} } = {}) {
      if (target.template?.illusory) return null;

      if (key === "exhaustion" && !data._direct) return this.addExhaustion(target, data.level || 1, source);
      const def = Arena.Effects.def(key);

      if (def.magicSleep && R().sleepless(target)) {
        this.log(`${target.name} can't be put to sleep by magic.`, { kind: "save" });
        return null;
      }
      if (def.condition && R().conditionImmune(target, def.conditionKey || key)) {
        this.log(`${target.name} is immune to being ${def.name}.`, { kind: "save" });
        return null;
      }

      if (def.condition && source && source !== target && (R().hookSources(target).some(({ owner, effect }) => owner.blocksConditionFrom?.(source, def.conditionKey || key, effect)) || this.zones.some(z => z.blocksConditionFrom?.(this, target, source, def.conditionKey || key)))) {
        this.log(`${target.name} is protected from being ${def.name} by ${source.name}.`, { kind: "save" });
        return null;
      }
      if (source && source !== target) this.touchedDuringTimeStop(source, target);

      const ward = source && source !== target && def.tone === "bad" && this.globeBlocks(target);
      if (ward) {
        this.log(`The ${ward.name} keeps ${def.name} from ${target.name}.`, { actor: target });
        return { key, sourceId: source.id, ownerId: target.id, ends, data, blocked: true };
      }

      if (source && source !== target && this.immuneToSpell(target, this.spellContext()?.id)) {
        this.log(`${target.name} is immune to ${this.spellContext().name}.`, { actor: target });
        return { key, sourceId: source.id, ownerId: target.id, ends, data, blocked: true };
      }

      if (def.condition && !ends) { const same = target.effects.find(e => e.key === key && !e.ends); if (same) return same; }
      target.effects = target.effects.filter(e => !(e.key === key && e.sourceId === source?.id));
      const effect = { key, sourceId: source?.id || null, ownerId: target.id, ends, data };

      const sp = this.spellContext();
      if (sp && !sp.instant) effect.spell = sp;

      if (def.incapacitated && target.concentration && source !== target) this.endConcentration(target, `${def.name}`);
      target.effects.push(effect);

      for (const f of target.features || []) f.onEffectAdded?.(this, target, effect);
      this.changed();
      return effect;
    }

    reduceAbility(c, ability, amount, source = null) {
      if (!amount || c.dead) return;
      const before = c.abilities[ability] || 0;
      c.abilities[ability] = Math.max(0, before - amount);
      (c._abilityLost = c._abilityLost || {})[ability] = (c._abilityLost[ability] || 0) + before - c.abilities[ability];
      this.log(`${c.name}'s ${R().ABILITY_NAMES[ability]} drops by ${amount} to ${c.abilities[ability]}.`, { actor: source || c });
      if (c.abilities[ability] === 0) { this.kill(c, `${c.name} dies as its ${R().ABILITY_NAMES[ability]} reaches 0.`); return; }
      if (R().overloaded(c) && c._wasOverloaded !== true) this.log(`${c.name} can no longer bear its load: Speed 5 ft.`, { actor: c });
      c._wasOverloaded = R().overloaded(c);
      this.changed();
    }

    restoreAbility(c, ability) {
      const n = c._abilityLost?.[ability] || 0;
      if (!n) return;
      c.abilities[ability] += n;
      delete c._abilityLost[ability];
      c._wasOverloaded = R().overloaded(c);
      this.log(`${c.name}'s ${R().ABILITY_NAMES[ability]} is restored to ${c.abilities[ability]}.`, { actor: c });
      this.changed();
    }

    reduceMaxHp(c, amount, source = null, opts = {}) {
      if (c.dead) return 0;
      const n = Math.min(amount, c.maxHp - (opts.min || 0));
      if (!(n > 0)) return 0;
      c.maxHp -= n; c.hp = Math.min(c.hp, c.maxHp);
      c._maxHpLost = (c._maxHpLost || 0) + n;
      if (c.maxHp <= 0) this.kill(c, `${c.name}'s Hit Point maximum drops to 0, and it dies.`);
      this.changed();
      return n;
    }

    restoreMaxHp(c) {
      const n = c._maxHpLost || 0;
      if (!n) return;
      c.maxHp += n; c._maxHpLost = 0;
      this.log(`${c.name}'s Hit Point maximum is restored (+${n}).`, { actor: c });
      this.changed();
    }

    rollHitDice(c, n, opts = {}) {
      const die = c.hitDice?.die || 8;
      if (R().effectDefs(c).some(x => x.def.maxHitDice)) return { total: n * die, text: `${n} × ${die} (maximum: Potion of Vitality)` };
      return D().roll(`${n}d${die}`, opts);
    }

    addExhaustion(c, levels = 1, source = null) {
      if (c.dead || levels <= 0) return null;
      if (R().conditionImmune(c, "exhaustion")) { this.log(`${c.name} is immune to Exhaustion.`, { kind: "save" }); return null; }
      let e = c.effects.find(x => x.key === "exhaustion");
      if (e) e.data.level = (e.data.level || 1) + levels;
      else e = this.addEffect(c, "exhaustion", { source: source || c, data: { level: levels, _direct: true } });
      const n = e.data.level;
      if (n >= 6) { this.kill(c, `${c.name} reaches Exhaustion level 6 and dies.`); return e; }
      this.log(`${c.name} gains ${levels === 1 ? "a level" : `${levels} levels`} of Exhaustion (now ${n}).`, { actor: source || c });
      this.changed();
      return e;
    }

    removeExhaustion(c, levels = Infinity) {
      const e = c.effects.find(x => x.key === "exhaustion");
      if (!e) return 0;
      const lost = Math.min(levels, e.data.level || 1);
      e.data.level = (e.data.level || 1) - lost;
      if (e.data.level <= 0) this.removeEffect(c, e);
      this.log(`${c.name} ${e.data.level <= 0 ? "is no longer Exhausted" : `loses ${lost} level${lost === 1 ? "" : "s"} of Exhaustion (now ${e.data.level})`}.`, { actor: c });
      this.changed();
      return lost;
    }

    removeEffect(target, keyOrEffect) {
      const owner = target || this.byId(keyOrEffect?.ownerId);
      if (!owner) return;
      const gone = owner.effects.filter(e => (typeof keyOrEffect === "string" ? e.key === keyOrEffect : e === keyOrEffect));
      owner.effects = owner.effects.filter(e => !gone.includes(e));
      for (const e of gone) Arena.Effects.def(e.key).onRemove?.(this, owner, e);
      for (const e of gone) this.endLinked(owner, e);
      this.changed();
    }

    endLinked(owner, gone) {
      const linked = owner.effects.filter(x => x.data?.whileEffect === gone.key && x.sourceId === gone.sourceId && !owner.effects.some(y => y !== x && y.key === gone.key && y.sourceId === gone.sourceId));
      for (const x of linked) this.removeEffect(owner, x);
    }

    startConcentration(caster, name, links) {
      this.endConcentration(caster, `switching to ${name}`);
      caster.concentration = { name, links: links.filter(l => l.effect), spell: this.spellContext() };
      this.changed();
    }

    endConcentration(caster, why = "") {
      const conc = caster.concentration;
      if (!conc || conc.ending) return;
      conc.ending = true;
      for (const { target, effect } of conc.links) this.removeEffect(target, effect);
      const gone = this.zones.filter(z => z.concentration && z.ownerId === caster.id);
      this.zones = this.zones.filter(z => !gone.includes(z));
      for (const z of gone) this.zoneGone(z);
      caster.concentration = null;
      this.log(`${caster.name} stops concentrating on ${conc.name}${why ? ` (${why})` : ""}.`, { actor: caster });
      this.changed();
    }

    async concentrationCheck(c, damage, attacker = null) {
      if (c.concentration?.unbreakable) return;
      const dc = Math.min(30, Math.max(10, Math.floor(damage / 2)));

      const disReason = attacker?.features.find(f => f.breaksConcentration)?.name || null;
      const save = await this.savingThrow(c, "con", dc, { label: `concentration on ${c.concentration.name}`, against: "concentration", disReason, advReason: c.concentration.extended ? "Extended Spell" : null });
      if (!save.success) this.endConcentration(c, "concentration broken");
    }
  }

  Battle.BACK = "__back__";
  Arena.Battle = Battle;
})();
