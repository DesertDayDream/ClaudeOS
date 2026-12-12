// Spanish mode. ⚙ → Language picks Auto (the language Windows or macOS shows), English or Español; the
// server keeps the choice (it also tells Claude to answer in Spanish) and this page caches it so the
// first paint is already in the right language. The interface is written in English; in Spanish this
// translates the page as it is drawn: every text node and title/placeholder/aria-label, by whole text,
// by pattern ("{} min ago"), or sentence by sentence. Chat messages, code, editors and terminals are
// never translated (they are the user's and Claude's own words). The words live in i18n-es.js.
(function () {
  var KEY = 'claudeos.lang', pick = 'auto';
  try { pick = localStorage.getItem(KEY) || 'auto'; } catch (e) {}
  var systemTag = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
  var of = function (tag) { return /^es\b/i.test(String(tag || '')) ? 'es' : 'en'; };
  var lang = pick === 'en' || pick === 'es' ? pick : of(systemTag);
  document.documentElement.lang = lang;

  var dict = lang === 'es' ? (window.I18N_ES || {}) : {};
  var exact = new Map(), patterns = [], cache = new Map();
  var norm = function (s) { return s.replace(/\s+/g, ' ').trim(); };
  Object.keys(dict).forEach(function (k) {
    if (k.indexOf('{}') < 0) { exact.set(norm(k), dict[k]); return; }
    var lits = norm(k).split('{}');
    patterns.push({ lits: lits, size: lits.join('').length, to: dict[k] });
  });
  // the longest (most specific) pattern first
  patterns.sort(function (a, b) { return b.size - a.size; });
  // "{} of {} runs" against a text: the parts between the literals, or null. Each literal is found at its first
  // place after the one before (what a lazy regex would pick), so it is linear: regexes like ^(.*?)(.*?)… · (.*?)$
  // backtrack for seconds on a long line and froze the page.
  function match(lits, s) {
    var first = lits[0], last = lits[lits.length - 1];
    if (s.length < first.length + last.length || s.lastIndexOf(first, 0) !== 0) return null;
    var end = s.length - last.length;
    if (s.indexOf(last, end) !== end) return null;
    var caps = [], at = first.length;
    for (var i = 1; i < lits.length - 1; i++) {
      var j = lits[i] ? s.indexOf(lits[i], at) : at;
      if (j < 0 || j + lits[i].length > end) return null;
      caps.push(s.slice(at, j));
      at = j + lits[i].length;
    }
    if (at > end) return null;
    caps.push(s.slice(at, end));
    return caps;
  }

  function fill(to, caps) {
    var i = 0;
    return to.replace(/\{(\d*)\}/g, function (_, n) { var v = caps[n === '' ? i++ : Number(n)]; return v == null ? '' : (exact.get(v.trim()) ? v.replace(v.trim(), exact.get(v.trim())) : v); });
  }
  function one(s) {
    if (exact.has(s)) return exact.get(s);
    for (var i = 0; i < patterns.length; i++) {
      var m = match(patterns[i].lits, s);
      if (m) return fill(patterns[i].to, m);
    }
    return null;
  }
  // English text -> Spanish, or null when there is nothing to change
  function tr(text) {
    var s = norm(text);
    if (!s || !/[A-Za-z]/.test(s)) return null;
    if (cache.has(s)) return cache.get(s);
    var out = one(s);
    if (out == null) {
      // composed text ("Running 0.3.56. In-app updates are off…"): sentence by sentence
      var parts = s.split(/(?<=[.!?…:·])\s+/);
      if (parts.length > 1) {
        var hit = false;
        out = parts.map(function (p) { var t = one(p); if (t != null) hit = true; return t == null ? p : t; }).join(' ');
        if (!hit) out = null;
      }
    }
    if (cache.size > 20000) cache.clear();
    cache.set(s, out);
    return out;
  }
  function t(text) {
    if (lang === 'en' || text == null) return text;
    var r = tr(String(text));
    if (r == null) return text;
    var lead = String(text).match(/^\s*/)[0], trail = String(text).match(/\s*$/)[0];
    return lead + r + trail;
  }

  var SKIP = '.body, .msg.user, .think > div, .pv-doc, pre, code, textarea, script, style, [contenteditable], .xterm, .cm-editor, [translate="no"], [data-no-i18n]';
  var ATTRS = ['title', 'placeholder', 'aria-label', 'data-tip'];
  var skipped = function (el) { return !el || (el.closest && el.closest(SKIP)); };
  function text(node) {
    if (skipped(node.parentElement)) return;
    var v = node.nodeValue, r = t(v);
    if (r !== v) node.nodeValue = r;
  }
  function attrs(el) {
    if (el.tagName === 'TEXTAREA' && !skipped(el.parentElement)) return fields(el);
    if (skipped(el)) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var v = el.getAttribute(ATTRS[i]);
      if (v) { var r = t(v); if (r !== v) el.setAttribute(ATTRS[i], r); }
    }
    if (el.tagName === 'INPUT' && (el.type === 'button' || el.type === 'submit') && el.value) { var r2 = t(el.value); if (r2 !== el.value) el.value = r2; }
  }
  function fields(el) {
    for (var i = 0; i < ATTRS.length; i++) {
      var v = el.getAttribute(ATTRS[i]);
      if (v) { var r = t(v); if (r !== v) el.setAttribute(ATTRS[i], r); }
    }
  }
  function walk(root) {
    if (root.nodeType === 3) return text(root);
    if (root.nodeType !== 1) return;
    if (root.tagName === 'TEXTAREA') return attrs(root);
    if (skipped(root)) return;
    attrs(root);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: function (n) {
        if (n.nodeType !== 1 || !n.matches(SKIP)) return NodeFilter.FILTER_ACCEPT;
        if (n.tagName === 'TEXTAREA') fields(n); // its placeholder and title, never what is typed in it
        return NodeFilter.FILTER_REJECT;
      },
    });
    var n;
    while ((n = w.nextNode())) n.nodeType === 3 ? text(n) : attrs(n);
  }

  function start() {
    walk(document.body);
    if (document.title) document.title = t(document.title);
    new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (m.type === 'childList') m.addedNodes.forEach(walk);
        else if (m.type === 'characterData') text(m.target);
        else if (m.type === 'attributes') attrs(m.target);
      }
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  if (lang === 'es') {
    // labels the 3D view paints on canvases
    ['fillText', 'strokeText', 'measureText'].forEach(function (k) {
      var orig = CanvasRenderingContext2D.prototype[k];
      CanvasRenderingContext2D.prototype[k] = function (s) { var a = [].slice.call(arguments); a[0] = t(s); return orig.apply(this, a); };
    });
    // the browser's own dialogs
    ['alert', 'confirm', 'prompt'].forEach(function (k) {
      var orig = window[k].bind(window);
      window[k] = function (msg, def) { return orig(t(msg), def); };
    });
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }

  // settings.js: the server's choice wins (it may have changed in another window); a change reloads the page
  function sync(serverPick) {
    var p = serverPick === 'en' || serverPick === 'es' ? serverPick : 'auto';
    try { localStorage.setItem(KEY, p); } catch (e) {}
    var next = p === 'auto' ? of(systemTag) : p;
    if (next !== lang) location.reload();
  }
  window.I18N = { lang: lang, pick: pick, system: of(systemTag), systemTag: systemTag, t: t, sync: sync };
  window.t = t;
})();
