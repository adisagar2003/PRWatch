// Feature flags: open the site with ?flags=name or ?flags=one,two.
// Mark new content with data-flag="name" and hidden. It stays off unless named.
(() => {
  const on = (new URLSearchParams(location.search).get('flags') || '').split(',');
  for (const item of document.querySelectorAll('[data-flag]')) {
    if (on.includes(item.dataset.flag)) item.hidden = false;
  }
})();
