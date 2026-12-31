#!/usr/bin/env node
// 用真实 Chrome（CDP）在三档视口下检查两份预览页（32 母版 / 16 小母版）：
// 图片是否加载、自然尺寸是否正确、是否横向溢出，并重拍三档截图
// 用法: node check-preview.mjs

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function findChrome() {
  const cands = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
    'C:\\Users\\Administrator\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  return cands.find((p) => fs.existsSync(p)) || null;
}
const CHROME = findChrome();
if (!CHROME) {
  console.error('找不到 Chrome：请设置环境变量 CHROME_PATH，或确认本机已安装 Chrome');
  process.exit(1);
}
console.log(`Chrome: ${CHROME}`);

const PAGES = [
  { file: '预览.html', shotPrefix: '预览', expectNat: 32, label: '32 母版' },
  { file: '预览-16.html', shotPrefix: '预览-16', expectNat: 16, label: '16 小母版' },
];
const VIEWPORTS = [[1366, 768], [1578, 846], [1920, 1080]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.css': 'text/css' };

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('页面 JS 异常: ' + JSON.stringify(r.exceptionDetails));
    return r.result.value;
  }
}

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]);
  const file = path.join(HERE, rel === '/' ? '预览.html' : rel);
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise((r) => server.listen(8123, '127.0.0.1', r));

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v151-prev-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
  '--remote-debugging-port=9411', `--user-data-dir=${userDataDir}`, 'about:blank',
], { stdio: 'ignore' });

let ws;
let failed = 0;
try {
  let targets = null;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch('http://127.0.0.1:9411/json');
      targets = await r.json();
      if (targets?.length) break;
    } catch {}
    await sleep(250);
  }
  if (!targets) throw new Error('Chrome 调试端口未就绪');
  const page = targets.find((t) => t.type === 'page') || targets[0];
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  for (const pg of PAGES) {
    console.log(`=== ${pg.label}（${pg.file}） ===`);
    for (const [w, h] of VIEWPORTS) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:8123/${encodeURIComponent(pg.file)}` });
      for (let i = 0; i < 40; i++) {
        const ok = await cdp.eval(`document.readyState==='complete' && [...document.images].every(i=>i.complete && i.naturalWidth>0)`);
        if (ok) break;
        await sleep(150);
      }
      await sleep(300);
      const info = JSON.parse(await cdp.eval(`JSON.stringify({
        imgs: [...document.images].map(i=>({src:i.getAttribute('src'), nw:i.naturalWidth, nh:i.naturalHeight})),
        innerWidth, scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        bad: [...document.images].filter(i=>!(i.complete&&i.naturalWidth>0)).map(i=>i.getAttribute('src'))
      })`));
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(HERE, `${pg.shotPrefix}-${w}x${h}.png`), Buffer.from(shot.data, 'base64'));
      const overflow = info.scrollWidth > info.innerWidth;
      const wrongNat = info.imgs.filter((i) => i.nw !== pg.expectNat || i.nh !== pg.expectNat);
      if (overflow || info.bad.length || wrongNat.length) failed++;
      console.log(`${w}x${h}: innerWidth=${info.innerWidth} scrollWidth=${info.scrollWidth} scrollHeight=${info.scrollHeight} images=${info.imgs.length} badImages=${info.bad.length} wrongNatural=${wrongNat.length} overflowX=${overflow}`);
      console.log(`  自然尺寸: ${[...new Set(info.imgs.map((i) => `${i.nw}x${i.nh}`))].join(', ')}（期望 ${pg.expectNat}x${pg.expectNat}）`);
      if (info.bad.length) console.log(`  坏图: ${info.bad.join(', ')}`);
      if (wrongNat.length) console.log(`  自然尺寸不符: ${wrongNat.slice(0, 8).map((i) => `${i.src}(${i.nw}x${i.nh})`).join(', ')}`);
    }
  }
} finally {
  try { ws?.close(); } catch {}
  try { chrome.kill(); } catch {}
  try { server.close(); } catch {}
  await sleep(400);
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
}

console.log(failed === 0 ? 'PREVIEW CHECK OK' : `PREVIEW CHECK FAIL (${failed})`);
process.exit(failed === 0 ? 0 : 1);
