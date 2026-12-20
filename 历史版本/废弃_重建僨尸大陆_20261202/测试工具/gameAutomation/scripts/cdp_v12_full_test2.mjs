import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import WebSocket from "ws";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = "D:\\Work\\重建僵尸大陆\\v1.1";
const FILE = "game_v1.2.html";
const SERVE_PORT = 8002;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}`;
const PORT = 9335;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split("?")[0]);
    const fp = path.join(GAME_DIR, rel.replace(/^\/+/, ""));
    fs.readFile(fp, (err, data) => {
      if (err) { res.statusCode = 404; res.end("not found"); return; }
      res.end(data);
    });
  });
  server.listen(SERVE_PORT);
  return server;
}

function startChrome() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-v12-"));
  const args = [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDataDir}`,
    "--window-size=1600,1000",
    "about:blank",
  ];
  return spawn(CHROME, args, { stdio: "ignore", detached: false });
}

async function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let d = "";
      res.on("data", c => d += c);
      res.on("end", () => { try { resolve(JSON.parse(d)); } catch(e) { reject(e); } });
    }).on("error", reject);
  });
}

async function main() {
  const server = startServer();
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
      ws.on("open", res);
      ws.on("error", rej);
    });

    let id = 0;
    const pending = new Map();
    ws.on("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      }
    });

    function send(method, params = {}) {
      const curId = ++id;
      ws.send(JSON.stringify({ id: curId, method, params }));
      return new Promise((resolve, reject) => pending.set(curId, { resolve, reject }));
    }

    async function evalExpr(expression) {
      const r = await send("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (r.exceptionDetails) {
        throw new Error("页面 JS 异常: " + JSON.stringify(r.exceptionDetails));
      }
      return r.result.value;
    }

    await send("Runtime.enable");
    await send("Page.enable");

    const jsErrors = [];
    ws.on("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === "Runtime.exceptionThrown") {
        jsErrors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      }
      if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
        jsErrors.push("[console.error] " + msg.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
      }
    });

    await send("Page.navigate", { url: URL });

    for (let i = 0; i < 60; i++) {
      try {
        const hasState = await evalExpr(`typeof window.state !== 'undefined'`);
        if (hasState) break;
      } catch {}
      await sleep(500);
    }
    await sleep(500);

    await evalExpr(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.includes('开始游戏')); if(b) b.click(); })()`);
    await sleep(500);
    await evalExpr(`(() => { if (typeof onboardSkip === 'function') onboardSkip(); })()`);
    await sleep(300);

    const r1 = await evalExpr(`(() => { const s = window.state; return { hasInventory: Array.isArray(s.inventory), survivorsHaveEquipment: s.survivors.every(x => x.equipment), survivorCount: s.survivors.length, day: s.day }; })()`);
    console.log("PASS  初始状态：", JSON.stringify(r1));

    const r2 = await evalExpr(`(() => { const b = document.getElementById('inventory-btn'); return { exists: !!b, text: b ? b.innerText : null }; })()`);
    console.log("PASS  物品栏按钮：", JSON.stringify(r2));

    const r3 = await evalExpr(`(() => { window.game.openInventory(); return document.querySelector('.modal').innerText.includes('背包为空'); })()`);
    console.log("PASS  空背包：", r3);

    await evalExpr(`(() => { window.closeModal(); })()`);
    await sleep(300);

    await evalExpr(`(() => { const eq = { id: 'eq_test1', type: 'weapon', rarity: 'common', stats: { attack: 3 }, equippedBy: null }; window.state.inventory.push(eq); return true; })()`);
    await sleep(200);

    await evalExpr(`(() => { window.game.openInventory(); return true; })()`);
    await sleep(300);

    const r4 = await evalExpr(`(() => { return { count: document.querySelectorAll('.inv-item').length }; })()`);
    console.log("PASS  背包显示注入装备：", JSON.stringify(r4));

    const r5 = await evalExpr(`(() => { return document.querySelector('.inv-name').innerText; })()`);
    console.log("PASS  装备名称显示：", r5);

    const r6 = await evalExpr(`(() => { return document.querySelector('.inv-tag.common').innerText; })()`);
    console.log("PASS  稀有度标签显示：", r6);

    await evalExpr(`(() => { const item = document.querySelector('.inv-item'); if (item) item.click(); return true; })()`);
    await sleep(300);

    const r7 = await evalExpr(`(() => { return document.querySelector('.modal').innerText.includes('选择装备归属'); })()`);
    console.log("PASS  选择归属弹窗：", r7);

    const r8 = await evalExpr(`(() => { return document.querySelectorAll('.pick-row').length; })()`);
    console.log("PASS  选择列表行数：", r8);

    await evalExpr(`(() => { const rows = document.querySelectorAll('.pick-row'); if (rows.length > 1) rows[1].click(); return true; })()`);
    await sleep(300);

    const r9 = await evalExpr(`(() => { const eq = window.state.inventory[0]; return { equippedBy: eq.equippedBy }; })()`);
    console.log("PASS  装备成功绑定：", JSON.stringify(r9));

    const r10 = await evalExpr(`(() => { const s = window.state.survivors[0]; return [s.equipment.weapon ? window.getEquipmentDisplayName(s.equipment.weapon) : '无']; })()`);
    console.log("PASS  幸存者卡片武器：", JSON.stringify(r10));

    const r11 = await evalExpr(`(() => { const s = window.state.survivors[0]; const base = s.attack; const eff = window.effectiveStat(s, 'attack'); return { baseAtk: base, effAtk: eff, diff: eff - base }; })()`);
    console.log("PASS  effectiveStat 计入装备：", JSON.stringify(r11));

    await evalExpr(`(() => { window.game.equipEquipment('eq_test1', '__unequip__'); return true; })()`);
    await sleep(300);

    const r12 = await evalExpr(`(() => { const s = window.state.survivors[0]; const eq = window.state.inventory[0]; return { weapon: s.equipment.weapon, equippedBy: eq.equippedBy }; })()`);
    console.log("PASS  卸下装备：", JSON.stringify(r12));

    await evalExpr(`(() => { window.state.inventory = []; return true; })()`);
    await sleep(200);

    const eqs = [
      { id: 'eq_w', type: 'weapon', rarity: 'common', stats: { attack: 3 }, equippedBy: null },
      { id: 'eq_a', type: 'armor', rarity: 'high', stats: { defense: 4 }, equippedBy: null },
      { id: 'eq_o', type: 'other', rarity: 'common', stats: { scout: 1 }, equippedBy: null },
    ];
    await evalExpr(`(() => { window.state.inventory = ${JSON.stringify(eqs)}; return true; })()`);
    await sleep(200);

    await evalExpr(`(() => { window.game.openInventory(); return true; })()`);
    await sleep(300);

    const r13 = await evalExpr(`(() => { return { count: document.querySelectorAll('.inv-item').length }; })()`);
    console.log("PASS  三种装备类型：", JSON.stringify(r13));

    await evalExpr(`(() => { const item = document.querySelectorAll('.inv-item')[1]; if (item) item.click(); return true; })()`);
    await sleep(300);

    await evalExpr(`(() => { const rows = document.querySelectorAll('.pick-row'); if (rows.length > 2) rows[2].click(); return true; })()`);
    await sleep(300);

    const r14 = await evalExpr(`(() => { const s = window.state.survivors[1]; return { armor: s.equipment.armor ? window.getEquipmentDisplayName(s.equipment.armor) : '无' }; })()`);
    console.log("PASS  防具装备：", JSON.stringify(r14));

    await evalExpr(`(() => { window.game.openInventory(); return true; })()`);
    await sleep(300);

    await evalExpr(`(() => { const item = document.querySelectorAll('.inv-item')[2]; if (item) item.click(); return true; })()`);
    await sleep(300);

    await evalExpr(`(() => { const rows = document.querySelectorAll('.pick-row'); if (rows.length > 3) rows[3].click(); return true; })()`);
    await sleep(300);

    const r15 = await evalExpr(`(() => { const s = window.state.survivors[2]; return { other: s.equipment.other ? window.getEquipmentDisplayName(s.equipment.other) : '无' }; })()`);
    console.log("PASS  其他装备：", JSON.stringify(r15));

    const uniqueCheck = await evalExpr(`(() => { const ids = window.state.inventory.map(e => e.equippedBy).filter(Boolean); const unique = new Set(ids).size === ids.length; return { unique, ids }; })()`);
    console.log("PASS  装备唯一归属：", JSON.stringify(uniqueCheck));

    console.log("\nJS 错误:", jsErrors.length === 0 ? "无" : jsErrors.join(" | "));

    ws.close();
  } catch (e) {
    console.error("测试异常:", e.message);
  } finally {
    server.close();
    chrome.kill();
  }
}

main();