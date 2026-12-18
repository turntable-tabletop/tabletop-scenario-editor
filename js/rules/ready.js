(function () {
  "use strict";
  const R = () => Arena.Rules, V = () => Arena.Vision;

  Arena.Effects.add({
    readied: {
      name: "Readied", tone: "good",
      label: e => `Readied: ${e.data.name}`,
      text: "Holding an attack or a spell, to release with its Reaction when an enemy moves within reach or range (until the start of its next turn).",
      describe: e => `Readied ${e.data.name}${e.data.targetName ? ` (against ${e.data.targetName})` : ""}.`,

      onRemove(battle, c, e) {
        const conc = c.concentration;
        if (conc?.ending || !conc?.links?.some(l => l.effect === e)) return;
        conc.links = conc.links.filter(l => l.effect !== e);
        battle.endConcentration(c, "the readied spell is lost");
      }
    }
  });

  const readiedOf = c => c.effects?.find(e => e.key === "readied") || null;

  const attacksOf = (battle, c) => battle.actionsOf(c).filter(a => a.weapon && a.cost === "attack" && a.target?.type === "creature");

  const spellsOf = (battle, c) => {
    if (R().effectDefs(c).some(x => x.def.blocksSpells)) return [];
    return battle.actionsOf(c).filter(a => a.tags?.includes("spell") && a.cost === "action" && a.target?.type === "creature" &&
      a.target.who !== "self" && a.target.who !== "ally" && !(a.target.count > 1) && !(battle.needsVoice(a) && battle.voiceless(c)) &&
      (!(a.level > 0) || a.slotless || R().lowestSlot(c, a.level) || (a.freeResource && c.resources[a.freeResource]?.left >= (a.freeCost ?? 1))));
  };

  function ready(battle, c, { action, targetId = null }) {
    const kind = action.tags?.includes("spell") ? "spell" : "attack";
    const data = { kind, actionId: action.id, name: action.name, targetId, targetName: targetId ? battle.byId(targetId)?.name : null };
    if (kind === "spell" && action.level > 0) {
      const slot = action.slotless ? null : R().lowestSlot(c, action.level);
      if (slot) { c.spellcasting.slots[slot].left--; data.slot = slot; }
      else if (action.freeResource && c.resources[action.freeResource]?.left >= (action.freeCost ?? 1)) { c.resources[action.freeResource].left -= action.freeCost ?? 1; data.slot = action.castLevel || action.level; data.free = true; }
      else return null;
    }
    const e = battle.addEffect(c, "readied", { source: c, ends: { id: c.id, at: "start" }, data });

    if (kind === "spell") battle.startConcentration(c, `${action.name} (readied)`, [{ target: c, effect: e }]);
    battle.log(`${c.name} readies ${action.name}${data.targetName ? ` against ${data.targetName}` : ""}.`, { actor: c });
    return e;
  }

  async function release(battle, c, e, t) {
    const action = battle.actionsOf(c).find(a => a.id === e.data.actionId);
    c.reactionAvailable = false;

    if (e.data.kind === "spell" && c.concentration?.links?.some(l => l.effect === e)) { c.concentration.links = []; c.concentration = null; }
    battle.removeEffect(c, e);
    if (!action) return;
    battle.log(`${c.name} releases the readied ${action.name} at ${t.name}!`, { actor: c });
    const sel = { targets: [t], opportunity: true };
    if (e.data.kind === "spell") {
      sel.slotLevel = e.data.slot || action.level; sel.free = true;
      battle.beginSpell(c, action, sel.slotLevel);
      try { await action.run(battle, c, sel); } finally { battle.endSpell(); }
      await battle.runHooks("afterCastSpell", c, action, sel);
    } else await action.run(battle, c, sel);
    await battle.resolveFalls();
    battle.changed();
  }

  async function afterMove(battle, mover) {
    for (const c of battle.enemiesOf(mover)) {
      const e = readiedOf(c);
      if (!e || !R().isActive(mover) || battle.over) continue;
      if (e.data.targetId && e.data.targetId !== mover.id) continue;
      if (!R().isActive(c) || !R().canReact(c) || !V().canSee(battle, c, mover)) continue;
      const action = battle.actionsOf(c).find(a => a.id === e.data.actionId);
      if (!action || Arena.Actions.isValidTarget(battle, c, action, mover) !== true) continue;
      const choice = await battle.ask(c, {
        title: "Readied", text: `${mover.name} moved within reach. Release your readied ${action.name} at it (uses your Reaction)?`,
        options: [{ id: "yes", label: `Release ${action.name}`, primary: true }, { id: "no", label: "Not yet" }], ai: () => "yes"
      });
      if (choice === "yes") await release(battle, c, e, mover);
    }
  }

  function readyAction() {
    return {
      id: "ready", name: "Ready", cost: "action", tags: ["basic"], target: { type: "none" },
      text: "Ready one weapon attack, or a single-target spell (its slot is spent now and you hold it with Concentration). Until the start of your next turn, when an enemy moves within reach or range, you can release it with your Reaction.",
      usable(b, a) {
        if (readiedOf(a)) return "Already readied";
        return attacksOf(b, a).length || spellsOf(b, a).length ? true : "Nothing to ready";
      },
      async run(battle, actor) {
        const options = [...attacksOf(battle, actor), ...spellsOf(battle, actor)];
        if (!options.length) return;
        const what = await battle.ask(actor, {
          title: "Ready", text: "What do you ready?",
          options: options.map((a, i) => ({ id: String(i), label: a.tags?.includes("spell") ? `${a.name} (spell)` : a.name, primary: i === 0 })), ai: () => "0"
        });
        const action = options[Number(what)] || options[0];
        const foes = battle.enemiesOf(actor).filter(e => R().isActive(e) && !Arena.Hiding.isHidden(e));
        const who = foes.length > 1 ? await battle.ask(actor, {
          title: "Ready", text: `Release ${action.name} when which enemy moves within reach or range?`,
          options: [{ id: "any", label: "Any enemy", primary: true }, ...foes.map(e => ({ id: e.id, label: e.name }))], ai: () => "any"
        }) : "any";
        if (!ready(battle, actor, { action, targetId: who === "any" ? null : who })) battle.log(`${actor.name} has no spell slot to ready ${action.name}.`, { actor });
      },
      estimate: () => 0
    };
  }

  const standard = Arena.Actions.standard;
  Arena.Actions.standard = () => [...standard(), readyAction()];

  Arena.Ready = { ready, release, afterMove, readiedOf, attacksOf, spellsOf, readyAction };
})();
