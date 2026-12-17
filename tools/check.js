// Kapsam denetimi: çıkarılan aday metinlerden hangilerinin sözlükte olmadığını listeler.
// Kullanım: node tools/check.js  (önce extract.js + classify.js ile build/candidates.json üretilmiş olmalı)
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const norm = (s) => s.replace(/\s+/g, ' ').trim();

const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'app', 'tr-dict.json'), 'utf8'));
const cands = JSON.parse(fs.readFileSync(path.join(ROOT, 'build', 'candidates.json'), 'utf8'));
const pats = new Set(dict.patterns.map(([en]) => en));
const missing = [];
for (const c of cands) {
  const n = norm(c.text.replace(/\\n/g, '\n'));
  if (!n) continue;
  if (dict.exact[n] !== undefined || pats.has(n)) continue;
  missing.push(n);
}
fs.writeFileSync(path.join(ROOT, 'build', 'uncovered.txt'), missing.join('\n'));
console.log(`aday ${cands.length}, sözlükte olmayan ${missing.length} → build/uncovered.txt`);
