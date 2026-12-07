/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const t = (id, name, kind, ability, skills = []) => ({ id, name, kind, ability, skills });
  const list = [

    t("alchemists-supplies", "Alchemist's Supplies", "artisan", "int", ["arcana"]),
    t("brewers-supplies", "Brewer's Supplies", "artisan", "int"),
    t("calligraphers-supplies", "Calligrapher's Supplies", "artisan", "dex", ["history"]),
    t("carpenters-tools", "Carpenter's Tools", "artisan", "str"),
    t("cartographers-tools", "Cartographer's Tools", "artisan", "wis", ["survival"]),
    t("cobblers-tools", "Cobbler's Tools", "artisan", "dex"),
    t("cooks-utensils", "Cook's Utensils", "artisan", "wis"),
    t("glassblowers-tools", "Glassblower's Tools", "artisan", "int"),
    t("jewelers-tools", "Jeweler's Tools", "artisan", "int"),
    t("leatherworkers-tools", "Leatherworker's Tools", "artisan", "dex"),
    t("masons-tools", "Mason's Tools", "artisan", "str"),
    t("painters-supplies", "Painter's Supplies", "artisan", "wis"),
    t("potters-tools", "Potter's Tools", "artisan", "int"),
    t("smiths-tools", "Smith's Tools", "artisan", "str"),
    t("tinkers-tools", "Tinker's Tools", "artisan", "dex", ["investigation"]),
    t("weavers-tools", "Weaver's Tools", "artisan", "dex"),
    t("woodcarvers-tools", "Woodcarver's Tools", "artisan", "dex"),

    t("disguise-kit", "Disguise Kit", "other", "cha", ["deception"]),
    t("forgery-kit", "Forgery Kit", "other", "dex", ["deception"]),
    t("herbalism-kit", "Herbalism Kit", "other", "int", ["medicine", "nature"]),
    t("navigators-tools", "Navigator's Tools", "other", "wis", ["survival"]),
    t("poisoners-kit", "Poisoner's Kit", "other", "int", ["nature"]),
    t("thieves-tools", "Thieves' Tools", "other", "dex", ["sleight-of-hand"]),

    t("dice-set", "Dice Set", "gaming", "wis"),
    t("dragonchess-set", "Dragonchess Set", "gaming", "wis"),
    t("playing-cards", "Playing Cards", "gaming", "wis"),
    t("three-dragon-ante", "Three-Dragon Ante Set", "gaming", "wis"),

    ...["Bagpipes", "Drum", "Dulcimer", "Flute", "Horn", "Lute", "Lyre", "Pan Flute", "Shawm", "Viol"]
      .map(n => t(n.toLowerCase().replace(/ /g, "-"), n, "instrument", "cha", ["performance"]))
  ];
  const byId = Object.fromEntries(list.map(x => [x.id, x]));
  const KIND_NAMES = { artisan: "Artisan's Tools", gaming: "Gaming Set", instrument: "Musical Instrument", other: "tool" };
  Arena.Tools = {
    list, byId, KIND_NAMES,
    get: id => byId[id],

    choice: (...kinds) => list.filter(x => kinds.includes(x.kind)).map(x => x.id),
    name: id => byId[id]?.name || id
  };
})();
