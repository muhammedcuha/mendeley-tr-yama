// Test yardımcısı: --inspect ile açılmış uygulamanın ana sürecinde ifade çalıştırır.
// Kullanım: node tools/main-eval.js "<js>"   (ifade içinde `electron` modülüne process.mainModule.require ile erişilir)
'use strict';
(async () => {
  const list = await (await fetch('http://127.0.0.1:9229/json/list')).json();
  const ws = new WebSocket(list[0].webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  const send = (method, params) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const expression = `(async () => { const electron = process.mainModule.require('electron'); ${process.argv[2]} })()`;
  const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  const r = res.result;
  console.log(r.exceptionDetails ? JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails) : JSON.stringify(r.result.value, null, 1));
  ws.close();
})().catch((e) => { console.error(e); process.exit(1); });
