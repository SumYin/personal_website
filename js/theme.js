(function () {
  'use strict';

  /* Two themes, one button: light is the default, dark is the alternate. The
     OS preference is deliberately ignored — the site should look the same for
     everyone until the visitor asks otherwise. */

  const STORAGE_KEY = 'sumyin-theme-preference';
  const DEFAULT_THEME = 'light';
  const THEME_ORDER = ['light', 'dark'];
  const THEME_META = {
    light: { icon: 'bi-sun-fill', label: 'Light' },
    dark: { icon: 'bi-moon-stars-fill', label: 'Dark' },
  };
  const root = document.documentElement;

  let currentPreference = normalizePreference(window.localStorage.getItem(STORAGE_KEY));

  function normalizePreference(value) {
    return THEME_ORDER.includes(value) ? value : DEFAULT_THEME;
  }

  function getNextPreference(preference) {
    const index = THEME_ORDER.indexOf(preference);
    return THEME_ORDER[(index + 1) % THEME_ORDER.length];
  }

  function updateToggleButtons(preference) {
    const meta = THEME_META[preference];
    const nextMeta = THEME_META[getNextPreference(preference)];

    document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      const label = button.querySelector('[data-theme-label]');
      if (label) {
        label.textContent = meta.label;
      }

      const icon = button.querySelector('[data-theme-icon]');
      if (icon) {
        icon.classList.remove('bi-sun-fill', 'bi-moon-stars-fill');
        icon.classList.add(meta.icon);
      }

      button.setAttribute(
        'aria-label',
        `Theme ${meta.label}. Switch to ${nextMeta.label}.`
      );
      button.title = `Theme: ${meta.label}`;
      button.dataset.themePreference = preference;
    });
  }

  function applyTheme(preference, options = {}) {
    const safePreference = normalizePreference(preference);

    currentPreference = safePreference;

    root.setAttribute('data-theme', safePreference);
    root.setAttribute('data-theme-preference', safePreference);

    if (options.persist) {
      window.localStorage.setItem(STORAGE_KEY, safePreference);
    }

    updateToggleButtons(safePreference);
    window.dispatchEvent(
      new CustomEvent('neo-theme-change', {
        detail: { preference: safePreference, theme: safePreference },
      })
    );
  }

  function initThemeToggle() {
    document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      button.addEventListener('click', () => {
        applyTheme(getNextPreference(currentPreference), { persist: true });
      });
    });

    updateToggleButtons(currentPreference);
  }

  /* Runs during parsing, so the stored theme is on <html> before first paint. */
  applyTheme(currentPreference);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initThemeToggle);
  } else {
    initThemeToggle();
  }
})();
