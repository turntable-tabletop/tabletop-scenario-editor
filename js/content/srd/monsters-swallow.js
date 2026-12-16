/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice;
  const tpl = id => Arena.Monsters.find(m => m.id === id && !m.source);
  const dropNotSim = (t, ...names) => { t.notSimulated = (t.notSimulated || []).filter(n => !names.includes(n)); };
  const SIZE = ["Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan"];

  function swallower(t, o) {
    const i = t.actions.findIndex(a => a.id === (o.id || "swallow"));
    const old = t.actions[i];
    const dmg = Object.entries(o.cfg.damage || {}).map(([ty, d]) => `${d} ${ty}`).join(" + ");
    const a = Arena.Swallow.action({
      cost: old?.cost || o.cost || "action", ...o,
      text: o.text || `${o.ability ? `${R().ABILITY_NAMES[o.ability]} save, DC ${o.dc}, by` : "Swallows"} one ${SIZE[o.maxRank]} or smaller creature it has Grappled (up to ${o.max} at a time)${o.now ? `; ${Object.entries(o.now).map(([ty, d]) => `${d} ${ty}`).join(" + ")} on a failure` : ""}. Inside, it's ${o.cfg.blind ? "Blinded and " : ""}Restrained with Total Cover from outside${dmg ? `, taking ${dmg} ${o.cfg.when === "eaterStart" ? "at the start of each of the swallower's turns" : o.cfg.when === "targetStart" ? "at the start of each of its own turns" : "at the end of the swallower's turn"}` : ""}.${o.cfg.threshold ? ` ${o.cfg.threshold}+ damage from inside in one turn: Constitution save (DC ${o.cfg.dc}) or it regurgitates everyone, Prone.` : ""} If the swallower dies, they crawl out Prone.`
    });
    if (i >= 0) t.actions[i] = a; else t.actions.push(a);
    if (!t.features.includes("swallower")) t.features.push("swallower");
    return a;
  }

  function noBiteWhileFull(t) {
    const bite = t.actions.find(a => a.id === "bite");
    if (!bite?.weapon) return;
    const usable = bite.weapon.usable;
    bite.weapon.usable = (b, me) => Arena.Swallow.insideOf(b, me).length ? "Its mouth is full" : usable ? usable(b, me) : true;
  }

  Arena.Effects.add({

    moundEngulfed: {
      ...Arena.Effects.def("restrained"), conditionKey: "restrained", name: "Engulfed (Shambling Mound)",
      text: "Pulled into a shambling mound: Grappled, Blinded and Restrained, taking 3d6 Lightning damage at the start of each of its turns until the grapple ends.",
      async onTurnStart(b, c, e) {
        const src = b.byId(e.sourceId);
        await b.dealDamage(c, D().roll("3d6").total, "lightning", { attacker: src, source: { name: "Engulf" } });
      },
      onRemove(b, c, e) { for (const x of c.effects.filter(x => x.key === "blinded" && x.sourceId === e.sourceId && x.data?.moundBlind)) b.removeEffect(c, x); }
    }
  });

  const FIX = {
    behir(t) { swallower(t, { ability: "dex", dc: 18, maxRank: 3, max: 1, cfg: { label: "Swallow", blind: true, damage: { acid: "6d6" }, when: "eaterStart", threshold: 30, dc: 14, within: 10 } }); },
    "purple-worm"(t) { swallower(t, { ability: "str", dc: 19, maxRank: 3, max: 3, cfg: { label: "Swallow", blind: true, damage: { acid: "5d6" }, when: "eaterStart", threshold: 30, dc: 21, within: 5 } }); },
    remorhaz(t) { swallower(t, { ability: "str", dc: 19, maxRank: 3, max: 2, cfg: { label: "Swallow", blind: true, damage: { acid: "3d6", fire: "3d6" }, when: "eaterStart", threshold: 30, dc: 15, within: 5 } }); },
    tarrasque(t) { swallower(t, { ability: "str", dc: 27, maxRank: 3, max: 6, cfg: { label: "Swallow", blind: true, damage: { acid: "16d6" }, when: "eaterStart", threshold: 60, dc: 20, within: 10 } }); },
    kraken(t) { swallower(t, { ability: "dex", dc: 25, now: { piercing: "3d8+10" }, maxRank: 3, max: 4, cfg: { label: "Swallow", damage: { acid: "7d6" }, when: "targetStart", threshold: 50, dc: 25, within: 10 } }); },
    "giant-frog"(t) {
      swallower(t, { cost: "action", maxRank: 1, max: 1, cfg: { label: "Swallow", blind: true, damage: { acid: "2d4" }, when: "eaterEnd", once: true, within: 5 } }).text =
        "Swallows a Small or smaller creature it's grappling: Blinded and Restrained with Total Cover from outside. At the end of its next turn the creature takes 2d4 Acid damage and, if it lives, is spat out Prone. It can't Bite meanwhile.";
      noBiteWhileFull(t);
      dropNotSim(t, "Swallow");
    },
    "giant-toad"(t) {
      swallower(t, { cost: "action", maxRank: 2, max: 1, cfg: { label: "Swallow", blind: true, damage: { acid: "3d6" }, when: "eaterEnd", within: 5 } });
      noBiteWhileFull(t);
      dropNotSim(t, "Swallow");
    },

    "gelatinous-cube"(t) {
      t.features.push("swallower");
      const room = (b, me) => Arena.Swallow.insideOf(b, me).reduce((s, x) => s + (R().sizeRank(x) >= 3 ? 4 : 1), 0);
      t.actions.push({
        id: "engulf", name: "Engulf", cost: "action", tags: ["feature", "movement"], target: { type: "none" },
        text: "Moves up to its Speed without provoking Opportunity Attacks. Each creature it passes within 5 ft makes a Dexterity save (DC 12): on a failure 3d6 Acid damage and it's engulfed (if it's Large or smaller and there's room: one Large or four Medium or Small creatures), on a success half damage. Engulfed: Restrained, Total Cover, no spells with a Verbal component, 3d6 Acid at the start of each of the cube's turns, moving with the cube; an action and a DC 12 Strength (Athletics) check gets out.",
        async run(b, me) {
          await Arena.Trails.trailMove(b, me, R().speed(me), {
            title: "Engulf",
            each: async x => {
              if (x._insideOf) return;
              const s = await b.savingThrow(x, "dex", 12, { label: "Engulf", by: me });
              const roll = D().roll("3d6").total;
              await b.dealDamage(x, s.success ? Math.floor(roll / 2) : roll, "acid", { attacker: me, source: { name: "Engulf" } });
              const need = R().sizeRank(x) >= 3 ? 4 : 1;
              if (s.success || x.dead || !R().isAlive(x) || R().sizeRank(x) > 3 || room(b, me) + need > 4) return;
              Arena.Swallow.swallow(b, me, x, { label: "Engulf", engulf: true, damage: { acid: "3d6" }, when: "eaterStart", breakOut: { dc: 12 }, prone: false, within: 5 });
            }
          });
        },
        estimate: (b, me) => Arena.Trails.trailEstimate(9, m => R().speed(m))(b, me)
      });
      dropNotSim(t, "Engulf", "Ooze Cube");
    },
    "shambling-mound"(t) {
      const i = t.actions.findIndex(a => a.id === "engulf");
      const old = t.actions[i];
      if (!old) return;
      const a = Arena.Spells.builders.saveSpell({
        id: "engulf", name: "Engulf", level: 0, isSpell: false, cost: old.cost, ability: "str", range: 5,
        text: "Strength save, DC 15, by one Medium or smaller creature within 5 ft: on a failure it's pulled in, Grappled (escape DC 14), Blinded and Restrained until the grapple ends, and takes 3d6 Lightning damage at the start of each of its turns. One creature at a time.",
        filter: (x, me, b) => R().sizeRank(x) > 2 ? "Too big" : b.combatants.some(o => o.effects.some(e => e.key === "moundEngulfed" && e.sourceId === me.id)) ? "Already engulfing someone" : true,
        onFail: async (b, me, x) => {
          if (!b.addEffect(x, "grappled", { source: me, data: { dc: 14 } })) return;
          b.addEffect(x, "moundEngulfed", { source: me, data: { whileGrappledBy: me.id } });
          b.addEffect(x, "blinded", { source: me, data: { whileGrappledBy: me.id, moundBlind: true } });
          b.log(`${me.name} engulfs ${x.name}.`, { actor: me });
        }
      });
      a.casting = old.casting;
      t.actions[i] = a;
    }
  };

  for (const [id, fix] of Object.entries(FIX)) { const t = tpl(id); if (t) fix(t); else console.warn(`monsters-swallow.js: no SRD monster ${id}`); }
})();
