/* ============================================================
   AMORE · 房间粒子
   右侧「AMORE'S ROOM」里的小人不再只是一张图：
   它由几千颗粒子拼成，鼠标经过 / 按下时粒子被推开、分裂，
   手臂移开后它们会自己慢慢聚回原来的样子。
   电脑用鼠标悬停，手机 / 平板用手指按住划过（松手后聚回）；
   开启「减少动效」的用户保持静态立绘。
   ============================================================ */

(function () {
  "use strict";

  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  // 系统开启「减少动态效果」时不播放自动的聚拢 / 呼吸，但鼠标或手指主动碰出来的粒子仍然保留
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (typeof CanvasRenderingContext2D === "undefined") return;

  function createField(room) {
    const wrap = room.querySelector(".pose-wrap");
    if (!wrap) return;
    const poses = $$(".pose", wrap);
    if (!poses.length) return;

    const canvas = document.createElement("canvas");
    canvas.className = "pose-canvas";
    canvas.setAttribute("aria-hidden", "true");
    room.appendChild(canvas);

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      canvas.remove();
      return;
    }

    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    const HOVER_R = 115; // 鼠标推开粒子的半径（CSS 像素）
    const SPRING = 120; // 回位弹簧强度
    const DAMP = 5.2; // 阻尼
    const PUSH = 12000; // 鼠标停在窗口里时持续推开的力

    let particles = [];
    let buckets = [];
    let colors = [];
    let width = 0;
    let height = 0;
    let activePose = null;
    let raf = 0;
    let lastT = 0;
    let visible = false;
    let built = false;
    let emptyTries = 0;

    const pointer = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      inside: false,
      lastX: 0,
      lastY: 0,
      lastT: 0,
    };

    /* ---------- 采样：把当前姿态图变成粒子 ---------- */

    function buildPose(img, assemble) {
      if (!img || !img.complete || !img.naturalWidth) return;
      const roomR = room.getBoundingClientRect();
      const wrapR = wrap.getBoundingClientRect();
      const rw = Math.round(roomR.width);
      const rh = Math.round(roomR.height);
      const ww = wrapR.width;
      const wh = wrapR.height;
      if (rw < 20 || rh < 20 || ww < 10 || wh < 10) return;

      // 姿态图在 pose-wrap 里按 object-fit: contain + bottom center 摆放
      const ox = wrapR.left - roomR.left;
      const oy = wrapR.top - roomR.top;

      const SW = 270; // 采样宽度：越大粒子越密（190 → 270 约等于粒子数量翻倍）
      const SH = Math.max(1, Math.round((SW * wh) / ww));
      const off = document.createElement("canvas");
      off.width = SW;
      off.height = SH;
      const octx = off.getContext("2d", { willReadFrequently: true });
      if (!octx) return;

      const ar = img.naturalWidth / img.naturalHeight;
      const boxAr = ww / wh;
      let dw = SW;
      let dh = SH;
      let dx = 0;
      let dy = 0;
      if (ar > boxAr) {
        dh = SW / ar;
        dy = SH - dh;
      } else {
        dw = SH * ar;
        dx = (SW - dw) / 2;
      }
      octx.drawImage(img, dx, dy, dw, dh);

      let data;
      try {
        data = octx.getImageData(0, 0, SW, SH).data;
      } catch (e) {
        return;
      }

      const step = 2;
      const sx = ww / SW;
      const sy = wh / SH;
      const next = [];
      const colorMap = new Map();
      const nextColors = [];

      for (let y = 0; y < SH; y += step) {
        for (let x = 0; x < SW; x += step) {
          const i = (y * SW + x) * 4;
          if (data[i + 3] < 70) continue;
          let r = data[i];
          let g = data[i + 1];
          let b = data[i + 2];
          // 暗部提亮一点：深色外套在暗背景里也要能看见
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          if (lum < 80) {
            const k = 0.45 - (lum / 80) * 0.25;
            r = Math.round(r * (1 - k) + 214 * k);
            g = Math.round(g * (1 - k) + 196 * k);
            b = Math.round(b * (1 - k) + 168 * k);
          }
          // 3 位/通道量化成调色板，减少每帧 fillStyle 切换
          const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
          let ci = colorMap.get(key);
          if (ci === undefined) {
            ci = nextColors.length;
            colorMap.set(key, ci);
            nextColors.push(
              "rgb(" +
                ((r >> 5) * 32 + 16) +
                "," +
                ((g >> 5) * 32 + 16) +
                "," +
                ((b >> 5) * 32 + 16) +
                ")"
            );
          }

          // 位置带一点随机抖动：不要排成规整的点阵，看起来更像粉尘
          const hx = ox + (x + 0.5 + (Math.random() - 0.5) * 1.6) * sx;
          const hy = oy + (y + 0.5 + (Math.random() - 0.5) * 1.6) * sy;
          const p = {
            hx: hx,
            hy: hy,
            x: hx,
            y: hy,
            vx: 0,
            vy: 0,
            ci: ci,
            s: 0.9 + Math.random() * 1.5,
            r: 0.75 + Math.random() * 0.45, // 每颗粒子被推开的范围略不同，边缘更毛糙
          };
          if (assemble) {
            // 从四周散落的状态聚拢回来（像视频里粒子拼成画面）
            const ang = Math.random() * Math.PI * 2;
            const rad = (0.25 + Math.random() * 0.75) * Math.hypot(rw, rh) * 0.5;
            p.x = hx + Math.cos(ang) * rad;
            p.y = hy + Math.sin(ang) * rad * 0.85;
          }
          next.push(p);
        }
      }
      if (!next.length) {
        // 极少数浏览器（如部分 Safari）图片刚解析完时可能暂时画不出像素：稍后重试几次
        if (!built && emptyTries < 8) {
          emptyTries += 1;
          setTimeout(function () {
            if (activePose) buildPose(activePose, false);
          }, 200);
        }
        return;
      }
      emptyTries = 0;

      particles = next;
      colors = nextColors;
      buckets = colors.map(() => []);
      for (let i = 0; i < particles.length; i++) buckets[particles[i].ci].push(particles[i]);
      width = rw;
      height = rh;
      canvas.width = Math.round(rw * DPR);
      canvas.height = Math.round(rh * DPR);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      lastT = 0;

      if (!built) {
        built = true;
        room.classList.add("has-particles");
      }
      draw();
      if (visible) kick();
    }

    function draw() {
      if (!width) return;
      ctx.clearRect(0, 0, width, height);
      for (let b = 0; b < buckets.length; b++) {
        const list = buckets[b];
        if (!list.length) continue;
        ctx.fillStyle = colors[b];
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
        }
      }
    }

    /* ---------- 物理：弹簧回位 + 鼠标推开 ---------- */

    function frame(now) {
      raf = 0;
      if (!visible || !particles.length) return;
      const dt = lastT ? Math.min(0.04, (now - lastT) / 1000) : 0.016;
      lastT = now;

      const px = pointer.x;
      const py = pointer.y;
      const inside = pointer.inside;
      const pvx = pointer.vx;
      const pvy = pointer.vy;
      pointer.vx *= Math.exp(-11 * dt);
      pointer.vy *= Math.exp(-11 * dt);

      const damp = Math.exp(-DAMP * dt);
      const R = HOVER_R;
      let moving = false;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        let ax = (p.hx - p.x) * SPRING;
        let ay = (p.hy - p.y) * SPRING;

        if (inside) {
          const dx = p.x - px;
          const dy = p.y - py;
          const d2 = dx * dx + dy * dy;
          const rr = R * p.r;
          if (d2 < rr * rr) {
            const d = Math.sqrt(d2) || 1;
            const f = 1 - d / rr;
            const push = f * f * PUSH;
            const nx = dx / d;
            const ny = dy / d;
            // 径向推开 + 一点切向扰动，让粒子散得自然
            const swirl = p.hx * 0.013 + p.hy * 0.017 + (p.ci % 7) * 0.35;
            ax += nx * push - ny * push * 0.28 + Math.cos(swirl) * 420 * f;
            ay += ny * push + nx * push * 0.28 + Math.sin(swirl) * 420 * f;
            ax += pvx * f * 3.2;
            ay += pvy * f * 3.2;
          }
        }

        p.vx = (p.vx + ax * dt) * damp;
        p.vy = (p.vy + ay * dt) * damp;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        if (!moving) {
          if (
            Math.abs(p.x - p.hx) > 0.25 ||
            Math.abs(p.y - p.hy) > 0.25 ||
            Math.abs(p.vx) > 4 ||
            Math.abs(p.vy) > 4
          ) {
            moving = true;
          }
        }
      }

      draw();

      if (inside || moving || Math.abs(pointer.vx) > 1 || Math.abs(pointer.vy) > 1) {
        raf = requestAnimationFrame(frame);
      } else {
        lastT = 0;
      }
    }

    function kick() {
      if (!visible || raf || !particles.length) return;
      lastT = 0;
      raf = requestAnimationFrame(frame);
    }

    function burst(x, y) {
      const R = 170;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const dx = p.x - x;
        const dy = p.y - y;
        const d = Math.hypot(dx, dy);
        if (d > R) continue;
        const f = 1 - d / R;
        const ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.7;
        const k = f * f * (340 + Math.random() * 420);
        p.vx += Math.cos(ang) * k;
        p.vy += Math.sin(ang) * k;
      }
      kick();
    }

    /* ---------- 事件 ---------- */

    function setPointer(x, y) {
      const now = performance.now();
      if (pointer.inside) {
        const dt = Math.max(0.008, (now - pointer.lastT) / 1000);
        pointer.vx = (x - pointer.lastX) / dt;
        pointer.vy = (y - pointer.lastY) / dt;
      }
      pointer.x = x;
      pointer.y = y;
      pointer.lastX = x;
      pointer.lastY = y;
      pointer.lastT = now;
      pointer.inside = true;
      kick();
    }

    // 鼠标：移进来就是「在窗口里」；触摸：按住 / 划过才在窗口里
    room.addEventListener("pointermove", (e) => {
      const r = room.getBoundingClientRect();
      setPointer(e.clientX - r.left, e.clientY - r.top);
    });

    room.addEventListener("pointerdown", (e) => {
      const r = room.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      pointer.x = x;
      pointer.y = y;
      pointer.lastX = x;
      pointer.lastY = y;
      pointer.lastT = performance.now();
      pointer.inside = true;
      burst(x, y);
    });

    function release(e) {
      // 鼠标离开窗口（pointerleave）；或手指抬起 / 被页面滚动取消（touch）
      if (e.type === "pointerleave" || e.pointerType === "touch") {
        pointer.inside = false;
        pointer.vx = 0;
        pointer.vy = 0;
        kick();
      }
    }
    room.addEventListener("pointerleave", release);
    room.addEventListener("pointerup", release);
    room.addEventListener("pointercancel", release);

    /* ---------- 切换姿态时重建，并带聚拢动画 ---------- */

    function whenReady(img, assemble) {
      const wantAssemble = assemble && !reduceMotion;
      const build = () => {
        if (img === activePose) buildPose(img, wantAssemble);
      };
      // Safari 里 complete 为真不代表已解码完成，drawImage 可能画出空白；先 decode 再采样
      const decoded = () => {
        if (typeof img.decode === "function") {
          img.decode().then(build, build);
        } else {
          build();
        }
      };
      if (img.complete && img.naturalWidth) {
        decoded();
        return;
      }
      img.addEventListener("load", decoded, { once: true });
    }

    const mo = new MutationObserver(() => {
      const act = poses.find((p) => p.classList.contains("is-active"));
      if (!act || act === activePose) return;
      activePose = act;
      whenReady(act, true);
    });
    poses.forEach((p) => mo.observe(p, { attributes: true, attributeFilter: ["class"] }));

    /* ---------- 可见性：在视区里才跑动画 ---------- */

    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          visible = entries.some((e) => e.isIntersecting);
          if (visible) {
            if (!particles.length && activePose) whenReady(activePose, true);
            else kick();
          } else if (raf) {
            cancelAnimationFrame(raf);
            raf = 0;
            lastT = 0;
          }
        },
        { rootMargin: "80px" }
      );
      io.observe(room);
    } else {
      visible = true;
    }

    /* ---------- 尺寸变化：重新采样 ---------- */

    let rz = 0;
    if ("ResizeObserver" in window) {
      const ro = new ResizeObserver(() => {
        clearTimeout(rz);
        rz = setTimeout(() => {
          if (activePose) buildPose(activePose, false);
        }, 180);
      });
      ro.observe(room);
    }

    const initial = poses.find((p) => p.classList.contains("is-active")) || poses[0];
    if (initial) {
      activePose = initial;
      whenReady(initial, true);
    }
  }

  function init() {
    $$(".room").forEach(createField);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
