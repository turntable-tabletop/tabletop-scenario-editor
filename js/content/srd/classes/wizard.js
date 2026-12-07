/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const K = Arena.ClassKit, R = () => Arena.Rules, D = () => Arena.Dice;
  const lvl = c => K.lvl(c, "wizard");
  const has = (c, id) => c.features.some(f => f.id === id);

  Arena.Features.add([
    K.text("ritual-adept", "Ritual Adept", "Cast ritual spells from your spellbook. (Not relevant in a fight.)"),
    K.text("arcane-recovery", "Arcane Recovery", "Recovers spell slots on a Short Rest (not used in a single fight)."),
    K.text("scholar", "Scholar", "Expertise in one of Arcana, History, Investigation, Medicine, Nature or Religion that you're proficient in."),
    K.text("memorize-spell", "Memorize Spell", "Swap one prepared spell on a Short Rest. (Not relevant in a fight.)"),
    K.text("spell-mastery", "Spell Mastery", "Cast your chosen 1st- and 2nd-level spells (each with a casting time of an Action) at their lowest level without a slot, as often as you like."),
    K.text("signature-spells", "Signature Spells", "Two 3rd-level spells you can each cast once per rest without a slot."),

    K.text("evocation-savant", "Evocation Savant", "Free Evocation spells for your spellbook. (Not relevant in a fight.)"),
    K.text("potent-cantrip", "Potent Cantrip", "When a damaging cantrip misses or the target succeeds on its save, the target still takes half damage."),
    K.text("sculpt-spells", "Sculpt Spells", "Allies caught in your Evocation spells automatically succeed on the save and take no damage."),
    {
      id: "empowered-evocation", name: "Empowered Evocation",
      text: "Add your Intelligence modifier to one damage roll of your Evocation spells.",
      spellDamageBonus: (c, action) => action?.school === "Evocation" ? Math.max(0, R().abilityMod(c, "int")) : 0
    },
    {
      id: "overchannel", name: "Overchannel",
      text: "When you cast a damaging spell with a 1st–5th level slot, you can deal maximum damage. The first time is free; after that you take 2d12 Necrotic per slot level (growing each time).",
      async beforeSpellDamage(battle, c, action, sel) {
        if (sel.free || !sel.slotLevel || sel.slotLevel > 5 || sel.overchannel !== undefined) return;
        const uses = c._overchannelUses || 0;
        const cost = uses ? ` (you'll take ${uses + 1}d12 × ${sel.slotLevel} Necrotic damage)` : " (free the first time)";
        sel.overchannel = await K.askUse(battle, c, "Overchannel", `Deal maximum damage with ${action.name}?${cost}`, () => uses === 0 && sel.slotLevel >= 3);
        if (!sel.overchannel) return;
        if (uses) { const r = D().roll(`${(uses + 1) * sel.slotLevel}d12`); c._ignoreResist = true; await battle.dealDamage(c, r.total, "necrotic", { detail: `Overchannel backlash: ${r.text}` }); c._ignoreResist = false; }
        c._overchannelUses = uses + 1;
      }
    },
  ]);

  const PREPARED = K.column({ 1: 4, 2: 5, 3: 6, 4: 7, 5: 9, 6: 10, 7: 11, 8: 12, 9: 14, 10: 15, 11: 16, 13: 17, 14: 18, 15: 19, 16: 21, 17: 22, 18: 23, 19: 24, 20: 25 });
  const wizardSpellsOf = (level, filter = () => true) => () => Arena.listSpells("wizard", level, level).filter(filter).map(id => ({ id, name: Arena.Spells.get(id).name, text: Arena.Spells.get(id).text }));

  let castTimes = null;
  const castTimeOf = id => (castTimes = castTimes || Object.fromEntries((Arena.SpellIndex || []).map(r => [r[0].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), r[4]])))[id];

  const castWithAction = id => { const t = castTimeOf(id); if (t) return /^Action\b/.test(t); const s = Arena.Spells.get(id); return s.cost === "action" && !s.prefight; };

  Arena.Classes.register({
    id: "wizard", name: "Wizard", hitDie: 6,

    startingEquipment: ["2 Daggers, Arcane Focus (Quarterstaff), Robe, Spellbook, Scholar's Pack, 5 GP", "55 GP"],
    primary: ["int"], saves: ["int", "wis"], primaryText: "Intelligence",
    skills: { count: 2, from: ["arcana", "history", "insight", "investigation", "medicine", "nature", "religion"] },
    armor: [], weapons: "simple", multiclass: {},
    subclassLevel: 3,
    spellcasting: { progression: "full", ability: "int", list: "wizard", cantrips: K.column({ 1: 3, 4: 4, 10: 5 }), prepared: PREPARED },
    features: {
      1: ["ritual-adept", "arcane-recovery"],
      2: ["scholar"],
      5: ["memorize-spell"],
      18: ["spell-mastery"],
      20: ["signature-spells"]
    },
    choices: [
      { key: "spellMastery1", label: "Spell Mastery (1st-level spell)", level: 18, count: 1, options: wizardSpellsOf(1, castWithAction) },
      { key: "spellMastery2", label: "Spell Mastery (2nd-level spell)", level: 18, count: 1, options: wizardSpellsOf(2, castWithAction) },
      { key: "signatureSpells", label: "Signature Spells (3rd level)", level: 20, count: 2, options: wizardSpellsOf(3) }
    ],
    compile(ctx, e, l) {
      if (l >= 2) ctx.addSkillChoice({ key: "wizard-scholar", label: "Scholar (Expertise)", count: 1, kind: "expertise", from: ["arcana", "history", "investigation", "medicine", "nature", "religion"] });
      for (const k of ["spellMastery1", "spellMastery2"]) {
        const id = e.choices?.[k]?.[0];
        if (id && Arena.Spells.byId[id] && !castWithAction(id)) { ctx.errors.push(`Spell Mastery: ${Arena.Spells.get(id).name} isn't cast with an Action; pick another spell.`); continue; }
        if (id) { ctx.actions.push({ spell: id, castWith: { ability: "int" }, freeResource: `mastery-${id}`, slotless: false, source: "Spell Mastery", classId: "wizard" }); ctx.resources[`mastery-${id}`] = 99; (ctx.atWill = ctx.atWill || []).push(id); }
      }
      for (const id of e.choices?.signatureSpells || []) {
        ctx.actions.push({ spell: id, castWith: { ability: "int" }, freeResource: `signature-${id}`, source: "Signature Spell", classId: "wizard" });
        ctx.resources[`signature-${id}`] = 1;
      }
    },
    color: "#B04E4E",

    subclasses: {
      evoker: {
        name: "Evoker", source: "SRD",
        text: "Explosive elemental magic.",
        features: { 3: ["evocation-savant", "potent-cantrip"], 6: ["sculpt-spells"], 10: ["empowered-evocation"], 14: ["overchannel"] }
      },
    }
  });
})();
