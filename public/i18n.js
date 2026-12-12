// The interface language, done the way Claude Desktop does it: one catalog per locale (public/locales/es-419.json),
// and the code asks for each string when it draws it: $t('5 min ago') in plain text, $t.h(...) in HTML, $t.a(...)
// in an attribute. Keys are the English text, {} marks a part that changes ({0} {1}… when Spanish reorders them).
// Nothing watches or rewrites the page: chat messages, code and editors are never touched, and a missing string
// just shows in English. The server picks the language (⚙ → Language, or the system's), translates the static
// page once and hands this file the catalog in window.I18N_MESSAGES; a change reloads the page.
(function () {
  var lang = document.documentElement.getAttribute('data-lang') || 'en';
  var messages = (lang !== 'en' && window.I18N_MESSAGES) || {};
  var systemTag = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
  var of = function (tag) { return /^es\b/i.test(String(tag || '')) ? 'es' : 'en'; };
  var escape = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };

  // the message for key with its {} parts filled from args; html escapes the message's own text, never the args
  function format(key, args, html) {
    var msg = messages[key];
    if (msg == null) msg = key;
    var i = 0, out = '', at = 0, re = /\{(\d*)\}/g, m;
    while ((m = re.exec(msg))) {
      var text = msg.slice(at, m.index);
      out += html ? escape(text) : text;
      var v = args[m[1] === '' ? i++ : Number(m[1])];
      out += v == null ? '' : v;
      at = m.index + m[0].length;
    }
    var rest = msg.slice(at);
    return out + (html ? escape(rest) : rest);
  }
  function $t(key) { return format(key, [].slice.call(arguments, 1), false); }
  $t.h = function (key) { return format(key, [].slice.call(arguments, 1), true); };
  $t.a = $t.h;

  // settings.js: the server's choice; when it differs from the page, reload so the server draws it in the new language
  function sync(serverLang) {
    if ((serverLang === 'es' ? 'es' : 'en') !== lang) location.reload();
  }
  window.$t = $t;
  window.I18N = { lang: lang, system: of(systemTag), systemTag: systemTag, t: $t, sync: sync };
})();
