(function () {
  "use strict";
  const R = () => Arena.Rules, G = () => Arena.Geometry;

  const TRAINED = new Set(["riding-horse", "warhorse", "draft-horse", "pony", "mule", "camel", "elephant", "mastiff", "warhorse-skeleton", "phantom-steed", "otherworldly-steed"]);
  const STEER = ["dash", "disengage", "dodge"];

  const Mounts = {
    TRAINED,

    trained: m => !!(m.template?.trainedMount || TRAINED.has(m.template?.id) || TRAINED.has(m.templateId)),

    canBeRider(c) {
      if (c.kind === "hero" || c.template?.canRide) return true;
      const type = String(c.template?.type || "").toLowerCase();
      if (/humanoid|goblinoid/.test(type)) return true;
      return /\b(fey|fiend|celestial|giant|undead)\b/.test(type) && (c.abilities?.int ?? 0) >= 6;
    },

    canRide(rider, mount, all = []) {
      if (!mount || mount === rider) return "Not a mount";
      if (!Mounts.canBeRider(rider)) return "Can't ride";
      if (mount.team !== rider.team) return "Not willing (not on your side)";
      if (mount.kind === "hero") return "Heroes don't serve as mounts";
      if (mount.template?.inert) return "Not a creature";
      if (mount.dead || mount.hp <= 0) return "Down";
      if (R().sizeRank(mount) <= R().sizeRank(rider)) return "Must be at least one size larger than the rider";
      if (mount.mountedOn) return "It's riding something itself";
      if (all.some(o => o !== rider && !o.dead && o.mountedOn === mount.id)) return "Already has a rider";
      if (all.some(o => !o.dead && o.mountedOn === rider.id)) return "Someone is riding you";
      return true;
    }
  };
  Arena.Mounts = Mounts;

  Arena.Effects.add({
    mounted: {
      name: "Mounted", tone: "good",
      label: e => e.data.label,
      text: "Riding a mount: shares its space and moves with it."
    }
  });

  const P = Arena.Battle.prototype;
  const ownMap = P.movementMapFor, ownMoveAlong = P.moveAlong, ownMovementLeft = P.movementLeft, ownActionsOf = P.actionsOf,
    ownReactionMove = P.reactionMove, ownStaysAloft = P.staysAloft, ownChanged = P.changed, ownResolveFalls = P.resolveFalls,
    ownAddEffect = P.addEffect, ownCanUse = P.canUse;

  Object.assign(P, {

    mountOf(c) {
      if (!c?.mountedOn) return null;
      const m = this.byId(c.mountedOn);
      return m && !m.dead ? m : null;
    },

    riderOf(m) { return m ? this.combatants.find(o => !o.dead && o.mountedOn === m.id) || null : null; },

    controlledMount(c) { const m = this.mountOf(c); return m && c.mountControl === "controlled" ? m : null; },

    isControlledMount(m) { const r = this.riderOf(m); return !!r && r.mountControl === "controlled"; },

    mover(c) { return this.controlledMount(c) || c; },

    actingNow(c) { const cur = this.current(); return cur === c || (!!cur && this.controlledMount(cur) === c && !!c.turn); },

    canMount(rider, mount) {
      const ok = Mounts.canRide(rider, mount, this.combatants);
      if (ok !== true) return ok;
      if (!R().isActive(mount) || R().isIncapacitated(mount)) return "It can't carry you right now";
      if (this.distance({ x: rider.x, y: rider.y, z: rider.z, size: rider.size }, mount) > 5) return "Not within 5 feet";
      return true;
    },

    mountCost(c) { return Math.floor(R().speed(c) / 2); },

    async mountUp(rider, mount, control = Mounts.trained(mount) ? "controlled" : "independent", { pay = true } = {}) {
      if (pay && rider.turn) rider.turn.moved += this.mountCost(rider);
      rider.mountedOn = mount.id;
      rider.mountControl = control === "controlled" && Mounts.trained(mount) ? "controlled" : "independent";
      this.syncRider(rider, mount);
      rider._mountEffect = ownAddEffect.call(this, rider, "mounted", { source: rider, data: { label: `Riding ${mount.name}` } });
      if (rider.mountControl === "controlled") {

        mount.initiative = rider.initiative;
        this.placeAfter(mount, rider);
        if (rider.turn && this.current() === rider && !mount.turn) await this.startSteedTurn(rider, mount);
      }
      if (pay) this.log(`${rider.name} mounts ${mount.name}${rider.mountControl === "controlled" ? " and takes the reins" : ", which acts on its own"}.`, { actor: rider });
      this.changed();
    },

    async startSteedTurn(rider, mount) {
      mount._turnWith = rider.id;
      mount._steedRound = this.round;
      await this.startTurn(mount);
    },

    async endSteedTurn(rider) {
      const m = this.combatants.find(o => o._turnWith === rider.id && o.turn);
      if (!m) return;
      if (!this.over && !this.aborted && !m.dead && R().isActive(m) && !R().isIncapacitated(m) && this.controlledMount(rider) === m && (rider.hp <= 0 || R().isIncapacitated(rider))) {
        this.log(`${m.name} acts on its own while ${rider.name} can't direct it.`, { actor: m });
        m._freeTurn = true;
        try { await Arena.AI.takeTurn(this, m); } finally { m._freeTurn = false; }
      }
      if (!m.dead && m.turn) await this.endTurn(m);
      m._turnWith = null;
    },

    placeAfter(c, after) {
      const i = this.order.indexOf(c);
      if (i >= 0) this.order.splice(i, 1);
      const j = this.order.indexOf(after);
      this.order.splice(j >= 0 ? j + 1 : this.order.length, 0, c);
    },

    async dismount(rider, spot = null, { prone = false, why = "" } = {}) {
      const mount = this.byId(rider.mountedOn);
      const control = rider.mountControl;
      if (mount) { rider._lastMount = mount.id; rider._lastControl = control; }
      this.clearMount(rider);
      const p = spot || this.dismountSpots(rider, mount)[0] || (mount && this.nearestFreeSquare(rider));
      if (p) { rider.x = p.x; rider.y = p.y; }
      this.log(`${rider.name} ${prone ? "falls off" : "gets off"}${mount ? ` ${mount.name}` : ""}${why ? ` (${why})` : ""}.`, { actor: rider });
      if (prone && !R().hasEffect(rider, "prone")) ownAddEffect.call(this, rider, "prone", { source: rider });

      if (mount && control === "controlled" && mount.turn && mount._turnWith === rider.id && !mount.dead) { await this.endTurn(mount); mount._turnWith = null; }
      this.changed();
      await this.afterMove(rider);
    },

    clearMount(rider) {
      delete rider.mountedOn;
      delete rider.mountControl;
      delete rider.spaceSize;
      delete rider._mountAt;
      if (rider._mountEffect) { rider.effects = rider.effects.filter(e => e !== rider._mountEffect); rider._mountEffect = null; }
      rider.effects = rider.effects.filter(e => e.key !== "mounted");
    },

    dismountSpots(rider, mount = this.mountOf(rider)) {
      if (!mount) return [];
      const z = mount.z || 0, me = { x: rider.x, y: rider.y, size: rider.size };
      const saved = rider.spaceSize; delete rider.spaceSize;
      const saveMount = rider.mountedOn; delete rider.mountedOn;
      try {
        const out = [];
        for (const r of [1, 2]) for (const p of G().ring(mount.x, mount.y, r)) {
          if (G().footprint(p.x, p.y, rider.size).some(cell => G().covers(mount, cell.x, cell.y))) continue;
          if (this.distance({ x: p.x, y: p.y, z, size: rider.size }, mount) > 5) continue;
          if (!this.canStandAt(rider, p.x, p.y, z)) continue;
          if (!out.some(q => q.x === p.x && q.y === p.y)) out.push({ x: p.x, y: p.y });
        }
        return out.sort((a, b) => this.distance({ ...a, size: rider.size }, me) - this.distance({ ...b, size: rider.size }, me));
      } finally { if (saved) rider.spaceSize = saved; if (saveMount) rider.mountedOn = saveMount; }
    },

    syncRider(r, m) {
      r.x = m.x; r.y = m.y; r.z = m.z || 0;
      r.spaceSize = m.size;
      r._mountAt = { x: m.x, y: m.y, z: m.z || 0 };
    },

    syncRiders() {
      for (const r of this.combatants) {
        if (!r.mountedOn) continue;
        const m = this.byId(r.mountedOn);
        if (r.dead) { this.clearMount(r); continue; }
        if (!m || m.dead) { this.queueMountCheck(r, "gone", m); continue; }
        const at = r._mountAt;
        if (at && (r.x !== at.x || r.y !== at.y) && m.x === at.x && m.y === at.y) {

          this.clearMount(r);
          if (!this.canStandAt(r, r.x, r.y, r.z || 0)) { const p = this.nearestFreeSquare(r); if (p) { r.x = p.x; r.y = p.y; } }
          this.log(`${r.name} is no longer riding ${m.name}.`, { actor: r });
          continue;
        }
        const moved = at && (m.x !== at.x || m.y !== at.y || (m.z || 0) !== at.z);
        if (moved && !m._steady) this.queueMountCheck(r, "moved", m);
        if (R().sizeRank(m) <= R().sizeRank(r)) this.queueMountCheck(r, "size", m);
        this.syncRider(r, m);
      }
    },

    queueMountCheck(rider, why, mount) {
      this._mountChecks = this._mountChecks || [];
      if (this._mountChecks.some(q => q.rider === rider)) return;
      this._mountChecks.push({ rider, why, mount });
    },

    async resolveMountChecks() {
      while (this._mountChecks?.length) {
        const { rider, why, mount } = this._mountChecks.shift();
        if (rider.dead || !rider.mountedOn) continue;
        if (why === "size") { await this.dismount(rider, null, { why: `${mount.name} is no longer big enough to carry them` }); continue; }

        if (why !== "gone" && rider.features.some(f => f.keepsSaddle) && !R().isIncapacitated(rider)) {
          if (why === "proneRider" && R().hasEffect(rider, "prone")) this.removeEffect(rider, "prone");
          this.log(`${rider.name}'s Saddle of the Cavalier keeps them mounted.`, { actor: rider });
          continue;
        }
        const label = why === "gone" ? `${mount?.name || "the mount"} going down` : why === "proneRider" ? "being knocked Prone while mounted" : why === "proneMount" ? `${mount.name} being knocked Prone` : `${mount.name} being moved`;
        const save = await this.savingThrow(rider, "dex", 10, { label: `staying mounted (${label})` });
        if (why === "gone") { await this.dismount(rider, null, { prone: !save.success, why: mount?.dead === false ? "" : "the mount is gone" }); continue; }
        if (!save.success) { await this.dismount(rider, null, { prone: true }); continue; }
        if (why === "proneRider" && R().hasEffect(rider, "prone")) {
          this.removeEffect(rider, "prone");
          this.log(`${rider.name} keeps their seat and isn't knocked Prone.`, { actor: rider });
        } else this.log(`${rider.name} stays in the saddle.`, { actor: rider });
      }
    },

    ridingActions(c) {
      const A = (c._rideActs = c._rideActs || {});
      const out = [];
      const m = this.mountOf(c);
      if (m) {
        out.push(A.dismount = A.dismount || {
          id: "dismount", name: "Dismount", cost: "free", tags: ["movement", "mount"], target: { type: "none" },
          text: "Get off your mount into a free space within 5 ft of it. Costs half your Speed.",
          summary: a => `${this.mountCost(a)} ft of your own movement`,
          usable: (b, a) => {
            if (!b.mountOf(a)) return "Not mounted";
            if (R().speed(a) <= 0) return "Your Speed is 0";
            if (ownMovementLeft.call(b, a) < b.mountCost(a)) return `Needs ${b.mountCost(a)} ft of your own movement`;
            return b.dismountSpots(a).length ? true : "No free space next to the mount";
          },
          async run(b, a) {
            const spots = b.dismountSpots(a);
            const p = await b.pickSquare(a, {
              title: "Dismount", text: "Pick where to land, within 5 ft of your mount.",
              valid: (x, y) => spots.some(s => s.x === x && s.y === y) ? true : "Not a free space next to the mount",
              ai: () => spots[0]
            });
            if (!p) return;
            a.turn.moved += b.mountCost(a);
            await b.dismount(a, p);
          },
          estimate: () => 0
        });
        if (this.controlledMount(c)) {
          A.steer = A.steer || {};
          for (const id of STEER) {
            const base = this.actionsOf(m).find(x => x.id === id);
            if (!base) continue;
            const key = `${m.id}:${id}`;
            out.push(A.steer[key] = A.steer[key] || {
              id: `mount-${id}`, name: `Mount: ${base.name}`, cost: "free", tags: ["mount", ...(id === "disengage" ? ["disengage"] : [])], target: { type: "none" },
              text: `Your mount takes the ${base.name} action (its Action this turn). ${base.text || ""}`,
              summary: () => m.turn ? (m.turn.actionsLeft > 0 ? `${m.name}'s action` : `${m.name} has acted`) : "",
              usable: (b, a) => {
                if (b.controlledMount(a) !== m) return "Not steering it";
                if (!m.turn) return "Not its turn";
                const ok = b.canUse(m, base);
                return ok === true ? true : `${m.name}: ${ok}`;
              },
              async run(b, a) { await b.perform(m, base, {}); },
              estimate: () => 0
            });
          }
        }
      } else if (this.combatants.some(o => o !== c && !o.dead && Mounts.canRide(c, o, this.combatants) === true)) {
        out.push(A.mountUp = A.mountUp || {
          id: "mount-up", name: "Mount", cost: "free", tags: ["movement", "mount"], target: { type: "creature", who: "ally", range: 5 },
          text: "Climb onto a willing creature within 5 ft that is at least one size larger than you. Costs half your Speed. A trained mount (a horse, a mule, your steed) can be controlled: it moves on your turn and can only Dash, Disengage or Dodge. Any other mount acts on its own.",
          summary: a => `${this.mountCost(a)} ft of movement`,
          usable: (b, a) => {
            if (R().speed(a) <= 0) return "Your Speed is 0";
            if (R().hasEffect(a, "prone")) return "Stand up first";
            if (ownMovementLeft.call(b, a) < b.mountCost(a)) return `Needs ${b.mountCost(a)} ft of movement`;
            return true;
          },
          validTarget: (b, a, t) => b.canMount(a, t),
          async run(b, a, sel) {
            const t = sel.targets[0];
            let control = "independent";
            if (Mounts.trained(t)) {
              control = await b.ask(a, {
                title: `Mount ${t.name}`, text: `${t.name} is trained to carry a rider. Control it (it moves on your turn and can only Dash, Disengage or Dodge), or let it act on its own?`,
                options: [{ id: "controlled", label: "Control it", primary: true }, { id: "independent", label: "Let it act on its own" }],
                ai: () => a._lastControl || "controlled"
              });
            }
            await b.mountUp(a, t, control);
          },
          estimate: () => 0
        });
      }
      return out;
    },

    actionsOf(c) {
      const list = ownActionsOf.call(this, c);

      if (!c.mountedOn && !Mounts.canBeRider(c)) return list;
      const extra = this.ridingActions(c);
      return extra.length ? [...list, ...extra] : list;
    },

    movementMapFor(c, maxCost = null, route = {}) {
      const m = this.mountOf(c);
      if (!m) return ownMap.call(this, c, maxCost, route);
      if (c.mountControl === "controlled" && m.turn && R().isActive(m)) return ownMap.call(this, m, maxCost, route);
      return ownMap.call(this, m, 0, route);
    },
    movementLeft(c) {
      const m = this.mountOf(c);
      if (!m) return ownMovementLeft.call(this, c);
      return c.mountControl === "controlled" && m.turn && R().isActive(m) ? ownMovementLeft.call(this, m) : 0;
    },
    async moveAlong(c, path) {
      const m = this.mountOf(c);
      if (m) {
        if (c.mountControl !== "controlled" || !m.turn) return;
        return this.moveAlong(m, path);
      }
      c._steady = true;
      try { return await ownMoveAlong.call(this, c, path); } finally { c._steady = false; }
    },
    async reactionMove(c, feet, o = {}) {
      if (this.mountOf(c)) return false;
      c._steady = true;
      try { return await ownReactionMove.call(this, c, feet, o); } finally { c._steady = false; }
    },
    staysAloft(c) {
      if (this.mountOf(c)) return true;
      return ownStaysAloft.call(this, c);
    },
    changed() {
      if (!this._syncingRiders) {
        this._syncingRiders = true;
        try { this.syncRiders(); } finally { this._syncingRiders = false; }
      }
      return ownChanged.call(this);
    },
    async resolveFalls() {
      await this.resolveMountChecks();
      await ownResolveFalls.call(this);
      if (this._mountChecks?.length) { await this.resolveMountChecks(); await ownResolveFalls.call(this); }
    },
    addEffect(target, key, opts = {}) {
      const had = key === "prone" && R().hasEffect(target, "prone");
      const e = ownAddEffect.call(this, target, key, opts);
      if (key === "prone" && e && !e.blocked && !had && !target.dead) {
        if (this.mountOf(target)) this.queueMountCheck(target, "proneRider", this.mountOf(target));
        const r = this.riderOf(target);
        if (r) this.queueMountCheck(r, "proneMount", target);
      }
      return e;
    },
    canUse(actor, action, opts = {}) {
      if (this.isControlledMount(actor) && !actor._freeTurn && !STEER.includes(action.id) && action.id !== "stand" && action.cost !== "reaction")
        return "A controlled mount can only Dash, Disengage or Dodge";

      if (action.weapon?.twoHandedUnlessMounted && actor.shieldBonus && !this.mountOf(actor) && !R().effectDefs(actor).some(x => x.def.freesHand)) return "Needs two hands unless you're mounted (you hold a shield)";
      return ownCanUse.call(this, actor, action, opts);
    },

    async veer(target, info) {
      const r = this.riderOf(target);
      if (!r || R().isIncapacitated(r) || !R().isActive(r) || !r.features.some(f => f.veer)) return null;
      const pick = await this.ask(r, {
        title: "Veer", text: `${info.attacker.name}'s attack hits ${target.name}. Take the hit yourself instead (${r.features.find(f => f.veer).name})?`,
        options: [{ id: "yes", label: "Take the hit", primary: true }, { id: "no", label: "Let it hit the mount" }],

        ai: () => target.hp / target.maxHp < r.hp / r.maxHp && r.hp > 10 ? "yes" : "no"
      });
      if (pick !== "yes") return null;
      this.log(`${r.name} veers and takes the hit meant for ${target.name}.`, { actor: r });
      return r;
    },

    leapsAside(target) {
      const r = this.riderOf(target);
      return !!r && r.features.some(f => f.leapAside) && !R().isIncapacitated(r) && !R().isIncapacitated(target);
    },

    async setupMounts() {
      for (const r of this.combatants) {
        if (!r.mountedOn) continue;
        const m = this.byId(r.mountedOn);
        delete r.mountedOn;
        if (!m || Mounts.canRide(r, m, this.combatants) !== true) continue;
        r._rodeOnce = true;
        await this.mountUp(r, m, r.mountControl || "controlled", { pay: false });
        this.log(`${r.name} rides ${m.name}${r.mountControl === "controlled" ? "" : " (it acts on its own)"}.`, { actor: r });
      }
    }
  });
})();
