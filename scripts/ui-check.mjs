import { createServer, transformWithEsbuild } from 'vite';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

// Run against an isolated in-memory store. No Firebase writes are made.
const fixture = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {TransactionForm} from '/src/forms.jsx';
import '/src/style.css';
const data = {
  transactions: [], businessExpenseCategories: [{id:'atta', name:'Atta'}],
  vendors: [{id:'v', name:'Mahesh Traders', pending:0}],
  accounts: [{id:'cash', name:'Cash', type:'Cash'}], parties: [], householdExpenseCategories: []
};
function App() {
  const [mode, setMode] = React.useState('new');
  return <><button onClick={()=>setMode('legacy')}>Open legacy</button>
    <button onClick={()=>setMode('new')}>Open new</button>
    {mode && <TransactionForm key={mode} type="businessExpense" data={data}
      record={mode === 'legacy' ? {id:'old', type:'businessExpense', entityId:'atta',
        amount:12000, accountId:'cash', date:'2026-01-15', revision:1} : null}
      onClose={()=>setMode(null)} onSaved={()=>setMode(null)} onVoid={()=>{}} />}</>;
}
createRoot(document.getElementById('root')).render(<App/>);
`;
const mock = `
import {validateRecord, nameKey} from '/src/finance.js';
export const newId = ()=> 'test-id';
export const createAccount = ()=> {};
export async function saveRecord(input) {
  const r = {...input};
  if (r.entityName) r.entityId = nameKey(r.entityName);
  validateRecord(r);
  window.lastSaved = r;
  return {record:r, changes:{}};
}
`;
const server = await createServer({
  configFile: false, envFile: false, server: {host:'127.0.0.1', port:0}, appType:'custom',
  plugins: [{
    name:'isolated-ui-check', enforce:'pre',
    resolveId(source, importer) {
      if (source === 'virtual:fixture') return '\0fixture';
      if (source === './store.js' && importer?.replaceAll('\\', '/').endsWith('/src/forms.jsx')) return '\0mock-store';
    },
    async load(id) {
      if (id === '\0fixture') return (await transformWithEsbuild(fixture, 'fixture.jsx', {loader:'jsx', jsx:'automatic'})).code;
      if (id === '\0mock-store') return mock;
    },
    configureServer(s) { s.middlewares.use((req,res,next)=>{
      if (req.url !== '/__ui_check') return next();
      res.setHeader('Content-Type','text/html');
      res.end('<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><div id="root"></div><script type="module" src="/@id/virtual:fixture"></script>');
    }); },
  }],
  esbuild: {jsx:'automatic'},
});
let browser, socket, profile;
try {
  await server.listen();
  const port = server.httpServer.address().port;
  profile = await mkdtemp(join(tmpdir(), 'hisab-ui-check-'));
  const edge = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  browser = spawn(edge, ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
    '--remote-debugging-port=0', '--user-data-dir='+profile, 'about:blank'], {windowsHide:true});
  const endpoint = await new Promise((resolve,reject)=>{
    const timer = setTimeout(()=>reject(new Error('Edge startup timed out')),20000);
    browser.on('error', e=>{clearTimeout(timer); reject(e);});
    browser.stderr.on('data', b=>{
      const m = b.toString().match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
  });
  const http = endpoint.replace(/^ws:/,'http:').split('/devtools/')[0];
  const tab = await (await fetch(http+'/json/new?about:blank',{method:'PUT'})).json();
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let seq=0;
  const pending = new Map();
  socket.onmessage = event=>{
    const msg=JSON.parse(event.data), p=pending.get(msg.id);
    if (p) { pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); }
  };
  const cdp = (method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq; pending.set(id,{resolve,reject}); socket.send(JSON.stringify({id,method,params}));
  });
  const evaluate = async expression=>{
    const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  const wait = async expression=>{
    for (let i=0;i<100;i++) {
      try { if (await evaluate(expression)) return; } catch {}
      await new Promise(r=>setTimeout(r,100));
    }
    throw new Error('Timed out waiting for '+expression+'; page: '+await evaluate('document.body.innerText.slice(-1600)'));
  };
  const click = async text=>{
    const ok=await evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(text)}); if(!b)return false;b.click();return true})()`);
    assert.ok(ok,'Missing button: '+text);
  };
  const pick = async text=>{
    const ok=await evaluate(`(()=>{const b=[...document.querySelectorAll('.select-button')].find(x=>x.textContent.trim()===${JSON.stringify(text)});if(!b)return false;b.click();return true})()`);
    assert.ok(ok,'Missing selector: '+text);
  };
  const fillAmount = async value=>evaluate(`(()=>{const el=document.querySelector('input[placeholder="0.00"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+port+'/__ui_check'});
  await wait("!!document.querySelector('.select-button')");
  assert.equal(await evaluate("document.querySelector('.select-button').textContent.trim()"),'Purchases');
  await pick('Select purchase item'); await wait("!!document.querySelector('.option-list')");
  await click('Atta'); await wait("!document.querySelector('.option-list')");
  await pick('Select vendor'); await wait("!!document.querySelector('.option-list')");
  await click('Mahesh Traders'); await wait("!document.querySelector('.option-list')");
  await pick('Select cash or bank'); await wait("!!document.querySelector('.option-list')");
  await click('Cash'); await wait("!document.querySelector('.option-list')");
  await fillAmount('120'); await click('Save transaction'); await wait('!!window.lastSaved');
  let saved=await evaluate('window.lastSaved');
  assert.equal(saved.type,'purchase'); assert.equal(saved.itemName,'Atta');
  assert.equal(saved.entityName,'Mahesh Traders'); assert.equal(saved.amount,12000);
  await wait("!document.querySelector('[role=dialog]')");
  await click('Open legacy'); await wait("!!document.querySelector('[role=dialog]')");
  assert.ok(await evaluate("[...document.querySelectorAll('.select-button')].some(x=>x.textContent.trim()==='Atta')"));
  await pick('Purchases'); await wait("!!document.querySelector('.option-list')");
  await evaluate("document.querySelector('.overlay.picker-overlay').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))");
  await wait("!document.querySelector('.option-list')");
  await pick('Purchases'); await wait("!!document.querySelector('.option-list')");
  await evaluate("document.querySelector('.search-box input').focus()");
  await cdp('Runtime.evaluate',{expression:"document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))"});
  await wait("!document.querySelector('.option-list')");
  assert.ok(await evaluate("!!document.querySelector('form')"));
  const fillSearch = async value=>evaluate(`(()=>{const el=document.querySelector('.search-box input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const addOption = async ()=>{await wait("!!document.querySelector('.add-option')");await evaluate("document.querySelector('.add-option').click()");await wait("!document.querySelector('.option-list')");};
  const closeForm = async ()=>{await evaluate("document.querySelector('.modal-head .icon-button').click()");await wait("!document.querySelector('[role=dialog]')");};
  await closeForm(); await click('Open new'); await wait("!!document.querySelector('form')");
  await pick('Select purchase item'); await fillSearch('Muffins'); await addOption();
  await pick('Select vendor'); await fillSearch('New Trader'); await addOption();
  await click('Credit'); await fillAmount('600'); await evaluate('window.lastSaved = null');
  await click('Save transaction'); await wait('!!window.lastSaved');
  saved=await evaluate('window.lastSaved');
  assert.equal(saved.type,'purchase'); assert.equal(saved.itemName,'Muffins');
  assert.equal(saved.entityName,'New Trader'); assert.equal(saved.paid,0);
  await wait("!document.querySelector('[role=dialog]')");
  await click('Open new'); await wait("!!document.querySelector('form')");
  await pick('Purchases'); await fillSearch('Transportation'); await addOption();
  await pick('Select vendor (optional)'); await fillSearch('Courier'); await addOption();
  await pick('Select cash or bank'); await wait("!!document.querySelector('.option-list')");
  await click('Cash'); await wait("!document.querySelector('.option-list')");
  await fillAmount('50'); await evaluate('window.lastSaved = null');
  await click('Save transaction'); await wait('!!window.lastSaved');
  saved=await evaluate('window.lastSaved');
  assert.equal(saved.type,'businessExpense'); assert.equal(saved.businessCategoryName,'Transportation');
  assert.equal(saved.vendorName,'Courier'); assert.equal(saved.amount,5000);
  await wait("!document.querySelector('[role=dialog]')");
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:3,mobile:true});
  await click('Open new'); await wait("!!document.querySelector('form')");
  await fillAmount('321');
  await pick('Select purchase item'); await wait("!!document.querySelector('.option-list')");
  await fillSearch('Atta');
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:460,deviceScaleFactor:3,mobile:true});
  await wait("document.querySelector('.picker-overlay').getBoundingClientRect().height <= 461");
  const mobileLayout = await evaluate(`(()=>{const list=document.querySelector('.option-list').getBoundingClientRect();
    const search=document.querySelector('.picker-panel .search-box').getBoundingClientRect();
    return {searchTop:search.top, searchBottom:search.bottom, listTop:list.top, listBottom:list.bottom, height:window.visualViewport.height}})()`);
  assert.equal(mobileLayout.searchTop >= 0 && mobileLayout.listTop >= mobileLayout.searchBottom && mobileLayout.listBottom <= mobileLayout.height + 1, true, JSON.stringify(mobileLayout));
  await evaluate('history.back()'); await wait("!document.querySelector('.option-list')");
  assert.equal(await evaluate('document.querySelector(\'input[placeholder="0.00"]\').value'),'321');
  console.log('UI checks passed: purchases, vendors, legacy edit, mobile viewport resizing and Back preserving the form.');
} finally {
  socket?.close();
  if (browser && browser.exitCode === null) {
    browser.kill();
    await new Promise(resolve=>{browser.once('exit',resolve);setTimeout(resolve,3000).unref();});
  }
  await server.close();
  if (profile) await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});
}
