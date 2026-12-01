// Parser for Valve's text KeyValues format (.vdf / .acf). Keys are kept as written;
// use get() for case-insensitive lookups because Steam is not consistent ("apps" vs "Apps").
function parse(text) {
  let i = 0;
  const n = text.length;

  function skip() {
    while (i < n) {
      const c = text[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '﻿') { i++; continue; }
      if (c === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
      break;
    }
  }

  function token() {
    skip();
    if (i >= n) return null;
    const c = text[i];
    if (c === '{' || c === '}') { i++; return c; }
    if (c === '"') {
      i++;
      let out = '';
      while (i < n && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < n) {
          const e = text[i + 1];
          out += e === 'n' ? '\n' : e === 't' ? '\t' : e;
          i += 2;
        } else out += text[i++];
      }
      i++;
      return { s: out };
    }
    let out = '';
    while (i < n && !/[\s{}"]/.test(text[i])) out += text[i++];
    return { s: out };
  }

  function object() {
    const obj = {};
    while (true) {
      const k = token();
      if (k === null || k === '}') return obj;
      if (k === '{') continue; // malformed, be forgiving
      const v = token();
      if (v === '{') obj[k.s] = object();
      else if (v === null) return obj;
      else if (v === '}') return obj;
      else obj[k.s] = v.s;
      // skip conditional like [$WIN32]
      skip();
      if (text[i] === '[') { while (i < n && text[i] !== ']') i++; i++; }
    }
  }

  return object();
}

function get(obj, ...keys) {
  let cur = obj;
  for (const key of keys) {
    if (!cur || typeof cur !== 'object') return undefined;
    const lower = String(key).toLowerCase();
    const hit = Object.keys(cur).find((k) => k.toLowerCase() === lower);
    cur = hit === undefined ? undefined : cur[hit];
  }
  return cur;
}

module.exports = { parse, get };
