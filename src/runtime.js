// Mendeley TR Yama — arayüz çevirmeni (preload, yalıtılmış dünyada çalışır).
// DOM, sayfa ile paylaşılır; bu betik metin düğümlerini ve bazı öznitelikleri sözlüğe göre çevirir.
// React'in kendi değerleri saklanır; yama kapatıldığında orijinal metinler geri yazılır.
/* global __TR_DICT__ */
(function trYama() {
  'use strict';
  if (location.protocol !== 'file:') return; // yalnızca uygulamanın yerel sayfaları

  let ipc = null;
  try { ipc = require('electron').ipcRenderer; } catch { /* ipc yok */ }

  const DICT = __TR_DICT__;
  let state = { enabled: true, logMissing: false };
  try { if (ipc) state = Object.assign(state, ipc.sendSync('tr-patch:get-state') || {}); } catch { /* varsayılan */ }

  // ---------- Sözlük ----------
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const exact = new Map(Object.entries(DICT.exact));
  const safeInData = new Set(DICT.safeInData || []);

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const compile = (list) => list.map(([src, dst]) => {
    const pieces = src.split(/\{(\d+)\}/);
    let re = '^';
    const order = [];
    let longest = '';
    let literal = 0;
    pieces.forEach((p, i) => {
      if (i % 2) { re += '(.*?)'; order.push(Number(p)); } else {
        re += escapeRe(p);
        literal += p.length;
        if (p.trim().length > longest.length) longest = p.trim();
      }
    });
    return { re: new RegExp(re + '$', 's'), order, dst, hint: longest, literal };
  }).sort((a, b) => b.literal - a.literal); // en özgül (en çok sabit metin içeren) kalıp önce
  const patterns = compile(DICT.patterns);
  const dataPatterns = compile(DICT.patterns.filter(([src]) => safeInData.has(src)));

  function matchPattern(text, list = patterns) {
    for (const p of list) {
      if (p.hint && !text.includes(p.hint)) continue;
      const m = p.re.exec(text);
      if (!m) continue;
      const vals = {};
      p.order.forEach((n, i) => {
        const v = m[i + 1];
        const nv = norm(v);
        // Yakalanan parça da çevrilebilir bir metinse çevir (kalıplar dahil; daha kısa olduğu için döngü olmaz).
        const tv = nv && nv.length < text.length ? lookup(nv) : exact.get(nv);
        vals[n] = tv != null ? tv : v;
      });
      return p.dst.replace(/\{(\d+)\}/g, (_, n) => (vals[n] !== undefined ? vals[n] : ''));
    }
    return null;
  }

  const cache = new Map();
  function lookup(n) {
    if (cache.has(n)) return cache.get(n);
    let t = exact.get(n);
    if (t === undefined) t = n.length < 400 ? matchPattern(n) : null;
    if (cache.size > 20000) cache.clear();
    cache.set(n, t);
    return t;
  }

  // Ham metni çevirir; baştaki/sondaki boşlukları korur. Çeviri yoksa null.
  function translate(raw, inData) {
    if (!raw || !/[A-Za-z]/.test(raw)) return null;
    const n = norm(raw);
    let t;
    if (inData) {
      t = safeInData.has(n) ? exact.get(n) : matchPattern(n, dataPatterns);
      if (t == null) return null;
    } else {
      t = lookup(n);
    }
    if (t == null) { noteMissing(n, inData); return null; }
    const lead = /^\s*/.exec(raw)[0];
    const trail = /\s*$/.exec(raw)[0];
    return lead + t + trail;
  }

  // ---------- Hariç tutulan bölgeler ----------
  const SKIP = 'script,style,noscript,textarea,code,pre,[contenteditable=""],[contenteditable="true"],.textLayer,.ProseMirror,.ql-editor,[data-tr-skip]';
  // Kullanıcı verisi gösteren alanlar: yalnızca güvenli yer tutucu metinler çevrilir.
  const DATA = '.body-cell-content,.body-cell,[data-tr-data]';
  const zoneCache = new WeakMap();
  function zoneOf(el) {
    if (!el) return 'skip';
    let z = zoneCache.get(el);
    if (z) return z;
    z = el.closest(SKIP) ? 'skip' : (el.closest(DATA) ? 'data' : 'ui');
    zoneCache.set(el, z);
    return z;
  }

  // ---------- Eksik metin günlüğü ----------
  let pendingMissing = new Set();
  let missingTimer = null;
  function noteMissing(n, inData) {
    if (!state.logMissing || inData || !ipc) return;
    if (n.length < 2 || n.length > 300 || !/[a-z]{2,}/.test(n)) return;
    // Kullanıcı verisi olması muhtemel metinleri kaydetme (Türkçe karakterli başlıklar, e-postalar, yıl içerenler).
    if (/[çğıöşüÇĞİÖŞÜ@]|\b(19|20)\d\d\b/.test(n)) return;
    pendingMissing.add(n);
    if (!missingTimer) {
      missingTimer = setTimeout(() => {
        missingTimer = null;
        const list = [...pendingMissing];
        pendingMissing = new Set();
        try { ipc.send('tr-patch:missing', list); } catch { /* yok say */ }
      }, 3000);
    }
  }

  // ---------- Metin düğümleri ----------
  // rec: { orig: React'in yazdığı değer, applied: bizim yazdığımız değer }
  const textRec = new WeakMap();
  const touchedText = new Set(); // geri alma için (WeakRef)

  function remember(node, rec) {
    textRec.set(node, rec);
    touchedText.add(new WeakRef(node));
  }

  function originalOf(node) {
    const rec = textRec.get(node);
    const cur = node.nodeValue;
    if (rec && cur === rec.applied) return rec.orig;
    if (rec) { rec.orig = cur; rec.applied = undefined; }
    return cur;
  }

  function writeText(node, orig, value) {
    let rec = textRec.get(node);
    if (!rec) { rec = { orig, applied: undefined }; remember(node, rec); }
    rec.orig = orig;
    rec.applied = value;
    if (node.nodeValue !== value) node.nodeValue = value;
  }

  function restoreText(node) {
    const rec = textRec.get(node);
    if (rec && rec.applied !== undefined && node.nodeValue === rec.applied) node.nodeValue = rec.orig;
    textRec.delete(node);
  }

  // ---------- Parçalı cümleler ----------
  // React cümleleri çoğu zaman parçalar: ["5", " set", "s", " of duplicates..."] veya
  // ["This set contains ", <strong>3 duplicates</strong>, " of the same reference"].
  // Böyle bir "cümle kökü" bütün olarak sözlükte aranır; bulunursa çeviri ilk doğrudan
  // metin düğümüne yazılır, diğer parçalar boşaltılır (React düğümleri yerinde kalır).
  const INLINE = new Set(['STRONG', 'B', 'EM', 'I', 'SPAN', 'SMALL', 'SUP', 'SUB', 'MARK', 'U']);

  function textDescendants(root) {
    const out = [];
    for (const k of root.childNodes) {
      if (k.nodeType === 3) out.push(k);
      else if (k.nodeType === 1) for (const g of k.childNodes) if (g.nodeType === 3) out.push(g);
    }
    return out;
  }

  function isPhraseRoot(el) {
    if (!el || el.nodeType !== 1) return false;
    const kids = el.childNodes;
    if (kids.length < 1 || kids.length > 12) return false;
    let texts = 0;
    let len = 0;
    for (const k of kids) {
      if (k.nodeType === 3) { texts++; len += k.nodeValue.length; continue; }
      if (k.nodeType !== 1 || !INLINE.has(k.tagName) || k.childNodes.length > 6) return false;
      for (const g of k.childNodes) {
        if (g.nodeType !== 3) return false;
        texts++; len += g.nodeValue.length;
      }
    }
    return texts >= 2 && len <= 300;
  }

  function processPhrase(root, inData) {
    const nodes = textDescendants(root);
    const origs = nodes.map(originalOf);
    const tr = translate(origs.join(''), inData);
    if (tr == null) return false;
    let target = nodes.findIndex((n) => n.parentNode === root && /\S/.test(originalOf(n)));
    if (target < 0) target = 0;
    nodes.forEach((n, i) => writeText(n, origs[i], i === target ? tr : ''));
    return true;
  }

  function processSingle(node, inData) {
    const orig = originalOf(node);
    const t = translate(orig, inData);
    if (t != null) writeText(node, orig, t);
    else if (textRec.has(node)) restoreText(node);
  }

  function processText(node) {
    const el = node.parentElement;
    const zone = zoneOf(el);
    if (zone === 'skip') return;
    const inData = zone === 'data';
    // En fazla 3 üst öğe içinde cümle kökü ara; en geniş olanı önce dene.
    const chain = [];
    for (let p = el, d = 0; p && d < 3; p = p.parentElement, d++) if (isPhraseRoot(p)) chain.push(p);
    for (let i = chain.length - 1; i >= 0; i--) if (processPhrase(chain[i], inData)) return;
    // Cümle olarak eşleşmedi: parçaları tek tek çevir (önceki cümle yazımlarını da geri alır).
    const targets = chain.length ? textDescendants(chain[chain.length - 1]) : [node];
    for (const n of targets) processSingle(n, inData);
  }

  // ---------- Öznitelikler ----------
  const ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'aria-placeholder', 'aria-description'];
  const attrRec = new WeakMap();
  const touchedEls = new Set();

  function processAttr(el, name) {
    const val = el.getAttribute(name);
    if (val == null) return;
    let recs = attrRec.get(el);
    const rec = recs && recs[name];
    if (rec && val === rec.applied) return;
    if (zoneOf(el) === 'skip' && el.tagName !== 'TEXTAREA') return;
    const t = translate(val, false);
    if (t == null) { if (rec) delete recs[name]; return; }
    if (!recs) { recs = {}; attrRec.set(el, recs); touchedEls.add(new WeakRef(el)); }
    recs[name] = { orig: val, applied: t };
    el.setAttribute(name, t);
  }

  function restoreAttrs(el) {
    const recs = attrRec.get(el);
    if (!recs) return;
    for (const [name, rec] of Object.entries(recs)) {
      if (el.getAttribute(name) === rec.applied) el.setAttribute(name, rec.orig);
    }
    attrRec.delete(el);
  }

  // ---------- Tarama ----------
  function processElement(el) {
    for (const a of ATTRS) if (el.hasAttribute(a)) processAttr(el, a);
  }

  function scan(root) {
    if (!root) return;
    if (root.nodeType === 3) { processText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) {
      if (zoneOf(root) === 'skip') return;
      processElement(root);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (n.nodeType === 1 && n.matches(SKIP)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const texts = [];
    let n = walker.nextNode();
    while (n) {
      if (n.nodeType === 1) processElement(n);
      else texts.push(n);
      n = walker.nextNode();
    }
    // Aynı cümle kökünün parçaları için tekrar işlem yapılmasını önle.
    let lastParent = null;
    for (const t of texts) {
      if (t.parentNode === lastParent && textRec.has(t)) continue;
      lastParent = t.parentNode;
      processText(t);
    }
  }

  const observer = new MutationObserver((muts) => {
    if (!state.enabled) return;
    for (const m of muts) {
      if (m.type === 'childList') {
        m.addedNodes.forEach(scan);
        // Parçalı cümlede kardeş eklenip çıkarılırsa cümle bütün olarak yeniden değerlendirilir.
        if (m.removedNodes.length && m.target.nodeType === 1) {
          const first = textDescendants(m.target)[0];
          if (first) processText(first);
        }
      } else if (m.type === 'characterData') {
        processText(m.target);
      } else if (m.type === 'attributes') {
        processAttr(m.target, m.attributeName);
      }
    }
  });

  const OBS_OPTS = { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS };

  let originalLang = null;
  function enable() {
    const de = document.documentElement;
    if (de) {
      if (originalLang === null) originalLang = de.getAttribute('lang') || '';
      de.setAttribute('lang', 'tr');
    }
    scan(document);
    observer.observe(document, OBS_OPTS);
  }

  function disable() {
    observer.disconnect();
    for (const ref of touchedText) { const n = ref.deref(); if (n) restoreText(n); }
    touchedText.clear();
    for (const ref of touchedEls) { const e = ref.deref(); if (e) restoreAttrs(e); }
    touchedEls.clear();
    const de = document.documentElement;
    if (de && originalLang !== null) {
      if (originalLang) de.setAttribute('lang', originalLang); else de.removeAttribute('lang');
    }
  }

  // Bellek: kopmuş düğüm referanslarını ara sıra temizle.
  setInterval(() => {
    for (const ref of touchedText) if (!ref.deref()) touchedText.delete(ref);
    for (const ref of touchedEls) if (!ref.deref()) touchedEls.delete(ref);
  }, 60000);

  if (ipc) {
    ipc.on('tr-patch:state', (_e, s) => {
      const was = state.enabled;
      state = Object.assign(state, s || {});
      cache.clear();
      if (state.enabled && !was) enable();
      else if (!state.enabled && was) disable();
      else if (state.enabled && state.logMissing) scan(document);
    });
  }

  if (state.enabled) {
    // Preload, belge ayrıştırılmadan önce çalışır: belgeyi en baştan izle.
    observer.observe(document, OBS_OPTS);
    const onReady = () => { if (state.enabled) enable(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReady, { once: true });
    else onReady();
  }
})();
