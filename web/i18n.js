'use strict';
/* Languages. The English text is the key, so English needs no file and anything missing falls back to it.
   A device downloads only its own language (lang/xx.json); the tray menu reads the same files. */
const LANGS = {
  en: 'English', zh: '简体中文', es: 'Español', pt: 'Português (Brasil)', fr: 'Français', de: 'Deutsch', it: 'Italiano',
  pl: 'Polski', ru: 'Русский', tr: 'Türkçe', id: 'Bahasa Indonesia', ja: '日本語', ko: '한국어',
};
let LANG = '';            // '' = English
let LOCALE;               // for dates and numbers; undefined = whatever the browser uses
let WORDS = {}, PATTERNS = null;

const fill = (s, v) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => (v[k] === undefined ? m : v[k])) : s);
/** L('Sent to {name}', { name }) */
function L(key, vars) { return fill(WORDS[key] || key, vars); }

/** Messages from the PC arrive in English; this finds the matching line, "{name}" parts included. */
function trPc(msg) {
  msg = String(msg);
  if (!LANG || WORDS[msg]) return L(msg);
  if (!PATTERNS) {
    PATTERNS = Object.keys(WORDS).filter((k) => /\{\w+\}/.test(k) && k.replace(/\{\w+\}/g, '').trim().length > 6).map((k) => {
      const names = [];
      const re = k.split(/(\{\w+\})/).map((p) => {
        if (/^\{\w+\}$/.test(p)) { names.push(p.slice(1, -1)); return '([\\s\\S]+?)'; }
        return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }).join('');
      return { k, names, re: new RegExp('^' + re + '$') };
    });
  }
  for (const p of PATTERNS) {
    const m = p.re.exec(msg);
    if (m) return L(p.k, Object.fromEntries(p.names.map((n, i) => [n, m[i + 1]])));
  }
  return msg;
}

function pickLang(want) {
  if (LANGS[want]) return want;
  for (const l of navigator.languages || [navigator.language || 'en']) {
    const c = l.toLowerCase().split('-')[0];
    if (LANGS[c]) return c;
  }
  return 'en';
}

async function loadLang(want) {
  const c = pickLang(want);
  if (want) LOCALE = c;
  if (c === 'en') return;
  try {
    const r = await fetch('lang/' + c + '.json');
    if (!r.ok) return;
    WORDS = await r.json();
  } catch (e) { return; }
  LANG = LOCALE = c;
  document.documentElement.lang = c === 'zh' ? 'zh-Hans' : c;
  // Text written straight into index.html
  for (const el of document.querySelectorAll('[data-t]')) el.innerHTML = L(el.innerHTML.trim());
  for (const el of document.querySelectorAll('[title]')) el.title = L(el.title);
}
