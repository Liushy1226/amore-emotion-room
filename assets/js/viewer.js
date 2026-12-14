/* ============================================================
   AMORE — 画廊灯箱与筛选
   给带 data-group 的 .shot 图片提供点击放大、左右切换、键盘关闭
   ============================================================ */

(function () {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const overlay = document.createElement("div");
  overlay.className = "lightbox";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "查看大图");
  overlay.innerHTML = `
    <button class="lb-close" type="button" aria-label="关闭">✕</button>
    <button class="lb-nav lb-prev" type="button" aria-label="上一张">‹</button>
    <button class="lb-nav lb-next" type="button" aria-label="下一张">›</button>
    <figure class="lb-card">
      <img alt="">
      <figcaption><b></b><span></span></figcaption>
    </figure>`;
  document.body.appendChild(overlay);

  const imgEl = $("img", overlay);
  const titleEl = $("b", overlay);
  const descEl = $("span", overlay);
  let group = [];
  let index = 0;

  function show(i) {
    index = (i + group.length) % group.length;
    const item = group[index];
    const img = $("img", item);
    imgEl.src = img.dataset.full || img.getAttribute("src");
    imgEl.alt = img.alt || "";
    titleEl.textContent = item.dataset.title || img.alt || "";
    descEl.textContent = item.dataset.desc || "";
    overlay.classList.toggle("is-single", group.length < 2);
  }

  function open(item) {
    const g = item.dataset.group || "all";
    group = $$(`.shot[data-group="${g}"]`).filter(
      (el) => !el.closest("[hidden]")
    );
    show(group.indexOf(item));
    overlay.classList.add("is-open");
    document.body.style.overflow = "hidden";
    $(".lb-close", overlay).focus();
  }

  function close() {
    overlay.classList.remove("is-open");
    document.body.style.overflow = "";
  }

  document.addEventListener("click", (e) => {
    const item = e.target.closest(".shot");
    if (!item) return;
    e.preventDefault();
    open(item);
  });

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  $(".lb-close", overlay).addEventListener("click", close);
  $(".lb-prev", overlay).addEventListener("click", () => show(index - 1));
  $(".lb-next", overlay).addEventListener("click", () => show(index + 1));

  document.addEventListener("keydown", (e) => {
    if (!overlay.classList.contains("is-open")) return;
    if (e.key === "Escape") close();
    if (e.key === "ArrowLeft") show(index - 1);
    if (e.key === "ArrowRight") show(index + 1);
  });

  /* ---------- 画廊筛选 ---------- */
  const tabs = $$(".filter-tab");
  if (tabs.length) {
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const key = tab.dataset.filter;
        tabs.forEach((t) =>
          t.setAttribute("aria-pressed", String(t === tab))
        );
        $$(".shot").forEach((el) => {
          const ok = key === "all" || (el.dataset.cats || "").split(" ").includes(key);
          el.hidden = !ok;
        });
        const groups = $$(".gallery-block");
        groups.forEach((g) => {
          g.hidden = !$$(".shot:not([hidden])", g).length;
        });
      });
    });
  }
})();
