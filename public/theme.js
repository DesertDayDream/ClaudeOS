// The light theme. The stylesheet (style#mainStyle) is written for dark panels with a few hundred colours
// in it; rather than keep a second copy by hand, this gives every rule that names a colour a light twin
// under :root[data-theme="light"]: dark surfaces turn light, light text turns dark, the hue stays.
// style#aeroStyle comes after the twin, so the hand-made Frutiger Aero touches (sky, glass, glossy buttons) win.
// A classic script in <head>, so the twin is in place before the page first draws.
(function () {
  var main = document.getElementById('mainStyle'), aero = document.getElementById('aeroStyle');
  if (!main || !main.sheet) return;
  var ROOT = ':root[data-theme="light"]';
  var TEXT = /^(color|caret-color|fill|stroke|outline-color|text-decoration-color|-webkit-text-fill-color|column-rule-color)$/;

  function hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, h = 0, s = 0, d = max - min;
    if (d) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  function css(h, s, l, a) {
    return 'hsl(' + h.toFixed(1) + ' ' + (s * 100).toFixed(1) + '% ' + (Math.max(0, Math.min(1, l)) * 100).toFixed(1) + '%' + (a < 1 ? ' / ' + +a.toFixed(3) : '') + ')';
  }
  // one colour, for a text-like property or a surface (background, border, shadow, gradient)
  function flip(r, g, b, a, text, shadow) {
    var c = hsl(r, g, b), h = c[0], s = c[1], l = c[2];
    if (text) return l > 0.45 ? css(h, Math.min(1, s * 1.1), Math.max(0.18, Math.min(0.42, 1.02 - l)), a) : null;
    if (shadow) return l < 0.35 ? css(208, 0.6, 0.3, a * 0.55) : null;
    // faint white washes (hover, stripes) become faint blue washes
    if (l > 0.9 && a < 0.5) return css(205, 0.7, 0.4, Math.min(1, a * 1.3));
    // deep panels and wells become light glass
    if (l < 0.35) return css(s < 0.08 ? 205 : h, Math.min(0.6, s * 0.6 + 0.2), Math.min(0.98, 1.02 - l), a < 0.5 ? a * 1.4 : a);
    if (l > 0.8) return css(h, s, 1 - l + 0.05, a);
    return null; // saturated middles (accents, badges) read on both
  }
  var COLOR = /#[0-9a-f]{8}\b|#[0-9a-f]{6}\b|#[0-9a-f]{3,4}\b|rgba?\(([^)]*)\)/gi;
  function parse(m) {
    if (m[0] === '#') {
      var x = m.slice(1);
      if (x.length <= 4) x = x.replace(/./g, '$&$&');
      return [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16), x.length === 8 ? parseInt(x.slice(6, 8), 16) / 255 : 1];
    }
    var p = m.slice(m.indexOf('(') + 1, -1).split(/[\s,/]+/).filter(Boolean).map(function (v, i) { return /%$/.test(v) ? parseFloat(v) / 100 * (i < 3 ? 255 : 1) : parseFloat(v); });
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  function value(prop, v) {
    var text = TEXT.test(prop), shadow = /shadow/.test(prop), changed = false;
    var out = v.replace(COLOR, function (m) {
      var c = parse(m), f = flip(c[0], c[1], c[2], c[3], text, shadow);
      if (f) changed = true;
      return f || m;
    });
    return changed ? out : null;
  }
  // "a, :is(b, c)" → ["a", ":is(b, c)"]
  function split(sel) {
    var out = [], depth = 0, cur = '';
    for (var i = 0; i < sel.length; i++) {
      var ch = sel[i];
      if (ch === '(' || ch === '[') depth++;
      if (ch === ')' || ch === ']') depth--;
      if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }
  function scope(sel) {
    return split(sel).map(function (s) {
      if (/^(:root|html)\b/.test(s)) return s.replace(/^(:root|html)/, ROOT);
      return ROOT + ' ' + s;
    }).join(', ');
  }
  function decls(text) {
    var out = [], depth = 0, cur = '';
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ';' && !depth) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out;
  }
  function rules(list) {
    var out = '';
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r.cssRules && r.conditionText !== undefined) { // @media, @supports
        var inner = rules(r.cssRules);
        if (inner) out += '@' + (r instanceof CSSMediaRule ? 'media ' : 'supports ') + r.conditionText + ' {\n' + inner + '}\n';
        continue;
      }
      if (!r.selectorText || /data-theme/.test(r.selectorText)) continue;
      var body = [];
      decls(r.style.cssText).forEach(function (d) {
        var k = d.indexOf(':');
        if (k < 0) return;
        var prop = d.slice(0, k).trim().toLowerCase(), v = d.slice(k + 1).trim();
        if (prop.slice(0, 2) === '--') return; // the theme's variables are set by hand in aeroStyle
        var nv = value(prop, v);
        if (nv) body.push(prop + ': ' + nv);
      });
      if (body.length) out += scope(r.selectorText) + ' { ' + body.join('; ') + '; }\n';
    }
    return out;
  }
  var twin = document.createElement('style');
  twin.id = 'lightTwin';
  try { twin.textContent = rules(main.sheet.cssRules); } catch (e) { return; }
  (aero || main).parentNode.insertBefore(twin, aero || main.nextSibling);
})();
