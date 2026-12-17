// Mendeley TR Yama — ana süreç yükleyicisi.
// Kurulumda orijinal app.asar, bayt bayt aynı kalacak şekilde app-original.asar olarak yeniden adlandırılır
// ve yerine bu dosyayı içeren küçük bir app.asar konur. Bu dosya çeviri kancalarını kurar, ardından
// orijinal app-original.asar/dist/main.js dosyasını çalıştırır.
// Buradaki hiçbir hata orijinal uygulamanın açılmasını engellememelidir.
'use strict';

const path = require('path');
const fs = require('fs');

const ASAR_DIR = path.join(process.resourcesPath, 'app-original.asar');
// Orijinal giriş noktası package.json'daki "main" alanından okunur (Mendeley ileride değiştirirse diye).
const ORIGINAL_MAIN = (() => {
  try {
    const main = JSON.parse(fs.readFileSync(path.join(ASAR_DIR, 'package.json'), 'utf8')).main;
    if (typeof main === 'string' && main) return path.join(ASAR_DIR, main);
  } catch { /* varsayılana düş */ }
  return path.join(ASAR_DIR, 'dist', 'main.js');
})();
const PRELOAD = path.join(__dirname, 'tr-preload.js');
const DICT_FILE = path.join(__dirname, 'tr-dict.json');
const META = (() => { try { return require('./tr-patch-version.json'); } catch { return {}; } })();
const PATCH_VERSION = META.version || '?';
const HOMEPAGE = META.homepage || 'https://cuha.tr';
const AUTHOR = META.author || 'Muhammed Çuha';

function log(...args) {
  try { console.log('[tr-yama]', ...args); } catch { /* yok say */ }
}
function safe(label, fn) {
  try { return fn(); } catch (e) { log(label, (e && e.stack) || e); return undefined; }
}

