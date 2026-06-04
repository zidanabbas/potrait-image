"use strict";

/* ── CONFIG ────────────────────────────────────────────────── */
const CFG = {
  /* Image paths to try in order */
  portraitSources: [
    "potrait.jpg",
    "potrait.jpeg",
    "potrait.png",
    "potrait.webp",
    "portrait.jpg",
    "portrait.jpeg",
    "portrait.png",
    "portrait.webp",
    "photo.jpg",
    "photo.jpeg",
    "photo.png",
    "image.jpg",
  ],

  duration: 22000, // total drawing time in ms (22 seconds)
  revStrokes: 1200, // reveal brush strokes (more for full-screen coverage)
  sktStrokes: 260,  // sketch ghost strokes
  particles: 52,    // floating particle count

  /* Phase timing (0–1 normalized) */
  sketchEnd: 0.22, // sketch strokes complete by this point
  revealStart: 0.1, // portrait reveal begins at this point
};

/* ── DOM REFS ──────────────────────────────────────────────── */
const gate = document.getElementById("gate");
const pCanvas = document.getElementById("portrait-canvas");
const ptCanvas = document.getElementById("particles-canvas");
const grCanvas = document.getElementById("grain-canvas");
const musicBtn = document.getElementById("music-btn");
const barsEl = document.getElementById("bars");
const mLabel = document.getElementById("m-label");
const progressEl = document.getElementById("progress");
const audioEl = document.getElementById("audio");

/* ── UTILITY ───────────────────────────────────────────────── */
const rnd = () => Math.random();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* Draw an image/canvas onto a 2D context with object-fit: cover */
function drawCover(ctx, img, dx, dy, dw, dh) {
  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  if (!sw || !sh) return;

  const imgRatio = sw / sh;
  const cvRatio = dw / dh;
  let sx, sy, sw2, sh2;

  if (imgRatio > cvRatio) {
    sh2 = sh;
    sw2 = sh * cvRatio;
    sx = (sw - sw2) / 2;
    sy = 0;
  } else {
    sw2 = sw;
    sh2 = sw / cvRatio;
    sx = 0;
    sy = (sh - sh2) / 2;
  }

  ctx.drawImage(img, sx, sy, sw2, sh2, dx, dy, dw, dh);
}

/* ================================================================
   PORTRAIT DRAWER
   Reveals the portrait through accumulated brush strokes on a
   mask canvas using canvas compositing (destination-in).
   Three layers:
     1. Sketch overlay  — ghost pencil lines fade in/out
     2. Reveal mask     — brush strokes accumulate to unmask image
     3. Pencil-tip glow — small light follows the current stroke
   ================================================================ */
class PortraitDrawer {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext("2d");

    /* Off-screen buffers */
    this.maskCv = this._makeCanvas(); // accumulates reveal strokes
    this.maskCtx = this.maskCv.getContext("2d");
    this.compCv = this._makeCanvas(); // compositing scratch buffer
    this.compCtx = this.compCv.getContext("2d");
    this.sktCv = this._makeCanvas(); // sketch ghost overlay
    this.sktCtx = this.sktCv.getContext("2d");

