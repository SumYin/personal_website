/**
 * Playground — interactive effect exhibits.
 *
 * Cards are built from EXHIBITS below. Hovering a card plays its effect
 * (the engine lives in effects.js and attaches via the data-fx attribute);
 * clicking a card opens a "plaque" modal with the story and a peek at the code.
 * To add an exhibit: register the effect in effects.js, then add an entry here.
 */

(function () {
  const EXHIBITS = [
    {
      fx: 'lorenz-attractor',
      title: 'Lorenz Attractor',
      tagline: 'Chaos from three simple equations',
      icon: 'bi-hurricane',
      tech: 'canvas · requestAnimationFrame',
      history: 'Edward Lorenz stumbled onto this in 1963 while modelling atmospheric convection: three coupled differential equations whose trajectory never repeats and never escapes. Plotted, it traces the butterfly-shaped “strange attractor” that gave chaos theory — and the “butterfly effect” — its name.',
      why: 'It started life as the Math AA card. I kept it because a handful of multiply-and-adds per frame produce something genuinely unpredictable yet bounded — a lot of beauty for very little code.',
      code: `// Lorenz system: one small Euler step, then project to 2D
const dx = sigma * (y - x);
const dy = x * (rho - z) - y;
const dz = x * y - beta * z;
x += dx * dt;  y += dy * dt;  z += dz * dt;

// project the 3D point onto the canvas and draw a segment
const px = cx + x * scale;
const py = cy + z * scale - zOffset;
ctx.lineTo(px, py);`,
    },
    {
      fx: 'vector-field',
      title: 'Vector Field',
      tagline: 'Field lines that bend around your cursor',
      icon: 'bi-magnet',
      tech: 'canvas · cursor-driven',
      history: 'A vector field assigns a direction to every point in space — the language physicists use for magnetic and electric fields. Here a grid of short segments each point along the field, and your cursor acts like a charge that warps the lines around it.',
      why: 'This was the Physics card. The fun is in the falloff: each segment’s colour shifts from green to red as the cursor gets close, so you can almost feel the field strength under your mouse.',
      code: `// for each grid point, steer toward the cursor with a falloff
const dx = cursorX - px;
const dy = cursorY - py;
const dist = Math.hypot(dx, dy) || 1;
const influence = Math.exp(-dist / falloff);  // 1 near cursor → 0 far away
const angle = Math.atan2(dy, dx);

// blend the line colour green → red by how close the cursor is
const color = lerp(NEO_PRIMARY, NEO_DANGER, influence);
drawSegment(px, py, angle, color);`,
    },
    {
      fx: 'molecules',
      title: 'Molecular Soup',
      tagline: 'Real molecules, drifting and tumbling',
      icon: 'bi-hexagon',
      tech: 'canvas · requestAnimationFrame',
      history: 'Every shape here is an actual molecule — O₂, H₂O, CO₂, CH₄, benzene and friends — drawn from its atoms and bonds, then set adrift and slowly rotated. Atom colours follow the usual CPK convention: oxygen red, nitrogen blue, carbon black.',
      why: 'The Chemistry card. I liked that the structures aren’t decorative blobs — they’re built from a tiny table of atom positions and bonds, so adding a new molecule is just a few coordinates.',
      code: `// a molecule is just atoms (element + offset) and bonds
const H2O = {
  atoms: [
    { el: 'O', x:  0, y:  0 },
    { el: 'H', x: -8, y:  6 },
    { el: 'H', x:  8, y:  6 },
  ],
  bonds: [[0, 1], [0, 2]],
};

// draw bonds first, then atoms in CPK colours (O red, N blue, C black)
for (const [a, b] of mol.bonds) drawBond(mol.atoms[a], mol.atoms[b]);
for (const atom of mol.atoms) drawAtom(atom, CPK[atom.el]);`,
    },
    {
      fx: 'terminal-cli',
      title: 'Terminal Session',
      tagline: 'A shell that types itself',
      icon: 'bi-terminal',
      tech: 'DOM · timers',
      history: 'A fake terminal that types out a sequence of commands character by character, prints their output, scrolls, and loops — the “hacker typing” trope you see in films. It’s the only exhibit here built from plain DOM nodes instead of a canvas.',
      why: 'The Computer Science card. Under the hood it’s mostly a typewriter timer and an auto-scroll, but the character-by-character reveal sells the illusion completely.',
      code: `// reveal a command one character at a time, then print its output
function typeLine(line, done) {
  let i = 0;
  (function tick() {
    el.textContent = line.cmd.slice(0, i++);
    if (i <= line.cmd.length) return setTimeout(tick, 26);  // ~26ms / char
    printOutput(line.out);
    bodyEl.scrollTop = bodyEl.scrollHeight;  // keep the prompt in view
    done();
  })();
}`,
    },
  ];

  const modal = {
    root: null,
    closeBtn: null,
    title: null,
    body: null,
    preview: null,
    tagline: null,
    history: null,
    why: null,
    code: null,
    source: null,
  };

  // --- live effect preview inside the modal ---------------------------------
  // Hosts are cached per effect (one controller each) so reopening a card
  // reuses it rather than instantiating new effects each time.
  let activePreview = null;
  const previews = Object.create(null);

  function stopPreview() {
    if (!activePreview) return;
    if (activePreview.ctrl && activePreview.ctrl.onLeave) activePreview.ctrl.onLeave();
    if (activePreview.host && activePreview.host.parentNode) {
      activePreview.host.parentNode.removeChild(activePreview.host);
    }
    activePreview = null;
  }

  function showPreview(item) {
    const slot = modal.preview;
    if (!slot) return;
    stopPreview();

    const factories = window.PlaygroundEffects;
    if (!factories || typeof factories[item.fx] !== 'function') return;

    let p = previews[item.fx];
    if (!p) {
      const host = document.createElement('div');
      host.className = 'neo-exhibit-preview fx-card fx-force-active';
      host.setAttribute('data-fx', item.fx);
      host.setAttribute('aria-hidden', 'true');
      host.innerHTML = item.fx === 'terminal-cli'
        ? terminalLayer()
        : '<canvas class="fx-canvas" aria-hidden="true"></canvas>';
      const ctrl = factories[item.fx](host);
      if (ctrl && ctrl.onMove) {
        host.addEventListener('mousemove', (e) => ctrl.onMove(e));
      }
      p = previews[item.fx] = { host, ctrl };
    }

    slot.appendChild(p.host);
    activePreview = p;

    // Measure after the modal is visible so the canvas sizes correctly.
    requestAnimationFrame(() => {
      if (activePreview !== p || !p.ctrl || !p.ctrl.onEnter) return;
      const rect = p.host.getBoundingClientRect();
      p.ctrl.onEnter({
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      });
    });
  }

  function closeModal() {
    if (!modal.root) return;
    stopPreview();
    modal.root.classList.remove('active');
    modal.root.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  function openExhibit(item) {
    if (!modal.root) return;

    if (modal.title)   modal.title.textContent = item.title;
    if (modal.tagline) modal.tagline.textContent = item.tagline || '';
    if (modal.history) modal.history.textContent = item.history || '';
    if (modal.why)     modal.why.textContent = item.why || '';
    if (modal.code)    modal.code.textContent = item.code || '';

    if (modal.source) {
      if (item.source) {
        modal.source.href = item.source;
        modal.source.hidden = false;
      } else {
        modal.source.removeAttribute('href');
        modal.source.hidden = true;
      }
    }

    modal.root.classList.add('active');
    modal.root.setAttribute('aria-hidden', 'false');
    if (modal.body) modal.body.scrollTop = 0;
    document.body.style.overflow = 'hidden';

    showPreview(item);
  }

  function initModal() {
    modal.root = document.getElementById('exhibitModal');
    modal.closeBtn = document.getElementById('exhibitModalClose');
    modal.title = document.getElementById('exhibitModalTitle');
    modal.body = document.getElementById('exhibitModalBody');
    modal.preview = document.getElementById('exhibitPreview');
    modal.tagline = document.getElementById('exhibitTagline');
    modal.history = document.getElementById('exhibitHistory');
    modal.why = document.getElementById('exhibitWhy');
    modal.code = document.getElementById('exhibitCode');
    modal.source = document.getElementById('exhibitSource');

    if (!modal.root) return;

    if (modal.closeBtn) {
      modal.closeBtn.addEventListener('click', closeModal);
    }

    modal.root.addEventListener('click', (e) => {
      if (e.target === modal.root) closeModal();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.root.classList.contains('active')) {
        closeModal();
      }
    });

    if (window.neoInitScrollAnimations) window.neoInitScrollAnimations();
  }

  function terminalLayer() {
    return `
      <div class="fx-terminal" aria-hidden="true">
        <div class="fx-terminal-header">
          <span class="fx-terminal-dot fx-terminal-dot-red"></span>
          <span class="fx-terminal-dot fx-terminal-dot-yellow"></span>
          <span class="fx-terminal-dot fx-terminal-dot-green"></span>
          <span class="fx-terminal-title">playground</span>
        </div>
        <div class="fx-terminal-body">
          <div class="fx-terminal-lines"></div>
        </div>
      </div>
    `;
  }

  function render() {
    const grid = document.getElementById('exhibits-grid');
    if (!grid) return;

    EXHIBITS.forEach(item => {
      const col = document.createElement('div');
      col.className = 'col';
      col.dataset.reveal = 'fade';

      const fxLayer = item.fx === 'terminal-cli'
        ? terminalLayer()
        : '<canvas class="fx-canvas" aria-hidden="true"></canvas>';

      col.innerHTML = `
        <div class="neo-formula-card-wrapper" id="${item.fx}" style="position:relative; height: 100%;">
          <a href="#${item.fx}" rel="noopener"
             aria-label="Read about the ${item.title} effect"
             title="Read about the ${item.title} effect"
             class="neo-formula-card fx-card" data-fx="${item.fx}">
            ${fxLayer}
            <div class="neo-formula-card-body">
              <div class="neo-formula-icon">
                <i class="bi ${item.icon}"></i>
              </div>
              <h3 class="neo-formula-title">${item.title}</h3>
              <p class="neo-formula-year">${item.tagline}</p>
              <span class="neo-formula-action">Read the story <i class="bi bi-arrow-right"></i></span>
            </div>
            <div class="neo-formula-footer">
              ${item.tech}
            </div>
          </a>
          <button class="neo-fx-btn" aria-label="Preview Effect" title="Preview Effect">
            <i class="bi bi-magic"></i>
          </button>
        </div>
      `;

      grid.appendChild(col);

      const cardLink = col.querySelector('.neo-formula-card');
      if (cardLink) {
        cardLink.addEventListener('click', (e) => {
          if (e.defaultPrevented) return;
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          openExhibit(item);
        });
      }

      const btn = col.querySelector('.neo-fx-btn');
      if (btn) {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const card = col.querySelector('.neo-formula-card');
          const isActive = card.classList.toggle('fx-force-active');
          if (isActive) {
              const rect = card.getBoundingClientRect();
              const fakeEnter = new MouseEvent('mouseenter', {
                  clientX: rect.left + rect.width / 2,
                  clientY: rect.top + rect.height / 2
              });
              card.dispatchEvent(fakeEnter);
              const fakeMove = new MouseEvent('mousemove', {
                  clientX: rect.left + rect.width / 2,
                  clientY: rect.top + rect.height / 2
              });
              card.dispatchEvent(fakeMove);
          } else {
              card.dispatchEvent(new Event('mouseleave'));
          }
        });
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      initModal();
      render();
    });
  } else {
    initModal();
    render();
  }
})();
