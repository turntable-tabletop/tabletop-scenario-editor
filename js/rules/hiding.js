(function () {
  "use strict";
  const R = () => Arena.Rules, V = () => Arena.Vision, G = () => Arena.Geometry;
  const HIDE_DC = 15;

  Arena.Effects.add({
    hidden: {
      name: "Hidden", tone: "good", condition: true, conditionKey: "invisible",
      text: "Hidden: unseen and unheard. Enemies can't target it until they find it; its attacks have Advantage. Ends when it attacks, casts a spell with a Verbal component, is found, or is in plain view.",
      describe: e => `Hidden (Stealth ${e.data.dc}).`
    }
  });

  const isHidden = c => !!c.effects?.some(e => e.key === "hidden");
  const hiddenDc = c => c.effects?.find(e => e.key === "hidden")?.data.dc ?? 0;

  const watchers = (battle, c) => battle.enemiesOf(c).filter(e => R().isActive(e) && !R().isIncapacitated(e) && !R().isRemoved(e));

  function inPlainView(battle, viewer, c, { at = null } = {}) {
    const where = at ? { ...c, ...at } : c;

    if (c.features?.some(f => f.hideWhenLightlyObscured) && V().obscurementAt(battle, where) >= 1) return false;
    if (!V().canSee(battle, viewer, c, { targetAt: at, ignoreHidden: true })) return false;
    const cover = battle.coverAgainst(where, viewer, { attacker: null });
    if (cover.bonus >= 5) return false;

    if (c.features?.some(f => f.hideBehindLarger)) {
      const line = G().cellsOnLine(viewer, where);
      const blocker = battle.combatants.some(o => o !== c && o !== viewer && !o.dead && R().sizeRank(o) > R().sizeRank(c) &&
        G().footprint(o.x, o.y, o.size || 1).some(cell => line.some(p => p.x === cell.x && p.y === cell.y)));
      if (blocker) return false;
    }
    return true;
  }

  const behindCover = (battle, c) => watchers(battle, c).every(e => !V().canSee(battle, e, c, { ignoreHidden: true }) || battle.coverAgainst(c, e, { attacker: null }).bonus >= 2);

  function canHide(battle, c, at = null) {
    if (isHidden(c)) return "Already hidden";
    const seer = watchers(battle, c).find(e => inPlainView(battle, e, c, { at }));
    return seer ? `${seer.name} can see you` : true;
  }

  async function hide(battle, c, label = "") {
    const check = await battle.abilityCheck(c, "dex", HIDE_DC, { skill: "stealth", label: "hide" });
    if (!check.success) { battle.log(`${c.name} tries to hide but is noticed${label ? ` (${label})` : ""}.`, { actor: c }); return false; }
    battle.addEffect(c, "hidden", { source: c, data: { dc: check.total } });
    battle.lastSeen = battle.lastSeen || {};
    battle.lastSeen[c.id] = { x: c.x, y: c.y, z: c.z || 0, size: c.size };
    battle.log(`${c.name} hides${label ? ` (${label})` : ""}.`, { actor: c });
    return true;
  }

  function reveal(battle, c, why) {
    const e = c.effects.find(x => x.key === "hidden");
    if (!e) return;
    battle.removeEffect(c, e);
    if (battle.lastSeen) delete battle.lastSeen[c.id];
    battle.log(`${c.name} is no longer hidden (${why}).`, { actor: c });
  }

  function checkPlainView(battle) {
    for (const h of battle.combatants) {
      if (h.dead || !isHidden(h)) continue;
      const seer = watchers(battle, h).find(e => inPlainView(battle, e, h));
      if (seer) reveal(battle, h, `${seer.name} spots it in plain view`);
    }
  }

  const searchable = (battle, c) => battle.enemiesOf(c).filter(h => !h.dead && isHidden(h) && G().lineOfSight(battle.grid, c, h));

  const hideChance = (battle, c) => battle.checkChance(c, [{ ability: "dex", skill: "stealth" }], HIDE_DC);

  function hideAction({ id = "hide", name = "Hide", cost = "action", tags = ["basic"], label = "" } = {}) {
    return {
      id, name, cost, tags, target: { type: "none" },
      text: "Make a DC 15 Dexterity (Stealth) check while no enemy can see you clearly (darkness, fog, Three-Quarters Cover). On a success you're Hidden until you attack, cast a spell with a Verbal component, are found, or are in plain view.",
      usable: (b, a) => canHide(b, a),
      async run(battle, actor) { await hide(battle, actor, label); },
      estimate(battle, actor) {
        if (canHide(battle, actor) !== true) return 0;
        const ranged = actor.actions.some(a => a.weapon?.range || a.tags?.includes("ranged"));
        const sneak = actor.features.some(f => f.id === "sneak-attack");
        return hideChance(battle, actor) * ((ranged ? 3 : 1.5) + (sneak ? 3 : 0)) * (cost === "action" ? 0.6 : 1);
      }
    };
  }

  function searchAction({ id = "search", name = "Search", cost = "action", tags = ["basic"] } = {}) {
    return {
      id, name, cost, tags, target: { type: "none" },
      text: "Make a Wisdom (Perception) check to find hidden enemies you have line of sight to: each one whose Stealth total you meet is found.",
      usable: (b, a) => searchable(b, a).length ? true : "No hidden enemy in sight",
      async run(battle, actor) {
        const list = searchable(battle, actor);
        if (!list.length) return;
        battle.log(`${actor.name} searches for hidden enemies.`, { actor });

        const dim = list.filter(h => V().clarity(battle, actor, h, { ignoreHidden: true }) === "light" || h.features?.some(f => f.hardToPerceive));
        for (const [group, dis] of [[list.filter(h => !dim.includes(h)), null], [dim, "Lightly Obscured or hard to perceive"]]) {
          if (!group.length) continue;
          const check = await battle.abilityCheck(actor, "wis", Math.min(...group.map(hiddenDc)), { skill: "perception", label: "Search", dis });
          for (const h of group) if (check.total >= hiddenDc(h)) reveal(battle, h, `${actor.name} finds it`);
        }
      },

      estimate(battle, actor) {
        const list = searchable(battle, actor);
        if (!list.length) return 0;
        const visible = battle.enemiesOf(actor).some(e => R().isActive(e) && !isHidden(e));
        const p = battle.checkChance(actor, [{ ability: "wis", skill: "perception" }], Math.min(...list.map(hiddenDc)));
        return p * (visible ? 2 : 7);
      }
    };
  }

  const standard = Arena.Actions.standard;
  Arena.Actions.standard = () => [...standard(), hideAction(), searchAction()];

  Arena.Hiding = { HIDE_DC, isHidden, hiddenDc, canHide, hide, reveal, checkPlainView, inPlainView, behindCover, hideAction, searchAction, searchable };
})();
