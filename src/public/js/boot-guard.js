// A classic script on purpose (not a module, no imports), so it still runs when the app's own scripts fail to load.
// If main.js or one of the files it needs is missing or broken (for example after an update that copied only some files),
// the page would stay blank. This puts a plain message there instead. Text only: no buttons or symbols.
(function () {
  var shown = false;
  function show() {
    if (shown || window.__lvttBooted) return;
    var view = document.getElementById('view');
    if (!view || view.childNodes.length) return; // the app drew something, so it got going
    shown = true;
    var wrap = document.createElement('div'); wrap.className = 'wrap'; wrap.setAttribute('data-testid', 'boot-failed');
    var card = document.createElement('div'); card.className = 'card'; card.setAttribute('role', 'alert');
    var h = document.createElement('h1'); h.textContent = 'LyrianVTT could not finish loading';
    var p1 = document.createElement('p'); p1.textContent = 'Reload the page with Ctrl+Shift+R (Cmd+Shift+R on a Mac).';
    var p2 = document.createElement('p'); p2.textContent = 'If it keeps happening just after an update, some of the app files were probably not copied. Stop the app, copy all the files from the new copy again (keep your data folder), start it, and reload.';
    card.appendChild(h); card.appendChild(p1); card.appendChild(p2); wrap.appendChild(card); view.appendChild(wrap);
  }
  // A script that fails to load raises an error on its own element; capturing it on the window is the only way to hear it.
  window.addEventListener('error', function (e) { var t = e && e.target; if (t && t.tagName === 'SCRIPT') show(); }, true);
  // Backup for a script that loads but never finishes starting.
  setTimeout(show, 15000);
})();
