(function () {
  "use strict";
  const KEY = "arena.settings";
  const DEFAULTS = { showComputerHp: false };
  let values = { ...DEFAULTS };
  try { Object.assign(values, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) {   }

  const OPTIONS = [
    { section: "Battle", items: [
      { key: "showComputerHp", label: "Show exact hit points of computer-controlled creatures",
        help: "Off: their name tag and panels show only how hurt they are (Hurt, Bloodied, Near death), as at a real table. Creatures you control always show exact hit points." }
    ] }
  ];

  const Settings = {
    get: k => values[k],
    set(k, v) {
      values[k] = v;
      try { localStorage.setItem(KEY, JSON.stringify(values)); } catch (e) {   }
      Settings.render();
      Arena.App?.render?.();
    },
    render() {
      const page = document.getElementById("settingsPage");
      if (!page) return;
      page.innerHTML = `<h2>Settings</h2>` + OPTIONS.map(s => `
        <section class="set-section"><h3>${s.section}</h3>${s.items.map(o => `
          <label class="set-row"><input type="checkbox" data-set="${o.key}"${values[o.key] ? " checked" : ""}>
            <span><b>${o.label}</b><small>${o.help}</small></span></label>`).join("")}
        </section>`).join("") + `<p class="set-note">Settings are remembered in this browser.</p>`;
    },
    init() {
      const page = document.getElementById("settingsPage");
      page?.addEventListener("change", e => { const k = e.target.dataset?.set; if (k) Settings.set(k, e.target.checked); });
      Settings.render();
    }
  };

  const STATES = [
    { name: "Down", frac: 0 },
    { name: "Near death", frac: 0.2 },
    { name: "Bloodied", frac: 0.5 },
    { name: "Hurt", frac: 0.75 },
    { name: "Unhurt", frac: 1 }
  ];
  const HpView = {

    exact(c) {
      return c.controller === "player" || values.showComputerHp || Arena.App?.phase === "setup";
    },

    state(c) {
      const f = c.hp / c.maxHp;
      return c.hp <= 0 ? STATES[0] : f <= 0.25 ? STATES[1] : f <= 0.5 ? STATES[2] : c.hp < c.maxHp ? STATES[3] : STATES[4];
    },

    frac(c) { return this.exact(c) ? Math.max(0, Math.min(1, c.hp / c.maxHp)) : this.state(c).frac; },

    text(c, sep = " / ") {
      return this.exact(c) ? `${c.hp}${sep}${c.maxHp} HP${c.tempHp ? ` +${c.tempHp}` : ""}` : this.state(c).name;
    },

    short(c) { return this.exact(c) ? `${c.hp}/${c.maxHp}${c.tempHp ? ` (+${c.tempHp})` : ""}` : this.state(c).name; }
  };

  Arena.Settings = Settings;
  Arena.HpView = HpView;
})();
