// The interface language on the server side (see public/i18n.js): the catalog for a language, and the static
// page translated once as it is served. Like Claude Desktop, only whole known strings are swapped; scripts,
// styles and anything not in the catalog stay as they are.
const CATALOGS = { es: 'es-419' };
const cache = new Map();
// the catalog for 'es' (from public/locales/es-419.json), or null for English
export function catalog(lang, readFile) {
  const locale = CATALOGS[lang];
  if (!locale) return null;
  if (!cache.has(locale)) {
    try { cache.set(locale, JSON.parse(readFile(`/locales/${locale}.json`).toString('utf8'))); } catch { cache.set(locale, null); }
  }
  return cache.get(locale);
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0', '#39': "'" };
const decode = s => s.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => ENTITIES[e] ?? (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : m));
const escape = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const norm = s => s.replace(/\s+/g, ' ').trim();

// index.html in the language: text between tags and label attributes that are catalog keys
export function localizeHtml(html, messages) {
  if (!messages) return html;
  const swap = text => {
    const key = norm(decode(text));
    const to = key && messages[key];
    if (to == null || /\{\d*\}/.test(to)) return null;
    const lead = text.match(/^\s*/)[0], trail = text.match(/\s*$/)[0];
    return lead + escape(to) + trail;
  };
  // leave <script> and <style> alone
  return html.split(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)/i).map((part, i) => i % 2 ? part : part
    .replace(/>([^<>]+)</g, (m, text) => { const r = /[A-Za-z]/.test(text) ? swap(text) : null; return r == null ? m : `>${r}<`; })
    .replace(/\b(title|placeholder|aria-label|data-tip|alt)="([^"<>]*)"/g, (m, attr, text) => { const r = /[A-Za-z]/.test(text) ? swap(text) : null; return r == null ? m : `${attr}="${r}"`; })
  ).join('');
}

// the <html> tag and the catalog script for the page
export function pageLanguage(html, lang, messages) {
  const tag = messages ? (lang === 'es' ? 'es-419' : lang) : 'en';
  return html
    .replace('<html lang="en"', `<html lang="${tag}" data-lang="${messages ? lang : 'en'}"`)
    .replace('<script src="/i18n.js"></script>', `${messages ? `<script>window.I18N_MESSAGES = ${JSON.stringify(messages).replace(/</g, '\\u003c')};</script>\n` : ''}<script src="/i18n.js"></script>`);
}
