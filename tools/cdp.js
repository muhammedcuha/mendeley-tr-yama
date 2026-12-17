// Test yardımcısı: --remote-debugging-port ile açılmış uygulamada ifade çalıştırır / ekran görüntüsü alır.
// Kullanım: node tools/cdp.js <port> eval "<js ifadesi>"
//           node tools/cdp.js <port> shot <çıktı.png>
'use strict';
const [port, cmd, arg] = process.argv.slice(2);

(async () => {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((t) => t.type === 'page' && t.url.startsWith('file:') && t.url.includes('production.html')) || list.find((t) => t.type === 'page');
  if (!page) throw new Error('sayfa yok');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

  if (cmd === 'eval' || cmd === 'evalfile') {
    const code = cmd === 'evalfile' ? require('fs').readFileSync(arg, 'utf8') : arg;
    const expression = `(async () => { ${code} })()`;
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    const v = res.result?.result;
    console.log(res.result?.exceptionDetails ? JSON.stringify(res.result.exceptionDetails, null, 1) : (typeof v?.value === 'string' ? v.value : JSON.stringify(v?.value, null, 1)));
  } else if (cmd === 'shot') {
    const res = await send('Page.captureScreenshot', { format: 'png' });
    require('fs').writeFileSync(arg, Buffer.from(res.result.data, 'base64'));
    console.log('kaydedildi', arg);
  } else if (cmd === 'url') {
    console.log(page.url);
  }
  ws.close();
})().catch((e) => { console.error(e); process.exit(1); });
