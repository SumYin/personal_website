/**
 * Booklet cards for data-booklets/index.html. Each entry links to
 * /data-booklets/<slug>/ and names an effect from effects.js via data-fx.
 */

(function () {
  const BOOKLETS = [
    {
      fx: 'lorenz-attractor',
      slug: 'math-aa-hl',
      index: '01',
      subject: 'Mathematics',
      title: 'Analysis and Approaches HL',
      tagline: 'Formula booklet \u00b7 higher level',
      icon: 'bi-infinity',
      footer: 'First examination 2021',
    },
    {
      fx: 'vector-field',
      slug: 'physics',
      index: '02',
      subject: 'Physics',
      title: 'Physics Data Booklet',
      tagline: 'Reference tables \u00b7 SL and HL',
      icon: 'bi-magnet',
      footer: 'First examination 2025',
    },
    {
      fx: 'molecules',
      slug: 'chemistry',
      index: '03',
      subject: 'Chemistry',
      title: 'Chemistry Data Booklet',
      tagline: 'Data tables \u00b7 24 sections',
      icon: 'bi-hexagon',
      footer: 'First examination 2025',
    },
  ];

  function cardMarkup(item) {
    return `
      <div class="neo-formula-card-wrapper" style="position:relative;height:100%">
        <a href="/data-booklets/${item.slug}/"
           class="neo-formula-card fx-card" data-fx="${item.fx}"
           aria-label="Open the ${item.title}">
          <canvas class="fx-canvas" aria-hidden="true"></canvas>
          <div class="neo-formula-card-body">
            <div class="neo-formula-icon"><i class="bi ${item.icon}"></i></div>
            <span class="neo-formula-index">${item.index} — ${item.subject}</span>
            <h3 class="neo-formula-title">${item.title}</h3>
            <p class="neo-formula-year">${item.tagline}</p>
            <span class="neo-formula-action">Open the booklet <i class="bi bi-arrow-right"></i></span>
          </div>
          <div class="neo-formula-footer">${item.footer}</div>
        </a>
        <button class="neo-fx-btn" aria-label="Preview the effect" title="Preview the effect">
          <i class="bi bi-magic"></i>
        </button>
      </div>`;
  }

  function render() {
    const grid = document.getElementById('booklets-grid');
    if (!grid) return;

    BOOKLETS.forEach(item => {
      const col = document.createElement('div');
      col.className = 'col';
      col.dataset.reveal = 'fade';
      col.innerHTML = cardMarkup(item);
      grid.appendChild(col);

      // Touch and keyboard users toggle the effect with this button.
      const btn = col.querySelector('.neo-fx-btn');
      const card = col.querySelector('.neo-formula-card');
      if (!btn || !card) return;

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const on = card.classList.toggle('fx-force-active');
        const rect = card.getBoundingClientRect();
        const at = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
        card.dispatchEvent(on ? new MouseEvent('mouseenter', at) : new Event('mouseleave'));
        if (on) card.dispatchEvent(new MouseEvent('mousemove', at));
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', render);
  } else {
    render();
  }
})();
