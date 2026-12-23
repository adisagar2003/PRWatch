// Runs before first paint. The choice lives in a cookie because every launch uses a new port,
// and localStorage is scoped to one port while cookies are shared across 127.0.0.1.
(() => {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const saved = /(?:^|; )prwatch-theme=(light|dark)(?:;|$)/.exec(document.cookie);
  if (saved) root.dataset.theme = saved[1];

  const isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : system.matches);
  const announce = () => document.dispatchEvent(new Event('themechange'));
  function toggle() {
    const dark = !isDark();
    // Choosing what the system already uses goes back to following the system.
    const follow = dark === system.matches;
    if (follow) delete root.dataset.theme;
    else root.dataset.theme = dark ? 'dark' : 'light';
    document.cookie =
      'prwatch-theme=' +
      (follow ? '' : root.dataset.theme) +
      '; Path=/; SameSite=Strict; Max-Age=' +
      (follow ? 0 : 31536000);
    announce();
  }
  system.addEventListener('change', announce);
  window.prwatchTheme = { isDark, toggle };
})();
