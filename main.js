(() => {
  "use strict";

  const canvas = document.getElementById("scene");
  const startScreen = document.getElementById("start-screen");
  const startBtn = document.getElementById("start-btn");
  const muteBtn = document.getElementById("mute-btn");
  const iconSound = document.getElementById("icon-sound");
  const iconMuted = document.getElementById("icon-muted");
  const bgm = document.getElementById("bgm");

  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: true,
    powerPreference: "high-performance",
  });

  if (!gl) {
    startBtn.textContent = "WebGL unavailable";
    startBtn.disabled = true;
    return;
  }

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = reducedMotionQuery.matches;
  reducedMotionQuery.addEventListener("change", (e) => {
    reducedMotion = e.matches;
  });

  // ---------- Shaders ----------
  const PORTRAIT_VS = `
    attribute vec2 aPortraitPos;
    attribute vec3 aSpherePos;
    attribute vec3 aColor;
    attribute vec3 aRand;

    uniform vec2 uResolution;
    uniform float uDpr;
    uniform float uTime;
    uniform vec2 uPortraitCenter;
    uniform float uPortraitHeight;
    uniform vec2 uSphereCenter;
    uniform float uSphereRadius;
    uniform vec2 uParallax;
    uniform float uPointSize;
    uniform float uReducedMotion;

    varying vec3 vColor;
    varying float vAlpha;
    varying float vFlat;

    void main() {
      float t = uReducedMotion > 0.5 ? 20.0 : uTime;

      // 0..6s sphere rotation, 6..12s unwind into flat portrait
      float rotY = t * 0.42;
      float tiltX = 0.14;
      float cy = cos(rotY), sy = sin(rotY);
      float cx = cos(tiltX), sx = sin(tiltX);

      // Rotate around Y then tilt slightly around X
      vec3 r1 = vec3(
        aSpherePos.x * cy + aSpherePos.z * sy,
        aSpherePos.y,
        -aSpherePos.x * sy + aSpherePos.z * cy
      );
      vec3 r2 = vec3(
        r1.x,
        r1.y * cx - r1.z * sx,
        r1.y * sx + r1.z * cx
      ) * uSphereRadius;

      float focal = uSphereRadius * 2.8;
      float persp = focal / max(uSphereRadius * 0.5, focal - r2.z);
      vec2 spherePos = uSphereCenter + r2.xy * persp;

      float rawP = clamp((t - 6.0) / 6.0, 0.0, 1.0);
      float stag = aRand.x * 0.34;
      float u = clamp((rawP - stag) / (1.0 - 0.34), 0.0, 1.0);
      float e = u < 0.5
        ? 4.0 * u * u * u
        : 1.0 - pow(-2.0 * u + 2.0, 3.0) * 0.5;

      vec2 targetPos = uPortraitCenter + aPortraitPos * uPortraitHeight;
      vec2 pos = mix(spherePos, targetPos, e);

      // Spiral swirl during 6..12s flight (zero at u=0 and u=1)
      float swirlEnv = sin(u * 3.14159265);
      if (swirlEnv > 0.0001) {
        vec2 pivot = mix(uSphereCenter, uPortraitCenter, e);
        vec2 rel = pos - pivot;
        float ang = swirlEnv * (1.25 + aRand.x * 0.75);
        float ca = cos(ang), sa = sin(ang);
        rel = vec2(rel.x * ca - rel.y * sa, rel.x * sa + rel.y * ca);
        float radialPush = 1.0 + swirlEnv * (0.14 + aRand.z * 0.16);
        pos = pivot + rel * radialPush;
      }

      // Subtle life from 16s onward (fades in smoothly from 12.5s)
      float life = uReducedMotion > 0.5 ? 0.0 : smoothstep(12.5, 16.0, t);
      if (life > 0.001) {
        float breath = sin(t * 1.55 + aPortraitPos.y * 4.2 + aRand.y) * 0.85 * life;
        float sway = cos(t * 1.15 + aPortraitPos.x * 4.8 + aRand.y) * 0.65 * life;
        pos += vec2(sway, breath);
      }

      // Mouse/touch parallax
      float depthFactor = mix(persp * 0.8, 0.45 + 0.55 * (1.0 - abs(aPortraitPos.y)), e);
      pos += uParallax * depthFactor;

      // Sphere shading + glow settles to exact source colors by 12s
      float sphereDepth = clamp((r2.z / max(1.0, uSphereRadius) + 1.0) * 0.5, 0.0, 1.0);
      float sphereShade = 0.68 + 0.55 * sphereDepth;
      float shimmer = life * (0.09 * max(0.0, sin(t * 3.1 + aRand.y * 12.0)) * step(0.82, aRand.z));
      vColor = aColor * mix(sphereShade, 1.0 + shimmer, e);
      vAlpha = mix(0.62 + 0.36 * sphereDepth, 0.96, e);
      vFlat = e;

      vec2 ndc = vec2(
        (pos.x / uResolution.x) * 2.0 - 1.0,
        1.0 - (pos.y / uResolution.y) * 2.0
      );
      gl_Position = vec4(ndc, 0.0, 1.0);

      float sizeSphere = max(2.2, uPointSize * 1.25 * persp);
      gl_PointSize = mix(sizeSphere, uPointSize, e) * uDpr;
    }
  `;

  const PORTRAIT_FS = `
    precision mediump float;
    varying vec3 vColor;
    varying float vAlpha;
    varying float vFlat;

    void main() {
      vec2 p = gl_PointCoord - vec2(0.5);
      float d = length(p);
      if (d > 0.5) discard;
      float edge = mix(0.06, 0.24, vFlat);
      float soft = smoothstep(0.5, edge, d);
      gl_FragColor = vec4(vColor, vAlpha * soft);
    }
  `;

  const TEXT_VS = `
    attribute vec2 aTargetPos;
    attribute vec2 aScatterPos;
    attribute vec3 aColor;
    attribute vec3 aRand;

    uniform vec2 uResolution;
    uniform float uDpr;
    uniform float uTime;
    uniform vec2 uParallax;
    uniform float uPointSize;
    uniform float uReducedMotion;

    varying vec3 vColor;
    varying float vAlpha;

    void main() {
      float t = uReducedMotion > 0.5 ? 20.0 : uTime;
      float raw = clamp((t - 12.0) / 4.0, 0.0, 1.0);
      float u = clamp((raw - aRand.x * 0.36) / 0.64, 0.0, 1.0);
      float e = 1.0 - pow(1.0 - u, 3.0);

      vec2 pos = mix(aScatterPos, aTargetPos, e);

      // Dust swirl while gathering
      float env = sin(u * 3.14159265);
      if (env > 0.0001) {
        pos += vec2(
          cos(aRand.y + u * 5.0),
          sin(aRand.y * 1.3 + u * 4.0)
        ) * (24.0 * env);
      }

      // Gentle float 16s+
      float life = uReducedMotion > 0.5 ? 0.0 : smoothstep(15.2, 16.5, t);
      pos.y += sin(t * 1.35 + aTargetPos.x * 0.015) * 3.2 * life;
      pos += uParallax * 0.5;

      float tw = 1.0 + 0.16 * max(0.0, sin(t * 2.6 + aRand.y * 6.0)) * life;
      vColor = aColor * 1.14 * tw;
      vAlpha = uReducedMotion > 0.5 ? 0.96 : smoothstep(0.0, 0.22, u) * 0.96;

      vec2 ndc = vec2(
        (pos.x / uResolution.x) * 2.0 - 1.0,
        1.0 - (pos.y / uResolution.y) * 2.0
      );
      gl_Position = vec4(ndc, 0.0, 1.0);
      gl_PointSize = uPointSize * aRand.z * uDpr;
    }
  `;

  const SPARKLE_VS = `
    attribute vec2 aBasePos;
    attribute vec3 aColor;
    attribute vec3 aRand;

    uniform vec2 uResolution;
    uniform float uDpr;
    uniform float uTime;
    uniform vec2 uParallax;
    uniform float uReducedMotion;

    varying vec3 vColor;
    varying float vAlpha;

    void main() {
      float t = uTime;
      vec2 pos = aBasePos;
      if (uReducedMotion < 0.5) {
        pos.x = mod(aBasePos.x + t * (4.0 + aRand.x * 7.0) * (aRand.z > 0.5 ? 1.0 : -1.0) + uResolution.x, uResolution.x);
        pos.y = mod(aBasePos.y - t * (6.0 + aRand.y * 9.0) + uResolution.y * 100.0, uResolution.y);
      }
      pos += uParallax * (0.9 + aRand.x * 0.8);

      float fadeIn = uReducedMotion > 0.5 ? 0.0 : smoothstep(14.0, 16.5, t);
      float twinkle = 0.35 + 0.65 * (0.5 + 0.5 * sin(t * (1.8 + aRand.x * 2.5) + aRand.y * 6.283));
      vColor = aColor;
      vAlpha = fadeIn * twinkle * 0.72;

      vec2 ndc = vec2(
        (pos.x / uResolution.x) * 2.0 - 1.0,
        1.0 - (pos.y / uResolution.y) * 2.0
      );
      gl_Position = vec4(ndc, 0.0, 1.0);
      gl_PointSize = (1.5 + aRand.z * 2.6) * uDpr;
    }
  `;

  const GLOW_FS = `
    precision mediump float;
    varying vec3 vColor;
    varying float vAlpha;

    void main() {
      vec2 p = gl_PointCoord - vec2(0.5);
      float d = length(p);
      if (d > 0.5) discard;
      float soft = pow(smoothstep(0.5, 0.0, d), 1.35);
      gl_FragColor = vec4(vColor, vAlpha * soft);
    }
  `;

  function compileShader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || "Shader compile error");
    }
    return s;
  }

  function createProgram(vsSrc, fsSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || "Program link error");
    }
    return p;
  }

  const portraitProg = createProgram(PORTRAIT_VS, PORTRAIT_FS);
  const textProg = createProgram(TEXT_VS, GLOW_FS);
  const sparkleProg = createProgram(SPARKLE_VS, GLOW_FS);

  const portraitLocs = {
    aPortraitPos: gl.getAttribLocation(portraitProg, "aPortraitPos"),
    aSpherePos: gl.getAttribLocation(portraitProg, "aSpherePos"),
    aColor: gl.getAttribLocation(portraitProg, "aColor"),
    aRand: gl.getAttribLocation(portraitProg, "aRand"),
    uResolution: gl.getUniformLocation(portraitProg, "uResolution"),
    uDpr: gl.getUniformLocation(portraitProg, "uDpr"),
    uTime: gl.getUniformLocation(portraitProg, "uTime"),
    uPortraitCenter: gl.getUniformLocation(portraitProg, "uPortraitCenter"),
    uPortraitHeight: gl.getUniformLocation(portraitProg, "uPortraitHeight"),
    uSphereCenter: gl.getUniformLocation(portraitProg, "uSphereCenter"),
    uSphereRadius: gl.getUniformLocation(portraitProg, "uSphereRadius"),
    uParallax: gl.getUniformLocation(portraitProg, "uParallax"),
    uPointSize: gl.getUniformLocation(portraitProg, "uPointSize"),
    uReducedMotion: gl.getUniformLocation(portraitProg, "uReducedMotion"),
  };

  const textLocs = {
    aTargetPos: gl.getAttribLocation(textProg, "aTargetPos"),
    aScatterPos: gl.getAttribLocation(textProg, "aScatterPos"),
    aColor: gl.getAttribLocation(textProg, "aColor"),
    aRand: gl.getAttribLocation(textProg, "aRand"),
    uResolution: gl.getUniformLocation(textProg, "uResolution"),
    uDpr: gl.getUniformLocation(textProg, "uDpr"),
    uTime: gl.getUniformLocation(textProg, "uTime"),
    uParallax: gl.getUniformLocation(textProg, "uParallax"),
    uPointSize: gl.getUniformLocation(textProg, "uPointSize"),
    uReducedMotion: gl.getUniformLocation(textProg, "uReducedMotion"),
  };

  const sparkleLocs = {
    aBasePos: gl.getAttribLocation(sparkleProg, "aBasePos"),
    aColor: gl.getAttribLocation(sparkleProg, "aColor"),
    aRand: gl.getAttribLocation(sparkleProg, "aRand"),
    uResolution: gl.getUniformLocation(sparkleProg, "uResolution"),
    uDpr: gl.getUniformLocation(sparkleProg, "uDpr"),
    uTime: gl.getUniformLocation(sparkleProg, "uTime"),
    uParallax: gl.getUniformLocation(sparkleProg, "uParallax"),
    uReducedMotion: gl.getUniformLocation(sparkleProg, "uReducedMotion"),
  };

  // ---------- State ----------
  let W = window.innerWidth;
  let H = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let portraitBuf = null;
  let portraitCount = 0;
  let portraitAspect = 0.62;
  let sampleUnitSpacing = 0.0025;
  let activeRatio = 1.0;

  let textBuf = null;
  let textCount = 0;
  let textPointSize = 2.0;

  let sparkleBuf = null;
  const SPARKLE_COUNT = 160;

  let started = false;
  let pendingStart = false;
  let startTime = 0;
  let ready = false;

  const pointer = { nx: 0, ny: 0, sx: 0, sy: 0 };

  // Adaptive FPS monitor
  let lastFrameMs = 0;
  let avgDt = 1 / 60;
  let lastThrottleMs = 0;

  // ---------- Sampling ----------
  function buildPortraitParticles(img) {
    const sW = img.width;
    const sH = img.height;
    portraitAspect = sW / sH;

    const off = document.createElement("canvas");
    off.width = sW;
    off.height = sH;
    const octx = off.getContext("2d", { willReadFrequently: true });
    octx.drawImage(img, 0, 0, sW, sH);
    const data = octx.getImageData(0, 0, sW, sH).data;

    let opaqueCount = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 150) opaqueCount++;
    }

    const isMobile = window.innerWidth < 768 || window.matchMedia("(pointer: coarse)").matches;
    const targetCount = isMobile ? 25000 : 60000;
    const stride = Math.max(1, Math.sqrt(opaqueCount / targetCount));
    sampleUnitSpacing = stride / sH;

    const pts = [];
    for (let fy = 0.5; fy < sH; fy += stride) {
      for (let fx = 0.5; fx < sW; fx += stride) {
        const jx = fx + (Math.random() - 0.5) * stride * 0.45;
        const jy = fy + (Math.random() - 0.5) * stride * 0.45;
        const ix = Math.max(0, Math.min(sW - 1, Math.round(jx)));
        const iy = Math.max(0, Math.min(sH - 1, Math.round(jy)));
        const idx = (iy * sW + ix) * 4;
        if (data[idx + 3] <= 150) continue;

        pts.push(
          (jx / sW - 0.5) * portraitAspect,
          jy / sH - 0.5,
          data[idx] / 255,
          data[idx + 1] / 255,
          data[idx + 2] / 255
        );
      }
    }

    portraitCount = pts.length / 5;

    // Shuffle particle order once so adaptive count reduction keeps uniform spatial coverage
    const order = new Uint32Array(portraitCount);
    const sphereIdx = new Uint32Array(portraitCount);
    for (let i = 0; i < portraitCount; i++) {
      order[i] = i;
      sphereIdx[i] = i;
    }
    for (let i = portraitCount - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const t = order[i];
      order[i] = order[j];
      order[j] = t;

      const k = (Math.random() * (i + 1)) | 0;
      const s = sphereIdx[i];
      sphereIdx[i] = sphereIdx[k];
      sphereIdx[k] = s;
    }

    // 11 floats per particle: px, py, sx, sy, sz, r, g, b, stagger, phase, rand
    const strideFloats = 11;
    const arr = new Float32Array(portraitCount * strideFloats);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    for (let i = 0; i < portraitCount; i++) {
      const src = order[i] * 5;
      const spk = sphereIdx[i];
      const sy = 1 - (2 * (spk + 0.5)) / portraitCount;
      const rr = Math.sqrt(Math.max(0, 1 - sy * sy));
      const phi = spk * goldenAngle;

      const dst = i * strideFloats;
      arr[dst] = pts[src];
      arr[dst + 1] = pts[src + 1];
      arr[dst + 2] = Math.cos(phi) * rr;
      arr[dst + 3] = sy;
      arr[dst + 4] = Math.sin(phi) * rr;
      arr[dst + 5] = pts[src + 2];
      arr[dst + 6] = pts[src + 3];
      arr[dst + 7] = pts[src + 4];
      arr[dst + 8] = Math.random();
      arr[dst + 9] = Math.random() * Math.PI * 2;
      arr[dst + 10] = Math.random();
    }

    if (portraitBuf) gl.deleteBuffer(portraitBuf);
    portraitBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, portraitBuf);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    activeRatio = 1.0;
  }

  function buildTextParticles() {
    const bandH = Math.max(80, Math.round(H * 0.2));
    const off = document.createElement("canvas");
    off.width = W;
    off.height = bandH;
    const octx = off.getContext("2d", { willReadFrequently: true });

    const narrow = W < 640;
    const lines = narrow ? ["HAPPY BIRTHDAY", "CHAI"] : ["HAPPY BIRTHDAY CHAI"];
    const fontFamily = '"Fredoka", "Trebuchet MS", system-ui, sans-serif';

    let fontSize = Math.min(bandH * (narrow ? 0.38 : 0.52), W * 0.085);
    while (fontSize > 16) {
      octx.font = `700 ${fontSize}px ${fontFamily}`;
      const maxW = Math.max(...lines.map((l) => octx.measureText(l).width));
      const totalH = lines.length * fontSize * 1.15;
      if (maxW <= W * 0.88 && totalH <= bandH * 0.84) break;
      fontSize -= 2;
    }

    octx.font = `700 ${fontSize}px ${fontFamily}`;
    octx.textAlign = "center";
    octx.textBaseline = "middle";

    const grad = octx.createLinearGradient(W * 0.2, 0, W * 0.8, bandH);
    grad.addColorStop(0.0, "#ffe47a");
    grad.addColorStop(0.5, "#ff9b63");
    grad.addColorStop(1.0, "#ff5c9e");

    octx.fillStyle = grad;
    const lineGap = fontSize * 1.15;
    const startY = bandH * 0.52 - ((lines.length - 1) * lineGap) / 2;
    lines.forEach((line, i) => {
      octx.fillText(line, W * 0.5, startY + i * lineGap);
    });

    const data = octx.getImageData(0, 0, W, bandH).data;
    let lit = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 40) lit++;
    }

    const maxTextParticles = 14000;
    const step = Math.max(1, Math.ceil(Math.sqrt(lit / maxTextParticles)));
    textPointSize = Math.max(1.8, step * 1.55);

    const pts = [];
    for (let y = 0; y < bandH; y += step) {
      for (let x = 0; x < W; x += step) {
        const idx = (y * W + x) * 4;
        if (data[idx + 3] <= 40) continue;
        pts.push(
          x,
          y,
          data[idx] / 255,
          data[idx + 1] / 255,
          data[idx + 2] / 255
        );
      }
    }

    textCount = pts.length / 5;
    const strideFloats = 10; // tx, ty, sx, sy, r, g, b, stagger, phase, sizeScale
    const arr = new Float32Array(textCount * strideFloats);
    for (let i = 0; i < textCount; i++) {
      const s = i * 5;
      const d = i * strideFloats;
      arr[d] = pts[s];
      arr[d + 1] = pts[s + 1];
      arr[d + 2] = (0.06 + Math.random() * 0.88) * W;
      arr[d + 3] = (0.02 + Math.random() * 0.55) * H;
      arr[d + 4] = pts[s + 2];
      arr[d + 5] = pts[s + 3];
      arr[d + 6] = pts[s + 4];
      arr[d + 7] = Math.random();
      arr[d + 8] = Math.random() * Math.PI * 2;
      arr[d + 9] = 0.85 + Math.random() * 0.4;
    }

    if (textBuf) gl.deleteBuffer(textBuf);
    textBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, textBuf);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
  }

  function buildSparkles() {
    const palette = [
      [1.0, 0.88, 0.52],
      [1.0, 0.65, 0.78],
      [1.0, 0.96, 0.92],
    ];
    const strideFloats = 8; // x, y, r, g, b, r0, r1, r2
    const arr = new Float32Array(SPARKLE_COUNT * strideFloats);
    for (let i = 0; i < SPARKLE_COUNT; i++) {
      const c = palette[i % palette.length];
      const d = i * strideFloats;
      arr[d] = Math.random() * W;
      arr[d + 1] = Math.random() * H;
      arr[d + 2] = c[0];
      arr[d + 3] = c[1];
      arr[d + 4] = c[2];
      arr[d + 5] = Math.random();
      arr[d + 6] = Math.random();
      arr[d + 7] = Math.random();
    }
    if (sparkleBuf) gl.deleteBuffer(sparkleBuf);
    sparkleBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, sparkleBuf);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
  }

  // ---------- Layout / Resize ----------
  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    buildTextParticles();
    buildSparkles();
  }

  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 90);
  });

  // ---------- Input / Parallax ----------
  function updatePointer(clientX, clientY) {
    pointer.nx = (clientX / Math.max(1, W) - 0.5) * 2;
    pointer.ny = (clientY / Math.max(1, H) - 0.5) * 2;
  }
  window.addEventListener("pointermove", (e) => updatePointer(e.clientX, e.clientY));
  window.addEventListener("touchmove", (e) => {
    if (e.touches[0]) updatePointer(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  window.addEventListener("pointerleave", () => {
    pointer.nx = 0;
    pointer.ny = 0;
  });

  // ---------- Controls ----------
  function beginExperience() {
    if (started) return;
    if (!ready) {
      pendingStart = true;
      startBtn.textContent = "Loading…";
      return;
    }
    started = true;
    startTime = performance.now();
    lastFrameMs = startTime;

    bgm.volume = 0;
    bgm.currentTime = 0;
    bgm.play().catch(() => {});

    startScreen.classList.add("hidden");
    setTimeout(() => {
      startScreen.hidden = true;
    }, 650);
    muteBtn.hidden = false;
  }

  startBtn.addEventListener("click", beginExperience);

  muteBtn.addEventListener("click", () => {
    bgm.muted = !bgm.muted;
    muteBtn.setAttribute("aria-pressed", String(bgm.muted));
    muteBtn.setAttribute("aria-label", bgm.muted ? "Unmute music" : "Mute music");
    iconSound.hidden = bgm.muted;
    iconMuted.hidden = !bgm.muted;
  });

  // ---------- Render Loop ----------
  function bindFloatAttr(loc, count, strideBytes, offsetBytes) {
    if (loc < 0) return;
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, count, gl.FLOAT, false, strideBytes, offsetBytes);
  }

  function frame(now) {
    requestAnimationFrame(frame);

    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (!started || !ready) return;

    const dt = Math.min(0.1, Math.max(0.001, (now - lastFrameMs) / 1000));
    lastFrameMs = now;
    const t = (now - startTime) / 1000;

    // 2s audio volume fade-in synced with timeline
    if (!bgm.paused) {
      const targetVol = Math.min(1, t / 2.0);
      if (Math.abs(bgm.volume - targetVol) > 0.005) {
        bgm.volume = targetVol;
      }
    }

    // Adaptive particle reduction if FPS drops below ~42 fps
    if (!reducedMotion && t > 1.5) {
      avgDt = avgDt * 0.92 + dt * 0.08;
      if (avgDt > 1 / 42 && activeRatio > 0.4 && now - lastThrottleMs > 1200) {
        activeRatio = Math.max(0.4, activeRatio * 0.75);
        lastThrottleMs = now;
        avgDt = 1 / 60;
      }
    }

    // Smooth parallax
    const pScale = reducedMotion ? 0 : 12;
    pointer.sx += (pointer.nx * pScale - pointer.sx) * 0.08;
    pointer.sy += (pointer.ny * pScale - pointer.sy) * 0.08;

    gl.enable(gl.BLEND);

    // 1. Ambient sparkles (additive)
    if (sparkleBuf && !reducedMotion) {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(sparkleProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, sparkleBuf);
      const sb = 8 * 4;
      bindFloatAttr(sparkleLocs.aBasePos, 2, sb, 0);
      bindFloatAttr(sparkleLocs.aColor, 3, sb, 2 * 4);
      bindFloatAttr(sparkleLocs.aRand, 3, sb, 5 * 4);
      gl.uniform2f(sparkleLocs.uResolution, W, H);
      gl.uniform1f(sparkleLocs.uDpr, dpr);
      gl.uniform1f(sparkleLocs.uTime, t);
      gl.uniform2f(sparkleLocs.uParallax, pointer.sx, pointer.sy);
      gl.uniform1f(sparkleLocs.uReducedMotion, reducedMotion ? 1 : 0);
      gl.drawArrays(gl.POINTS, 0, SPARKLE_COUNT);
      if (sparkleLocs.aBasePos >= 0) gl.disableVertexAttribArray(sparkleLocs.aBasePos);
      if (sparkleLocs.aColor >= 0) gl.disableVertexAttribArray(sparkleLocs.aColor);
      if (sparkleLocs.aRand >= 0) gl.disableVertexAttribArray(sparkleLocs.aRand);
    }

    // 2. Portrait particles (standard alpha blend preserves exact saree/skin/jewellery colors)
    if (portraitBuf && portraitCount > 0) {
      const portraitH = Math.min(H * 0.75, (W * 0.92) / portraitAspect);
      const portraitCenterY = H * 0.21 + portraitH * 0.5;
      const sphereR = Math.min(W, H) * 0.28;
      const baseDotSize = Math.max(1.8, sampleUnitSpacing * portraitH * 1.48);
      const dotSize = baseDotSize / Math.sqrt(activeRatio);

      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(portraitProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, portraitBuf);
      const pb = 11 * 4;
      bindFloatAttr(portraitLocs.aPortraitPos, 2, pb, 0);
      bindFloatAttr(portraitLocs.aSpherePos, 3, pb, 2 * 4);
      bindFloatAttr(portraitLocs.aColor, 3, pb, 5 * 4);
      bindFloatAttr(portraitLocs.aRand, 3, pb, 8 * 4);
      gl.uniform2f(portraitLocs.uResolution, W, H);
      gl.uniform1f(portraitLocs.uDpr, dpr);
      gl.uniform1f(portraitLocs.uTime, t);
      gl.uniform2f(portraitLocs.uPortraitCenter, W * 0.5, portraitCenterY);
      gl.uniform1f(portraitLocs.uPortraitHeight, portraitH);
      gl.uniform2f(portraitLocs.uSphereCenter, W * 0.5, H * 0.52);
      gl.uniform1f(portraitLocs.uSphereRadius, sphereR);
      gl.uniform2f(portraitLocs.uParallax, pointer.sx, pointer.sy);
      gl.uniform1f(portraitLocs.uPointSize, dotSize);
      gl.uniform1f(portraitLocs.uReducedMotion, reducedMotion ? 1 : 0);
      gl.drawArrays(gl.POINTS, 0, Math.floor(portraitCount * activeRatio));
      if (portraitLocs.aPortraitPos >= 0) gl.disableVertexAttribArray(portraitLocs.aPortraitPos);
      if (portraitLocs.aSpherePos >= 0) gl.disableVertexAttribArray(portraitLocs.aSpherePos);
      if (portraitLocs.aColor >= 0) gl.disableVertexAttribArray(portraitLocs.aColor);
      if (portraitLocs.aRand >= 0) gl.disableVertexAttribArray(portraitLocs.aRand);
    }

    // 3. Text particles ("HAPPY BIRTHDAY CHAI")
    if (textBuf && textCount > 0 && (t >= 12.0 || reducedMotion)) {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(textProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, textBuf);
      const tb = 10 * 4;
      bindFloatAttr(textLocs.aTargetPos, 2, tb, 0);
      bindFloatAttr(textLocs.aScatterPos, 2, tb, 2 * 4);
      bindFloatAttr(textLocs.aColor, 3, tb, 4 * 4);
      bindFloatAttr(textLocs.aRand, 3, tb, 7 * 4);
      gl.uniform2f(textLocs.uResolution, W, H);
      gl.uniform1f(textLocs.uDpr, dpr);
      gl.uniform1f(textLocs.uTime, t);
      gl.uniform2f(textLocs.uParallax, pointer.sx, pointer.sy);
      gl.uniform1f(textLocs.uPointSize, textPointSize);
      gl.uniform1f(textLocs.uReducedMotion, reducedMotion ? 1 : 0);
      gl.drawArrays(gl.POINTS, 0, textCount);
      if (textLocs.aTargetPos >= 0) gl.disableVertexAttribArray(textLocs.aTargetPos);
      if (textLocs.aScatterPos >= 0) gl.disableVertexAttribArray(textLocs.aScatterPos);
      if (textLocs.aColor >= 0) gl.disableVertexAttribArray(textLocs.aColor);
      if (textLocs.aRand >= 0) gl.disableVertexAttribArray(textLocs.aRand);
    }
  }

  // ---------- Boot ----------
  const img = new Image();
  img.onload = async () => {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((r) => setTimeout(r, 1200)),
      ]);
    } catch (_) {}
    buildPortraitParticles(img);
    resize();
    ready = true;
    if (pendingStart) {
      startBtn.textContent = "Tap to begin 🎂";
      beginExperience();
    }
  };
  img.onerror = () => {
    startBtn.textContent = "Missing chai-cutout.png";
    startBtn.disabled = true;
  };
  img.src = "chai-cutout.png";

  requestAnimationFrame(frame);
})();
