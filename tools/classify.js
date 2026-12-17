// Filters extracted literals down to likely user-facing UI strings.
// Usage: node classify.js literals.json bundleDir out-candidates.json
const fs = require('fs');
const path = require('path');
const lits = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const dir = process.argv[3];
const out = process.argv[4];

// Mark "app code" zones: regions near JSX runtime usage (Mendeley's own React code).
const zones = {};
for (const f of new Set(lits.map(l => l.file))) {
  const s = fs.readFileSync(path.join(dir, f), 'utf8');
  const marks = [];
  const re = /import_jsx_runtime|useSelector|useDispatch|styled\.|track\(`/g;
  let m;
  while ((m = re.exec(s))) marks.push(m.index);
  zones[f] = marks;
}
function nearApp(f, pos, radius = 4000) {
  const a = zones[f];
  let lo = 0, hi = a.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] < pos) lo = mid + 1; else hi = mid - 1;
  }
  const c = [a[lo], a[lo - 1]].filter(x => x !== undefined);
  return c.some(x => Math.abs(x - pos) < radius);
}

const UI_KEY = /(children|placeholder|title|label|"aria-label"|ariaLabel|tooltip|tooltipText|text|message|description|heading|header|subtitle|subTitle|name|buttonText|buttonLabel|confirmText|confirmLabel|cancelText|cancelLabel|content|helpText|errorMessage|emptyText|caption|alt|body|primaryButtonText|secondaryButtonText|actionText|linkText|info|hint|notification|warning|error|successMessage|displayName|tabName|emptyMessage)\s*:\s*$/;

function textOf(l) {
  return l.parts.map((p, i) => (i ? `{${i - 1}}` : '') + p).join('');
}

const seen = new Map();
for (const l of lits) {
  if (!nearApp(l.file, l.pos)) continue;
  const t = textOf(l);
  const plain = l.parts.join(' ');
  if (!/[a-z]/.test(plain)) continue;                 // needs lowercase letters
  if (/[<>;=|\\{}]|=>|\bfunction\b|\breturn\b/.test(plain)) continue; // code-ish
  if (/https?:|www\.|\.(js|json|html|css|svg|png|pdf)\b|^\.?\//.test(plain)) continue;
  if (/^[a-z]+[A-Z]\w*$/.test(t)) continue;          // camelCase identifiers
  if (/^[\w-]+$/.test(t) && !/^[A-Z][a-z]/.test(t)) continue; // kebab/lower ids
  if (/^(md|mrm|data|aria|js|css):/.test(t)) continue;
  if (/\d+(px|rem|em|ms|s|%)\b/.test(plain) && !/ [a-z]{3,} [a-z]{3,}/.test(plain)) continue; // css
  if (/^(Mozilla|AppleWebKit|Chrome|Safari)/.test(t)) continue;
  if (/^M[\d.\-]|^(translate|rotate|scale|matrix|calc|rgba?|hsla?|var)\(|^(solid|dashed|dotted) /.test(t)) continue;
  if (/^[a-z-]+:\s?\{\d\}/.test(t) || /^\[[\w:-]+\]/.test(t)) continue; // css decl / log prefixes
  if (/(Error|throw |console\.\w+|log\$?\d*\.(debug|info|warn|error)|logger\.\w+|warn|invariant|assert)\($/.test(l.ctx)) continue;
  const tail = l.ctx.replace(/\s+$/, '');
  const uiKey = UI_KEY.test(tail) || /children:\[[^\]]*$/.test(tail) || /[?:]$/.test(tail) || /,$/.test(tail);
  const hasSpace = /\s\S/.test(t.trim());
  const capWord = /^[A-Z][a-z]/.test(t.trim());
  if (!(hasSpace || (capWord && uiKey))) continue;
  const key = t;
  if (!seen.has(key)) seen.set(key, { text: t, exprs: l.exprs, n: 0, uiKey: false, ctx: l.ctx.slice(-40) });
  const e = seen.get(key);
  e.n++; if (uiKey) e.uiKey = true;
}
const arr = [...seen.values()];
fs.writeFileSync(out, JSON.stringify(arr, null, 0));
console.log('candidates', arr.length, 'static', arr.filter(a => !a.exprs).length, 'interpolated', arr.filter(a => a.exprs).length, 'uiKey', arr.filter(a => a.uiKey).length);
