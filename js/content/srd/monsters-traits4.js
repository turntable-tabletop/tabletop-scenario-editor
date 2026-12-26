/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice, G = () => Arena.Geometry;
  const tpl = id => Arena.Monsters.find(m => m.id === id && !m.source);
  const dropNotSim = (t, ...names) => { t.notSimulated = (t.notSimulated || []).filter(n => !names.includes(n)); };
  const sees = (b, a, x) => Arena.Vision.canSee(b, a, x);
  const active = c => !c.dead && R().isActive(c) && !R().isRemoved(c);
  const inWater = (b, c) => G().footprint(c.x, c.y, c.size).some(q => b.grid.isWater(q.x, q.y));
  const near = (b, p, feet, filter = () => true) => b.combatants.filter(o => active(o) && filter(o) && b.distance(p, o) <= feet);
  const feat = (id, f, ...names) => { const t = tpl(id); if (!t) return; t.features.push(f); dropNotSim(t, ...names); };

  const metalWeapons = c => c.actions.filter(a => a.weapon && !a.weapon.magic && (c.kind === "hero"
    ? !a.weapon.unarmed && !/club|quarterstaff|sling|bow|dart|net|whip|blowgun/i.test(a.weapon.name)
    : /sword|axe|mace|spear|pike|halberd|glaive|dagger|scimitar|rapier|trident|morningstar|flail|hammer|lance|javelin|sickle|scythe/i.test(a.name)));
  const metalArmor = c => c.kind === "hero" && c.template.metalArmor && !c.template.magicArmor && !c.effects.some(e => e.key === "rustedArmor" && e.data.destroyed);

  Arena.Effects.add({
    srdInkCloud: {
      name: "Ink Cloud", tone: "good", text: "Its cloud of ink stays for 1 minute.",
      onRemove(b, c, e) { b.zones = b.zones.filter(z => z.id !== e.data.zone); b.changed(); }
    },
    rustedArmor: {
      name: "Rusted armor", tone: "bad",
      describe: e => e.data.destroyed ? "Its armor rusted away: it has no armor now (10 + Dexterity, plus a Shield)." : `Its armor is corroded: −${e.data.pen} AC.`,
      text: "A Rust Monster's antennae corroded its armor: −1 AC each time; armor reduced to AC 10 is destroyed.",
      acBonus: (c, e) => -(e.data.drop || 0)
    },
    rustedWeapon: {
      name: "Rusted weapon", tone: "bad",
      describe: e => `Weapons corroded by a Rust Monster: ${Object.entries(e.data.pen).map(([id, n]) => `${e.data.names[id] || id} −${n}${n >= 5 ? " (destroyed)" : ""}`).join(", ")}.`,
      text: "A weapon touched by a Rust Monster's antennae takes a cumulative −1 penalty to attack rolls; at −5 it's destroyed.",
      attackerMods(ctx, e) { const n = e.data.pen[ctx.action?.id]; if (n) ctx.flatBonus.push({ value: -n, label: "rusted" }); },
      blocksAction(action, e) { return (e.data.pen[action.id] || 0) >= 5 ? "Destroyed by a Rust Monster" : null; }
    },
    guardianBound: {
      name: "Shield Guardian's amulet", tone: "good",
      text: "Wears a Shield Guardian's amulet: while the guardian is within 60 ft, half of any damage it takes (round up) goes to the guardian instead.",
      reduceIncoming(b, c, info, e) {
        const g = b.byId(e.sourceId);
        if (!g || g.dead || g === info.attacker || info.guardianShared || b.distance(c, g) > 60) return;
        const total = Object.values(info.byType).reduce((a, v) => a + v, 0);
        let half = Math.ceil(total / 2);
        if (!half) return;
        const moved = {};
        for (const [ty, v] of Object.entries(info.byType).sort((a, b2) => b2[1] - a[1])) {
          const take = Math.min(half, v);
          if (!take) continue;
          info.byType[ty] -= take; moved[ty] = take; half -= take;
        }
        info.guardianShared = true;
        b.log(`${g.name} takes half the damage meant for ${c.name}.`, { actor: g });
        b.later(() => b.damage(g, moved, { source: { name: "Bound" }, guardianShared: true }));
      }
    },
    guardianProtection: {
      name: "Protection (Shield Guardian)", tone: "good", acBonus: 5,
      text: "+5 AC until the start of the Shield Guardian's next turn."
    },
    conferredFire: {
      name: "Fire Resistance (Nightmare)", tone: "good",
      text: "While it rides the nightmare, it has Resistance to Fire damage.",
      resist: c => { const m = c._battle?.byId?.(c.mountedOn); return m && !m.dead && m.features.some(f => f.id === "confer-fire-resistance") ? ["fire"] : []; }
    },
    mucusCurse: {
      name: "Aboleth's curse", tone: "bad",
      text: "Cursed by the aboleth's mucus: slimy skin, it can breathe air and water, and it can't regain Hit Points unless it's underwater.",
      noHealing: (c) => !(c._battle && G().footprint(c.x, c.y, c.size).some(q => c._battle.grid.isWater(q.x, q.y)))
    }
  });

  for (const id of ["octopus", "giant-octopus"]) {
    const t = tpl(id);
    if (!t) continue;
    t.actions.push({
      id: "ink-cloud", name: "Ink Cloud", cost: "reaction", trigger: "afterDamaged", tags: ["feature", "reaction"], target: { type: "none" },
      text: "When it takes damage while underwater: ink fills a 10-foot Cube centred on it (Heavily Obscured for 1 minute), and it moves up to its Swim Speed.",
      relevant: (b, me) => inWater(b, me),
      prompt: () => "You're hurt underwater. Release an Ink Cloud and swim away?",
      aiWants: (b, me) => me.hp < me.maxHp * 0.75,
      async react(b, me) {
        const mid = Math.floor((me.size || 1) / 2);
        const cells = G().squareCells(b.grid, { x: me.x + mid, y: me.y + mid }, 10);
        const zone = b.addZone({ owner: me, cells, name: "Ink Cloud", obscures: "heavy", affectsAll: true, enter: false, endTurn: false });
        for (const e of me.effects.filter(e => e.key === "srdInkCloud")) b.removeEffect(me, e);
        b.addEffect(me, "srdInkCloud", { source: me, ends: b.oneMinute(me), data: { zone: zone.id } });
        b.log(`${me.name} releases a cloud of ink.`, { actor: me });
        await b.reactionMove(me, R().swimSpeed(me) || R().speed(me), { title: "Ink Cloud", noOpportunity: false, ai: map => b.squareAwayFromEnemies(me, map) });
      },
      async run() {}
    });
    dropNotSim(t, "Ink Cloud");
  }

  {
    const t = tpl("rust-monster");
    if (t) {
      const objects = x => [...(metalArmor(x) ? [{ id: "armor", label: `${x.template.armorName || "Metal armor"} (armor)` }] : []),
        ...[...new Map(metalWeapons(x).map(a => [a.weapon?.name || a.name, a])).values()].filter(a => !(x.effects.find(e => e.key === "rustedWeapon")?.data.pen[a.id] >= 5)).map(a => ({ id: a.id, label: a.weapon?.name || a.name }))];
      async function antennae(b, me, x) {
        const list = objects(x);
        if (!list.length) return;
        const best = list.find(o => o.id === "armor") || list[0];
        const pick = list.length > 1 ? await b.ask(me, { title: "Antennae", text: `Which of ${x.name}'s metal objects?`, options: list.map(o => ({ id: o.id, label: o.label, primary: o === best })), ai: () => best.id }) : list[0].id;
        const s = await b.savingThrow(x, "dex", 11, { label: "Antennae", by: me });
        if (s.success) return;
        if (pick === "armor") {
          let e = x.effects.find(e => e.key === "rustedArmor");
          if (!e) e = b.addEffect(x, "rustedArmor", { source: me, data: { pen: 0, drop: 0 } });
          e.data.pen++;

          const bare = 10 + R().abilityMod(x, "dex") + (x.template.shieldBonus || 0);
          const left = (x.template.ac || 10) - e.data.pen;
          if (left - (x.template.shieldBonus || 0) <= 10 || left <= bare) { e.data.destroyed = true; e.data.drop = Math.max(0, (x.template.ac || 10) - bare); b.log(`${x.name}'s armor rusts away to nothing!`, { actor: me }); }
          else { e.data.drop = e.data.pen; b.log(`${x.name}'s armor corrodes (−${e.data.pen} AC).`, { actor: me }); }
        } else {
          let e = x.effects.find(e => e.key === "rustedWeapon");
          if (!e) e = b.addEffect(x, "rustedWeapon", { source: me, data: { pen: {}, names: {} } });
          const a = x.actions.find(a => a.id === pick);
          const same = x.actions.filter(o => o.weapon && (o.weapon.name || o.name) === (a?.weapon?.name || a?.name));
          for (const o of same) { e.data.pen[o.id] = (e.data.pen[o.id] || 0) + 1; e.data.names[o.id] = o.weapon?.name || o.name; }
          const n = e.data.pen[pick];
          b.log(n >= 5 ? `${x.name}'s ${e.data.names[pick]} rusts away!` : `${x.name}'s ${e.data.names[pick]} corrodes (−${n}).`, { actor: me });
        }
        b.changed();
      }
      t.actions.push({
        id: "antennae", name: "Antennae", cost: "action", tags: ["feature", "save"], target: { type: "creature", range: 5 },
        text: "One nonmagical metal object (armor or a weapon) worn or carried by a creature within 5 ft: Dexterity save (DC 11) or it takes a −1 penalty to the AC it gives or to its attack rolls. Armor reduced to AC 10 is destroyed, and a weapon at −5.",
        validTarget: (b, me, x) => x === me ? "Not itself" : b.distance(me, x) > 5 ? "Out of reach (5 ft)" : !objects(x).length ? "No nonmagical metal armor or weapon" : true,
        async run(b, me, sel) { await antennae(b, me, sel.targets[0]); },
        estimate: (b, me, sel) => { const x = sel.targets?.[0]; return x && b.hostile(me, x) && objects(x).length ? 7 : 0; }
      });
      t.actions.push({
        id: "reflexive-antennae", name: "Reflexive Antennae", cost: "reaction", trigger: "hitByAttack", tags: ["feature", "reaction"], target: { type: "none" },
        text: "When an attack roll hits it, it uses Antennae.",
        relevant: (b, me, info) => {
          const foes = near(b, me, 5, o => o !== me && b.hostile(me, o) && objects(o).length);
          return foes.length > 0;
        },
        prompt: () => "You're hit. Lash out with your antennae?",
        aiWants: () => true,
        async react(b, me, info) {
          const foes = near(b, me, 5, o => o !== me && b.hostile(me, o) && objects(o).length);
          const x = info.attacker && foes.includes(info.attacker) ? info.attacker : foes[0];
          if (x) await antennae(b, me, x);
        },
        async run() {}
      });
      dropNotSim(t, "Antennae", "Reflexive Antennae");
    }
  }

  Arena.Features.add([{
    id: "shield-guardian-bound", name: "Bound",
    text: "Bound to an amulet worn by an ally (picked as the fight starts): while within 60 ft of the wearer, half of any damage the wearer takes (round up) is transferred to the guardian.",
    async onBattleStart(b, me) {
      if (b.combatants.some(o => o.effects.some(e => e.key === "guardianBound" && e.sourceId === me.id))) return;
      const allies = b.alliesOf(me).filter(a => a !== me && !a.dead && a.template.id !== "shield-guardian");
      if (!allies.length) return;
      const best = allies.reduce((a, x) => ((x.spellcasting ? 100 : 0) + x.maxHp > (a.spellcasting ? 100 : 0) + a.maxHp ? x : a), allies[0]);
      const id = allies.length > 1 ? await b.ask(me, { title: "Shield Guardian", text: "Who wears the guardian's amulet?", options: allies.map(a => ({ id: a.id, label: a.name, primary: a === best })), ai: () => best.id }) : best.id;
      const w = b.byId(id) || best;
      b.addEffect(w, "guardianBound", { source: me });
      me._amuletWearer = w.id;
      b.log(`${w.name} wears ${me.name}'s amulet.`, { actor: me });
    }
  }]);
  {
    const t = tpl("shield-guardian");
    if (t) {
      t.features.push("shield-guardian-bound");
      t.actions.push({
        id: "guardian-protection", name: "Protection", cost: "reaction", trigger: "attackHit", tags: ["feature", "reaction"], target: { type: "none" },
        text: "When an attack roll hits the amulet's wearer while it's within 5 ft: the wearer gains +5 AC (against that attack too, possibly making it miss) until the start of the guardian's next turn.",
        relevant: (b, me, info) => info.target?.id === me._amuletWearer && b.distance(me, info.target) <= 5,
        prompt: (b, me, info) => `${info.target.name} is hit. Protect them (+5 AC)?`,
        aiWants: () => true,
        async react(b, me, info) {
          b.addEffect(info.target, "guardianProtection", { source: me, ends: { id: me.id, at: "start" } });
          b.log(`${me.name} shields ${info.target.name}.`, { actor: me });
        },
        async run() {}
      });
      dropNotSim(t, "Bound", "Protection");
    }
  }

  {
    const t = tpl("sphinx-of-wonder");
    if (t) {
      Arena.Features.add([{
        id: "burst-of-ingenuity-self", name: "Burst of Ingenuity",
        text: "Reaction: when it or another creature within 30 ft makes an ability check or a saving throw, it adds 2 to the roll.",
        rescueOptions(b, c, info) {
          if ((info.kind !== "check" && info.kind !== "save") || !R().canReact(c) || info.needed - info.total > 2) return [];
          return [{ id: "burst-of-ingenuity", label: "Burst of Ingenuity (+2, its Reaction)", flat: 2, pay: () => { c.reactionAvailable = false; } }];
        }
      }]);
      t.features.push("burst-of-ingenuity-self");
      for (const trigger of ["saveFailed", "checkFailed"]) t.actions.push({
        id: `burst-of-ingenuity-${trigger}`, name: "Burst of Ingenuity", cost: "reaction", trigger, tags: ["feature", "reaction"], target: { type: "none" },
        text: "Add 2 to an ally's failed check or save within 30 ft.",
        relevant: (b, me, info) => info.creature && info.creature !== me && !b.hostile(me, info.creature) && b.distance(me, info.creature) <= 30 && info.needed - info.total <= 2,
        prompt: (b, me, info) => `${info.creature.name} failed a ${info.label} by ${info.needed - info.total}. Add +2 with Burst of Ingenuity?`,
        aiWants: () => true,
        async react(b, me, info) { info.total += 2; b.log(`${me.name}'s Burst of Ingenuity helps ${info.creature.name} (+2).`, { actor: me }); },
        async run() {}
      });
      dropNotSim(t, "Burst of Ingenuity");
    }
  }

  {
    const t = tpl("sphinx-of-valor");
    if (t) {
      t.resources = { ...(t.resources || {}), roar: 3 };
      const NAMES = ["First Roar: Wisdom save (DC 20) or Frightened for 1 minute", "Second Roar: Wisdom save (DC 20) or Paralyzed (save at the end of each turn, 1 minute)", "Third Roar: Constitution save (DC 20): 8d10 Thunder and Prone, half damage only on a success"];
      t.actions.push({
        id: "roar", name: "Roar", cost: "action", resource: "roar", tags: ["feature", "save"], target: { type: "none" },
        text: "3/Day. A magical roar; each enemy within 500 ft makes a save, and each roar does something different: first Frightened (Wis DC 20, 1 minute), second Paralyzed (Wis DC 20, a save at the end of each turn, 1 minute), third 8d10 Thunder and Prone (Con DC 20, half damage only on a success).",
        summary: (b, me) => NAMES[Math.min(2, me?._roars || 0)],
        async run(b, me) {
          const n = me._roars || 0;
          me._roars = n + 1;
          b.log(`${me.name} roars (${["first", "second", "third"][Math.min(2, n)]} roar)!`, { actor: me });
          const foes = b.enemiesOf(me).filter(x => active(x) && b.distance(me, x) <= 500);
          const dmg = n >= 2 ? D().roll("8d10").total : 0;
          for (const x of foes) {
            if (n === 0) {
              const s = await b.savingThrow(x, "wis", 20, { label: "Roar", by: me });
              if (!s.success) b.addEffect(x, "frightened", { source: me, ends: b.oneMinute(me) });
            } else if (n === 1) {
              const s = await b.savingThrow(x, "wis", 20, { label: "Roar", by: me });
              if (!s.success) b.addEffect(x, "paralyzed", { source: me, ends: b.oneMinute(me), data: { saveEnds: { ability: "wis", dc: 20 } } });
            } else {
              const s = await b.savingThrow(x, "con", 20, { label: "Roar", by: me });
              await b.dealDamage(x, s.success ? Math.floor(dmg / 2) : dmg, "thunder", { attacker: me, source: { name: "Roar" } });
              if (!s.success && !x.dead) b.addEffect(x, "prone", { source: me });
            }
          }
        },
        estimate: (b, me) => b.enemiesOf(me).filter(x => active(x) && b.distance(me, x) <= 500).length * ((me._roars || 0) === 1 ? 20 : (me._roars || 0) === 0 ? 8 : 25)
      });
      dropNotSim(t, "Roar");
    }
  }

  {
    const t = tpl("magmin");
    if (t) {
      t.actions.push({
        id: "ignited-illumination", name: "Ignited Illumination", cost: "bonus", tags: ["feature", "light"], target: { type: "none" },
        text: "It sets itself ablaze (Bright Light 10 ft, Dim Light 10 ft more) or puts its flames out.",
        async run(b, me) {
          const e = me.effects.find(x => x.key === "shedsLight" && x.data?.spell === "Ignited Illumination");
          if (e) { b.removeEffect(me, e); b.log(`${me.name}'s flames go out.`, { actor: me }); }
          else { b.addEffect(me, "shedsLight", { source: me, data: { spell: "Ignited Illumination", light: { bright: 10, dim: 10 } } }); b.log(`${me.name} bursts into flame.`, { actor: me }); }
        },
        estimate: () => 0
      });
      dropNotSim(t, "Ignited Illumination");
    }
  }

  Arena.Features.add([
    {
      id: "confer-fire-resistance", name: "Confer Fire Resistance", text: "Its rider has Resistance to Fire damage.",
      onBattleStart(b, me) { conferFire(b, me); },
      allyTurnStart(b, c, me) { conferFire(b, me); },
      onTurnStart(b, me) { conferFire(b, me); }
    },
    {
      id: "mucus-cloud", name: "Mucus Cloud",
      text: "While underwater, at the end of its turn each creature within 5 ft makes a Constitution save (DC 14) or is cursed: it can breathe air and water, and it can't regain Hit Points unless it's underwater.",
      async onTurnEnd(b, me) {
        if (me.dead || !inWater(b, me)) return;
        for (const x of near(b, me, 5, o => o !== me && !o.effects.some(e => e.key === "mucusCurse"))) {
          const s = await b.savingThrow(x, "con", 14, { label: "Mucus Cloud", by: me });
          if (!s.success && !x.dead) { b.addEffect(x, "mucusCurse", { source: me }); b.log(`${x.name}'s skin turns slimy.`, { actor: x }); }
        }
      }
    }
  ]);
  function conferFire(b, me) {
    const r = b.riderOf?.(me);
    if (r && !r.effects.some(e => e.key === "conferredFire")) b.addEffect(r, "conferredFire", { source: me });
  }
  feat("nightmare", "confer-fire-resistance", "Confer Fire Resistance");
  feat("aboleth", "mucus-cloud", "Mucus Cloud");

  const TREE_LOOKS = new Set(["tree", "dead-tree"]);
  const treeCells = b => {
    const out = [], g = b.grid;
    if (!g.looks) return out;
    for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) if (g.get(x, y) === "wall" && TREE_LOOKS.has(g.lookAt(x, y))) out.push({ x, y, z: 0, size: 1 });
    return out;
  };
  const treesNear = (b, c, feet) => treeCells(b).filter(q => b.distance(c, q) <= feet);

  Arena.Effects.add({
    animatedTree: {
      name: "Animated tree", tone: "neutral",
      text: "A tree the treant woke up: it obeys the treant and takes root again if the treant dies or it ends up more than 120 ft from the treant.",
      onTurnStart(b, c, e) {
        const owner = b.byId(e.sourceId);
        if (owner && !owner.dead && b.distance(owner, c) <= 120) return;
        rootTree(b, c);
      }
    }
  });
  function rootTree(b, c) {
    if (c.dead || c.departed) return;
    const q = { x: c.x + Math.floor((c.size || 1) / 2), y: c.y + Math.floor((c.size || 1) / 2) };
    b.leaveBattle(c, `${c.name} takes root again.`);
    if (b.grid.inBounds(q.x, q.y) && b.grid.get(q.x, q.y) !== "wall" && !b.combatants.some(o => !o.dead && !o.departed && b.covers(o, q.x, q.y))) {
      b.grid.set(q.x, q.y, "wall", "tree"); b.grid.rev = (b.grid.rev || 0) + 1; b.changed();
    }
  }

  {
    const t = tpl("dryad");
    if (t) {
      const spots = (b, me) => {
        const from = treesNear(b, me, 5);
        if (!from.length) return [];
        const out = [];
        for (const tr of treeCells(b)) {
          if (from.some(f => f.x === tr.x && f.y === tr.y) || !from.some(f => b.distance(f, tr) <= 60)) continue;
          for (const p of G().ring(tr.x, tr.y, 1)) if (b.canStandAt(me, p.x, p.y, 0) && b.distance({ x: p.x, y: p.y, size: me.size }, tr) <= 5) out.push({ x: p.x, y: p.y, z: 0 });
        }
        return out;
      };
      t.actions.push({
        id: "tree-stride", name: "Tree Stride", cost: "bonus", tags: ["feature", "teleport"], target: { type: "point", range: 120 },
        text: "Within 5 ft of a Large or bigger tree, it teleports to an unoccupied space within 5 ft of a second such tree within 60 ft of the first.",
        usable: (b, me) => treesNear(b, me, 5).length ? true : "Not next to a tree",
        validPoint: (b, me, p) => spots(b, me).some(q => q.x === p.x && q.y === p.y) ? true : "Not next to another tree within 60 ft",
        candidatePoints: (b, me) => spots(b, me),
        async run(b, me, sel) { b.log(`${me.name} steps into a tree and out of another.`, { actor: me }); await b.teleport(me, sel.point.x, sel.point.y, 0); },
        estimate(b, me, sel) {
          if (!sel.point) return 0;
          const foes = b.enemiesOf(me).filter(active);
          const d = p => Math.min(99, ...foes.map(e => b.distance({ ...p, size: me.size }, e)));
          return R().isBloodied(me) ? Math.max(0, (d(sel.point) - d(me)) / 10) : 0;
        }
      });
      dropNotSim(t, "Tree Stride");
    }
  }
  {
    const t = tpl("treant");
    if (t) {
      t.resources = { ...(t.resources || {}), "animate-trees": 1 };
      t.actions.push({
        id: "animate-trees", name: "Animate Trees", cost: "action", resource: "animate-trees", tags: ["feature"], target: { type: "none" },
        text: "1/Day: up to two trees it can see within 60 ft wake up as Treants (Intelligence and Charisma 1, no Animate Trees). They act right after it and obey it, and take root again if it dies or they're more than 120 ft away.",
        usable: (b, me) => treesNear(b, me, 60).length ? true : "No tree within 60 ft",
        async run(b, me) {
          const list = treesNear(b, me, 60).sort((p, q) => Math.min(99, ...b.enemiesOf(me).filter(active).map(e => b.distance(p, e))) - Math.min(99, ...b.enemiesOf(me).filter(active).map(e => b.distance(q, e)))).slice(0, 2);
          const base = { ...t, abilities: { ...t.abilities, int: 1, cha: 1 }, actions: t.actions.filter(a => a.id !== "animate-trees"), alwaysCommanded: true, summonKind: "tree" };
          for (const tr of list) {
            b.grid.set(tr.x, tr.y, "floor"); b.grid.rev = (b.grid.rev || 0) + 1;
            const c = Arena.Summons.summon(b, me, base, tr, { label: "Animated Tree", link: false });
            if (!c) { b.grid.set(tr.x, tr.y, "wall", "tree"); continue; }
            b.addEffect(c, "animatedTree", { source: me });
            Arena.MonsterTraits2?.actsNext(b, me, c);
          }
          b.log(`${me.name} wakes the trees around it!`, { actor: me });
          b.changed();
        },
        estimate: (b, me) => treesNear(b, me, 60).length ? 25 : 0
      });
      dropNotSim(t, "Animate Trees");
      t.features.push("treant-roots");
    }
  }
  Arena.Features.add([{
    id: "treant-roots", name: "Animated trees take root",
    text: "When it dies, the trees it animated take root again.",
    onDeath(b, me) { for (const c of b.combatants.filter(o => !o.dead && o.effects.some(e => e.key === "animatedTree" && e.sourceId === me.id))) rootTree(b, c); }
  }]);

  Arena.Effects.add({
    whirlwindHeld: {
      name: "Caught in the whirlwind", tone: "bad", condition: true, conditionKey: "restrained", speedZero: true,
      text: "Restrained while in the djinni's whirlwind, and carried along with it: 6d6 Thunder damage at the start of each of its turns; it repeats the Strength save at the end of each of its turns.",
      attackerMods(ctx) { ctx.dis("Restrained"); },
      targetMods(ctx) { ctx.adv("target is Restrained"); },
      saveMods(ctx) { if (ctx.ability === "dex") ctx.dis("Restrained"); },
      async onTurnStart(b, c, e) { await b.dealDamage(c, D().roll("6d6").total, "thunder", { attacker: b.byId(e.sourceId), source: { name: "Whirlwind" } }); }
    },
    whirlwindKeeper: {
      name: "Whirlwind", tone: "good", text: "Its whirlwind rages while it keeps Concentration; it moves it up to 20 ft at the start of each of its turns.",
      onRemove(b, c, e) { const z = b.zones.find(z => z.id === e.data.zone); if (z) b.removeZone(z); },
      async onTurnStart(b, me, e) {
        const z = b.zones.find(z => z.id === e.data.zone);
        if (!z) return;
        const foes = b.enemiesOf(me).filter(active);
        const best = foes.length ? foes.reduce((a, x) => (b.distance({ x: z.x, y: z.y, size: 1 }, x) < b.distance({ x: z.x, y: z.y, size: 1 }, a) ? x : a), foes[0]) : null;
        let aim = null;
        if (best) {
          const dx = best.x - z.x, dy = best.y - z.y, len = Math.max(Math.abs(dx), Math.abs(dy));
          const k = Math.min(4, len);
          aim = len ? { x: z.x + Math.round(dx * k / len), y: z.y + Math.round(dy * k / len) } : null;
        }
        const p = await b.pickSquare(me, { title: "Whirlwind", text: "Move the whirlwind up to 20 ft (or skip).", valid: (x, y) => b.distance({ x: z.x, y: z.y, size: 1 }, { x, y, size: 1 }) <= 20 ? true : "More than 20 ft", ai: () => aim });
        if (!p || (p.x === z.x && p.y === z.y)) return;
        const ddx = p.x - z.x, ddy = p.y - z.y;
        z.x = p.x; z.y = p.y;
        b.log(`${me.name}'s whirlwind moves.`, { actor: me });

        for (const c of b.combatants.filter(o => !o.dead && o.effects.some(x => x.key === "whirlwindHeld" && x.data.zoneOf === z.id))) {
          if (b.canStandAt(c, c.x + ddx, c.y + ddy, c.z || 0)) { const before = { x: c.x, y: c.y, z: c.z, size: c.size }; c.x += ddx; c.y += ddy; await b.afterStep?.(c, before); }
        }
        b.changed();
        for (const c of [...b.combatants]) if (c !== me && b.inZone(z, c)) await b.zoneHit(z, c);
      }
    }
  });
  {
    const t = tpl("djinni");
    if (t) {
      t.actions.push({
        id: "create-whirlwind", name: "Create Whirlwind", cost: "action", tags: ["feature", "zone", "concentration"], target: { type: "point", range: 120 },
        text: "Concentration. A 20-foot-radius, 60-foot-high whirlwind at a point within 120 ft; it moves it up to 20 ft at the start of each of its turns. A creature the whirlwind enters, or that enters it, makes a Strength save (DC 17, once per turn; the djinni is unaffected) or is Restrained and carried along, taking 6d6 Thunder at the start of each of its turns and repeating the save at the end of each.",
        validPoint: (b, me, p) => b.distance(me, { x: p.x, y: p.y, size: 1 }) <= 120 ? true : "Out of range (120 ft)",
        candidatePoints: (b, me) => b.enemiesOf(me).filter(active).map(e => ({ x: e.x, y: e.y, z: 0 })),
        async run(b, me, sel) {
          b.endConcentration(me, "Create Whirlwind");
          const zone = b.addZone({
            owner: me, x: sel.point.x, y: sel.point.y, radius: 20, height: 60, name: "Whirlwind", affectsAll: true, enter: true, endTurn: false,
            async onHit(bb, c, z) {
              if (c === me || c.effects.some(x => x.key === "whirlwindHeld")) return;
              const s = await bb.savingThrow(c, "str", 17, { label: "Whirlwind", by: me });
              if (!s.success && !c.dead) bb.addEffect(c, "whirlwindHeld", { source: me, data: { zoneOf: z.id, saveEnds: { ability: "str", dc: 17 } } });
            }
          });
          const keeper = b.addEffect(me, "whirlwindKeeper", { source: me, data: { zone: zone.id } });
          b.startConcentration(me, "Create Whirlwind", [{ target: me, effect: keeper }]);
          b.log(`${me.name} conjures a roaring whirlwind.`, { actor: me });
          for (const c of [...b.combatants]) if (c !== me && b.inZone(zone, c)) await b.zoneHit(zone, c);
        },
        estimate(b, me, sel) {
          if (me.concentration || !sel.point) return 0;
          const p = { x: sel.point.x, y: sel.point.y, size: 1 };
          return b.combatants.filter(o => o !== me && active(o) && b.distance(p, o) <= 20).reduce((n, o) => n + (b.hostile(me, o) ? 14 : -14), 0);
        }
      });
      dropNotSim(t, "Create Whirlwind");
    }
  }

})();
