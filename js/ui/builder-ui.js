(function () {
  "use strict";
  const RULES = () => Arena.BuildRules;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  const ABIL = ["str", "dex", "con", "int", "wis", "cha"];
  const NAMES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
  const SHORT = { str: "STR", dex: "DEX", con: "CON", int: "INT", wis: "WIS", cha: "CHA" };
  const signed = n => (n >= 0 ? "+" : "−") + Math.abs(n);
  const mod = s => Math.floor((s - 10) / 2);
  const cache = {};

  const CLASS_DEFAULTS = {
    fighter: { armor: "chain-mail", shield: true, weapons: [{ id: "longsword" }, { id: "javelin" }], masteries: ["longsword", "javelin", "greatsword"], mageArmor: false },
    rogue: { armor: "leather-armor", shield: false, weapons: [{ id: "rapier" }, { id: "shortbow" }], masteries: ["rapier", "shortbow"], mageArmor: false },
    cleric: { armor: "scale-mail", shield: true, weapons: [{ id: "mace" }], masteries: [], mageArmor: false },
    wizard: { armor: null, shield: false, weapons: [{ id: "dagger" }, { id: "quarterstaff" }], masteries: [], mageArmor: false },
    warlock: { armor: "leather-armor", shield: false, weapons: [{ id: "sickle" }, { id: "dagger", pair: true }], masteries: [], mageArmor: false },
    paladin: { armor: "chain-mail", shield: true, weapons: [{ id: "longsword" }, { id: "javelin" }], masteries: ["longsword", "javelin"], mageArmor: false },
    bard: { armor: "leather-armor", shield: false, weapons: [{ id: "dagger" }, { id: "shortbow" }], masteries: [], mageArmor: false }
  };

  const UI = {
    build: null,
    savedJson: "",
    message: "",
    openDetails: {},

    init(app) {
      this.app = app;
      const saved = Arena.Storage.load();
      this.open(saved[0] ? structuredClone(saved[0]) : Arena.newBuild());

      $("builderList").addEventListener("click", e => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.open) this.open(structuredClone(Arena.Storage.load().find(x => x.id === b.dataset.open)));
        if (b.dataset.sample) {
          const copy = structuredClone(Arena.SampleBuilds.find(x => x.id === b.dataset.sample));
          copy.id = Arena.newBuild().id;
          copy.name = `${copy.name} (copy)`;
          this.open(copy, true);
        }
        if (b.dataset.cmd === "new") this.open(Arena.newBuild(), true);
      });

      const form = $("builderForm");
      form.addEventListener("input", e => {
        const t = e.target;
        if (t.id === "bName") { this.build.name = t.value; this.renderSheet(); this.renderList(); }
        if (t.id === "bColor") { this.build.color = t.value; this.renderSheet(); this.renderList(); }
        if (t.id === "itemSearch") { this.itemQuery = t.value; $("itemResults").innerHTML = this.itemResults(); }
      });
      form.addEventListener("change", e => this.onChange(e.target));
      form.addEventListener("click", e => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.tab) document.getElementById("sec-" + b.dataset.tab)?.scrollIntoView({ behavior: "smooth", block: "start" });
        if (b.dataset.cmd === "remove-class") { this.build.classes.splice(Number(b.dataset.e), 1); this.render(); }
        if (b.dataset.cmd === "add-item") { this.addItem(b.dataset.id); this.render(); }
        if (b.dataset.cmd === "remove-item") { this.build.items.splice(Number(b.dataset.i), 1); this.render(); }
        if (b.dataset.cmd === "first-class") {

          const i = Number(b.dataset.e), [entry] = this.build.classes.splice(i, 1);
          this.build.classes.unshift(entry);
          this.render();
        }
      });

      form.addEventListener("toggle", e => {
        if (!e.target.id) return;
        this.openDetails[e.target.id] = e.target.open;
      }, true);

      $("builderSheet").addEventListener("click", e => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.cmd === "save") this.save();
        if (b.dataset.cmd === "test") this.test();
        if (b.dataset.cmd === "delete") this.askDelete = true, this.render();
        if (b.dataset.cmd === "delete-yes") this.remove();
        if (b.dataset.cmd === "delete-no") this.askDelete = false, this.render();
      });
    },

    open(build, unsaved = false) {

      this.build = Object.assign(Arena.newBuild(), Arena.normalizeBuild(build));
      this.savedJson = unsaved ? "" : JSON.stringify(this.build);
      this.message = "";
      this.askDelete = false;
      this.render();
    },

    isSaved() { return Arena.Storage.load().some(b => b.id === this.build.id); },
    dirty() { return JSON.stringify(this.build) !== this.savedJson; },

    save() {
      const ok = Arena.Storage.save(this.build);
      this.savedJson = JSON.stringify(this.build);
      this.message = ok ? "Saved." : "Couldn't save: this browser is blocking storage. The character will be lost when you close the page.";
      this.render();
      this.app.render();
      return ok;
    },

    test() {
      const { template, errors } = Arena.compileBuild(this.build);
      if (errors.length) { this.message = "Fix the problems listed above first."; return this.render(); }
      this.save();
      const app = this.app;
      if (app.phase !== "setup") { this.message = "Saved. A battle is running: press Back to setup in the arena, then add the character from the Heroes list."; this.render(); return; }
      app.addToRoster(template, "blue");
      app.showView("arena");
      app.flash(`${template.name} joined the blue team. Place them and start the battle.`);
    },

    remove() {
      Arena.Storage.remove(this.build.id);
      const rest = Arena.Storage.load();
      this.open(rest[0] ? structuredClone(rest[0]) : Arena.newBuild(), !rest[0]);
      this.message = "Deleted.";
      this.render();
      this.app.render();
    },

    tokenPicker(b) {
      const own = b.art?.startsWith("data:") ? b.art : null;
      const uploads = Arena.Storage.load().filter(x => x.id !== b.id && x.art?.startsWith("data:") && x.art !== own);
      const opt = (v, label, on) => `<option value="${esc(v)}"${on ? " selected" : ""}>${esc(label)}</option>`;
      const local = Arena.TokenArt?.characters || [];
      return `<div class="field token-pick">Token picture
        <span class="token-pick-row">${Arena.Board.swatch({ ...this.result.template, color: b.color, art: b.art }, "", "big")}
          <select id="bArt" data-f="art">
            ${opt("", "Class icon (automatic)", !b.art)}
            ${own ? opt("keep", "Uploaded picture", true) : ""}
            ${uploads.length ? `<optgroup label="Uploaded for other characters">${uploads.map(x => opt("up:" + x.id, x.name || "Unnamed", false)).join("")}</optgroup>` : ""}
            ${local.length ? `<optgroup label="Token folder">${local.map(([label, path]) => opt(path, label, b.art === path)).join("")}</optgroup>` : ""}
          </select>
          <label class="btn small upload-btn">Upload…<input id="bArtFile" type="file" accept="image/*" hidden></label>
        </span>
        ${this.artMessage ? `<span class="note">${esc(this.artMessage)}</span>` : ""}
      </div>`;
    },

    uploadArt(file) {
      if (!file) return;
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const side = Math.min(img.naturalWidth, img.naturalHeight), N = 256;
        const c = document.createElement("canvas"); c.width = c.height = N;
        c.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, N, N);
        let data = c.toDataURL("image/webp", 0.85);
        if (!data.startsWith("data:image/webp")) data = c.toDataURL("image/jpeg", 0.85);
        URL.revokeObjectURL(url);
        this.build.art = data; this.artMessage = "";
        this.render(); this.app.render();
      };
      img.onerror = () => { URL.revokeObjectURL(url); this.artMessage = "That file couldn't be read as a picture."; this.render(); };
      img.src = url;
    },

    onChange(t) {
      if (t.id === "bArtFile") { this.uploadArt(t.files?.[0]); t.value = ""; return; }
      const b = this.build, d = t.dataset;
      const val = t.type === "checkbox" ? t.checked : t.value;
      const entry = d.e !== undefined ? b.classes[Number(d.e)] : null;
      switch (d.f) {

        case "class": this.setClass(Number(d.e), val); break;
        case "classLevel": entry.level = Number(val); break;
        case "subclass": entry.subclass = val || null; break;
        case "addClass": if (val) b.classes.push(blankEntry(val, 1)); break;
        case "choice": {
          entry.choices = entry.choices || {};
          entry.choices[d.key] = t.type === "radio" ? [val] : toggle(entry.choices[d.key], d.id, val);
          break;
        }
        case "mastery": b.masteries = toggle(b.masteries, d.id, val); break;
        case "skill": b.skills = { ...(b.skills || {}), [d.key]: toggle(b.skills?.[d.key], d.id, val) }; break;
        case "tool": b.tools = { ...(b.tools || {}), [d.key]: toggle(b.tools?.[d.key], d.id, val) }; break;

        case "art": {

          if (val === "keep") break;
          b.art = val.startsWith("up:") ? Arena.Storage.load().find(x => x.id === val.slice(3))?.art || null : val || null;
          break;
        }
        case "species": b.speciesId = val; b.speciesOption = null; break;
        case "speciesOption": b.speciesOption = val || null; break;
        case "speciesCasting": b.speciesCasting = val; break;
        case "speciesSize": b.speciesSize = val; break;
        case "background": this.setBackground(val); break;
        case "bgMode": b.bgBonus = { mode: val, plus2: b.bgBonus.plus2, plus1: b.bgBonus.plus1 }; break;
        case "plus2": b.bgBonus.plus2 = val; break;
        case "plus1": b.bgBonus.plus1 = val; break;

        case "method": this.setMethod(val); break;
        case "array": {

          const other = ABIL.find(a => a !== d.ab && b.base[a] === Number(val));
          if (other) b.base[other] = b.base[d.ab];
          b.base[d.ab] = Number(val);
          break;
        }
        case "score": b.base[d.ab] = Math.max(3, Math.min(18, Number(val) || 8)); break;

        case "asiType": entry.asi[d.lvl] = val === "feat" ? { type: "feat", feat: { id: "" } } : { type: "asi", plus: {} }; break;
        case "asiSplit": entry.asi[d.lvl] = { type: "asi", plus: {}, split: val === "split" }; break;
        case "asiA": case "asiB": {
          const a = entry.asi[d.lvl];
          a[d.f] = val;
          a.plus = {};
          if (a.split) { if (a.asiA) a.plus[a.asiA] = (a.plus[a.asiA] || 0) + 1; if (a.asiB) a.plus[a.asiB] = (a.plus[a.asiB] || 0) + 1; }
          else if (a.asiA) a.plus[a.asiA] = 2;
          break;
        }

        case "featId": { const f = this.featSlot(d.slot); f.id = val; resetFeat(f); break; }
        case "featList": { const f = this.featSlot(d.slot); f.list = val; f.cantrips = []; f.spell = ""; break; }
        case "featAbility": this.featSlot(d.slot).ability = val; break;
        case "featCantrip": { const f = this.featSlot(d.slot); f.cantrips = f.cantrips || []; f.cantrips[Number(d.i)] = val; break; }
        case "featSpell": this.featSlot(d.slot).spell = val; break;
        case "featPlus": this.featSlot(d.slot).plus = val; break;
        case "featPick": {

          const f = this.featSlot(d.slot), def = RULES().feat(f.id);
          const pick = (def.picks || [def.pick]).find(p => p.key === d.key) || def.pick;
          if ((pick.count || 1) > 1) { f[d.key] = [...(f[d.key] || [])]; f[d.key][Number(d.i)] = val; }
          else f[d.key] = val;
          break;
        }

        case "armor": b.armor = val || null; break;
        case "shield": b.shield = val; break;
        case "mageArmor": b.mageArmor = val; break;
        case "prefight": b.prefight = val ? [...(b.prefight || []), { spell: d.id }] : (b.prefight || []).filter(e => e.spell !== d.id); break;
        case "prefightSlot": { const e = (b.prefight || []).find(x => x.spell === d.id); if (e) e.slot = Number(val); break; }
        case "prefightChoice": { const e = (b.prefight || []).find(x => x.spell === d.id); if (e) e.choice = val || null; break; }
        case "weapon": b.weapons = val ? [...b.weapons, { id: d.id }] : b.weapons.filter(w => w.id !== d.id); break;
        case "pair": { const w = b.weapons.find(x => x.id === d.id); if (w) w.pair = val; break; }
        case "kitOn": Arena.StartingKit.setOn(b, val); if (val) { delete b.kit.classId; delete b.kit.bgId; } break;
        case "kitChoice": Arena.StartingKit.choose(b, d.src, val); break;
        case "kitRoll": b.kit.roll = val === "" ? null : Math.max(1, Math.min(10, Math.round(Number(val)) || 1)); break;
        case "kitAdjust": b.kit.adjust = Number(val) || 0; break;

        case "itemCat": this.itemCat = val; break;
        case "itemQty": b.items[Number(d.i)].qty = Math.max(1, Math.min(99, Number(val) || 1)); break;
        case "itemVariant": b.items[Number(d.i)].variant = val; break;
        case "itemBase": b.items[Number(d.i)].base = val || null; break;
        case "itemSpell": b.items[Number(d.i)].spell = val || null; break;
        case "itemCount": { const it = b.items[Number(d.i)], c = (Arena.Items.byId[it.id]?.counts || []).find(x => x.key === d.k);
          if (c) it.counts = { ...(it.counts || {}), [d.k]: Math.max(c.min, Math.min(c.max, Math.round(Number(val)) || 0)) }; break; }
        case "itemAttune": b.items[Number(d.i)].attuned = val; break;
        case "itemReplicated": b.items[Number(d.i)].replicated = val; break;
        case "itemPact": b.items.forEach((x, j) => { x.pact = j === Number(d.i) ? val : val ? false : x.pact; }); break;

        case "cantrip": entry.cantrips = toggle(entry.cantrips, d.id, val); break;
        case "prepared": entry.prepared = toggle(entry.prepared, d.id, val); break;
        case "arcanum": entry.arcanum = { ...(entry.arcanum || {}), [d.lvl]: val || undefined }; break;
      }
      this.render();
    },

    featSlot(slot) {
      const b = this.build;
      if (slot === "bg") return (b.bgFeat = b.bgFeat || {});
      if (slot === "human") return (b.humanFeat = b.humanFeat || {});
      const [, e, lvl] = slot.split("-");
      const entry = b.classes[Number(e)];
      if (entry.asi[lvl]?.type !== "feat") entry.asi[lvl] = { type: "feat", feat: {} };
      return (entry.asi[lvl].feat = entry.asi[lvl].feat || {});
    },

    addItem(id) {
      const def = Arena.Items.byId[id], b = this.build;
      const attunedNow = b.items.filter(x => x.attuned).length;
      const bases = this.itemBases(def);
      b.items.push({
        uid: Math.random().toString(36).slice(2, 8), id, qty: 1,
        attuned: !!def.attune && attunedNow < 3,
        variant: def.variants?.[0]?.id || null,

        base: def.base?.fixed || (bases.find(x => b.weapons.some(w => w.id === x.id) || b.armor === x.id) || bases[0])?.id || null,
        spell: null
      });
      this.message = `${def.name} added.`;
    },

    itemBases(def) {
      if (!def.base || def.base.fixed) return [];
      const pool = def.base.kind === "weapon" ? Arena.Equipment.weapons : Arena.Equipment.armor.filter(a => a.cat !== "shield");
      return pool.filter(x => !def.base.filter || def.base.filter(x));
    },

    itemResults() {
      const q = (this.itemQuery || "").trim().toLowerCase(), cat = this.itemCat || "";
      const all = Arena.Items.list.filter(i => (!cat || i.category === cat) && (!q || i.name.toLowerCase().includes(q) || (i.text || "").toLowerCase().includes(q)));
      const order = { full: 0, partial: 1, none: 2 };
      all.sort((a, b) => (order[a.arena] ?? 2) - (order[b.arena] ?? 2) || a.name.localeCompare(b.name));
      const shown = all.slice(0, 30);
      const tag = i => i.arena === "none" ? `<em class="tag">no arena effect yet</em>` : i.arena === "partial" ? `<em class="tag">partly simulated</em>` : "";
      return shown.map(i => `<button type="button" class="pick item-pick" data-cmd="add-item" data-id="${i.id}" title="${esc((i.text || "").slice(0, 300))}">
          <span class="pick-name">${esc(i.name)} ${tag(i)}</span>
          <span class="pick-sub">${esc([i.category, i.rarity, i.price, i.attune ? "attunement" : "", i.source && i.source !== "SRD" ? i.source : ""].filter(Boolean).join(" · "))}</span>
        </button>`).join("") + (all.length > shown.length ? `<p class="note">Showing ${shown.length} of ${all.length}: type to narrow it down.</p>` : "") || `<p class="empty">Nothing matches.</p>`;
    },

    itemRow(inst, i) {
      const def = Arena.Items.byId[inst.id];
      if (!def) return `<div class="inv-row"><b>${esc(inst.id)}</b> <span class="note">unknown item</span> <button type="button" class="btn small quiet" data-cmd="remove-item" data-i="${i}">Remove</button></div>`;
      const tag = def.arena === "none" ? `<em class="tag">no arena effect yet</em>` : def.arena === "partial" ? `<em class="tag">partly simulated</em>` : "";
      const bases = this.itemBases(def);
      const spells = def.pickSpell ? Arena.Spells.list.filter(s => !s.notSimulated && (typeof def.pickSpell !== "function" || def.pickSpell(s, inst))).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)) : [];
      const fields = [
        def.stack ? `<label class="field">Quantity <input id="bIQ-${inst.uid}" type="number" min="1" max="99" data-f="itemQty" data-i="${i}" value="${inst.qty || 1}"></label>` : "",
        def.variants ? `<label class="field">${esc(def.variantLabel || "Type")} ${sel(`bIV-${inst.uid}`, "itemVariant", def.variants.map(v => [v.id, v.name]), inst.variant, `data-i="${i}"`)}</label>` : "",
        bases.length ? `<label class="field">${def.base.kind === "weapon" ? "Weapon" : "Armor"} ${sel(`bIB-${inst.uid}`, "itemBase", [["", "Choose…"], ...bases.map(x => [x.id, x.name])], inst.base, `data-i="${i}"`)}</label>` : "",
        def.base?.fixed ? `<span class="note">${esc((Arena.Equipment.weapon(def.base.fixed) || Arena.Equipment.armorById(def.base.fixed))?.name || "")}</span>` : "",

        ...(def.counts || []).map(c => `<label class="field">${esc(c.label)} <input id="bIC-${inst.uid}-${c.key}" type="number" min="${c.min}" max="${c.max}" data-f="itemCount" data-i="${i}" data-k="${c.key}" value="${inst.counts?.[c.key] ?? c.value}"></label>`),
        def.pickSpell ? `<label class="field">Spell ${sel(`bIS-${inst.uid}`, "itemSpell", [["", "Choose…"], ...spells.map(s => [s.id, `${s.level ? `Level ${s.level}` : "Cantrip"}: ${s.name}`])], inst.spell, `data-i="${i}"`)}</label>` : "",
        def.attune ? `<label class="checkline"><input type="checkbox" id="bIA-${inst.uid}" data-f="itemAttune" data-i="${i}" ${inst.attuned ? "checked" : ""}> Attuned${def.attuneBy ? ` (by ${esc(def.attuneBy)})` : ""}</label>` : "",

        def.kind !== "gear" && this.build.classes.some(e => (e.level || 0) >= (Arena.Classes.get(e.id)?.replicatesItems?.level ?? 99))
          ? `<label class="checkline"><input type="checkbox" id="bIR-${inst.uid}" data-f="itemReplicated" data-i="${i}" ${inst.replicated ? "checked" : ""}> Replicated (${esc(this.build.classes.map(e => Arena.Classes.get(e.id)).find(d => d?.replicatesItems)?.name || "")})</label>` : "",

        (def.base?.kind === "weapon" || def.category === "Weapon") && this.build.classes.some(e => e.id === "warlock" && (e.choices?.invocations || []).includes("pact-of-the-blade"))
          ? `<label class="checkline"><input type="checkbox" id="bIP-${inst.uid}" data-f="itemPact" data-i="${i}" ${inst.pact ? "checked" : ""}> Pact weapon (Pact of the Blade)</label>` : ""
      ].filter(Boolean).join("");
      const id = `bID-${inst.uid}`;
      return `<div class="inv-row">
          <div class="frow"><b class="inv-name">${esc(def.name)}</b> ${tag} <span class="note">${esc([def.category, def.rarity].filter(Boolean).join(" · "))}</span>
            <button type="button" class="btn small quiet" data-cmd="remove-item" data-i="${i}">Remove</button></div>
          ${fields ? `<div class="frow">${fields}</div>` : ""}
          ${def.missing ? `<p class="note"><i>Not simulated: ${esc(def.missing)}</i></p>` : ""}
          <details id="${id}" ${this.openDetails[id] ? "open" : ""}><summary>Description</summary><p class="note">${esc(def.text || "")}</p>
            ${def.source && def.source !== "SRD" ? `<p class="note">Source: ${esc(def.source)} (summarized in our own words).</p>` : def.kind !== "gear" || def.id === "spell-scroll" ? `<p class="note">From the SRD 5.2.1 (CC-BY-4.0).</p>` : ""}</details>
        </div>`;
    },

    setClass(i, id) {
      const b = this.build;
      b.classes[i] = blankEntry(id, b.classes[i].level);
      if (i !== 0) return;
      const d = CLASS_DEFAULTS[id];
      if (b.kit?.on) { if (d) b.masteries = [...d.masteries]; return; }
      if (d) { Object.assign(b, structuredClone(d)); return; }

      const opt = Arena.StartingKit.options("class", b)[0];
      if (!opt) return;
      b.armor = opt.pieces.find(p => p.armor)?.armor || null;
      b.shield = opt.pieces.some(p => p.shield);
      b.mageArmor = false;
      b.weapons = [];
      for (const p of opt.pieces.filter(p => p.weapon)) {
        if (b.weapons.some(w => w.id === p.weapon)) continue;
        const w = Arena.Equipment.weapon(p.weapon);
        b.weapons.push({ id: p.weapon, ...(p.qty >= 2 && w.kind === "melee" && w.props.includes("light") ? { pair: true } : {}) });
      }
      b.masteries = b.weapons.map(w => w.id).slice(0, Arena.Classes.get(id).masteries?.(1) || 0);
    },

    syncKit() {
      const b = this.build, k = b.kit;
      if (!k?.on) return;
      const K = Arena.StartingKit;
      const cls = b.classes[0]?.id;
      if (k.classId !== cls) {
        const want = k.classId === undefined || k.class ? (K.options("class", b).length ? "A" : "") : "";

        k.class = ""; K.strip(b, "class"); K.choose(b, "class", want); k.classId = cls;
      }
      if (k.bgId !== b.backgroundId) {
        const want = k.bgId === undefined || k.background ? (K.options("background", b).length ? "A" : "") : "";
        k.background = ""; K.strip(b, "background"); K.choose(b, "background", want); k.bgId = b.backgroundId;
      }
    },

    kitBox(sheet) {
      const K = Arena.StartingKit, b = this.build, k = b.kit || {};
      if (!k.on) return `
          <div class="kitbox">
            <label class="checkline"><input type="checkbox" id="bKitOn" data-f="kitOn"> Use the starting equipment rules</label>
            <p class="note">Your class and your background each offer an equipment package or gold instead. Switch this on to put the packages on your character and keep a purse for anything else you pick. It's only a guide: nothing you choose is blocked.</p>
          </div>`;
      const first = Arena.Classes.get(b.classes[0].id), bg = RULES().backgrounds[b.backgroundId];
      const row = (source, title) => {
        const opts = K.options(source, b), cur = k[source] || "";
        if (!opts.length) return `<h3>${esc(title)}</h3><p class="note">No starting equipment is recorded for this ${source}.</p>`;
        const name = `bKit-${source}`;
        const radio = (key, label, sub) => `<label class="opt${cur === key ? " on" : ""}"><input type="radio" name="${name}" id="${name}-${key || "none"}" data-f="kitChoice" data-src="${source}" value="${key}" ${cur === key ? "checked" : ""}><b>${esc(label)}</b>${sub ? `<span>${esc(sub)}</span>` : ""}</label>`;
        const gear = (k.gear?.[source] || []);
        return `<h3>${esc(title)}</h3>
          <div class="radios kit-opts">${opts.map(o => o.goldOnly ? radio(o.key, `${o.key}: ${K.money(o.cp)}`, "Gold instead of the package") : radio(o.key, `${o.key}: package`, o.text)).join("")}${radio("", "Not using", "Pick your own gear without a purse for it")}</div>
          ${gear.length ? `<p class="note">Also carried from this package (no effect in the arena, but it counts toward weight): ${gear.map(g => `${g.qty > 1 ? `${g.qty} × ` : ""}${esc(g.name)}${g.lb ? ` (${Math.round(g.lb * g.qty * 100) / 100} lb)` : ""}`).join(", ")}.</p>` : ""}`;
      };
      const bud = K.budget(b, sheet.totalLevel);
      const hl = K.higherLevel(sheet.totalLevel);
      const RAR = [["common", "Common"], ["uncommon", "Uncommon"], ["rare", "Rare"], ["very rare", "Very Rare"], ["legendary", "Legendary"], ["artifact", "Artifact"]];
      const listMagic = m => RAR.filter(([r]) => m[r]).map(([r, n]) => `${m[r]} ${n}`).join(", ") || "none";
      const allowed = bud.magic.allowed || {};
      const overMagic = RAR.some(([r]) => (bud.magic.have[r] || 0) > (allowed[r] || 0));
      const magicLine = Object.keys(bud.magic.have).length || bud.magic.allowed
        ? `<p class="note${overMagic ? " warn" : ""}">Magic items: ${listMagic(bud.magic.have)}. ${bud.magic.allowed ? `The guide for starting at level ${sheet.totalLevel}: ${listMagic(allowed)}.` : "A level 1 character usually starts without any."}</p>` : "";
      return `
          <div class="kitbox on">
            <label class="checkline"><input type="checkbox" id="bKitOn" data-f="kitOn" checked> Use the starting equipment rules</label>
            ${row("class", `Class: ${first?.name || ""}`)}
            ${row("background", `Background: ${bg?.name || ""}`)}
            <h3>Purse</h3>
            <div class="frow">
              ${hl?.base ? `<label class="field">d10 for level ${sheet.totalLevel} wealth <input id="bKitRoll" type="number" min="1" max="10" data-f="kitRoll" value="${k.roll ?? ""}" placeholder="average"></label>` : ""}
              <label class="field">Add or remove gold (GP) <input id="bKitAdjust" type="number" step="any" data-f="kitAdjust" value="${k.adjust || ""}" placeholder="0"></label>
            </div>
            <p class="kitpurse${bud.left < 0 ? " warn" : ""}"><b>${K.money(bud.left)}</b> left · ${K.money(bud.purse)} in the purse, ${K.money(bud.spent)} spent on gear beyond the packages${bud.left < 0 ? " · over budget (allowed, just so you know)" : ""}</p>
            <details id="bKitDetail" ${this.openDetails.bKitDetail ? "open" : ""}><summary>How that adds up</summary>
              <p class="note">${bud.income.map(x => `${esc(x.label)}: ${K.money(x.cp)}`).join("<br>") || "No gold yet."}</p>
              <p class="note">${bud.buys.length ? `Bought: ${bud.buys.map(x => `${esc(x.name)} ${K.money(x.cp)}`).join(", ")}.` : "Nothing bought beyond the packages."} Gear from a package is free; untick and tick it again and it counts as bought. Magic items other than Potions of Healing and low-level Spell Scrolls aren't priced.</p>
            </details>
            ${magicLine}
          </div>`;
    },

    setBackground(id) {
      const b = this.build, bg = RULES().backgrounds[id];
      b.backgroundId = id;
      b.bgBonus = { mode: "2-1", plus2: bg.abilities[0], plus1: bg.abilities[1] };
      b.bgFeat = bg.feat === "magic-initiate" ? { ability: bg.featList === "cleric" ? "wis" : "int", cantrips: [], spell: "" } : bg.featCategory ? {} : null;
    },

    setMethod(m) {
      const b = this.build;
      b.abilityMethod = m;
      if (m === "array") {
        const order = [...ABIL].sort((x, y) => b.base[y] - b.base[x]);
        order.forEach((a, i) => b.base[a] = RULES().STANDARD_ARRAY[i]);
      } else if (m === "pointbuy") {
        ABIL.forEach(a => b.base[a] = Math.max(8, Math.min(15, b.base[a])));
        while (Arena.pointBuyCost(b.base) > 27) {
          const hi = ABIL.reduce((x, y) => b.base[x] >= b.base[y] ? x : y);
          b.base[hi]--;
        }
      }
    },

    render() {
      const focused = document.activeElement?.id;
      this.syncKit();
      this.result = Arena.compileBuild(this.build);
      this.renderList();
      putHtml("builderForm", this.form());
      this.renderSheet();
      if (focused && document.getElementById(focused) && document.activeElement?.id !== focused) document.getElementById(focused).focus();
    },

    renderList() {
      const saved = Arena.Storage.load();
      const cur = this.build;
      const item = (b, attr) => {
        const r = Arena.compileBuild(b);
        const isCur = b.id === cur.id;
        const name = isCur ? cur.name : b.name;
        return `<button type="button" class="char-item${isCur ? " current" : ""}" ${attr}="${b.id}">
          ${Arena.Board.swatch(Arena.compileBuild(b).template)}
          <span class="char-name">${esc(name || "Unnamed hero")}${isCur && this.dirty() ? " •" : ""}</span>
          <span class="char-sub">${esc(r.template.subtitle)}${r.errors.length ? " · needs fixing" : ""}</span>
        </button>`;
      };
      const unsavedCurrent = !saved.some(b => b.id === cur.id);
      putHtml("builderList", `
        <section class="block">
          <h2>My characters</h2>
          ${unsavedCurrent ? item(cur, "data-current") : ""}
          ${saved.length ? saved.map(b => item(b, "data-open")).join("") : unsavedCurrent ? "" : `<p class="empty">No saved characters yet.</p>`}
          <button type="button" class="btn" data-cmd="new">New character</button>
        </section>
        <section class="block">
          <h2>Start from a sample</h2>
          <p class="note">Makes an editable copy.</p>
          ${Arena.SampleBuilds.map(s => `<button type="button" class="char-item" data-sample="${s.id}">
            ${Arena.Board.swatch(Arena.compileBuild(s).template)}
            <span class="char-name">${esc(s.name)}</span>
            <span class="char-sub">${esc(Arena.compileBuild(s).template.subtitle)}</span>
          </button>`).join("")}
        </section>`);
    },

    form() {
      const b = this.build, R = RULES(), sheet = this.result.sheet;
      const sp = R.species[b.speciesId] || R.species.human, bg = R.backgrounds[b.backgroundId] || R.backgrounds.soldier;
      const L = sheet.totalLevel;
      const finals = sheet.scores;

      const basics = `
        <section class="fsec" id="sec-basics">
          <h2>Basics</h2>
          <div class="frow">
            <label class="field grow">Name<input id="bName" type="text" value="${esc(b.name)}" maxlength="40"></label>
            <label class="field">Colour<input id="bColor" type="color" value="${esc(b.color)}"></label>
            ${this.tokenPicker(b)}
          </div>
          <div class="frow">
            <label class="field">Species ${sel("bSpecies", "species", byName(Object.values(R.species)).map(s => [s.id, withSource(s)]), b.speciesId)}</label>
            ${sp.sizes ? `<label class="field">Size ${sel("bSpSize", "speciesSize", sp.sizes.map(z => [z, z]), sp.sizes.includes(b.speciesSize) ? b.speciesSize : sp.size)}</label>` : ""}
            ${sp.options ? `<label class="field">${sp.optionLabel} ${sel("bSpOpt", "speciesOption", [["", "Choose…"], ...Object.entries(sp.options).map(([k, o]) => [k, o.name])], b.speciesOption)}</label>` : ""}
            ${sp.castingChoice ? `<label class="field">Species spells use ${sel("bSpCast", "speciesCasting", abilOpts(["int", "wis", "cha"]), b.speciesCasting)}</label>` : ""}
          </div>
          <p class="note">${esc(speciesBlurb(sp, b, L))}</p>
          <div class="frow">
            <label class="field">Background ${sel("bBg", "background", byName(Object.values(R.backgrounds)).map(x => [x.id, withSource(x)]), b.backgroundId)}</label>
            <label class="field">Ability bonuses ${sel("bBgMode", "bgMode", [["2-1", "+2 and +1"], ["1-1-1", "+1 to all three"]], b.bgBonus.mode)}</label>
            ${b.bgBonus.mode === "2-1" ? `
              <label class="field">+2 to ${sel("bPlus2", "plus2", abilOpts(bg.abilities), b.bgBonus.plus2)}</label>
              <label class="field">+1 to ${sel("bPlus1", "plus1", abilOpts(bg.abilities), b.bgBonus.plus1)}</label>` : ""}
          </div>
          <p class="note">${bg.name}: ${bg.abilities.map(a => NAMES[a]).join(", ")}. Origin feat: ${esc(bg.featCategory ? `any ${bg.featCategoryName || bg.featCategory} feat` : featName(bg.feat))}${bg.featList ? ` (${cap(bg.featList)} spells)` : ""}.</p>
        </section>`;

      const used = new Set(b.classes.map(e => e.id));
      const room = 20 - L;
      const addable = Arena.Classes.all().filter(c => !used.has(c.id));
      const classes = `
        <section class="fsec" id="sec-classes">
          <h2>Class${b.classes.length > 1 ? "es" : ""} <span class="count">Level ${L} of 20</span></h2>
          ${b.classes.map((e, i) => this.classEntry(e, i, L)).join("")}
          ${addable.length && room > 0 ? `
            <div class="frow">
              <label class="field">Add a class (multiclass) ${sel("bAddClass", "addClass", [["", "Choose…"], ...addable.map(c => [c.id, `${c.name} — needs ${c.primaryText || c.primary.map(a => NAMES[a]).join(" and ")} 13`])], "")}</label>
            </div>
            <p class="note">Multiclassing: each new class starts at level 1 and adds one character level. You need 13 or more in the main ability of every class you have, including your first. Your first class decides your saving throws and gives full armor training; later classes give less.</p>` : ""}
        </section>`;

      const mCount = sheet.masteryCount;
      const trainedWeapons = Arena.Equipment.weapons.filter(w => sheet.isTrained(w));
      const mastery = mCount ? `
        <section class="fsec" id="sec-mastery">
          <h2>Weapon Mastery <span class="count">${b.masteries.length} of ${mCount}</span></h2>
          <p class="note">Pick the weapon kinds whose mastery property you can use. Only weapons you're trained with can be mastered.</p>
          <div class="checks">${trainedWeapons.map(w => check(`bMast-${w.id}`, "mastery", w.id, b.masteries.includes(w.id), w.name, cap(w.mastery), !b.masteries.includes(w.id) && b.masteries.length >= mCount)).join("")}</div>
        </section>` : "";

      let scoreInputs;
      if (b.abilityMethod === "array") {
        scoreInputs = ABIL.map(a => `<label class="score">${SHORT[a]} ${sel(`bArr-${a}`, "array", R.STANDARD_ARRAY.map(v => [v, v]), b.base[a], `data-ab="${a}"`)}<span>→ ${finals[a]} (${signed(mod(finals[a]))})</span></label>`).join("");
      } else if (b.abilityMethod === "pointbuy") {
        scoreInputs = ABIL.map(a => `<label class="score">${SHORT[a]} ${sel(`bPb-${a}`, "score", [8, 9, 10, 11, 12, 13, 14, 15].map(v => [v, `${v} (${R.POINT_BUY_COST[v]} pt)`]), b.base[a], `data-ab="${a}"`)}<span>→ ${finals[a]} (${signed(mod(finals[a]))})</span></label>`).join("");
      } else {
        scoreInputs = ABIL.map(a => `<label class="score">${SHORT[a]} <input id="bMan-${a}" type="number" min="3" max="18" data-f="score" data-ab="${a}" value="${b.base[a]}"><span>→ ${finals[a]} (${signed(mod(finals[a]))})</span></label>`).join("");
      }
      const primaries = b.classes.map(e => Arena.Classes.get(e.id)).filter(Boolean).map(c => `${c.name}s rely on ${c.primaryText || c.primary.map(a => NAMES[a]).join(" and ")}`);
      const abilities = `
        <section class="fsec" id="sec-abilities">
          <h2>Ability scores</h2>
          <div class="frow">
            <label class="field">Method ${sel("bMethod", "method", [["array", "Standard array"], ["pointbuy", "Point buy (27)"], ["manual", "Manual / rolled"]], b.abilityMethod)}</label>
            ${b.abilityMethod === "pointbuy" ? `<p class="note points">${Arena.pointBuyCost(b.base)} of 27 points spent</p>` : ""}
            ${b.abilityMethod === "array" ? `<p class="note points">Picking a value another ability has swaps them.</p>` : ""}
          </div>
          <div class="scores">${scoreInputs}</div>
          <p class="note">Final scores include your background bonuses and any Ability Score Improvements below. ${esc(primaries.join("; "))}.</p>
        </section>`;

      const asiBlocks = [];
      b.classes.forEach((e, i) => {
        const cls = Arena.Classes.get(e.id);
        if (!cls) return;
        for (const lvl of Arena.asiLevelsFor(cls, e.level)) asiBlocks.push(this.asiBlock(e, i, cls, lvl));
      });
      const nextAsi = b.classes.map(e => { const c = Arena.Classes.get(e.id); return c ? Arena.asiLevelsFor(c, 20).find(l => l > e.level) : null; }).filter(Boolean);
      const feats = `
        <section class="fsec" id="sec-feats">
          <h2>Feats and Ability Score Improvements</h2>
          ${this.featBlock("bg", `${bg.name} background`, { ...(b.bgFeat || {}), id: bg.featCategory ? b.bgFeat?.id : bg.feat }, bg.featCategory ? R.feats.filter(f => f.category === bg.featCategory) : null, bg.featList)}
          ${sp.extraOriginFeat ? this.featBlock("human", "Human: Versatile", b.humanFeat, R.feats.filter(f => f.category === "origin")) : ""}
          ${asiBlocks.join("")}
          ${!asiBlocks.length ? `<p class="note">Most classes give an Ability Score Improvement (or a feat) at levels 4, 8, 12 and 16, and an Epic Boon at 19. Fighters and Rogues get extra ones.</p>` : ""}
          ${nextAsi.length && asiBlocks.length < 99 ? `<p class="note">The next one comes at ${b.classes.length > 1 ? "class " : ""}level ${Math.min(...nextAsi)}.</p>` : ""}
        </section>`;

      const SKN = Arena.Rules.SKILL_NAMES, SKA = Arena.Rules.SKILLS;
      const skillSrc = sheet.skillSources;
      const fixed = Object.entries(skillSrc).filter(([s, why]) => why.some(w => !sheet.skillChoices.some(c => w.startsWith(c.label))));
      const skillGroups = sheet.skillChoices.map(c => {
        const picks = c.picks.filter(s => c.options.includes(s));

        const shown = c.kind === "expertise" ? c.options.filter(s => picks.includes(s) || (skillSrc[s] || []).some(w => !w.startsWith(c.label))) : c.options;
        const boxes = shown.map(s => {
          const on = picks.includes(s);

          const elsewhere = (skillSrc[s] || []).filter(w => !w.startsWith(c.label));
          const taken = c.kind === "prof" && elsewhere.length > 0;
          const note = `${SHORT[SKA[s]]}${elsewhere.length ? ` · from ${elsewhere.join(", ")}` : ""}`;
          return check(`bSk-${c.key}-${s}`, "skill", s, on, SKN[s], note, !on && (picks.length >= c.count || taken)).replace('data-f="skill"', `data-f="skill" data-key="${esc(c.key)}"`);
        }).join("");
        const kindNote = c.kind === "expertise" ? "Expertise doubles your proficiency bonus; pick among skills you're proficient in." : c.kind === "profOrExpertise" ? "Proficiency, or Expertise if you already have the skill." : "";
        return `<h3>${esc(c.label)} <span class="count">${picks.length} of ${c.count}</span></h3>
          ${kindNote ? `<p class="note">${kindNote}</p>` : ""}
          <div class="checks">${boxes || `<p class="empty">${c.kind === "expertise" ? "Pick some skill proficiencies first." : "No skills to choose from yet."}</p>`}</div>`;
      }).join("");

      const TN = id => Arena.Tools?.name(id) || id;
      const toolSrc = sheet.toolSources || {};
      const toolFixed = Object.entries(toolSrc).filter(([id, why]) => !(sheet.toolChoices || []).some(c => why.includes(c.label)));
      const toolGroups = (sheet.toolChoices || []).map(c => {
        const picks = c.picks.filter(id => c.options.includes(id));
        const boxes = c.options.map(id => {
          const on = picks.includes(id);
          const elsewhere = (toolSrc[id] || []).filter(w => w !== c.label);
          const note = `${SHORT[Arena.Tools.get(id).ability]}${elsewhere.length ? ` · from ${elsewhere.join(", ")}` : ""}`;
          return check(`bTl-${c.key}-${id}`, "tool", id, on, TN(id), note, !on && (picks.length >= c.count || elsewhere.length > 0)).replace('data-f="tool"', `data-f="tool" data-key="${esc(c.key)}"`);
        }).join("");
        return `<h3>${esc(c.label)} <span class="count">${picks.length} of ${c.count}</span></h3><div class="checks">${boxes}</div>`;
      }).join("");
      const toolAdv = Object.entries(this.result.template.toolAdvantage || {});
      const toolsHtml = toolFixed.length || toolGroups ? `
          <h2>Tools</h2>
          <p class="note">With a skill and a tool that both apply to a check, you have Advantage on it.${toolAdv.length ? ` Yours: ${toolAdv.map(([sk, t]) => `${SKN[sk]} with ${t}`).join(", ")}.` : ""}</p>
          ${toolFixed.length ? `<p class="note">Proficient: ${toolFixed.map(([id, why]) => `${TN(id)} (${why.join(", ")})`).join(", ")}.</p>` : ""}
          ${toolGroups}` : "";
      const skills = `
        <section class="fsec" id="sec-skills">
          <h2>Skills</h2>
          <p class="note">Skills add your proficiency bonus to ability checks: escaping a grapple or a net (Athletics or Acrobatics), tying someone up (Sleight of Hand), stabilizing a dying ally (Medicine)…</p>
          ${fixed.length ? `<p class="note">Already proficient: ${fixed.map(([s, why]) => `${SKN[s]} (${why.join(", ")})`).join(", ")}.</p>` : ""}
          ${skillGroups}
          ${toolsHtml}
        </section>`;

      const armorTraining = sheet.armorTraining;
      const armorOpts = [["", "No armor"], ...Arena.Equipment.armor.map(a => [a.id, `${a.name} (AC ${a.ac}${a.dexCap === null ? " + Dex" : a.dexCap ? " + Dex, max 2" : ""})${armorTraining.includes(a.cat) ? "" : " — not trained"}`])];
      const canMageArmor = this.result.template.actions.some(a => a.spell === "mage-armor" || a.id === "mage-armor");
      const weaponRow = w => {
        const on = b.weapons.find(x => x.id === w.id);
        const tr = sheet.isTrained(w);
        const props = [w.damage + (w.versatile ? `/${w.versatile}` : "") + " " + w.type, ...w.props.map(propName), w.thrown ? `thrown ${w.thrown.join("/")}` : "", w.range ? `range ${w.range.join("/")}` : ""].filter(Boolean).join(" · ");
        return `<label class="wrow${on ? " on" : ""}${tr ? "" : " untrained"}">
          <input type="checkbox" id="bW-${w.id}" data-f="weapon" data-id="${w.id}" ${on ? "checked" : ""}>
          <b>${w.name}</b><span>${esc(props)}${tr ? "" : " · not trained"}</span>
          ${on && w.props.includes("light") && w.kind === "melee" ? `<label class="pair"><input type="checkbox" id="bP-${w.id}" data-f="pair" data-id="${w.id}" ${on.pair ? "checked" : ""}> carry two</label>` : ""}
        </label>`;
      };

      const tpl = this.result.template;
      const slotLevels = Object.keys(tpl.spellcasting?.slots || {}).map(Number);
      const prefightSpells = [...new Set(tpl.actions.filter(a => a.spell).map(a => a.spell))].map(id => Arena.Spells.byId[id]).filter(sp => Arena.Prefight?.eligible(sp));
      for (const e of b.prefight || []) if (!prefightSpells.some(sp => sp.id === e.spell) && Arena.Spells.byId[e.spell]) prefightSpells.push(Arena.Spells.byId[e.spell]);
      const prefightRow = sp => {
        const on = (b.prefight || []).find(e => e.spell === sp.id);
        const levels = [...new Set([sp.level, ...slotLevels.filter(l => l > sp.level)])].sort((x, y) => x - y);
        const ch = on ? Arena.Prefight.choices(sp, on.slot || sp.level, tpl) : null;
        return `<label class="checkline"><input type="checkbox" id="bPF-${sp.id}" data-f="prefight" data-id="${sp.id}" ${on ? "checked" : ""}> ${esc(sp.name)}${Arena.Prefight.isShort(sp) ? " <small>(1 minute)</small>" : ""}</label>` +
          (on && levels.length > 1 ? sel(`bPFS-${sp.id}`, "prefightSlot", levels.map(l => [l, `${Arena.Spells.ORD[l]}-level slot`]), on.slot || sp.level, `data-id="${sp.id}"`) : "") +
          (on && ch ? sel(`bPFC-${sp.id}`, "prefightChoice", [["", "Choose…"], ...ch.map(o => [o.id, o.label])], on.choice || "", `data-id="${sp.id}"`) : "");
      };
      const prefightBlock = prefightSpells.length ? `
          <h3>Cast before the fight</h3>
          <p class="note">Spells already in effect when the fight starts: long buffs and rituals, and one-minute buffs cast just before it (those last the first 10 rounds). Their spell slots are spent, and only one can need Concentration.</p>
          <div class="frow">${prefightSpells.map(prefightRow).join("")}</div>` : "";
      const equipment = `
        <section class="fsec" id="sec-equipment">
          <h2>Equipment</h2>
          ${this.kitBox(sheet)}
          <div class="frow">
            <label class="field grow">Armor ${sel("bArmor", "armor", armorOpts, b.armor || "")}</label>
            <label class="checkline"><input type="checkbox" id="bShield" data-f="shield" ${b.shield ? "checked" : ""}> Shield (+2 AC)${armorTraining.includes("shield") ? "" : " — not trained"}</label>
            ${canMageArmor || b.mageArmor ? `<label class="checkline"><input type="checkbox" id="bMage" data-f="mageArmor" ${b.mageArmor ? "checked" : ""}> Cast Mage Armor before the fight</label>` : ""}
          </div>
          ${prefightBlock}
          <h3>Weapons</h3>
          <p class="note">Tick everything you carry. Two Light melee weapons (or two of one) and no shield let you make the extra off-hand attack.</p>
          <div class="wlist">
            <h4>Simple</h4>${Arena.Equipment.weapons.filter(w => w.cat === "simple").map(weaponRow).join("")}
            <h4>Martial</h4>${Arena.Equipment.weapons.filter(w => w.cat === "martial").map(weaponRow).join("")}
          </div>
        </section>`;

      const att = this.result.template.attunement || { used: 0, max: 3 };
      const items = `
        <section class="fsec" id="sec-items">
          <h2>Items <span class="count">Attuned to ${att.used} of ${att.max}</span></h2>
          <p class="note">Adventuring gear with combat uses, poisons, potions and SRD magic items. Magic weapons and armor are built on a weapon or armor you pick for them; a magic armor replaces the Armor chosen above. Items needing attunement only work when "Attuned" is ticked (3 at most).</p>
          <div class="inventory">${b.items.length ? b.items.map((x, i) => this.itemRow(x, i)).join("") : `<p class="empty">No items yet.</p>`}</div>
          <h3>Add an item</h3>
          <div class="item-filter">
            <input id="itemSearch" type="search" placeholder="Search items (e.g. healing, +1, wand)" value="${esc(this.itemQuery || "")}" aria-label="Search items">
            ${sel("itemCat", "itemCat", [["", "All categories"], ...Arena.Items.CATEGORIES.map(c => [c, c])], this.itemCat || "")}
          </div>
          <div class="pick-list" id="itemResults">${this.itemResults()}</div>
        </section>`;

      const spells = sheet.casters.length ? `
        <section class="fsec" id="sec-spells">
          <h2>Spells</h2>
          ${this.result.template.spellcasting ? `<p class="note">Spell slots: ${Object.entries(this.result.template.spellcasting.slots).map(([l, n]) => `${n} × ${Arena.Spells.ORD[l]}`).join(", ") || "none yet"}${sheet.casters.length > 1 ? " (multiclass spellcasters share one pool of slots)" : ""}.</p>` : ""}
          ${sheet.casters.map(c => this.spellBlock(c)).join("")}
          <p class="note">Spells marked <em class="tag">not simulated</em> can be chosen but do nothing in the arena yet. Spells marked <em class="tag">cast before the fight</em> work when you pick them under "Cast before the fight" in the Equipment tab.</p>
        </section>` : "";

      const tabs = [["basics", "Basics"], ["classes", "Classes"], ...(mastery ? [["mastery", "Mastery"]] : []), ["abilities", "Ability scores"], ["feats", "Feats"], ["skills", "Skills"], ["equipment", "Equipment"], ["items", "Items"], ...(spells ? [["spells", "Spells"]] : [])];
      return `<nav class="ftabs">${tabs.map(([id, label]) => `<button type="button" data-tab="${id}">${label}</button>`).join("")}</nav>${basics}${classes}${mastery}${abilities}${feats}${skills}${equipment}${items}${spells}`;
    },

    classEntry(e, i, totalLevel) {
      const cls = Arena.Classes.get(e.id);
      const others = totalLevel - e.level;
      const maxLvl = Math.max(1, 20 - others);
      const subLvl = cls.subclassLevel || 3;
      const sub = e.level >= subLvl ? Arena.Classes.subclass(cls.id, e.subclass) : null;
      const usedElsewhere = new Set(this.build.classes.filter((_, j) => j !== i).map(x => x.id));
      const classOpts = Arena.Classes.all().filter(c => c.id === e.id || !usedElsewhere.has(c.id)).map(c => [c.id, c.name]);
      const subOpts = Object.values(cls.subclasses).map(s => [s.id, `${s.name}${s.source && s.source !== "SRD" ? ` (${s.source})` : ""}`]);

      const choiceHtml = [...(cls.choices || []), ...(sub?.choices || [])].filter(spec => spec.level <= e.level).map(spec => {
        const count = typeof spec.count === "function" ? spec.count(e.level, e, this.build) : (spec.count ?? 1);
        if (!count) return "";
        const options = typeof spec.options === "function" ? spec.options(e.level, e, this.build) : spec.options;
        const picks = e.choices?.[spec.key] || [];
        const name = `bCh-${i}-${spec.key}`;
        const items = options.map(o => {
          const on = picks.includes(o.id);

          let why = true;
          if (o.prereq) { try { why = o.prereq({ level: e.level, entry: e, build: this.build, scores: this.result.sheet.scores, ctx: { features: this.result.template.features } }); } catch { why = true; } }
          const blocked = why !== true && !on;
          const note = `${o.text || ""}${o.source && o.source !== "SRD" ? ` (${o.source})` : ""}${why !== true ? ` — ${why}` : ""}`;
          return count === 1
            ? `<label class="opt${on ? " on" : ""}"><input type="radio" name="${name}" id="${name}-${o.id}" data-f="choice" data-e="${i}" data-key="${spec.key}" value="${o.id}" ${on ? "checked" : ""} ${blocked ? "disabled" : ""}><b>${esc(o.name)}</b><span>${esc(note)}</span></label>`
            : `<label class="opt${on ? " on" : ""}"><input type="checkbox" id="${name}-${o.id}" data-f="choice" data-e="${i}" data-key="${spec.key}" data-id="${o.id}" ${on ? "checked" : ""} ${(!on && picks.length >= count) || blocked ? "disabled" : ""}><b>${esc(o.name)}</b><span>${esc(note)}</span></label>`;
        }).join("");
        return `<h3>${esc(spec.label)} <span class="count">${count === 1 ? (picks.length ? "chosen" : "choose one") : `${picks.filter(p => options.some(o => o.id === p)).length} of ${count}`}</span></h3>
          ${spec.text ? `<p class="note">${esc(spec.text)}</p>` : ""}
          <div class="${count === 1 ? "radios" : "checks"}">${items}</div>`;
      }).join("");

      const detailsId = `bLv-${i}`;
      return `
        <div class="centry">
          <div class="frow">
            <label class="field">${i === 0 ? "Starting class" : "Multiclass"} ${sel(`bClass-${i}`, "class", classOpts, e.id, `data-e="${i}"`)}</label>
            <label class="field">Level ${sel(`bLevel-${i}`, "classLevel", Array.from({ length: maxLvl }, (_, k) => [k + 1, `Level ${k + 1}`]), e.level, `data-e="${i}"`)}</label>
            ${e.level >= subLvl
              ? `<label class="field grow">Subclass ${sel(`bSub-${i}`, "subclass", [["", "Choose…"], ...subOpts], e.subclass || "", `data-e="${i}"`)}</label>`
              : `<p class="note">Subclass at ${cls.name} level ${subLvl}.</p>`}
            ${i > 0 ? `<button type="button" class="btn small" data-cmd="first-class" data-e="${i}" title="Make this your starting class">Make first</button>
              <button type="button" class="btn small quiet" data-cmd="remove-class" data-e="${i}">Remove</button>` : ""}
          </div>
          <p class="note">d${cls.hitDie} hit die · main ability ${esc(cls.primaryText || cls.primary.map(a => NAMES[a]).join(", "))}${i === 0 ? ` · saves ${cls.saves.map(a => NAMES[a]).join(", ")}` : ""}${cls.spellcasting ? ` · ${cls.spellcasting.progression === "full" ? "full" : cls.spellcasting.progression} caster (${NAMES[cls.spellcasting.ability]})` : ""}</p>
          ${sub ? `<p class="note"><b>${esc(sub.name)}:</b> ${esc(sub.text || "")}</p>` : ""}
          ${choiceHtml}
          <details id="${detailsId}" ${this.openDetails[detailsId] ? "open" : ""}>
            <summary>${cls.name} features by level</summary>
            ${levelTable(cls, Arena.Classes.subclass(cls.id, e.subclass), e.level)}
          </details>
        </div>`;
    },

    asiBlock(e, i, cls, lvl) {
      const asi = e.asi?.[lvl] || { type: "asi" };
      const where = `${this.build.classes.length > 1 ? `${cls.name} level` : "Level"} ${lvl}${lvl === 19 ? " (Epic Boon)" : ""}`;
      const id = `${i}-${lvl}`;
      const featChoices = RULES().feats.filter(f => f.id !== "ability-score-improvement" && (f.category !== "epic" || lvl >= 19));
      return `
        <div class="featblock">
          <div class="frow">
            <label class="field">${esc(where)} ${sel(`bAsiType-${id}`, "asiType", [["asi", "Ability Score Improvement"], ["feat", lvl >= 19 ? "An Epic Boon or other feat" : "A feat"]], asi.type, `data-e="${i}" data-lvl="${lvl}"`)}</label>
            ${asi.type === "asi" ? `
              <label class="field">Split ${sel(`bAsiSplit-${id}`, "asiSplit", [["single", "+2 to one"], ["split", "+1 to two"]], asi.split ? "split" : "single", `data-e="${i}" data-lvl="${lvl}"`)}</label>
              <label class="field">${asi.split ? "+1 to" : "+2 to"} ${sel(`bAsiA-${id}`, "asiA", [["", "Choose…"], ...abilOpts(ABIL)], asi.asiA || Object.keys(asi.plus || {})[0], `data-e="${i}" data-lvl="${lvl}"`)}</label>
              ${asi.split ? `<label class="field">+1 to ${sel(`bAsiB-${id}`, "asiB", [["", "Choose…"], ...abilOpts(ABIL)], asi.asiB, `data-e="${i}" data-lvl="${lvl}"`)}</label>` : ""}` : ""}
          </div>
          ${asi.type === "feat" ? this.featBlock(`asi-${i}-${lvl}`, "Feat", asi.feat, featChoices, null, true) : ""}
        </div>`;
    },

    featBlock(slot, label, feat, choices, fixedList, inner = false) {
      const f = feat || {};
      const def = RULES().feat(f.id);
      let detail = "";
      if (f.id === "magic-initiate") {
        const listId = fixedList || f.list;
        const spellName = id => `${Arena.Spells.get(id).name}${Arena.Spells.get(id).notSimulated ? " (not simulated)" : ""}`;
        detail = `
          <div class="frow">
            ${fixedList ? `<p class="note">Spell list: ${cap(fixedList)}</p>` : `<label class="field">Spell list ${sel(`bFL-${slot}`, "featList", [["", "Choose…"], ["cleric", "Cleric"], ["druid", "Druid"], ["wizard", "Wizard"]], f.list, `data-slot="${slot}"`)}</label>`}
            <label class="field">Casting ability ${sel(`bFA-${slot}`, "featAbility", abilOpts(["int", "wis", "cha"]), f.ability || "wis", `data-slot="${slot}"`)}</label>
          </div>
          ${listId ? `<div class="frow">
            ${[0, 1].map(k => `<label class="field">Cantrip ${k + 1} ${sel(`bFC-${slot}-${k}`, "featCantrip", [["", "Choose…"], ...Arena.listSpells(listId, 0, 0).map(id => [id, spellName(id)])], (f.cantrips || [])[k], `data-slot="${slot}" data-i="${k}"`)}</label>`).join("")}
            <label class="field">1st-level spell ${sel(`bFS-${slot}`, "featSpell", [["", "Choose…"], ...Arena.listSpells(listId, 1, 1).map(id => [id, spellName(id)])], f.spell, `data-slot="${slot}"`)}</label>
          </div>` : ""}`;
      } else if (def?.plus || def?.pick || def?.picks) {
        const parts = [];
        if (def.plus) parts.push(`<label class="field">+${def.plus.amount} to ${sel(`bFP-${slot}`, "featPlus", [["", "Choose…"], ...abilOpts(def.plus.choose)], f.plus, `data-slot="${slot}"`)}</label>`);

        for (const pick of def.picks || (def.pick ? [def.pick] : [])) {
          const n = pick.count || 1;
          const opts = [["", "Choose…"], ...pick.options().map(o => [o.id, o.name])];
          for (let k = 0; k < n; k++) {
            const value = n > 1 ? (f[pick.key] || [])[k] : f[pick.key];
            parts.push(`<label class="field">${esc(pick.label)}${n > 1 ? ` ${k + 1}` : ""} ${sel(`bFK-${slot}-${pick.key}-${k}`, "featPick", opts, value, `data-slot="${slot}" data-key="${pick.key}" data-i="${k}"`)}</label>`);
          }
        }
        detail = `<div class="frow">${parts.join("")}</div>`;
      }
      const catName = { origin: "Origin", general: "General", fightingStyle: "Fighting Style", epic: "Epic Boon", planarPact: "Planar Pact" };
      const noEffect = x => x.arena === "none" ? " (no arena effect)" : "";
      const picker = choices
        ? sel(`bF-${slot}`, "featId", [["", "Choose…"], ...choices.map(x => [x.id, `${x.name}${choices.some(y => y.category !== x.category) ? ` — ${catName[x.category]}` : ""}${noEffect(x)}`])], f.id, `data-slot="${slot}"`)
        : `<b class="fixed">${esc(featName(f.id))}</b>`;

      const tag = def ? { full: "", partial: `<em class="tag">partly simulated</em>`, none: `<em class="tag">no arena effect yet</em>` }[def.arena || "full"] : "";
      const body = `
        <div class="frow"><label class="field grow">${label} ${picker}</label></div>
        ${def ? `<p class="note">${tag} ${esc(def.text)}${def.missing ? ` <i>Not simulated: ${esc(def.missing)}</i>` : ""}</p>` : ""}
        ${detail}`;
      return inner ? body : `<div class="featblock">${body}</div>`;
    },

    spellBlock(c) {
      const b = this.build;
      const i = b.classes.findIndex(e => e.id === c.classId);
      const e = b.classes[i];
      const score = this.result.sheet.scores[c.ability];
      const prof = this.result.sheet.prof;

      const unknown = c.alwaysPrepared.filter(id => !Arena.Spells.byId[id]);
      const always = new Set(c.alwaysPrepared.filter(id => Arena.Spells.byId[id]));
      const cantrips = (e.cantrips || []).filter(id => c.cantripOptions.includes(id));
      const prepared = (e.prepared || []).filter(id => c.spellOptions.includes(id) && !always.has(id));
      const spellRow = (id, f, on, disabled, locked) => {
        const s = Arena.Spells.get(id);
        return `<label class="srow${on ? " on" : ""}${locked ? " locked" : ""}" title="${esc(s.text)}">
          <input type="checkbox" id="bS-${i}-${f}-${id}" data-f="${f}" data-e="${i}" data-id="${id}" ${on ? "checked" : ""} ${disabled || locked ? "disabled" : ""}>
          <b>${esc(s.name)}</b>${s.notSimulated ? `<em>not simulated</em>` : s.prefight ? `<em>cast before the fight</em>` : s.noArena ? `<em>no arena effect</em>` : ""}${s.concentration ? `<em>concentration</em>` : ""}${locked ? `<em>always prepared</em>` : ""}
          <span>${esc(s.text)}</span>
        </label>`;
      };
      const byLevel = {};
      for (const id of [...new Set([...c.spellOptions, ...always])]) { const s = Arena.Spells.get(id); (byLevel[s.level] = byLevel[s.level] || []).push(id); }
      const fold = (id, summary, inner, openByDefault) => `<details id="${id}" ${this.openDetails[id] ?? openByDefault ? "open" : ""}><summary>${summary}</summary>${inner}</details>`;
      const levels = Object.keys(byLevel).map(Number).filter(l => l > 0).sort((x, y) => x - y);
      const sorted = ids => ids.sort((x, y) => (Arena.Spells.get(x).notSimulated - Arena.Spells.get(y).notSimulated) || Arena.Spells.get(x).name.localeCompare(Arena.Spells.get(y).name));
      const arcanum = c.arcanum ? Object.entries(c.arcanum).filter(([, need]) => c.level >= need).map(([l]) => {
        const list = Arena.Classes.get(c.classId).spellcasting.list;
        return `<label class="field">Level ${l} Mystic Arcanum ${sel(`bArc-${i}-${l}`, "arcanum", [["", "Choose…"], ...Arena.listSpells(list, Number(l), Number(l)).map(id => [id, Arena.Spells.get(id).name + (Arena.Spells.get(id).notSimulated ? " (not simulated)" : "")])], e.arcanum?.[l], `data-e="${i}" data-lvl="${l}"`)}</label>`;
      }).join("") : "";
      return `
        <div class="centry">
          <h3>${esc(c.className)} spells</h3>
          <p class="note">${NAMES[c.ability]}: spell save DC ${8 + mod(score) + prof}, spell attack ${signed(mod(score) + prof)}. Up to ${Arena.Spells.ORD[c.maxSpellLevel] || "—"}-level spells.</p>
          ${c.cantripCount ? `<h4>Cantrips <span class="count">${cantrips.length} of ${c.cantripCount}</span></h4>
            ${fold(`bSpC-${i}`, `${c.cantripOptions.length} cantrips to choose from`,
              `<div class="slist">${sorted([...c.cantripOptions]).map(id => spellRow(id, "cantrip", cantrips.includes(id), !cantrips.includes(id) && cantrips.length >= c.cantripCount)).join("")}</div>`, c.level <= 3)}` : ""}
          <h4>Prepared spells <span class="count">${prepared.length} of ${c.preparedCount}</span>${always.size ? ` <span class="count">+ ${always.size} always prepared</span>` : ""}</h4>
          ${levels.map(l => fold(`bSpL-${i}-${l}`, `${Arena.Spells.ORD[l]} level (${(byLevel[l] || []).filter(id => prepared.includes(id) || always.has(id)).length} chosen)`,
            `<div class="slist">${sorted(byLevel[l]).map(id => always.has(id)
              ? spellRow(id, "prepared", true, true, true)
              : spellRow(id, "prepared", prepared.includes(id), !prepared.includes(id) && prepared.length >= c.preparedCount)).join("")}</div>`, c.level <= 3)).join("")}
          ${unknown.length ? `<p class="note">Also always prepared, but not in the SRD spell list (no arena effect): ${esc(unknown.map(Arena.Spells.prettyId).join(", "))}.</p>` : ""}
          ${arcanum ? `<div class="frow">${arcanum}</div>` : ""}
        </div>`;
    },

    renderSheet() {
      const r = this.result = Arena.compileBuild(this.build);
      const t = r.template, s = r.sheet;
      const c = Arena.createCombatant(t, { team: "blue", controller: "player", x: 0, y: 0 });
      const R = Arena.Rules;
      const attacks = c.actions.filter(a => a.tags?.includes("weapon") || a.id?.startsWith("breath"));
      const spellsBy = {};
      c.actions.filter(a => a.tags?.includes("spell")).forEach(a => (spellsBy[a.level] = spellsBy[a.level] || []).push(a));
      const initBonus = R.abilityMod(c, "dex") + (t.features.includes("alert") ? t.prof : t.halfProf || 0);
      const res = Object.entries(t.resources).map(([k, v]) => resName(k, t.resourceNames) ? `${resName(k, t.resourceNames)} ${v}` : null).filter(Boolean);

      putHtml("builderSheet", `
        <section class="block sheet">
          <div class="who">${Arena.Board.swatch(t, esc(Arena.Board.initials(t.name)), "big")}
            <div><div class="who-name">${esc(t.name)}</div><div class="who-sub">${esc(t.subtitle)}</div></div></div>
          <div class="sheet-stats">
            <div title="${esc(s.acText)}"><small>AC</small><b>${t.ac}</b></div>
            <div title="${esc(s.hpText)}"><small>HP</small><b>${t.hp}</b></div>
            <div><small>Speed</small><b>${t.speed}</b></div>
            <div><small>Initiative</small><b>${signed(initBonus)}</b></div>
            <div><small>Prof.</small><b>${signed(t.prof)}</b></div>
          </div>
          <p class="note">AC: ${esc(s.acText)}</p>
          <p class="note">HP: ${esc(s.hpText)}</p>
          <p class="note">Carrying: ${s.carried} / ${s.capacity} lb${s.carried > s.capacity ? " (over capacity: Speed 5 ft)" : ""}</p>
          ${t.ward ? `<p class="note">${esc(t.ward.name)}: ${t.ward.hp} hit points, absorbs damage first.</p>` : ""}
          <div class="abilities">${ABIL.map(a => `<div title="${esc(s.sources[a].join(", "))}"><small>${SHORT[a]}</small><b>${s.scores[a]}</b><span>${signed(mod(s.scores[a]))}</span></div>`).join("")}</div>
          <p class="note">Skills: ${Object.keys(R.SKILLS).filter(k => t.skillProf?.[k] || t.skillBonus?.[k]).map(k => `${R.SKILL_NAMES[k]} ${signed(R.checkBonus(c, R.SKILLS[k], k))}${t.skillProf?.[k] === 2 ? " (Expertise)" : ""}`).join(", ") || "none"}${t.halfProf ? ` · others +${t.halfProf} (Jack of All Trades)` : ""}</p>
          <p class="note">Saves: ${t.saves.map(a => `${NAMES[a]} ${signed(R.saveBonus(c, a))}`).join(", ")}${t.resist.length ? ` · Resistant: ${t.resist.join(", ")}` : ""}${t.conditionImmune.length ? ` · Immune: ${t.conditionImmune.join(", ")}` : ""}</p>
        </section>
        ${r.errors.length || r.warnings.length ? `<section class="block issues">
          ${r.errors.map(e => `<p class="err">${esc(e)}</p>`).join("")}
          ${r.warnings.map(w => `<p class="warn">${esc(w)}</p>`).join("")}
        </section>` : ""}
        <section class="block">
          <h3>Attacks${t.attacksPerAction > 1 ? ` (${t.attacksPerAction} per Attack action)` : ""}${t.pactAttacks > t.attacksPerAction ? ` (${t.pactAttacks} with the pact weapon)` : ""}</h3>
          ${attacks.length ? attacks.map(a => `<p class="line"><b>${esc(a.name)}</b> <span>${esc(a.summary ? a.summary(c) : "")}${a.weapon?.mastery ? ` · ${cap(a.weapon.mastery)}` : ""}</span></p>`).join("") : `<p class="empty">None</p>`}
          ${Object.keys(spellsBy).length ? `<h3>Spells${t.spellcasting ? ` · slots ${Object.entries(t.spellcasting.slots).map(([l, n]) => `${Arena.Spells.ORD[l]} ${n}`).join(", ")}` : ""}</h3>
            ${s.casters.length ? `<p class="note">${s.casters.map(x => `${x.className}: DC ${8 + mod(s.scores[x.ability]) + s.prof}, attack ${signed(mod(s.scores[x.ability]) + s.prof)}`).join(" · ")}</p>` : ""}
            ${Object.keys(spellsBy).sort((x, y) => x - y).map(l => `<p class="line"><b>${l === "0" ? "Cantrips" : Arena.Spells.ORD[l]}</b> <span>${spellsBy[l].map(a => esc(a.name) + (a.notSimulated ? "*" : "") + (a.sourceLabel ? ` <em>(${esc(a.sourceLabel)}${a.freeResource ? ", free cast" : ""})</em>` : "")).join(", ")}</span></p>`).join("")}
            ${c.actions.some(a => a.notSimulated) ? `<p class="note">* not simulated in the arena yet</p>` : ""}` : ""}
          ${res.length ? `<h3>Limited uses</h3><p class="line"><span>${esc(res.join(" · "))}</span></p>` : ""}
          ${t.items?.length ? `<h3>Items${t.attunement ? ` · attuned ${t.attunement.used}/${t.attunement.max}` : ""}</h3><p class="line"><span>${t.items.map(x => esc(`${x.name}${x.qty > 1 ? ` ×${x.qty}` : ""}`) + (x.active ? "" : ` <em>(not attuned)</em>`)).join(", ")}</span></p>` : ""}
          <h3>Features & traits</h3>
          ${c.features.filter(f => f.name).map(f => `<p class="line" title="${esc(f.text)}"><b>${esc(f.name)}</b></p>`).join("")}
        </section>
        <section class="block sheet-actions">
          ${this.message ? `<p class="note ${/Couldn't|Fix/.test(this.message) ? "err" : "good"}">${esc(this.message)}</p>` : ""}
          <button type="button" class="btn primary" data-cmd="test" ${r.errors.length ? "disabled" : ""}>Save and test in the arena</button>
          <button type="button" class="btn" data-cmd="save">${this.dirty() || !this.isSaved() ? "Save" : "Saved"}</button>
          ${this.isSaved() ? (this.askDelete
            ? `<div class="confirm"><span>Delete ${esc(t.name)}?</span><button type="button" class="btn small" data-cmd="delete-no">Keep</button><button type="button" class="btn small danger" data-cmd="delete-yes">Delete</button></div>`
            : `<button type="button" class="btn quiet" data-cmd="delete">Delete character</button>`) : ""}
        </section>`);
    }
  };

  function putHtml(id, html) {
    if (cache[id] === html) return;
    cache[id] = html;
    $(id).innerHTML = html;
  }

  function sel(id, f, options, value, extra = "") {
    return `<select id="${id}" data-f="${f}" ${extra}>${options.map(([v, label]) => `<option value="${esc(v)}" ${String(v) === String(value ?? "") ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>`;
  }
  const abilOpts = list => list.map(a => [a, NAMES[a]]);

  const blankEntry = (id, level) => ({ id, level, subclass: null, choices: {}, asi: {}, cantrips: [], prepared: [], arcanum: {} });
  function toggle(list, id, on) { return on ? [...new Set([...(list || []), id])] : (list || []).filter(x => x !== id); }
  function resetFeat(f) {
    delete f.list; f.cantrips = []; f.spell = ""; delete f.plus;
    for (const k of ["element", "types", "weapon"]) delete f[k];
  }
  const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
  const featName = id => RULES().feat(id)?.name || "—";
  const propName = p => ({ twoHanded: "two-handed" }[p] || p);
  function check(id, f, value, on, label, note, disabled) {
    return `<label class="opt${on ? " on" : ""}"><input type="checkbox" id="${id}" data-f="${f}" data-id="${value}" ${on ? "checked" : ""} ${disabled ? "disabled" : ""}><b>${esc(label)}</b><span>${esc(note)}</span></label>`;
  }

  function resName(k, names) {
    const known = { secondWind: "Second Wind", actionSurge: "Action Surge", channelDivinity: "Channel Divinity", breathWeapon: "Breath Weapon", giantAncestry: "Giant Ancestry", largeForm: "Large Form", draconicFlight: "Draconic Flight", heroicInspiration: "Heroic Inspiration", adrenalineRush: "Adrenaline Rush", relentless: "Relentless Endurance", boonOfFate: "Boon of Fate" };
    if (names?.[k]) return names[k];
    if (Arena.ResourceNames?.[k]) return Arena.ResourceNames[k];
    if (known[k]) return known[k];

    if (/^(featSpell|species-|mastery-|signature-|arcanum|feat\d|armorOfShadows|stepsOfTheFey)/.test(k)) return null;
    return k.replace(/([A-Z])/g, " $1").replace(/^./, ch => ch.toUpperCase());
  }

  function levelTable(cls, sub, level) {
    const name = id => id === "fighting-style-feature" ? "Fighting Style" : Arena.Features.byId[id]?.name || `${Arena.Spells.prettyId(id)} (not implemented)`;
    const asi = new Set(Arena.asiLevelsFor(cls, 20));
    const rows = [];
    for (let l = 1; l <= 20; l++) {
      const parts = (cls.features[l] || []).map(name);
      if (l === (cls.subclassLevel || 3)) parts.push(sub ? `${sub.name} subclass` : "Subclass");
      if (sub) parts.push(...(sub.features?.[l] || []).map(id => `${name(id)} (${sub.name})`));
      for (const spec of [...(cls.choices || []), ...(sub?.choices || [])]) if (spec.level === l) parts.push(`choose ${spec.label}`);
      if (asi.has(l)) parts.push(l === 19 ? "Epic Boon" : "Ability Score Improvement");
      if (parts.length) rows.push(`<tr class="${l <= level ? "" : "later"}"><th>${l}</th><td>${esc(parts.join(" · "))}</td></tr>`);
    }
    return `<table class="lvltable">${rows.join("")}</table>`;
  }

  const byName = list => list.slice().sort((x, y) => x.name.localeCompare(y.name));
  const withSource = x => x.source && x.source !== "SRD" ? `${x.name} (${x.source})` : x.name;

  function speciesBlurb(sp, b, L) {
    const parts = sp.features.map(id => Arena.Features.byId[id]?.name || Arena.Spells.prettyId(id));
    const opt = sp.options?.[b.speciesOption];
    if (opt?.feature) parts.push(Arena.Features.byId[opt.feature]?.name || opt.feature);
    if (opt?.spells) parts.push("Spells: " + Object.entries(opt.spells).map(([l, id]) => `${Arena.Spells.byId[id]?.name || Arena.Spells.prettyId(id)} (level ${l})`).join(", "));
    return `${sp.name}: Speed ${opt?.speed || sp.speed} ft, ${sp.sizes?.includes(b.speciesSize) ? b.speciesSize : sp.size}. ${parts.join(" · ")}.${(() => { const next = Object.keys(sp.levelFeatures || {}).map(Number).filter(l => l > L).sort((x, y) => x - y)[0]; return next ? ` More at level ${next}.` : ""; })()}`;
  }

  Arena.BuilderUI = UI;
})();
