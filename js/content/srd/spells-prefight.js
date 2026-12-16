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
      name: "Glyph of Warding", level: 3, text: "Cast before the fight (1 hour): an explosive glyph is hidden halfway between you and the enemy. The first enemy to come within 5 feet of it sets it off: each creature within 20 feet makes a Dexterity save, 5d8 damage of a type you choose (Acid, Cold, Fire, Lightning or Thunder), half on a success. +1d8 per slot level above 3rd. (Storing a spell in the glyph isn't simulated.)",
      extra: {
        prefightChoices: () => ENERGY,
        prefight(battle, c, slot, choice) {
          const type = choice || "thunder", dc = R().casting(c, Arena.Spells.byId["glyph-of-warding"]).dc, dice = `${slot + 2}d8`;
          const p = wardSpot(battle, c);
          battle.addZone({
            owner: c, x: p.x, y: p.y, radius: 5, name: "Glyph of Warding", once: true, endTurn: false,
            async onHit(b) {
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
      name: "Symbol", level: 7, text: "Cast before the fight (1 minute): a symbol is inscribed halfway between you and the enemy. When an enemy comes within 5 feet of it, every enemy within 60 feet of it is affected once: Death (Constitution save, 10d10 Necrotic, half on a success), Discord (Wisdom save or Disadvantage on attack rolls and ability checks for a minute), Pain (Constitution save or Incapacitated for a minute), Sleep (Wisdom save or Unconscious; wakes when damaged or shaken) or Stunning (Wisdom save or Stunned for a minute). (Fear, and creatures entering the lingering area later, aren't simulated.)",
      extra: {
        prefightChoices: () => [{ id: "death", label: "Death (10d10 necrotic)" }, { id: "discord", label: "Discord" }, { id: "pain", label: "Pain" }, { id: "sleep", label: "Sleep" }, { id: "stunning", label: "Stunning" }],
        prefight(battle, c, slot, choice) {
          const kind = choice || "death", dc = R().casting(c, Arena.Spells.byId.symbol).dc;
          const p = wardSpot(battle, c);
          battle.addZone({
            owner: c, x: p.x, y: p.y, radius: 5, name: "Symbol", once: true, endTurn: false,
            async onHit(b) {
              b.log(`The Symbol of ${cap(kind)} flares!`, { actor: c });
              const r = kind === "death" ? D().roll("10d10") : null;
              for (const t of b.enemiesOf(c).filter(t => R().isActive(t) && !R().isRemoved(t) && b.distance({ x: p.x, y: p.y, size: 1 }, t) <= 60)) {
                const ability = kind === "death" || kind === "pain" ? "con" : "wis";
                const effect = { discord: "symbolDiscord", pain: "incapacitated", sleep: "sleeping", stunning: "stunned" }[kind];
                const s = await b.savingThrow(t, ability, dc, { label: "Symbol", by: c, against: { pain: "incapacitated", stunning: "stunned" }[kind] || null });
                if (kind === "death") { const amt = b.saveDamage(t, r.total, s.success, true, "con"); if (amt) await b.dealDamage(t, amt, "necrotic", { attacker: c, detail: `Symbol: ${r.text}` }); }

                else if (!s.success) b.addEffect(t, effect, { source: c, ends: kind === "sleep" ? null : b.oneMinute(c) });
              }
            }
          });
        }
      }
    }),
    prefightOnly({
      name: "Magic Circle", level: 3, text: "Cast before the fight (1 minute): a 10-foot-radius circle around your starting square wards against Celestials, Elementals, Fey, Fiends or Undead (your choice): they can't willingly enter it, and have Disadvantage on attack rolls against creatures inside. (Its other protections aren't simulated.)",
      extra: {
        prefightChoices: () => ["celestial", "elemental", "fey", "fiend", "undead"],
        prefight(battle, c, slot, choice) {
          const kind = choice || "fiend";
          battle.addZone({
            owner: c, x: c.x, y: c.y, radius: 10, name: `Magic Circle (${kind})`, enter: false, endTurn: false, onHit: async () => {},
            blocksEntry: o => typeOf(o).includes(kind) && battle.hostile(c, o),
            defenseMods(ctx) { if (typeOf(ctx.attacker).includes(kind)) ctx.dis("Magic Circle"); }
          });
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
