/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, G = () => Arena.Geometry, D = () => Arena.Dice, O = () => Arena.Objects, L = () => Arena.Lights, V = () => Arena.Vision;
  const { base, inRange } = Arena.Spells.builders;
  const cell = p => ({ x: p.x, y: p.y, size: 1 });

  const fighting = (actor, t) => !!t._fought?.has(actor.team);
  const typeOf = c => (c.template?.type || (c.kind === "hero" ? "humanoid" : "")).toLowerCase();
  const isHumanoid = c => /humanoid/.test(typeOf(c));
  const sees = (battle, a, t) => !V() || V().canSee(battle, a, t);

  async function compelMove(battle, c, from, away) {
    if (!c.turn || c.dead || !R().isActive(c)) return;
    const dist = p => battle.distance({ ...c, x: p.x, y: p.y, z: p.z ?? c.z }, from);
    let best = null, bestD = battle.distance(c, from);
    if (!(away === false && bestD <= 5) && R().speed(c) > 0) {
      const map = battle.movementMapFor(c);
      for (const p of map.spaces()) {
        if ((p.x === c.x && p.y === c.y && (p.z ?? c.z) === c.z) || !map.canStop(p.x, p.y, p.z)) continue;
        const d = dist(p);
        if (away ? d > bestD : d < bestD) { best = p; bestD = d; }
      }
      if (best) await battle.moveAlong(c, map.pathTo(best.x, best.y, best.z ?? c.z));
    }
    if (c.turn) c.turn.moved = Math.max(c.turn.moved, 9999);
  }

  const doorAt = (battle, p) => { const d = p && battle.grid.doorAt?.(p.x, p.y); return d && d.kind === "door" ? d : null; };
  const lightAt = (battle, p) => p ? L()?.at(battle.grid, p.x, p.y) : null;

  function canSwing(battle, actor, d, { closeOnly = false } = {}) {
    if (!O().shutTo || !d) return "Not a door";
    if (d.immovable && !(d.immovable.team === actor.team || d.immovable.by === actor.id)) return `Held fast (${d.immovable.name || "magic"})`;
    if (d.open) return O().occupied(battle, d) ? "Someone is in the doorway" : true;
    if (closeOnly) return "Already shut";
    if (d.barred) return "Barred";
    if (O().shutTo(battle, actor, d)) return "Locked";
    return true;
  }
  const relightable = l => !!L()?.TYPES[l.type]?.relight;
  function farOff(battle, actor, p, range) { return G().distanceFt(actor, cell(p)) <= range ? true : `Out of range (${range} ft)`; }
  function swing(battle, actor, d, how) {
    O().setOpen(battle, null, d, !d.open);
    battle.log(`${how}: the ${O().name(d).toLowerCase()} ${d.open ? "swings open" : "slams shut"}.`, { actor });
  }
  function setLit(battle, actor, l, lit, how) {
    l.lit = lit;
    battle.grid.rev++;
    battle.changed?.();
    battle.log(`${how}: the ${L().name(l).toLowerCase()} ${lit ? "flares alight" : "goes out"}.`, { actor });
  }

  const handPoint = {
    pointLabel: o => o?.kind === "light" ? `Mage Hand: put out the ${L().name(o).toLowerCase()}` : o?.kind === "door" ? `Mage Hand: ${o.open ? "close" : "open"} the door` : "Mage Hand",
    validPoint(battle, actor, p) {
      const r = farOff(battle, actor, p, 30);
      if (r !== true) return r;
      const d = doorAt(battle, p);
      if (d) return canSwing(battle, actor, d);
      const l = lightAt(battle, p);
      if (l) return !l.lit ? "Not lit" : relightable(l) ? true : "Too big for the hand to put out";
      return "Choose a door or a small light";
    },
    async handRun(battle, actor, p) {
      const d = doorAt(battle, p);
      if (d) return swing(battle, actor, d, "The spectral hand pushes");
      const l = lightAt(battle, p);
      if (l) setLit(battle, actor, l, false, "The spectral hand pinches it out");
    }
  };

  const KINDS = ["aberration", "beast", "celestial", "construct", "dragon", "elemental", "fey", "fiend", "giant", "humanoid", "monstrosity", "ooze", "plant", "undead"];
  const asSource = (battle, e) => battle.byId(e.sourceId);

  Arena.Effects.add({
    enthralled: {
      name: "Enthralled", tone: "bad",
      text: "Distracted by the caster's words (Enthrall): −10 to Wisdom (Perception) checks.",
      checkMods(ctx) { if (ctx.skill === "perception") ctx.flatBonus.push({ value: -10, label: "Enthrall" }); }
    },

    antipathyAura: {
      name: "Antipathy/Sympathy", tone: "good",
      describe: e => `${e.data.mode === "sympathy" ? "Sympathy" : "Antipathy"}: ${e.data.kind} within 120 ft are ${e.data.mode === "sympathy" ? "drawn to" : "driven from"} it.`,
      text: "Creatures of the chosen type that start their turn within 120 ft make a Wisdom save or are driven away (antipathy) or drawn in (sympathy).",
      async allyTurnStart(battle, c, owner, e) { await auraTurn(battle, c, owner, e); },
      async enemyTurnStart(battle, c, owner, e) { await auraTurn(battle, c, owner, e); }
    },
    antipathyFear: {
      name: "Antipathy", tone: "bad", condition: true, conditionKey: "frightened",
      text: "Frightened (Antipathy): it spends its movement getting as far from the target as it can. Ending a turn more than 120 ft away gives a new Wisdom save.",
      attackerMods(ctx) { ctx.dis("Frightened (Antipathy)"); },
      checkMods(ctx) { ctx.dis("Frightened (Antipathy)"); },
      async onTurnEnd(battle, c, e) { await leaveSave(battle, c, e, "far"); }
    },
    sympathyCharm: {
      name: "Sympathy", tone: "bad", condition: true, conditionKey: "charmed",
      text: "Charmed (Sympathy): it spends its movement coming as close to the target as it can, and doesn't move away once next to it. Ending a turn more than 120 ft away, or being hurt by the target, gives a new Wisdom save.",
      attackerMods(ctx, e) { if (ctx.target.id === e.data.targetId) ctx.dis("Charmed (Sympathy)"); },
      async onTurnEnd(battle, c, e) { await leaveSave(battle, c, e, "far"); },
      async onDamaged(battle, c, dealt, opts, e) { if (opts.attacker?.id === e.data.targetId) await leaveSave(battle, c, e, "hurt"); }
    },

    geased: {
      name: "Geas", tone: "bad", condition: true, conditionKey: "charmed", curse: true,
      text: "Charmed by a Geas not to fight the caster's side: the first time it attacks, damages or forces a save on one of them, it takes 5d10 Psychic damage.",
      attackerMods(ctx, e) { if (ctx.target.id === e.sourceId) ctx.dis("Charmed (Geas)"); },
      async onHostileAct(battle, c, other, e) {
        if (e.data.paid || other.team !== e.data.team) return;
        e.data.paid = true;
        const r = D().roll("5d10");
        battle.log(`${c.name} defies the Geas and is wracked with pain!`, { actor: c });
        await battle.dealDamage(c, r.total, "psychic", { detail: `Geas: ${r.text}` });
      }
    },

    magicJarSoul: {
      name: "Magic Jar", tone: "good", speedZero: true, noReactions: true, noAttacks: true,
      onlyActions: ["magic-jar-possess", "magic-jar-body"],
      text: "Your soul is in the container (Magic Jar): your body is catatonic. Your only action: possess a Humanoid within 100 ft, or return to your body.",
      grantsActions: (e, c) => [
        {
          id: "magic-jar-possess", name: "Magic Jar: possess a body", cost: "action", tags: ["spell-rider"],
          target: { type: "creature", who: "any", range: 100 },
          text: "Project your soul into a Humanoid you can see within 100 ft. It makes a Charisma save; on a failure you control its body and its soul is trapped in the container.",
          validTarget(battle, actor, t) {
            if (t === actor || t.dead || !R().isActive(t)) return "Not a living body";
            if (!isHumanoid(t)) return "Only Humanoids";
            if (G().distanceFt(actor, t) > 100) return "More than 100 ft away";
            if (!sees(battle, actor, t)) return "Can't see it";
            if (warded(battle, t)) return "Warded (Protection from Evil and Good / Magic Circle)";
            if (e.data.tried?.includes(t.id)) return "Already resisted you (24 hours)";
            if (t.effects.some(x => x.key === "possessedHost")) return "Already possessed";
            return true;
          },
          async run(battle, actor, sel) { await possess(battle, actor, sel.targets[0], e); },
          estimate: (battle, actor, sel) => { const t = sel.targets?.[0]; return t && battle.hostile(actor, t) ? 4 + Math.max(0, t.hp) / 3 : 0; }
        },
        {
          id: "magic-jar-body", name: "Magic Jar: return to your body", cost: "action", tags: ["spell-rider"], target: { type: "none" },
          text: "Your soul returns to your body, ending the spell.",
          async run(battle, actor) { battle.removeEffect(actor, e); battle.log(`${actor.name}'s soul returns to its body: Magic Jar ends.`, { actor }); },
          estimate: () => 0
        }
      ]
    },
    magicJarEmpty: {
      name: "Magic Jar (body empty)", tone: "bad", incapacitated: true, speedZero: true,
      describe: e => `Its soul is possessing someone else (Magic Jar).`,
      text: "Its soul is possessing another body (Magic Jar): this body lies catatonic."
    },
    possessedHost: {
      name: "Possessed", tone: "bad", condition: true, conditionKey: "charmed",
      text: "Possessed (Magic Jar): the caster controls this body; its own soul is trapped in the container.",
      describe: e => `Possessed by ${e.data.casterName} (Magic Jar).`,
      grantsActions: (e, c) => [{
        id: "magic-jar-leave", name: "Magic Jar: return to the container", cost: "action", tags: ["spell-rider"], target: { type: "none" },
        text: "Magic action: leave this body and go back into the container (within 100 ft); its soul returns to it.",
        usable(battle, actor) {
          const caster = battle.byId(e.data.casterId);
          if (!caster || caster.dead) return "Your body is dead: you have nowhere to go";
          return G().distanceFt(actor, caster) <= 100 ? true : "The container is more than 100 ft away";
        },
        async run(battle, actor) {
          const caster = battle.byId(e.data.casterId);
          battle.removeEffect(actor, e);
          battle.log(`${caster.name}'s soul leaves ${actor.name} and returns to the container.`, { actor: caster });
        },
        estimate: () => 0
      }],
      onRemove(battle, c, e) {
        c.team = e.data.team;
        c.controller = e.data.controller;
        const caster = battle.byId(e.data.casterId);
        if (caster && !caster.dead) {
          for (const x of [...caster.effects]) if (x.key === "magicJarEmpty") battle.removeEffect(caster, x);
          if (c.dead) {

            const dc = e.data.dc, roll = D().die(20), total = roll + R().saveBonus(caster, "cha");
            const near = G().distanceFt(c, caster) <= 100;
            if (total >= dc && near) {
              battle.log(`${c.name} dies; ${caster.name}'s soul flees back to the container.`, { actor: caster, detail: `Charisma save ${roll} + ${total - roll} = ${total} vs DC ${dc}` });
              battle.addEffect(caster, "magicJarSoul", { source: caster, data: { tried: e.data.tried || [] } });
            } else {
              battle.log(`${c.name} dies, and ${caster.name}'s soul dies with it.`, { actor: caster, detail: near ? `Charisma save ${roll} + ${total - roll} = ${total} vs DC ${dc}` : "the container is more than 100 ft away" });
              battle.kill(caster, `${caster.name} dies (Magic Jar).`);
            }
          } else battle.addEffect(caster, "magicJarSoul", { source: caster, data: { tried: e.data.tried || [] } });
        }
        battle.checkVictory?.();
      }
    },

    imprisoned: {
      name: "Imprisoned", tone: "bad", incapacitated: true, speedZero: true, untargetable: true, noTeleport: true, outOfFight: true, dispelSlot: 9,
      describe: e => `Imprisoned (${e.data.how}).`,
      text: "Imprisoned (Imprisonment): out of the fight until the spell ends. Only Dispel Magic with a level 9 slot ends it."
    },

    imprisonedChains: {
      name: "Imprisoned in chains", tone: "bad", unmovable: true, noTeleport: true, dispelSlot: 9,
      text: "Chained (Imprisonment): Restrained, and nothing can move it. Only Dispel Magic with a level 9 slot ends it.",
      onRemove(battle, c, e) { for (const x of c.effects.filter(x => x.key === "restrained" && x.data?.imprisoned)) battle.removeEffect(c, x); }
    },
    imprisonedSlumber: {
      name: "Imprisoned in slumber", tone: "bad", outOfFight: true, noTeleport: true, dispelSlot: 9,
      text: "In an endless slumber (Imprisonment): Unconscious and can't be woken. Only Dispel Magic with a level 9 slot ends it.",
      onRemove(battle, c, e) { for (const x of c.effects.filter(x => x.key === "unconscious" && x.data?.imprisoned)) battle.removeEffect(c, x); }
    },

    mageHand: {
      name: "Mage Hand", tone: "good",
      text: "A spectral hand is at your command: as a Magic action it opens or shuts a door within 30 ft or puts out a small light.",
      grantsActions: (e, c) => [{
        id: "mage-hand-use", name: "Mage Hand: use the hand", cost: "action", tags: ["spell-rider"], target: { type: "point" },
        text: "Magic action: the hand moves and opens or closes a door within 30 ft (not locked or barred), or puts out a torch, lamp, lantern or candles.",
        pointLabel: handPoint.pointLabel, validPoint: handPoint.validPoint,
        async run(battle, actor, sel) { await handPoint.handRun(battle, actor, sel.point); },
        estimate: () => 0
      }]
    }
  });

  const warded = (battle, t) => R().hasEffect(t, "protectedEvilGood") || battle.zones.some(z => /magic circle/i.test(z.name || "") && battle.inZone(z, t));

  async function possess(battle, actor, t, soul) {
    const dc = Arena.Spells.byId["magic-jar"].casting(actor).dc;
    const tried = [...(soul.data.tried || [])];
    const s = await battle.savingThrow(t, "cha", dc, { label: "Magic Jar", by: actor });
    if (s.success) {
      tried.push(t.id);
      soul.data.tried = tried;
      battle.log(`${t.name} resists ${actor.name}'s soul.`, { actor });
      return;
    }
    battle.removeEffect(actor, soul);
    battle.addEffect(actor, "magicJarEmpty", { source: actor, data: { hostId: t.id } });
    battle.addEffect(t, "possessedHost", { source: actor, data: { casterId: actor.id, casterName: actor.name, team: t.team, controller: t.controller, dc, tried } });
    t.team = actor.team;
    t.controller = actor.controller;
    battle.log(`${actor.name}'s soul takes over ${t.name}'s body!`, { actor });
    battle.checkVictory?.();
  }

  async function auraTurn(battle, c, owner, e) {
    if (c.dead || !R().isActive(c) || owner.dead) return;
    const hold = c.effects.find(x => (x.key === "antipathyFear" || x.key === "sympathyCharm") && x.data.targetId === owner.id);
    if (!hold) {
      if (!new RegExp(e.data.kind).test(typeOf(c)) || G().distanceFt(c, owner) > 120) return;
      if ((c._antipathyImmune?.[owner.id] ?? -99) > battle.round) return;
      const s = await battle.savingThrow(c, "wis", e.data.dc, { label: e.data.mode === "sympathy" ? "Sympathy" : "Antipathy", against: e.data.mode === "sympathy" ? "charmed" : "frightened", by: owner });
      if (s.success) { (c._antipathyImmune ||= {})[owner.id] = battle.round + 10; return; }
      battle.addEffect(c, e.data.mode === "sympathy" ? "sympathyCharm" : "antipathyFear", { source: owner, data: { targetId: owner.id, dc: e.data.dc } });
      battle.log(`${c.name} is ${e.data.mode === "sympathy" ? "drawn irresistibly to" : "filled with loathing for"} ${owner.name}.`, { actor: c });
    }
    battle.log(`${c.name} must ${e.data.mode === "sympathy" ? "move toward" : "flee from"} ${owner.name}.`, { actor: c });
    await compelMove(battle, c, owner, e.data.mode !== "sympathy");
  }

  async function leaveSave(battle, c, e, why) {
    const owner = battle.byId(e.data.targetId);
    if (!c.effects.includes(e)) return;
    if (!owner || owner.dead) { battle.removeEffect(c, e); return; }
    if (why === "far" && G().distanceFt(c, owner) <= 120) return;
    const s = await battle.savingThrow(c, "wis", e.data.dc, { label: Arena.Effects.def(e.key).name, by: owner });
    if (!s.success) return;
    battle.removeEffect(c, e);
    (c._antipathyImmune ||= {})[owner.id] = battle.round + 10;
    battle.log(`${c.name} breaks free of ${Arena.Effects.def(e.key).name}.`, { actor: c });
  }

  const longCast = what => function () { return this.itemUid ? true : `Takes ${what} to cast: not in a fight`; };

  const list = [
    {
      ...base({ name: "Enthrall", level: 2, concentration: true, text: "Concentration. Every creature not on your side within 60 ft that you can see makes a Wisdom save (one already fighting you or your allies succeeds): −10 to Wisdom (Perception) checks while you concentrate, so hidden allies are harder to find." }),
      target: { type: "none" },
      summary(actor) { return `DC ${this.casting(actor).dc} WIS · −10 Perception`; },
      targetsFor: (battle, actor) => battle.combatants.filter(t => t !== actor && !t.dead && R().isActive(t) && battle.hostile(actor, t) && G().distanceFt(actor, t) <= 60 && sees(battle, actor, t)),
      usable(battle, actor) { return this.targetsFor(battle, actor).length ? true : "Nobody within 60 ft to enthrall"; },
      async run(battle, actor) {
        const dc = this.casting(actor).dc, links = [];
        battle.log(`${actor.name} casts Enthrall, weaving a distracting string of words.`, { actor });
        for (const t of this.targetsFor(battle, actor)) {
          if (fighting(actor, t)) { battle.log(`${t.name} is fighting ${actor.name}'s side and pays the words no mind.`, { actor }); continue; }
          const s = await battle.savingThrow(t, "wis", dc, { label: "Enthrall", by: actor });
          if (!s.success) links.push({ target: t, effect: battle.addEffect(t, "enthralled", { source: actor }) });
        }
        if (links.length) battle.startConcentration(actor, "Enthrall", links);
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Antipathy/Sympathy", level: 8, text: "Takes an hour to cast, so it's cast before the fight, on you (or something you carry). Pick antipathy or sympathy and a creature type. A creature of that type that starts its turn within 120 ft makes a Wisdom save: antipathy Frightens it and it spends its movement fleeing; sympathy Charms it and it spends its movement coming to you. Ending a turn more than 120 ft away (or, for sympathy, being hurt by you) gives a new save; a success makes it immune for a minute." }),
      id: "antipathy-sympathy",
      tags: ["spell", "utility", "prefight"], noArena: true, target: { type: "none" }, async run() {},
      prefightChoices: () => ["antipathy", "sympathy"].flatMap(m => KINDS.map(k => ({ id: `${m}:${k}`, label: `${m === "antipathy" ? "Antipathy" : "Sympathy"}: ${k[0].toUpperCase() + k.slice(1)}s` }))),
      prefight(battle, c, slot, choice) {
        const [mode, kind] = String(choice || "antipathy:fiend").split(":");
        battle.addEffect(c, "antipathyAura", { source: c, data: { mode: mode === "sympathy" ? "sympathy" : "antipathy", kind: KINDS.includes(kind) ? kind : "fiend", dc: this.casting(c).dc } });
      }
    },
    {
      ...base({ name: "Geas", level: 5, text: "Takes a minute to cast: only from an item (a scroll) in a fight. A creature you can see within 60 ft that understands you makes a Wisdom save or is Charmed for the rest of the fight, commanded not to fight your side: the first time it attacks, damages or forces a save on one of you, it takes 5d10 Psychic damage." }),
      target: { type: "creature", who: "enemy", range: 60 },
      usable: longCast("a minute"),
      summary(actor) { return `DC ${this.casting(actor).dc} WIS · Charmed, 5d10 if it fights you`; },
      validTarget(battle, actor, t, from) {
        if (t.effects.some(e => e.key === "geased")) return "Already under a Geas";
        if (!sees(battle, actor, t)) return "Can't see it";
        return inRange(battle, actor, t, 60, from);
      },
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        battle.log(`${actor.name} lays a Geas on ${t.name}.`, { actor });
        const s = await battle.savingThrow(t, "wis", this.casting(actor).dc, { label: "Geas", against: "charmed", by: actor });
        if (!s.success) battle.addEffect(t, "geased", { source: actor, data: { team: actor.team } });
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Magic Jar", level: 6, text: "Takes a minute to cast, so it's cast before the fight. Your body falls catatonic and your soul enters the container. Your only action: possess a Humanoid you can see within 100 ft (Charisma save; warded creatures can't be possessed) or return to your body. You control a possessed body (it fights for your side with its own statistics) and can go back to the container with a Magic action. If the host dies, a Charisma save against your own DC returns you to the container; on a failure you die." }),
      tags: ["spell", "utility", "prefight"], noArena: true, target: { type: "none" }, async run() {},
      prefight(battle, c) {
        battle.addEffect(c, "magicJarSoul", { source: c, data: { tried: [] } });
        battle.log(`${c.name}'s soul waits in the Magic Jar; its body lies catatonic.`, { actor: c });
      }
    },
    {
      ...base({ name: "Imprisonment", level: 9, text: "Takes a minute to cast: only from an item (a scroll) in a fight. A creature you can see within 30 ft makes a Wisdom save (a success makes it immune for 24 hours). On a failure, pick: Burial, Hedged Prison or Minimus Containment (it's out of the fight), Chaining (Restrained, and nothing can move it) or Slumber (Unconscious for good). Only Dispel Magic with a level 9 slot ends it." }),
      target: { type: "creature", who: "enemy", range: 30 },
      usable: longCast("a minute"),
      summary(actor) { return `DC ${this.casting(actor).dc} WIS · imprisoned`; },
      validTarget(battle, actor, t, from) {
        if ((t._imprisonImmune || []).includes(actor.id)) return "Immune for 24 hours";
        if (!sees(battle, actor, t)) return "Can't see it";
        return inRange(battle, actor, t, 30, from);
      },
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        const how = await battle.ask(actor, {
          title: "Imprisonment", text: "Which prison?",
          options: [
            { id: "burial", label: "Burial (out of the fight)", primary: true }, { id: "hedged", label: "Hedged Prison (out of the fight)" },
            { id: "minimus", label: "Minimus Containment (out of the fight)" }, { id: "chaining", label: "Chaining (Restrained, can't be moved)" },
            { id: "slumber", label: "Slumber (Unconscious)" }
          ],
          ai: () => "burial"
        });
        battle.log(`${actor.name} casts Imprisonment on ${t.name}.`, { actor });
        const s = await battle.savingThrow(t, "wis", this.casting(actor).dc, { label: "Imprisonment", by: actor });
        if (s.success) { (t._imprisonImmune ||= []).push(actor.id); battle.log(`${t.name} resists, and is immune to it for 24 hours.`, { actor }); return; }
        const names = { burial: "buried in a globe of force", hedged: "in a hedged demiplane", minimus: "shrunk inside a gemstone", chaining: "chained", slumber: "asleep" };
        const key = how === "chaining" ? "imprisonedChains" : how === "slumber" ? "imprisonedSlumber" : "imprisoned";
        battle.addEffect(t, key, { source: actor, data: { how: names[how] || names.burial } });
        if (key === "imprisonedChains") battle.addEffect(t, "restrained", { source: actor, data: { imprisoned: true } });
        if (key === "imprisonedSlumber") {
          battle.addEffect(t, "unconscious", { source: actor, data: { imprisoned: true } });
          if (!R().hasEffect(t, "prone")) battle.addEffect(t, "prone", { source: actor });
        }
        battle.endConcentration(t, "imprisoned");
        battle.log(`${t.name} is imprisoned: ${names[how] || names.burial}.`, { actor });
        battle.checkVictory?.();
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Mage Hand", level: 0, text: "A spectral hand within 30 ft for a minute. When you cast it, and as a Magic action later, it opens or closes a door within 30 ft of you (not locked or barred) or puts out a torch, lamp, lantern or candles. It can't attack or carry more than 10 lb." }),
      tags: ["spell", "utility-door"],
      target: { type: "point", range: 30 },
      summary: () => "open or shut a door, or snuff a light, 30 ft away",
      pointLabel: handPoint.pointLabel, validPoint: handPoint.validPoint,
      async run(battle, actor, sel) {
        for (const x of [...actor.effects]) if (x.key === "mageHand") battle.removeEffect(actor, x);
        battle.log(`${actor.name} casts Mage Hand.`, { actor });
        await handPoint.handRun(battle, actor, sel.point);
        battle.addEffect(actor, "mageHand", { source: actor, ends: battle.oneMinute(actor) });
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Elementalism", level: 0, text: "Within 30 ft: Beckon Air shuts an open door (unless someone stands in the doorway), Beckon Fire lights a torch, lamp, lantern or candles. Its other effects (dust, mist, a cup of water, crude shapes) are only for show." }),
      tags: ["spell", "utility-door"],
      target: { type: "point", range: 30 },
      summary: () => "shut a door or light a lamp 30 ft away",
      pointLabel: o => o?.kind === "light" ? `Beckon Fire: light the ${L().name(o).toLowerCase()}` : "Beckon Air: shut the door",
      validPoint(battle, actor, p) {
        const r = farOff(battle, actor, p, 30);
        if (r !== true) return r;
        const d = doorAt(battle, p);
        if (d) return canSwing(battle, actor, d, { closeOnly: true });
        const l = lightAt(battle, p);
        if (l) return l.lit ? "Already lit" : relightable(l) ? true : "Takes more than embers to light";
        return "Choose an open door or an unlit light";
      },
      async run(battle, actor, sel) {
        const d = doorAt(battle, sel.point);
        battle.log(`${actor.name} casts Elementalism.`, { actor });
        if (d) return swing(battle, actor, d, "A gust of air (Beckon Air)");
        const l = lightAt(battle, sel.point);
        if (l) setLit(battle, actor, l, true, "Embers drift onto it (Beckon Fire)");
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Thaumaturgy", level: 0, text: "Invisible Hand: an unlocked door within 30 ft flies open or slams shut. Its other wonders (a booming voice, flickering flames, tremors, odd sounds, altered eyes) have no arena effect." }),
      tags: ["spell", "utility-door"],
      target: { type: "point", range: 30 },
      summary: () => "an unlocked door 30 ft away flies open or slams shut",
      pointLabel: o => o?.kind === "door" && o.open ? "Invisible Hand: slam the door shut" : "Invisible Hand: fling the door open",
      validPoint(battle, actor, p) {
        const r = farOff(battle, actor, p, 30);
        if (r !== true) return r;
        const d = doorAt(battle, p);
        return d ? canSwing(battle, actor, d) : "Choose a door";
      },
      async run(battle, actor, sel) {
        const d = doorAt(battle, sel.point);
        battle.log(`${actor.name} casts Thaumaturgy.`, { actor });
        if (d) swing(battle, actor, d, "An invisible hand");
      },
      estimate: () => 0
    }
  ];
  Arena.Spells.add(list);
  Arena.SpellsMinds = { fighting, compelMove, isHumanoid, sees, KINDS };
})();
