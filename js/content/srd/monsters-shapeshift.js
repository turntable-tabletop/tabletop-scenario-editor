/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const R = () => Arena.Rules;
  const tpl = id => Arena.Monsters.find(m => m.id === id && !m.source);
  const dropNotSim = (t, ...names) => { t.notSimulated = (t.notSimulated || []).filter(n => !names.includes(n)); };
  const SQUARES = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 };
  const inSun = (b, c) => !!Arena.Vision?.inSunlight?.(b, c);

  const formOf = c => c.effects?.find(e => e.key === "shapeForm") || null;
  const formId = c => formOf(c)?.data.form || "true";

  const MIST_RESIST = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];
  Arena.Effects.add({
    shapeForm: {
      name: "Shape-Shifted", tone: "neutral",
      describe: e => `In ${e.data.label} form (Shape-Shift).`,
      text: "Shape-shifted: only its size and Speeds change (and which of its actions it can use).",
      onRemove(b, c, e) {
        const o = e.data.old;
        c.baseSpeed = o.speed; c.baseFly = o.fly; c.baseSwim = o.swim; c.hover = o.hover; c.sizeWord = o.sizeWord;
        if (c.size !== o.size && !b.resize(c, o.size)) {
          c.size = o.size;
          if (!b.canStandAt(c, c.x, c.y)) { const spot = b.nearestFreeSquare(c); if (spot) { c.x = spot.x; c.y = spot.y; } }
        }
        b.changed();
      }
    },

    formClimb: { name: "Climb Speed", tone: "neutral", climbs: "walls", text: "This form has a Climb Speed." },

    formMute: { name: "Can't speak", tone: "neutral", mute: true, text: "It can't speak in this form." },

    vampireMist: {
      name: "Mist Form", tone: "neutral", noActions: true, mute: true, sharesSpace: true, conditionImmune: ["grappled", "prone", "restrained"],
      text: "A cloud of mist: no actions (Bonus Actions still work), can't speak, can enter an enemy's space and stop there, and Resistance to all damage except sunlight's.",
      resist: () => MIST_RESIST
    }
  });

  function add(t, cfg) {
    if (!t) return null;
    const forms = cfg.forms;
    const label = id => id === "true" ? (cfg.trueLabel || "true") : forms[id].label;

    for (const [id, ok] of Object.entries(cfg.only || {})) {
      const a = t.actions.find(x => x.id === id);
      if (!a) { console.warn(`monsters-shapeshift.js: ${t.id} has no action ${id}`); continue; }
      const usable = a.usable;
      a.usable = function (b, c, ...rest) {
        if (!ok.includes(formId(c))) return `Only in ${ok.map(label).join(" or ")} form`;
        return usable ? usable.call(this, b, c, ...rest) : true;
      };
      a.formOnly = ok;
      a.text = `${a.text || ""} (${ok.map(f => label(f)[0].toUpperCase() + label(f).slice(1)).join(" or ")} form only)`;
    }
    const describeForm = f => [f.size && `${f.size}`, f.speed != null && `Speed ${f.speed} ft`, f.fly && `Fly ${f.fly} ft${f.hover ? " (hover)" : ""}`, f.swim && `Swim ${f.swim} ft`].filter(Boolean).join(", ");
    t.actions.push({
      id: "shape-shift", name: "Shape-Shift", cost: cfg.cost || "bonus", tags: ["feature"], target: { type: "none" },
      text: cfg.text || `Turns into ${Object.values(forms).map(f => `${/^[aeiou]/i.test(f.label) ? "an" : "a"} ${f.label}${describeForm(f) ? ` (${describeForm(f)})` : ""}`).join(", ")}, or back into its ${label("true")} form.`,
      usable(b, c) { return cfg.usable ? cfg.usable(b, c) : true; },
      async run(b, c) {
        const now = formId(c);
        const ids = ["true", ...Object.keys(forms)].filter(id => id !== now);
        const want = cfg.ai?.(b, c);
        const pick = await b.ask(c, {
          title: "Shape-Shift", text: "Which form?",
          options: ids.map(id => ({ id, label: id === "true" ? `${label("true")[0].toUpperCase()}${label("true").slice(1)} form` : `${forms[id].label[0].toUpperCase()}${forms[id].label.slice(1)}${describeForm(forms[id]) ? ` (${describeForm(forms[id])})` : ""}`, primary: id === (want || ids[0]) })),
          ai: () => want && ids.includes(want) ? want : ids[0]
        });
        if (!pick || !ids.includes(pick)) return;
        await shift(b, c, pick);
      },
      estimate(b, c) { const w = cfg.ai?.(b, c); return w && w !== formId(c) ? 6 : 0; }
    });
    t.shapeShift = cfg;
    dropNotSim(t, "Shape-Shift");
    return t;
  }

  async function shift(b, c, id) {
    const cfg = c.template.shapeShift;
    const old = formOf(c);
    if (old) b.removeEffect(c, old);
    if (id === "true" || !cfg?.forms[id]) {
      if (old) b.log(`${c.name} returns to its ${cfg?.trueLabel || "true"} form.`, { actor: c });
      b.changed();
      await b.resolveFalls?.();
      return true;
    }
    const f = cfg.forms[id];
    const before = { speed: c.baseSpeed, fly: c.baseFly, swim: c.baseSwim, hover: c.hover, size: c.size, sizeWord: c.sizeWord };
    const squares = f.size ? SQUARES[f.size.toLowerCase()] : c.size;
    if (squares !== c.size && !b.resize(c, squares)) { b.log(`There's no room for ${c.name} to become ${f.label}.`, { actor: c }); return false; }
    if (f.size) c.sizeWord = f.size.toLowerCase();
    if (f.speed != null) c.baseSpeed = f.speed;
    if (f.fly != null) { c.baseFly = f.fly; c.hover = !!f.hover; }
    if (f.swim != null) c.baseSwim = f.swim;
    const e = b.addEffect(c, "shapeForm", { source: c, data: { form: id, label: f.label, old: before } });
    for (const k of f.extra || []) b.addEffect(c, k, { source: c, data: { whileEffect: "shapeForm" } });

    if (Arena.Effects.def("vampireMist") && (f.extra || []).includes("vampireMist"))
      for (const x of c.effects.filter(x => ["grappled", "restrained", "prone"].includes(Arena.Effects.def(x.key).conditionKey || x.key))) b.removeEffect(c, x);
    b.log(`${c.name} shape-shifts into ${/^[aeiou]/i.test(f.label) ? "an" : "a"} ${f.label}.`, { actor: c });
    b.changed();
    await b.resolveFalls?.();
    return !!e;
  }

  const allAttacks = form => (b, c) => c.actions.some(a => a.formOnly && !a.formOnly.includes(formId(c))) ? form : null;

  Arena.ShapeShift = { add, shift, formOf, formId, allAttacks };

  Arena.Features.add([{
    id: "vampire-misty-escape", name: "Misty Escape",
    text: "Dropping to 0 Hit Points away from its resting place, it turns to mist and drifts off to its resting place (it leaves the fight). In sunlight it can't Shape-Shift, so it's destroyed.",
    async onDropToZero(b, c) {
      if (inSun(b, c)) { b.log(`${c.name} can't turn to mist in the sunlight!`, { actor: c }); return false; }
      b.leaveBattle(c, `${c.name} dissolves into mist and drifts away to its resting place (Misty Escape).`);
      return true;
    }
  }]);

  const lycan = (id, animal, o) => {
    const t = tpl(id);
    if (!t) return;
    t.speed = 30;
    if (o.climbAnimalOnly) t.climb = 0;
    add(t, {
      trueLabel: "humanoid",
      forms: {
        hybrid: { label: `${animal}-humanoid hybrid`, size: o.hybrid, speed: 30 },
        animal: { label: animal, size: o.animal, speed: o.animalSpeed || 30, extra: [...(o.climbAnimalOnly ? ["formClimb"] : []), "formMute"] }
      },
      only: o.only,
      ai: allAttacks("hybrid")
    });
  };
  lycan("werewolf", "wolf", { hybrid: "Large", animal: "Medium", animalSpeed: 40, only: { bite: ["hybrid", "animal"], longbow: ["true", "hybrid"] } });
  lycan("werebear", "bear", { hybrid: "Large", animal: "Large", animalSpeed: 40, climbAnimalOnly: true, only: { bite: ["hybrid", "animal"], rend: ["hybrid", "animal"], handaxe: ["true", "hybrid"] } });
  lycan("wereboar", "boar", { hybrid: "Medium", animal: "Small", animalSpeed: 40, only: { gore: ["hybrid", "animal"], tusk: ["hybrid", "animal"], javelin: ["true", "hybrid"] } });
  lycan("wererat", "rat", { hybrid: "Medium", animal: "Small", only: { bite: ["hybrid", "animal"], "hand-crossbow": ["true", "hybrid"] } });
  lycan("weretiger", "tiger", { hybrid: "Large", animal: "Large", animalSpeed: 40, only: { bite: ["hybrid", "animal"], longbow: ["true", "hybrid"] } });

  {
    const t = tpl("weretiger");
    if (t) {
      t.actions.push({
        id: "prowl", name: "Prowl", cost: "bonus", tags: ["feature", "movement"], target: { type: "none" },
        text: "Moves up to its Speed without provoking Opportunity Attacks; at the end of the move it can Hide (tiger or hybrid form only).",
        usable: (b, c) => ["hybrid", "animal"].includes(formId(c)) ? true : "Only in tiger or hybrid form",
        async run(b, c) {
          await b.reactionMove(c, R().speed(c), { title: "Prowl" });
          if (R().isActive(c) && Arena.Hiding.canHide?.(b, c) !== false) await Arena.Hiding.hide(b, c, "Prowl");
        },
        estimate: () => 0
      });
      t.actions.find(a => a.id === "prowl").formOnly = ["hybrid", "animal"];
      dropNotSim(t, "Prowl");
    }
  }

  {
    const t = tpl("vampire");
    add(t, {
      trueLabel: "vampire",
      forms: {
        bat: { label: "bat", size: "Tiny", speed: 5, fly: 30, extra: ["formMute"] },
        mist: { label: "cloud of mist", size: "Medium", speed: 5, fly: 20, hover: true, extra: ["vampireMist"] }
      },
      only: { "grave-strike": ["true"], bite: ["true", "bat"] },
      usable: (b, c) => inSun(b, c) ? "Not in sunlight" : true,
      ai: () => null
    });
    if (t) { t.features.push("vampire-misty-escape"); dropNotSim(t, "Misty Escape"); }
  }

  add(tpl("imp"), { cost: "action", forms: { rat: { label: "rat", speed: 20, fly: 0 }, raven: { label: "raven", speed: 20, fly: 60 }, spider: { label: "spider", speed: 20, fly: 0, extra: ["formClimb"] } } });
  add(tpl("quasit"), { cost: "action", forms: { bat: { label: "bat", speed: 10, fly: 40 }, centipede: { label: "centipede", speed: 40, extra: ["formClimb"] }, toad: { label: "toad", speed: 40, swim: 40 } } });
  add(tpl("succubus"), { forms: { humanoid: { label: "Medium Humanoid", size: "Medium", fly: 0 }, small: { label: "Small Humanoid", size: "Small", fly: 0 } } });
  add(tpl("doppelganger"), { forms: { humanoid: { label: "Medium Humanoid", size: "Medium" }, small: { label: "Small Humanoid", size: "Small" } } });
  add(tpl("night-hag"), { forms: { humanoid: { label: "Medium Humanoid", size: "Medium" }, small: { label: "Small Humanoid", size: "Small" } } });
  add(tpl("oni"), { cost: "action", forms: { humanoid: { label: "Medium Humanoid", size: "Medium" }, small: { label: "Small Humanoid", size: "Small" }, giant: { label: "Large Giant", size: "Large" } } });
  add(tpl("mimic"), { trueLabel: "blob", forms: { object: { label: "Medium object", size: "Medium" }, small: { label: "Small object", size: "Small" } } });
})();