safe('kurulum', () => {
  const electron = require('electron');
  const { app, Menu, ipcMain, webContents, shell, dialog } = electron;

  // ---- Sürüm eşitleme: Mendeley güncellenip bu klasör geride kalırsa güncelleyici döngüye girmesin.
  safe('sürüm', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ASAR_DIR, 'package.json'), 'utf8'));
    if (pkg.version && pkg.version !== app.getVersion() && typeof app.setVersion === 'function') {
      app.setVersion(pkg.version);
      log('sürüm eşitlendi', pkg.version);
    }
  });

  // ---- Durum (açık/kapalı) — kullanıcı veri klasöründe saklanır.
  let cfgFile = null;
  const getCfgFile = () => (cfgFile ||= path.join(app.getPath('userData'), 'tr-patch.json'));
  const missingFile = () => path.join(app.getPath('userData'), 'tr-patch-eksik-metinler.txt');
  let state = { enabled: true, logMissing: false };
  safe('durum-oku', () => {
    if (fs.existsSync(getCfgFile())) Object.assign(state, JSON.parse(fs.readFileSync(getCfgFile(), 'utf8')));
  });
  const saveState = () => safe('durum-yaz', () => fs.writeFileSync(getCfgFile(), JSON.stringify(state, null, 2)));
  const publicState = () => ({ enabled: !!state.enabled, logMissing: !!state.logMissing });

  // Chromium dilini Türkçe yap: tarih biçimleri, yerel menüler ve navigator.language.
  // Yalnızca açılışta uygulanabilir; yama kapatılırsa bir sonraki açılışta İngilizceye döner.
  if (state.enabled) app.commandLine.appendSwitch('lang', 'tr');

  // ---- Sözlük (menü çevirisi için).
  let DICT = {};
  safe('sözlük', () => { DICT = JSON.parse(fs.readFileSync(DICT_FILE, 'utf8')).exact || {}; });
  const MENU_OVERRIDES = {
    File: 'Dosya', Edit: 'Düzen', View: 'Görünüm', Help: 'Yardım', Tools: 'Araçlar', Window: 'Pencere',
  };
  const ROLE_TR = {
    undo: 'Geri Al', redo: 'Yinele', cut: 'Kes', copy: 'Kopyala', paste: 'Yapıştır',
    pasteandmatchstyle: 'Biçimlendirmeden Yapıştır', pasteAndMatchStyle: 'Biçimlendirmeden Yapıştır',
    delete: 'Sil', selectall: 'Tümünü Seç', selectAll: 'Tümünü Seç', reload: 'Yeniden Yükle',
    forcereload: 'Zorla Yeniden Yükle', forceReload: 'Zorla Yeniden Yükle',
    toggledevtools: 'Geliştirici Araçları', toggleDevTools: 'Geliştirici Araçları',
    resetzoom: 'Gerçek Boyut', resetZoom: 'Gerçek Boyut', zoomin: 'Yakınlaştır', zoomIn: 'Yakınlaştır',
    zoomout: 'Uzaklaştır', zoomOut: 'Uzaklaştır', togglefullscreen: 'Tam Ekran', togglefullscreen2: 'Tam Ekran',
    window: 'Pencere', windowmenu: 'Pencere', windowMenu: 'Pencere', minimize: 'Simge Durumuna Küçült',
    close: 'Kapat', quit: 'Çıkış', help: 'Yardım', about: 'Hakkında',
  };
  const trLabel = (label) => {
    if (typeof label !== 'string') return label;
    if (MENU_OVERRIDES[label]) return MENU_OVERRIDES[label];
    if (DICT[label] !== undefined) return DICT[label];
    if (DICT[label.trim()] !== undefined) return DICT[label.trim()];
    return label;
  };
  function translateTemplate(items) {
    if (!Array.isArray(items)) return items;
    return items.map((it) => {
      if (!it || typeof it !== 'object' || it.constructor?.name === 'MenuItem') return it;
      const copy = { ...it };
      if (copy.label) copy.label = trLabel(copy.label);
      else if (copy.role && ROLE_TR[copy.role]) copy.label = ROLE_TR[copy.role];
      if (Array.isArray(copy.submenu)) copy.submenu = translateTemplate(copy.submenu);
      return copy;
    });
  }

  // ---- Menü kancaları.
  const origBuild = Menu.buildFromTemplate.bind(Menu);
  const origSetAppMenu = Menu.setApplicationMenu.bind(Menu);
  const templates = new WeakMap();
  let appTemplate = null;

  Menu.buildFromTemplate = function (template) {
    const menu = origBuild(state.enabled ? safe('menü-çevir', () => translateTemplate(template)) || template : template);
    safe('menü-kayıt', () => templates.set(menu, template));
    return menu;
  };

  function patchMenuItems() {
    const on = state.enabled;
    return {
      label: on ? 'Dil' : 'Language',
      submenu: [
        {
          label: 'Türkçe arayüz (TR Yama)',
          type: 'checkbox',
          checked: on,
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => setEnabled(!state.enabled),
        },
        {
          label: on ? 'Çevrilmeyen metinleri kaydet' : 'Log untranslated texts',
          type: 'checkbox',
          checked: !!state.logMissing,
          click: () => { state.logMissing = !state.logMissing; applyState(); },
        },
        {
          label: on ? 'Çevrilmeyen metinler dosyasını aç' : 'Open untranslated texts file',
          click: () => safe('dosya-aç', () => {
            if (!fs.existsSync(missingFile())) fs.writeFileSync(missingFile(), '');
            shell.openPath(missingFile());
          }),
        },
        { type: 'separator' },
        {
          label: on ? 'Güncellemeler ve destek (web sitesi)' : 'Updates and support (website)',
          click: () => shell.openExternal(HOMEPAGE),
        },
        {
          label: on ? 'TR Yama hakkında' : 'About TR patch',
          click: () => dialog.showMessageBox({
            type: 'info',
            title: 'Mendeley TR Yama',
            message: `Mendeley TR Yama ${PATCH_VERSION}`,
            detail: (on
              ? `${AUTHOR} tarafından Claude (Anthropic) desteğiyle geliştirilmiştir.\n${HOMEPAGE}\n\n`
                + 'Mendeley Reference Manager için gayriresmî Türkçe arayüz yamasıdır; Elsevier veya Mendeley ile bağlantılı değildir. '
                + 'Orijinal uygulama dosyası değiştirilmeden saklanır.\n\nAç/kapat: Dil menüsü veya Ctrl+Shift+L.\n'
                + 'Tarih biçimleri ve sistem menüleri bir sonraki açılışta değişir.'
              : `Developed by ${AUTHOR} with the help of Claude (Anthropic).\n${HOMEPAGE}\n\n`
                + 'Unofficial Turkish UI patch for Mendeley Reference Manager; not affiliated with Elsevier or Mendeley.\n\n'
                + 'Toggle: Language menu or Ctrl+Shift+L.')
              + `\n\nMendeley ${app.getVersion()}`,
          }),
        },
      ],
    };
  }

  function buildAppMenu() {
    if (!appTemplate) return null;
    const base = state.enabled ? translateTemplate(appTemplate) : appTemplate.slice();
    return origBuild([...base, patchMenuItems()]);
  }

  Menu.setApplicationMenu = function (menu) {
    const template = menu && templates.get(menu);
    if (template) {
      appTemplate = template;
      const built = safe('menü-kur', buildAppMenu);
      if (built) return origSetAppMenu(built);
    }
    return origSetAppMenu(menu);
  };

  // ---- Durum değişimi: pencereler yeniden yüklenmeden canlı uygulanır.
  function applyState() {
    saveState();
    safe('menü-yenile', () => { const m = buildAppMenu(); if (m) origSetAppMenu(m); });
    for (const wc of webContents.getAllWebContents()) {
      safe('durum-gönder', () => wc.send('tr-patch:state', publicState()));
    }
  }
  function setEnabled(on) {
    state.enabled = !!on;
    applyState();
  }

  ipcMain.on('tr-patch:get-state', (event) => { event.returnValue = publicState(); });

  // ---- Çevrilmeyen metin günlüğü (sözlüğü geliştirmek için).
  const seenMissing = new Set();
  safe('eksik-oku', () => {
    if (!fs.existsSync(missingFile())) return;
    for (const l of fs.readFileSync(missingFile(), 'utf8').split(/\r?\n/)) if (l) seenMissing.add(l);
  });
  ipcMain.on('tr-patch:missing', (_e, list) => safe('eksik-yaz', () => {
    if (!state.logMissing || !Array.isArray(list)) return;
    const fresh = list.filter((s) => typeof s === 'string' && s.length < 400 && !seenMissing.has(s));
    if (!fresh.length) return;
    fresh.forEach((s) => seenMissing.add(s));
    fs.appendFileSync(missingFile(), fresh.join('\n') + '\n');
  }));

  // ---- Arayüz çevirmenini (preload) tüm oturumlara kaydet.
  const registered = new WeakSet();
  function registerPreload(ses) {
    if (!ses || registered.has(ses)) return;
    registered.add(ses);
    safe('preload', () => {
      if (typeof ses.registerPreloadScript === 'function') {
        ses.registerPreloadScript({ type: 'frame', id: 'mendeley-tr-yama', filePath: PRELOAD });
      } else {
        ses.setPreloads([...ses.getPreloads(), PRELOAD]);
      }
    });
  }
  app.on('session-created', registerPreload);
  app.on('ready', () => safe('preload-varsayılan', () => registerPreload(require('electron').session.defaultSession)));

  log('etkin', PATCH_VERSION, 'durum:', JSON.stringify(publicState()));
});

// ---- Orijinal uygulamayı başlat (her durumda).
require(ORIGINAL_MAIN);
