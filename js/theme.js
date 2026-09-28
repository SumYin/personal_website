(function () {
  'use strict';

  const STORAGE_KEY = 'sumyin-theme-preference';
  /* Dark is the house style; light is the alternate. */
  const THEME_ORDER = ['dark', 'light', 'system'];
  const THEME_META = {
    dark: { icon: 'bi-moon-stars-fill', label: 'Dark' },
    light: { icon: 'bi-sun-fill', label: 'Light' },
    system: { icon: 'bi-circle-half', label: 'System' },
  };
  const root = document.documentElement;
  const darkMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

  let currentPreference = normalizePreference(window.localStorage.getItem(STORAGE_KEY));

  function normalizePreference(value) {
    return THEME_ORDER.includes(value) ? value : 'dark';
  }

  function resolveTheme(preference) {
    if (preference === 'system') {
      return darkMediaQuery.matches ? 'dark' : 'light';
    }
    return preference;
  }

  function getNextPreference(preference) {
    const index = THEME_ORDER.indexOf(preference);
    return THEME_ORDER[(index + 1) % THEME_ORDER.length];
  }

  function updateToggleButtons(preference, resolvedTheme) {
    const meta = THEME_META[preference];
    const nextPreference = getNextPreference(preference);
    const nextMeta = THEME_META[nextPreference];

    document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      const label = button.querySelector('[data-theme-label]');
      if (label) {
        label.textContent = meta.label;
      }

      const icon = button.querySelector('[data-theme-icon]');
      if (icon) {
        icon.classList.remove('bi-circle-half', 'bi-moon-stars-fill', 'bi-sun-fill');
        icon.classList.add(meta.icon);
      }

      button.setAttribute(
        'aria-label',
        `Theme ${meta.label}. Switch to ${nextMeta.label}.`
      );
      button.title = `Theme: ${meta.label}`;
      button.dataset.themePreference = preference;
      button.dataset.themeResolved = resolvedTheme;
    });
  }

  function applyTheme(preference, options = {}) {
    const safePreference = normalizePreference(preference);
    const resolvedTheme = resolveTheme(safePreference);

    currentPreference = safePreference;

    root.setAttribute('data-theme', resolvedTheme);

    root.setAttribute('data-theme-preference', safePreference);

    if (options.persist) {
      window.localStorage.setItem(STORAGE_KEY, safePreference);
    }

    updateToggleButtons(safePreference, resolvedTheme);
    window.dispatchEvent(
      new CustomEvent('neo-theme-change', {
        detail: { preference: safePreference, theme: resolvedTheme },
      })
    );
  }

  function initThemeToggle() {
    document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      button.addEventListener('click', () => {
        const nextPreference = getNextPreference(currentPreference);
        applyTheme(nextPreference, { persist: true });
      });
    });

    updateToggleButtons(currentPreference, resolveTheme(currentPreference));
  }

  darkMediaQuery.addEventListener('change', () => {
    if (currentPreference === 'system') {
      applyTheme('system');
    }
  });

  applyTheme(currentPreference);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initThemeToggle);
  } else {
    initThemeToggle();
  }
})();
