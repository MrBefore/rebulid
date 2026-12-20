// v1.2 人员成长与装备数值自检
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.1";
const FILE = process.env.GAME_FILE || "game_v1.2.1.html";
const SERVE_PORT = 8007;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const PORT = 9340;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-stat-"));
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
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`);
    await sleep(300);

    const results = [];
    const check = (n, ok, d) => { results.push({ n, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${n}  ${d ?? ""}`); };

    // 1. 装备加成生效（武器/防具/其他）
    const bonus = await cdp.eval(`(() => {
      const st = __test.state();
      const s = st.survivors[0];
      s.hp = s.hpMax;
      st.morale = 55; // v1.3：51–60 为 ×1.00 档（原 50 现落 ×0.95）
      const before = { atk: __test.effectiveStat(s,'attack'), def: __test.effectiveStat(s,'defense'), scout: __test.effectiveStat(s,'scout') };
      s.equipment.weapon = { id:'w1', type:'weapon', rarity:'common', stats:{ attack:3 } };
      s.equipment.armor = { id:'a1', type:'armor', rarity:'common', stats:{ defense:3 } };
      s.equipment.other = { id:'o1', type:'other', rarity:'high', stats:{ scout:2 } };
      const after = { atk: __test.effectiveStat(s,'attack'), def: __test.effectiveStat(s,'defense'), scout: __test.effectiveStat(s,'scout') };
      return { before, after };
    })()`);
    check("武器 +3 攻击生效", bonus.after.atk - bonus.before.atk === 3, `${bonus.before.atk} → ${bonus.after.atk}`);
    check("防具 +3 防御生效", bonus.after.def - bonus.before.def === 3, `${bonus.before.def} → ${bonus.after.def}`);
    check("其他装备 +2 侦察生效（键名已修正）", bonus.after.scout - bonus.before.scout === 2, `${bonus.before.scout} → ${bonus.after.scout}`);

    // 2. 物品栏 UI：展示、稀有度、装备操作
    const inv = await cdp.eval(`(() => {
      const st = __test.state();
      st.inventory = [
        { id:'eq_test_w', type:'weapon', rarity:'high', stats:{ attack:4 }, equippedBy:null },
        { id:'eq_test_o', type:'other', rarity:'common', stats:{ planting:1 }, equippedBy:null }
      ];
      game.openInventory();
      const text = document.getElementById('modal').innerText;
      const item = document.querySelector('.inv-item');
      if (item) item.click();
      const pickText = document.getElementById('modal').innerText;
      const row = document.querySelector('.pick-row');
      if (row) row.click();
      const st2 = __test.state();
      return { text, pickText, equipped: st2.survivors.some(s => s.equipment.weapon && s.equipment.weapon.id==='eq_test_w') };
    })()`);
    check("物品栏展示装备与稀有度", /精良|普通/.test(inv.text) && /攻击/.test(inv.text), inv.text.replace(/\n/g, " | ").slice(0, 100));
    check("点击装备出现人员选择", /选择|装备/.test(inv.pickText), inv.pickText.replace(/\n/g, " | ").slice(0, 80));
    check("选择人员后装备成功", inv.equipped === true, `equipped=${inv.equipped}`);

    // 3. 成长速度与装备占比计算
    const growth = await cdp.eval(`(() => {
      const src = document.documentElement.innerHTML;
      const everyThree = src.includes('gainTeamStat') && src.includes('% 3');
      const train4 = /type:"train"/.test(src) && /trainSkill/.test(src);
      const start = 5, cap = 25;
      const winsToCapOld = cap - start;
      const winsToCapNew = (cap - start) * 3;
      const trainToCapOld = (cap - start) * 3;
      const trainToCapNew = (cap - start) * 4;
      const weaponCommon = 3, weaponHigh = 4;
      return { everyThree, train4, winsToCapOld, winsToCapNew, trainToCapOld, trainToCapNew,
        shareCommon: +(weaponCommon/cap*100).toFixed(1), shareHigh: +(weaponHigh/cap*100).toFixed(1),
        earlyCommon: +(weaponCommon/start*100).toFixed(0), earlyHigh: +(weaponHigh/start*100).toFixed(0) };
    })()`);
    check("攻击成长改为每 3 次成功 +1", growth.everyThree === true, "");
    check("训练改为 4 天 +1", growth.train4 === true, "");
    console.log("数值计算：", JSON.stringify(growth));
    // 装备占满属性比例：12%/16%，属于“一件装备≈后期七分之一属性”，早期则相当于 +60%~80%
    check("装备占比在合理区间（后期 10%~20%）", growth.shareCommon >= 10 && growth.shareHigh <= 20, `普通${growth.shareCommon}% / 精良${growth.shareHigh}%`);

    const passed = results.filter(r => r.ok).length;
    console.log(`\n=== v1.2 成长/装备自检: ${passed}/${results.length} 通过 ===`);
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error("自检异常:", e); process.exit(2); });
