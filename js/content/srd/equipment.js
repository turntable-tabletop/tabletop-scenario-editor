/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";

  const W = (name, cat, kind, damage, type, props, mastery, extra = {}) =>
    ({ id: name.toLowerCase().replace(/[^a-z]+/g, "-"), name, cat, kind, damage, type, props, mastery, ...extra });

  const weapons = [

    W("Club", "simple", "melee", "1d4", "bludgeoning", ["light"], "slow"),
    W("Dagger", "simple", "melee", "1d4", "piercing", ["finesse", "light"], "nick", { thrown: [20, 60] }),
    W("Greatclub", "simple", "melee", "1d8", "bludgeoning", ["twoHanded"], "push"),
    W("Handaxe", "simple", "melee", "1d6", "slashing", ["light"], "vex", { thrown: [20, 60] }),
    W("Javelin", "simple", "melee", "1d6", "piercing", [], "slow", { thrown: [30, 120] }),
    W("Light Hammer", "simple", "melee", "1d4", "bludgeoning", ["light"], "nick", { thrown: [20, 60] }),
    W("Mace", "simple", "melee", "1d6", "bludgeoning", [], "sap"),
    W("Quarterstaff", "simple", "melee", "1d6", "bludgeoning", [], "topple", { versatile: "1d8" }),
    W("Sickle", "simple", "melee", "1d4", "slashing", ["light"], "nick"),
    W("Spear", "simple", "melee", "1d6", "piercing", [], "sap", { thrown: [20, 60], versatile: "1d8" }),

    W("Dart", "simple", "ranged", "1d4", "piercing", ["finesse"], "vex", { range: [20, 60] }),
    W("Light Crossbow", "simple", "ranged", "1d8", "piercing", ["loading", "twoHanded"], "slow", { range: [80, 320] }),
    W("Shortbow", "simple", "ranged", "1d6", "piercing", ["twoHanded"], "vex", { range: [80, 320] }),
    W("Sling", "simple", "ranged", "1d4", "bludgeoning", [], "slow", { range: [30, 120] }),

    W("Battleaxe", "martial", "melee", "1d8", "slashing", [], "topple", { versatile: "1d10" }),
    W("Flail", "martial", "melee", "1d8", "bludgeoning", [], "sap"),
    W("Glaive", "martial", "melee", "1d10", "slashing", ["heavy", "reach", "twoHanded"], "graze"),
    W("Greataxe", "martial", "melee", "1d12", "slashing", ["heavy", "twoHanded"], "cleave"),
    W("Greatsword", "martial", "melee", "2d6", "slashing", ["heavy", "twoHanded"], "graze"),
    W("Halberd", "martial", "melee", "1d10", "slashing", ["heavy", "reach", "twoHanded"], "cleave"),
    W("Lance", "martial", "melee", "1d10", "piercing", ["heavy", "reach", "twoHanded"], "topple", { unlessMounted: true }),
    W("Longsword", "martial", "melee", "1d8", "slashing", [], "sap", { versatile: "1d10" }),
    W("Maul", "martial", "melee", "2d6", "bludgeoning", ["heavy", "twoHanded"], "topple"),
    W("Morningstar", "martial", "melee", "1d8", "piercing", [], "sap"),
    W("Pike", "martial", "melee", "1d10", "piercing", ["heavy", "reach", "twoHanded"], "push"),
    W("Rapier", "martial", "melee", "1d8", "piercing", ["finesse"], "vex"),
    W("Scimitar", "martial", "melee", "1d6", "slashing", ["finesse", "light"], "nick"),
    W("Shortsword", "martial", "melee", "1d6", "piercing", ["finesse", "light"], "vex"),
    W("Trident", "martial", "melee", "1d8", "piercing", [], "topple", { thrown: [20, 60], versatile: "1d10" }),
    W("Warhammer", "martial", "melee", "1d8", "bludgeoning", [], "push", { versatile: "1d10" }),
    W("War Pick", "martial", "melee", "1d8", "piercing", [], "sap", { versatile: "1d10" }),
    W("Whip", "martial", "melee", "1d4", "slashing", ["finesse", "reach"], "slow"),

    W("Blowgun", "martial", "ranged", "1", "piercing", ["loading"], "vex", { range: [25, 100] }),
    W("Hand Crossbow", "martial", "ranged", "1d6", "piercing", ["light", "loading"], "vex", { range: [30, 120] }),
    W("Heavy Crossbow", "martial", "ranged", "1d10", "piercing", ["heavy", "loading", "twoHanded"], "push", { range: [100, 400] }),
    W("Longbow", "martial", "ranged", "1d8", "piercing", ["heavy", "twoHanded"], "slow", { range: [150, 600] }),
    W("Musket", "martial", "ranged", "1d12", "piercing", ["loading", "twoHanded"], "slow", { range: [40, 120] }),
    W("Pistol", "martial", "ranged", "1d10", "piercing", ["loading"], "vex", { range: [30, 90] })
  ];

  const A = (name, cat, ac, dexCap, str, stealth) => ({ id: name.toLowerCase().replace(/[^a-z]+/g, "-"), name, cat, ac, dexCap, str, stealth });
  const armor = [
    A("Padded Armor", "light", 11, null, 0, true),
    A("Leather Armor", "light", 11, null, 0, false),
    A("Studded Leather Armor", "light", 12, null, 0, false),
    A("Hide Armor", "medium", 12, 2, 0, false),
    A("Chain Shirt", "medium", 13, 2, 0, false),
    A("Scale Mail", "medium", 14, 2, 0, true),
    A("Breastplate", "medium", 14, 2, 0, false),
    A("Half Plate Armor", "medium", 15, 2, 0, true),
    A("Ring Mail", "heavy", 14, 0, 0, true),
    A("Chain Mail", "heavy", 16, 0, 13, true),
    A("Splint Armor", "heavy", 17, 0, 15, true),
    A("Plate Armor", "heavy", 18, 0, 15, true)
  ];

  Arena.Equipment = {
    weapons, armor,
    weapon: id => weapons.find(w => w.id === id),
    armorById: id => armor.find(a => a.id === id)
  };
})();
