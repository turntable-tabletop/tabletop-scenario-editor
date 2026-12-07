(function () {
  "use strict";

  const STOPS = [0.42, 0.72, 0];
  const KEY = "arena-msheet";

  function init() {
    const layout = document.getElementById("arenaView");
    const bar = document.getElementById("msheetBar");
    const handle = document.getElementById("msheetHandle");
    const leftTab = document.getElementById("msheetLeftTab");
    if (!layout || !bar) return;
    const rightTab = bar.querySelector('[data-msheet="right"]');

    let share = STOPS[0];
    try { const v = parseFloat(localStorage.getItem(KEY)); if (v >= 0 && v <= 0.85) share = v; } catch (e) {   }

    const redraw = () => Arena.App?.render?.();
    function setShare(v, save = true) {
      share = Math.max(0, Math.min(0.85, v));
      layout.style.setProperty("--msheet", (share * 100).toFixed(1) + "%");
      layout.classList.toggle("msheet-folded", share < 0.08);
      if (save) try { localStorage.setItem(KEY, String(share)); } catch (e) {   }
      redraw();
    }
    function show(which) {
      layout.dataset.msheet = which;
      bar.querySelectorAll("[data-msheet]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.msheet === which)));
      if (share < 0.08) setShare(STOPS[0]);
    }
    setShare(share, false);
    show("left");

    bar.addEventListener("click", e => {
      const b = e.target.closest("[data-msheet]");
      if (b) show(b.dataset.msheet);
    });

    let drag = null;
    handle.addEventListener("pointerdown", e => {
      drag = { y: e.clientY, share, moved: false, h: layout.getBoundingClientRect().height || 1 };
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener("pointermove", e => {
      if (!drag) return;
      const dy = e.clientY - drag.y;
      if (Math.abs(dy) > 6) drag.moved = true;
      if (drag.moved) setShare(drag.share - dy / drag.h, false);
    });
    const end = e => {
      if (!drag) return;
      const d = drag; drag = null;
      if (e.type === "pointercancel") return setShare(d.share);
      if (d.moved) return setShare(share);
      const i = STOPS.findIndex(s => Math.abs(s - share) < 0.04);
      setShare(STOPS[(i + 1) % STOPS.length]);
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);

    const phase = document.getElementById("phaseLabel");
    let lastSetup = null;
    const relabel = () => {
      const setup = phase.textContent.trim() === "Setup";
      leftTab.textContent = setup ? "Build" : "Turn";
      rightTab.textContent = setup ? "Encounter" : "Details";
      if (setup !== lastSetup) {
        if (lastSetup !== null) show("left");

        if (!setup && lastSetup !== null && window.matchMedia("(max-width: 720px)").matches) {
          const hide = document.getElementById("logHide");
          if (hide && !document.getElementById("logDock").hidden) hide.click();
        }
        lastSetup = setup;
      }
    };
    new MutationObserver(relabel).observe(phase, { childList: true, characterData: true, subtree: true });
    relabel();
  }

  function initBuilder() {
    const view = document.getElementById("builderView");
    const sheet = document.getElementById("builderSheet");
    const btn = document.getElementById("builderSheetBtn");
    if (!view || !sheet || !btn) return;
    const open = on => {
      view.classList.toggle("sheet-open", on);
      btn.setAttribute("aria-expanded", String(on));
      relabel();
    };

    function relabel() {
      if (view.classList.contains("sheet-open")) { btn.textContent = "Back to editing"; return; }
      const stats = [...sheet.querySelectorAll(".sheet-stats > div")].slice(0, 2).map(d => d.textContent.replace(/\s+/g, " ").trim());
      btn.textContent = "Character sheet" + (stats.length ? " · " + stats.join(" · ") : "");
    }
    btn.addEventListener("click", () => open(!view.classList.contains("sheet-open")));
    new MutationObserver(relabel).observe(sheet, { childList: true, subtree: true });
    relabel();
  }

  document.addEventListener("DOMContentLoaded", init);
  document.addEventListener("DOMContentLoaded", initBuilder);
})();
