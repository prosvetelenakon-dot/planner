const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const edge = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
let browser, socket, secondSocket;
after(() => { if (socket) socket.close(); if (secondSocket) secondSocket.close(); if (browser) browser.kill(); });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('календарь работает в локальном файле Edge без сети', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'planner-test-'));
  browser = spawn(edge, ['--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await pause(100);
  assert.ok(fs.existsSync(portFile), 'Edge запустился');
  await pause(1000);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  socket = new WebSocket(pages.find(page => page.type === 'page' && page.url === 'about:blank').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0; const pending = new Map();
  socket.onmessage = event => { const msg = JSON.parse(event.data); if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const current = ++id; const timer = setTimeout(() => reject(new Error(`Тайм-аут ${method}`)), 15000); pending.set(current, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } }); socket.send(JSON.stringify({ id: current, method, params })); });
  const evaluate = async expression => { const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text); return result.result.value; };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.testNow = new Date(2026,11,16,12).valueOf(); const RealDate = Date; window.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [window.testNow])); } static now() { return window.testNow; } };` });
  await send('Page.navigate', { url: pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href });
  for (let i = 0; i < 100 && !(await evaluate("Boolean(document.querySelector('[data-date]'))")); i++) await pause(50);
  assert.equal(await evaluate("Boolean(document.querySelector('[data-date]'))"), true, await evaluate('location.href + " " + document.body.innerText.slice(0,300)'));
  const selected = () => evaluate("document.querySelector('[aria-pressed=true]').dataset.date");
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const count = () => evaluate("document.querySelectorAll('[data-date]').length");
  assert.equal(await selected(), '2026-12-16');
  assert.equal(await count(), 31);
  assert.equal(await evaluate("document.querySelector('[data-date]').parentElement.children[1].dataset.date"), '2026-12-01');
  await click('[data-date="2026-12-01"]');
  assert.equal(await selected(), '2026-12-01');
  assert.equal(await evaluate("document.querySelector('[aria-current=date]').dataset.date"), '2026-12-16');
  await click('#next'); assert.equal(await selected(), '2027-01-01');
  await click('#next'); assert.equal(await selected(), '2027-02-01'); assert.equal(await count(), 28);
  for (let i = 0; i < 12; i++) await click('#next');
  assert.equal(await selected(), '2028-02-01'); assert.equal(await count(), 29);
  await click('#previous'); assert.equal(await selected(), '2028-01-01');
  await click('#today'); assert.equal(await selected(), '2026-12-16');
  await evaluate("document.querySelector('[data-date=\"2026-12-17\"]').focus()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  assert.equal(await selected(), '2026-12-17');
  await evaluate("window.testNow = new Date(2026,11,18,12).valueOf(); window.dispatchEvent(new Event('focus'))");
  assert.equal(await selected(), '2026-12-17');
  assert.equal(await evaluate("document.querySelector('[aria-current=date]').dataset.date"), '2026-12-18');
  await click('#today'); assert.equal(await selected(), '2026-12-18');
  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 800, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true);
  assert.equal(await evaluate("document.querySelector('.day-plan').getBoundingClientRect().top >= document.querySelector('.calendar').getBoundingClientRect().bottom"), true);

  // Дальнейшие действия идут через те же формы, которыми пользуется человек.
  const act = async js => { await evaluate(js); await pause(150); };
  const stored = () => evaluate("JSON.parse(localStorage.getItem('monthly-planner-v1'))");
  const fill = (selector, value) => `document.querySelector(${JSON.stringify(selector)}).value=${JSON.stringify(value)};`;
  assert.equal(await evaluate("document.querySelector('#add-task').disabled"), false, 'Web Locks доступны для локального файла');
  await act("document.querySelector('#clients-form').requestSubmit()");
  assert.ok(await evaluate("document.querySelector('#clients-form .error').textContent.length"));
  await act(fill('#clients-form input', ' Клиент ') + "document.querySelector('#clients-form').requestSubmit()");
  await act(fill('#clients-form input', 'клиент') + "document.querySelector('#clients-form').requestSubmit()");
  assert.equal((await stored()).clients.length, 1);
  assert.ok(await evaluate("document.querySelector('#clients-form .error').textContent.length"));
  await act(fill('#assignees-form input', 'Исполнитель') + "document.querySelector('#assignees-form').requestSubmit()");
  await act("document.querySelector('#add-task').click()");
  await act(fill('[name=title]', 'Сверка') + fill('[name=plannedDate]', '2026-12-15') + "document.querySelector('[name=clientId]').selectedIndex=1; document.querySelector('[name=assigneeId]').selectedIndex=1; document.querySelector('[name=note]').value='Заметка'; document.querySelector('#task-form').requestSubmit()");
  let data = await stored(); assert.equal(data.tasks.length, 1); assert.equal(data.tasks[0].title, 'Сверка'); assert.equal(data.tasks[0].clientId, data.clients[0].id); assert.equal(data.tasks[0].assigneeId, data.assignees[0].id);
  await act("document.querySelector('#add-task').click()");
  await act(fill('[name=title]', 'Без назначений') + fill('[name=plannedDate]', '2026-12-14') + "document.querySelector('#task-form').requestSubmit()");
  data = await stored(); assert.equal(data.tasks[1].clientId,null); assert.equal(data.tasks[1].assigneeId,null);
  assert.equal(await evaluate("document.querySelectorAll('#transfer-list input').length"), 2);
  await act("document.querySelectorAll('#transfer-list input').forEach(x=>x.checked=true); document.querySelector('#transfer-date').value='2026-12-17'; document.querySelector('#transfer-form').requestSubmit()");
  assert.equal((await stored()).tasks[0].plannedDate, '2026-12-15');
  await act(fill('#transfer-date','2026-12-18') + "document.querySelector('#transfer-form').requestSubmit()");
  data = await stored(); assert.equal(data.tasks[0].plannedDate, '2026-12-18'); assert.equal(data.tasks[0].note, 'Заметка'); assert.equal(data.tasks[0].clientId, data.clients[0].id);
  assert.equal(data.tasks[1].plannedDate, '2026-12-18');
  assert.equal(await evaluate("document.querySelectorAll('#transfer-list input').length"), 0);
  await act("window.confirm=()=>true; [...document.querySelectorAll('#day-tasks .task-row')].find(x=>x.textContent.includes('Без назначений')).click(); document.querySelector('#delete-task').click()");
  assert.equal((await stored()).tasks.length,1);
  await act("document.querySelector('#day-tasks .task-row').click()");
  await act(fill('[name=title]', 'Не сохранено') + "document.querySelector('#cancel-task').click()");
  assert.equal((await stored()).tasks[0].title, 'Сверка');
  for (const status of ['in_progress','waiting','done','planned']) {
    await act("document.querySelector('#day-tasks .task-row').click()");
    await act(fill('[name=status]',status) + "document.querySelector('#task-form').requestSubmit()");
    data = await stored(); assert.equal(data.tasks[0].status,status); assert.equal(data.tasks[0].completedDate,status === 'done' ? '2026-12-18' : null);
    if(status==='done') { await act("document.querySelector('#day-tasks .task-row').click(); document.querySelector('#task-form').requestSubmit()"); assert.equal((await stored()).tasks[0].completedDate,'2026-12-18'); }
  }
  await send('Page.reload');
  for (let i=0;i<100 && !(await evaluate("Boolean(document.querySelector('[data-date=\"2026-12-18\"]'))"));i++) await pause(50);
  await click('[data-date="2026-12-18"]');
  assert.equal(await evaluate("document.querySelector('#day-tasks strong').textContent"), 'Сверка');
  // Реальная вторая вкладка с тем же профилем и локальным файлом.
  const target = await send('Target.createTarget', { url: pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href });
  let other;
  for (let i=0;i<100 && !other;i++) { other = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(page => page.id === target.targetId); if (!other) await pause(50); }
  const ws2 = secondSocket = new WebSocket(other.webSocketDebuggerUrl); await new Promise((resolve,reject) => { ws2.onopen=resolve; ws2.onerror=reject; });
  let id2=0; const pending2=new Map(); ws2.onmessage=event => { const msg=JSON.parse(event.data); if(msg.id && pending2.has(msg.id)){const {resolve,reject}=pending2.get(msg.id); pending2.delete(msg.id); msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);} };
  const send2=(method,params={})=>new Promise((resolve,reject)=>{const n=++id2; const timer=setTimeout(()=>reject(new Error(`Тайм-аут второй вкладки ${method}`)),5000); pending2.set(n,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}}); ws2.send(JSON.stringify({id:n,method,params}));});
  const eval2=async expression=>{const result=await send2('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true}); if(result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description); return result.result.value;};
  for(let i=0;i<100 && !(await eval2("Boolean(document.querySelector('#add-task'))"));i++) await pause(50);
  await eval2("document.querySelector('#add-task').click(); document.querySelector('[name=title]').value='Ввод второй вкладки'");
  await act(fill('#assignees-form input','Ещё исполнитель') + "document.querySelector('#assignees-form').requestSubmit()");
  await eval2("document.querySelector('#task-form').requestSubmit()"); await pause(200);
  assert.equal(await eval2("document.querySelector('#task-dialog').open"),true);
  assert.equal(await eval2("document.querySelector('[name=title]').value"),'Ввод второй вкладки');
  assert.equal(await eval2("document.querySelector('#reload-plan').hidden"),false);
  assert.equal((await stored()).tasks.length,1);
  await eval2("window.confirm=()=>false; document.querySelector('#reload-plan').click()"); assert.equal(await eval2("document.querySelector('#task-dialog').open"),true);
  await eval2("window.confirm=()=>true; document.querySelector('#reload-plan').click()"); assert.equal(await eval2("document.querySelector('#task-dialog').open"),false);
  await eval2("document.querySelector('#add-task').click(); document.querySelector('[name=title]').value='Вторая задача'; document.querySelector('#task-form').requestSubmit()"); await pause(200);
  assert.equal((await stored()).tasks.length,2);
  // Почти одновременная запись из двух вкладок не теряет одну из операций.
  await act("window.confirm=()=>true; document.querySelector('#reload-plan').hidden=false; document.querySelector('#reload-plan').click(); document.querySelector('#add-task').click(); document.querySelector('[name=title]').value='Одновременная первая'");
  await eval2("document.querySelector('#add-task').click(); document.querySelector('[name=title]').value='Одновременная вторая'");
  await Promise.all([evaluate("document.querySelector('#task-form').requestSubmit()"),eval2("document.querySelector('#task-form').requestSubmit()")]); await pause(300);
  assert.equal((await stored()).tasks.length,3);
  assert.notEqual(await evaluate("document.querySelector('#reload-plan').hidden"),await eval2("document.querySelector('#reload-plan').hidden"));
  ws2.close();
  // Старой вкладке сначала нужно обновить план; затем проверить отмену и подтверждение удаления.
  await act("window.confirm=()=>true; document.querySelector('#reload-plan').hidden=false; document.querySelector('#reload-plan').click()");
  await act("document.querySelector('#day-tasks .task-row').click(); window.confirm=()=>false; document.querySelector('#delete-task').click()"); assert.equal((await stored()).tasks.length,3);
  await act("window.confirm=()=>true; document.querySelector('#delete-task').click()"); assert.equal((await stored()).tasks.length,2);
  // Ошибка записи не меняет данные и оставляет введённую форму на экране.
  await act("document.querySelector('#add-task').click(); document.querySelector('[name=title]').value='Сбой записи'; window.savedSetItem=Storage.prototype.setItem; Storage.prototype.setItem=function(){throw new Error('quota')}; document.querySelector('#task-form').requestSubmit()");
  assert.equal((await stored()).tasks.length,2); assert.equal(await evaluate("document.querySelector('#task-dialog').open"),true); assert.equal(await evaluate("document.querySelector('[name=title]').value"),'Сбой записи');
  await evaluate("Storage.prototype.setItem=window.savedSetItem; document.querySelector('#cancel-task').click()");
  // Недоступные блокировка и хранилище оставляют календарь открытым, запись отключена.
  const noLocks = await send('Page.addScriptToEvaluateOnNewDocument', { source: "window.testMode='noLocks'; Object.defineProperty(navigator,'locks',{value:undefined,configurable:true})" });
  await send('Page.reload'); for(let i=0;i<100 && !(await evaluate("window.testMode==='noLocks' && Boolean(document.querySelector('[data-date]'))"));i++) await pause(50);
  assert.equal(await evaluate("document.querySelector('#add-task').disabled"),true);
  assert.equal((await stored()).tasks.length,2);
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: noLocks.identifier });
  const noStorage = await send('Page.addScriptToEvaluateOnNewDocument', { source: "window.testMode='noStorage'; Storage.prototype.getItem=function(){throw new Error('denied')}" });
  await send('Page.reload'); for(let i=0;i<100 && !(await evaluate("window.testMode==='noStorage' && Boolean(document.querySelector('[data-date]'))"));i++) await pause(50);
  assert.equal(await evaluate("document.querySelector('#add-task').disabled"),true);
  assert.equal(await evaluate("Boolean(document.querySelector('[data-date]'))"),true);
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: noStorage.identifier });
  await send('Page.reload'); for(let i=0;i<100 && !(await evaluate("!window.testMode && Boolean(document.querySelector('[data-date]'))"));i++) await pause(50);
  // Повреждённые данные не перезаписываются и отключают изменение плана.
  await evaluate("localStorage.setItem('monthly-planner-v1','{broken')"); await send('Page.reload');
  for(let i=0;i<100 && !(await evaluate("document.querySelector('#notice') && !document.querySelector('#notice').hidden"));i++) await pause(50);
  assert.equal(await evaluate("localStorage.getItem('monthly-planner-v1')"),'{broken'); assert.equal(await evaluate("document.querySelector('#add-task').disabled"),true);
});
