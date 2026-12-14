/* ============================================================
   AMORE — 交互逻辑
   全部为原生 JS，无第三方依赖，双击 index.html 即可运行。
   模块：滚动显现 / 情绪天气 / 事件标签 / 揉纸团 / 呼吸引导 / 声音 / 手记存储
   ============================================================ */

(function () {
  "use strict";

  /* ---------------- 基础工具 ---------------- */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function toast(msg) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("is-on");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("is-on"), 2400);
  }

  /* ---------------- 手记存储（本地） ---------------- */

  const STORE_KEY = "amore.journal.v1";

  const store = {
    all() {
      try {
        const raw = localStorage.getItem(STORE_KEY);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list : [];
      } catch (e) {
        return [];
      }
    },
    add(entry) {
      const list = store.all();
      list.unshift(entry);
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, 200)));
      } catch (e) {
        toast("本地存储已满，这条没有存下");
      }
      return entry;
    },
    remove(id) {
      const list = store.all().filter((x) => x.id !== id);
      localStorage.setItem(STORE_KEY, JSON.stringify(list));
    },
    clear() {
      localStorage.removeItem(STORE_KEY);
    },
  };

  window.AMORE = { store, toast };

  /* ---------------- 声音（WebAudio 合成，无外部音频文件） ---------------- */

  const sound = (function () {
    let ctx = null;
    let ambientGain = null;
    let on = false;

    function ensure() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
      }
      if (ctx.state === "suspended") ctx.resume();
      return ctx;
    }

    /** 棕噪声缓冲：比白噪声更接近风的质感 */
    function noiseBuffer(seconds = 4) {
      const len = ctx.sampleRate * seconds;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      }
      return buf;
    }

    function startAmbient() {
      if (!ensure() || ambientGain) return;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(6);
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 420;

      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 90;

      ambientGain = ctx.createGain();
      ambientGain.gain.value = 0;
      ambientGain.gain.linearRampToValueAtTime(0.05, ctx.currentTime + 2.5);

      src.connect(hp).connect(lp).connect(ambientGain).connect(ctx.destination);
      src.start();
      sound._src = src;
    }

    function stopAmbient() {
      if (!ambientGain) return;
      const g = ambientGain;
      g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.6);
      setTimeout(() => {
        try {
          sound._src.stop();
        } catch (e) {}
        g.disconnect();
        ambientGain = null;
      }, 700);
    }

    /** 揉纸：短促的宽频噪声爆发 */
    function crumple() {
      if (!on || !ensure()) return;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(0.3);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1800 + Math.random() * 1400;
      bp.Q.value = 0.8;
      const g = ctx.createGain();
      const t = ctx.currentTime;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      src.connect(bp).connect(g).connect(ctx.destination);
      src.start(t);
      src.stop(t + 0.3);
    }

    /** 轻提示音 */
    function chime(freq = 660, dur = 0.9) {
      if (!on || !ensure()) return;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t = ctx.currentTime;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }

    function toggle() {
      on = !on;
      if (on) {
        startAmbient();
        chime(520, 0.7);
      } else {
        stopAmbient();
      }
      return on;
    }

    return { toggle, chime, crumple, get on() { return on; } };
  })();

  /* ---------------- 滚动显现 ---------------- */

  function initReveal() {
    const items = $$(".reveal");
    if (!items.length) return;
    if (reduceMotion || !("IntersectionObserver" in window)) {
      items.forEach((el) => el.classList.add("is-in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add("is-in");
            io.unobserve(en.target);
          }
        });
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.12 }
    );
    items.forEach((el) => io.observe(el));
  }

  /* ---------------- 声音按钮 ---------------- */

  function initSoundToggle() {
    const btn = $("#soundToggle");
    const label = $("#soundLabel");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const state = sound.toggle();
      btn.dataset.on = String(state);
      btn.setAttribute("aria-pressed", String(state));
      if (label) label.textContent = state ? "声音已开" : "打开声音";
    });
  }

  /* ---------------- 情绪天气 ---------------- */

  const WEATHER = {
    rain: {
      label: "下雨",
      pose: "cry",
      code: "WEATHER / 01",
      line: "下雨了。那就把窗帘拉上，我陪你听一会儿雨。",
    },
    fog: {
      label: "起雾",
      pose: "anxious",
      code: "WEATHER / 02",
      line: "看不清也没关系。先站在这里，等雾散一点。",
    },
    wind: {
      label: "刮风",
      pose: "angry",
      code: "WEATHER / 03",
      line: "风很大。你晃来晃去，不是因为你不够稳。",
    },
    cloudy: {
      label: "阴天",
      pose: "depressed",
      code: "WEATHER / 04",
      line: "阴天最容易被说成「没什么」。它其实也挺累的。",
    },
    clear: {
      label: "放晴",
      pose: "happy",
      code: "WEATHER / 05",
      line: "今天有太阳。把你那一份也拿出去晒一晒。",
    },
    rainbow: {
      label: "彩虹",
      pose: "laugh",
      code: "WEATHER / 06",
      line: "雨停了，还留了一点颜色。这个颜色归你。",
    },
  };

  const state = {
    weather: null,
    tags: [],
    note: "",
    crumples: 0,
  };

  /** 切换某个房间里的姿态与台词 */
  function setRoom(root, poseName, line) {
    if (!root) return;
    const poses = $$(".pose", root);
    poses.forEach((img) => {
      img.classList.toggle("is-active", img.dataset.pose === poseName);
    });
    const speech = $(".speech span", root);
    if (speech && line) {
      speech.textContent = "";
      // 打字机效果：让"被回应"更具体
      let i = 0;
      clearInterval(speech._t);
      if (reduceMotion) {
        speech.textContent = line;
      } else {
        speech._t = setInterval(() => {
          speech.textContent = line.slice(0, ++i);
          if (i >= line.length) clearInterval(speech._t);
        }, 34);
      }
    }
  }

  function initWeather() {
    const list = $("#weatherList");
    if (!list) return;
    const room = $("#weatherRoom");
    const tag = $("#weatherTag");

    list.addEventListener("click", (e) => {
      const btn = e.target.closest(".weather-item");
      if (!btn) return;
      const key = btn.dataset.weather;
      const info = WEATHER[key];
      if (!info) return;

      $$(".weather-item", list).forEach((b) =>
        b.setAttribute("aria-pressed", String(b === btn))
      );

      state.weather = key;
      setRoom(room, info.pose, info.line);
      if (tag) tag.textContent = "心情暗号 · " + info.label;

      // 首屏的房间也跟着换，形成"同一间屋子"的连续性
      const hero = $("#heroRoom");
      setRoom(hero, info.pose, "你在看自己的天气。我在这儿。");
      const heroTag = $("#heroTag");
      if (heroTag) heroTag.textContent = "心情暗号 · " + info.label;

      sound.chime(520 + Math.random() * 120, 0.5);
    });
  }

  /* ---------------- 事件标签 ---------------- */

  function initTags() {
    const wrap = $("#tagList");
    if (!wrap) return;
    wrap.addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      const pressed = chip.getAttribute("aria-pressed") === "true";
      chip.setAttribute("aria-pressed", String(!pressed));
      const name = chip.textContent.trim();
      if (pressed) {
        state.tags = state.tags.filter((t) => t !== name);
      } else {
        state.tags.push(name);
        sound.chime(700, 0.3);
      }
    });
  }

  /* ---------------- 揉纸团 ---------------- */

  function initCrumple() {
    const stage = $("#crumpleStage");
    const sheet = $("#sheet");
    const sheetText = $("#sheetText");
    const counter = $("#counter");
    const dispose = $("#dispose");
    const status = $("#crumpleStatus");
    const modal = $("#noteModal");
    const modalInput = $("#modalInput");
    const modalMake = $("#modalMake");
    const openBtn = $("#openNote");
    const toCrumple = $("#toCrumple");
    const noteInput = $("#noteInput");

    const idle = $("#stageIdle");

    if (!stage || !sheet) return;

    let dragging = false;
    let moved = 0;
    let startX = 0;
    let startY = 0;
    let originX = 0;
    let originY = 0;
    let posX = 0;
    let posY = 0;
    let rot = 0;
    let scale = 1;

    function applyTransform() {
      sheet.style.transform = `translate(${posX}px, ${posY}px) rotate(${rot}deg) scale(${scale})`;
    }

    function resetPosition() {
      posX = posY = 0;
      rot = 0;
      scale = 1;
      sheet.style.clipPath = "";
      applyTransform();
    }

    function openModal(prefill) {
      if (modalInput && typeof prefill === "string") modalInput.value = prefill;
      modal.classList.add("is-open");
      setTimeout(() => modalInput && modalInput.focus(), 260);
    }

    function closeModal() {
      modal.classList.remove("is-open");
    }

    function makeSheet(text) {
      const value = (text || "").trim();
      sheetText.textContent = value || "一些说不出口的心事";
      state.note = value;
      state.crumples = 0;
      sheet.hidden = false;
      if (idle) idle.hidden = true;
      sheet.classList.remove("is-crumpled");
      resetPosition();
      updateCounter();
      dispose.classList.remove("is-on");
      stage.classList.remove("is-disposing");
      if (status) status.textContent = "纸已经在你手上了，拖一拖，按一按。";
      // 入场
      sheet.animate(
        [
          { opacity: 0, transform: "translateY(24px) rotate(-6deg) scale(0.9)" },
          { opacity: 1, transform: "translateY(0) rotate(0) scale(1)" },
        ],
        { duration: reduceMotion ? 1 : 620, easing: "cubic-bezier(.22,1,.36,1)" }
      );
      closeModal();
    }

    function updateCounter() {
      if (!counter) return;
      counter.innerHTML = `已经揉了 <b>${state.crumples}</b> 次 · 也可以选择停在这里`;
      stage.classList.toggle("is-disposing", state.crumples >= 2);
      if (state.crumples >= 2) {
        dispose.classList.add("is-on");
        if (status) status.textContent = "它已经不太像原来那张纸了。怎么处置？";
      }
    }

    /** 一次"揉"：形变 + 碎屑 + 声音 */
    function crumpleOnce() {
      state.crumples++;
      const n = state.crumples;

      scale = Math.max(0.58, 1 - n * 0.12);
      rot += (Math.random() - 0.5) * 26;
      posX += (Math.random() - 0.5) * 18;
      posY += (Math.random() - 0.5) * 14;

      // 随次数收紧的裁切，模拟被捏皱后的不规则轮廓
      const pts = [];
      const segs = 10;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const r = 44 + Math.random() * 12;
        pts.push(
          `${50 + Math.cos(a) * r}% ${50 + Math.sin(a) * r * 1.1}%`
        );
      }
      sheet.style.clipPath = `polygon(${pts.join(",")})`;
      sheet.classList.add("is-crumpled");
      applyTransform();

      sound.crumple();
      burst(8);

      updateCounter();
      if (state.crumples === 1) {
        setRoom($("#weatherRoom"), "anxious", "揉出来一点了。继续，或者停在这里都行。");
      }
      if (state.crumples === 3) {
        setRoom($("#weatherRoom"), "depressed", "它变轻了一点。你看，它现在只是一团纸。");
      }
    }

    /** 撕碎的纸屑粒子 */
    function burst(count) {
      if (reduceMotion) return;
      const rect = sheet.getBoundingClientRect();
      const sRect = stage.getBoundingClientRect();
      for (let i = 0; i < count; i++) {
        const p = document.createElement("i");
        const size = 3 + Math.random() * 6;
        p.style.cssText = `
          position:absolute;pointer-events:none;z-index:5;
          width:${size}px;height:${size}px;border-radius:1px;
          background:${Math.random() > 0.5 ? "#e2cba6" : "#cbb28a"};
          left:${rect.left - sRect.left + rect.width * 0.5}px;
          top:${rect.top - sRect.top + rect.height * 0.5}px;
          opacity:.9;`;
        stage.appendChild(p);
        const dx = (Math.random() - 0.5) * 190;
        const dy = (Math.random() - 0.5) * 170;
        p.animate(
          [
            { transform: "translate(0,0) rotate(0)", opacity: 0.95 },
            {
              transform: `translate(${dx}px,${dy}px) rotate(${
                (Math.random() - 0.5) * 540
              }deg)`,
              opacity: 0,
            },
          ],
          {
            duration: 520 + Math.random() * 420,
            easing: "cubic-bezier(.2,.7,.3,1)",
          }
        ).onfinish = () => p.remove();
      }
    }

    /* --- 拖拽与按压 --- */
    sheet.addEventListener("pointerdown", (e) => {
      if (sheet.hidden) return;
      dragging = true;
      moved = 0;
      startX = e.clientX;
      startY = e.clientY;
      originX = posX;
      originY = posY;
      sheet.style.cursor = "grabbing";
      sheet.setPointerCapture(e.pointerId);
    });

    sheet.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      moved = Math.max(moved, Math.hypot(dx, dy));
      posX = originX + dx;
      posY = originY + dy;
      applyTransform();
    });

    sheet.addEventListener("pointerup", (e) => {
      if (!dragging) return;
      dragging = false;
      sheet.style.cursor = "grab";
      try {
        sheet.releasePointerCapture(e.pointerId);
      } catch (err) {}
      // 位移很小视为"按一下"
      if (moved < 8) {
        crumpleOnce();
      } else {
        // 甩出去太远就轻轻拉回来，避免丢出舞台
        const max = 160;
        posX = Math.max(-max, Math.min(max, posX));
        posY = Math.max(-max, Math.min(max, posY));
        applyTransform();
        sound.crumple();
      }
    });

    sheet.addEventListener("pointercancel", () => {
      dragging = false;
      sheet.style.cursor = "grab";
    });

    /* --- 处置 --- */
    const FATES = {
      give: { label: "交给了 Amore", line: "我替你拿着。它不会压到你身上。" },
      fly: { label: "让它轻轻飞走", line: "飞走的时候，它就不再是你的重量了。" },
      bury: { label: "埋进了花盆", line: "埋下去的东西，会以别的样子长出来。" },
      keep: { label: "决定暂时放下", line: "放下的意思是：现在不用解决了。" },
    };

    function animateFate(fate) {
      const stageRect = stage.getBoundingClientRect();
      const sRect = sheet.getBoundingClientRect();
      const cx = sRect.left - stageRect.left + sRect.width / 2;
      const cy = sRect.top - stageRect.top + sRect.height / 2;

      let frames;
      if (fate === "give") {
        frames = [
          { transform: sheet.style.transform, opacity: 1, offset: 0 },
          {
            transform: `translate(${-stageRect.width * 0.34}px, ${
              -stageRect.height * 0.2
            }px) rotate(-140deg) scale(.28)`,
            opacity: 0.1,
            offset: 1,
          },
        ];
      } else if (fate === "fly") {
        frames = [
          { transform: sheet.style.transform, opacity: 1, offset: 0 },
          {
            transform: `translate(${(Math.random() - 0.5) * 120}px, ${
              -stageRect.height * 0.62
            }px) rotate(90deg) scale(.42)`,
            opacity: 0,
            offset: 1,
          },
        ];
      } else if (fate === "bury") {
        frames = [
          { transform: sheet.style.transform, opacity: 1, offset: 0 },
          {
            transform: `translate(0, ${stageRect.height * 0.42}px) rotate(24deg) scale(.16)`,
            opacity: 0,
            offset: 1,
          },
        ];
      } else {
        frames = [
          { transform: sheet.style.transform, opacity: 1, offset: 0 },
          {
            transform: `translate(${stageRect.width * 0.34}px, ${
              stageRect.height * 0.3
            }px) rotate(18deg) scale(.24)`,
            opacity: 0,
            offset: 1,
          },
        ];
      }

      const anim = sheet.animate(frames, {
        duration: reduceMotion ? 1 : 900,
        easing: "cubic-bezier(.4,0,.2,1)",
        fill: "forwards",
      });

      // 飞走时补一点上升的气流粒子
      if (fate === "fly" || fate === "give") {
        for (let i = 0; i < 5; i++) {
          const p = document.createElement("i");
          p.style.cssText = `position:absolute;left:${cx}px;top:${cy}px;width:4px;height:4px;border-radius:50%;background:rgba(201,242,75,.8);pointer-events:none;z-index:6`;
          stage.appendChild(p);
          p.animate(
            [
              { transform: "translate(0,0) scale(1)", opacity: 0.9 },
              {
                transform: `translate(${(Math.random() - 0.5) * 90}px, ${
                  -120 - Math.random() * 90
                }px) scale(.2)`,
                opacity: 0,
              },
            ],
            { duration: 900 + Math.random() * 500, easing: "ease-out" }
          ).onfinish = () => p.remove();
        }
      }

      sound.chime(fate === "fly" ? 880 : 620, 1.1);

      return new Promise((res) => {
        anim.onfinish = () => {
          sheet.hidden = true;
          if (idle) idle.hidden = false;
          sheet.style.transform = "";
          sheet.style.clipPath = "";
          sheet.getAnimations().forEach((a) => a.cancel());
          res();
        };
      });
    }

    dispose.addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-fate]");
      if (!btn || sheet.hidden) return;
      const fate = btn.dataset.fate;
      const info = FATES[fate];
      if (!info) return;

      dispose.classList.remove("is-on");
      setRoom($("#weatherRoom"), "happy", info.line);
      await animateFate(fate);

      store.add({
        id: "a" + Date.now().toString(36),
        ts: Date.now(),
        weather: state.weather,
        weatherLabel: state.weather ? WEATHER[state.weather].label : "未命名",
        tags: state.tags.slice(),
        note: state.note,
        fate: info.label,
      });

      toast("已经" + info.label + "。也可以去手记看看");
      if (status) status.textContent = "这张纸处理完了。可以再写一张，也可以去做点别的。";
      state.crumples = 0;
      state.note = "";
      if (counter) counter.innerHTML = "已经揉了 <b>0</b> 次 · 也可以选择停在这里";
    });

    /* --- 入口按钮 --- */
    if (idle) idle.addEventListener("click", () => openModal(""));
    if (openBtn) openBtn.addEventListener("click", () => openModal(""));
    if (toCrumple)
      toCrumple.addEventListener("click", () => {
        openModal(noteInput ? noteInput.value : "");
      });
    if (modalMake)
      modalMake.addEventListener("click", () => {
        makeSheet(modalInput ? modalInput.value : "");
      });
    const modalClose = $("#modalClose");
    if (modalClose) modalClose.addEventListener("click", closeModal);
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && modal.classList.contains("is-open")) closeModal();
      });
    }
  }

  /* ---------------- 呼吸引导（4 - 4 - 6） ---------------- */

  function initBreath() {
    const stageEl = $("#breathStage");
    const core = $("#breathCore");
    const note = $("#breathNote");
    const toggleBtn = $("#breathToggle");
    const stopBtn = $("#breathStop");
    if (!stageEl || !core) return;

    const rings = $$(".breath-ring", stageEl);
    const PHASES = [
      { key: "in", label: "慢慢吸气", ms: 4000, note: "吸气 · 让圆圈变大" },
      { key: "hold", label: "停一小会儿", ms: 4000, note: "停住 · 什么都不用做" },
      { key: "out", label: "慢慢呼气", ms: 6000, note: "呼气 · 让它慢慢松开" },
    ];

    let running = false;
    let phase = 0;
    let startedAt = 0;
    let timer = null;
    let ticker = null;

    function scaleFor(k, progress) {
      if (k === "in") return 0.62 + 0.38 * progress;
      if (k === "hold") return 1;
      return 1 - 0.38 * progress;
    }

    function applyScale(v) {
      core.style.transform = `scale(${0.72 + v * 0.28})`;
      rings.forEach((r, i) => {
        r.style.transform = `scale(${v * (1 - i * 0.14)})`;
        r.style.opacity = 0.35 + v * 0.5;
      });
    }

    function step() {
      if (!running) return;
      const p = PHASES[phase];
      startedAt = performance.now();
      core.textContent = p.label;
      if (note) note.textContent = p.note;
      rings.forEach((r) => (r.style.transitionDuration = "0s"));

      let raf = null;
      const tick = (now) => {
        if (!running) return;
        const t = Math.min(1, (now - startedAt) / p.ms);
        applyScale(scaleFor(p.key, t));
        if (t < 1) raf = requestAnimationFrame(tick);
        else {
          phase = (phase + 1) % PHASES.length;
          timer = setTimeout(() => {
            if (running) step();
          }, 120);
        }
      };
      raf = requestAnimationFrame(tick);
      step._raf = raf;
    }

    function start() {
      running = true;
      phase = 0;
      stageEl.classList.add("is-running");
      if (toggleBtn) toggleBtn.textContent = "暂停";
      const t0 = Date.now();
      ticker = setInterval(() => {
        const s = Math.round((Date.now() - t0) / 1000);
        if (note) note.textContent = `Amore 陪着你 · ${s} 秒`;
      }, 1000);
      step();
    }

    function stop() {
      running = false;
      stageEl.classList.remove("is-running");
      clearTimeout(timer);
      clearInterval(ticker);
      if (step._raf) cancelAnimationFrame(step._raf);
      core.textContent = "慢慢吸气";
      applyScale(0.62);
      if (note) note.textContent = "停在这里也很好";
      if (toggleBtn) toggleBtn.textContent = "再来一次";
      sound.chime(480, 1.2);
    }

    if (toggleBtn)
      toggleBtn.addEventListener("click", () => {
        if (running) {
          stop();
        } else {
          start();
        }
      });
    if (stopBtn) stopBtn.addEventListener("click", stop);

    // 离开视区自动停下，避免后台空转
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((en) => {
            if (!en.isIntersecting && running) stop();
          });
        },
        { threshold: 0.1 }
      );
      io.observe(stageEl);
    }
  }

  /* ---------------- 启动 ---------------- */

  document.addEventListener("DOMContentLoaded", () => {
    initReveal();
    initSoundToggle();
    initWeather();
    initTags();
    initCrumple();
    initBreath();
  });
})();
