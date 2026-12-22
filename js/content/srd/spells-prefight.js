/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const D = () => Arena.Dice, R = () => Arena.Rules;
  const { base } = Arena.Spells.builders;
  const cap = s => s[0].toUpperCase() + s.slice(1);
  const typeOf = c => (c.template.type || (c.kind === "hero" ? "humanoid" : "")).toLowerCase();
  const OTHERWORLDLY = /aberration|celestial|elemental|fey|fiend|undead/;

  const LONG = /hour|day|until dispelled|10 minutes/i;

  const MINUTE = /\b1 minute\b/i;

  const DURATION = Arena.SpellDurations = Object.assign(Arena.SpellDurations || {}, { barkskin: "1 hour", "magic-weapon": "1 hour" });
  const durationOf = spell => Arena.SpellMeta?.[spell.id]?.d || DURATION[spell.id] || "";

  const LASTING = new Set(["false-life"]);
  function eligible(spell) {
    if (!spell || spell.notSimulated || spell.smite || !(spell.level > 0)) return false;
    if (spell.prefight || LASTING.has(spell.id)) return true;
    if (spell.id === "mage-armor") return false;
    const t = spell.target?.type;
    if (!["self", "creature", "multi"].includes(t) || spell.target.who === "enemy" || spell.tags?.includes("heal")) return false;
    const d = durationOf(spell);
    return (LONG.test(d) || MINUTE.test(d)) && (spell.tags?.includes("buff") || t === "self");
  }

  const isShort = spell => !spell.prefight && !LASTING.has(spell.id) && !LONG.test(durationOf(spell));

  function choices(spell, slot, template) {
    if (!spell.prefightChoices) return null;
    const list = spell.prefightChoices(slot || spell.level, template) || [];
    return list.map(x => typeof x === "string" ? { id: x, label: (Arena.Monsters || []).find(m => m.id === x)?.name || cap(x.replace(/[-:]/g, " ")) } : x);
  }

  function buffTargets(battle, c, spell, slot) {
    const t = spell.target;
    if (t.type !== "multi") return [c];
    const n = t.count(c, slot);
    return battle.alliesOf(c, true).filter(a => !a.companionOf || a === c)
      .sort((a, b) => (a === c ? -1 : b === c ? 1 : battle.distance(c, a) - battle.distance(c, b))).slice(0, n);
  }

  async function cast(battle, c, entry) {
    const spell = c.actions.find(a => a.id === entry.spell) || Arena.Spells.byId[entry.spell];
    if (!spell) return;
    const slot = entry.slot || spell.level;
    battle.log(`${c.name} cast ${spell.name} before the fight${slot > spell.level ? ` (${Arena.Spells.ORD[slot]} level)` : ""}.`, { actor: c });
    battle.beginSpell(c, spell, slot);
    try {
      if (spell.prefight) await spell.prefight(battle, c, slot, entry.choice || null, entry);
      else await spell.run(battle, c, { targets: buffTargets(battle, c, spell, slot), slotLevel: slot, free: true, prefight: true });
    } finally { battle.endSpell(); }
  }

  Arena.Prefight = { eligible, isShort, choices, cast };

  Arena.Features.add([{
    id: "prefight-casting", name: "Spells cast before the fight",
    text: "Spells chosen in the builder are already in effect when the fight starts (their slots are spent).",
    async onBattleStart(battle, c) { for (const entry of c.template.prefight || []) if (!c.dead) await cast(battle, c, entry); }
  }]);

  function wardSpot(battle, c) {
    const foes = battle.enemiesOf(c).filter(R().isActive);
    if (!foes.length) return { x: c.x, y: c.y };
    const e = foes.reduce((a, b) => (battle.distance(c, b) < battle.distance(c, a) ? b : a));
    let p = { x: Math.round((c.x + e.x) / 2), y: Math.round((c.y + e.y) / 2) };
    if (battle.grid.isWall(p.x, p.y)) p = { x: c.x, y: c.y };
    return p;
  }

  Arena.Effects.add({
    heroesFeast: {
      name: "Heroes' Feast", tone: "good", conditionImmune: ["poisoned", "frightened"],
      text: "Resistance to Poison damage; immune to being Poisoned or Frightened; higher hit point maximum.",
      resist: () => ["poison"]
    },

    symbolFear: {
      name: "Frightened (Symbol)", tone: "bad", condition: true, conditionKey: "frightened",
      text: "Frightened of the glyph: Disadvantage on attack rolls and ability checks, it can't move closer to the glyph, and at the start of each of its turns it moves (up to 30 ft) away from it.",
      attackerMods(ctx) { ctx.dis("attacker is Frightened"); },
      checkMods(ctx) { ctx.dis("Frightened"); },
      async onTurnStart(battle, c, e) {
        if (!R().isActive(c) || R().speed(c) < 5) return;
        const from = { ...e.data.fearFrom, size: 1 }, here = battle.distance(c, from);
        const map = battle.movementMapFor(c, 30);
        const spot = battle.bestSquare(c, map, q => battle.distance(q, from));
        if (!spot || battle.distance(spot, from) <= here) return;
        battle.log(`${c.name} backs away from the glowing Symbol.`, { actor: c });
        await battle.moveAlong(c, map.pathTo(spot.x, spot.y, spot.z));
      }
    },

    magicCircleBound: {
      name: "Bound by a Magic Circle", tone: "bad",
      text: "Held in by a reversed Magic Circle: it can't willingly leave, and has Disadvantage on attack rolls against targets outside it.",
      attackerMods(ctx, e) { const z = ctx.battle.zones.find(x => x.id === e.data.zoneId); if (z && ctx.battle.inZone(z, ctx.attacker) && !ctx.battle.inZone(z, ctx.target)) ctx.dis("Magic Circle"); }
    },
    symbolDiscord: {
      name: "Discord (Symbol)", tone: "bad",
      text: "Argues with everyone around it: Disadvantage on attack rolls and ability checks.",
      attackerMods(ctx) { ctx.dis("Symbol of Discord"); },
      checkMods(ctx) { ctx.dis("Symbol of Discord"); }
    },
    regenerating: {
      name: "Regenerate", tone: "good",
      text: "Regains 1 hit point at the start of each of its turns.",
      onTurnStart(battle, c) { if (!c.dead && c.hp < c.maxHp) battle.heal(c, 1, "Regenerate"); }
    },
    contingency: {
      name: "Contingency", tone: "good",
      text: "A stored spell takes effect the first time it drops to half its hit points or lower.",
      async onDamaged(battle, c, dealt, opts, e) {
        if (c.dead || c.hp <= 0 || c.hp > c.maxHp / 2 || !c.effects.includes(e)) return;
        battle.removeEffect(c, e);
        const spell = c.actions.find(a => a.id === e.data.spell) || Arena.Spells.byId[e.data.spell];
        if (!spell) return;
        battle.log(`${c.name}'s Contingency triggers: ${spell.name}!`, { actor: c, kind: "save" });
        battle.beginSpell(c, spell, spell.level);
        try { await spell.run(battle, c, { targets: [c], slotLevel: spell.level, free: true }); } finally { battle.endSpell(); }
      }
    }
  });

  function contingencySpells(template) {
    return (template?.actions || []).map(a => a.spell && Arena.Spells.byId[a.spell]).filter(s => s && !s.notSimulated && !s.noArena && s.level >= 1 && s.level <= 5 &&
      (s.target?.type === "self" || (["creature", "multi"].includes(s.target?.type) && s.target.who !== "enemy")));
  }

  function glyphSpells(template, slot = 3) {
    return (template?.actions || []).map(a => a.spell && Arena.Spells.byId[a.spell]).filter((s, i, all) => s && all.indexOf(s) === i && !s.notSimulated && !s.noArena && !s.smite &&
      s.level >= 1 && s.level <= slot && (s.target?.type === "creature" || (s.target?.type === "multi" && s.target.count?.(null, s.level) === 1) || ["sphere", "square"].includes(s.target?.type)));
  }

  async function glyphCast(battle, c, spell, level, t, p) {
    battle.log(`The Glyph of Warding releases ${spell.name}!`, { actor: c });
    const conc = c.concentration, zonesBefore = new Set(battle.zones), touch = c._touchFrom;
    c.concentration = null;
    c._touchFrom = { x: p.x, y: p.y, z: 0, size: 1 };
    battle.beginSpell(c, spell, level);
    try {
      const sel = ["creature", "multi"].includes(spell.target.type) ? { targets: [t], slotLevel: level, free: true, glyph: true } : { targets: [], point: { x: t.x, y: t.y }, slotLevel: level, free: true, glyph: true };
      await spell.run(battle, c, sel);
    } finally {
      battle.endSpell();
      c._touchFrom = touch;

      if (c.concentration && c.concentration !== conc) for (const z of battle.zones) if (!zonesBefore.has(z)) z.concentration = false;
      c.concentration = conc;
      battle.changed();
    }
  }

  const ENERGY = ["acid", "cold", "fire", "lightning", "thunder"];
  const HALLOW_TYPES = ["acid", "cold", "fire", "lightning", "necrotic", "radiant", "thunder"];
  const prefightOnly = o => ({ ...base(o), tags: ["spell", "utility", "prefight"], noArena: true, target: { type: "none" }, async run() {}, ...o.extra });

  const list = [
    prefightOnly({
      name: "Heroes' Feast", level: 6, text: "Cast before the fight (10 minutes, then an hour of feasting): up to twelve of you and your allies have Resistance to Poison damage, are immune to being Poisoned or Frightened, and gain 2d10 hit points and as much hit point maximum.",
      extra: {
        prefight(battle, c) {
          const r = D().roll("2d10");
          for (const a of battle.alliesOf(c, true).filter(a => !a.companionOf).slice(0, 12)) {
            battle.addEffect(a, "heroesFeast", { source: c });
            a.maxHp += r.total; a.hp += r.total;
          }
          battle.log(`The feast leaves everyone hale and fearless (+${r.total} hit points).`, { actor: c, detail: r.text });
        }
      }
    }),
    prefightOnly({
      name: "Glyph of Warding", level: 3, text: "Cast before the fight (1 hour): a glyph is hidden halfway between you and the enemy, and the first enemy to come within 5 feet of it sets it off. An explosive rune: each creature within 20 feet makes a Dexterity save, 5d8 damage of a type you choose (Acid, Cold, Fire, Lightning or Thunder), half on a success; +1d8 per slot level above 3rd. Or a spell glyph: you store a prepared spell up to the glyph's slot level (its slot is spent too) that targets one creature or makes a sphere or cylinder. When it goes off, the spell targets the creature that set it off (an area is centred on it); a Concentration spell lasts without your Concentration.",
      extra: {
        prefightChoices: (slot, template) => [...ENERGY, ...glyphSpells(template, slot).map(s => ({ id: "spell:" + s.id, label: `Spell glyph: ${s.name}` }))],

        storedSpell: choice => choice?.startsWith("spell:") ? Arena.Spells.byId[choice.slice(6)] || null : null,
        prefight(battle, c, slot, choice) {
          const stored = choice?.startsWith("spell:") ? (c.actions.find(a => a.id === choice.slice(6)) || Arena.Spells.byId[choice.slice(6)]) : null;
          const type = stored ? null : choice || "thunder", dc = R().casting(c, Arena.Spells.byId["glyph-of-warding"]).dc, dice = `${slot + 2}d8`;
          const p = wardSpot(battle, c);
          battle.addZone({
            owner: c, x: p.x, y: p.y, radius: 5, name: "Glyph of Warding", once: true, endTurn: false,
            async onHit(b, intruder) {
              if (stored) { await glyphCast(b, c, stored, stored.level, intruder, p); return; }
              b.log("The Glyph of Warding explodes!", { actor: c });
              const r = D().roll(dice);
              for (const t of b.combatants.filter(t => R().isActive(t) && !R().isRemoved(t) && b.distance({ x: p.x, y: p.y, size: 1 }, t) <= 20)) {
                const s = await b.savingThrow(t, "dex", dc, { label: "Glyph of Warding", by: c, origin: { x: p.x, y: p.y, z: 0, point: true } });
                const amt = b.saveDamage(t, r.total, s.success, true, "dex");
                if (amt) await b.dealDamage(t, amt, type, { attacker: c, detail: `Glyph: ${r.text}` });
              }
            }
          });
        }
      }
    }),
    prefightOnly({
      name: "Symbol", level: 7, text: "Cast before the fight (1 minute): a glyph is inscribed halfway between you and the enemy, set to go off when an enemy comes within 5 feet of it. It then glows for 10 minutes (the rest of the fight), filling a 60-foot-radius sphere: every creature in the sphere when it activates (your allies too) is targeted, and so is a creature that enters it for the first time on a turn or ends its turn there (once per turn). Death: Constitution save, 10d10 Necrotic, half on a success. Discord: Wisdom save or Disadvantage on attack rolls and ability checks for 1 minute. Fear: Wisdom save or Frightened of the glyph for 1 minute, moving at least 30 ft away from it on each of its turns if able. Pain: Constitution save or Incapacitated for 1 minute. Sleep: Wisdom save or Unconscious for 10 minutes (wakes when damaged or shaken). Stunning: Wisdom save or Stunned for 1 minute. (Its Dim Light isn't drawn.)",
      extra: {
        prefightChoices: () => [{ id: "death", label: "Death (10d10 necrotic)" }, { id: "discord", label: "Discord" }, { id: "fear", label: "Fear" }, { id: "pain", label: "Pain" }, { id: "sleep", label: "Sleep" }, { id: "stunning", label: "Stunning" }],
        prefight(battle, c, slot, choice) {
          const kind = choice || "death", dc = R().casting(c, Arena.Spells.byId.symbol).dc;
          const p = wardSpot(battle, c), glyph = { x: p.x, y: p.y, z: 0, point: true };

          async function strike(b, t) {
            if (!R().isActive(t) && kind !== "death") return;
            const ability = kind === "death" || kind === "pain" ? "con" : "wis";
            const effect = { discord: "symbolDiscord", fear: "symbolFear", pain: "incapacitated", sleep: "sleeping", stunning: "stunned" }[kind];
            if (effect && R().hasEffect(t, effect)) return;
            const s = await b.savingThrow(t, ability, dc, { label: "Symbol", by: c, against: { pain: "incapacitated", stunning: "stunned", fear: "frightened" }[kind] || null });
            if (kind === "death") { const r = D().roll("10d10"), amt = b.saveDamage(t, r.total, s.success, true, "con"); if (amt) await b.dealDamage(t, amt, "necrotic", { attacker: c, detail: `Symbol: ${r.text}` }); }

            else if (!s.success) b.addEffect(t, effect, { source: c, ends: kind === "sleep" ? null : b.oneMinute(c), data: kind === "fear" ? { fearFrom: glyph } : undefined });
          }
          battle.addZone({
            owner: c, x: p.x, y: p.y, radius: 5, name: "Symbol", once: true, endTurn: false,
            async onHit(b) {
              b.log(`The Symbol of ${cap(kind)} flares, and its light fills the area!`, { actor: c });

              const glow = b.addZone({ owner: c, x: p.x, y: p.y, radius: 60, name: `Symbol of ${cap(kind)}`, affectsAll: true, enter: true, endTurn: true, startTurn: false, onHit: (bb, t) => strike(bb, t) });
              for (const t of b.combatants.filter(t => !t.dead && !R().isRemoved(t) && b.inZone(glow, t))) if (b.oncePerTurn(t, "zone" + glow.id)) await strike(b, t);
            }
          });
        }
      }
    }),
    prefightOnly({
      name: "Magic Circle", level: 3, text: "Cast before the fight (1 minute): a 10-foot-radius circle around your starting square wards against Celestials, Elementals, Fey, Fiends or Undead (your choice). Creatures of that type can't willingly enter it (teleporting in takes a Charisma save first), have Disadvantage on attack rolls against targets inside, and can't Charm or Frighten anyone inside. Reversed, it keeps such creatures from leaving instead (teleporting out takes the save) and protects those outside.",
      extra: {
        prefightChoices: () => ["celestial", "elemental", "fey", "fiend", "undead"].flatMap(k => [{ id: k, label: cap(k) + "s" }, { id: k + ":reverse", label: `${cap(k)}s (reversed: keep them in)` }]),
        prefight(battle, c, slot, choice) {
          const [kind, rev] = (choice || "fiend").split(":"), reverse = rev === "reverse", dc = R().casting(c, Arena.Spells.byId["magic-circle"]).dc;
          const warded = o => typeOf(o).includes(kind) && battle.hostile(c, o);

          const zone = battle.addZone({
            owner: c, x: c.x, y: c.y, radius: 10, name: `Magic Circle (${kind}${reverse ? ", reversed" : ""})`, enter: false, endTurn: false, onHit: async () => {},
            ...(reverse ? { blocksExit: warded, teleportOutSave: { ability: "cha", dc } } : { blocksEntry: warded, teleportInSave: { ability: "cha", dc } }),
            defenseMods(ctx) { if (typeOf(ctx.attacker).includes(kind)) ctx.dis("Magic Circle"); },
            blocksConditionFrom: (b, target, source, key) => (key === "charmed" || key === "frightened") && typeOf(source).includes(kind) && b.inZone(zone, target) !== reverse
          });

          if (reverse) {
            zone.defenseMods = null;
            for (const o of battle.combatants.filter(warded)) battle.addEffect(o, "magicCircleBound", { source: c, data: { zoneId: zone.id } });
          }
        }
      }
    }),
    prefightOnly({
      name: "Forbiddance", level: 6, text: "Cast before the fight (10 minutes): the whole arena is warded. Enemy Celestials, Elementals, Fey, Fiends and Undead take 5d10 Radiant or Necrotic damage (your choice) when they enter the area on a turn or end their turn in it. (Its block on teleporting isn't simulated.)",
      extra: {
        prefightChoices: () => ["radiant", "necrotic"],
        prefight(battle, c, slot, choice) {
          const type = choice || "radiant";
          battle.addZone({
            owner: c, x: c.x, y: c.y, radius: 9999, name: "Forbiddance", enter: true,
            async onHit(b, t) {
              if (!OTHERWORLDLY.test(typeOf(t))) return;
              const r = D().roll("5d10");
              await b.dealDamage(t, r.total, type, { attacker: c, detail: `Forbiddance: ${r.text}` });
            }
          });
        }
      }
    }),
    prefightOnly({
      name: "Hallow", level: 5, text: "Cast before the fight (24 hours): a 60-foot-radius area around your starting square that enemy Celestials, Elementals, Fey, Fiends and Undead can't enter, with one extra effect: Courage (your allies there can't be Frightened), Energy Protection (your allies there resist a damage type) or Energy Vulnerability (enemies there are vulnerable to it). (The other options aren't simulated.)",
      extra: {
        prefightChoices: () => [{ id: "courage", label: "Courage" }, ...HALLOW_TYPES.map(t => ({ id: "protection:" + t, label: `Energy Protection (${t})` })), ...HALLOW_TYPES.map(t => ({ id: "vulnerability:" + t, label: `Energy Vulnerability (${t})` }))],
        prefight(battle, c, slot, choice) {
          const [mode, type] = (choice || "courage").split(":");
          battle.addZone({
            owner: c, x: c.x, y: c.y, radius: 60, name: "Hallow", enter: false, endTurn: false, onHit: async () => {},
            blocksEntry: o => OTHERWORLDLY.test(typeOf(o)) && battle.hostile(c, o),
            conditionImmune: o => mode === "courage" && !battle.hostile(c, o) ? ["frightened"] : [],
            resist: o => mode === "protection" && !battle.hostile(c, o) ? [type] : [],
            vuln: o => mode === "vulnerability" && battle.hostile(c, o) ? [type] : []
          });
        }
      }
    }),
    prefightOnly({
      name: "Contingency", level: 6, text: "Cast before the fight (10 minutes, plus casting the stored spell): pick a spell of 5th level or lower that can target you. The first time you drop to half your hit points or lower, it takes effect on you (its slot is spent too).",
      extra: {
        prefightChoices: (slot, template) => contingencySpells(template).map(s => ({ id: s.id, label: s.name })),
        prefight(battle, c, slot, choice) {
          if (!choice) return;
          battle.addEffect(c, "contingency", { source: c, data: { spell: choice } });
        }
      }
    }),
    prefightOnly({
      name: "Regenerate", level: 7, text: "Cast before the fight (1 minute): for an hour you regain 1 hit point at the start of each of your turns (even at 0 hit points). (Its first 4d8 + 15 healing is spent before the fight, at full health.)",
      extra: { prefight(battle, c) { battle.addEffect(c, "regenerating", { source: c }); } }
    }),
    {
      ...Arena.Spells.builders.utility({ name: "Prayer of Healing", level: 2, text: "Takes 10 minutes to cast, so in the arena it can only be cast before the fight, when everyone is already at full health: it has no effect here. (Up to five creatures regain 2d8 + your spellcasting modifier hit points.)" })
    }
  ];

  Arena.Spells.add(list);
})();
