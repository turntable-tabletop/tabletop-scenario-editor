/*
 * This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
 * Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
 * licensed under the Creative Commons Attribution 4.0 International License, available at
 * https://creativecommons.org/licenses/by/4.0/legalcode. See NOTICE.md.
 */
(function () {
  "use strict";
  const G = () => Arena.Geometry, B = () => Arena.Bodies, R = () => Arena.Rules;
  const { base } = Arena.Spells.builders;
  const touch = (actor, t, from = actor) => G().distanceFt({ x: from.x, y: from.y, z: from.z ?? actor.z, size: actor.size, spaceSize: actor.spaceSize }, t) <= 5;

  Arena.Effects.add({

    backFromDeath: {
      name: "Back from the dead", tone: "bad",
      text: "−4 to D20 Tests (attack rolls, ability checks, saving throws). Each Long Rest lowers the penalty by 1.",
      attackerMods(ctx) { ctx.flatBonus.push({ value: -4, label: "Back from the dead" }); },
      saveMods(ctx) { ctx.flatBonus.push({ value: -4, label: "Back from the dead" }); },
      checkMods(ctx) { ctx.flatBonus.push({ value: -4, label: "Back from the dead" }); }
    }
  });
  const ordeal = (battle, t, actor) => { if (!t.dead) battle.addEffect(t, "backFromDeath", { source: actor }); };

  const list = [
    {
      ...base({ name: "Gentle Repose", level: 2, text: "Touch a body: for the duration it's protected from decay and can't become Undead. Time under the spell doesn't count against revival limits, so Revivify keeps working on it for the rest of the fight. (The 2 CP it consumes aren't tracked.)" }),
      tags: ["spell", "utility"],
      targetDead: true,
      target: { type: "creature", who: "any", range: 5 },
      summary: () => "Stop a body's Revivify clock",
      validTarget(battle, actor, t, from = actor) {
        if (!B().isBody(t)) return "No body";
        if (t.repose != null) return "Already under Gentle Repose";
        return touch(actor, t, from) ? true : "Out of reach (touch)";
      },
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        t.repose = B().roundsLeft(battle, t);
        battle.log(`${actor.name} casts Gentle Repose on ${t.name}'s body.${t.repose > 0 ? ` Revivify will still work on it (${t.repose} rounds left, and the clock has stopped).` : ""}`, { actor });
        battle.changed();
      },

      estimate(battle, actor, sel) {
        const t = sel.targets?.[0];
        if (!t || battle.hostile(actor, t)) return 0;
        const left = B().roundsLeft(battle, t);
        return left > 0 && left <= 2 ? B().worth(t) / 3 : 0;
      }
    },
    {
      ...base({ name: "Raise Dead", level: 5, text: "Takes 1 hour, so in a fight only a Cleric's Divine Intervention can cast it (as part of a Magic action). Touch the body of a creature on your side that wasn't Undead: it returns to life with 1 hit point and a −4 penalty to D20 Tests for the rest of the fight. (The 500 GP diamond isn't tracked.)" }),
      tags: ["spell", "heal"],
      noArena: true,
      wishable: true,
      targetDead: true,
      target: { type: "creature", who: "ally", range: 5 },
      summary: () => "Bring back a dead ally (no time limit in a fight)",
      usable() { return this.viaDivine || this.viaWish ? true : "Takes 1 hour to cast (Divine Intervention or Wish can cast it as an action)"; },
      validTarget(battle, actor, t, from = actor) {
        const ok = B().canRevive(battle, actor, t, { notUndead: true });
        if (ok !== true) return ok;
        return touch(actor, t, from) ? true : "Out of reach (touch)";
      },
      async run(battle, actor, sel) {
        battle.log(`${actor.name} casts Raise Dead on ${sel.targets[0].name}.`, { actor });
        battle.revive(sel.targets[0], "Raise Dead");
        ordeal(battle, sel.targets[0], actor);
      },
      estimate: (battle, actor, sel) => sel.targets?.[0] ? B().worth(sel.targets[0]) : 0
    },
    {
      ...base({ name: "Resurrection", level: 7, text: "Takes 1 hour, so in a fight only Wish can cast it (duplicating it as an action). Touch the body of a creature on your side that wasn't Undead: it returns to life with all its hit points and a −4 penalty to D20 Tests for the rest of the fight. (The 1,000 GP diamond isn't tracked.)" }),
      tags: ["spell", "heal"],
      noArena: true,
      wishable: true,
      targetDead: true,
      target: { type: "creature", who: "ally", range: 5 },
      summary: () => "Bring back a dead ally with full hit points",
      usable() { return this.viaWish ? true : "Takes 1 hour to cast (Wish can cast it as an action)"; },
      validTarget(battle, actor, t, from = actor) {
        const ok = B().canRevive(battle, actor, t, { notUndead: true });
        if (ok !== true) return ok;
        return touch(actor, t, from) ? true : "Out of reach (touch)";
      },
      async run(battle, actor, sel) {
        const t = sel.targets[0];
        battle.log(`${actor.name} casts Resurrection on ${t.name}.`, { actor });
        battle.revive(t, "Resurrection", { hp: t.maxHp });
        ordeal(battle, t, actor);
      },
      estimate: (battle, actor, sel) => sel.targets?.[0] ? B().worth(sel.targets[0]) * 1.5 : 0
    }
  ];
  Arena.Spells.add(list);

  function interventionSpells() {
    return Arena.Spells.list.filter(s => s.classes?.includes("cleric") && s.level >= 1 && s.level <= 5 && !s.notSimulated && s.cost !== "reaction"
      && (!s.noArena || s.id === "raise-dead") && !s.prefight);
  }

  function interventionCopy(spell, e) {
    const a = Object.create(spell);
    a.name = `${spell.name} (Divine Intervention)`;
    a.cost = "action";
    a.slotless = true;
    a.freeResource = "divineIntervention";
    a.castLevel = spell.level;
    a.classId = "cleric";
    a.noArena = false;
    a.viaDivine = true;
    a.sourceLabel = "Divine Intervention";
    a.run = async function (battle, actor, sel) {
      battle.removeEffect(actor, e);
      battle.log(`${actor.name}'s deity answers: Divine Intervention.`, { actor });
      return spell.run.call(this, battle, actor, sel);
    };
    return a;
  }

  Arena.Effects.add({
    divineIntervention: {
      name: "Divine Intervention", tone: "good",
      text: "Cast the chosen Cleric spell this turn as a Magic action, with no spell slot.",
      grantsActions: (e) => {
        const s = Arena.Spells.byId[e.data.spell];
        return s ? [interventionCopy(s, e)] : [];
      }
    },
    risingZombie: {
      name: "A Zombie will rise", tone: "good",
      text: "A Humanoid this creature killed with Finger of Death rises as a Zombie at the start of its next turn.",
      async onTurnStart(battle, c, e) {
        battle.removeEffect(c, e);
        for (const id of e.data.bodies || []) raiseZombie(battle, c, battle.byId(id));
      }
    }
  });

  Arena.Features.add([{
    id: "divine-intervention", name: "Divine Intervention",
    text: "Once per Long Rest, as a Magic action: choose any Cleric spell of level 5 or lower (not a Reaction) and cast it without a spell slot or Material components. In a fight this is the only way to cast Raise Dead.",
    actions: [{
      id: "divine-intervention", name: "Divine Intervention", cost: "free", tags: ["feature"], target: { type: "none" },
      text: "Choose a Cleric spell of level 5 or lower; you can then cast it this turn as your Magic action, with no slot.",
      usable(battle, actor) {
        if (!(actor.resources.divineIntervention?.left > 0)) return "Used (once per Long Rest)";
        if (actor.effects.some(e => e.key === "divineIntervention")) return "Already called on";
        return (actor.turn?.actionsLeft || 0) >= 1 ? true : "Needs your action";
      },
      async run(battle, actor) {
        const spells = interventionSpells();

        const raise = () => {
          const rd = Arena.Spells.byId["raise-dead"];
          const body = battle.combatants.find(t => B().canRevive(battle, actor, t, { notUndead: true }) === true && B().roundsLeft(battle, t) <= 0);
          return rd && body ? "raise-dead" : "cancel";
        };
        const level = await battle.ask(actor, {
          title: "Divine Intervention", text: "Which level of Cleric spell?",
          options: [...[1, 2, 3, 4, 5].filter(l => spells.some(s => s.level === l)).map(l => ({ id: String(l), label: `Level ${l}`, primary: l === 5 })), { id: "cancel", label: "Cancel" }],
          ai: () => raise() === "cancel" ? "cancel" : "5"
        });
        if (!level || level === "cancel" || level === "no") return;
        const id = await battle.ask(actor, {
          title: "Divine Intervention", text: `Choose a level ${level} Cleric spell to cast as your Magic action (no spell slot).`,
          options: [...spells.filter(s => s.level === Number(level)).map(s => ({ id: s.id, label: s.name, primary: s.id === "raise-dead" })), { id: "cancel", label: "Cancel" }],
          ai: raise
        });
        if (!id || id === "cancel" || id === "no" || !Arena.Spells.byId[id]) return;
        battle.addEffect(actor, "divineIntervention", { source: actor, ends: { id: actor.id, at: "end" }, data: { spell: id } });
        battle.log(`${actor.name} calls on their deity: ${Arena.Spells.byId[id].name} is ready to cast.`, { actor });
      },

      estimate(battle, actor) {
        const body = battle.combatants.find(t => B().canRevive(battle, actor, t, { notUndead: true }) === true && B().roundsLeft(battle, t) <= 0
          && battle.distance(actor, t) <= R().speed(actor) + 5);
        return body ? B().worth(body) / 2 : 0;
      }
    }]
  }]);

  const isHumanoid = c => Arena.Spells.helpers.isHumanoid(c);
  function raiseZombie(battle, caster, body) {
    if (!body || !B().isBody(body) || body.repose != null || caster.dead) return;
    const tpl = (Arena.Monsters || []).find(m => m.id === "zombie");
    if (!tpl) return;
    body.noBody = true;
    const z = Arena.Summons.summon(battle, caster, { ...tpl, alwaysCommanded: true, summonKind: "undead" }, body, { label: "Zombie", link: false });
    if (z) { z.name = `${body.name} (Zombie)`; battle.log(`${body.name} rises as a Zombie under ${caster.name}'s control!`, { actor: caster, kind: "death" }); }
    battle.changed();
  }

  Arena.Revival = {
    interventionSpells,

    zombieRises(battle, caster, t) {
      if (!caster || !isHumanoid(t) || !B().isBody(t) || t.repose != null) return;
      const e = caster.effects.find(x => x.key === "risingZombie");
      if (e) e.data.bodies.push(t.id);
      else battle.addEffect(caster, "risingZombie", { source: caster, data: { bodies: [t.id] } });
      battle.log(`${t.name}'s body twitches...`, { actor: caster });
    }
  };
})();
