/**
 * EverBond — Signature Real-Time Dual-Tone Dot-Matrix Hands Engine
 *
 * Renders two real human hands sampled live from studio photographs via offscreen
 * Canvas + ImageData luminance extraction onto an edge-to-edge LED dot-matrix grid:
 * - Left hand (elderly): warm editorial rose-pink dots (#D9447A)
 * - Right hand (younger volunteer): deep velvety plum dots (#441432)
 * - Seamless rose-to-plum chromatic blend where fingers meet, touch, and hold
 * - Live reaching, breathing, natural wrist rotation, dot shimmer, and row-based glitch dissolves
 */
(() => {
  "use strict";

  const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  const smoothstep = (edge0, edge1, x) => {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  const smootherstep = (edge0, edge1, x) => {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * t * (t * (t * 6 - 15) + 10);
  };

  /** Deterministic float in [0, 1) from integer grid coordinates & salt */
  const hash2D = (x, y, salt = 0) => {
    let n =
      Math.imul(x + 374761393, 668265263) ^
      Math.imul(y + 1442695041, 2246822519) ^
      Math.imul(salt + 1, 3266489917);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };

  /* ------------------------------------------------------------------------
     Light-Pink Theme Dual-Tone Palette (Matches User Reference)
     ------------------------------------------------------------------------ */
  const PALETTE = {
    // Transparent clear lets the hero's soft blush-pink gradient shine through seamlessly
    roseLeftRGB: [216, 66, 122],  // #D8427A — Left elderly hand (warm editorial rose-pink)
    plumRightRGB: [72, 22, 54],   // #481636 — Right volunteer hand (deep velvety plum)
    sparkRoseRGB: [232, 98, 148]  // Delicate contact shimmer highlight
  };

  const POSE_SOURCES = [
    { key: "reaching", label: "Reaching", src: "assets/hands-pose-1-reaching.jpg", splitHands: true },
    { key: "touching", label: "Touching", src: "assets/hands-pose-2-touching.jpg", splitHands: false },
    { key: "holding",  label: "Holding",  src: "assets/hands-pose-3-holding.jpg",  splitHands: false }
  ];

  const INITIAL_ASSEMBLY_DURATION = 2.0;

  const CYCLE_SEGMENTS = [
    { type: "pose",       poseIndex: 0, duration: 6.0 },
    { type: "transition", from: 0, to: 1, duration: 1.7 },
    { type: "pose",       poseIndex: 1, duration: 3.1 },
    { type: "transition", from: 1, to: 2, duration: 1.7 },
    { type: "pose",       poseIndex: 2, duration: 4.5 },
    { type: "transition", from: 2, to: 0, duration: 1.7 }
  ];

  const TOTAL_CYCLE_DURATION = CYCLE_SEGMENTS.reduce((acc, seg) => acc + seg.duration, 0);

  // Start timestamps for manual pose jumps
  const POSE_START_OFFSETS = [0, 7.7, 12.5];

  function createOffscreen(width, height) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(width));
    c.height = Math.max(1, Math.round(height));
    return c;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = (err) => reject(err);
      img.src = src;
    });
  }

  function preparePoseAsset(img, splitHands) {
    const workW = 640;
    const workH = Math.round((img.naturalHeight / img.naturalWidth) * workW);
    const fullCanvas = createOffscreen(workW, workH);
    const ctx = fullCanvas.getContext("2d", { willReadFrequently: true });

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, workW, workH);
    ctx.drawImage(img, 0, 0, workW, workH);

    const imgData = ctx.getImageData(0, 0, workW, workH);
    const data = imgData.data;

    const cornerSamples = [
      [4, 4],
      [workW - 5, 4],
      [4, workH - 5],
      [workW - 5, workH - 5]
    ];
    let bgLumSum = 0;
    for (const [cx, cy] of cornerSamples) {
      const idx = (cy * workW + cx) * 4;
      bgLumSum += 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    }
    const bgWhite = clamp(bgLumSum / cornerSamples.length, 215, 255);
    const whiteThreshold = bgWhite - 14;

    let minLum = 255;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (lum < whiteThreshold && lum < minLum) minLum = lum;
    }
    const blackFloor = Math.min(minLum + 8, whiteThreshold - 40);

    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (lum >= whiteThreshold) {
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        data[i + 3] = 0;
      } else {
        const norm = clamp((lum - blackFloor) / (whiteThreshold - blackFloor), 0, 1);
        const toned = Math.round(Math.pow(norm, 0.88) * 236);
        data[i] = toned;
        data[i + 1] = toned;
        data[i + 2] = toned;
        const edgeAlpha = smoothstep(whiteThreshold, whiteThreshold - 18, lum);
        data[i + 3] = Math.round(edgeAlpha * 255);
      }
    }
    ctx.putImageData(imgData, 0, 0);

    let leftCanvas = null;
    let rightCanvas = null;

    if (splitHands) {
      const startX = Math.floor(workW * 0.4);
      const endX = Math.floor(workW * 0.6);
      let bestX = Math.floor(workW * 0.5);
      let lowestInk = Infinity;

      for (let x = startX; x <= endX; x++) {
        let colInk = 0;
        for (let y = 0; y < workH; y += 2) {
          colInk += data[(y * workW + x) * 4 + 3];
        }
        if (colInk < lowestInk) {
          lowestInk = colInk;
          bestX = x;
        }
      }

      leftCanvas = createOffscreen(workW, workH);
      leftCanvas.getContext("2d").drawImage(fullCanvas, 0, 0, bestX, workH, 0, 0, bestX, workH);

      rightCanvas = createOffscreen(workW, workH);
      rightCanvas.getContext("2d").drawImage(fullCanvas, bestX, 0, workW - bestX, workH, bestX, 0, workW - bestX, workH);
    }

    return {
      width: workW,
      height: workH,
      aspect: workW / workH,
      fullCanvas,
      leftCanvas,
      rightCanvas
    };
  }

  function samplePoseLuminance(asset, poseIndex, poseProgress, elapsedSec, sampleCanvas, sampleCtx, outBuffer) {
    const cols = sampleCanvas.width;
    const rows = sampleCanvas.height;

    sampleCtx.save();
    sampleCtx.fillStyle = "#FFFFFF";
    sampleCtx.fillRect(0, 0, cols, rows);

    // Edge-to-edge full horizontal span so wrists extend seamlessly off both viewport edges
    const drawW = cols * 1.1;
    const drawH = drawW / asset.aspect;
    const baseX = (cols - drawW) * 0.5;
    const baseY = (rows - drawH) * 0.5;

    const breathWave = Math.sin(elapsedSec * 1.2);
    const breathScale = 1 + breathWave * 0.017;
    const microFloatY = Math.sin(elapsedSec * 0.85) * rows * 0.016;

    if (poseIndex === 0 && asset.leftCanvas && asset.rightCanvas) {
      const reachEase = smootherstep(0, 1, poseProgress);
      const gentlePulse = Math.sin(poseProgress * Math.PI * 2) * 0.006;

      // Left elderly hand reaches gently rightward
      const leftShiftX = lerp(-drawW * 0.055, drawW * 0.032, reachEase) + drawW * gentlePulse;
      const leftRot = lerp(-0.04, 0.018, reachEase) + Math.sin(elapsedSec * 0.95) * 0.014;
      const leftPivotX = baseX + drawW * 0.03;
      const leftPivotY = baseY + drawH * 0.53;

      sampleCtx.save();
      sampleCtx.translate(leftPivotX + leftShiftX, leftPivotY + microFloatY);
      sampleCtx.rotate(leftRot);
      sampleCtx.scale(breathScale, breathScale * (1 + breathWave * 0.005));
      sampleCtx.drawImage(asset.leftCanvas, -drawW * 0.03, -drawH * 0.53, drawW, drawH);
      sampleCtx.restore();

      // Right younger hand reaches gently leftward
      const rightShiftX = lerp(drawW * 0.055, -drawW * 0.032, reachEase) - drawW * gentlePulse;
      const rightRot = lerp(0.042, -0.016, reachEase) - Math.sin(elapsedSec * 0.95 + 0.6) * 0.014;
      const rightPivotX = baseX + drawW * 0.97;
      const rightPivotY = baseY + drawH * 0.5;

      sampleCtx.save();
      sampleCtx.translate(rightPivotX + rightShiftX, rightPivotY - microFloatY * 0.85);
      sampleCtx.rotate(rightRot);
      sampleCtx.scale(breathScale, breathScale * (1 - breathWave * 0.004));
      sampleCtx.drawImage(asset.rightCanvas, -drawW * 0.97, -drawH * 0.5, drawW, drawH);
      sampleCtx.restore();
    } else if (poseIndex === 1) {
      const touchDrift = Math.sin(elapsedSec * 1.05) * 0.014;
      const touchScale = 1.015 + Math.sin(elapsedSec * 1.25) * 0.018;
      sampleCtx.save();
      sampleCtx.translate(cols * 0.5, rows * 0.5 + microFloatY * 0.7);
      sampleCtx.rotate(touchDrift);
      sampleCtx.scale(touchScale, touchScale);
      sampleCtx.drawImage(asset.fullCanvas, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      sampleCtx.restore();
    } else {
      const cradleRock = Math.sin(elapsedSec * 0.82) * 0.02;
      const cradleBreath = 1.01 + Math.sin(elapsedSec * 1.15) * 0.02;
      sampleCtx.save();
      sampleCtx.translate(cols * 0.5, rows * 0.5 + Math.cos(elapsedSec * 0.78) * rows * 0.014);
      sampleCtx.rotate(cradleRock);
      sampleCtx.scale(cradleBreath, cradleBreath);
      sampleCtx.drawImage(asset.fullCanvas, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      sampleCtx.restore();
    }

    sampleCtx.restore();

    const pixels = sampleCtx.getImageData(0, 0, cols, rows).data;
    const total = cols * rows;
    for (let i = 0; i < total; i++) {
      const p = i * 4;
      const lum = (0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2]) / 255;
      const rawDark = clamp((0.972 - lum) / 0.89, 0, 1);
      outBuffer[i] = rawDark > 0.025 ? Math.pow(rawDark, 0.72) : 0;
    }
  }

  function getTimelineState(elapsedSec, timeOffsetSec) {
    const assemblyProgress = smootherstep(0, INITIAL_ASSEMBLY_DURATION, elapsedSec);
    const cycleTime = ((elapsedSec + timeOffsetSec) % TOTAL_CYCLE_DURATION + TOTAL_CYCLE_DURATION) % TOTAL_CYCLE_DURATION;
    let cursor = 0;

    for (let i = 0; i < CYCLE_SEGMENTS.length; i++) {
      const seg = CYCLE_SEGMENTS[i];
      if (cycleTime < cursor + seg.duration || i === CYCLE_SEGMENTS.length - 1) {
        return {
          assemblyProgress,
          segment: seg,
          localT: clamp((cycleTime - cursor) / seg.duration, 0, 1)
        };
      }
      cursor += seg.duration;
    }
    return { assemblyProgress: 1, segment: CYCLE_SEGMENTS[0], localT: 0 };
  }

  class DotMatrixHands {
    constructor(canvas, stageEl) {
      this.canvas = canvas;
      this.stageEl = stageEl;
      this.ctx = canvas.getContext("2d", { alpha: true });
      this.prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      this.assets = [];
      this.isReady = false;
      this.startTime = null;
      this.timeOffsetSec = 0;
      this.rafId = null;
      this.activePoseUI = -1;

      this.width = 0;
      this.height = 0;
      this.dpr = 1;
      this.cols = 0;
      this.rows = 0;
      this.cellStep = 6;
      this.originX = 0;
      this.originY = 0;

      this.sampleCanvasA = createOffscreen(1, 1);
      this.sampleCtxA = this.sampleCanvasA.getContext("2d", { willReadFrequently: true });
      this.sampleCanvasB = createOffscreen(1, 1);
      this.sampleCtxB = this.sampleCanvasB.getContext("2d", { willReadFrequently: true });
      this.lumA = new Float32Array(0);
      this.lumB = new Float32Array(0);

      this.seedPhase = new Float32Array(0);
      this.seedSpeed = new Float32Array(0);
      this.seedOrder = new Float32Array(0);
      this.seedRose = new Float32Array(0);
      this.seedScatterX = new Float32Array(0);
      this.seedScatterY = new Float32Array(0);
      this.rowGlitchOffset = new Float32Array(0);
      this.rowGlitchIntensity = new Float32Array(0);

      this.pointer = { x: -9999, y: -9999, active: false };
      this.poseStepEls = Array.from(document.querySelectorAll(".pose-step"));

      this.bindEvents();
      this.resize();
      this.init();
    }

    bindEvents() {
      if ("ResizeObserver" in window && this.stageEl) {
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.stageEl);
      } else {
        window.addEventListener("resize", () => this.resize());
      }

      this.canvas.addEventListener(
        "pointermove",
        (e) => {
          const rect = this.canvas.getBoundingClientRect();
          this.pointer.x = e.clientX - rect.left;
          this.pointer.y = e.clientY - rect.top;
          this.pointer.active = true;
        },
        { passive: true }
      );

      this.canvas.addEventListener("pointerleave", () => {
        this.pointer.active = false;
      });

      // Allow clicking pose pills (01 Reaching / 02 Touching / 03 Holding) to jump gracefully
      this.poseStepEls.forEach((btn) => {
        btn.addEventListener("click", () => {
          if (!this.isReady) return;
          const idx = Number(btn.getAttribute("data-pose-index"));
          if (idx >= 0 && idx < POSE_START_OFFSETS.length) {
            if (this.prefersReducedMotion) {
              this.updatePoseIndicator(idx);
              samplePoseLuminance(
                this.assets[idx],
                idx,
                0.5,
                0,
                this.sampleCanvasA,
                this.sampleCtxA,
                this.lumA
              );
              this.drawDotGrid(this.lumA, null, 0, 0, 1, 0, 1);
            } else {
              const elapsedSec = (performance.now() - this.startTime) / 1000;
              this.timeOffsetSec = POSE_START_OFFSETS[idx] - (elapsedSec % TOTAL_CYCLE_DURATION);
            }
          }
        });
      });
    }

    resize() {
      const rect = this.stageEl.getBoundingClientRect();
      const width = Math.max(300, Math.floor(rect.width));
      const height = Math.max(180, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (width === this.width && height === this.height && dpr === this.dpr && this.cols > 0) {
        return;
      }

      this.width = width;
      this.height = height;
      this.dpr = dpr;

      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Edge-to-edge dense LED matrix grid
      const targetStep = clamp(Math.round(width / 210), 5, 7);
      this.cellStep = targetStep;
      this.cols = Math.ceil(width / this.cellStep) + 1;
      this.rows = Math.floor((height - 10) / this.cellStep);
      this.originX = 0;
      this.originY = (height - (this.rows - 1) * this.cellStep) * 0.5;

      this.sampleCanvasA.width = this.cols;
      this.sampleCanvasA.height = this.rows;
      this.sampleCanvasB.width = this.cols;
      this.sampleCanvasB.height = this.rows;

      const total = this.cols * this.rows;
      this.lumA = new Float32Array(total);
      this.lumB = new Float32Array(total);
      this.seedPhase = new Float32Array(total);
      this.seedSpeed = new Float32Array(total);
      this.seedOrder = new Float32Array(total);
      this.seedRose = new Float32Array(total);
      this.seedScatterX = new Float32Array(total);
      this.seedScatterY = new Float32Array(total);
      this.rowGlitchOffset = new Float32Array(this.rows);
      this.rowGlitchIntensity = new Float32Array(this.rows);

      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          const i = r * this.cols + c;
          this.seedPhase[i] = hash2D(c, r, 1) * Math.PI * 2;
          this.seedSpeed[i] = 0.75 + hash2D(c, r, 2) * 1.15;
          this.seedOrder[i] = hash2D(c, r, 3);
          this.seedRose[i] = hash2D(c, r, 4);
          this.seedScatterX[i] = (hash2D(c, r, 5) - 0.5) * 2;
          this.seedScatterY[i] = (hash2D(c, r, 6) - 0.5) * 2;
        }
      }

      if (this.isReady && this.prefersReducedMotion) {
        this.renderStaticReducedMotion();
      }
    }

    async init() {
      try {
        const images = await Promise.all(POSE_SOURCES.map((p) => loadImage(p.src)));
        this.assets = images.map((img, idx) => preparePoseAsset(img, POSE_SOURCES[idx].splitHands));
        this.isReady = true;

        if (this.prefersReducedMotion) {
          this.updatePoseIndicator(1);
          this.renderStaticReducedMotion();
          return;
        }

        this.startTime = performance.now();
        this.loop = this.loop.bind(this);
        this.rafId = requestAnimationFrame(this.loop);
      } catch (err) {
        console.error("EverBond dot-matrix hands failed to load source photographs:", err);
      }
    }

    updatePoseIndicator(poseIndex) {
      if (this.activePoseUI === poseIndex) return;
      this.activePoseUI = poseIndex;
      this.poseStepEls.forEach((el) => {
        const idx = Number(el.getAttribute("data-pose-index"));
        el.classList.toggle("is-active", idx === poseIndex);
      });
    }

    renderStaticReducedMotion() {
      samplePoseLuminance(
        this.assets[1],
        1,
        0.5,
        0,
        this.sampleCanvasA,
        this.sampleCtxA,
        this.lumA
      );
      this.drawDotGrid(this.lumA, null, 0, 0, 1, 0, 1);
    }

    loop(now) {
      const elapsedSec = (now - this.startTime) / 1000;
      const { assemblyProgress, segment, localT } = getTimelineState(elapsedSec, this.timeOffsetSec);

      if (segment.type === "pose") {
        this.updatePoseIndicator(segment.poseIndex);
        samplePoseLuminance(
          this.assets[segment.poseIndex],
          segment.poseIndex,
          localT,
          elapsedSec,
          this.sampleCanvasA,
          this.sampleCtxA,
          this.lumA
        );

        const contactWarmth =
          segment.poseIndex === 1
            ? 0.9 + Math.sin(elapsedSec * 1.8) * 0.1
            : segment.poseIndex === 2
              ? 0.72
              : smoothstep(0.5, 1, localT) * 0.55;

        this.drawDotGrid(this.lumA, null, 0, 0, assemblyProgress, elapsedSec, contactWarmth);
      } else {
        const displayPose = localT < 0.5 ? segment.from : segment.to;
        this.updatePoseIndicator(displayPose);

        samplePoseLuminance(
          this.assets[segment.from],
          segment.from,
          1,
          elapsedSec,
          this.sampleCanvasA,
          this.sampleCtxA,
          this.lumA
        );
        samplePoseLuminance(
          this.assets[segment.to],
          segment.to,
          0,
          elapsedSec,
          this.sampleCanvasB,
          this.sampleCtxB,
          this.lumB
        );

        const blendT = smootherstep(0.08, 0.92, localT);
        const glitchStrength = Math.pow(Math.sin(Math.PI * localT), 1.35);
        const contactWarmth = lerp(
          segment.from === 1 ? 0.9 : 0.5,
          segment.to === 1 ? 0.9 : 0.5,
          blendT
        );

        this.drawDotGrid(
          this.lumA,
          this.lumB,
          blendT,
          glitchStrength,
          assemblyProgress,
          elapsedSec,
          contactWarmth
        );
      }

      this.rafId = requestAnimationFrame(this.loop);
    }

    drawDotGrid(lumA, lumB, blendT, glitchStrength, assemblyProgress, elapsedSec, contactWarmth) {
      const ctx = this.ctx;
      const cols = this.cols;
      const rows = this.rows;
      const step = this.cellStep;
      const originX = this.originX;
      const originY = this.originY;
      const maxRadius = step * 0.445;

      // Clear transparently over the soft blush-pink hero canvas
      ctx.clearRect(0, 0, this.width, this.height);

      const glitchTick = Math.floor(elapsedSec * 14);
      const hasGlitch = glitchStrength > 0.015;
      if (hasGlitch) {
        for (let r = 0; r < rows; r++) {
          const band = Math.floor(r / 3);
          const rowRoll = hash2D(band, glitchTick, 19);
          const triggerThreshold = 1 - glitchStrength * 0.62;
          if (rowRoll > triggerThreshold) {
            const dir = hash2D(r, glitchTick, 23) > 0.5 ? 1 : -1;
            const mag = (1.5 + hash2D(band, glitchTick, 29) * 8.5) * glitchStrength;
            this.rowGlitchOffset[r] = dir * mag;
            this.rowGlitchIntensity[r] = glitchStrength * (0.55 + 0.45 * hash2D(r, glitchTick, 31));
          } else {
            this.rowGlitchOffset[r] = 0;
            this.rowGlitchIntensity[r] = 0;
          }
        }
      }

      const [lR, lG, lB] = PALETTE.roseLeftRGB;
      const [rR, rG, rB] = PALETTE.plumRightRGB;
      const [sR, sG, sB] = PALETTE.sparkRoseRGB;

      const centerX = this.width * 0.5;
      const centerY = this.height * 0.5;
      const contactRadius = Math.min(this.width * 0.14, 170);
      const pointerActive = this.pointer.active;
      const ptrX = this.pointer.x;
      const ptrY = this.pointer.y;
      const flickerTick = Math.floor(elapsedSec * 9);
      const isAssembling = assemblyProgress < 0.999;

      for (let r = 0; r < rows; r++) {
        const yBase = originY + r * step;
        const rowShiftCols = hasGlitch ? Math.round(this.rowGlitchOffset[r]) : 0;
        const rowGlitch = hasGlitch ? this.rowGlitchIntensity[r] : 0;
        const rowIndexOffset = r * cols;

        for (let c = 0; c < cols; c++) {
          const idx = rowIndexOffset + c;
          const sampleCol = rowShiftCols !== 0 ? clamp(c - rowShiftCols, 0, cols - 1) : c;
          const sampleIdx = rowIndexOffset + sampleCol;

          let darkness;
          if (lumB !== null) {
            const dotWave = (c / cols) * 0.35 + this.seedOrder[idx] * 0.65;
            const localBlend = smoothstep(dotWave * 0.42, dotWave * 0.42 + 0.58, blendT);
            darkness = lerp(lumA[sampleIdx], lumB[sampleIdx], localBlend);

            if (hasGlitch) {
              const dissolveDip = Math.sin(Math.PI * localBlend) * glitchStrength;
              if (this.seedOrder[idx] < dissolveDip * 0.56) {
                darkness *= 0.16;
              }
            }
          } else {
            darkness = lumA[sampleIdx];
          }

          if (darkness < 0.03) continue;

          // 2-second initial dot assembly from outer edges inward
          let assembleScale = 1;
          let assembleOffsetX = 0;
          let assembleOffsetY = 0;
          if (isAssembling) {
            const distFromEdge = Math.min(c / cols, 1 - c / cols) * 2;
            const threshold = distFromEdge * 0.45 + this.seedOrder[idx] * 0.45;
            const dotReveal = smootherstep(threshold, threshold + 0.35, assemblyProgress);
            if (dotReveal <= 0.01) continue;
            assembleScale = dotReveal;
            const drift = (1 - dotReveal) * 26;
            assembleOffsetX = this.seedScatterX[idx] * drift;
            assembleOffsetY = this.seedScatterY[idx] * drift;
          }

          const shimmer = Math.sin(elapsedSec * this.seedSpeed[idx] * 2.1 + this.seedPhase[idx]);
          const microFlicker = hash2D(c, r, flickerTick) > 0.985 ? 0.68 : 1;

          let px = originX + c * step + assembleOffsetX;
          let py = yBase + assembleOffsetY;

          if (hasGlitch) {
            const scatterMag = (glitchStrength * 5.2 + rowGlitch * 4.0) * (1 - darkness * 0.35);
            px += this.seedScatterX[idx] * scatterMag;
            py += this.seedScatterY[idx] * scatterMag * 0.42;
          }

          let pointerBoost = 0;
          if (pointerActive) {
            const dx = px - ptrX;
            const dy = py - ptrY;
            const distSq = dx * dx + dy * dy;
            if (distSq < 9500) {
              pointerBoost = (1 - Math.sqrt(distSq) / 98) * 0.16;
            }
          }

          const radius = clamp(
            (0.55 + darkness * (maxRadius - 0.55)) *
              (1 + shimmer * 0.085 + pointerBoost) *
              assembleScale,
            0.45,
            maxRadius * 1.08
          );

          // Dual-tone left rose-pink hand -> right deep plum hand (seamless blend at center touchpoint)
          const horizT = smoothstep(0.42, 0.58, c / cols);
          let dotR = Math.round(lerp(lR, rR, horizT));
          let dotG = Math.round(lerp(lG, rG, horizT));
          let dotB = Math.round(lerp(lB, rB, horizT));

          // Delicate warm rose spark right where fingertips approach/touch or during glitch dissolve
          const distCenter = Math.hypot(px - centerX, py - centerY);
          const inContact = clamp(1 - distCenter / contactRadius, 0, 1);
          if (
            (inContact > 0.35 && this.seedRose[idx] < inContact * contactWarmth * 0.24) ||
            (hasGlitch && rowGlitch > 0.38 && this.seedRose[idx] > 0.88)
          ) {
            dotR = sR;
            dotG = sG;
            dotB = sB;
          }

          const alpha = clamp(
            (0.28 + darkness * 0.72) * (0.94 + shimmer * 0.06) * microFlicker * assembleScale,
            0.08,
            0.96
          );

          ctx.fillStyle = `rgba(${dotR}, ${dotG}, ${dotB}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    const canvas = document.getElementById("dotMatrixCanvas");
    const stageEl = document.getElementById("handsStage");
    if (canvas && stageEl) {
      window.everBondHands = new DotMatrixHands(canvas, stageEl);
    }
  });
})();
