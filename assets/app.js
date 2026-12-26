(function () {
  const THEME_KEY = "fretboard_notes_theme_v2";
  const CHECK_KEY = "fretboard_notes_checks_v1";

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const btn = document.getElementById("themeToggle");
    if (btn) btn.textContent = theme === "dark" ? "☀️ 切换浅色模式" : "🌙 切换深色模式";
  }

  const savedTheme = localStorage.getItem(THEME_KEY) || "dark";
  applyTheme(savedTheme);

  function loadChecks() {
    try {
      return JSON.parse(localStorage.getItem(CHECK_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function saveChecks(map) {
    localStorage.setItem(CHECK_KEY, JSON.stringify(map));
  }

  function updateProgressUI() {
    const map = loadChecks();
    const bars = document.querySelectorAll("[data-progress-scope]");
    bars.forEach((bar) => {
      const scope = bar.getAttribute("data-progress-scope");
      const totalAttr = Number(bar.getAttribute("data-total") || 0);
      const localBoxes = document.querySelectorAll('.check-item input[type="checkbox"]');
      let done = 0;
      let total = totalAttr;
      if (scope === "page" && localBoxes.length) {
        total = localBoxes.length;
        localBoxes.forEach((cb) => { if (cb.checked) done++; });
      } else {
        Object.keys(map).forEach((k) => {
          if (map[k] && (scope === "all" || k.startsWith(scope + ":"))) done++;
        });
      }
      const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
      const fill = bar.querySelector(".progress-bar-fill");
      const label = bar.querySelector(".progress-label");
      if (fill) fill.style.width = pct + "%";
      if (label) label.textContent = `已完成 ${done} / ${total} 项练习（${pct}%）`;
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    const themeBtn = document.getElementById("themeToggle");
    if (themeBtn) {
      applyTheme(document.documentElement.getAttribute("data-theme") || "light");
      themeBtn.addEventListener("click", () => {
        const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        localStorage.setItem(THEME_KEY, next);
        applyTheme(next);
      });
    }

    // Mobile drawer
    const menuBtn = document.getElementById("menuBtn");
    const sidebar = document.querySelector(".sidebar");
    const backdrop = document.getElementById("sidebarBackdrop");
    function closeDrawer() {
      sidebar && sidebar.classList.remove("open");
      backdrop && backdrop.classList.remove("open");
    }
    menuBtn && menuBtn.addEventListener("click", () => {
      sidebar && sidebar.classList.toggle("open");
      backdrop && backdrop.classList.toggle("open");
    });
    backdrop && backdrop.addEventListener("click", closeDrawer);

    // Checklists
    const map = loadChecks();
    document.querySelectorAll(".check-item input[type='checkbox']").forEach((cb) => {
      const id = cb.getAttribute("data-check-id");
      const row = cb.closest(".check-item");
      if (id && map[id]) {
        cb.checked = true;
        row && row.classList.add("checked");
      }
      cb.addEventListener("change", () => {
        const cur = loadChecks();
        cur[id] = cb.checked;
        saveChecks(cur);
        row && row.classList.toggle("checked", cb.checked);
        updateProgressUI();
      });
    });

    updateProgressUI();
  });
})();
