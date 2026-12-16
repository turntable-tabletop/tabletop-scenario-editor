(function () {
  "use strict";
  const R = () => Arena.Rules;
  const alive = c => !c.dead && R().isAlive(c) && !R().isRemoved?.(c);

  async function trailMove(b, me, feet, { title, reach = 5, each, noOpportunity = true }) {
    const hit = new Set([me.id]);
    const check = async () => {
      for (const x of [...b.combatants]) {
        if (hit.has(x.id) || !alive(x) || !R().isActive(me) || b.distance(me, x) > reach) continue;
        hit.add(x.id);
        await each(x);
      }
    };
    await check();
    const zone = b.addZone({ owner: me, name: title, follow: true, radius: 0, enter: false, hidden: true, ownerStep: async () => { await check(); } });
    try {
      await b.reactionMove(me, feet, {
        title, noOpportunity,
        ai: (map, ok) => {
          let best = null;
          for (const p of map.spaces()) {
            if (!ok(p.x, p.y)) continue;
            const path = map.pathTo(p.x, p.y, p.z);
            if (!path?.length) continue;
            let s = 0;
            for (const x of b.combatants) {
              if (x === me || !alive(x) || hit.has(x.id)) continue;
              if (path.some(q => b.distance({ ...q, size: me.size }, x) <= reach)) s += b.hostile(me, x) ? 10 : -12;
            }
            s -= Math.min(...b.enemiesOf(me).filter(R().isActive).map(e => b.distance({ ...p, size: me.size }, e)), 99) / 100;
            if (!best || s > best.s) best = { x: p.x, y: p.y, z: p.z, s };
          }
          return best && best.s >= 5 ? best : null;
        }
      });
    } finally { b.zones = b.zones.filter(z => z !== zone); b.changed(); }
  }

  const trailEstimate = (per, feet) => (b, me) => b.enemiesOf(me).filter(e => R().isActive(e) && b.distance(me, e) <= feet(me) + 5).length * per;

  Arena.Trails = { trailMove, trailEstimate };
})();
