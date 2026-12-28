/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules, D = () => Arena.Dice;
  const W = o => Arena.Actions.weapon(o);
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  const crValue = cr => String(cr).includes("/") ? Number(String(cr).split("/")[0]) / Number(String(cr).split("/")[1]) : Number(cr) || 0;

  const TYPE_COLORS = {
    aberration: "#6B4E8C", beast: "#7A7468", celestial: "#C9A43A", construct: "#7C8590", dragon: "#A23B3B",
    elemental: "#3F8FA0", fey: "#4F9A5E", fiend: "#8C2F2F", giant: "#8A5A3C", humanoid: "#8C6A4A",
    monstrosity: "#7D6A3A", ooze: "#5E8A3A", plant: "#4E7A3A", undead: "#6E7A5E"
  };

  const SKIP_SPELLS = ["mage-armor"];

  const MONSTER_FIXES = {};
  const CONDITION_WORD = /^(blinded|charmed|deafened|exhaustion|frightened|grappled|incapacitated|invisible|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious)\b/;

  const TRAIT_FEATURES = {
    "Magic Resistance": "magic-resistance",
    "Pack Tactics": "pack-tactics",
    "Undead Fortitude": "undead-fortitude",
    "Legendary Resistance": "legendary-resistance",
    "Flyby": "flyby",
    "Evasion": "evasion",
    "Greater Magic Resistance": "magic-resistance",
    "Regeneration": "regeneration",
    "Bloodied Fury": "bloodied-fury",
    "Blood Frenzy": "blood-frenzy",
    "Displacement": "displacement",
    "Avoidance": "avoidance",
    "Sunlight Sensitivity": "sunlight-sensitivity",
    "Incorporeal Movement": "incorporeal-movement",
    "Spider Climb": "monster-spider-climb",
    "Web Walker": "monster-web-walker"
  };

  const HARMLESS = /^(Amphibious|Water Breathing|Hold Breath|Web Walker|Illumination|Immutable Form|Siege Monster|Standing Leap|Mimicry|Divine Awareness|Inscrutable|Ethereal Sight|Forbiddance|Keen Senses|Ice Walk|Tunneler|Earth Glide|Echolocation|Beast of Burden|Disintegration|[Ss]peak [Ww]ith [\w ]+|.* Restoration)$/;

  function endsFor(battle, src, target, c) {
    if (c.ends === "startOfSourceTurn") return { id: src.id, at: "start" };
    if (c.ends === "endOfSourceNextTurn") return battle.untilEndOfNextTurn(src);
    if (c.ends === "endOfTargetNextTurn") return { id: target.id, at: "end", skip: battle.current() === target ? 1 : 0 };
    return null;
  }
  async function applyConditions(battle, src, target, conds, dc, saveAbility) {
    for (let c of conds || []) {
      if (target.dead || (c.maxSize && target.size > c.maxSize)) continue;

      if (c.random) { const key = c.random[Arena.Dice.roll(`1d${c.random.length}`).total - 1]; battle.log(`Chaos: ${cap(key)}.`, { actor: src }); c = { ...c, key }; }
      if (!Arena.Effects.catalog[c.key]) continue;
      const data = {};
      if (c.key === "grappled") data.dc = c.escape || dc || 10;
      if (c.saveEnds && dc) data.saveEnds = { ability: saveAbility, dc };

      if (c.whileGrappled) { if (!target.effects.some(e => e.key === "grappled" && e.sourceId === src.id)) continue; data.whileGrappledBy = src.id; }
      if (battle.addEffect(target, c.key, { source: src, ends: endsFor(battle, src, target, c), data })) battle.log(`${target.name} is ${Arena.Effects.def(c.key).name}.`, { actor: src });
    }
  }

  const costOf = section => section === "bonus" ? "bonus" : section === "reactions" ? "reaction" : section === "legendary" ? "legendary" : "attack";

  function limitUses(t, e, key) {
    if (e.recharge) { t.resources[key] = 1; t.recharge = { ...(t.recharge || {}), [key]: e.recharge }; return key; }
    if (e.perDay) { t.resources[key] = e.perDay; return key; }
    return undefined;
  }

  const WHEN_TEXT = { advantage: "with Advantage", selfBloodied: "while Bloodied", targetBloodied: "vs a Bloodied target", targetGrappledBySelf: "vs a target it grapples", charge: "after moving 20+ ft" };
  const whenText = x => x.when ? ` ${WHEN_TEXT[x.when] || "(condition not simulated)"}` : "";

  function attackAction(t, e, section) {
    const [main, ...rest] = e.damage;

    const alts = rest.filter(x => x.alt), extra = rest.filter(x => !x.alt);
    const ranged = e.mode === "ranged";
    const o = {
      id: `${section === "legendary" ? "leg-" : ""}${slug(e.name)}`,
      name: e.name, bonus: e.bonus, damage: main.dice, type: main.type,
      reach: ranged ? undefined : e.reach,
      range: ranged ? e.range : undefined,
      thrown: e.mode === "both" ? e.range : undefined,
      cost: section === "bonus" ? "bonus" : "attack",
      extraDamage: extra.map(x => ({ expr: x.dice, type: x.type, label: x.type, when: x.when, feet: x.feet })),
      altDamage: alts.length ? alts.map(x => ({ expr: x.dice, type: x.type, when: x.when, feet: x.feet })) : undefined,
      text: [alts.length ? alts.map(x => `or ${x.dice} ${x.type}${whenText(x)}`).join(", ") : "", extra.length ? `plus ${extra.map(x => `${x.dice} ${x.type}${whenText(x)}`).join(" and ")}` : "", (e.conditions || []).map(c => c.random ? `a random condition (${c.random.map(cap).join(", ")})` : cap(c.key)).join(", "), e.hitSave ? `${R().ABILITY_NAMES[e.hitSave.ability]} save DC ${e.hitSave.dc} or ${e.hitSave.staged ? `${cap(e.hitSave.staged.first)}, then ${cap(e.hitSave.staged.then)} if it fails again` : e.hitSave.conditions.map(c => cap(c.key)).join(", ")}` : "", e.drain ? `drains Hit Point maximum (${e.drain})` : "", e.riderNotSimulated ? "(extra effects not simulated)" : ""].filter(Boolean).join(" · ")
    };
    if (e.conditions?.length) o.onHit = async (battle, src, target) => applyConditions(battle, src, target, e.conditions, e.conditions[0].escape);

    if (e.abilityDrain) {
      const before = o.onHit;
      o.onHit = async (battle, src, target, result) => {
        if (before) await before(battle, src, target, result);
        if (!target.dead) battle.reduceAbility(target, e.abilityDrain.ability, D().roll(e.abilityDrain.dice).total, src);
      };
    }

    if (e.drain) {
      const before = o.onHit;
      o.onHit = async (battle, src, target, result) => {
        const n = target._lastDamageByType?.[e.drain] || 0;
        if (n > 0) {
          battle.reduceMaxHp(target, n, src);
          battle.log(`${target.name}'s Hit Point maximum drops by ${n}.`, { actor: src });
          battle.heal(src, n, e.name);
        }
        if (before) await before(battle, src, target, result);
      };
    }

    if (e.hitSave) o.onHit = async (battle, src, target) => {
      const h = e.hitSave;
      if (e.conditions?.length) await applyConditions(battle, src, target, e.conditions, e.conditions[0].escape);
      if (h.exceptType && new RegExp(h.exceptType, "i").test(`${target.template.type || ""} ${target.template.species || ""}`)) return;
      const save = await battle.savingThrow(target, h.ability, h.dc, { label: e.name, against: h.staged?.first || h.conditions?.[0]?.key, by: src });
      if (save.success || target.dead) return;
      if (h.staged) Arena.Effects.firstFailure(battle, src, target, { ...h.staged, ability: h.ability, dc: h.dc, label: e.name });
      else await applyConditions(battle, src, target, h.conditions, h.dc, h.ability);
    };
    return W(o);
  }

  function saveAction(t, e, section, i) {
    const tg = e.target || { kind: "one", range: 5 };
    const area = tg.kind === "line" ? { shape: "line", size: tg.size }
      : tg.kind === "cone" ? { shape: "cone", size: tg.size }
      : tg.kind === "cube" ? { shape: "cube", size: tg.size }
      : tg.kind === "sphere" && tg.range ? { shape: "sphere", radius: tg.radius, range: tg.range }
      : tg.kind === "sphere" || tg.kind === "emanation" ? { shape: "emanation", radius: tg.radius || tg.size || 5 }
      : null;
    const [d1, d2] = e.damage || [];
    const cond = (e.conditions || []).find(c => Arena.Effects.catalog[c.key]);
    const key = `${slug(e.name)}-${section}-${i}`;
    const action = Arena.Spells.builders.saveSpell({
      id: `${section === "legendary" ? "leg-" : ""}${slug(e.name)}`, name: e.name, level: 0, isSpell: false,
      cost: section === "bonus" ? "bonus" : "action",
      ability: e.ability, damage: d1?.dice, type: d1?.type, damage2: d2?.dice, type2: d2?.type, half: e.half,
      area, range: tg.range || 5, count: tg.kind === "multi" ? () => tg.count : undefined,
      condition: cond ? { key: cond.key, saveEnds: cond.saveEnds, ends: { startOfSourceTurn: "startOfNextTurn", endOfSourceNextTurn: "endOfNextTurn", endOfTargetNextTurn: "targetEndOfNextTurn" }[cond.ends] } : undefined,
      resource: limitUses(t, e, key),
      text: `${R().ABILITY_NAMES[e.ability]} save, DC ${e.dc}${d1 ? `: ${d1.dice} ${d1.type}${d2 ? ` + ${d2.dice} ${d2.type}` : ""}${e.half ? ", half on a success" : ""}` : ""}${cond ? `${d1 ? "; " : ": "}${cap(cond.key)}` : ""}${e.recharge ? ` (Recharge ${e.recharge}–6)` : e.perDay ? ` (${e.perDay}/Day)` : ""}${e.targetFilterNotSimulated ? ". (Its target restrictions aren't simulated.)" : ""}`
    });

    action.casting = () => ({ ability: e.ability, mod: 0, attack: 0, dc: e.dc });
    if (e.staged) {
      action.onFail = async (battle, src, target) => Arena.Effects.firstFailure(battle, src, target, { ...e.staged, ability: e.ability, dc: e.dc, label: e.name });
      action.text += `: ${cap(e.staged.first)}, then ${cap(e.staged.then)} if it fails again at the end of its next turn`;
    }
    return action;
  }

  function spellEntries(t, e, defaults, notSim, section) {
    const out = [];

    const lists = e.kind === "spellcasting" ? e.lists : [{ uses: e.recharge ? 1 : e.perDay || 99, spells: e.spells }];
    const ability = e.ability || defaults.ability || "cha";
    const castWith = { ability, dc: e.dc || defaults.dc || undefined, attack: e.attack || defaults.attack || undefined, noComponents: !!(e.noComponents || defaults.noComponents) };
    for (const l of lists) {
      for (const s0 of l.spells) {

        let s = s0, words = s0.name.split(" ");
        while (!Arena.Spells.byId[slug(words.join(" "))] && words.length > 1) words.pop();
        if (Arena.Spells.byId[slug(words.join(" "))]) s = { ...s0, name: words.join(" "), id: slug(words.join(" ")) };

        if (!Arena.Spells.byId[s.id] && Arena.Spells.byId[s.id.replace(/^[a-z]+-s-/, "")]) s = { ...s, id: s.id.replace(/^[a-z]+-s-/, "") };
        const spell = Arena.Spells.byId[s.id];
        if (SKIP_SPELLS.includes(s.id)) continue;
        if (!spell || spell.notSimulated) { notSim.add(`${s.name} (spell)`); continue; }
        if (spell.noArena) continue;
        const entry = { spell: s.id, castWith, source: section === "bonus" ? "Bonus Action" : undefined };
        if (spell.level > 0 || l.uses < 99) {
          const key = `${slug(e.name)}-${s.id}`;
          entry.freeResource = key; entry.slotless = true;
          t.resources[key] = Math.max(t.resources[key] || 0, l.uses);
          if (e.recharge) t.recharge = { ...(t.recharge || {}), [key]: e.recharge };
        }
        if (s.level) entry.castLevel = s.level;
        out.push(entry);
      }
    }
    return out;
  }

  function standardActions(e, section) {
    const runs = {
      dash: { text: "Gain extra movement equal to its Speed.", run: (b, a) => { a.turn.dashFeet += R().speed(a); b.log(`${a.name} dashes.`, { actor: a }); } },
      disengage: { text: "Its movement doesn't provoke Opportunity Attacks this turn.", run: (b, a) => { a.turn.disengaged = true; b.log(`${a.name} disengages.`, { actor: a }); }, tags: ["disengage"] },
      dodge: { text: "Attacks against it have Disadvantage until its next turn.", run: (b, a) => { b.addEffect(a, "dodging", { source: a, ends: { id: a.id, at: "start" } }); b.log(`${a.name} dodges.`, { actor: a }); } }
    };

    const hides = e.options.includes("hide") ? [(() => {
      const a = Arena.Hiding.hideAction({ id: `${slug(e.name)}-hide`, name: `${e.name}: Hide`, cost: section === "bonus" ? "bonus" : "action", tags: ["feature"], label: e.name });
      if (/dim light or darkness/i.test(e.text || "")) {
        const usable = a.usable;
        a.usable = (b, c) => Arena.Vision.lightAt(b, c).level >= 2 ? "Only in Dim Light or Darkness" : usable(b, c);
        a.text = "In Dim Light or Darkness only. " + a.text;
      }
      return a;
    })()] : [];
    return [...hides, ...e.options.filter(o => runs[o]).map(o => ({
      id: o === "dash" && section === "bonus" ? "cunning-dash" : `${slug(e.name)}-${o}`,
      name: `${e.name}: ${cap(o)}`, cost: section === "bonus" ? "bonus" : "action", tags: ["feature", ...(runs[o].tags || [])], target: { type: "none" },
      text: runs[o].text, async run(b, a) { await runs[o].run(b, a); }
    }))];
  }

  function teleportAction(e, section) {
    return {
      id: slug(e.name), name: e.name, cost: section === "bonus" ? "bonus" : "action", tags: ["feature"], target: { type: "point", range: e.range },
      text: `Teleport up to ${e.range} feet.`,
      validPoint: (b, a, p) => Arena.ClassKit.validTeleport(b, a, p, e.range),
      async run(b, a, sel) { await b.teleport(a, sel.point.x, sel.point.y); }
    };
  }

  function parryReaction(e) {
    return {
      id: "parry", name: e.name, cost: "reaction", trigger: "hitByAttack", tags: ["feature", "reaction"], target: { type: "none" },
      text: `+${e.bonus} AC against one ${e.meleeOnly ? "melee " : ""}attack that would hit.`,
      relevant: (b, c, info) => (!e.meleeOnly || info.opts?.mode === "melee") && info.total - e.bonus < info.needed,
      prompt: (b, c, info) => `${info.attacker.name}'s attack would hit (${info.total} vs AC ${info.needed}). ${e.name} for +${e.bonus} AC?`,
      async react(b, c, info) { info.total -= e.bonus; b.log(`${c.name} parries (+${e.bonus} AC).`, { actor: c }); },
      async run() {}
    };
  }

  function deathBurstSave(text = "") {
    const m = text.match(/(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw: DC (\d+), each creature in a (\d+)-foot Emanation/);
    if (!m) return null;
    const dmg = [...(text.split("Failure:")[1] || "").split("Success:")[0].matchAll(/\d+ \((\d+d\d+(?: ?[+-] ?\d+)?)\) ([A-Z][a-z]+) damage/g)].map(x => ({ dice: x[1].replace(/ /g, ""), type: x[2].toLowerCase() }));
    if (!dmg.length) return null;
    return { kind: "save", ability: m[1].slice(0, 3).toLowerCase(), dc: Number(m[2]), target: { kind: "emanation", radius: Number(m[3]) }, damage: dmg, conditions: [], half: /Success: Half damage/.test(text) };
  }

  function stagedFrom(text = "") {
    const m = text.match(/First Failure: The target has the (\w+) condition[\s\S]*?Second Failure: The target has the (\w+) condition/);
    if (!m || !Arena.Effects.catalog[m[1].toLowerCase()] || !Arena.Effects.catalog[m[2].toLowerCase()]) return null;
    const sv = text.match(/(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw: DC (\d+)/);
    return {
      first: m[1].toLowerCase(), then: m[2].toLowerCase(),
      thenSaveEnds: /Second Failure:[\s\S]*?repeats the save at the end of each of its turns/.test(text),
      ability: sv ? sv[1].slice(0, 3).toLowerCase() : undefined, dc: sv ? Number(sv[2]) : undefined
    };
  }

  function build(d) {
    const notSim = new Set();

    for (const sec of ["actions", "bonus", "legendary"]) for (const e of d[sec] || []) {
      if (e.kind === "other" && e.ability && e.dc && /gains 1 Exhaustion level/i.test(e.text || "")) { e.kind = "save"; e.conditions = [{ key: "exhaustion" }]; }

      const st = stagedFrom(e.text);
      if (st && e.kind === "save") { e.staged = st; e.conditions = []; }
      else if (st && e.kind === "attack" && st.dc) { e.hitSave = { ability: st.ability, dc: st.dc, conditions: [], staged: st }; e.conditions = []; }
    }
    const s = d.speeds || {};
    const typeWord = (d.type.split(" ")[1] || "").toLowerCase();
    const t = {
      id: d.id, name: d.name, cr: d.cr, xp: d.xp, kind: "monster", type: d.type, size: d.size,
      ac: d.ac, hp: d.hp, prof: d.pb || 2,

      speed: s.walk || (s.fly || s.swim ? 0 : Math.max(s.burrow || 0, s.climb || 0) || 5),
      fly: s.fly || 0, hover: !!s.hover, swim: s.swim || 0, climb: s.climb || 0,

      senses: { ...(d.senses || {}) },
      speedNote: Object.entries(s).filter(([k, v]) => k !== "walk" && k !== "fly" && k !== "swim" && k !== "climb" && k !== "hover" && v).map(([k, v]) => `${cap(k)} ${v} ft.`).join(", "),
      initiative: d.init,
      abilities: Object.assign({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, d.abilities),

      saves: d.saves || [], resist: d.resist || [], immune: (d.immune || []).filter(x => !CONDITION_WORD.test(x)), vuln: (d.vuln || []).filter(x => !/ /.test(x)),
      conditionImmune: [...(d.conditionImmune || []), ...(d.immune || []).map(x => CONDITION_WORD.exec(x)?.[1]).filter(Boolean)],

      skillProf: Object.fromEntries(Object.keys(d.skills || {}).map(k => [k, 1])),
      skillBonus: Object.fromEntries(Object.entries(d.skills || {}).map(([k, v]) => [k, v - Math.floor(((d.abilities?.[Arena.Rules.SKILLS[k]] ?? 10) - 10) / 2)])),
      skillTotals: d.skills || {},

      level: Math.max(1, Math.floor(crValue(d.cr))),
      actions: [], features: (d.vuln || []).some(x => /bless spell/i.test(x)) ? ["monster-bless-vulnerable"] : [], resources: {}, color: TYPE_COLORS[typeWord] || "#7A6A5A"
    };

    for (const tr of d.traits || []) {
      const base = tr.name.replace(/ \(.*$/, "");
      const f = TRAIT_FEATURES[base];
      if (f) {
        t.features.push(f);
        if (f === "legendary-resistance") t.resources.legendaryResistance = Number((tr.qual || "").match(/^(\d)/)?.[1] || 3);
        if (f === "regeneration") t.regeneration = { amount: tr.regen || 10, stop: tr.regenStop || [] };
      } else if (base === "Illumination" && /Bright Light in a (\d+)-foot radius and Dim Light for an additional (\d+) feet/.test(tr.text || "")) {

        const [, b, d] = tr.text.match(/Bright Light in a (\d+)-foot radius and Dim Light for an additional (\d+) feet/).map(Number);
        const id = `illumination-${b}-${d}`;
        if (!Arena.Features.byId[id]) Arena.Features.add([{ id, name: "Illumination", light: { bright: b, dim: d }, text: `Sheds Bright Light in a ${b}-foot radius and Dim Light for ${d} feet more.` }]);
        t.features.push(id);
      } else if (base === "Death Burst" && (tr.kind === "save" || deathBurstSave(tr.text))) {
        const sv = tr.kind === "save" ? tr : { ...tr, ...deathBurstSave(tr.text) };
        t.features.push("death-burst");
        t.deathBurst = saveAction(t, { ...sv, target: sv.target?.kind === "one" ? { kind: "emanation", radius: 5 } : sv.target }, "traits", 0);
      } else if (base === "Leap" && Arena.Jumping.parseLeap(tr.text)) {
        t.actions.push(Arena.Jumping.leapAction(Arena.Jumping.parseLeap(tr.text)));
      } else if (!HARMLESS.test(base) && !Arena.HarmlessTraits?.includes(base)) notSim.add(base);
    }

    const sc = (d.actions || []).find(e => e.kind === "spellcasting");
    const defaults = sc ? { ability: sc.ability, dc: sc.dc, attack: sc.attack, noComponents: sc.noComponents } : {};

    for (const section of ["actions", "bonus", "reactions"]) {
      (d[section] || []).forEach((e, i) => {
        if (e.kind === "multiattack") { t.attacksPerAction = Math.max(1, e.count || 2); t.notes = "Multiattack: any mix of its attacks (the exact combination isn't enforced)."; return; }
        if (e.kind === "attack") {
          if (section === "reactions") { notSim.add(e.name); return; }
          const a = attackAction(t, e, section);
          if (e.recharge || e.perDay) { a.resource = limitUses(t, e, `${slug(e.name)}-${i}`); }
          t.actions.push(a); return;
        }
        if (e.kind === "save" && section !== "reactions") { t.actions.push(saveAction(t, e, section, i)); return; }
        if (e.kind === "spellcasting" || (e.kind === "castSpell" && section !== "reactions")) {
          const entries = spellEntries(t, e, defaults, notSim, section);
          if (e.kind === "castSpell" && !entries.length) notSim.add(e.name);
          t.actions.push(...entries); return;
        }
        if (e.kind === "castSpell" && section === "reactions") {

          t.actions.push(...spellEntries(t, { ...e, perDay: e.perDay || 99 }, defaults, notSim, section)); return;
        }
        if (e.kind === "standard") { t.actions.push(...standardActions(e, section)); return; }
        if (e.kind === "other" && e.name === "Leap" && section !== "reactions" && Arena.Jumping.parseLeap(e.text)) { t.actions.push(Arena.Jumping.leapAction(Arena.Jumping.parseLeap(e.text))); return; }
        if (e.kind === "teleport" && section !== "reactions") { t.actions.push(teleportAction(e, section)); return; }
        if (e.kind === "parry") { t.actions.push(parryReaction(e)); return; }
        if (e.kind === "useAttack" && section === "bonus") {
          const ref = t.actions.find(a => a.weapon && a.name === e.ref);
          if (ref) { const copy = Object.create(ref); copy.id = `bonus-${ref.id}`; copy.name = `${e.name} (${ref.name})`; copy.cost = "bonus"; copy.costFor = () => "bonus"; t.actions.push(copy); return; }
        }
        notSim.add(e.name);
      });
    }

    if (d.legendary?.length) {
      const options = [];
      d.legendary.forEach((e, i) => {
        const o = { name: e.name, oncePerRound: !!e.oncePerRound };
        if (e.kind === "useAttack") {
          const ref = t.actions.find(a => a.weapon && a.name === e.ref);
          if (!ref) { notSim.add(`${e.name} (legendary)`); return; }
          Object.assign(o, { kind: "attack", actionId: ref.id, count: e.count || 1, move: !!e.move });
        } else if (e.kind === "castSpell") {
          const entries = spellEntries(t, { ...e, perDay: 99, name: `leg-${e.name}` }, defaults, notSim, "legendary");
          if (!entries.length) { notSim.add(`${e.name} (legendary)`); return; }
          Object.assign(o, { kind: "spell", entry: entries[0] });
        } else if (e.kind === "save") {
          Object.assign(o, { kind: "save", action: saveAction(t, e, "legendary", i) });
        } else if (e.kind === "useAction") {
          const ref = t.actions.find(a => a.name === e.ref);
          if (!ref) { notSim.add(`${e.name} (legendary)`); return; }
          Object.assign(o, { kind: "action", actionId: ref.id });
        } else { notSim.add(`${e.name} (legendary)`); return; }
        options.push(o);
      });
      if (options.length) t.legendary = { uses: d.legendaryUses || 3, options };
    }

    t.notSimulated = [...notSim];

    t.srdText = ["traits", "actions", "bonus", "reactions", "legendary"].map(sec => ({
      section: { traits: "Traits", actions: "Actions", bonus: "Bonus Actions", reactions: "Reactions", legendary: "Legendary Actions" }[sec],
      entries: (d[sec] || []).map(e => ({ name: e.name + (e.qual ? ` (${e.qual})` : ""), text: e.text || "" }))
    })).filter(s => s.entries.length);
    if (d.legendaryUses && d.lairUses) t.srdText.find(s => s.section === "Legendary Actions")?.entries.unshift({ name: "Legendary Action Uses", text: `${d.legendaryUses} (${d.lairUses} in its lair).` });

    if (d.lairUses || d.lairResistance) t.lair = { uses: d.lairUses, resistance: d.lairResistance };
    return Object.assign(t, MONSTER_FIXES[d.id] || {});
  }

  const HOMEBREW_MONSTERS = [];

  const shadowSwipe = (Arena.MonsterData || []).find(d => d.id === "shadow")?.actions?.find(a => a.name === "Draining Swipe");
  if (shadowSwipe) { shadowSwipe.riderNotSimulated = false; shadowSwipe.abilityDrain = { ability: "str", dice: "1d4" }; }
  Arena.Monsters = [...(Arena.MonsterData || []), ...HOMEBREW_MONSTERS].map(d => {
    try { return build(d); }
    catch (err) { console.warn(`Monster ${d.name} couldn't be built:`, err); return null; }
  }).filter(Boolean);
  Arena.MonsterBuild = build;

  Arena.inLair = t => {
    if (!t.lair) return t;
    return {
      ...t, inLair: true,
      legendary: t.legendary && { ...t.legendary, uses: t.lair.uses || t.legendary.uses },
      resources: { ...t.resources, ...(t.lair.resistance ? { legendaryResistance: t.lair.resistance } : {}) },
      subtitle: `${t.type} · in its lair`
    };
  };

  Arena.inRegion = t => {
    if (!t.regional) return t;
    return { ...t, inRegion: true, features: [...t.features, ...t.regional.features] };
  };

  Arena.crValue = crValue;
})();
