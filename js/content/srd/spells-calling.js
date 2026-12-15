/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice;
  const { base, inRange, utility } = Arena.Spells.builders;
  const S = () => Arena.Summons;
  const typeOf = c => String(c.template?.type || (c.kind === "hero" ? "humanoid" : "")).toLowerCase();

  function callable(kinds) {
    const re = new RegExp(`\\b(${kinds.join("|")})\\b`, "i");
    return (Arena.Monsters || []).filter(m => re.test(m.type || ""))
      .sort((a, b) => Arena.crValue(a.cr) - Arena.crValue(b.cr) || a.name.localeCompare(b.name));
  }
  const choicesOf = kinds => (slot, template) => callable(kinds).map(m => ({ id: m.id, label: `${m.name} (CR ${m.cr})` }));

  function bring(battle, caster, id, label) {
    const m = (Arena.Monsters || []).find(x => x.id === id);
    if (!m) return null;
    const c = S().summon(battle, caster, { ...m, alwaysCommanded: true, summonKind: "called" }, caster, { label: m.name, link: false });
    if (c) battle.log(`${c.name} answers ${caster.name}'s ${label}.`, { actor: caster });
    return c;
  }

  Arena.Effects.add({
    waterWalking: {
      name: "Water Walk", tone: "good", waterWalk: true,
      text: "Walks on water as if it were solid ground (no swimming, no extra cost)."
    },
    phantomSteed: {
      name: "Phantom Steed", tone: "good",
      text: "A quasi-real steed (Phantom Steed): it fades as soon as it takes any damage.",
      async onDamaged(battle, c, dealt, opts, e) {
        if (c.dead) return;
        const rider = battle.riderOf?.(c);
        battle.log(`${c.name} takes a hit and fades away.`, { actor: c });
        if (rider) await battle.dismount(rider, null, { why: "the steed fades" });
        battle.kill(c, `${c.name} is gone.`);
      }
    },
    simulacrumBody: {
      name: "Simulacrum", tone: "good", diesAtZero: true, noHealing: true,
      text: "A simulacrum of snow and ice: it obeys its creator, can't regain hit points (only a repair over a Long Rest restores them) and melts away at 0 hit points."
    }
  });

  const prefightOnly = o => ({ ...base(o), tags: ["spell", "utility", "prefight"], noArena: true, target: { type: "none" }, async run() {}, ...o.extra });

  const list = [
    prefightOnly({
      name: "Phantom Steed", level: 3,
      text: "Takes a minute to cast (a Ritual), so it's cast before the fight: a Large horselike steed (a Riding Horse with a Speed of 100 ft) appears next to you and you start the fight riding it. It fades as soon as it takes any damage, and you get down unharmed.",
      extra: {
        async prefight(battle, c) {
          const horse = (Arena.Monsters || []).find(m => m.id === "riding-horse");
          if (!horse) return;
          const t = { ...horse, id: "phantom-steed", name: "Phantom Steed", speed: 100, type: "Large Beast", alwaysCommanded: true, summonKind: "steed" };
          const steed = S().summon(battle, c, t, c, { label: "Phantom Steed", link: false });
          if (!steed) return;
          battle.addEffect(steed, "phantomSteed", { source: c });
          if (Arena.Mounts?.canRide(c, steed, battle.combatants) === true) await battle.mountUp(c, steed, "controlled", { pay: false });
        }
      }
    }),
    utility({ name: "Floating Disk", level: 1, text: "A floating disk of force carries up to 500 lb behind you. It has no arena effect." }),
    {
      ...base({ name: "Water Walk", level: 3, text: "Up to ten willing creatures within 30 ft can walk on water as if it were solid ground for an hour: no swimming and no extra cost to cross it." }),
      tags: ["spell", "buff"],
      target: { type: "multi", who: "ally", range: 30, distinct: true, count: () => 10 },
      summary: () => "up to ten allies walk on water",
      validTarget(battle, actor, t, from) {
        if (!R().isActive(t)) return "Target is down";
        if (R().hasEffect(t, "waterWalking")) return "Already affected";
        return inRange(battle, actor, t, 30, from);
      },
      async run(battle, actor, sel) {
        for (const t of sel.targets) battle.addEffect(t, "waterWalking", { source: actor });
        battle.log(`${actor.name} casts Water Walk on ${sel.targets.map(t => t.name).join(", ")}.`, { actor });
      },
      estimate: () => 0
    },
    prefightOnly({
      name: "Simulacrum", level: 7,
      text: "Takes twelve hours to cast, so it's cast before the fight, of yourself: a copy with your statistics as the fight starts (spell slots included), except it's a Construct, has half your hit point maximum and can't cast Simulacrum. It acts right after you, obeys you, can't be healed, and melts away at 0 hit points.",
      extra: {
        prefight(battle, c) {
          if (!/humanoid|beast/.test(typeOf(c))) { battle.log(`${c.name} isn't a Beast or Humanoid: Simulacrum can't copy it.`, { actor: c }); return; }
          const isSim = a => a === "simulacrum" || a?.spell === "simulacrum" || a?.id === "simulacrum";
          const maxHp = Math.max(1, Math.floor(c.maxHp / 2));
          const t = {
            ...c.template, hp: maxHp, type: "Construct", alwaysCommanded: true, summonKind: "simulacrum", vanishes: true,
            actions: (c.template.actions || []).filter(a => !isSim(a)),
            features: (c.template.features || []).filter(f => f !== "prefight-casting"),
            prefight: []
          };
          const copy = S().summon(battle, c, t, c, { label: "simulacrum", link: false });
          if (!copy) return;

          copy.effects = copy.effects.filter(e => e.key !== "summoned");
          battle.addEffect(copy, "simulacrumBody", { source: c });
          copy.name = `${c.name}'s simulacrum`;

          if (c.spellcasting && copy.spellcasting) for (const [lvl, s] of Object.entries(c.spellcasting.slots)) copy.spellcasting.slots[lvl] = { max: s.max, left: s.left };
          for (const [k, r] of Object.entries(c.resources)) if (copy.resources[k]) copy.resources[k].left = r.left;
          battle.log(`A simulacrum of ${c.name}, made of snow and ice, stands ready.`, { actor: c });
        }
      }
    }),
    prefightOnly({
      name: "Planar Ally", level: 6,
      text: "Takes ten minutes to cast, so it's cast before the fight: a Celestial, Elemental or Fiend of your choice answers, its price paid, and fights for your side.",
      extra: {
        prefightChoices: choicesOf(["celestial", "elemental", "fiend"]),
        prefight(battle, c, slot, choice) {
          const id = choice || callable(["celestial", "elemental", "fiend"]).pop()?.id;
          if (id) bring(battle, c, id, "Planar Ally");
        }
      }
    }),
    prefightOnly({
      name: "Planar Binding", level: 5,
      text: "Takes an hour to cast, so it's cast before the fight: pick any Celestial, Elemental, Fey or Fiend. As the fight starts it makes a Charisma save against your spell save DC: on a failure it's bound and fights for you; on a success it breaks free and leaves.",
      extra: {
        prefightChoices: choicesOf(["celestial", "elemental", "fey", "fiend"]),
        async prefight(battle, c, slot, choice) {
          const m = (Arena.Monsters || []).find(x => x.id === (choice || callable(["celestial", "elemental", "fey", "fiend"]).pop()?.id));
          if (!m) return;
          const dc = this.casting(c).dc;
          const probe = Arena.createCombatant(m, { team: c.team, controller: c.controller, x: c.x, y: c.y });
          const roll = D().die(20), total = roll + R().saveBonus(probe, "cha");
          const detail = `Charisma save ${roll} + ${total - roll} = ${total} vs DC ${dc}`;
          if (total >= dc) { battle.log(`The ${m.name} resists Planar Binding and leaves.`, { actor: c, detail }); return; }
          battle.log(`The ${m.name} is bound to ${c.name}'s service.`, { actor: c, detail });
          bring(battle, c, m.id, "Planar Binding");
        }
      }
    })
  ];
  Arena.Spells.add(list);

  Arena.SpellDurations = Object.assign(Arena.SpellDurations || {}, { "water-walk": "1 hour" });
  Arena.SpellsCalling = { callable };
})();
