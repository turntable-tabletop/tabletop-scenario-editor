(function () {
  "use strict";

  const CREDITS = `
    <section class="set-section set-credits"><h3>Credits</h3>
      <p class="set-note">This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by
        Wizards of the Coast LLC, available at <a href="https://www.dndbeyond.com/srd" target="_blank" rel="noopener">dndbeyond.com/srd</a>.
        The SRD 5.2.1 is licensed under the <a href="https://creativecommons.org/licenses/by/4.0/legalcode" target="_blank" rel="noopener">Creative Commons
        Attribution 4.0 International License</a>. The rules are adapted for automated battles on a grid; some are simplified or not simulated.</p>
      <p class="set-note">Unofficial and compatible with fifth edition; not made, approved or endorsed by Wizards of the Coast.</p>
      <p class="set-note">Code: <a href="LICENSE" target="_blank">MIT License</a>. Fonts (Source Sans 3, Libre Baskerville, JetBrains Mono):
        <a href="fonts/OFL.txt" target="_blank">SIL Open Font License 1.1</a>.</p>
    </section>`;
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
        </section>`).join("") + `<p class="set-note">Settings are remembered in this browser.</p>` + CREDITS;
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
