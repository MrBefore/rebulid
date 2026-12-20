// v1.2.1 搜刮掉落、消耗品显示与存档兼容自检
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.1";
const FILE = process.env.GAME_FILE || "game_v1.2.1.html";
const SERVE_PORT = 8015;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const PORT = 9347;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-drop-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split("?")[0]);
    const file = path.join(GAME_DIR, rel === "/" ? FILE : rel);
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end("not found"); return; }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(data);
    });
  });
  return new Promise((r) => server.listen(SERVE_PORT, "127.0.0.1", () => r(server)));
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map();
    ws.addEventListener("message", (ev) => {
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
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("页面 JS 异常: " + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
}

async function main() {
  const server = await startServer();
  const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run",
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`, "--window-size=1600,1000", "about:blank"],
    { stdio: "ignore" });
  let ws;
  try {
    let targets = null;
    for (let i = 0; i < 40; i++) {
      try { const r = await fetch(`http://127.0.0.1:${PORT}/json`); targets = await r.json(); if (targets?.length) break; } catch {}
      await sleep(250);
    }
    if (!targets) throw new Error("Chrome 调试端口未就绪");
    const page = targets.find((t) => t.type === "page") || targets[0];
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
    const cdp = new CDP(ws);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Page.navigate", { url: URL });
    await sleep(1800);

    const results = [];
    const check = (n, ok, d) => { results.push({ n, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${n}  ${d ?? ""}`); };

    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`);
    await sleep(400);

    // 500 次搜刮采样
    const dist = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[0];
      const cell = st.map.find(c => c.type === 'zombie' && !c.isPoliceHQ);
      cell.building = null; cell.rarity = null; // v1.3：按荒地基准掉率测（建筑格有专属提概率）
      cell.scouted = true; cell.cleared = true; cell.zombie = 0; cell.lootFood = 999;
      st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
      let eq = 0, med = 0, ammo = 0;
      const N = 2000; // 2000 次采样：8% 的 σ≈0.6%，避免 500 次时偶发假失败
      for (let i = 0; i < N; i++) {
        s.actedToday = false;
        cell.lootFood = 999;
        cell.cleared = true;
        st.med = 0; st.ammo = 0;
        const invBefore = st.inventory.length;
        game.scavenge();
        if (st.inventory.length > invBefore) eq++;
        if (st.med > 0) med++;
        if (st.ammo > 0) ammo++;
      }
      return { eqRate: eq/N, medRate: med/N, ammoRate: ammo/N };
    })()`);
    check("装备掉率约 8%", dist && dist.eqRate >= 0.05 && dist.eqRate <= 0.11, JSON.stringify(dist));
    check("药品掉率约 8%", dist && dist.medRate >= 0.05 && dist.medRate <= 0.11, JSON.stringify(dist));
    check("子弹掉率约 12%（1–2 发）", dist && dist.ammoRate >= 0.08 && dist.ammoRate <= 0.16, JSON.stringify(dist));

    // 上限截断
    const cap = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[0];
      const cell = st.map.find(c => c.type === 'zombie' && !c.isPoliceHQ);
      cell.building = null; cell.rarity = null; // v1.3：按荒地基准掉率测（建筑格有专属提概率）
      cell.scouted = true; cell.cleared = true; cell.zombie = 0; cell.lootFood = 999;
      st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
      st.med = 5; st.ammo = 5;
      for (let i = 0; i < 100; i++) { s.actedToday = false; cell.lootFood = 999; game.scavenge(); }
      return { med: st.med, ammo: st.ammo };
    })()`);
    check("药品/子弹不超过上限", cap && cap.med <= 5 && cap.ammo <= 5, JSON.stringify(cap));

    // 搜空后的地图展示
    const empty = await cdp.eval(`(() => {
      const st = window.__test.state();
      const c = st.map.find(x => x.type === 'zombie' && !x.isPoliceHQ);
      c.scouted = true; c.cleared = true; c.lootFood = 0; c.zombie = 0;
      const s = st.survivors[0];
      s.actedToday = false;
      st.selectedSurvivorId = s.id; st.selectedCellId = c.id;
      document.querySelector('.cell[data-cid="'+c.id+'"]').click();
      const cell = document.querySelector('.cell[data-cid="'+c.id+'"]');
      const hasBtn = [...document.querySelectorAll('#selection-info button')].some(b=>b.innerText.trim()==='搜刮');
      return { meta: cell.querySelector('.meta').innerText, icon: cell.querySelector('.icon').innerText.trim(), title: cell.getAttribute('title'), cls: cell.className, hasBtn, tip: document.getElementById('selection-info').innerText };
    })()`);
    check("搜空后地图显示「不可搜刮」", empty && /不可搜刮/.test(empty.meta) && /looted/.test(empty.cls), JSON.stringify({ meta: empty && empty.meta, cls: empty && empty.cls }));
    check("搜空后图标为 📭 且悬停说明物资已空", empty && empty.icon === "📭" && /物资已空/.test(empty.title || ""), JSON.stringify({ icon: empty && empty.icon, title: empty && empty.title }));
    check("搜空后无搜刮按钮且有提示", empty && empty.hasBtn === false && /物资已搜空/.test(empty.tip), JSON.stringify(empty && empty.hasBtn));

    const full = await cdp.eval(`(() => {
      const st = window.__test.state();
      const c = st.map.find(x => x.type === 'zombie' && !x.isPoliceHQ);
      c.scouted = true; c.cleared = true; c.lootFood = 20; c.zombie = 0;
      const s = st.survivors[0];
      s.actedToday = false;
      st.selectedSurvivorId = s.id; st.selectedCellId = c.id;
      document.querySelector('.cell[data-cid="'+c.id+'"]').click();
      const cell = document.querySelector('.cell[data-cid="'+c.id+'"]');
      const hasBtn = [...document.querySelectorAll('#selection-info button')].some(b=>b.innerText.trim()==='搜刮');
      return { meta: cell.querySelector('.meta').innerText, icon: cell.querySelector('.icon').innerText.trim(), title: cell.getAttribute('title'), hasBtn };
    })()`);
    check("有物资时仍显示可搜刮", full && /可搜刮/.test(full.meta) && full.hasBtn === true, JSON.stringify(full));
    check("有物资时图标为 🔎 且悬停给剩余量", full && full.icon === "🔎" && /可搜刮（约 20 物资）/.test(full.title || ""), JSON.stringify({ icon: full && full.icon, title: full && full.title }));

    // 物品栏消耗品区
    const inv = await cdp.eval(`(() => {
      const st = window.__test.state();
      st.med = 2; st.ammo = 3;
      [...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='物品栏').click();
      const text = document.getElementById('modal').innerText;
      return { text, open: getComputedStyle(document.getElementById('modal-mask')).display !== 'none' };
    })()`);
    check("物品栏显示消耗品", inv && inv.open && /消耗品/.test(inv.text) && /药品\s*2\s*\/\s*5/.test(inv.text) && /子弹\s*3\s*\/\s*5/.test(inv.text), inv && inv.text.replace(/\n/g," | ").slice(0,120));
    await cdp.eval(`document.querySelector('#modal .modal-x').click()`);
    await sleep(200);

    // 存档写入新字段
    const saved = await cdp.eval(`(() => {
      const st = window.__test.state();
      st.med = 3; st.ammo = 4;
      game.nextDay();
      game.saveGame(true);
      const raw = localStorage.getItem('rebuild_zombie_land_v11');
      const d = JSON.parse(raw);
      return { med: d.state.med, ammo: d.state.ammo, day: d.state.day };
    })()`);
    check("存档包含药品/子弹", saved && saved.med === 3 && saved.ammo === 4, JSON.stringify(saved));

    // 旧档（无 med/ammo 字段）兼容
    const legacy = await cdp.eval(`(() => {
      const raw = JSON.parse(localStorage.getItem('rebuild_zombie_land_v11'));
      delete raw.state.med; delete raw.state.ammo; delete raw.state.merchant;
      localStorage.setItem('rebuild_zombie_land_v11', JSON.stringify(raw));
      return true;
    })()`);
    await cdp.send("Page.navigate", { url: URL });
    await sleep(1200);
    const modalText = await cdp.eval(`document.getElementById('modal').innerText`);
    check("旧档触发继续存档", legacy && /继续上次存档/.test(modalText), modalText.replace(/\n/g," | ").slice(0,80));
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('继续存档')); if(b) b.click(); return true; })()`);
    await sleep(500);
    const status = await cdp.eval(`document.getElementById('status-bar').innerText`);
    check("旧档读取后药品/子弹补 0", /药品\s*0\s*\/\s*5/.test(status) && /子弹\s*0\s*\/\s*5/.test(status), status.replace(/\n/g," | ").slice(0,120));

    const passed = results.filter(r => r.ok).length;
    console.log(`\n=== v1.2.1 掉落/存档自检: ${passed}/${results.length} 通过 ===`);
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
