// Light or dark, as the person chose it (Settings > Look). Runs before the page is drawn, so there is no flash.
// It is a file of its own, not a script written into the page, because the pages only allow scripts from Life Is itself.
// lifeis.theme is 'light', 'dark' or 'system' (follow this device, which is also what no choice at all means).
(function () {
  var root = document.documentElement;
  var query = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function chosen() {
    try { var c = window.localStorage.getItem('lifeis.theme'); return c === 'light' || c === 'dark' ? c : 'system'; } catch (e) { return 'system'; }
  }
  // The theme (Settings > Look > Theme): none means the classic look. A theme being tried without the unlock is kept for
  // this visit only (sessionStorage); a kept one is in localStorage. Shapes each theme needs are set here as well.
  var THEMES = { plain: 'line', cyber: 'glow', school: 'line', term: 'line', cute: 'none', cape: 'none', ship: 'line', motel: 'line', frog: 'none', island: 'line', azalea: 'line' };
  var WIDE = { cyber: 1, term: 1, ship: 1, island: 1 };
  function theme() {
    var t = null;
    try { t = window.sessionStorage.getItem('lifeis.look.try') || window.localStorage.getItem('lifeis.look'); } catch (e) { /* storage is blocked: classic */ }
    return t && THEMES[t] ? t : null;
  }
  function hour() { var h = new Date().getHours(); return h < 5 || h >= 21 ? 'night' : h < 11 ? 'morning' : h < 17 ? 'midday' : 'evening'; }
  function applyTheme() {
    var t = theme();
    if (t) { root.setAttribute('data-theme', t); root.setAttribute('data-edge', THEMES[t]); root.setAttribute('data-time', hour()); }
    else { root.removeAttribute('data-theme'); root.removeAttribute('data-edge'); root.removeAttribute('data-time'); }
    if (t && WIDE[t]) root.setAttribute('data-wide', ''); else root.removeAttribute('data-wide');
  }
  function apply() {
    applyTheme();
    var c = chosen();
    var dark = c === 'dark' || (c === 'system' && !!query && query.matches);
    if (dark) root.classList.add('dark'); else root.classList.remove('dark');
    root.style.colorScheme = dark ? 'dark' : 'light';
    // The owner's mushroom on cream, or on chocolate, in the browser tab, to match.
    var icon = document.getElementById('tab-icon');
    if (icon) icon.setAttribute('href', (icon.getAttribute('href') || '').replace(/favicon-(light|dark)/, dark ? 'favicon-dark' : 'favicon-light'));
  }
  apply();
  // Left hidden (Settings, Hide now): the tab says nothing about Life Is from the first moment, before anything else loads.
  try { if (window.localStorage.getItem('lifeis.covered')) document.title = 'Page'; } catch (e) { /* storage is blocked: the pages set it once they open */ }
  // Keeps up if the device switches while Life Is is open, or the choice is changed in another tab.
  if (query) { if (query.addEventListener) query.addEventListener('change', apply); else if (query.addListener) query.addListener(apply); }
  window.addEventListener('storage', function (e) { if (!e.key || e.key === 'lifeis.theme' || e.key === 'lifeis.look') apply(); });
  // Plain and quiet's page light follows the time of day.
  setInterval(function () { if (root.getAttribute('data-theme')) root.setAttribute('data-time', hour()); }, 600000);
  // Paper is always black on white: the dark look and the theme are put away while printing and brought back after.
  window.addEventListener('beforeprint', function () { root.classList.remove('dark'); root.removeAttribute('data-theme'); });
  window.addEventListener('afterprint', apply);
  window.lifeisApplyTheme = apply;
  // iPhone and iPad zoom the page in when a box with small writing is tapped, so it runs off the right edge. In the
  // app there is no way back out, as Capacitor turns pinching off. maximum-scale stops that zoom. Safari still lets a
  // person pinch to zoom with it. Not on Android, where it would stop pinching in the browser.
  var apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var viewport = document.querySelector('meta[name="viewport"]');
  if (apple && viewport && !/maximum-scale/.test(viewport.content)) viewport.content += ', maximum-scale=1';
})();
