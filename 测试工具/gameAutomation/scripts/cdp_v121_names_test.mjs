// v1.2.1 招募命名去重 + 装备具名/图标自检
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.1";
const FILE = process.env.GAME_FILE || "game_v1.2.1.html";
const SERVE_PORT = 8016;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const PORT = 9348;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-names-"));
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

    // 连续招募 10 人，检查同名
    const names = await cdp.eval(`(() => {
      const st = window.__test.state();
      st.capacityBase = 80;
      const cell = st.map.find(c => c.type === 'zombie' && !c.isPoliceHQ);
      const s = st.survivors[0];
      const oldRandom = Math.random;
      Math.random = () => 0;
      try {
        for (let i = 0; i < 10; i++) {
          cell.scouted = true; cell.cleared = true; cell.zombie = 0; cell.survivorFound = true;
          s.actedToday = false;
          st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
          game.recruit();
        }
      } finally { Math.random = oldRandom; }
      return st.survivors.map(x => x.name);
    })()`);
    check("招募 10 人后总人数 14", names && names.length === 14, JSON.stringify(names));
    check("招募人员无同名", names && new Set(names).size === names.length, JSON.stringify(names.slice(4)));

    // 强制搜刮生成装备，检查具名与图标
    const eqs = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[0];
      const cell = st.map.find(c => c.type === 'zombie' && !c.isPoliceHQ);
      cell.scouted = true; cell.cleared = true; cell.zombie = 0; cell.lootFood = 999;
      st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
      for (let i = 0; i < 240; i++) { s.actedToday = false; cell.lootFood = 999; game.scavenge(); }
      return st.inventory.map(e => ({ type: e.type, name: e.name }));
    })()`);
    const generic = /^普通 (武器|防具|其他装备)$|^精良 (武器|防具|其他装备)$/;
    check("装备都有具体名字", eqs && eqs.length >= 5 && eqs.every(e => e.name && !generic.test(e.name)), JSON.stringify(eqs && eqs.slice(0,4)));
    const namesByType = await cdp.eval(`(() => {
      const g = window.__test.generateEquipmentName;
      return {
        w: g({ type:'weapon', rarity:'common', stats:{ attack:3 } }),
        a: g({ type:'armor', rarity:'common', stats:{ defense:3 } }),
        o: g({ type:'other', rarity:'common', stats:{ scout:1 } }),
        highW: g({ type:'weapon', rarity:'high', stats:{ attack:4 } })
      };
    })()`);
    check("武器/防具/其他名字体现用途",
      namesByType &&
      /砍刀|长矛|球棒|消防斧|猎弓|长刀|战斧|战术弩|猎枪/.test(namesByType.w) &&
      /夹克|背心|护胸|护具|防护服|防弹衣|护甲|胸甲/.test(namesByType.a) &&
      /望远镜|背包|探测器|对讲机|手册|种子|农具|工具箱|图纸|笔记|显微镜|记录仪/.test(namesByType.o) &&
      /长刀|战斧|长矛|战术弩|猎枪/.test(namesByType.highW),
      JSON.stringify(namesByType));

    // 物品栏图标
    const inv = await cdp.eval(`(() => {
      [...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='物品栏').click();
      const icons = [...document.querySelectorAll('#modal .inv-icon')].map(x=>x.innerText.trim());
      const text = document.getElementById('modal').innerText;
      return { count: icons.length, icons, text };
    })()`);
    check("物品栏每件装备有图标", inv && inv.count >= 5 && inv.icons.every(i => i.length > 0), JSON.stringify(inv && inv.icons.slice(0,6)));
    check("物品栏显示具体装备名", inv && /砍刀|长矛|球棒|消防斧|猎弓|夹克|背心|望远镜|背包/.test(inv.text), "");

    // 旧装备无 name 时读档自动补名
    const legacy = await cdp.eval(`(() => {
      const st = window.__test.state();
      st.inventory.push({ id:'eq_legacy', type:'weapon', rarity:'common', stats:{ attack:3 }, equippedBy:null });
      game.nextDay();
      game.saveGame(true);
      const raw = JSON.parse(localStorage.getItem('rebuild_zombie_land_v11'));
      return { saved: raw.state.inventory.some(e=>e.id==='eq_legacy') };
    })()`);
    await cdp.send("Page.navigate", { url: URL });
    await sleep(1200);
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('继续存档')); if(b) b.click(); return true; })()`);
    await sleep(500);
    const migrated = await cdp.eval(`(() => { const st = window.__test.state(); const eq = st.inventory.find(e=>e.id==='eq_legacy'); return eq ? eq.name : null; })()`);
    check("旧装备读档后自动补名", legacy && legacy.saved && migrated && !generic.test(migrated), JSON.stringify(migrated));

    const passed = results.filter(r => r.ok).length;
    console.log(`\n=== v1.2.1 命名/图标自检: ${passed}/${results.length} 通过 ===`);
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