    this.img = null;
    this.ready = false;
    this.strokes = []; // reveal strokes (ordered center→edge)
    this.sktPaths = []; // sketch ghost strokes
    this.drawn = 0; // reveal strokes applied to mask so far
    this.sktDrawn = 0; // sketch strokes drawn so far
    this.w = this.h = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  }

  _makeCanvas() {
    return document.createElement("canvas");
  }

  async init() {
    const rect = this.cv.parentElement.getBoundingClientRect();
    this.w = Math.round(rect.width * this.dpr);
    this.h = Math.round(rect.height * this.dpr);

    /* Size all canvases identically */
    for (const c of [this.cv, this.maskCv, this.compCv, this.sktCv]) {
      c.width = this.w;
      c.height = this.h;
    }

    /* Mask starts fully black — nothing revealed */
    this.maskCtx.fillStyle = "#000";
    this.maskCtx.fillRect(0, 0, this.w, this.h);

    await this._loadImage();
    this._generateStrokes();
    this._renderFrame(0);
  }

  /* ── Image loading ──────────────────────────────────────── */
  async _loadImage() {
    for (const src of CFG.portraitSources) {
      try {
        this.img = await this._fetchImage(src);
        this.ready = true;
        return;
      } catch (_) {
        /* try next source */
      }
    }
    /* Fallback: procedural silhouette */
    this._buildPlaceholder();
  }

  _fetchImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = reject;
      /* Reject after 4s so we fall through to the next source */
      setTimeout(reject, 4000);
      img.src = src;
    });
  }

  /* Creates a soft head/shoulders silhouette when no image is found */
  _buildPlaceholder() {
    const c = this._makeCanvas();
    c.width = this.w;
    c.height = this.h;
    const x = c.getContext("2d");

    x.fillStyle = "#080808";
    x.fillRect(0, 0, this.w, this.h);

    const cx = this.w * 0.5;

    /* Head */
    const headY = this.h * 0.35;
    const hg = x.createRadialGradient(cx, headY, 0, cx, headY, this.w * 0.29);
    hg.addColorStop(0, "rgba(215, 205, 190, 0.94)");
    hg.addColorStop(0.52, "rgba(160, 150, 138, 0.62)");
    hg.addColorStop(0.82, "rgba(90, 84, 78, 0.22)");
    hg.addColorStop(1, "transparent");
    x.beginPath();
    x.ellipse(cx, headY, this.w * 0.21, this.h * 0.255, 0, 0, Math.PI * 2);
    x.fillStyle = hg;
    x.fill();

    /* Neck */
    const neckG = x.createLinearGradient(
      cx - 18,
      headY + this.h * 0.22,
      cx + 18,
      headY + this.h * 0.34,
    );
    neckG.addColorStop(0, "rgba(185, 175, 162, 0.55)");
    neckG.addColorStop(1, "rgba(130, 122, 112, 0.2)");
    x.fillStyle = neckG;
    x.fillRect(
      cx - this.w * 0.04,
      headY + this.h * 0.22,
      this.w * 0.08,
      this.h * 0.12,
    );

    /* Shoulders */
    const sy = this.h * 0.74;
    const sg = x.createRadialGradient(cx, sy, 0, cx, sy, this.w * 0.52);
    sg.addColorStop(0, "rgba(178, 168, 155, 0.65)");
    sg.addColorStop(0.65, "rgba(105, 98, 90, 0.22)");
    sg.addColorStop(1, "transparent");
    x.beginPath();
    x.ellipse(cx, sy, this.w * 0.46, this.h * 0.185, 0, 0, Math.PI * 2);
    x.fillStyle = sg;
    x.fill();

    this.img = c;
    this.ready = true;
  }

  /* ── Stroke generation ──────────────────────────────────── */
  _generateStrokes() {
    this._generateRevealStrokes();
    this._generateSketchStrokes();
  }

  /*
   * Reveal strokes sweep from top to bottom across the full canvas,
   * like an artist drawing from edge to edge. Each stroke is roughly
   * horizontal (hatching), building up coverage row by row.
   * Early strokes are broad; late strokes are fine detail passes.
   * A second pass fills any remaining gaps at the end.
   */
  _generateRevealStrokes() {
    const { w, h } = this;
    const N = CFG.revStrokes;

    /* First pass: main top-to-bottom sweep strokes */
    const mainCount = Math.floor(N * 0.82);
    for (let i = 0; i < mainCount; i++) {
      const t = i / mainCount; // 0 = top, 1 = bottom

      /* Drawing front descends top → bottom with slight scatter */
      const frontY  = t * h;
      const scatter = h * 0.07;
      const ox = rnd() * w;
      const oy = frontY + (rnd() - 0.5) * scatter * 2;

      /* Strokes are mostly horizontal — like shading hatches */
      const angle = (rnd() - 0.5) * Math.PI * 0.45;

      const len = t < 0.45
        ? 90  + rnd() * 160   /* broad opening strokes */
        : t < 0.78
          ? 45 + rnd() * 100  /* medium mid strokes */
          : 20 + rnd() * 60;  /* fine closing strokes */

      const wid = t < 0.4
        ? 14 + rnd() * 26
        : t < 0.72
          ? 6  + rnd() * 14
          : 2.5 + rnd() * 7;

      const path = this._buildPath(ox, oy, angle, len, 0.3 + t * 0.2);
      this.strokes.push({ path, w: wid, op: 0.28 + rnd() * 0.72 });
    }

    /* Second pass: gap-fill strokes scattered randomly across the canvas.
       These run during the last 18% of the animation to ensure full
       coverage on large screens. */
    const fillCount = N - mainCount;
    for (let i = 0; i < fillCount; i++) {
      const t = i / fillCount;
      const ox = rnd() * w;
      const oy = rnd() * h;
      const angle = (rnd() - 0.5) * Math.PI * 0.6;
      const len = 30 + rnd() * 80;
      const wid = 3 + rnd() * 10;
      const path = this._buildPath(ox, oy, angle, len, 0.45);
      this.strokes.push({ path, w: wid, op: 0.35 + rnd() * 0.65 });
    }
  }

  /* Light ghost lines drawn early that suggest form before the reveal */
  _generateSketchStrokes() {
    const { w, h } = this;
    for (let i = 0; i < CFG.sktStrokes; i++) {
      const ox = rnd() * w;
      const oy = rnd() * h;
      const path = this._buildPath(
        ox,
        oy,
        (rnd() - 0.5) * Math.PI * 2,
        12 + rnd() * 42,
        0.95,
      );
      this.sktPaths.push({
        path,
        w: 0.35 + rnd() * 1.15,
        op: 0.04 + rnd() * 0.11,
      });
    }
  }

  /* Builds a curved path: organic, hand-drawn feel via random angle drift */
  _buildPath(x, y, angle, length, curvature) {
    const pts = [];
    const steps = Math.max(3, Math.floor(length / 9));
    let cx = x,
      cy = y,
      dir = angle;

    for (let i = 0; i <= steps; i++) {
      pts.push({ x: cx, y: cy });
      dir += (rnd() - 0.5) * curvature;
      const step = length / steps;
      cx += Math.cos(dir) * step;
      cy += Math.sin(dir) * step;
    }
    return pts;
  }

  /* ── Per-frame update ───────────────────────────────────── */
  /*
   * Called each animation frame with progress 0→1.
   * - Adds newly needed strokes to the mask (incremental — never
   *   redraws previous strokes, only appends new ones).
   * - Adds sketch ghost strokes up to CFG.sketchEnd.
   * - Composites final frame.
   */
  update(progress) {
    /* How far along the reveal is (starts at revealStart) */
    const revP = clamp(
      (progress - CFG.revealStart) / (1 - CFG.revealStart),
      0,
      1,
    );

    /* Apply new reveal strokes to mask */
    const revTarget = Math.floor(revP * this.strokes.length);
    while (this.drawn < revTarget) {
      this._applyStrokeToMask(this.strokes[this.drawn], this.maskCtx);
      this.drawn++;
    }

    /* Apply new sketch ghost strokes */
    const sktRatio = clamp(progress / CFG.sketchEnd, 0, 1);
    const sktTarget = Math.floor(sktRatio * this.sktPaths.length);
    while (this.sktDrawn < sktTarget) {
      this._applyStrokeToSketch(this.sktPaths[this.sktDrawn]);
      this.sktDrawn++;
    }

    this._renderFrame(progress);
  }

  _applyStrokeToMask(stroke, targetCtx) {
    const pts = stroke.path;
    if (pts.length < 2) return;
    const D = this.dpr;

    targetCtx.save();
    targetCtx.globalCompositeOperation = "source-over";
    targetCtx.strokeStyle = `rgba(255,255,255,${stroke.op})`;
    targetCtx.lineWidth = stroke.w * D;
    targetCtx.lineCap = "round";
    targetCtx.lineJoin = "round";
    targetCtx.beginPath();
    targetCtx.moveTo(pts[0].x, pts[0].y);

    /* Smooth quadratic bezier through points */
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) * 0.5;
      const my = (pts[i].y + pts[i + 1].y) * 0.5;
      targetCtx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    targetCtx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    targetCtx.stroke();
    targetCtx.restore();
  }

  _applyStrokeToSketch(stroke) {
    const pts = stroke.path;
    if (pts.length < 2) return;
    const D = this.dpr;

    this.sktCtx.save();
    this.sktCtx.strokeStyle = `rgba(205, 198, 188, ${stroke.op})`;
    this.sktCtx.lineWidth = stroke.w * D;
    this.sktCtx.lineCap = "round";
    this.sktCtx.beginPath();
    this.sktCtx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) this.sktCtx.lineTo(pts[i].x, pts[i].y);
    this.sktCtx.stroke();
    this.sktCtx.restore();
  }

  /* ── Compositing & render ───────────────────────────────── */
  _renderFrame(progress) {
    const { ctx, compCtx, compCv, w, h } = this;

    /* 1. Composite: portrait image clipped through mask → compCv */
    compCtx.clearRect(0, 0, w, h);
    if (this.ready && this.img) {
      /* Slight desaturation at start, full tone by end */
      const grayPct = Math.round(clamp(1 - progress * 1.4, 0, 1) * 28);
      compCtx.filter = `grayscale(${grayPct}%) brightness(${0.84 + progress * 0.17})`;
      drawCover(compCtx, this.img, 0, 0, w, h);
      compCtx.filter = "none";

      /* Mask: show only where mask canvas is bright */
      compCtx.globalCompositeOperation = "destination-in";
      compCtx.drawImage(this.maskCv, 0, 0);
      compCtx.globalCompositeOperation = "source-over";
    }

    /* 2. Render to main canvas */
    ctx.fillStyle = "#060606";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(compCv, 0, 0);

    /* 3. Sketch ghost overlay
     *    Fades in during 0→sketchEnd, then fades out by sketchEnd + 0.28 */
    const sktIn = clamp(progress / CFG.sketchEnd, 0, 1);
    const sktOut = clamp(1 - (progress - CFG.sketchEnd) / 0.28, 0, 1);
    const sktAlph = sktIn * sktOut * 0.72;

    if (sktAlph > 0.01) {
      ctx.save();
      ctx.globalAlpha = sktAlph;
      ctx.drawImage(this.sktCv, 0, 0);
      ctx.restore();
    }

    /* 4. Final reveal: full portrait fades in during the last 15%
     *    so every pixel is visible even if a few stroke gaps remain. */
    if (progress > 0.85 && this.ready && this.img) {
      const t      = (progress - 0.85) / 0.15;
      const eased  = t * t * (3 - 2 * t); // smoothstep
      ctx.save();
      ctx.globalAlpha = eased * 0.88;
      ctx.filter = `brightness(${0.84 + progress * 0.17})`;
      drawCover(ctx, this.img, 0, 0, w, h);
      ctx.filter = "none";
      ctx.restore();
    }

    /* 5. Pencil-tip glow — follows the leading edge of current stroke */
    if (progress > 0.01 && progress < 0.97 && this.drawn > 0) {
      this._drawPencilGlow();
    }
  }

  _drawPencilGlow() {
    const s = this.strokes[this.drawn - 1];
    if (!s) return;
    const last = s.path[s.path.length - 1];
    const D = this.dpr;

    const g = this.ctx.createRadialGradient(
      last.x,
      last.y,
      0,
      last.x,
      last.y,
      7 * D,
    );
    g.addColorStop(0, "rgba(255, 252, 230, 0.92)");
    g.addColorStop(0.38, "rgba(255, 248, 200, 0.28)");
    g.addColorStop(1, "rgba(255, 248, 200, 0)");

    this.ctx.beginPath();
    this.ctx.arc(last.x, last.y, 7 * D, 0, Math.PI * 2);
    this.ctx.fillStyle = g;
    this.ctx.fill();
  }
}

