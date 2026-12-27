/*
 * Chooses the page's language and loads that language's texts (js/translations-<lang>.js).
 * It runs in the <head> before everything else, so that main.js finds the texts ready and the
 * reader downloads one language and not four. main.js loads another file when the language changes.
 */
(function () {
  "use strict";
  var LANGS = ["ru", "en", "he", "uk"];
  var KEY = "jojo-lang";
  function known(l) { return l && LANGS.indexOf(l) >= 0 ? l : null; }

  /* A page written in one language (story-<slug>-en.html, contest-he.html…) keeps it;
     the language buttons there open the same page in the other language. */
  function pinned() { return known(document.documentElement.getAttribute("data-page-lang")); }
  /* ?lang=en in the address (links from search engines and letters) wins over the saved choice. */
  function fromUrl() { return known(new URLSearchParams(location.search).get("lang")); }
  function saved() { try { return known(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function fromBrowser() {
    var nav = navigator.languages || [navigator.language || ""];
    for (var i = 0; i < nav.length; i++) {
      var l = String(nav[i]).slice(0, 2).toLowerCase();
      if (l === "iw") return "he";
      if (known(l)) return l;
    }
    return "en";
  }
  function file(l) { return "js/translations-" + l + ".js?v=dev"; }

  var initial = pinned() || fromUrl() || saved() || fromBrowser();
  window.JOJO_LANG = { all: LANGS, key: KEY, initial: initial, pinned: pinned, fromUrl: fromUrl, saved: saved, file: file };
  // Written into the page, not appended: only so does it keep its turn before the deferred scripts below.
  document.write('<script src="' + file(initial) + '" defer><\/script>');
})();
