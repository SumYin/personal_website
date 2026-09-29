/* Playground — interactive effect registry.
   Each effect attaches to a card via its data-fx attribute (see attachCard).
   Registry:
     - 'lorenz-attractor' — animated Lorenz strange attractor (canvas)
     - 'vector-field'     — field lines that bend toward the cursor (canvas)
     - 'molecules'        — molecules drawn from atom/bond tables (canvas)
     - 'terminal-cli'     — a self-typing fake terminal (DOM)
     - 'game-of-life'     — Conway's cellular automaton (canvas)
     - 'boids'            — Reynolds flocking simulation (canvas)
     - 'harmonograph'     — damped Lissajous curves (canvas)
*/

(function () {
  'use strict';

  const registry = {
    'vector-field': createVectorFieldEffect,
    'molecules': createMoleculesEffect,
    'lorenz-attractor': createLorenzAttractorEffect,
    'terminal-cli': createTerminalCliEffect,
    'game-of-life': createGameOfLifeEffect,
    'boids': createBoidsEffect,
    'harmonograph': createHarmonographEffect,
  };

  // Exposed so the Playground modal can mount a live preview of an effect.
  window.PlaygroundEffects = registry;

  const controllers = new WeakMap();

  // -------------------------
  // Shared helpers
  // -------------------------

  function parseRgbTriplet(cssValue) {
    const parts = String(cssValue).trim().split(',').map(p => Number(p.trim())).filter(n => Number.isFinite(n));
    if (parts.length >= 3) return [parts[0], parts[1], parts[2]];
    return [0, 0, 0];
  }

  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp01(x) { return Math.max(0, Math.min(1, x)); }

  // Theme colors (neobrutalist palette)
  const NEO_PRIMARY  = [34, 197, 94];   // #22c55e green
  const NEO_DANGER   = [239, 68, 68];   // red
  const NEO_WARNING  = [234, 179, 8];   // yellow
  const NEO_SUCCESS  = [34, 197, 94];   // green
  const NEO_BLUE     = [33, 150, 243];  // #2196f3
  const NEO_BLACK    = [26, 26, 26];    // body text
  const NEO_BG       = [245, 240, 232]; // cream bg

  function rgba(rgb, a) {
    return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;
  }

  // -------------------------
  // Card attachment
  // -------------------------

  function attachCard(card) {
    const fxName = (card.dataset.fx || '').trim();
    const factory = registry[fxName];
    if (!factory) return;

    function ensureController() {
      let ctrl = controllers.get(card);
      if (!ctrl) {
        ctrl = factory(card);
        controllers.set(card, ctrl);
      }
      return ctrl;
    }

    const shouldTrackMove = fxName === 'vector-field';

    card.addEventListener('mouseenter', (evt) => {
      const ctrl = ensureController();
      if (ctrl && ctrl.onEnter) ctrl.onEnter(evt);
    });

    if (shouldTrackMove) {
      card.addEventListener('mousemove', (evt) => {
        const ctrl = controllers.get(card);
        if (ctrl && ctrl.onMove) ctrl.onMove(evt);
      });
    }

    if (card.classList.contains('fx-force-active')) {
      const ctrl = ensureController();
      if (ctrl && ctrl.onEnter) ctrl.onEnter();
    }

    card.addEventListener('mouseleave', (evt) => {
      if (card.classList.contains('fx-force-active')) return;
      const ctrl = controllers.get(card);
      if (ctrl && ctrl.onLeave) ctrl.onLeave(evt);
    });
  }

  function init() {
    const cards = document.querySelectorAll('[data-fx]');
    if (!cards.length) return;
    for (const card of cards) attachCard(card);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // =========================================================================
  // Effect: vector-field (Physics)
  // =========================================================================

  function createVectorFieldEffect(card) {
    const canvas = card.querySelector('canvas.fx-canvas');
    if (!canvas) return {};

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return {};

    const primaryRgb = NEO_PRIMARY;
    const dangerRgb = NEO_DANGER;

    let running = false;
    let rafId = 0;
    let lastTs = 0;
    let cursorX = 0;
    let cursorY = 0;
    let hasCursor = false;
    let dpr = 1;
    let clearTimer = null;

    let points = [];
    let width = 0;
    let height = 0;

    const config = {
      spacing: 17,
      segmentLength: 7,
      lineWidth: 1,
      alpha: 0.55,
      maxFps: 40,
    };

    function resize() {
      const rect = card.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);

      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      points = [];
      const pad = config.spacing * 0.5;
      for (let y = pad; y < height - pad; y += config.spacing) {
        for (let x = pad; x < width - pad; x += config.spacing) {
          const jx = (hash2(x, y) - 0.5) * 3;
          const jy = (hash2(y, x) - 0.5) * 3;
          points.push([x + jx, y + jy]);
        }
      }
    }

    function hash2(x, y) {
      const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      return s - Math.floor(s);
    }

    function noise(x, y, t) {
      const a = Math.sin(x * 0.015 + t * 0.9);
      const b = Math.cos(y * 0.015 - t * 0.7);
      const c = Math.sin((x + y) * 0.01 + t * 0.35);
      return (a * b + 0.55 * c);
    }

    function colorForDistance(dist, maxDist) {
      const t = clamp01(1 - dist / maxDist);
      const r = Math.round(lerp(primaryRgb[0], dangerRgb[0], t));
      const g = Math.round(lerp(primaryRgb[1], dangerRgb[1], t));
      const b = Math.round(lerp(primaryRgb[2], dangerRgb[2], t));
      return `rgba(${r}, ${g}, ${b}, ${config.alpha})`;
    }

    function step(ts) {
      if (!running) return;

      const minFrameMs = 1000 / config.maxFps;
      if (ts - lastTs < minFrameMs) {
        rafId = requestAnimationFrame(step);
        return;
      }
      lastTs = ts;

      ctx.clearRect(0, 0, width, height);

      const cx = hasCursor ? cursorX : width * 0.5;
      const cy = hasCursor ? cursorY : height * 0.45;

      ctx.lineWidth = config.lineWidth;
      ctx.lineCap = 'round';
      ctx.shadowBlur = 0;

      const t = ts * 0.001;
      const maxDist = Math.max(140, Math.min(width, height) * 0.75);

      for (let i = 0; i < points.length; i++) {
        const px = points[i][0];
        const py = points[i][1];

        const dx = cx - px;
        const dy = cy - py;
        const dist = Math.sqrt(dx * dx + dy * dy) + 0.0001;
        const ux = dx / dist;
        const uy = dy / dist;

        const influence = clamp01(1 - dist / maxDist);

        const n = noise(px, py, t);
        const jitter = (0.22 + 0.12 * (1 - influence)) * n;
        const angle = Math.atan2(uy, ux) + jitter;
        const vx = Math.cos(angle);
        const vy = Math.sin(angle);

        const len = config.segmentLength * (0.65 + 1.0 * influence);

        ctx.strokeStyle = colorForDistance(dist, maxDist);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + vx * len, py + vy * len);
        ctx.stroke();
      }

      rafId = requestAnimationFrame(step);
    }

    function start() {
      if (running) return;
      if (clearTimer) { clearTimeout(clearTimer); clearTimer = null; }
      resize();
      running = true;
      lastTs = 0;
      rafId = requestAnimationFrame(step);
    }

    function stop() {
      running = false;
      hasCursor = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      if (clearTimer) clearTimeout(clearTimer);
      clearTimer = setTimeout(() => {
        ctx.clearRect(0, 0, width, height);
        clearTimer = null;
      }, 260);
    }

    const ro = new ResizeObserver(() => { if (running) resize(); });
    ro.observe(card);

    return {
      onEnter: (evt) => {
        const rect = card.getBoundingClientRect();
        cursorX = evt.clientX - rect.left;
        cursorY = evt.clientY - rect.top;
        hasCursor = true;
        start();
      },
      onMove: (evt) => {
        const rect = card.getBoundingClientRect();
        cursorX = evt.clientX - rect.left;
        cursorY = evt.clientY - rect.top;
        hasCursor = true;
      },
      onLeave: () => stop(),
    };
  }

  // =========================================================================
  // Effect: molecules (Chemistry)
  // =========================================================================

  function createMoleculesEffect(card) {
    const canvas = card.querySelector('canvas.fx-canvas');
    if (!canvas) return {};

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return {};

    const primaryRgb = NEO_BLUE;
    const dangerRgb  = NEO_DANGER;
    const warningRgb = NEO_WARNING;
    const successRgb = NEO_SUCCESS;
    let bodyRgb      = NEO_BLACK;
    const pageBgRgb  = NEO_BG;

    let running = false;
    let rafId = 0;
    let lastTs = 0;
    let dpr = 1;
    let clearTimer = null;
    let width = 0;
    let height = 0;
    let molecules = [];
    let bondAlpha = 0.22;

    const config = {
      minCount: 8,
      maxCount: 14,
      pixelsPerMolecule: 6500,
      maxFps: 30,
    };

    function syncThemeColors() {
      const styles = getComputedStyle(card);
      bodyRgb = parseRgbTriplet(styles.getPropertyValue('--neo-fx-molecule-bond-rgb'));
      const themeBondAlpha = Number.parseFloat(styles.getPropertyValue('--neo-fx-molecule-bond-alpha'));
      if (Number.isFinite(themeBondAlpha)) bondAlpha = themeBondAlpha;
    }

    function desiredCount() {
      const byArea = Math.max(1, Math.round((width * height) / config.pixelsPerMolecule));
      return Math.max(config.minCount, Math.min(config.maxCount, byArea));
    }

    function resize() {
      const rect = card.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function rand(min, max) { return min + Math.random() * (max - min); }

    function elementColor(el) {
      switch (el) {
        case 'C':  return bodyRgb;
        case 'O':  return dangerRgb;
        case 'N':  return primaryRgb;
        case 'S':  return warningRgb;
        case 'Cl': return successRgb;
        case 'H':  return pageBgRgb;
        default:   return bodyRgb;
      }
    }

    function elementRadius(el) {
      const scale = 1.5;
      const base = el === 'H' ? 1.8 : 2.3;
      return base * scale;
    }

    const templates = [
      { name: 'O2',  atoms: [{ el:'O', x:-8, y:0 }, { el:'O', x:8, y:0 }], bonds: [[0,1,2]] },
      { name: 'N2',  atoms: [{ el:'N', x:-8, y:0 }, { el:'N', x:8, y:0 }], bonds: [[0,1,3]] },
      { name: 'H2',  atoms: [{ el:'H', x:-7, y:0 }, { el:'H', x:7, y:0 }], bonds: [[0,1,1]] },
      { name: 'H2O', atoms: [{ el:'O', x:0, y:0 }, { el:'H', x:-10, y:7 }, { el:'H', x:10, y:7 }], bonds: [[0,1,1],[0,2,1]] },
      { name: 'CO2', atoms: [{ el:'O', x:-14, y:0 }, { el:'C', x:0, y:0 }, { el:'O', x:14, y:0 }], bonds: [[0,1,2],[1,2,2]] },
      { name: 'CH4', atoms: [{ el:'C', x:0, y:0 }, { el:'H', x:0, y:-14 }, { el:'H', x:12, y:6 }, { el:'H', x:-12, y:6 }, { el:'H', x:0, y:14 }], bonds: [[0,1,1],[0,2,1],[0,3,1],[0,4,1]] },
      { name: 'NH3', atoms: [{ el:'N', x:0, y:-2 }, { el:'H', x:-11, y:9 }, { el:'H', x:11, y:9 }, { el:'H', x:0, y:15 }], bonds: [[0,1,1],[0,2,1],[0,3,1]] },
      { name: 'SO2', atoms: [{ el:'S', x:0, y:0 }, { el:'O', x:-13, y:6 }, { el:'O', x:13, y:6 }], bonds: [[0,1,2],[0,2,2]] },
      { name: 'HCl', atoms: [{ el:'H', x:-8, y:0 }, { el:'Cl', x:10, y:0 }], bonds: [[0,1,1]] },
      { name: 'C2H6', atoms: [
          { el:'C', x:-9, y:0 }, { el:'C', x:9, y:0 },
          { el:'H', x:-18, y:-10 }, { el:'H', x:-18, y:10 }, { el:'H', x:-9, y:-15 },
          { el:'H', x:18, y:-10 }, { el:'H', x:18, y:10 }, { el:'H', x:9, y:-15 },
        ], bonds: [[0,1,1],[0,2,1],[0,3,1],[0,4,1],[1,5,1],[1,6,1],[1,7,1]] },
      { name: 'C4H10', atoms: [
          { el:'C', x:-27, y:0 }, { el:'C', x:-9, y:0 }, { el:'C', x:9, y:0 }, { el:'C', x:27, y:0 },
          { el:'H', x:-35, y:-10 }, { el:'H', x:-35, y:10 }, { el:'H', x:-27, y:14 },
          { el:'H', x:-9, y:-14 }, { el:'H', x:-9, y:14 },
          { el:'H', x:9, y:-14 }, { el:'H', x:9, y:14 },
          { el:'H', x:35, y:-10 }, { el:'H', x:35, y:10 }, { el:'H', x:27, y:14 },
        ], bonds: [[0,1,1],[1,2,1],[2,3,1],[0,4,1],[0,5,1],[0,6,1],[1,7,1],[1,8,1],[2,9,1],[2,10,1],[3,11,1],[3,12,1],[3,13,1]] },
      { name: 'C2H5OH', atoms: [
          { el:'C', x:-10, y:0 }, { el:'C', x:4, y:0 }, { el:'O', x:17, y:-6 },
          { el:'H', x:-17, y:-8 }, { el:'H', x:-17, y:8 }, { el:'H', x:-10, y:12 },
          { el:'H', x:4, y:12 }, { el:'H', x:4, y:-12 }, { el:'H', x:24, y:-12 },
        ], bonds: [[0,1,1],[1,2,1],[0,3,1],[0,4,1],[0,5,1],[1,6,1],[1,7,1],[2,8,1]] },
      { name: 'CH3COOH', atoms: [
          { el:'C', x:-14, y:2 }, { el:'C', x:0, y:2 }, { el:'O', x:12, y:-6 }, { el:'O', x:12, y:10 },
          { el:'H', x:-22, y:-6 }, { el:'H', x:-22, y:10 }, { el:'H', x:-14, y:15 }, { el:'H', x:20, y:14 },
        ], bonds: [[0,1,1],[1,2,2],[1,3,1],[0,4,1],[0,5,1],[0,6,1],[3,7,1]] },
      { name: 'C6H6', atoms: [
          { el:'C', x:-14, y:0 }, { el:'C', x:-7, y:-12 }, { el:'C', x:7, y:-12 },
          { el:'C', x:14, y:0 }, { el:'C', x:7, y:12 }, { el:'C', x:-7, y:12 },
          { el:'H', x:-24, y:0 }, { el:'H', x:-12, y:-20 }, { el:'H', x:12, y:-20 },
          { el:'H', x:24, y:0 }, { el:'H', x:12, y:20 }, { el:'H', x:-12, y:20 },
        ], bonds: [[0,1,1],[1,2,2],[2,3,1],[3,4,2],[4,5,1],[5,0,2],[0,6,1],[1,7,1],[2,8,1],[3,9,1],[4,10,1],[5,11,1]] },
    ];

    function makeMolecule() {
      const tmpl = templates[(Math.random() * templates.length) | 0];
      const atoms = tmpl.atoms.map(a => ({
        el: a.el, x: a.x, y: a.y,
        r: elementRadius(a.el),
        c: elementColor(a.el),
      }));
      return {
        x: rand(0, width), y: rand(0, height),
        vx: rand(-12, 12), vy: rand(-12, 12),
        rot: rand(0, Math.PI * 2), vrot: rand(-0.35, 0.35),
        atoms, bonds: tmpl.bonds,
      };
    }

    function rebuild() {
      molecules = [];
      const n = desiredCount();
      for (let i = 0; i < n; i++) molecules.push(makeMolecule());
    }

    function drawBond(a, b, order) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.sqrt(dx * dx + dy * dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const sep = 2.2;
      const lines = order === 3 ? [-sep, 0, sep] : order === 2 ? [-sep * 0.75, sep * 0.75] : [0];
      for (let i = 0; i < lines.length; i++) {
        const o = lines[i];
        ctx.beginPath();
        ctx.moveTo(a.x + nx * o, a.y + ny * o);
        ctx.lineTo(b.x + nx * o, b.y + ny * o);
        ctx.stroke();
      }
    }

    function drawMolecule(m) {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.rot);

      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(bodyRgb, bondAlpha);
      for (let i = 0; i < m.bonds.length; i++) {
        const [aIdx, bIdx, order] = m.bonds[i];
        drawBond(m.atoms[aIdx], m.atoms[bIdx], order || 1);
      }

      for (let i = 0; i < m.atoms.length; i++) {
        const atom = m.atoms[i];
        const fillAlpha = atom.el === 'H' ? 0.9 : 0.65;
        ctx.fillStyle = rgba(atom.c, fillAlpha);
        ctx.beginPath();
        ctx.arc(atom.x, atom.y, atom.r, 0, Math.PI * 2);
        ctx.fill();
        if (atom.el === 'H') {
          ctx.strokeStyle = rgba(bodyRgb, bondAlpha);
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    function step(ts) {
      if (!running) return;
      const minFrameMs = 1000 / config.maxFps;
      if (ts - lastTs < minFrameMs) { rafId = requestAnimationFrame(step); return; }
      const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
      lastTs = ts;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < molecules.length; i++) {
        const m = molecules[i];
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.rot += m.vrot * dt;

        if (m.x < -24) m.x = width + 24;
        else if (m.x > width + 24) m.x = -24;
        if (m.y < -24) m.y = height + 24;
        else if (m.y > height + 24) m.y = -24;

        drawMolecule(m);
      }

      rafId = requestAnimationFrame(step);
    }

    function start() {
      if (running) return;
      if (clearTimer) { clearTimeout(clearTimer); clearTimer = null; }
      resize();
      syncThemeColors();
      rebuild();
      running = true;
      lastTs = 0;
      rafId = requestAnimationFrame(step);
    }

    function stop() {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      if (clearTimer) clearTimeout(clearTimer);
      clearTimer = setTimeout(() => {
        ctx.clearRect(0, 0, width, height);
        clearTimer = null;
      }, 260);
    }

    const ro = new ResizeObserver(() => {
      if (!running) return;
      resize();
      rebuild();
    });
    ro.observe(card);

    window.addEventListener('neo-theme-change', () => {
      syncThemeColors();
      if (!running) return;
      rebuild();
    });

    return {
      onEnter: () => start(),
      onLeave: () => stop(),
    };
  }

  // =========================================================================
  // Effect: lorenz-attractor (Math AA) — one random seed per hover
  // =========================================================================

  function createLorenzAttractorEffect(card) {
    const canvas = card.querySelector('canvas.fx-canvas');
    if (!canvas) return {};

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return {};

    let running = false;
    let rafId = 0;
    let lastTs = 0;
    let dpr = 1;
    let clearTimer = null;
    let width = 0;
    let height = 0;

    let particles = [];
    let hasPrev = false;
    let hueOffset = 0;
    let frameCount = 0;
    let canvasBgRgb = [255, 255, 255];

    const cfg = {
      sigma: 10,
      rho: 28,
      beta: 8 / 3,
      dt: 0.0075,
      stepsPerFrame: 9,
      maxFps: 60,
      fadeAlpha: 0.045,
      fadeBoostAlpha: 0.11,
      fadeBoostEvery: 18,
      lineWidth: 1.1,
      xExtent: 30,
      yExtent: 34,
      zMin: 0,
      zMax: 52,
    };

    function syncThemeColors() {
      const styles = getComputedStyle(card);
      canvasBgRgb = parseRgbTriplet(styles.getPropertyValue('--neo-fx-canvas-bg-rgb'));
    }

    function resize() {
      const rect = card.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function mapToCanvas(lx, ly, lz) {
      const tx = clamp01((lx + cfg.xExtent) / (2 * cfg.xExtent));
      const ty = clamp01((ly + cfg.yExtent) / (2 * cfg.yExtent));
      const tz = clamp01((lz - cfg.zMin) / (cfg.zMax - cfg.zMin));

      const sx = width * (0.1 + 0.8 * tx);
      const sy = height * (0.84 - 0.68 * (0.22 * ty + 0.78 * tz));
      return [sx, sy];
    }

    function randomSeed() {
      const baseX = (Math.random() - 0.5) * 16;
      const baseY = (Math.random() - 0.5) * 16;
      const baseZ = 16 + Math.random() * 18;
      
      particles = [
        { x: baseX + 0.0001, y: baseY + 0.0001, z: baseZ, px: 0, py: 0, hOffset: 100 },
        { x: baseX, y: baseY, z: baseZ, px: 0, py: 0, hOffset: 0 }
      ];

      hasPrev = false;
      hueOffset = (Math.random() * 40) - 20;
    }

    function step(ts) {
      if (!running) return;

      const minFrameMs = 1000 / cfg.maxFps;
      if (ts - lastTs < minFrameMs) {
        rafId = requestAnimationFrame(step);
        return;
      }
      lastTs = ts;
      frameCount += 1;

      ctx.fillStyle = rgba(canvasBgRgb, cfg.fadeAlpha);
      ctx.fillRect(0, 0, width, height);
      if (frameCount % cfg.fadeBoostEvery === 0) {
        ctx.fillStyle = rgba(canvasBgRgb, cfg.fadeBoostAlpha);
        ctx.fillRect(0, 0, width, height);
      }

      ctx.lineWidth = cfg.lineWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let i = 0; i < cfg.stepsPerFrame; i++) {
        for (let p of particles) {
          const dx = cfg.sigma * (p.y - p.x);
          const dy = p.x * (cfg.rho - p.z) - p.y;
          const dz = p.x * p.y - cfg.beta * p.z;

          p.x += dx * cfg.dt;
          p.y += dy * cfg.dt;
          p.z += dz * cfg.dt;

          const pMap = mapToCanvas(p.x, p.y, p.z);
          const nx = pMap[0];
          const ny = pMap[1];
          if (hasPrev) {
            const t = clamp01((p.z - cfg.zMin) / (cfg.zMax - cfg.zMin));
            const hue = (120 + hueOffset + p.hOffset + t * 28) % 360;
            const alpha = 0.2 + t * 0.5;
            ctx.strokeStyle = `hsla(${hue}, 78%, 38%, ${alpha})`;
            ctx.beginPath();
            ctx.moveTo(p.px, p.py);
            ctx.lineTo(nx, ny);
            ctx.stroke();
          }
          p.px = nx;
          p.py = ny;
        }
        hasPrev = true;
      }

      rafId = requestAnimationFrame(step);
    }

    function start() {
      if (running) return;
      if (clearTimer) { clearTimeout(clearTimer); clearTimer = null; }
      resize();
      syncThemeColors();
      randomSeed();
      ctx.fillStyle = rgba(canvasBgRgb, 1);
      ctx.fillRect(0, 0, width, height);
      running = true;
      frameCount = 0;
      lastTs = 0;
      rafId = requestAnimationFrame(step);
    }

    function stop() {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      if (clearTimer) clearTimeout(clearTimer);
      clearTimer = setTimeout(() => {
        ctx.clearRect(0, 0, width, height);
        clearTimer = null;
      }, 260);
    }

    const ro = new ResizeObserver(() => {
      if (!running) return;
      resize();
      ctx.clearRect(0, 0, width, height);
      hasPrev = false;
    });
    ro.observe(card);

    window.addEventListener('neo-theme-change', () => {
      syncThemeColors();
      if (!running) return;
      ctx.fillStyle = rgba(canvasBgRgb, 1);
      ctx.fillRect(0, 0, width, height);
      hasPrev = false;
    });

    return {
      onEnter: () => start(),
      onLeave: () => stop(),
    };
  }

  // =========================================================================
  // Effect: terminal-cli (Computer Science) — type commands and auto-scroll
  // =========================================================================

  function createTerminalCliEffect(card) {
    const linesEl = card.querySelector('.fx-terminal-lines');
    const bodyEl = card.querySelector('.fx-terminal-body');
    if (!linesEl || !bodyEl) return {};

    const script = [
      { cmd: 'whoami', out: 'sumyin@playground' },
      { cmd: 'ls -1 effects/', out: 'lorenz.js  vector-field.js  molecules.js  terminal.js' },
      { cmd: 'wc -l effects/terminal.js', out: '141 effects/terminal.js' },
      { cmd: 'grep -n "Big O" notes.txt', out: '12: O(1) O(log n) O(n) O(n log n) O(n^2)' },
      { cmd: 'printf "Stack | Queue | HashMap | Tree\n"', out: 'Stack | Queue | HashMap | Tree' },
      { cmd: 'python3 -c "print(2**10)"', out: '1024' },
      { cmd: 'echo "hello, world"', out: 'hello, world' },
      { cmd: 'git commit -m "add: terminal exhibit"', out: '[main 1a2b3c4] add: terminal exhibit' },
    ];

    let running = false;
    let scriptIndex = 0;
    let charIndex = 0;
    let activeLineEl = null;
    let loopTimer = 0;

    const timings = {
      charMs: 26,
      afterCommandMs: 220,
      afterOutputMs: 360,
      betweenLoopsMs: 640,
    };

    function clearAll() {
      if (loopTimer) {
        clearTimeout(loopTimer);
        loopTimer = 0;
      }
      linesEl.textContent = '';
      scriptIndex = 0;
      charIndex = 0;
      activeLineEl = null;
      bodyEl.scrollTop = 0;
    }

    function appendLine(text, className) {
      const line = document.createElement('div');
      line.className = className || 'fx-terminal-line';
      line.textContent = text;
      linesEl.appendChild(line);
      bodyEl.scrollTop = bodyEl.scrollHeight;
    }

    function pruneLines(maxLines) {
      while (linesEl.children.length > maxLines) {
        linesEl.removeChild(linesEl.firstElementChild);
      }
    }

    function schedule(fn, delay) {
      if (!running) return;
      loopTimer = setTimeout(fn, delay);
    }

    function writeCommandCharByChar() {
      if (!running) return;

      const item = script[scriptIndex];
      const fullText = '$ ' + item.cmd;

      if (!activeLineEl) {
        activeLineEl = document.createElement('div');
        activeLineEl.className = 'fx-terminal-line';
        activeLineEl.textContent = '';
        linesEl.appendChild(activeLineEl);
      }

      if (charIndex < fullText.length) {
        activeLineEl.textContent += fullText.charAt(charIndex);
        charIndex += 1;
        bodyEl.scrollTop = bodyEl.scrollHeight;
        schedule(writeCommandCharByChar, timings.charMs);
        return;
      }

      activeLineEl = null;
      charIndex = 0;
      schedule(() => {
        appendLine(item.out, 'fx-terminal-line-echo');
        appendLine('>', 'fx-terminal-line-accent');
        pruneLines(10);

        scriptIndex += 1;
        if (scriptIndex >= script.length) {
          schedule(() => {
            if (!running) return;
            linesEl.textContent = '';
            appendLine('$ clear', 'fx-terminal-line');
            appendLine('[screen cleared]', 'fx-terminal-line-echo');
            scriptIndex = 0;
            schedule(writeCommandCharByChar, timings.betweenLoopsMs);
          }, timings.afterOutputMs);
          return;
        }

        schedule(writeCommandCharByChar, timings.afterCommandMs);
      }, timings.afterCommandMs);
    }

    function start() {
      if (running) return;
      running = true;
      if (!linesEl.children.length) {
        appendLine('# playground — terminal exhibit', 'fx-terminal-line-accent');
      }
      schedule(writeCommandCharByChar, 130);
    }

    function stop() {
      running = false;
      if (loopTimer) {
        clearTimeout(loopTimer);
        loopTimer = 0;
      }
      clearAll();
    }

    return {
      onEnter: () => start(),
      onLeave: () => stop(),
    };
  }

  // =========================================================================
  // Effect: game-of-life — Conway's cellular automaton
  // =========================================================================

  function createGameOfLifeEffect(card) {
    const canvas = card.querySelector('canvas.fx-canvas');
    if (!canvas) return {};

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return {};

    let running = false;
    let rafId = 0;
    let lastTs = 0;
    let dpr = 1;
    let clearTimer = null;
    let width = 0, height = 0;
    let cols = 0, rows = 0;
    let grid = null, next = null, age = null;
    let accMs = 0;

    const cfg = {
      cell: 13,
      stepMs: 120,
      density: 0.3,
      maxFps: 30,
    };

    function resize() {
      const rect = card.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.max(2, Math.floor(width / cfg.cell));
      rows = Math.max(2, Math.floor(height / cfg.cell));
    }

    function seed() {
      const n = cols * rows;
      grid = new Uint8Array(n);
      next = new Uint8Array(n);
      age = new Uint16Array(n);
      for (let i = 0; i < n; i++) {
        grid[i] = Math.random() < cfg.density ? 1 : 0;
        age[i] = grid[i];
      }
    }

    function liveNeighbours(x, y) {
      let c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = (x + dx + cols) % cols;
          const ny = (y + dy + rows) % rows;
          c += grid[ny * cols + nx];
        }
      }
      return c;
    }

    function generation() {
      let live = 0;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          const n = liveNeighbours(x, y);
          const willLive = grid[i] ? (n === 2 || n === 3) : (n === 3);
          next[i] = willLive ? 1 : 0;
          if (willLive) { age[i] = grid[i] ? Math.min(age[i] + 1, 999) : 1; live++; }
          else age[i] = 0;
        }
      }
      const tmp = grid; grid = next; next = tmp;
      return live;
    }

    function draw() {
      ctx.clearRect(0, 0, width, height);
      const pad = 1.5;
      const size = cfg.cell - pad * 2;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          if (!grid[i]) continue;
          const hue = 142 - Math.min(64, age[i] * 7); // fresh green -> aged teal/blue
          ctx.fillStyle = `hsla(${hue}, 68%, 46%, 0.88)`;
          ctx.fillRect(x * cfg.cell + pad, y * cfg.cell + pad, size, size);
        }
      }
    }

    function step(ts) {
      if (!running) return;
      const minFrameMs = 1000 / cfg.maxFps;
      if (ts - lastTs < minFrameMs) { rafId = requestAnimationFrame(step); return; }
      const dt = lastTs ? (ts - lastTs) : 16;
      lastTs = ts;
      accMs += dt;
      let changed = false;
      while (accMs >= cfg.stepMs) {
        const live = generation();
        accMs -= cfg.stepMs;
        changed = true;
        if (live === 0) seed();
      }
      if (changed) draw();
      rafId = requestAnimationFrame(step);
    }

    function start() {
      if (running) return;
      if (clearTimer) { clearTimeout(clearTimer); clearTimer = null; }
      resize();
      seed();
      draw();
      running = true;
      lastTs = 0;
      accMs = 0;
      rafId = requestAnimationFrame(step);
    }

    function stop() {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      if (clearTimer) clearTimeout(clearTimer);
      clearTimer = setTimeout(() => { ctx.clearRect(0, 0, width, height); clearTimer = null; }, 260);
    }

    const ro = new ResizeObserver(() => {
      if (!running) return;
      resize();
      seed();
      draw();
    });
    ro.observe(card);

    return {
      onEnter: () => start(),
      onLeave: () => stop(),
    };
  }

  // =========================================================================
  // Effect: boids — Reynolds flocking (separation, alignment, cohesion)
  // =========================================================================

  function createBoidsEffect(card) {
    const canvas = card.querySelector('canvas.fx-canvas');
    if (!canvas) return {};

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return {};

    let running = false;
    let rafId = 0;
    let lastTs = 0;
    let dpr = 1;
    let clearTimer = null;
    let width = 0, height = 0;
    let boids = [];

    const cfg = {
      maxCount: 60,
      maxSpeed: 70,
      minSpeed: 26,
      maxForce: 3.2,
      perception: 44,
      sepDist: 20,
      maxFps: 60,
    };

    function rand(a, b) { return a + Math.random() * (b - a); }

    function setMag(x, y, m) {
      const d = Math.hypot(x, y);
      if (d === 0) return [0, 0];
      return [x / d * m, y / d * m];
    }

    function limitMag(x, y, m) {
      const d = Math.hypot(x, y);
      if (d > m && d > 0) return [x / d * m, y / d * m];
      return [x, y];
    }

    function resize() {
      const rect = card.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function seed() {
      const n = Math.max(16, Math.min(cfg.maxCount, Math.round((width * height) / 2600)));
      boids = [];
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2);
        const s = rand(cfg.minSpeed, cfg.maxSpeed);
        boids.push({ x: rand(0, width), y: rand(0, height), vx: Math.cos(a) * s, vy: Math.sin(a) * s, ax: 0, ay: 0 });
      }
    }

    function flock(dt) {
      const per2 = cfg.perception * cfg.perception;
      const sep2 = cfg.sepDist * cfg.sepDist;

      for (let i = 0; i < boids.length; i++) {
        const b = boids[i];
        let alX = 0, alY = 0, coX = 0, coY = 0, seX = 0, seY = 0, n = 0, ns = 0;
        for (let j = 0; j < boids.length; j++) {
          if (i === j) continue;
          const o = boids[j];
          const dx = o.x - b.x, dy = o.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > per2 || d2 === 0) continue;
          alX += o.vx; alY += o.vy;
          coX += o.x; coY += o.y;
          n++;
          if (d2 < sep2) { const d = Math.sqrt(d2); seX -= dx / d; seY -= dy / d; ns++; }
        }

        let ax = 0, ay = 0;
        if (n > 0) {
          const [dax, day] = setMag(alX / n, alY / n, cfg.maxSpeed);
          const [sax, say] = limitMag(dax - b.vx, day - b.vy, cfg.maxForce);
          ax += sax; ay += say;
          const [dcx, dcy] = setMag(coX / n - b.x, coY / n - b.y, cfg.maxSpeed);
          const [scx, scy] = limitMag(dcx - b.vx, dcy - b.vy, cfg.maxForce);
          ax += scx * 0.9; ay += scy * 0.9;
        }
        if (ns > 0) {
          const [dsx, dsy] = setMag(seX / ns, seY / ns, cfg.maxSpeed);
          const [ssx, ssy] = limitMag(dsx - b.vx, dsy - b.vy, cfg.maxForce);
          ax += ssx * 1.6; ay += ssy * 1.6;
        }
        b.ax = ax; b.ay = ay;
      }

      for (let i = 0; i < boids.length; i++) {
        const b = boids[i];
        b.vx += b.ax; b.vy += b.ay;
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > cfg.maxSpeed) { b.vx = b.vx / sp * cfg.maxSpeed; b.vy = b.vy / sp * cfg.maxSpeed; }
        else if (sp < cfg.minSpeed && sp > 0) { b.vx = b.vx / sp * cfg.minSpeed; b.vy = b.vy / sp * cfg.minSpeed; }
        b.x += b.vx * dt; b.y += b.vy * dt;
        if (b.x < 0) b.x += width; else if (b.x >= width) b.x -= width;
        if (b.y < 0) b.y += height; else if (b.y >= height) b.y -= height;
      }
    }

    function draw() {
      ctx.clearRect(0, 0, width, height);
      const span = Math.max(1, cfg.maxSpeed - cfg.minSpeed);
      for (let i = 0; i < boids.length; i++) {
        const b = boids[i];
        const ang = Math.atan2(b.vy, b.vx);
        const sp = Math.hypot(b.vx, b.vy);
        const hue = 150 + ((sp - cfg.minSpeed) / span) * 60; // green -> cyan by speed
        ctx.fillStyle = `hsla(${hue}, 70%, 44%, 0.9)`;
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(6, 0);
        ctx.lineTo(-4, 3);
        ctx.lineTo(-4, -3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    function step(ts) {
      if (!running) return;
      const minFrameMs = 1000 / cfg.maxFps;
      if (ts - lastTs < minFrameMs) { rafId = requestAnimationFrame(step); return; }
      const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
      lastTs = ts;
      flock(dt);
      draw();
      rafId = requestAnimationFrame(step);
    }

    function start() {
      if (running) return;
      if (clearTimer) { clearTimeout(clearTimer); clearTimer = null; }
      resize();
      seed();
      running = true;
      lastTs = 0;
      rafId = requestAnimationFrame(step);
    }

    function stop() {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      if (clearTimer) clearTimeout(clearTimer);
      clearTimer = setTimeout(() => { ctx.clearRect(0, 0, width, height); clearTimer = null; }, 260);
    }

    const ro = new ResizeObserver(() => {
      if (!running) return;
      resize();
      seed();
    });
    ro.observe(card);

    return {
      onEnter: () => start(),
      onLeave: () => stop(),
    };
  }

  // =========================================================================
  // Effect: harmonograph — sum of damped sine waves (Lissajous figures)
  // =========================================================================

  function createHarmonographEffect(card) {
    const canvas = card.querySelector('canvas.fx-canvas');
    if (!canvas) return {};

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return {};

    let running = false;
    let rafId = 0;
    let lastTs = 0;
    let dpr = 1;
    let clearTimer = null;
    let width = 0, height = 0;
    let canvasBgRgb = [245, 240, 232];
    let params = null;
    let t = 0;
    let prev = null;
    let hue = 150;

    const cfg = {
      maxFps: 60,
      dt: 0.02,
      stepsPerFrame: 6,
      tMax: 60,
      lineWidth: 1.1,
      fade: 0.012,
    };

    function syncThemeColors() {
      canvasBgRgb = parseRgbTriplet(getComputedStyle(card).getPropertyValue('--neo-fx-canvas-bg-rgb'));
    }

    function rand(a, b) { return a + Math.random() * (b - a); }

    function reseed() {
      const freq = () => (2 + Math.floor(rand(0, 3))) + rand(-0.02, 0.02);
      const damp = () => rand(0.006, 0.018);
      params = {
        f1: freq(), p1: rand(0, Math.PI * 2), d1: damp(),
        f2: freq(), p2: rand(0, Math.PI * 2), d2: damp(),
        f3: freq(), p3: rand(0, Math.PI * 2), d3: damp(),
        f4: freq(), p4: rand(0, Math.PI * 2), d4: damp(),
      };
      t = 0;
      prev = null;
      hue = rand(120, 210);
    }

    function resize() {
      const rect = card.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function point(tt) {
      const p = params;
      const a = Math.min(width, height) * 0.32;
      const x = a * 0.5 * (Math.sin(p.f1 * tt + p.p1) * Math.exp(-p.d1 * tt)
                         + Math.sin(p.f2 * tt + p.p2) * Math.exp(-p.d2 * tt));
      const y = a * 0.5 * (Math.sin(p.f3 * tt + p.p3) * Math.exp(-p.d3 * tt)
                         + Math.sin(p.f4 * tt + p.p4) * Math.exp(-p.d4 * tt));
      return [width / 2 + x, height / 2 + y];
    }

    function fadeCanvas(alpha) {
      ctx.fillStyle = rgba(canvasBgRgb, alpha);
      ctx.fillRect(0, 0, width, height);
    }

    function step(ts) {
      if (!running) return;
      const minFrameMs = 1000 / cfg.maxFps;
      if (ts - lastTs < minFrameMs) { rafId = requestAnimationFrame(step); return; }
      lastTs = ts;

      fadeCanvas(cfg.fade);
      ctx.lineWidth = cfg.lineWidth;
      ctx.lineCap = 'round';

      for (let s = 0; s < cfg.stepsPerFrame; s++) {
        const cur = point(t);
        if (prev) {
          ctx.strokeStyle = `hsla(${(hue + t * 0.7) % 360}, 72%, 44%, 0.55)`;
          ctx.beginPath();
          ctx.moveTo(prev[0], prev[1]);
          ctx.lineTo(cur[0], cur[1]);
          ctx.stroke();
        }
        prev = cur;
        t += cfg.dt;
      }

      if (t > cfg.tMax) {
        reseed();
        fadeCanvas(1);
      }

      rafId = requestAnimationFrame(step);
    }

    function start() {
      if (running) return;
      if (clearTimer) { clearTimeout(clearTimer); clearTimer = null; }
      resize();
      syncThemeColors();
      reseed();
      fadeCanvas(1);
      running = true;
      lastTs = 0;
      rafId = requestAnimationFrame(step);
    }

    function stop() {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      if (clearTimer) clearTimeout(clearTimer);
      clearTimer = setTimeout(() => { ctx.clearRect(0, 0, width, height); clearTimer = null; }, 260);
    }

    const ro = new ResizeObserver(() => {
      if (!running) return;
      resize();
      fadeCanvas(1);
      prev = null;
    });
    ro.observe(card);

    window.addEventListener('neo-theme-change', () => {
      syncThemeColors();
      if (running) { fadeCanvas(1); prev = null; }
    });

    return {
      onEnter: () => start(),
      onLeave: () => stop(),
    };
  }

})();
