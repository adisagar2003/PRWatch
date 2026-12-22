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

  const panel = $('.demo');
  const steps = all('.track button');
  const stages = all('.stage');
  const action = $('.advance');
  const player = $('#playback');
  const durations = [3300, 4100, 6200];
  let index = 0;
  let timer, deadline;
  let remaining = durations[0];

  function render(step, playing, resume = false) {
    if (!resume) remaining = durations[step];
    else if (!playing) remaining = Math.max(0, deadline - performance.now());
    clearTimeout(timer);
    index = step;
    const done = step === steps.length - 1;
    playing = playing && !done;
    panel.dataset.step = step;
    panel.classList.toggle('running', playing);
    steps.forEach((button, i) => {
      button.setAttribute('aria-pressed', i === step);
      button.classList.toggle('past', i < step);
      stages[i].hidden = i !== step;
    });
    $('#count').textContent = '0' + (step + 1) + ' / 04';
    $('#revision').textContent = done ? 'a1c502b' : 'f83a012';
    $('#before').textContent = done ? 'opts.limit || 3' : '3';
    $('.added mark').textContent = done ? '??' : '||';
    action.querySelector('span').textContent = ['Run review', 'See comment', 'Push fix', 'Back to start'][
      step
    ];
    action.querySelector('use').setAttribute('href', done ? '#reset' : '#next');
    player.querySelector('span').textContent = playing
      ? 'Pause'
      : done
        ? 'Replay'
        : step
          ? 'Resume'
          : 'Play demo';
    player.querySelector('use').setAttribute('href', playing ? '#pause' : '#play');
    if (playing) {
      deadline = performance.now() + remaining;
      timer = setTimeout(() => render(step + 1, true), remaining);
    }
  }

  steps.forEach((button, i) => button.addEventListener('click', () => render(i, false)));
  action.addEventListener('click', () => render((index + 1) % stages.length, false));
  player.addEventListener('click', () =>
    render(index === 3 ? 0 : index, !panel.classList.contains('running'), index !== 3),
  );
  $('#try').addEventListener('click', () => render(0, true));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && panel.classList.contains('running')) render(index, false, true);
  });

  const modes = all('.modes button');
  const screens = all('.screen');
  const descriptions = all('.about');
  modes.forEach((button, i) =>
    button.addEventListener('click', () => {
      modes.forEach((tab, j) => {
        tab.setAttribute('aria-pressed', i === j);
        screens[j].hidden = descriptions[j].hidden = i !== j;
      });
    }),
  );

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
