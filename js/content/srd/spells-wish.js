/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, G = () => Arena.Geometry, D = () => Arena.Dice, V = () => Arena.Vision;
  const { base, inRange } = Arena.Spells.builders;
  const DAMAGE_TYPES = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];
  const sees = (battle, a, t) => a === t || !V() || V().canSee(battle, a, t);
  const cap = s => s[0].toUpperCase() + s.slice(1);

  function wishable() {

    return Arena.Spells.list.filter(s => s.level >= 1 && s.level <= 8 && !s.notSimulated && (!s.noArena || s.wishable) && !s.smite &&
      s.cost !== "reaction" && s.cost !== "never" && s.id !== "wish" && s.tags?.includes("spell"))
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  }

  function tenAllies(battle, c, order, n = 10) {
    const others = battle.alliesOf(c, false).filter(a => !a.dead && !R().isRemoved(a) && sees(battle, c, a)).sort(order);
    return [c, ...others].slice(0, n);
  }

  Arena.Effects.add({
    wishCasting: {
      name: "Wish", tone: "good",
      describe: e => `Wish: cast ${e.data.name} now.`,
      text: "Wish duplicates a spell: cast it now, for free.",
      grantsActions(e, c) {
        const spell = Arena.Spells.byId[e.data.spellId];
        if (!spell) return [];
        const copy = Object.create(spell);
        Object.assign(copy, {
          name: `Wish: ${spell.name}`, cost: "free", slotless: true, freeResource: "wishSpell", castLevel: spell.level,
          itemUid: "wish",
          noArena: false, viaWish: true,
          castWith: { ...(spell.castWith || {}), noComponents: true },
          estimate: () => 0,
          async run(battle, actor, sel) {
            battle.removeEffect(actor, e);
            return spell.run.call(this, battle, actor, sel);
          }
        });
        return [copy];
      }
    },
    wishResistance: {
      name: "Wish: Resistance", tone: "good",
      describe: e => `Resistance to ${cap(e.data.type)} damage (Wish).`,
      text: "Resistance to one damage type (Wish).",
      resist: (c, e) => [e.data.type]
    },
    wishSpellImmunity: {
      name: "Wish: Spell Immunity", tone: "good",
      describe: e => `Immune to ${e.data.name} (Wish).`,
      text: "Immune to one spell (Wish): its damage and effects don't touch this creature.",
      immuneToSpell: e => e.data.spellId
    },
    wishStress: {
      name: "Wish stress", tone: "bad",
      text: "Weakened by the stress of Wish: Strength 3, and every spell it casts deals it 2d8 Necrotic damage per spell level (nothing reduces it).",
      async afterCastSpell(battle, c, action, sel, e) {
        if (e.data.fresh) { e.data.fresh = false; return; }
        const lvl = sel.slotLevel || action.castLevel || action.level || 0;
        if (!lvl || c.dead) return;
        const r = D().roll(`${2 * lvl}d8`);
        battle.log(`The stress of Wish tears at ${c.name}.`, { actor: c });
        c.hp -= r.total;
        battle.log(`${c.name} takes ${r.total} Necrotic damage.`, { kind: "damage", detail: r.text });
        if (c.hp <= 0) { const over = -c.hp; c.hp = 0; await battle.dropToZero(c, over); }
        battle.changed();
      },
      onRemove(battle, c, e) { if (e.data.str != null) c.abilities.str = e.data.str; }
    }
  });

  async function askSpell(battle, actor) {
    const all = wishable();
    const levels = [...new Set(all.map(s => s.level))];
    const lvl = await battle.ask(actor, {
      title: "Wish", text: "Duplicate a spell of which level?",
      options: levels.map((l, i) => ({ id: String(l), label: `Level ${l}`, primary: i === levels.length - 1 })),
      ai: () => String(levels[levels.length - 1])
    });
    const pick = all.filter(s => s.level === Number(lvl));
    if (!pick.length) return null;
    const id = await battle.ask(actor, {
      title: "Wish", text: `Which level ${lvl} spell?`,
      options: pick.map((s, i) => ({ id: s.id, label: s.name, primary: i === 0 })),
      ai: () => pick[0].id
    });
    return Arena.Spells.byId[id] || null;
  }

  async function stress(battle, c) {
    if (!c.effects.some(e => e.key === "wishStress")) {
      battle.addEffect(c, "wishStress", { source: c, data: { str: c.abilities.str, fresh: true } });
      c.abilities.str = 3;
    }
    const d = D().die(100);
    battle.log(d <= 33 ? `The strain is too much: ${c.name} can never cast Wish again.` : `${c.name} endures the stress of Wish (Strength 3, and spells now hurt).`, { actor: c, detail: `d100: ${d}` });
    if (d <= 33) c._noMoreWish = true;
  }

  function restore(battle, t) {

    battle.restoreMaxHp(t);
    for (const ab of Object.keys(t._abilityLost || {})) battle.restoreAbility(t, ab);
    if (t.hp < t.maxHp) battle.heal(t, t.maxHp - Math.max(0, t.hp), "Wish");
    for (const e of [...t.effects]) {
      const d = Arena.Effects.def(e.key);
      const cond = d.conditionKey || e.key;
      if (cond === "charmed" || cond === "petrified" || d.curse) battle.removeEffect(t, e);
    }
    const ex = t.effects.find(e => e.key === "exhaustion");
    if (ex) { if ((ex.data.level || 1) > 1) ex.data.level--; else battle.removeEffect(t, ex); }
  }

  const wish = {
    ...base({ name: "Wish", level: 9, text: "Duplicate any spell of level 8 or lower (cast it at once, free: no slot, components or casting time), or wish for one of these, at the cost of the stress (Strength 3, and every spell you cast afterwards deals you 2d8 Necrotic damage per level): Instant Health (you and up to twenty allies you can see regain all hit points and lose everything Greater Restoration ends: Charmed, Petrified, curses, one Exhaustion level, drained abilities and Hit Point maximum), Resistance to a damage type, or immunity to one of the enemies' spells, for up to ten allies you can see." }),
    target: { type: "none" },
    summary: () => "duplicate a spell, or heal, protect or ward ten allies",
    usable(battle, actor) { return actor._noMoreWish ? "The stress of Wish: you can never cast it again" : true; },
    async run(battle, actor) {
      const foeSpells = [...new Map(battle.enemiesOf(actor).filter(e => !e.dead).flatMap(e => e.actions)
        .filter(a => a.tags?.includes("spell") && a.level > 0).map(a => [a.id, Arena.Spells.byId[a.id] || a])).values()];
      const mode = await battle.ask(actor, {
        title: "Wish", text: "What do you wish for?",
        options: [
          { id: "spell", label: "Duplicate a spell (level 8 or lower)", primary: true },
          { id: "health", label: "Instant Health (stress)" },
          { id: "resist", label: "Resistance (stress)" },
          ...(foeSpells.length ? [{ id: "immune", label: "Spell Immunity (stress)" }] : [])
        ],
        ai: () => "spell"
      });
      battle.log(`${actor.name} casts Wish.`, { actor });
      if (mode === "health") {
        for (const t of tenAllies(battle, actor, (a, b) => (b.maxHp - b.hp) - (a.maxHp - a.hp), 21)) restore(battle, t);
        battle.log(`Wounds close and spells fall away: Instant Health.`, { actor });
        return this.noStress ? undefined : stress(battle, actor);
      }
      if (mode === "resist") {
        const type = await battle.ask(actor, { title: "Wish", text: "Resistance to which damage type?", options: DAMAGE_TYPES.map((t, i) => ({ id: t, label: cap(t), primary: !i })), ai: () => "fire" });
        const who = tenAllies(battle, actor, (a, b) => battle.distance(actor, a) - battle.distance(actor, b));
        for (const t of who) battle.addEffect(t, "wishResistance", { source: actor, data: { type } });
        battle.log(`${who.map(t => t.name).join(", ")} gain Resistance to ${cap(type)} damage.`, { actor });
        return this.noStress ? undefined : stress(battle, actor);
      }
      if (mode === "immune") {
        const id = await battle.ask(actor, { title: "Wish", text: "Immunity to which spell?", options: foeSpells.map((s, i) => ({ id: s.id, label: s.name, primary: !i })), ai: () => foeSpells[0].id });
        const sp = foeSpells.find(s => s.id === id);
        if (!sp) return;
        const who = tenAllies(battle, actor, (a, b) => battle.distance(actor, a) - battle.distance(actor, b));
        for (const t of who) battle.addEffect(t, "wishSpellImmunity", { source: actor, data: { spellId: sp.id, name: sp.name } });
        battle.log(`${who.map(t => t.name).join(", ")} become immune to ${sp.name}.`, { actor });
        return this.noStress ? undefined : stress(battle, actor);
      }
      const sp = await askSpell(battle, actor);
      if (!sp) return;
      actor.resources.wishSpell = { max: 1, left: 1 };
      for (const e of [...actor.effects]) if (e.key === "wishCasting") battle.removeEffect(actor, e);
      battle.addEffect(actor, "wishCasting", { source: actor, ends: { id: actor.id, at: "end" }, data: { spellId: sp.id, name: sp.name } });
      battle.log(`Wish takes the shape of ${sp.name}: cast it now.`, { actor });
    },
    estimate: () => 0
  };

  const gate = {
    ...base({ name: "Gate", level: 9, concentration: true, text: "Concentration, up to a minute. A portal (2 × 2 squares) opens at a spot within 60 ft that you can see. Anyone standing in it can step through and leave the fight. You can name a creature as you cast it: it's pulled through next to the portal, but you don't control it, and it fights for nobody (it's hostile to everyone)." }),
    target: { type: "point", range: 60 },
    pointLabel: () => "Open the gate here",
    summary: () => "a portal out of the fight; call a creature through",
    cells: (battle, p) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => ({ x: p.x + dx, y: p.y + dy })).filter(q => battle.grid.inBounds(q.x, q.y) && !battle.grid.isWall(q.x, q.y)),
    validPoint(battle, actor, p) {
      if (!battle.grid.inBounds(p.x, p.y) || battle.grid.isWall(p.x, p.y)) return "Choose open ground";
      return inRange(battle, actor, { x: p.x, y: p.y, size: 1 }, 60);
    },
    async run(battle, actor, sel) {
      const cells = this.cells(battle, sel.point);
      const leave = Arena.SpellsTravel?.travelBlocked;
      const zone = battle.addZone({
        owner: actor, name: "Gate", cells, affectsAll: true, enter: false, endTurn: false, concentration: true,
        actionsFor() {
          return [{
            id: `gate-through-${zone.id}`, name: "Step through the Gate", cost: "free", tags: ["basic"], target: { type: "none" },
            text: "Step through the portal to another plane and leave the fight for good.",
            usable: (b, a) => leave?.(b, a) || (b.inZone(zone, a) ? true : "Not in the portal"),
            async run(b, a) { b.leaveBattle(a, `${a.name} steps through the Gate and is gone.`); },
            estimate: () => 0
          }];
        }
      });
      battle.startConcentration(actor, "Gate", []);
      battle.log(`${actor.name} casts Gate: a shimmering portal opens.`, { actor });
      const monsters = (Arena.Monsters || []).slice().sort((a, b) => a.name.localeCompare(b.name));
      const call = await battle.ask(actor, {
        title: "Gate", text: "Name a creature to pull through the portal? (You won't control it: it attacks anyone.)",
        options: [{ id: "none", label: "No one", primary: true }, ...monsters.map(m => ({ id: m.id, label: `${m.name} (CR ${m.cr})` }))],
        ai: () => "none"
      });
      const m = monsters.find(x => x.id === call);
      if (!m) return;
      const spot = Arena.Summons?.spotNear(battle, cells[0] || sel.point, m.size || 1);
      if (!spot) { battle.log(`There's no room for the ${m.name} to come through.`, { actor }); return; }
      const c = Arena.createCombatant(m, { team: battle.neutralTeam(), controller: "ai", x: spot.x, y: spot.y });
      c.initiative = D().die(20) + R().abilityMod(c, "dex");
      battle.addCombatant(c);
      battle.log(`${c.name} is pulled through the Gate, beholden to no one.`, { actor });
    },
    estimate: () => 0
  };

  Arena.Spells.add([wish, gate]);
  Arena.SpellsWish = { wishable };
})();
