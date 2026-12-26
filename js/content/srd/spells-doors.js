/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const G = () => Arena.Geometry, O = () => Arena.Objects;
  const { base, inRange } = Arena.Spells.builders;
  const doorAt = (battle, p) => p ? battle.grid.doorAt(p.x, p.y) : null;

  const list = [
    {
      ...base({ name: "Knock", level: 2, text: "Choose a door within 60 ft that you can see. If it's locked or barred, it unlocks or unbars (one of the two if it's both). Arcane Lock on it is suppressed for 10 minutes. A loud knock sounds from it." }),
      tags: ["spell", "utility-door"],
      target: { type: "point", range: 60 },
      pointLabel: d => `Knock: open the ${O().name(d).toLowerCase()}'s ${d.locked ? "lock" : d.barred ? "bar" : "Arcane Lock"}`,
      summary: () => "unlock or unbar a door within 60 ft",
      validPoint(battle, actor, p) {
        const d = doorAt(battle, p);
        if (!d) return "Choose a door";
        if (d.commandOnly) return "Immune to Knock";
        if (!d.locked && !d.barred && !(d.arcaneLock && !d.suppressed)) return "Not locked or barred";
        return inRange(battle, actor, O().pseudo(d), 60);
      },
      async run(battle, actor, sel) {
        const d = doorAt(battle, sel.point);
        if (!d) return;
        const what = d.locked ? (d.locked = false, "lock clicks open") : d.barred ? (d.barred = null, "bar slides free") : "Arcane Lock fades";
        if (d.arcaneLock) d.suppressed = true;
        battle.grid.rev++;
        battle.log(`${actor.name} casts Knock: a loud knock, and the ${O().name(d).toLowerCase()}'s ${what}.`, { actor });
      },
      estimate: () => 0
    },
    {
      ...base({ name: "Arcane Lock", level: 2, text: "Touch a closed door: it's locked for the duration. You and your side can open it normally. For anyone else it can't be unlocked by nonmagical means: no picking it (forcing the door open still works, at its normal DC). Knock suppresses it. Lasts until dispelled. (The 25 GP gold dust is consumed.)" }),
      tags: ["spell", "utility-door"],
      target: { type: "point", range: 5 },
      pointLabel: () => "Arcane Lock this door",
      summary: () => "magically lock a door you touch",
      validPoint(battle, actor, p) {
        const d = doorAt(battle, p);
        if (!d) return "Choose a door";
        if (d.open) return "Close it first";
        if (d.arcaneLock && !d.suppressed) return "Already Arcane Locked";
        return G().distanceFt(actor, O().pseudo(d)) <= 5 ? true : "Touch: must be within 5 feet";
      },
      async run(battle, actor, sel) {
        const d = doorAt(battle, sel.point);
        if (!d) return;
        d.arcaneLock = { team: actor.team, by: actor.id };
        d.suppressed = false;
        battle.grid.rev++;
        battle.log(`${actor.name} casts Arcane Lock on the ${O().name(d).toLowerCase()}.`, { actor });
      },
      estimate: () => 0
    }
  ];
  Arena.Spells.add(list);
})();
