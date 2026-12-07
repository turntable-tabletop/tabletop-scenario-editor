window.Arena = window.Arena || {};

(function () {
  "use strict";

  function parse(expr) {

    const clean = String(expr).replace(/\s+/g, "").replace(/\+-/g, "-").replace(/--/g, "+");
    const terms = [];

    const re = /([+-]?)(?:(\d*)d(\d+)|(\d+))/gy;
    let m;
    while ((m = re.exec(clean)) !== null) {
      const sign = m[1] === "-" ? -1 : 1;
      if (m[3]) terms.push({ sign, count: m[2] ? Number(m[2]) : 1, sides: Number(m[3]) });
      else terms.push({ sign, flat: Number(m[4]) });
      if (re.lastIndex === clean.length) break;
    }
    if (!terms.length || re.lastIndex !== clean.length) throw new Error(`Bad dice expression: "${expr}"`);
    return terms;
  }

  let random = Math.random;

  let scripted = [];

  function seed(n) {
    scripted = [];
    if (n === null || n === undefined) { random = Math.random; return; }
    let a = n >>> 0;
    random = () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function script(...faces) { scripted.push(...faces.flat()); }

  const pending = () => scripted.length;

  let rolledCount = 0;
  const rolled = () => rolledCount;

  function die(sides) {
    rolledCount++;
    if (scripted.length) {
      const face = scripted.shift();
      if (!(face >= 1 && face <= sides)) throw new Error(`Scripted die face ${face} doesn't fit a d${sides}`);
      return face;
    }
    return 1 + Math.floor(random() * sides);
  }

  function roll(expr, options = {}) {
    const terms = parse(expr);
    let total = 0, flat = 0;
    const dice = [], parts = [];
    terms.forEach((t, i) => {
      const signText = i === 0 ? (t.sign < 0 ? "−" : "") : (t.sign < 0 ? " − " : " + ");
      if (t.flat !== undefined) {
        total += t.sign * t.flat;
        flat += t.sign * t.flat;
        parts.push(signText + t.flat);
        return;
      }
      const count = options.crit ? t.count * 2 : t.count;

      const once = () => { const v = die(t.sides); return options.rerollOnes && v === 1 ? die(t.sides) : v; };
      const results = Array.from({ length: count }, () => Math.max(once(), options.minFace || 0));
      const sum = results.reduce((a, b) => a + b, 0);
      total += t.sign * sum;
      dice.push({ sides: t.sides, results });
      parts.push(`${signText}${count}d${t.sides} [${results.join(", ")}]`);
    });
    return { total: Math.max(0, total), text: parts.join(""), dice, flat };
  }

  function d20({ advantage = false, disadvantage = false } = {}) {
    const mode = advantage && !disadvantage ? "advantage" : disadvantage && !advantage ? "disadvantage" : "normal";
    const a = die(20);
    if (mode === "normal") return { value: a, rolls: [a], mode };
    const b = die(20);
    const value = mode === "advantage" ? Math.max(a, b) : Math.min(a, b);
    return { value, rolls: [a, b], mode };
  }

  function average(expr, options = {}) {
    return parse(expr).reduce((sum, t) => {
      if (t.flat !== undefined) return sum + t.sign * t.flat;
      const count = options.crit ? t.count * 2 : t.count;
      return sum + t.sign * count * (t.sides + 1) / 2;
    }, 0);
  }

  function distribution(expr) {
    let dist = { 0: 1 };
    for (const t of parse(expr)) {
      if (t.flat !== undefined) {
        const shifted = {};
        for (const v in dist) shifted[Number(v) + t.sign * t.flat] = dist[v];
        dist = shifted;
        continue;
      }
      for (let n = 0; n < t.count; n++) {
        const next = {};
        for (const v in dist) {
          for (let f = 1; f <= t.sides; f++) {
            const k = Number(v) + t.sign * f;
            next[k] = (next[k] || 0) + dist[v] / t.sides;
          }
        }
        dist = next;
      }
    }
    return dist;
  }

  function chanceToMeet({ bonus, needed, mode = "normal", extraDice = [], isAttack = false, critOn = 20 }) {

    let extra = { 0: 1 };
    for (const e of extraDice) {
      const d = distribution(e), combined = {};
      for (const a in extra) for (const b in d) {
        const k = Number(a) + Number(b);
        combined[k] = (combined[k] || 0) + extra[a] * d[b];
      }
      extra = combined;
    }

    const successOnFace = face => {
      if (isAttack && face === 1) return 0;
      if (isAttack && face >= critOn) return 1;
      let p = 0;
      for (const e in extra) if (face + bonus + Number(e) >= needed) p += extra[e];
      return p;
    };
    let single = 0;
    for (let f = 1; f <= 20; f++) single += successOnFace(f) / 20;
    if (mode === "normal") return single;

    let p = 0;
    for (let a = 1; a <= 20; a++) for (let b = 1; b <= 20; b++) {
      const face = mode === "advantage" ? Math.max(a, b) : Math.min(a, b);
      p += successOnFace(face) / 400;
    }
    return p;
  }

  function critChance(mode = "normal", critOn = 20) {
    const single = (21 - critOn) / 20;
    if (mode === "advantage") return 1 - (1 - single) ** 2;
    if (mode === "disadvantage") return single ** 2;
    return single;
  }

  function scaleDice(expr, factor) {
    if (factor === 1) return expr;
    return String(expr).replace(/(\d*)d(\d+)/g, (_, c, s) => `${(Number(c) || 1) * factor}d${s}`);
  }

  function addDice(expr, n) {
    if (!n) return expr;
    return String(expr).replace(/^(\d*)d(\d+)/, (_, c, s) => `${(Number(c) || 1) + n}d${s}`);
  }

  Arena.Dice = { parse, die, rolled, seed, script, pending, roll, d20, average, distribution, chanceToMeet, critChance, scaleDice, addDice };
})();
