// String/template-literal extractor for minified Mendeley bundles.
// A small JS tokenizer: understands comments, regex literals, quotes and nested templates.
// Usage: node extract.js <bundle.js>... <out.json>
const fs = require('fs');
const files = process.argv.slice(2, -1);
const out = process.argv[process.argv.length - 1];
const results = [];

const REGEX_KEYWORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const REGEX_PREV_PUNCT = new Set('(,=:[!&|?{};+-*%<>~^'.split(''));
const isIdStart = c => /[A-Za-z_$\u0080-￿]/.test(c);
const isIdPart = c => /[A-Za-z0-9_$\u0080-￿]/.test(c);

for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  const file = f.split(/[\\/]/).pop();

  function record(start, end, parts, exprs, kind) {
    results.push({
      file, pos: start, kind,
      ctx: s.slice(Math.max(0, start - 60), start),
      after: s.slice(end, end + 20),
      parts, exprs,
    });
  }

  function skipRegex(j) { // s[j] === '/'
    j++;
    let inClass = false;
    while (j < s.length) {
      const c = s[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '\n') return j; // not a regex after all; bail
      if (inClass) { if (c === ']') inClass = false; }
      else if (c === '[') inClass = true;
      else if (c === '/') { j++; break; }
      j++;
    }
    while (j < s.length && isIdPart(s[j])) j++; // flags
    return j;
  }

  function readQuoted(j) {
    const q = s[j];
    const start = j;
    j++;
    let cur = '';
    while (j < s.length && s[j] !== q) {
      if (s[j] === '\\') { cur += s.slice(j, j + 2); j += 2; continue; }
      cur += s[j]; j++;
    }
    record(start, j + 1, [cur], 0, 'q');
    return j + 1;
  }

  function readTemplate(start) {
    let j = start + 1;
    const parts = [];
    let cur = '';
    let exprs = 0;
    while (j < s.length) {
      const c = s[j];
      if (c === '\\') { cur += s.slice(j, j + 2); j += 2; continue; }
      if (c === '`') { parts.push(cur); j++; break; }
      if (c === '$' && s[j + 1] === '{') {
        parts.push(cur); cur = ''; exprs++;
        j = scanCode(j + 2, true);
        continue;
      }
      cur += c; j++;
    }
    record(start, j, parts, exprs, 't');
    return j;
  }

  // Scans code; when stopAtBrace, returns index after the matching '}'.
  function scanCode(j, stopAtBrace) {
    let depth = 0;
    let prev = null; // last significant token: punct char or word
    while (j < s.length) {
      const c = s[j];
      if (c === ' ' || c === '\n' || c === '\r' || c === '\t') { j++; continue; }
      if (c === '/' && s[j + 1] === '/') { while (j < s.length && s[j] !== '\n') j++; continue; }
      if (c === '/' && s[j + 1] === '*') { const e = s.indexOf('*/', j + 2); j = e < 0 ? s.length : e + 2; continue; }
      if (c === '/') {
        const regexOk = prev === null || (prev.length === 1 && REGEX_PREV_PUNCT.has(prev)) || REGEX_KEYWORDS.has(prev);
        if (regexOk) { j = skipRegex(j); prev = 'REGEX'; continue; }
        j++; prev = '/'; continue;
      }
      if (c === '"' || c === "'") { j = readQuoted(j); prev = 'STR'; continue; }
      if (c === '`') { j = readTemplate(j); prev = 'STR'; continue; }
      if (isIdStart(c)) {
        let k = j + 1;
        while (k < s.length && isIdPart(s[k])) k++;
        prev = s.slice(j, k); j = k; continue;
      }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[j + 1]))) {
        let k = j + 1;
        while (k < s.length && /[0-9A-Za-z_.]/.test(s[k])) k++;
        prev = 'NUM'; j = k; continue;
      }
      if (c === '{') { depth++; prev = '{'; j++; continue; }
      if (c === '}') {
        if (depth === 0 && stopAtBrace) return j + 1;
        depth--; prev = '}'; j++; continue;
      }
      prev = c; j++;
    }
    return j;
  }

  scanCode(0, false);
}
fs.writeFileSync(out, JSON.stringify(results));
console.log('literals', results.length, 'templates', results.filter(r => r.kind === 't').length);
