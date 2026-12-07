(function () {
  "use strict";
  const KEY = "trialArena.characters.v1";

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function saveAll(list) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      return false;
    }
  }

  function save(build) {
    const list = load();
    const i = list.findIndex(b => b.id === build.id);
    if (i >= 0) list[i] = build; else list.push(build);
    return saveAll(list);
  }

  function remove(id) {
    return saveAll(load().filter(b => b.id !== id));
  }

  Arena.Storage = { load, save, remove };
})();
