/**
 * Formula Booklets Page — static card builder
 */

(function () {
  const BOOKLETS = [
    { filename: 'MathAA_2021.pdf',   name: 'Math AA',     year: '2021', effect: 'lorenz-attractor', seoName: 'Mathematics: Analysis and Approaches (AA)' },
    { filename: 'Physics_2025.pdf',  name: 'Physics',     year: '2025', effect: 'vector-field', seoName: 'Physics' },
    { filename: 'Chemistry_2025.pdf',name: 'Chemistry',   year: '2025', effect: 'molecules', seoName: 'Chemistry' },
    { filename: 'ComputerScience_2018.pdf', name: 'Computer Science', year: '2018', effect: 'terminal-cli', seoName: 'Computer Science' },
    { filename: 'MathAI_2021.pdf',   name: 'Math AI',     year: '2021', effect: 'math-symbols', seoName: 'Mathematics: Applications and Interpretation (AI)' },
    { filename: 'Business_2022.pdf', name: 'Business',    year: '2022', effect: '', seoName: 'Business Management' },
    { filename: 'Ess_2018.pdf',      name: 'ESS',         year: '2018', effect: '', seoName: 'Environmental Systems and Societies (ESS)' },
    { filename: 'BrainrotHL_2067.pdf', name: 'Brainrot HL', year: '2067', effect: '', seoName: 'Brainrot Higher Level' },
    { filename: 'Examination-Schedule-May_2026.pdf', name: 'Exam Schedule (May)', year: '2026', effect: '', seoName: 'Examination Schedule (May)' },
  ];

  const modalState = {
    modal: null,
    body: null,
    closeBtn: null,
    title: null,
    frame: null,
    openTabBtn: null,
    downloadBtn: null,
    invertBtn: null,
    currentPdfUrl: '',
    currentFilename: '',
  };

  function buildPdfViewerUrl(pdfUrl) {
    const joiner = pdfUrl.includes('#') ? '&' : '#';
    return `${pdfUrl}${joiner}toolbar=0&navpanes=0&view=FitH`;
  }

  function setInvertMode(enabled) {
    if (!modalState.body || !modalState.invertBtn) return;
    modalState.body.classList.toggle('is-inverted', enabled);
    modalState.invertBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    modalState.invertBtn.classList.toggle('is-active', enabled);
  }

  function closePdfModal() {
    if (!modalState.modal) return;
    modalState.modal.classList.remove('active');
    modalState.modal.setAttribute('aria-hidden', 'true');
    setInvertMode(false);

    if (modalState.frame) {
      modalState.frame.src = 'about:blank';
    }

    modalState.currentPdfUrl = '';
    modalState.currentFilename = '';
    document.body.style.overflow = '';
  }

  function openPdfModal(item, pdfUrl) {
    if (!modalState.modal || !modalState.frame) {
      window.open(pdfUrl, '_blank', 'noopener');
      return;
    }

    modalState.currentPdfUrl = pdfUrl;
    modalState.currentFilename = item.filename;

    if (modalState.title) {
      modalState.title.textContent = `${item.name} (${item.year})`;
    }

    if (modalState.openTabBtn) {
      modalState.openTabBtn.href = pdfUrl;
    }

    if (modalState.downloadBtn) {
      modalState.downloadBtn.href = pdfUrl;
      modalState.downloadBtn.setAttribute('download', item.filename);
    }

    setInvertMode(false);
    modalState.frame.src = buildPdfViewerUrl(pdfUrl);

    modalState.modal.classList.add('active');
    modalState.modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function initPdfModal() {
    modalState.modal = document.getElementById('formulaModal');
    modalState.body = document.getElementById('formulaModalBody');
    modalState.closeBtn = document.getElementById('formulaModalClose');
    modalState.title = document.getElementById('formulaModalTitle');
    modalState.frame = document.getElementById('formulaPdfFrame');
    modalState.openTabBtn = document.getElementById('formulaOpenTab');
    modalState.downloadBtn = document.getElementById('formulaDownload');
    modalState.invertBtn = document.getElementById('formulaInvert');

    if (!modalState.modal) return;

    if (modalState.closeBtn) {
      modalState.closeBtn.addEventListener('click', closePdfModal);
    }

    modalState.modal.addEventListener('click', (e) => {
      if (e.target === modalState.modal) {
        closePdfModal();
      }
    });

    if (modalState.invertBtn) {
      modalState.invertBtn.addEventListener('click', () => {
        const next = !(modalState.body && modalState.body.classList.contains('is-inverted'));
        setInvertMode(next);
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modalState.modal.classList.contains('active')) {
        closePdfModal();
      }
    });
  }

  function subjectIcon(name) {
    const n = name.toLowerCase();
    if (n.includes('math'))    return 'bi-calculator';
    if (n.includes('physics')) return 'bi-lightning';
    if (n.includes('chem'))    return 'bi-droplet-half';
    if (n.includes('computer'))return 'bi-laptop';
    if (n.includes('business'))return 'bi-briefcase';
    if (n.includes('ess'))     return 'bi-tree';
    if (n.includes('brainrot')) return 'bi-heartbreak';
    if (n.includes('exam'))    return 'bi-calendar-event';
    return 'bi-journal-bookmark';
  }

  function buildAriaLabel(item) {
    const subject = item.seoName || item.name;
    if (subject.toLowerCase().includes('examination schedule')) {
      return `Open IB ${subject} PDF (${item.year})`;
    }
    return `Open IB ${subject} formula booklet PDF (${item.year})`;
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
          <a href="/booklets/${item.filename}" rel="noopener"
             aria-label="${buildAriaLabel(item)}"
             title="${buildAriaLabel(item)}"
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

      const cardLink = col.querySelector('.neo-formula-card');
      if (cardLink) {
        const pdfUrl = `/booklets/${item.filename}`;
        cardLink.addEventListener('click', (e) => {
          if (e.defaultPrevented) return;
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          openPdfModal(item, pdfUrl);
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
      initPdfModal();
      render();
    });
  } else {
    initPdfModal();
    render();
  }
})();
