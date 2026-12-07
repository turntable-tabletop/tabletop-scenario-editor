/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const bg = (id, name, abilities, skills, feat, featList, tools) => ({ id, name, abilities, skills, feat, source: "SRD", equipment: EQUIP[id], ...(featList ? { featList } : {}), ...(tools ? { tools } : {}) });

  const EQUIP = {
    acolyte: ["Calligrapher's Supplies, Book (prayers), Holy Symbol, Parchment (10 sheets), Robe, 8 GP", "50 GP"],
    criminal: ["2 Daggers, Thieves' Tools, Crowbar, 2 Pouches, Traveler's Clothes, 16 GP", "50 GP"],
    sage: ["Quarterstaff, Calligrapher's Supplies, Book (history), Parchment (8 sheets), Robe, 8 GP", "50 GP"],
    soldier: ["Spear, Shortbow, 20 Arrows, Gaming Set (same as above), Healer's Kit, Quiver, Traveler's Clothes, 14 GP", "50 GP"]
  };
  Arena.Content.addBackgrounds([
    bg("acolyte", "Acolyte", ["int", "wis", "cha"], ["insight", "religion"], "magic-initiate", "cleric", { grant: ["calligraphers-supplies"] }),
    bg("criminal", "Criminal", ["dex", "con", "int"], ["sleight-of-hand", "stealth"], "alert", null, { grant: ["thieves-tools"] }),
    bg("sage", "Sage", ["con", "int", "wis"], ["arcana", "history"], "magic-initiate", "wizard", { grant: ["calligraphers-supplies"] }),
    bg("soldier", "Soldier", ["str", "dex", "con"], ["athletics", "intimidation"], "savage-attacker", null, { choice: { count: 1, from: ["gaming"], label: "Gaming Set" } })
  ]);
})();
