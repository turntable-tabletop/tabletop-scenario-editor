(function () {
  "use strict";
  const text = (id, name, t) => ({ id, name, text: t });

  async function askUse(battle, c, title, question) {
    return (await battle.ask(c, {
      title, text: question,
      options: [{ id: "yes", label: "Use it", primary: true }, { id: "no", label: "Not now" }],
      ai: () => "yes"
    })) === "yes";
  }

  const list = [];
  const byId = {};
  Arena.Features = {
    list, byId, text, askUse,
    get(id) {
      if (!byId[id]) throw new Error(`Unknown feature "${id}"`);
      return byId[id];
    },

    add(features) {
      for (const f of features) {
        const i = list.findIndex(x => x.id === f.id);
        if (i >= 0) list[i] = f; else list.push(f);
        byId[f.id] = f;
      }
    }
  };
})();
