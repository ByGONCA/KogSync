export const THEME_INIT_SCRIPT = `(function() {
  try {
    var saved = localStorage.getItem('kogsync-theme');
    var theme = saved === 'light' || saved === 'dark' ? saved : 'dark';
    var root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.add('light');
      root.classList.remove('dark');
    }
    var savedDensity = localStorage.getItem('kogsync-density');
    root.dataset.density = savedDensity === 'compact' ? 'compact' : 'comfortable';
    var savedReduceMotion = localStorage.getItem('kogsync-reduce-motion');
    var osReduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.dataset.reduceMotion =
      savedReduceMotion === 'true'
        ? 'true'
        : savedReduceMotion === 'false'
          ? 'false'
          : osReduceMotion
            ? 'true'
            : 'false';
  } catch (e) {}
})();`;
