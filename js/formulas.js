/**
 * Formula Booklets Page — static card builder
 */

(function () {
  const BOOKLETS = [
    { filename: 'MathAA_2021.pdf',   name: 'Math AA',     year: '2021', effect: 'lorenz-attractor' },
    { filename: 'Physics_2025.pdf',  name: 'Physics',     year: '2025', effect: 'vector-field' },
    { filename: 'Chemistry_2025.pdf',name: 'Chemistry',   year: '2025', effect: 'molecules' },
    { filename: 'ComputerScience_2018.pdf', name: 'Computer Science', year: '2018', effect: 'terminal-cli' },
    { filename: 'MathAI_2021.pdf',   name: 'Math AI',     year: '2021', effect: 'math-symbols' },
    { filename: 'Business_2022.pdf', name: 'Business',    year: '2022', effect: '' },
    { filename: 'Ess_2018.pdf',      name: 'ESS',         year: '2018', effect: '' },
    { filename: 'Examination-Schedule-May_2026.pdf', name: 'Exam Schedule (May)', year: '2026', effect: '' },
  ];

  function subjectIcon(name) {
    const n = name.toLowerCase();
    if (n.includes('math'))    return 'bi-calculator';
    if (n.includes('physics')) return 'bi-lightning';
    if (n.includes('chem'))    return 'bi-droplet-half';
    if (n.includes('computer'))return 'bi-laptop';
    if (n.includes('business'))return 'bi-briefcase';
    if (n.includes('ess'))     return 'bi-tree';
    if (n.includes('exam'))    return 'bi-calendar-event';
    return 'bi-journal-bookmark';
  }

  function render() {
    const grid = document.getElementById('booklets-grid');
    if (!grid) return;

    BOOKLETS.forEach(item => {
      const col = document.createElement('div');
      col.className = 'col';

      const hasFx = !!item.effect;
      const cardClass = hasFx ? 'neo-formula-card fx-card' : 'neo-formula-card';
      const fxAttr = hasFx ? ` data-fx="${item.effect}"` : '';

      let fxLayer = '';
      if (item.effect === 'math-symbols' || item.effect === 'lorenz-attractor') {
        fxLayer = '<canvas class="fx-canvas" aria-hidden="true"></canvas>';
      } else if (item.effect === 'molecules' || item.effect === 'vector-field') {
        fxLayer = '<canvas class="fx-canvas" aria-hidden="true"></canvas>';
      } else if (item.effect === 'terminal-cli') {
        fxLayer = `
          <div class="fx-terminal" aria-hidden="true">
            <div class="fx-terminal-header">
              <span class="fx-terminal-dot fx-terminal-dot-red"></span>
              <span class="fx-terminal-dot fx-terminal-dot-yellow"></span>
              <span class="fx-terminal-dot fx-terminal-dot-green"></span>
              <span class="fx-terminal-title">formula-shell</span>
            </div>
            <div class="fx-terminal-body">
              <div class="fx-terminal-lines"></div>
            </div>
          </div>
        `;
      }

      col.innerHTML = `
        <div class="neo-formula-card-wrapper" style="position:relative; height: 100%;">
          <a href="/booklets/${item.filename}" target="_blank" rel="noopener"
             class="${cardClass}"${fxAttr}>
            ${fxLayer}
            <div class="neo-formula-card-body">
              <div class="neo-formula-icon">
                <i class="bi ${subjectIcon(item.name)}"></i>
              </div>
              <h3 class="neo-formula-title">${item.name}</h3>
              <p class="neo-formula-year">${item.year}</p>
              <span class="neo-formula-action">Open PDF <i class="bi bi-arrow-right"></i></span>
            </div>
            <div class="neo-formula-footer">
              ${item.filename}
            </div>
          </a>
          ${hasFx ? `
          <button class="neo-fx-btn" aria-label="Preview Effect" title="Preview Effect">
            <i class="bi bi-magic"></i>
          </button>
          ` : ''}
        </div>
      `;

      grid.appendChild(col);
      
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
    document.addEventListener('DOMContentLoaded', render);
  } else {
    render();
  }
})();
