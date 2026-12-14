/* ============================================================
   AMORE — 手记页渲染
   依赖 app.js 暴露的 window.AMORE.store / toast
   ============================================================ */

(function () {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const store = (window.AMORE && window.AMORE.store) || null;
  const toast = (window.AMORE && window.AMORE.toast) || function () {};

  if (!store) return;

  const grid = $("#journalGrid");
  const empty = $("#journalEmpty");
  const summary = $("#journalSummary");

  const WEATHER_ICON = {
    下雨: "☂",
    起雾: "≋",
    刮风: "⟶",
    阴天: "☁",
    放晴: "☀",
    彩虹: "◠",
  };

  function fmtDate(ts) {
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(d.getMonth() + 1)}月${pad(d.getDate())}日 ${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  }

  function daysBetween(list) {
    if (!list.length) return 0;
    const days = new Set(
      list.map((x) => {
        const d = new Date(x.ts);
        return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      })
    );
    return days.size;
  }

  function cardOf(entry) {
    const el = document.createElement("article");
    el.className = "card reveal is-in";
    el.dataset.id = entry.id;

    const tags = (entry.tags || [])
      .map((t) => `<span>${escapeHtml(t)}</span>`)
      .join("");

    el.innerHTML = `
      <div class="time">${fmtDate(entry.ts)}</div>
      <div class="weather">${WEATHER_ICON[entry.weatherLabel] || "◍"} ${
      escapeHtml(entry.weatherLabel || "未命名天气")
    }</div>
      ${entry.note ? `<p class="note">${escapeHtml(entry.note)}</p>` : ""}
      ${tags ? `<div class="tags">${tags}</div>` : ""}
      ${entry.fate ? `<div class="fate">◍ ${escapeHtml(entry.fate)}</div>` : ""}
      <button class="del" type="button" aria-label="删除这条">删除记录</button>
    `;

    el.querySelector(".del").addEventListener("click", () => {
      if (!confirm("删掉这一条？删了就找不回来了。")) return;
      store.remove(entry.id);
      el.animate(
        [
          { opacity: 1, transform: "translateY(0)" },
          { opacity: 0, transform: "translateY(-8px) scale(.98)" },
        ],
        { duration: 260, easing: "ease-out", fill: "forwards" }
      ).onfinish = () => {
        el.remove();
        render();
      };
      toast("删掉了");
    });

    return el;
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]));
  }

  function render() {
    const list = store.all().sort((a, b) => b.ts - a.ts);

    if (summary) {
      const days = daysBetween(list);
      summary.textContent = list.length
        ? `在 ${days} 天里，留 ${list.length} 次心情。没有好坏，也不排名。`
        : "在 0 天里，留 0 次心情。没有好坏，也不排名。";
    }

    if (!list.length) {
      grid.innerHTML = "";
      grid.hidden = true;
      empty.hidden = false;
      return;
    }

    empty.hidden = true;
    grid.hidden = false;
    grid.innerHTML = "";
    const frag = document.createDocumentFragment();
    list.forEach((entry) => frag.appendChild(cardOf(entry)));
    grid.appendChild(frag);
  }

  /* 导出为 JSON 文件，方便写进论文附录 */
  const exportBtn = $("#exportBtn");
  if (exportBtn)
    exportBtn.addEventListener("click", () => {
      const list = store.all();
      if (!list.length) {
        toast("还没有可以导出的手记");
        return;
      }
      const blob = new Blob([JSON.stringify(list, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `amore-journal-${new Date()
        .toISOString()
        .slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("已导出 " + list.length + " 条");
    });

  const clearBtn = $("#clearBtn");
  if (clearBtn)
    clearBtn.addEventListener("click", () => {
      if (!store.all().length) {
        toast("本来就是空的");
        return;
      }
      if (!confirm("清空本机所有手记？这一步不可撤销。")) return;
      store.clear();
      render();
      toast("已经清空了");
    });

  render();
})();
