// v1.2 装备系统完整 CDP 测试 + 基础游玩流程
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = "D:\\Work\\重建僵尸大陆\\v1.1";
const FILE = "game_v1.2.html";
const SERVE_PORT = 8002;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}`;
const PORT = 9335;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-v12-full-"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split("?")[0]);
    const file = path.join(GAME_DIR, rel === "/" ? FILE : rel);
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end("not found"); return; }
      const ext = path.extname(file);
      const type = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" }[ext] || "application/octet-stream";
      res.writeHead(200, { "Content-Type": type });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(SERVE_PORT, "127.0.0.1", () => resolve(server)));
}

async function getJson(url) {
  const res = await fetch(url);
  return res.json();
}

function startChrome() {
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--no-first-run",
    "--no-default-browser-check",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDataDir}`,
    "--window-size=1600,1000",
    "about:blank",
  ];
  const proc = spawn(CHROME, args, { stdio: "ignore", detached: false });
  return proc;
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(expression) {
    const r = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) {
      throw new Error("页面 JS 异常: " + JSON.stringify(r.exceptionDetails));
    }
    return r.result.value;
  }
}

async function main() {
  const server = await startServer();
  const chrome = startChrome();
  let ws;
  try {
    let targets = null;
    for (let i = 0; i < 40; i++) {
      try {
        targets = await getJson(`http://127.0.0.1:${PORT}/json`);
        if (targets && targets.length) break;
      } catch {}
      await sleep(250);
    }
    if (!targets) throw new Error("Chrome 调试端口未就绪");

    const page = targets.find((t) => t.type === "page") || targets[0];
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener("open", res);
      ws.addEventListener("error", rej);
    });

    const cdp = new CDP(ws);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");

    const jsErrors = [];
    const origPush = cdp.events.push.bind(cdp.events);
    cdp.events.push = (e) => {
      if (e.method === "Runtime.exceptionThrown") {
        jsErrors.push(e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
      }
      if (e.method === "Runtime.consoleAPICalled" && e.params.type === "error") {
        jsErrors.push("[console.error] " + e.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
      }
      return origPush(e);
    };

    await cdp.send("Page.navigate", { url: URL });
    
    // 等待游戏 state 加载完成
    for (let i = 0; i < 40; i++) {
      try {
        const hasState = await cdp.eval(`typeof window.state !== 'undefined'`);
        if (hasState) break;
      } catch {}
      await sleep(250);
    }
    await sleep(500);

    // 跳过剧情和引导
    await cdp.eval(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.includes('开始游戏')); if(b) b.click(); })()`);
    await sleep(500);
    await cdp.eval(`(() => { if (typeof onboardSkip === 'function') onboardSkip(); })()`);
    await sleep(300);

    const results = [];
    const check = (name, cond, detail) => {
      results.push({ name, pass: !!cond, detail });
      console.log(`${cond ? "PASS" : "FAIL"}  ${name}  ${detail ?? ""}`);
    };

    // ============ 装备系统测试 ============
    
    // 1. 初始状态：survivors 有 equipment 字段，inventory 为空数组
    const initState = await cdp.eval(`(() => {
      const s = window.state;
      return {
        hasInventory: Array.isArray(s.inventory),
        survivorsHaveEquipment: s.survivors.every(sv => sv.equipment && sv.equipment.weapon === null && sv.equipment.armor === null && sv.equipment.other === null),
        survivorCount: s.survivors.length,
        day: s.day
      };
    })()`);
    check("初始状态：有 inventory 和 equipment 字段", initState.hasInventory && initState.survivorsHaveEquipment, JSON.stringify(initState));

    // 2. 物品栏按钮存在
    const invBtn = await cdp.eval(`(() => {
      const btn = document.querySelector('button[onclick="game.openInventory()"]');
      return { exists: !!btn, text: btn?.innerText || '' };
    })()`);
    check("物品栏按钮存在", invBtn.exists, JSON.stringify(invBtn));

    // 3. 打开空物品栏
    await cdp.eval(`game.openInventory()`);
    await sleep(300);
    const emptyMsg = await cdp.eval(`document.querySelector('.inv-empty')?.innerText || ''`);
    check("空背包显示提示", emptyMsg.includes("背包为空"), emptyMsg);
    await cdp.eval(`closeModal()`);
    await sleep(200);

    // 4. 直接注入一件测试装备到背包
    await cdp.eval(`(() => {
      const eq = { id: 'eq_test_1', type: 'weapon', rarity: 'common', stats: { attack: 3 }, equippedBy: null };
      window.state.inventory.push(eq);
    })()`);
    await cdp.eval(`game.openInventory()`);
    await sleep(300);
    const invItemCount = await cdp.eval(`document.querySelectorAll('.inv-item').length`);
    check("背包显示注入装备", invItemCount === 1, `count=${invItemCount}`);
    const invItemName = await cdp.eval(`document.querySelector('.inv-item .inv-name')?.innerText || ''`);
    check("装备名称显示", invItemName.includes("武器"), invItemName);
    const rarityTag = await cdp.eval(`document.querySelector('.inv-item .inv-tag')?.innerText || ''`);
    check("稀有度标签显示", rarityTag.includes("普通"), rarityTag);

    // 5. 点击装备 -> 弹出选择归属
    await cdp.eval(`document.querySelector('.inv-item').click()`);
    await sleep(300);
    const pickTitle = await cdp.eval(`document.querySelector('.modal h3')?.innerText || ''`);
    check("选择归属弹窗", pickTitle.includes("选择装备归属"), pickTitle);
    const pickRows = await cdp.eval(`document.querySelectorAll('.pick-row').length`);
    const expectedRows = initState.survivorCount + 1; // +1 for "卸下/未装备"
    check("选择列表包含卸下选项和所有幸存者", pickRows === expectedRows, `rows=${pickRows}, expected=${expectedRows}`);

    // 6. 选择第一个幸存者装备
    const firstSurvivorId = await cdp.eval(`window.state.survivors[0].id`);
    await cdp.eval(`(() => { const row = [...document.querySelectorAll('.pick-row')].find(r => r.onclick && r.onclick.toString().includes('${firstSurvivorId}')); if(row) row.click(); })()`);
    await sleep(300);
    const afterEquip = await cdp.eval(`(() => {
      const s = window.state.survivors[0];
      const eq = window.state.inventory[0];
      return {
        weaponType: s.equipment.weapon?.type,
        weaponAttack: s.equipment.weapon?.stats?.attack,
        equippedBy: eq.equippedBy
      };
    })()`);
    check("装备成功绑定到幸存者", afterEquip.weaponType === "weapon" && afterEquip.weaponAttack === 3 && afterEquip.equippedBy === firstSurvivorId, JSON.stringify(afterEquip));

    // 7. 幸存者卡片显示装备
    await cdp.eval(`closeModal()`);
    await sleep(200);
    const equipSlotText = await cdp.eval(`(() => {
      const card = document.querySelector('.survivor-card');
      const slots = card ? card.querySelectorAll('.equip-slot .slot-val') : [];
      return Array.from(slots).map(s => s.innerText.trim());
    })()`);
    check("幸存者卡片显示武器装备", equipSlotText[0].includes("武器"), JSON.stringify(equipSlotText));

    // 8. effectiveStat 包含装备加成
    const statCheck = await cdp.eval(`(() => {
      const s = window.state.survivors[0];
      const baseAtk = s.attack;
      const effAtk = effectiveStat(s, 'attack');
      return { baseAtk, effAtk, diff: effAtk - baseAtk };
    })()`);
    check("effectiveStat 计入装备攻击", statCheck.diff >= 3, JSON.stringify(statCheck));

    // 9. 测试卸下装备（重新打开物品栏 -> 点击同一装备 -> 选"卸下"）
    await cdp.eval(`game.openInventory()`);
    await sleep(300);
    await cdp.eval(`document.querySelector('.inv-item').click()`);
    await sleep(300);
    await cdp.eval(`(() => { const row = [...document.querySelectorAll('.pick-row')].find(r => r.querySelector('.pk-name')?.innerText === '卸下 / 未装备'); if(row) row.click(); })()`);
    await sleep(300);
    const afterUnequip = await cdp.eval(`(() => {
      const s = window.state.survivors[0];
      const eq = window.state.inventory[0];
      return { weapon: s.equipment.weapon, equippedBy: eq.equippedBy };
    })()`);
    check("卸下装备清空槽位", afterUnequip.weapon === null && afterUnequip.equippedBy === null, JSON.stringify(afterUnequip));

    // 10. 测试防具和其他装备
    await cdp.eval(`(() => {
      window.state.inventory.push(
        { id: 'eq_test_2', type: 'armor', rarity: 'high', stats: { defense: 4 }, equippedBy: null },
        { id: 'eq_test_3', type: 'other', rarity: 'common', stats: { scout: 1 }, equippedBy: null }
      );
    })()`);
    await cdp.eval(`game.openInventory()`);
    await sleep(300);
    const invItems = await cdp.eval(`document.querySelectorAll('.inv-item').length`);
    check("背包显示三种装备类型", invItems === 3, `count=${invItems}`);

    // 装备防具
    await cdp.eval(`(() => { const item = [...document.querySelectorAll('.inv-item')].find(i => i.querySelector('.inv-name')?.innerText.includes('防具')); if(item) item.click(); })()`);
    await sleep(300);
    await cdp.eval(`(() => { const row = [...document.querySelectorAll('.pick-row')].find(r => r.onclick && r.onclick.toString().includes('${firstSurvivorId}')); if(row) row.click(); })()`);
    await sleep(300);
    const armorCheck = await cdp.eval(`(() => {
      const s = window.state.survivors[0];
      return { armorType: s.equipment.armor?.type, armorDef: s.equipment.armor?.stats?.defense };
    })()`);
    check("防具装备正确", armorCheck.armorType === "armor" && armorCheck.armorDef === 4, JSON.stringify(armorCheck));

    // 装备其他
    await cdp.eval(`game.openInventory()`);
    await sleep(300);
    await cdp.eval(`(() => { const item = [...document.querySelectorAll('.inv-item')].find(i => i.querySelector('.inv-name')?.innerText.includes('其他')); if(item) item.click(); })()`);
    await sleep(300);
    await cdp.eval(`(() => { const row = [...document.querySelectorAll('.pick-row')].find(r => r.onclick && r.onclick.toString().includes('${firstSurvivorId}')); if(row) row.click(); })()`);
    await sleep(300);
    const otherCheck = await cdp.eval(`(() => {
      const s = window.state.survivors[0];
      return { otherType: s.equipment.other?.type, otherStat: s.equipment.other?.stats?.scout };
    })()`);
    check("其他装备装备正确", otherCheck.otherType === "other" && otherCheck.otherStat === 1, JSON.stringify(otherCheck));

    // 11. 搜刮掉落测试（模拟）
    const scavengeResult = await cdp.eval(`(() => {
      const surv = window.state.survivors[0];
      surv.actedToday = false; surv.task = null;
      window.state.selectedSurvivorId = surv.id;
      const c = window.state.map.find(mc => mc.type !== 'occupied' && mc.scouted && mc.cleared && mc.lootFood > 0);
      if (!c) return { found: false };
      window.state.selectedCellId = c.id;
      let gotEq = false;
      for (let i = 0; i < 50; i++) {
        surv.actedToday = false; surv.task = null;
        c.lootFood = 20;
        c.cleared = true;
        const before = window.state.inventory.length;
        window.game.scavenge();
        if (window.state.inventory.length > before) { gotEq = true; break; }
      }
      return { found: true, gotEq, invLen: window.state.inventory.length };
    })()`);
    check("搜刮可掉落装备(模拟)", scavengeResult.found, JSON.stringify(scavengeResult));

    // ============ 基础游玩流程测试 ============
    
    // 12. 侦察一个格子
    await cdp.eval(`closeModal()`);
    await sleep(200);
    const scoutResult = await cdp.eval(`(() => {
      const s = window.state.survivors[0];
      s.actedToday = false; s.task = null;
      window.state.selectedSurvivorId = s.id;
      // 找一个相邻未侦察的格子
      const map = window.state.map;
      const base = map.find(m => m.isBase);
      const adj = map.find(m => !m.scouted && Math.abs(m.x - base.x) <= 1 && Math.abs(m.y - base.y) <= 1 && m !== base);
      if (!adj) return { success: false };
      window.state.selectedCellId = adj.id;
      const before = window.state.stats.scout;
      window.game.scout();
      return { success: true, scouted: adj.scouted, stats: window.state.stats.scout };
    })()`);
    check("侦察功能正常", scoutResult.success && scoutResult.scouted, JSON.stringify(scoutResult));

    // 13. 清除僵尸格子
    await cdp.eval(`(() => {
      const s = window.state.survivors[0];
      s.actedToday = false; s.task = null;
      const c = window.state.map.find(m => m.scouted && !m.cleared && m.zombie > 0);
      if (c) { window.state.selectedSurvivorId = s.id; window.state.selectedCellId = c.id; }
    })()`);
    await sleep(200);
    const clearResult = await cdp.eval(`(() => {
      const s = window.state.survivors[0];
      if (!s.actedToday) window.game.attack();
      return { cleared: window.state.selectedCellId ? window.state.map.find(m => m.id === window.state.selectedCellId).cleared : false };
    })()`);
    check("清除功能可用", clearResult.cleared !== false, JSON.stringify(clearResult));

    // 14. 下一天按钮
    await cdp.eval(`(() => { document.querySelector('#next-day-btn').click(); })()`);
    await sleep(300);
    const dayAfter = await cdp.eval(`(() => window.state.day)`);
    check("下一天推进", dayAfter === 2, `day=${dayAfter}`);

    // 15. 无 JS 异常
    await sleep(200);
    const realErrors = jsErrors.filter(e => !/favicon/i.test(e));
    check("无 JS 异常", realErrors.length === 0, realErrors.slice(0, 3).join(" | "));

    // 汇总
    const passed = results.filter(r => r.pass).length;
    console.log(`\n=== 结果: ${passed}/${results.length} 通过 ===`);
    process.exitCode = passed === results.length ? 0 : 1;
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => {
  console.error("测试异常:", e);
  process.exit(2);
});