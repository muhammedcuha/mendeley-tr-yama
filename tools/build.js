// Yamayı derler: sözlük TSV'lerini birleştirir ve dağıtılacak "app" klasörünü üretir.
// Kullanım: node tools/build.js [Mendeley kurulum klasörü]
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'dist', 'app');
const INSTALL_DIR = process.argv[2] || 'C:\\Program Files\\Mendeley Reference Manager';
const PROJECT = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const PATCH_VERSION = PROJECT.version;

// Kullanıcı verisi alanlarında (ör. referans tablosu hücreleri) bile çevrilmesi güvenli metinler.
const SAFE_IN_DATA = [
  'Missing title', 'Missing source', 'Missing year', 'unknown date', 'Unknown', 'Just now',
  'Invalid Date', 'Undefined', 'Unspecified', 'No authors',
  '{0} minute ago', '{0} minutes ago', '{0} hour ago', '{0} hours ago', '{0} et al.',
];

const norm = (s) => s.replace(/\s+/g, ' ').trim();
const unescape = (s) => s.replace(/\\n/g, '\n').replace(/\\t/g, '\t');

function readDict() {
  const files = fs.readdirSync(path.join(SRC, 'dict')).filter((f) => f.endsWith('.tsv')).sort();
  const exact = {};
  const patterns = new Map();
  const where = {};
  let dups = 0;
  for (const f of files) {
    const lines = fs.readFileSync(path.join(SRC, 'dict', f), 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      if (!line.trim() || line.startsWith('#')) return;
      const tab = line.indexOf('\t');
      if (tab < 0) { console.warn(`UYARI ${f}:${i + 1} sekme yok`); return; }
      const en = norm(unescape(line.slice(0, tab)));
      const tr = norm(unescape(line.slice(tab + 1)));
      if (!en || !tr) return;
      const isPattern = /\{\d+\}/.test(en);
      const target = isPattern ? patterns : null;
      const prev = isPattern ? patterns.get(en) : exact[en];
      if (prev !== undefined && prev !== tr) {
        dups++;
        console.warn(`UYARI çift anahtar "${en}" (${where[en]} → ${f}:${i + 1}); sonuncusu kullanılır`);
      }
      where[en] = `${f}:${i + 1}`;
      if (target) target.set(en, tr); else exact[en] = tr;
    });
  }
  // Yalnızca yer tutuculardan oluşan, harf içermeyen kalıplar çok geniş eşleşir: at.
  const pats = [...patterns].filter(([en]) => en.replace(/\{\d+\}/g, '').replace(/[^A-Za-z]/g, '').length >= 3);
  return { exact, patterns: pats, safeInData: SAFE_IN_DATA, dups };
}

// Basit asar okuyucu: kurulu app.asar içinden package.json alır.
function readAsarFile(asarPath, inner) {
  const fd = fs.openSync(asarPath, 'r');
  try {
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    const headerSize = head.readUInt32LE(4);
    const jsonLen = head.readUInt32LE(12);
    const hbuf = Buffer.alloc(jsonLen);
    fs.readSync(fd, hbuf, 0, jsonLen, 16);
    const header = JSON.parse(hbuf.toString('utf8'));
    let node = header;
    for (const part of inner.split('/')) node = node.files[part];
    const buf = Buffer.alloc(node.size);
    fs.readSync(fd, buf, 0, node.size, 8 + headerSize + Number(node.offset));
    return buf.toString('utf8');
  } finally { fs.closeSync(fd); }
}

// Küçük, düz (alt klasörsüz) bir asar arşivi yazar.
function writeAsar(outFile, dir) {
  const names = fs.readdirSync(dir).sort();
  const files = {};
  const blobs = [];
  let offset = 0;
  for (const n of names) {
    const buf = fs.readFileSync(path.join(dir, n));
    files[n] = { size: buf.length, offset: String(offset) };
    blobs.push(buf);
    offset += buf.length;
  }
  const json = Buffer.from(JSON.stringify({ files }), 'utf8');
  const pad = (4 - (json.length % 4)) % 4;
  const payloadSize = 4 + json.length + pad;     // string uzunluğu + string + hizalama
  const headerPickleSize = 4 + payloadSize;       // pickle boyut alanı + yük
  const head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(headerPickleSize, 4);
  head.writeUInt32LE(payloadSize, 8);
  head.writeInt32LE(json.length, 12);
  fs.writeFileSync(outFile, Buffer.concat([head, json, Buffer.alloc(pad), ...blobs]));
  // Doğrulama: yazılan arşivden geri oku.
  for (const n of names) {
    if (readAsarFile(outFile, n) !== fs.readFileSync(path.join(dir, n), 'utf8')) throw new Error(`asar doğrulama hatası: ${n}`);
  }
}

function main() {
  const dict = readDict();
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  // Yama kuruluysa orijinal paket app-original.asar adını taşır.
  const res = path.join(INSTALL_DIR, 'resources');
  const origAsar = fs.existsSync(path.join(res, 'app-original.asar')) ? path.join(res, 'app-original.asar') : path.join(res, 'app.asar');
  // Mendeley kurulu değilse (ör. GitHub Actions) depodaki hedef sürüm bilgisi kullanılır.
  const pkg = fs.existsSync(origAsar)
    ? JSON.parse(readAsarFile(origAsar, 'package.json'))
    : JSON.parse(fs.readFileSync(path.join(SRC, 'hedef-mendeley.json'), 'utf8'));
  if (!fs.existsSync(origAsar)) console.log('  Mendeley bulunamadı; hedef sürüm src/hedef-mendeley.json dosyasından alındı.');
  const outPkg = {
    name: pkg.name,
    productName: pkg.productName,
    version: pkg.version,
    author: pkg.author,
    description: pkg.description,
    main: 'loader.js',
    trPatch: PATCH_VERSION,
  };
  fs.writeFileSync(path.join(OUT, 'package.json'), JSON.stringify(outPkg, null, 2));
  fs.writeFileSync(path.join(OUT, 'tr-patch-version.json'), JSON.stringify({ version: PATCH_VERSION, builtFor: pkg.version, author: PROJECT.author, homepage: PROJECT.homepage }, null, 2));

  const dictJson = JSON.stringify({ exact: dict.exact, patterns: dict.patterns, safeInData: dict.safeInData });
  fs.writeFileSync(path.join(OUT, 'tr-dict.json'), dictJson);

  const runtime = fs.readFileSync(path.join(SRC, 'runtime.js'), 'utf8');
  if (!runtime.includes('__TR_DICT__;')) throw new Error('runtime.js içinde __TR_DICT__ yer tutucusu yok');
  fs.writeFileSync(path.join(OUT, 'tr-preload.js'), runtime.replace('__TR_DICT__;', () => dictJson + ';'));
  fs.copyFileSync(path.join(SRC, 'loader.js'), path.join(OUT, 'loader.js'));

  const asarOut = path.join(ROOT, 'dist', 'app.asar');
  writeAsar(asarOut, OUT);

  console.log(`Derlendi → ${asarOut} (${fs.statSync(asarOut).size} bayt)`);
  console.log(`  Mendeley ${pkg.version}, yama ${PATCH_VERSION}`);
  console.log(`  ${Object.keys(dict.exact).length} birebir çeviri, ${dict.patterns.length} kalıp, ${dict.dups} çift anahtar`);
}

main();
