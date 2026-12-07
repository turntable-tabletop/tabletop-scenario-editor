/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const K = Arena.ClassKit, R = () => Arena.Rules, D = () => Arena.Dice;
  const lvl = c => K.lvl(c, "druid");
  const has = (c, id) => c.features.some(f => f.id === id);
  const wis = c => R().abilityMod(c, "wis");
  const wisMin1 = c => Math.max(1, wis(c));
  const spellDc = c => 8 + wis(c) + c.prof;
  const spellAttack = c => wis(c) + c.prof;
  const cap = s => s[0].toUpperCase() + s.slice(1);

  Arena.ResourceNames = Object.assign(Arena.ResourceNames || {}, {
    wildShape: "Wild Shape", wildResurgence: "Wild Resurgence (spell slot)",
    naturalRecovery: "Natural Recovery (free circle spell)"
  });

  const crValue = cr => { const [a, b] = String(cr).split("/").map(Number); return b ? a / b : a; };

  const wsHooks = c => c.features.filter(f => f.wildShape).map(f => f.wildShape);
  const eager = c => wsHooks(c).some(h => h.eager);
  const subclassCr = (l, subclassId) => Arena.Classes.subclass("druid", subclassId)?.wildShapeCr?.(l) ?? null;

  function formLimits(l, crOverride = null) {
    const cr = crOverride ?? (l >= 8 ? 1 : l >= 4 ? 0.5 : 0.25);
    return { cr, fly: l >= 8 };
  }

  function eligibleBeasts(l, crOverride = null) {
    const { cr, fly } = formLimits(l, crOverride);
    return (Arena.Monsters || []).filter(m => /\bbeast\b/i.test(m.type || "") && !/swarm/i.test(m.type || "") &&
      crValue(m.cr) <= cr && (fly || !m.fly) && ((m.speed || 0) >= 10 || m.fly || m.swim));
  }

  function knownForms(c) {
    const ok = new Set(eligibleBeasts(lvl(c), c.template.wildShapeCr ?? null).map(m => m.id));
    return (c.template.wildShapeForms || []).filter(id => ok.has(id)).map(id => Arena.Monsters.find(m => m.id === id)).filter(Boolean);
  }
  const formAc = (c, beast) => Math.max(beast.ac, ...wsHooks(c).map(h => h.formAc?.(c, beast) || 0));

  function formScore(c, beast) {
    const attacks = (beast.actions || []).filter(a => a.weapon);
    const best = Math.max(0, ...attacks.map(a => D().average(a.weapon.damage) * Math.min(0.95, Math.max(0.3, (a.weapon.bonus + 10) / 20))));
    return best * (beast.attacksPerAction || 1) + formAc(c, beast) * 0.8 + (beast.fly ? 2 : 0) + (beast.speed || 0) / 20;
  }

  const SWAP = ["name", "abilities", "baseAc", "baseSpeed", "baseFly", "baseSwim", "hover", "size", "actions", "attacksPerAction", "resist", "immune", "vuln", "critOn", "features"];

  const WildShape = {
    eligibleBeasts, knownForms, formLimits,

    assume(battle, c, beast) {
      if (c.form) WildShape.revert(battle, c, true);
      const saved = Object.fromEntries(SWAP.map(k => [k, c[k]]));
      saved.abilities = { ...c.abilities };
      c.size = beast.size || 1;
      if (!battle.canStandAt(c, c.x, c.y)) {
        const spot = battle.nearestFreeSquare(c);
        if (!spot || battle.distance(c, { x: spot.x, y: spot.y, size: c.size }) > 10) { c.size = saved.size; return false; }
        c.x = spot.x; c.y = spot.y;
      }
      const fresh = Arena.createCombatant(beast, { team: c.team, controller: c.controller, x: c.x, y: c.y });
      const spellOk = a => has(c, "beast-spells") || wsHooks(c).some(h => h.spells?.includes(a.id));
      const keep = saved.actions.filter(a => !a.tags?.includes("basic") && !a.weapon && !a.itemUid && !a.tags?.includes("item") && (!a.tags?.includes("spell") || spellOk(a)));
      c.name = `${saved.name} (${beast.name})`;
      c.abilities = { ...c.abilities, str: fresh.abilities.str, dex: fresh.abilities.dex, con: fresh.abilities.con };
      c.baseAc = formAc(c, beast);
      c.baseSpeed = fresh.baseSpeed;
      c.baseFly = fresh.baseFly;
      c.baseSwim = fresh.baseSwim;
      c.hover = fresh.hover;
      c.actions = [...fresh.actions, ...keep];
      c.attacksPerAction = fresh.attacksPerAction;
      c.resist = fresh.resist; c.immune = fresh.immune; c.vuln = fresh.vuln; c.critOn = 20;
      c.features = [...saved.features, ...fresh.features.filter(f => !saved.features.includes(f))];
      const added = Object.keys(fresh.resources).filter(k => !c.resources[k]);
      for (const k of added) c.resources[k] = fresh.resources[k];

      const mod = ab => Math.floor((fresh.abilities[ab] - 10) / 2);
      const skills = Object.fromEntries(Object.entries(fresh.template.skillBonus || {}).map(([k, v]) => [k, mod(Arena.Rules.SKILLS[k]) + v]));
      const saves = Object.fromEntries(fresh.saves.map(ab => [ab, mod(ab) + fresh.prof]));
      c.form = { id: beast.id, name: beast.name, saved, added, skills, saves };
      battle.addEffect(c, "wildShape", { source: c, data: { form: beast.name } });
      battle.log(`${saved.name} shifts into the shape of ${/^[AEIOU]/i.test(beast.name) ? "an" : "a"} ${beast.name}.`, { actor: c, detail: `AC ${c.baseAc}, Speed ${c.baseSpeed} ft${c.baseFly ? `, fly ${c.baseFly} ft` : ""}` });
      battle.giveTempHp(c, Math.max(1, ...wsHooks(c).map(h => h.tempHpPerLevel || 0)) * lvl(c), "Wild Shape");
      battle.changed();
      return true;
    },

    revert(battle, c, silent = false) {
      const f = c.form;
      if (!f) return;
      c.form = null;
      for (const k of SWAP) c[k] = f.saved[k];
      for (const k of f.added) delete c.resources[k];
      const e = c.effects.find(x => x.key === "wildShape");
      if (e) battle.removeEffect(c, e);
      if (!battle.canStandAt(c, c.x, c.y)) { const spot = battle.nearestFreeSquare(c); if (spot) { c.x = spot.x; c.y = spot.y; } }
      if (!silent) battle.log(`${c.name} returns to their own shape.`, { actor: c });
      battle.changed();
    }
  };
  Arena.WildShape = WildShape;

  const ELEMENTS = ["cold", "fire", "lightning", "thunder"];
  const bestType = (battle, t, types, a) => types.reduce((x, y) => battle.damageMultiplier(t, y, a) > battle.damageMultiplier(t, x, a) ? y : x);
  const LANDS = {
    arid: { name: "Arid Land", ward: "fire", spells: { 3: ["blur", "burning-hands", "fire-bolt"], 5: ["fireball"], 7: ["blight"], 9: ["wall-of-stone"] } },
    polar: { name: "Polar Land", ward: "cold", spells: { 3: ["fog-cloud", "hold-person", "ray-of-frost"], 5: ["sleet-storm"], 7: ["ice-storm"], 9: ["cone-of-cold"] } },
    temperate: { name: "Temperate Land", ward: "lightning", spells: { 3: ["misty-step", "shocking-grasp", "sleep"], 5: ["lightning-bolt"], 7: ["freedom-of-movement"], 9: ["tree-stride"] } },
    tropical: { name: "Tropical Land", ward: "poison", spells: { 3: ["acid-splash", "ray-of-sickness", "web"], 5: ["stinking-cloud"], 7: ["polymorph"], 9: ["insect-plague"] } }
  };
  const landOf = e => LANDS[e?.choices?.land?.[0]] || null;
  const landSpells = (l, e) => { const land = landOf(e); return land ? Object.entries(land.spells).filter(([k]) => l >= Number(k)).flatMap(([, ids]) => ids) : []; };
  const wardType = c => c.template.natureWard || null;

  const sanctuaryOf = (battle, owner) => battle.zones.find(z => z.ownerId === owner.id && z.sanctuary) || null;
  const inSanctuary = (owner, c) => { const b = c._battle; const z = b && sanctuaryOf(b, owner); return !!z && b.inZone(z, c); };

  Arena.Features.add([
    K.text("druidic", "Druidic", "You know the secret language of druids, and Speak with Animals is always prepared."),
    K.text("primal-order-magician", "Primal Order: Magician", "One extra cantrip, and your Wisdom modifier added to Intelligence (Arcana or Nature) checks."),
    K.text("primal-order-warden", "Primal Order: Warden", "Training with Martial weapons and Medium armor."),
    {
      id: "wild-shape", name: "Wild Shape",
      text: "Bonus Action: take the shape of a Beast form you know, gaining temporary hit points equal to your Druid level. You keep your hit points, Int/Wis/Cha and class features, but can't cast spells. A Bonus Action (or dropping to 0 HP, or being Incapacitated) turns you back.",
      actions: [{
        id: "wild-shape", name: "Wild Shape", cost: "bonus", resource: "wildShape", tags: ["feature", "buff"], target: { type: "none" },
        text: "Turn into one of your known Beast forms.",
        usable: (b, a) => knownForms(a).length ? true : "No Beast forms known",
        async run(battle, actor) {
          const forms = knownForms(actor);
          const best = forms.reduce((x, y) => (formScore(actor, y) > formScore(actor, x) ? y : x));
          const pick = forms.length === 1 ? best.id : await battle.ask(actor, {
            title: "Wild Shape", text: "Which form?",
            options: forms.map(m => ({ id: m.id, label: `${m.name} (CR ${m.cr}, AC ${formAc(actor, m)}, ${m.speed} ft${m.fly ? `, fly ${m.fly}` : ""})`, primary: m === best })),
            ai: () => best.id
          });
          const beast = forms.find(m => m.id === pick) || best;
          if (!WildShape.assume(battle, actor, beast)) {
            actor.resources.wildShape.left++;
            battle.log(`${actor.name} has no room to become ${/^[AEIOU]/i.test(beast.name) ? "an" : "a"} ${beast.name}.`, { actor });
          }
        },
        estimate(b, a) {
          if (!b.enemiesOf(a).some(e => R().isActive(e))) return 0;
          if (eager(a)) return !a.form ? 9 : a.tempHp === 0 ? 4 : 0;

          return !a.form && !R().lowestSlot(a, 1) && !a.concentration ? 2.5 : 0;
        }
      }]
    },
    K.text("wild-companion", "Wild Companion", "Expend a spell slot or a use of Wild Shape to cast Find Familiar (pick it under \"Cast before the fight\"); the familiar is always Fey."),
    {
      id: "wild-resurgence", name: "Wild Resurgence",
      text: "Once on each of your turns, if you have no uses of Wild Shape left, you can expend a spell slot to regain one (no action). Once per Long Rest you can expend a use of Wild Shape to gain a level 1 spell slot.",
      actions: [
        {
          id: "wild-resurgence-shape", name: "Wild Resurgence (slot → Wild Shape)", cost: "free", tags: ["feature"], target: { type: "none" },
          text: "Expend your lowest spell slot to regain a use of Wild Shape.",
          usable: (b, a) => (a.resources.wildShape?.left || 0) > 0 ? "You still have Wild Shape uses" : b.usedThisTurn(a, "wildResurgence") ? "Once per turn" : R().lowestSlot(a, 1) ? true : "No spell slots",
          async run(battle, actor) {
            const l = R().lowestSlot(actor, 1);
            battle.oncePerTurn(actor, "wildResurgence");
            actor.spellcasting.slots[l].left--;
            actor.resources.wildShape.left++;
            battle.log(`${actor.name} trades a level ${l} spell slot for a use of Wild Shape.`, { actor });
          },
          estimate: (b, a) => eager(a) && a.form && a.tempHp === 0 ? 1 : 0
        },
        {
          id: "wild-resurgence-slot", name: "Wild Resurgence (Wild Shape → slot)", cost: "free", resource: "wildResurgence", tags: ["feature"], target: { type: "none" },
          text: "Expend a use of Wild Shape to regain a level 1 spell slot.",
          usable: (b, a) => !((a.resources.wildShape?.left || 0) > 0) ? "No Wild Shape uses" : !a.spellcasting?.slots[1] || a.spellcasting.slots[1].left >= a.spellcasting.slots[1].max ? "No spent level 1 slot" : true,
          async run(battle, actor) {
            actor.resources.wildShape.left--;
            actor.spellcasting.slots[1].left++;
            battle.log(`${actor.name} turns a use of Wild Shape into a level 1 spell slot.`, { actor });
          },
          estimate: () => 0
        }
      ]
    },
    {
      id: "primal-strike", name: "Elemental Fury: Primal Strike",
      text: "Once on each of your turns, a hit with a weapon or a Beast form's attack deals an extra 1d8 Cold, Fire, Lightning or Thunder damage (2d8 from level 15).",
      onAttackHit(h) {
        const { battle, attacker: a, target, opts } = h;
        if (!(opts.isWeapon || a.form) || opts.source?.noPrimalStrike || battle.current() !== a || !battle.oncePerTurn(a, "primalStrike")) return;
        h.extraDamage.push({ expr: lvl(a) >= 15 ? "2d8" : "1d8", type: bestType(battle, target, ELEMENTS, a), label: "Primal Strike" });
      },
      previewDamage: (b, a, t, action) => action.weapon && !action.noPrimalStrike && b.current() === a && !b.usedThisTurn(a, "primalStrike") ? (lvl(a) >= 15 ? 9 : 4.5) : 0
    },
    {
      id: "druid-potent-spellcasting", name: "Elemental Fury: Potent Spellcasting",
      text: "Add your Wisdom modifier to the damage of your Druid cantrips. From level 15 (Improved Elemental Fury), those with a range of 10 feet or more reach 300 feet farther.",
      cantripDamageBonus: (c, action) => !action?.classId || action.classId === "druid" ? Math.max(0, wis(c)) : 0,
      spellRangeBonus: (c, spell, range) => spell?.level === 0 && range >= 10 && K.lvl(c, "druid") >= 15
        && (spell.classId ? spell.classId === "druid" : !!spell.classes?.includes("druid")) ? 300 : 0
    },
    K.text("improved-elemental-fury", "Improved Elemental Fury", "Primal Strike deals 2d8; Potent Spellcasting cantrips reach 300 ft farther."),
    K.text("beast-spells", "Beast Spells", "You can cast spells in Wild Shape (except ones with a costly Material component)."),
    {
      id: "archdruid", name: "Archdruid",
      text: "Evergreen Wild Shape: when you roll Initiative with no uses of Wild Shape left, you regain one. (Nature Magician and Longevity aren't simulated.)",
      onBattleStart(battle, c) {
        const r = c.resources.wildShape;
        if (r && r.left === 0) { r.left = 1; battle.log(`${c.name} regains a use of Wild Shape (Evergreen Wild Shape).`, { actor: c }); }
      }
    },

    K.text("circle-of-the-land-spells", "Circle of the Land Spells", "Spells for your chosen land are always prepared."),
    K.text("lands-aid", "Land's Aid", "Magic action, one use of Wild Shape: a 10-ft-radius sphere within 60 ft. Enemies there make a Constitution save, taking 2d6 Necrotic damage (half on a success), and one creature of your choice there regains 2d6 hit points (damage and healing both 3d6 at level 10, 4d6 at level 14)."),
    K.text("natural-recovery", "Natural Recovery", "Once per Long Rest, cast one of your prepared circle spells (level 1+) without a slot (its own buttons). (Recovering slots on a Short Rest doesn't matter in one fight.)"),
    {
      id: "natures-ward", name: "Nature's Ward",
      text: "Immune to the Poisoned condition, and Resistance to your land's damage type (already included).",
      conditionImmune: ["poisoned"]
    },
    {
      id: "natures-sanctuary", name: "Nature's Sanctuary",
      text: "Magic action, one use of Wild Shape: spectral trees fill a 15-ft cube within 120 ft for 1 minute. You and your allies have Half Cover there and gain your Nature's Ward resistance. (Moving the cube isn't simulated.)",
      allyAcBonus(c, owner) { return inSanctuary(owner, c) && !c.effects.some(e => e.key === "halfCover") ? 2 : 0; },
      allyResist(c, owner) { return wardType(owner) && inSanctuary(owner, c) ? [wardType(owner)] : []; },
      onTurnStart(battle, c) { const z = sanctuaryOf(battle, c); if (z && battle.round >= z.untilRound) { battle.removeZone(z); battle.log(`${c.name}'s spectral trees fade.`, { actor: c }); } },
      actions: [{
        id: "natures-sanctuary", name: "Nature's Sanctuary", cost: "action", resource: "wildShape", tags: ["feature", "buff"], target: { type: "point", range: 120 },
        text: "A 15-ft cube of spectral trees: Half Cover and your ward's resistance for allies inside.",
        validPoint: (b, a, p) => b.distance(a, { x: p.x, y: p.y, size: 1 }) <= 120 ? true : "Out of range",
        async run(battle, actor, sel) {
          const old = sanctuaryOf(battle, actor);
          if (old) battle.removeZone(old);
          const cells = [];

          for (const p of [...Arena.Geometry.ring(sel.point.x, sel.point.y, 0), ...Arena.Geometry.ring(sel.point.x, sel.point.y, 1)]) if (battle.grid.inBounds(p.x, p.y)) cells.push(p);
          battle.addZone({ owner: actor, cells, name: "Nature's Sanctuary", sanctuary: true, endTurn: false, untilRound: battle.round + 10, onHit: async () => {} });
          battle.log(`Spectral trees rise around ${actor.name}'s allies (Nature's Sanctuary).`, { actor });
        },
        estimate(b, a, sel) {
          if (!sel.point || sanctuaryOf(b, a)) return 0;
          const p = sel.point;
          const inside = b.alliesOf(a, true);
          const n = inside.filter(o => !o.dead && Arena.Geometry.cellSteps(o.x, o.y, p.x, p.y) <= 1).length;
          return n >= 2 ? 2 * n : 0;
        }
      }]
    },
  ]);

  Arena.Effects.add({
    wildShape: {
      name: "Wild Shape", tone: "good",
      text: "In Beast form: the beast's Strength, Dexterity, Constitution, AC, speeds and attacks, with your own hit points and mind. Can't cast spells. A Bonus Action changes you back.",
      grantsActions: () => [{
        id: "revert-wild-shape", name: "Leave Wild Shape", cost: "bonus", tags: ["feature"], target: { type: "none" },
        text: "Return to your normal form.",
        async run(battle, actor) { WildShape.revert(battle, actor); },
        estimate: () => 0
      }],
      onTurnStart(battle, c) { if (R().isIncapacitated(c)) WildShape.revert(battle, c); },
      onRemove(battle, c) { if (c.form) WildShape.revert(battle, c, true); }
    },
  });

  function landsAid() {
    const a = Arena.Spells.builders.saveSpell({
      id: "lands-aid", name: "Land's Aid", level: 0, isSpell: false, cost: "action",
      ability: "con", damage: "2d6", type: "necrotic", half: true, resource: "wildShape", castWith: { ability: "wis" },
      scaleDamage: actor => `${lvl(actor) >= 14 ? 4 : lvl(actor) >= 10 ? 3 : 2}d6`,
      area: { shape: "sphere", radius: 10, range: 60 },
      filter: (t, actor, battle) => battle.hostile(actor, t) ? true : "Spared",
      text: "One use of Wild Shape: a 10-ft-radius sphere within 60 ft. Enemies make a Constitution save: 2d6 Necrotic, half on a success. One creature of your choice there regains 2d6 HP. Both grow to 3d6 at level 10 and 4d6 at level 14.",
      after: async (battle, actor, sel) => {
        const friends = a.affected(battle, actor, sel).filter(o => !o.dead && !battle.hostile(actor, o) && !R().cannotHeal(o));
        if (!friends.length) return;
        const hurt = friends.reduce((x, y) => (y.hp / y.maxHp < x.hp / x.maxHp ? y : x));
        const pick = friends.length === 1 ? hurt.id : await battle.ask(actor, { title: "Land's Aid", text: "Who regains hit points?", options: friends.map(o => ({ id: o.id, label: `${o.name} (${o.hp}/${o.maxHp} HP)`, primary: o === hurt })), ai: () => hurt.id });
        const t = battle.byId(pick) || hurt;
        const r = D().roll(a.damageExpr(actor));
        battle.heal(t, r.total, "Land's Aid");
      }
    });
    const est = a.estimate;
    a.estimate = function (battle, actor, sel, from) {
      const friends = sel.point ? a.affected(battle, actor, sel, from).filter(o => !o.dead && !battle.hostile(actor, o) && o.hp < o.maxHp) : [];
      const heal = friends.length ? Math.min(D().average(a.damageExpr(actor)), Math.max(...friends.map(o => o.maxHp - o.hp))) : 0;
      return est.call(this, battle, actor, sel, from) + heal - 4;
    };
    return a;
  }

  const SKILLS = ["arcana", "animal-handling", "insight", "medicine", "nature", "perception", "religion", "survival"];
  const PREPARED = K.column({ 1: 4, 2: 5, 3: 6, 4: 7, 5: 9, 6: 10, 7: 11, 8: 12, 9: 14, 10: 15, 11: 16, 13: 17, 15: 18, 17: 19, 18: 20, 19: 21, 20: 22 });
  const wildShapeUses = l => K.byLevel(l, { 2: 2, 6: 3, 17: 4 }) || 0;
  const formsKnown = l => K.byLevel(l, { 2: 4, 4: 6, 8: 8 }) || 0;
  const warden = e => e.choices?.primalOrder?.[0] === "warden";

  Arena.Classes.register({
    id: "druid", name: "Druid", hitDie: 8,

    startingEquipment: ["Leather Armor, Shield, Sickle, Druidic Focus (Quarterstaff), Explorer's Pack, Herbalism Kit, 9 GP", "50 GP"],
    primary: ["wis"], saves: ["int", "wis"], primaryText: "Wisdom",
    skills: { count: 2, from: SKILLS }, multiclassSkills: 0,
    tools: { grant: ["herbalism-kit"] },
    armor: entry => ["light", "shield", ...(warden(entry) ? ["medium"] : [])],
    weapons: (w, entry) => w.cat === "simple" || warden(entry),
    multiclass: { armor: ["light", "shield"] },
    subclassLevel: 3, asiLevels: [4, 8, 12, 16],
    spellcasting: {
      progression: "full", ability: "wis", list: "druid",
      cantrips: K.column({ 1: 2, 4: 3, 10: 4 }),
      cantripsBonus: (l, e) => e.choices?.primalOrder?.[0] === "magician" ? 1 : 0,
      prepared: PREPARED,
      alwaysPrepared: (l, e) => ["speak-with-animals", ...(e.subclass === "land" ? landSpells(l, e) : [])]
    },
    features: {
      1: ["druidic"],
      2: ["wild-shape", "wild-companion"],
      5: ["wild-resurgence"],
      15: ["improved-elemental-fury"],
      18: ["beast-spells"],
      20: ["archdruid"]
    },
    choices: [
      { key: "primalOrder", label: "Primal Order", level: 1, count: 1, options: [
        { id: "magician", name: "Magician", text: "One extra cantrip, and Wisdom bonus to Arcana and Nature checks.", features: ["primal-order-magician"],
          compile(ctx) { for (const s of ["arcana", "nature"]) ctx.skillExtra[s] = (ctx.skillExtra[s] || 0) + Math.max(1, ctx.mod("wis")); } },
        { id: "warden", name: "Warden", text: "Martial weapons and Medium armor.", features: ["primal-order-warden"] }
      ] },
      { key: "wildShapeForms", label: "Wild Shape forms", level: 2, count: l => formsKnown(l),
        options: (l, e) => eligibleBeasts(l, l >= 3 ? subclassCr(l, e.subclass) : null).map(m => ({ id: m.id, name: `${m.name} (CR ${m.cr})`, text: `${m.type}, AC ${m.ac}, Speed ${m.speed} ft${m.fly ? `, fly ${m.fly} ft` : ""}; ${(m.actions || []).map(a => a.name || a).join(", ")}${m.attacksPerAction > 1 ? ` (${m.attacksPerAction} attacks)` : ""}` })) },
      { key: "elementalFury", label: "Elemental Fury", level: 7, count: 1, options: [
        { id: "primal-strike", name: "Primal Strike", text: "Once per turn, +1d8 Cold, Fire, Lightning or Thunder on a weapon or beast-form hit.", features: ["primal-strike"] },
        { id: "potent-spellcasting", name: "Potent Spellcasting", text: "Add Wisdom to Druid cantrip damage.", features: ["druid-potent-spellcasting"] }
      ] }
    ],
    resources: l => ({ ...(l >= 2 ? { wildShape: wildShapeUses(l) } : {}), ...(l >= 5 ? { wildResurgence: 1 } : {}) }),
    compile(ctx, e, l) {
      ctx.template.wildShapeForms = [...(e.choices?.wildShapeForms || [])];
      if (l >= 3 && subclassCr(l, e.subclass) != null) ctx.template.wildShapeCr = subclassCr(l, e.subclass);

      if (l >= 2 && Arena.Spells.byId["find-familiar"]) ctx.spellActions.push({ spell: "find-familiar", castWith: { ability: "wis" }, freeResource: "wildShape", freeCost: 1, notPrepared: true, via: "wild-companion", source: "Wild Companion", classId: "druid" });
    },
    table: l => ({ "Wild Shape": wildShapeUses(l), "Known Forms": formsKnown(l), "Max CR": l >= 2 ? (l >= 8 ? "1" : l >= 4 ? "1/2" : "1/4") : "—" }),
    color: "#5E7F3B",

    subclasses: {
      land: {
        name: "Circle of the Land", source: "SRD",
        text: "Keepers of a chosen land: its spells, healing thorns and a sanctuary of spectral trees.",
        features: { 3: ["circle-of-the-land-spells", "lands-aid"], 6: ["natural-recovery"], 10: ["natures-ward"], 14: ["natures-sanctuary"] },
        choices: [{ key: "land", label: "Land", level: 3, count: 1, options: Object.entries(LANDS).map(([id, x]) => ({
          id, name: x.name, text: `Spells: ${Object.values(x.spells).flat().map(s => Arena.Spells.prettyId ? Arena.Spells.prettyId(s) : s).join(", ")}. Nature's Ward: ${cap(x.ward)}.`
        })) }],
        resources: l => (l >= 6 ? { naturalRecovery: 1 } : {}),
        compile(ctx, e, l) {
          ctx.actions.push(landsAid());
          const land = landOf(e);
          if (land && l >= 10) { ctx.resist.push(land.ward); ctx.template.natureWard = land.ward; }
          if (l >= 6) for (const id of landSpells(l, e)) {
            const s = Arena.Spells.byId[id];
            if (s && s.level >= 1 && s.level <= Arena.BuildRules.maxSpellLevel("full", l) && !s.notSimulated)
              ctx.actions.push({ spell: id, castWith: { ability: "wis" }, freeResource: "naturalRecovery", slotless: true, label: `${s.name} (Natural Recovery)`, source: "Natural Recovery", classId: "druid" });
          }
        }
      },
    }
  });
})();
