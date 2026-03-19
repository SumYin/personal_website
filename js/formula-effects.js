/* Formula card hover effects registry.
   Registry:
     - 'vector-field'  (Physics)  — magnetic field lines following cursor
     - 'molecules'     (Chemistry) — floating molecule diagrams
     - 'math-symbols'  (Maths)    — floating math symbols & equations
  - 'terminal-cli'  (Computer Science) — typed shell commands with scrolling output
*/

(function () {
  'use strict';

  const registry = {
    'vector-field': createVectorFieldEffect,
    'molecules': createMoleculesEffect,
    'math-symbols': createMathSymbolsEffect,
    'terminal-cli': createTerminalCliEffect,
  };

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

    card.addEventListener('mouseleave', (evt) => {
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
    const bodyRgb    = NEO_BLACK;
    const pageBgRgb  = NEO_BG;

    let running = false;
    let rafId = 0;
    let lastTs = 0;
    let dpr = 1;
    let clearTimer = null;
    let width = 0;
    let height = 0;
    let molecules = [];

    const config = {
      minCount: 8,
      maxCount: 14,
      pixelsPerMolecule: 6500,
      maxFps: 30,
    };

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
      ctx.strokeStyle = rgba(bodyRgb, 0.22);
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
          ctx.strokeStyle = rgba(bodyRgb, 0.22);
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

    return {
      onEnter: () => start(),
      onLeave: () => stop(),
    };
  }

  // =========================================================================
  // Effect: math-symbols (Maths) — floating math symbols & equations
  // Now with proper fraction notation and equation evolution for AA HL vs AI
  // =========================================================================

  function createMathSymbolsEffect(card) {
    const canvas = card.querySelector('canvas.fx-canvas');
    if (!canvas) return {};

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return {};

    // Detect if this is Math AI (simpler) or Math AA (complex)
    const isMathAI = card.textContent.includes('Math AI');

    let running = false;
    let rafId = 0;
    let lastTs = 0;
    let dpr = 1;
    let clearTimer = null;
    let width = 0;
    let height = 0;
    let symbols = [];

    const config = {
      minCount: 12,
      maxCount: 22,
      pixelsPerSymbol: 4500,
      maxFps: 30,
      evolutionSpeed: 0.3, // Speed of equation morphing
    };

    // Math AI: Simple arithmetic and basic operations
    const MATH_AI_ITEMS = [
      // Super simple arithmetic
      { type: 'simple', text: '1+1=2' },
      { type: 'simple', text: '2+2=4' },
      { type: 'simple', text: '3×4=12' },
      { type: 'simple', text: '10÷2=5' },
      { type: 'simple', text: '5−3=2' },
      { type: 'simple', text: '6+3=9' },
      { type: 'simple', text: '8÷4=2' },
      { type: 'simple', text: '7−2=5' },
      // Basic symbols
      { type: 'symbol', text: '+' },
      { type: 'symbol', text: '−' },
      { type: 'symbol', text: '×' },
      { type: 'symbol', text: '÷' },
      { type: 'symbol', text: '=' },
      { type: 'symbol', text: '%' },
      // Simple fractions with proper notation
      { type: 'fraction', num: '1', den: '2' },
      { type: 'fraction', num: '1', den: '4' },
      { type: 'fraction', num: '3', den: '4' },
      { type: 'fraction', num: '2', den: '3' },
      // Evolvable simple equations
      { type: 'evolve', states: ['2x=4', 'x=2'] },
      { type: 'evolve', states: ['x+3=7', 'x=4'] },
      { type: 'evolve', states: ['3y=9', 'y=3'] },
    ];

    // Math AA HL: Complex mathematics with calculus, linear algebra, etc.
    const MATH_AA_ITEMS = [
      // Advanced symbols
      { type: 'symbol', text: '∫' },
      { type: 'symbol', text: '∑' },
      { type: 'symbol', text: '∏' },
      { type: 'symbol', text: '∂' },
      { type: 'symbol', text: '∇' },
      { type: 'symbol', text: '∞' },
      { type: 'symbol', text: 'π' },
      { type: 'symbol', text: 'e' },
      { type: 'symbol', text: '√' },
      { type: 'symbol', text: 'Δ' },
      { type: 'symbol', text: 'θ' },
      { type: 'symbol', text: 'λ' },
      { type: 'symbol', text: 'α' },
      { type: 'symbol', text: 'β' },
      { type: 'symbol', text: 'γ' },
      { type: 'symbol', text: 'σ' },
      { type: 'symbol', text: 'μ' },
      { type: 'symbol', text: 'φ' },
      { type: 'symbol', text: 'ω' },
      { type: 'symbol', text: '±' },
      { type: 'symbol', text: '≈' },
      { type: 'symbol', text: '≠' },
      { type: 'symbol', text: '≤' },
      { type: 'symbol', text: '≥' },
      { type: 'symbol', text: '∈' },
      { type: 'symbol', text: '∀' },
      { type: 'symbol', text: '∃' },
      { type: 'symbol', text: '⊂' },
      { type: 'symbol', text: '∪' },
      { type: 'symbol', text: '∩' },
      { type: 'symbol', text: '→' },
      // Complex equations
      { type: 'simple', text: 'E=mc²' },
      { type: 'simple', text: 'a²+b²=c²' },
      { type: 'simple', text: 'eⁱᵖ+1=0' },
      { type: 'simple', text: 'sin²θ+cos²θ=1' },
      { type: 'simple', text: '∫f(x)dx' },
      { type: 'simple', text: '∑n²' },
      { type: 'simple', text: 'lim x→∞' },
      { type: 'simple', text: 'ln(e)=1' },
      { type: 'simple', text: 'i²=−1' },
      { type: 'simple', text: 'det(A)' },
      { type: 'simple', text: 'Ax=λx' },
      // Proper fractions for complex math
      { type: 'fraction', num: '−b±√Δ', den: '2a' },
      { type: 'fraction', num: 'dy', den: 'dx' },
      { type: 'fraction', num: 'df', den: 'dt' },
      { type: 'fraction', num: '∂f', den: '∂x' },
      { type: 'fraction', num: 'sin(x)', den: 'cos(x)' },
      { type: 'fraction', num: 'n!', den: 'r!(n−r)!' },
      { type: 'fraction', num: 'a', den: 'b+c' },
      { type: 'fraction', num: '1', den: 'x²' },
      { type: 'fraction', num: 'eˣ', den: 'x' },
      // Evolvable complex equations (simplify/unsimplify like Manim)
      { type: 'evolve', states: ['∫2x dx', 'x²+C'] },
      { type: 'evolve', states: ['(x+2)(x−3)', 'x²−x−6'] },
      { type: 'evolve', states: ['eⁱˣ', 'cos(x)+i·sin(x)'] },
      { type: 'evolve', states: ['ln(eˣ)', 'x'] },
      { type: 'evolve', states: ['√(x²)', '|x|'] },
      { type: 'evolve', states: ['sin(2θ)', '2sin(θ)cos(θ)'] },
      { type: 'evolve', states: ['lim(h→0) (f(x+h)−f(x))', 'f′(x)'] },
    ];

    // Color palette — use theme-consistent colors with varying opacities
    const COLORS = [
      NEO_PRIMARY,  // green
      NEO_BLUE,     // blue
      NEO_DANGER,   // red
      NEO_BLACK,    // dark
      NEO_WARNING,  // yellow
    ];

    function desiredCount() {
      const byArea = Math.max(1, Math.round((width * height) / config.pixelsPerSymbol));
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

    function makeSymbol() {
      const items = isMathAI ? MATH_AI_ITEMS : MATH_AA_ITEMS;
      const item = items[(Math.random() * items.length) | 0];
      const color = COLORS[(Math.random() * COLORS.length) | 0];

      // Determine font size based on type
      let fontSize;
      if (item.type === 'symbol') {
        fontSize = rand(16, 28);
      } else if (item.type === 'fraction') {
        fontSize = rand(11, 16);
      } else if (item.type === 'evolve') {
        fontSize = rand(10, 14);
      } else {
        fontSize = rand(11, 16);
      }

      const symbol = {
        item: item,
        x: rand(0, width),
        y: rand(0, height),
        vx: rand(-15, 15),
        vy: rand(-15, 15),
        rot: rand(-0.3, 0.3),
        vrot: rand(-0.2, 0.2),
        fontSize: fontSize,
        color: color,
        alpha: rand(0.15, 0.45),
      };

      // For evolving equations, add evolution state
      if (item.type === 'evolve') {
        symbol.evolutionPhase = rand(0, Math.PI * 2);
        symbol.evolutionSpeed = config.evolutionSpeed * rand(0.7, 1.3);
      }

      return symbol;
    }

    function rebuild() {
      symbols = [];
      const n = desiredCount();
      for (let i = 0; i < n; i++) symbols.push(makeSymbol());
    }

    function drawFraction(num, den, fontSize, color, alpha) {
      const numSize = fontSize * 0.85;
      const denSize = fontSize * 0.85;
      const gap = fontSize * 0.2;
      const lineWidth = fontSize * 0.08;

      ctx.font = `${numSize}px 'JetBrains Mono', 'Fira Code', 'Consolas', monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // Measure text widths
      const numWidth = ctx.measureText(num).width;
      const denWidth = ctx.measureText(den).width;
      const maxWidth = Math.max(numWidth, denWidth);

      // Draw numerator
      ctx.fillStyle = rgba(color, alpha);
      ctx.fillText(num, 0, -gap - numSize * 0.3);

      // Draw fraction line
      ctx.strokeStyle = rgba(color, alpha);
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.moveTo(-maxWidth * 0.55, 0);
      ctx.lineTo(maxWidth * 0.55, 0);
      ctx.stroke();

      // Draw denominator
      ctx.fillText(den, 0, gap + denSize * 0.3);
    }

    function drawSymbol(s, time) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);

      const item = s.item;

      if (item.type === 'fraction') {
        drawFraction(item.num, item.den, s.fontSize, s.color, s.alpha);
      } else if (item.type === 'evolve') {
        // Evolving equation: morph between states
        s.evolutionPhase += s.evolutionSpeed * 0.016;
        const stateIndex = Math.floor((Math.sin(s.evolutionPhase) * 0.5 + 0.5) * item.states.length);
        const clampedIndex = Math.max(0, Math.min(item.states.length - 1, stateIndex));
        const text = item.states[clampedIndex];

        ctx.font = `${s.fontSize}px 'JetBrains Mono', 'Fira Code', 'Consolas', monospace`;
        ctx.fillStyle = rgba(s.color, s.alpha);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, 0, 0);
      } else {
        // Simple text or symbol
        ctx.font = `${s.fontSize}px 'JetBrains Mono', 'Fira Code', 'Consolas', monospace`;
        ctx.fillStyle = rgba(s.color, s.alpha);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.text, 0, 0);
      }

      ctx.restore();
    }

    function step(ts) {
      if (!running) return;

      const minFrameMs = 1000 / config.maxFps;
      if (ts - lastTs < minFrameMs) {
        rafId = requestAnimationFrame(step);
        return;
      }
      const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
      lastTs = ts;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < symbols.length; i++) {
        const s = symbols[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.rot += s.vrot * dt;

        // Wrap around
        const margin = 40;
        if (s.x < -margin) s.x = width + margin;
        else if (s.x > width + margin) s.x = -margin;
        if (s.y < -margin) s.y = height + margin;
        else if (s.y > height + margin) s.y = -margin;

        drawSymbol(s, ts * 0.001);
      }

      rafId = requestAnimationFrame(step);
    }

    function start() {
      if (running) return;
      if (clearTimer) { clearTimeout(clearTimer); clearTimer = null; }
      resize();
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
      { cmd: 'whoami', out: 'sumyin@formula-shell' },
      { cmd: 'ls -1 /booklets | grep -i computer', out: 'ComputerScience_2018.pdf' },
      { cmd: 'open ComputerScience_2018.pdf', out: 'Opening IB CS Formula Booklet...' },
      { cmd: 'grep -n "Big O" cheatsheet.txt', out: '12: O(1) O(log n) O(n) O(n log n) O(n^2)' },
      { cmd: 'printf "Stack | Queue | HashMap | Tree\n"', out: 'Stack | Queue | HashMap | Tree' },
      { cmd: 'python3 -c "print(2**10)"', out: '1024' },
      { cmd: 'echo "Ready for Paper 1"', out: 'Ready for Paper 1' },
      { cmd: 'git commit -m "study: final review"', out: '[main 1a2b3c4] study: final review' },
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
        appendLine('ComputerScience_2018.pdf', 'fx-terminal-line-accent');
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

})();
