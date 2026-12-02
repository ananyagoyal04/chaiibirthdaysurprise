(() => {
  "use strict";

  const starsCanvas = document.getElementById("stars-canvas");
  const sCtx = starsCanvas.getContext("2d");
  const sphereCanvas = document.getElementById("sphere-canvas");
  const spCtx = sphereCanvas.getContext("2d");
  const fxCanvas = document.getElementById("fx-canvas");
  const fxCtx = fxCanvas.getContext("2d");

  const startScreen = document.getElementById("start-screen");
  const startBtn = document.getElementById("start-btn");
  const muteBtn = document.getElementById("mute-btn");
  const iconSound = document.getElementById("icon-sound");
  const iconMuted = document.getElementById("icon-muted");
  const bgm = document.getElementById("bgm");
  const titleEl = document.getElementById("birthday-title");

  const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = reducedQuery.matches;
  reducedQuery.addEventListener("change", (e) => {
    reducedMotion = e.matches;
  });

  // Photo metadata & shifted timeline config
  const PHOTO_CONFIG = {
    centre: {
      el: document.querySelector('[data-role="centre"]'),
      aspect: 732 / 1371,
      baseTilt: 0,
      start: 8.0,
      dur: 3.0,
      fromX: 0,
      fromY: 0,
      parallax: 6,
      floatAmpX: 2.5,
      floatAmpY: 4.5,
      floatFreqX: 0.42,
      floatFreqY: 0.55,
      tiltAmp: 0.35,
      phase: 0.2,
      ease: (u) => 1 - Math.pow(1 - u, 3),
    },
    tl: {
      el: document.querySelector('[data-role="tl"]'),
      aspect: 960 / 1280,
      baseTilt: -4.5,
      start: 11.5,
      dur: 1.5,
      fromX: -90,
      fromY: -70,
      parallax: 16,
      floatAmpX: 4.5,
      floatAmpY: 5.5,
      floatFreqX: 0.48,
      floatFreqY: 0.62,
      tiltAmp: 0.85,
      phase: 1.1,
      ease: (u) => {
        const c1 = 1.15;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
      },
    },
    tr: {
      el: document.querySelector('[data-role="tr"]'),
      aspect: 720 / 1280,
      baseTilt: 4.2,
      start: 13.5,
      dur: 1.5,
      fromX: 90,
      fromY: -70,
      parallax: 17,
      floatAmpX: 5.0,
      floatAmpY: 4.8,
      floatFreqX: 0.53,
      floatFreqY: 0.44,
      tiltAmp: 0.9,
      phase: 2.4,
      ease: (u) => {
        const c1 = 1.35;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
      },
    },
    bl: {
      el: document.querySelector('[data-role="bl"]'),
      aspect: 1086 / 1448,
      baseTilt: 3.6,
      start: 15.5,
      dur: 1.5,
      fromX: -90,
      fromY: 70,
      parallax: 15,
      floatAmpX: 4.2,
      floatAmpY: 5.2,
      floatFreqX: 0.39,
      floatFreqY: 0.58,
      tiltAmp: 0.75,
      phase: 3.7,
      ease: (u) => {
        const s = 1 - Math.pow(1 - u, 3);
        return s + Math.sin(u * Math.PI) * 0.045;
      },
    },
    br: {
      el: document.querySelector('[data-role="br"]'),
      aspect: 954 / 1599,
      baseTilt: -5.0,
      start: 17.5,
      dur: 1.5,
      fromX: 90,
      fromY: 70,
      parallax: 18,
      floatAmpX: 4.8,
      floatAmpY: 4.4,
      floatFreqX: 0.51,
      floatFreqY: 0.47,
      tiltAmp: 0.95,
      phase: 4.9,
      ease: (u) => {
        const c1 = 1.25;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
      },
    },
  };

  for (const cfg of Object.values(PHOTO_CONFIG)) {
    const img = cfg.el.querySelector("img");
    if (img.complete && img.naturalWidth > 0) {
      cfg.aspect = img.naturalWidth / img.naturalHeight;
    } else {
      img.addEventListener("load", () => {
        if (img.naturalWidth > 0) {
          cfg.aspect = img.naturalWidth / img.naturalHeight;
          layoutPhotos();
        }
      });
    }
  }

  // ---------- State ----------
  let W = window.innerWidth;
  let H = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let started = false;
  let startTime = 0;
  let lastFrameMs = 0;
  let avgDt = 1 / 60;
  let lastThrottleMs = 0;

  const pointer = { nx: 0, ny: 0, sx: 0, sy: 0 };

  // ---------- Particle Sphere (Typed Arrays) ----------
  const isMobile = window.innerWidth < 768 || window.matchMedia("(pointer: coarse)").matches;
  const SPHERE_MAX = isMobile ? 3500 : 7000;
  let sphereCount = SPHERE_MAX;

  const spSx = new Float32Array(SPHERE_MAX);
  const spSy = new Float32Array(SPHERE_MAX);
  const spSz = new Float32Array(SPHERE_MAX);
  const spStartX = new Float32Array(SPHERE_MAX);
  const spStartY = new Float32Array(SPHERE_MAX);
  const spDriftVx = new Float32Array(SPHERE_MAX);
  const spDriftVy = new Float32Array(SPHERE_MAX);
  const spSize = new Float32Array(SPHERE_MAX);
  const spPhase = new Float32Array(SPHERE_MAX);
  const spStagger = new Float32Array(SPHERE_MAX);
  const spColorIdx = new Uint8Array(SPHERE_MAX);
  const spKeepDust = new Uint8Array(SPHERE_MAX);

  // Build Fibonacci sphere + random scatter + dissolve vectors
  {
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const idxOrder = new Uint32Array(SPHERE_MAX);
    for (let i = 0; i < SPHERE_MAX; i++) idxOrder[i] = i;
    for (let i = SPHERE_MAX - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const tmp = idxOrder[i];
      idxOrder[i] = idxOrder[j];
      idxOrder[j] = tmp;
    }

    for (let i = 0; i < SPHERE_MAX; i++) {
      const k = idxOrder[i];
      const y = 1 - (2 * (k + 0.5)) / SPHERE_MAX;
      const rr = Math.sqrt(Math.max(0, 1 - y * y));
      const phi = k * goldenAngle;

      const sx = Math.cos(phi) * rr;
      const sz = Math.sin(phi) * rr;
      spSx[i] = sx;
      spSy[i] = y;
      spSz[i] = sz;

      spStartX[i] = Math.random();
      spStartY[i] = Math.random();

      const outAng = Math.atan2(y, sx) + (Math.random() - 0.5) * 0.9;
      const spd = 45 + Math.random() * 115;
      spDriftVx[i] = Math.cos(outAng) * spd;
      spDriftVy[i] = Math.sin(outAng) * spd - (28 + Math.random() * 52);

      spSize[i] = 0.8 + Math.random() * 1.4; // 0.8 .. 2.2 px
      spPhase[i] = Math.random() * Math.PI * 2;
      spStagger[i] = Math.random();
      spColorIdx[i] = i % 3;
      spKeepDust[i] = i < 75 ? 1 : 0; // a few persist as gentle star dust
    }
  }

  // Pre-rendered soft glow sprites (white, pale gold #ffd98a, soft rose #ffb3c7)
  const SPHERE_COLORS = [
    [255, 255, 255],
    [255, 217, 138],
    [255, 179, 199],
  ];
  const glowSprites = SPHERE_COLORS.map(([r, g, b]) => {
    const c = document.createElement("canvas");
    c.width = 24;
    c.height = 24;
    const gctx = c.getContext("2d");
    const grad = gctx.createRadialGradient(12, 12, 0, 12, 12, 12);
    grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
    grad.addColorStop(0.32, `rgba(${r},${g},${b},0.75)`);
    grad.addColorStop(0.7, `rgba(${r},${g},${b},0.18)`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, 24, 24);
    return c;
  });

  // ---------- Stars, Dust, Shooting Stars ----------
  const STAR_PALETTE = [
    [255, 255, 255],
    [255, 232, 178],
    [255, 209, 224],
  ];
  const MAX_STARS = 150;
  let starLimit = MAX_STARS;
  const stars = Array.from({ length: MAX_STARS }, (_, i) => {
    const sparkle = i < 20;
    const color = STAR_PALETTE[i % STAR_PALETTE.length];
    return {
      x: Math.random(),
      y: Math.random(),
      r: sparkle ? 1.8 + Math.random() * 1.4 : 0.6 + Math.random() * 1.3,
      sparkle,
      color,
      phase: Math.random() * Math.PI * 2,
      speed: 0.8 + Math.random() * 2.2,
      baseAlpha: sparkle ? 0.55 + Math.random() * 0.4 : 0.25 + Math.random() * 0.55,
    };
  });

  const dust = Array.from({ length: 28 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 0.7 + Math.random() * 1.1,
    speed: 0.012 + Math.random() * 0.02,
    drift: (Math.random() - 0.5) * 0.01,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.14 + Math.random() * 0.22,
  }));

  let shootingStar = null;
  let nextShootTime = 6 + Math.random() * 4;

  // Sparkles trailing the handwriting reveal (19.5..23.5s)
  const trailSparkles = [];
  let lastTrailEmit = 0;
  let prevRevealTip = null;

  // ---------- Layout ----------
  function layoutPhotos() {
    const narrow = W < 768 || W <= H;
    const cCfg = PHOTO_CONFIG.centre;

    const ch = narrow ? Math.min(H * 0.6, (W * 0.66) / cCfg.aspect) : H * 0.72;
    const cw = ch * cCfg.aspect;
    const cLeft = (W - cw) * 0.5;
    const cTop = narrow ? H * 0.23 : H * 0.2;

    cCfg.w = cw;
    cCfg.h = ch;
    cCfg.x = cLeft;
    cCfg.y = cTop;

    const marginX = Math.max(12, Math.min(54, W * 0.032));
    const marginBot = Math.max(12, H * 0.035);
    const topBandClear = narrow ? H * 0.2 : H * 0.182;

    const sizeRatios = narrow
      ? { tl: 0.24, tr: 0.27, bl: 0.26, br: 0.23 }
      : { tl: 0.38, tr: 0.44, bl: 0.42, br: 0.36 };

    for (const key of ["tl", "tr", "bl", "br"]) {
      const cfg = PHOTO_CONFIG[key];
      let h = H * sizeRatios[key];
      let w = h * cfg.aspect;
      if (narrow && w > W * 0.36) {
        w = W * 0.36;
        h = w / cfg.aspect;
      }
      cfg.w = w;
      cfg.h = h;
    }

    const overlap = Math.min(cw * 0.15, narrow ? 18 : 52);
    const faceSafeLeft = cLeft + cw * 0.22;
    const faceSafeRight = cLeft + cw * 0.78;

    const tl = PHOTO_CONFIG.tl;
    tl.x = Math.max(marginX, Math.min(faceSafeLeft - tl.w, cLeft - tl.w + overlap));
    tl.y = topBandClear;

    const tr = PHOTO_CONFIG.tr;
    tr.x = Math.min(W - marginX - tr.w, Math.max(faceSafeRight, cLeft + cw - overlap));
    tr.y = topBandClear;

    const bl = PHOTO_CONFIG.bl;
    bl.x = Math.max(marginX, Math.min(faceSafeLeft - bl.w + 16, cLeft - bl.w + overlap));
    bl.y = Math.max(tl.y + tl.h * 0.65, H - marginBot - bl.h);

    const br = PHOTO_CONFIG.br;
    br.x = Math.min(W - marginX - br.w, Math.max(faceSafeRight - 16, cLeft + cw - overlap));
    br.y = Math.max(tr.y + tr.h * 0.65, H - marginBot - br.h);

    for (const cfg of Object.values(PHOTO_CONFIG)) {
      cfg.el.style.width = `${cfg.w.toFixed(1)}px`;
      cfg.el.style.height = `${cfg.h.toFixed(1)}px`;
    }
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    for (const c of [starsCanvas, sphereCanvas, fxCanvas]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    spCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    layoutPhotos();
  }

  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 70);
  });

  // ---------- Pointer Parallax ----------
  function setPointer(clientX, clientY) {
    pointer.nx = (clientX / Math.max(1, W) - 0.5) * 2;
    pointer.ny = (clientY / Math.max(1, H) - 0.5) * 2;
  }
  window.addEventListener("pointermove", (e) => setPointer(e.clientX, e.clientY));
  window.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches[0]) setPointer(e.touches[0].clientX, e.touches[0].clientY);
    },
    { passive: true }
  );
  window.addEventListener("pointerleave", () => {
    pointer.nx = 0;
    pointer.ny = 0;
  });

  // ---------- Start & Audio ----------
  function startExperience() {
    if (started) return;
    started = true;
    startTime = performance.now();
    lastFrameMs = startTime;

    bgm.volume = 0;
    bgm.currentTime = 0;
    bgm.play().catch(() => {});

    startScreen.classList.add("hidden");
    setTimeout(() => {
      startScreen.hidden = true;
    }, 620);
    muteBtn.hidden = false;

    if (reducedMotion) {
      applyReducedFinalState();
    }
  }

  startBtn.addEventListener("click", startExperience);

  muteBtn.addEventListener("click", () => {
    bgm.muted = !bgm.muted;
    muteBtn.setAttribute("aria-pressed", String(bgm.muted));
    muteBtn.setAttribute("aria-label", bgm.muted ? "Unmute music" : "Mute music");
    iconSound.hidden = bgm.muted;
    iconMuted.hidden = !bgm.muted;
  });

  function applyReducedFinalState() {
    spCtx.clearRect(0, 0, W, H);
    for (const cfg of Object.values(PHOTO_CONFIG)) {
      cfg.el.style.opacity = "1";
      cfg.el.style.filter = "blur(0px)";
      cfg.el.style.transform = `translate3d(${cfg.x.toFixed(1)}px, ${cfg.y.toFixed(1)}px, 0) rotate(${cfg.baseTilt}deg) scale(1)`;
    }
    titleEl.style.opacity = "1";
    titleEl.style.filter = "";
    titleEl.style.webkitMaskImage = "none";
    titleEl.style.maskImage = "none";
  }

  // ---------- Drawing Helpers ----------
  function drawFourPointStar(ctx, x, y, r, alpha, color) {
    const [cr, cg, cb] = color;
    ctx.save();
    ctx.translate(x, y);

    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 4.5);
    glow.addColorStop(0, `rgba(${cr},${cg},${cb},${alpha * 0.7})`);
    glow.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, r * 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(${cr},${cg},${cb},${alpha})`;
    const len = r * 3.1;
    const w = r * 0.42;
    ctx.beginPath();
    ctx.moveTo(0, -len);
    ctx.quadraticCurveTo(w * 0.35, -w * 0.35, len, 0);
    ctx.quadraticCurveTo(w * 0.35, w * 0.35, 0, len);
    ctx.quadraticCurveTo(-w * 0.35, w * 0.35, -len, 0);
    ctx.quadraticCurveTo(-w * 0.35, -w * 0.35, 0, -len);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawStarsLayer(t, dt) {
    sCtx.clearRect(0, 0, W, H);
    const fadeIn = reducedMotion ? 1 : Math.min(1, t / 2.5);
    if (fadeIn <= 0) return;

    for (let i = 0; i < starLimit; i++) {
      const s = stars[i];
      const twinkle = reducedMotion
        ? 1
        : 0.45 + 0.55 * Math.sin(t * s.speed + s.phase);
      const alpha = s.baseAlpha * twinkle * fadeIn;
      const sx = s.x * W + pointer.sx * (s.sparkle ? 0.35 : 0.15);
      const sy = s.y * H + pointer.sy * (s.sparkle ? 0.35 : 0.15);

      if (s.sparkle) {
        drawFourPointStar(sCtx, sx, sy, s.r, alpha, s.color);
      } else {
        const [cr, cg, cb] = s.color;
        sCtx.fillStyle = `rgba(${cr},${cg},${cb},${alpha})`;
        sCtx.beginPath();
        sCtx.arc(sx, sy, s.r, 0, Math.PI * 2);
        sCtx.fill();
      }
    }

    if (reducedMotion) return;

    for (const d of dust) {
      const dy = ((d.y - t * d.speed) % 1 + 1) % 1;
      const dx = ((d.x + Math.sin(t * 0.4 + d.phase) * 0.008 + t * d.drift) % 1 + 1) % 1;
      const a = d.alpha * (0.6 + 0.4 * Math.sin(t * 1.4 + d.phase)) * fadeIn;
      sCtx.fillStyle = `rgba(255, 232, 204, ${a})`;
      sCtx.beginPath();
      sCtx.arc(dx * W, dy * H, d.r, 0, Math.PI * 2);
      sCtx.fill();
    }

    if (t >= nextShootTime && !shootingStar) {
      shootingStar = {
        x: W * (0.15 + Math.random() * 0.65),
        y: H * (0.04 + Math.random() * 0.28),
        vx: (Math.random() > 0.3 ? 1 : -1) * (460 + Math.random() * 240),
        vy: 190 + Math.random() * 140,
        age: 0,
        life: 0.85 + Math.random() * 0.3,
      };
      nextShootTime = t + 6 + Math.random() * 4;
    }

    if (shootingStar) {
      shootingStar.age += dt;
      const p = shootingStar.age / shootingStar.life;
      if (p >= 1) {
        shootingStar = null;
      } else {
        const x = shootingStar.x + shootingStar.vx * shootingStar.age;
        const y = shootingStar.y + shootingStar.vy * shootingStar.age;
        const tailLen = 95;
        const mag = Math.hypot(shootingStar.vx, shootingStar.vy);
        const tx = x - (shootingStar.vx / mag) * tailLen;
        const ty = y - (shootingStar.vy / mag) * tailLen;
        const alpha = Math.sin(p * Math.PI) * 0.85;

        const grad = sCtx.createLinearGradient(tx, ty, x, y);
        grad.addColorStop(0, "rgba(255, 240, 210, 0)");
        grad.addColorStop(0.7, `rgba(255, 224, 175, ${alpha * 0.5})`);
        grad.addColorStop(1, `rgba(255, 255, 255, ${alpha})`);

        sCtx.strokeStyle = grad;
        sCtx.lineWidth = 1.8;
        sCtx.lineCap = "round";
        sCtx.beginPath();
        sCtx.moveTo(tx, ty);
        sCtx.lineTo(x, y);
        sCtx.stroke();
      }
    }
  }

  function drawSphereIntro(t) {
    spCtx.clearRect(0, 0, W, H);
    if (reducedMotion) return;

    const cx = W * 0.5;
    const cy = H * 0.5;
    const baseR = Math.min(W, H) * 0.28;
    const R = baseR * (1 + 0.02 * Math.sin(t * 1.35)); // +/-2% breathing
    const focal = R * 2.8;

    const rotY = t * ((Math.PI * 2) / 20); // ~1 turn per 20s
    const cyRot = Math.cos(rotY);
    const syRot = Math.sin(rotY);
    const tiltX = 0.22;
    const cxTilt = Math.cos(tiltX);
    const sxTilt = Math.sin(tiltX);

    const assembleT = Math.min(1, t / 2.5);
    const assembleE = 1 - Math.pow(1 - assembleT, 3);
    const assembleFade = Math.min(1, t / 0.45);

    spCtx.save();
    spCtx.globalCompositeOperation = "lighter";

    // Soft pulsing centre glow during hold (2.5..6s), fading cleanly before 10s
    if (t >= 1.5 && t < 10.0) {
      const glowIn = Math.min(1, Math.max(0, (t - 1.5) / 1.2));
      const glowOut = t > 6.0 ? Math.max(0, 1 - (t - 6.0) / 3.5) : 1;
      const pulse = 0.72 + 0.28 * Math.sin((t - 2.5) * 2.1);
      const ga = glowIn * glowOut * pulse * 0.28;
      if (ga > 0.005) {
        const gR = R * 0.85;
        const grad = spCtx.createRadialGradient(cx, cy, 0, cx, cy, gR);
        grad.addColorStop(0, `rgba(255, 225, 165, ${ga})`);
        grad.addColorStop(0.45, `rgba(255, 179, 199, ${ga * 0.52})`);
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        spCtx.fillStyle = grad;
        spCtx.beginPath();
        spCtx.arc(cx, cy, gR, 0, Math.PI * 2);
        spCtx.fill();
      }
    }

    const fullyDissolved = t >= 10.0;
    const limit = fullyDissolved ? Math.min(75, sphereCount) : sphereCount;

    for (let i = 0; i < limit; i++) {
      const keepDust = spKeepDust[i] === 1;
      const sx0 = spSx[i];
      const sy0 = spSy[i];
      const sz0 = spSz[i];

      // 3D rotation around Y, slight X tilt
      const rx = sx0 * cyRot + sz0 * syRot;
      const rz1 = -sx0 * syRot + sz0 * cyRot;
      const ry = sy0 * cxTilt - rz1 * sxTilt;
      const rz = sy0 * sxTilt + rz1 * cxTilt;

      const zWorld = rz * R;
      const persp = focal / Math.max(R * 0.45, focal - zWorld);
      const sphereX = cx + rx * R * persp;
      const sphereY = cy + ry * R * persp;

      let px = sphereX;
      let py = sphereY;
      let dotScale = spSize[i] * persp;

      const depthNorm = Math.max(0, Math.min(1, (rz + 1) * 0.5));
      const shimmer = 0.65 + 0.35 * Math.sin(t * 2.6 + spPhase[i]);
      let alpha = (0.3 + 0.68 * depthNorm) * shimmer * assembleFade;

      if (t < 2.5) {
        const startX = spStartX[i] * W;
        const startY = spStartY[i] * H;
        px = startX + (sphereX - startX) * assembleE;
        py = startY + (sphereY - startY) * assembleE;
      } else if (t >= 6.0) {
        // Staggered peel-off between 6s and 10s
        const peelStart = 6.0 + spStagger[i] * 2.3;
        if (t > peelStart) {
          const dtPeel = t - peelStart;
          const p = Math.min(1, dtPeel / 1.7);

          if (keepDust) {
            // Smoothly morph into gentle drifting star dust that persists
            const curlX = Math.sin(sphereY * 0.014 + t * 1.4 + spPhase[i]) * 18;
            const dX = ((sphereX + spDriftVx[i] * dtPeel * 0.35 + curlX) % W + W) % W;
            const dY = ((sphereY - (18 + spStagger[i] * 16) * dtPeel) % H + H) % H;
            px = dX;
            py = dY;
            dotScale = 0.9 + 0.5 * (1 - Math.min(1, p)) + 0.3 * shimmer;
            alpha = Math.min(alpha, 0.35 + 0.35 * shimmer);
          } else {
            if (p >= 1) continue;
            const curlX = Math.sin(sphereY * 0.02 + t * 2.1 + spPhase[i]) * 26 * p;
            const curlY = Math.cos(sphereX * 0.02 + t * 1.9 + spPhase[i]) * 20 * p;
            px = sphereX + spDriftVx[i] * dtPeel + curlX;
            py = sphereY + spDriftVy[i] * dtPeel + curlY;
            dotScale *= Math.max(0.15, 1 - p * 0.78);
            alpha *= Math.pow(1 - p, 1.55);
          }
        }
      }

      if (alpha <= 0.015) continue;
      spCtx.globalAlpha = Math.min(1, alpha);
      const drawR = dotScale * 2.4; // sprite has soft glow padding around core dot
      spCtx.drawImage(glowSprites[spColorIdx[i]], px - drawR, py - drawR, drawR * 2, drawR * 2);
    }

    spCtx.restore();
  }

  function updatePhotos(t) {
    const life = Math.max(0, Math.min(1, (t - 23.5) / 1.5));

    for (const [key, cfg] of Object.entries(PHOTO_CONFIG)) {
      if (t < cfg.start) {
        cfg.el.style.opacity = "0";
        continue;
      }

      const raw = Math.min(1, (t - cfg.start) / cfg.dur);
      const e = cfg.ease(raw);

      let x = cfg.x + cfg.fromX * (1 - e);
      let y = cfg.y + cfg.fromY * (1 - e);
      let scale = key === "centre" ? 1.05 - 0.05 * e : 0.96 + 0.04 * e;
      let tilt = cfg.baseTilt;

      if (life > 0) {
        x += Math.sin(t * cfg.floatFreqX + cfg.phase) * cfg.floatAmpX * life;
        y += Math.cos(t * cfg.floatFreqY + cfg.phase * 1.3) * cfg.floatAmpY * life;
        tilt += Math.sin(t * 0.38 + cfg.phase) * cfg.tiltAmp * life;
        if (key === "centre") {
          scale *= 1 + Math.sin(t * 1.1) * 0.007 * life;
        }
      }

      const pWeight = key === "centre" ? Math.min(1, raw) : Math.min(1, raw) * life + (1 - life) * e;
      x += pointer.sx * cfg.parallax * pWeight;
      y += pointer.sy * cfg.parallax * pWeight;

      const opacity = key === "centre" ? Math.min(1, raw * 1.15) : Math.min(1, raw * 1.35);
      const blur = key === "centre" ? 20 * (1 - raw) : 14 * (1 - Math.min(1, raw * 1.15));

      cfg.el.style.opacity = opacity.toFixed(3);
      cfg.el.style.filter = blur > 0.08 ? `blur(${blur.toFixed(2)}px)` : "none";
      cfg.el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${tilt.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
    }
  }

  function updateTitleAndSparkles(t, dt) {
    fxCtx.clearRect(0, 0, W, H);

    if (t < 19.5) {
      titleEl.style.opacity = "0";
      prevRevealTip = null;
      return;
    }

    const p = Math.min(1, (t - 19.5) / 4.0);
    const easeP = 1 - Math.pow(1 - p, 2.2);
    const pct = (easeP * 115).toFixed(2);
    const soft = Math.max(0, easeP * 115 - 14).toFixed(2);
    const maskGrad = `linear-gradient(90deg, #000 0%, #000 ${soft}%, transparent ${pct}%)`;

    titleEl.style.opacity = Math.min(1, p * 4).toFixed(3);
    titleEl.style.webkitMaskImage = maskGrad;
    titleEl.style.maskImage = maskGrad;

    const blur = p < 1 ? 3.5 * (1 - p) : 0;
    titleEl.style.filter = blur > 0.05
      ? `blur(${blur.toFixed(2)}px) drop-shadow(0 0 14px rgba(246,198,130,0.34)) drop-shadow(0 0 28px rgba(235,130,168,0.24))`
      : "";

    if (p >= 1 && !titleEl.classList.contains("shimmer")) {
      titleEl.classList.add("shimmer");
    }

    if (p < 1 && t - lastTrailEmit > 0.03) {
      lastTrailEmit = t;
      const rect = titleEl.getBoundingClientRect();
      const tipX = rect.left + rect.width * Math.min(1, easeP);
      const tipY = rect.top + rect.height * 0.52 + (Math.random() - 0.5) * rect.height * 0.42;
      if (prevRevealTip === null || Math.abs(tipX - prevRevealTip) < rect.width) {
        for (let i = 0; i < 2; i++) {
          const color = STAR_PALETTE[(Math.random() * STAR_PALETTE.length) | 0];
          trailSparkles.push({
            x: tipX + (Math.random() - 0.5) * 12,
            y: tipY + (Math.random() - 0.5) * 10,
            vx: -18 - Math.random() * 24,
            vy: (Math.random() - 0.5) * 26 - 8,
            r: 1.0 + Math.random() * 1.4,
            color,
            age: 0,
            life: 0.55 + Math.random() * 0.45,
          });
        }
      }
      prevRevealTip = tipX;
    }

    for (let i = trailSparkles.length - 1; i >= 0; i--) {
      const sp = trailSparkles[i];
      sp.age += dt;
      if (sp.age >= sp.life) {
        trailSparkles.splice(i, 1);
        continue;
      }
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      const a = (1 - sp.age / sp.life) * 0.9;
      drawFourPointStar(fxCtx, sp.x, sp.y, sp.r, a, sp.color);
    }
  }

  // ---------- Single Main Loop & Single Clock ----------
  function frame(now) {
    requestAnimationFrame(frame);

    if (!started) return;

    const dt = Math.min(0.1, Math.max(0.001, (now - lastFrameMs) / 1000));
    lastFrameMs = now;
    const t = (now - startTime) / 1000;

    if (!bgm.paused) {
      const targetVol = Math.min(1, t / 2.0);
      if (Math.abs(bgm.volume - targetVol) > 0.005) {
        bgm.volume = targetVol;
      }
    }

    pointer.sx += (pointer.nx - pointer.sx) * 0.08;
    pointer.sy += (pointer.ny - pointer.sy) * 0.08;

    // Adaptive performance: if FPS drops below 45, reduce particles by 30%
    if (!reducedMotion && t > 1.2) {
      avgDt = avgDt * 0.92 + dt * 0.08;
      if (avgDt > 1 / 45 && now - lastThrottleMs > 1200) {
        if (sphereCount > 1200 && t < 10.0) {
          sphereCount = Math.max(1200, Math.floor(sphereCount * 0.7));
        }
        if (starLimit > 50) {
          starLimit = Math.max(50, Math.floor(starLimit * 0.7));
        }
        lastThrottleMs = now;
        avgDt = 1 / 60;
      }
    }

    drawStarsLayer(t, dt);

    if (!reducedMotion) {
      drawSphereIntro(t);
      updatePhotos(t);
      updateTitleAndSparkles(t, dt);
    }
  }

  // ---------- Init ----------
  resize();
  requestAnimationFrame(frame);
})();