/* ================================================================
   PARTICLE SYSTEM
   Slow-rising dust motes that drift upward in the scene.
   ================================================================ */
class ParticleSystem {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext("2d");
    this.pts = [];
    this._resize();
    for (let i = 0; i < CFG.particles; i++) this.pts.push(this._spawn(true));
  }

  _spawn(scatter = false) {
    const { W, H } = this;
    return {
      x: scatter ? rnd() * W : W * (0.18 + rnd() * 0.64),
      y: scatter ? rnd() * H : H + 8,
      r: 0.45 + rnd() * 1.5,
      vx: (rnd() - 0.5) * 0.11,
      vy: -(0.07 + rnd() * 0.22),
      op: 0,
      maxOp: 0.04 + rnd() * 0.18,
      fi: 0.0018 + rnd() * 0.0025 /* fade-in speed */,
      fo: 0.001 + rnd() * 0.0018 /* fade-out speed */,
      life: 0,
      maxL: 380 + rnd() * 750,
      fading: false,
    };
  }

  tick() {
    const { ctx, cv, pts } = this;
    ctx.clearRect(0, 0, cv.width, cv.height);

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      p.x += p.vx;
      p.y += p.vy;
      p.life++;

      if (p.life > p.maxL * 0.62 && !p.fading) p.fading = true;

      if (p.fading) {
        p.op = Math.max(0, p.op - p.fo);
      } else {
        p.op = Math.min(p.maxOp, p.op + p.fi);
      }

      if (p.op <= 0 || p.y < -10) {
        pts[i] = this._spawn(false);
        continue;
      }

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(202, 194, 182, ${p.op})`;
      ctx.fill();
    }
  }

  _resize() {
    this.W = this.cv.width = window.innerWidth;
    this.H = this.cv.height = window.innerHeight;
  }

  resize() {
    this._resize();
  }
}

/* ================================================================
   FILM GRAIN
   Rendered at half resolution (larger pixel grain = more cinematic).
   Cycles through pre-generated frames for efficiency.
   ================================================================ */
class FilmGrain {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext("2d");
    this.frames = [];
    this.idx = 0;
    this._resize();
    this._pregenFrames(8);
  }

  _resize() {
    /* Half-res intentional: larger grain pixels read as film grain */
    this.W = this.cv.width = Math.ceil(window.innerWidth / 2);
    this.H = this.cv.height = Math.ceil(window.innerHeight / 2);
    this.cv.style.width = window.innerWidth + "px";
    this.cv.style.height = window.innerHeight + "px";
  }

  _pregenFrames(count) {
    this.frames = [];
    for (let f = 0; f < count; f++) {
      const img = this.ctx.createImageData(this.W, this.H);
      const data = img.data;
      for (let i = 0; i < data.length; i += 4) {
        const v = (rnd() * 255) | 0;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = rnd() > 0.5 ? (20 + rnd() * 30) | 0 : 0;
      }
      this.frames.push(img);
    }
  }

  tick() {
    this.ctx.putImageData(this.frames[this.idx % this.frames.length], 0, 0);
    this.idx++;
  }

  resize() {
    this._resize();
    this._pregenFrames(8);
  }
}

/* ================================================================
   AUDIO MANAGER
   Smooth fade-in on first play. Toggle mute support.
   ================================================================ */
class AudioManager {
  constructor(el) {
    this.el = el;
    this.playing = false;
    this.muted = false;
    this._vol = 0.42;
  }

  async play() {
    if (this.playing) return;
    this.el.volume = 0;
    try {
      await this.el.play();
      this.playing = true;
      this._fadeIn();
    } catch (_) {
      /* Autoplay blocked — music indicator still shows (silent) */
    }
  }

  _fadeIn() {
    const t0 = performance.now();
    const FADE = 5500; /* 5.5 second fade-in */
    const step = (now) => {
      const p = clamp((now - t0) / FADE, 0, 1);
      this.el.volume = p * this._vol;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  toggle() {
    if (!this.playing) return false;
    this.muted = !this.muted;
    this.el.volume = this.muted ? 0 : this._vol;
    return this.muted;
  }
}

/* ================================================================
   MAIN CONTROLLER
   ================================================================ */
const drawer = new PortraitDrawer(pCanvas);
const ptcls = new ParticleSystem(ptCanvas);
const grain = new FilmGrain(grCanvas);
const audiomgr = new AudioManager(audioEl);

let started = false;
let drawRaf = 0;
let ptclRaf = 0;
let grainTimer = 0;
let startTs = 0;

/* Start portrait loading immediately (quietly in background) */
const drawerReady = drawer.init();

/* ── Particle loop ──────────────────────────────────────── */
function particleLoop() {
  ptcls.tick();
  ptclRaf = requestAnimationFrame(particleLoop);
}

/* ── Drawing animation loop ─────────────────────────────── */
function drawingLoop(ts) {
  if (!startTs) startTs = ts;

  const progress = clamp((ts - startTs) / CFG.duration, 0, 1);

  drawer.update(progress);
  progressEl.style.width = progress * 100 + "%";

  if (progress < 1) {
    drawRaf = requestAnimationFrame(drawingLoop);
  } else {
    /* Drawing complete — fade out progress bar */
    setTimeout(() => {
      progressEl.style.opacity = "0";
    }, 1200);
  }
}

/* ── First interaction ──────────────────────────────────── */
async function begin() {
  if (started) return;
  started = true;

  /* Dissolve the gate screen */
  gate.classList.add("out");

  /* Start music (browser requires user gesture first) */
  audiomgr.play();

  /* Show music toggle after a graceful delay */
  setTimeout(() => musicBtn.classList.add("show"), 3500);

  /* Ensure portrait is loaded before starting the draw */
  await drawerReady;

  /* Film grain at ~12 fps (cinematic rhythm) */
  grain.tick();
  grainTimer = setInterval(() => grain.tick(), 83);

  /* Particles */
  particleLoop();

  /* Drawing starts after gate has dissolved */
  setTimeout(() => requestAnimationFrame(drawingLoop), 1500);
}

/* ── Music toggle ───────────────────────────────────────── */
musicBtn.addEventListener("click", () => {
  const isMuted = audiomgr.toggle();
  barsEl.classList.toggle("off", isMuted);
  mLabel.textContent = isMuted ? "muted" : "playing";
});

/* ── Gate triggers ──────────────────────────────────────── */
gate.addEventListener("click", begin);
gate.addEventListener("touchstart", begin, { passive: true });
/* Keyboard fallback */
document.addEventListener(
  "keydown",
  (e) => {
    if (!started && (e.key === "Enter" || e.key === " ")) begin();
  },
  { once: true },
);

/* ── Resize ─────────────────────────────────────────────── */
window.addEventListener("resize", () => {
  ptcls.resize();
  grain.resize();
  /* Portrait canvas resize would need full re-init; skip for perf */
});
