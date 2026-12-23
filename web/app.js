(() => {
  const $ = (selector) => document.querySelector(selector);
  const all = (selector) => Array.from(document.querySelectorAll(selector));

  let statusTimer;
  for (const button of all('.cmd')) {
    let iconTimer;
    button.addEventListener('click', async () => {
      const code = button.querySelector('code');
      const icon = button.querySelector('use');
      const status = $('#copy-status');
      clearTimeout(statusTimer);
      clearTimeout(iconTimer);
      try {
        await navigator.clipboard.writeText(code.textContent);
        icon.setAttribute('href', '#check');
        status.textContent = 'Copied ' + code.textContent;
      } catch {
        const range = document.createRange();
        range.selectNodeContents(code);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        status.textContent = 'Command selected. Use your device’s Copy action.';
      }
      iconTimer = setTimeout(() => icon.setAttribute('href', '#copy'), 2200);
      statusTimer = setTimeout(() => {
        status.textContent = '';
      }, 2200);
    });
  }

  // All scenes share one CSS clock. Pause off screen without resetting the story.
  const film = $('#film');
  const player = $('#playback');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = reduced.matches;
  let visible = false;
  function syncFilm() {
    film.classList.toggle('playing', visible && !paused && !document.hidden);
    player.setAttribute('aria-label', paused ? 'Play walkthrough' : 'Pause walkthrough');
    player.querySelector('use').setAttribute('href', paused ? '#play' : '#pause');
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncFilm();
  }, { threshold: 0.25 }).observe(film);
  player.addEventListener('click', () => {
    paused = !paused;
    syncFilm();
  });
  reduced.addEventListener('change', () => {
    paused = reduced.matches;
    syncFilm();
  });
  document.addEventListener('visibilitychange', syncFilm);
  syncFilm();
  if (paused) {
    // Start on the complete diff for people who opt out of autoplay.
    for (const animation of film.getAnimations({ subtree: true })) animation.currentTime = 2600;
  }

  // Keep the original documentation bookmarks useful when a chapter is collapsed.
  function openChapter() {
    const target = document.getElementById(location.hash.slice(1));
    if (target?.matches('details')) {
      target.open = true;
      target.scrollIntoView();
    }
  }
  for (const link of all('a[href="#security"]')) {
    link.addEventListener('click', () => {
      $('#security').open = true;
    });
  }
  window.addEventListener('hashchange', openChapter);
  openChapter();
})();
