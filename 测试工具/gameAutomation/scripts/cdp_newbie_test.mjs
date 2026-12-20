// 模拟新手：跟完 12 步引导后，只用最基础的操作继续玩，记录能撑到第几天、卡在哪
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2";
const FILE = process.env.GAME_FILE || "game_v1.2.html";
const DATA_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图\\数据";
const SERVE_PORT = 8008;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}`;
const PORT = 9341;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-newbie-"));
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

const STATUS = `(() => {
  const t = document.getElementById('status-bar').innerText;
  const get = (re, i=1) => (t.match(re) || [])[i] || null;
  return {
    day: Number(get(/第\\s*(\\d+)\\s*天/)),
    food: Number(get(/食物\\s*(\\d+)\\s*\\/\\s*(\\d+)/)),
    foodCap: Number(get(/食物\\s*(\\d+)\\s*\\/\\s*(\\d+)/, 2)),
    morale: Number(get(/心情\\s*(\\d+)/)),
    pop: Number(get(/幸存者\\s*(\\d+)\\s*\\/\\s*容纳\\s*(\\d+)/)),
    cap: Number(get(/幸存者\\s*(\\d+)\\s*\\/\\s*容纳\\s*(\\d+)/, 2)),
    occupied: Number(get(/占领\\s*(\\d+)\\s*\\/\\s*(\\d+)/)),
    total: Number(get(/占领\\s*(\\d+)\\s*\\/\\s*(\\d+)/, 2)),
    clear: document.querySelectorAll('.cell.clear').length,
    blurred: document.querySelectorAll('.cell.blurred').length,
    modal: (document.getElementById('modal-mask')?.style.display === 'flex') ? document.getElementById('modal').innerText.slice(0,100) : null
  };
})()`;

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

    const clickText = async (sel, text) => cdp.eval(`(() => { const b=[...document.querySelectorAll('${sel}')].find(x=>x.innerText.trim()==='${text}'); if(!b) return 'missing'; b.click(); return 'ok'; })()`);
    const closeModal = async () => cdp.eval(`(() => {
      const mask = document.getElementById('modal-mask');
      if (!mask || mask.style.display !== 'flex') return 'none';
      const b=[...document.querySelectorAll('#modal button')].find(x=>/关闭|知道了|继续|仍然进入/.test(x.innerText));
      if (b) { b.click(); return b.innerText.trim(); }
      if (window.game?.closeModal) { game.closeModal(); return 'closeModal'; }
      return 'none';
    })()`);
    const shot = async (name) => {
      const s = await cdp.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(`D:\\Work\\重建僵尸大陆\\测试与截图\\截图\\${name}.png`, Buffer.from(s.data, "base64"));
    };

    const report = { startedAt: new Date().toISOString(), steps: [], warnings: [] };

    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`);
    await sleep(400);

    // 跟 12 步引导：只按提示点，不查状态
    const clickActionable = () => cdp.eval(`(() => { const c=[...document.querySelectorAll('.survivor-card')].find(x=>/可行动/.test(x.innerText)); if(c){c.click(); return true;} return false; })()`);
    const guide = [
      clickActionable,
      () => cdp.eval(`document.querySelector('.cell.blurred').click()`),
      () => clickText('#selection-info button', '侦察'),
      async () => { await sleep(250); await closeModal(); },
      () => cdp.eval(`(() => { const b=[...document.querySelectorAll('#onboard-tip button')].find(x=>x.innerText.includes('继续')); if(b){b.click(); return 'tip-continue';} return 'no-tip-btn'; })()`),
      clickActionable,
      () => clickText('#selection-info button', '清除'),
      async () => { await sleep(250); await closeModal(); },
      clickActionable,
      () => clickText('#selection-info button', '搜刮'),
      async () => { await sleep(250); await closeModal(); },
      clickActionable,
      () => cdp.eval(`document.querySelector('.cell[data-cid="41"]').click()`),
      () => cdp.eval(`(() => { const b=[...document.querySelectorAll('#selection-info button')].find(x=>x.innerText.includes('驻扎')); if(b){b.click(); return 'btn';} if(window.game?.station){ game.station(); return 'game'; } return 'none'; })()`),
      () => cdp.eval(`document.getElementById('next-day-btn').click()`)
    ];
    for (const step of guide) {
      try { await step(); } catch (e) { report.warnings.push("引导步骤异常: " + e.message); }
      await sleep(250);
      const tip = await cdp.eval(`document.getElementById('onboard-tip')?.innerText || ''`);
      if (!tip) break;
    }
    const tipLeft = await cdp.eval(`document.getElementById('onboard-tip')?.innerText || ''`);
    report.guided = !tipLeft;
    if (tipLeft) {
      report.warnings.push("固定顺序未走完引导，改为跳过：" + tipLeft.replace(/\n/g, " | ").slice(0, 60));
      await cdp.eval(`(() => { if (window.game?.onboardSkip) game.onboardSkip(); else if (typeof onboardSkip === 'function') onboardSkip(); return true; })()`);
    }
    await sleep(500);
    // 引导结束点击下一天后，若有“仍有未行动人员”的确认，点仍然进入
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('仍然进入')); if(b) b.click(); return true; })()`);
    await sleep(600);

    // 第 2 天建造引导：按提示建一块农田，模拟跟着教程走的新手
    const buildGuide = await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('去建造试试')); if(b){b.click(); return 'started';} return 'missing'; })()`);
    report.buildGuide = buildGuide;
    console.log("第2天建造引导:", buildGuide);
    if (buildGuide === 'started') {
      await sleep(300);
      await clickActionable();
      const pick = await cdp.eval(`(() => { const c=[...document.querySelectorAll('.cell.clear')].find(x=>/可搜刮|回收/.test(x.innerText)); if(c) { c.click(); return c.innerText.slice(0,30); } return 'no-cell'; })()`);
      await sleep(200);
      const claimRes = await clickText('#selection-info button', '占领');
      await sleep(300);
      await cdp.eval(`document.querySelectorAll('.survivor-card')[1]?.click()`);
      await sleep(200);
      const rebuildRes = await clickText('#selection-info button', '改建');
      await sleep(250);
      const farmRes = await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.startsWith('农田')); if(b){b.click(); return 'ok';} return 'missing'; })()`);
      report.buildSteps = { pick, claimRes, rebuildRes, farmRes };
      await sleep(500);
      await closeModal();
    }
    await sleep(300);

    // 新手策略：只做侦察/清除/搜刮/占领/驻扎，不主动建研究所、不招人、不优化
    const MAX_DAYS = 25;
    for (let day = 0; day < MAX_DAYS; day++) {
      await closeModal(); // 当天指引/剧情弹窗
      let actions = 0;
      for (let i = 0; i < 8; i++) {
        if (await cdp.eval(`document.getElementById('modal-mask')?.style.display === 'flex'`)) await closeModal();
        const res = await cdp.eval(`(() => {
          const cards = [...document.querySelectorAll('.survivor-card')].filter(c => /可行动/.test(c.innerText));
          if (!cards.length) return 'none';
          cards[0].click();
          const blurred = document.querySelector('.cell.blurred');
          const clearCells = [...document.querySelectorAll('.cell.clear')];
          const loot = clearCells.find(c => /可搜刮/.test(c.innerText));
          const farm = clearCells.find(c => /农田/.test(c.innerText));
          const foodText = (document.getElementById('status-bar').innerText.match(/食物\s*(\d+)/) || [])[1];
          const lowFood = Number(foodText || 99) < 20;
          const target = (lowFood && farm) ? farm : ((lowFood && loot) ? loot : (blurred || loot || farm || clearCells[0]));
          if (!target) return 'no-cell';
          target.click();
          const pref = ['侦察','清除','搜刮','种植','占领','驻扎'];
          const btns = [...document.querySelectorAll('#selection-info button')].filter(b => !b.disabled);
          const btn = pref.map(t => btns.find(b => b.innerText.trim() === t)).find(Boolean);
          if (!btn) return 'no-btn';
          btn.click();
          return btn.innerText.trim();
        })()`);
        if (res === 'none' || res === 'no-cell' || res === 'no-btn') break;
        actions++;
        await sleep(150);
        await closeModal();
        await sleep(100);
      }
      await cdp.eval(`document.getElementById('next-day-btn').click()`);
      await sleep(300);
      const overEarly = await cdp.eval(`(() => { const t=document.getElementById('modal')?.innerText||''; return (/^(胜利|失败)\\b/.test(t) || t.includes('重新开始')) ? t.slice(0,120) : ''; })()`);
      if (overEarly) { report.gameOver = overEarly; break; }
      const confirm = await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('仍然进入')); if(b){b.click(); return true;} return false; })()`);
      if (confirm) await sleep(300);
      await closeModal();
      await sleep(200);
      const st = await cdp.eval(STATUS);
      const overText = await cdp.eval(`(() => { const t=document.getElementById('modal')?.innerText||''; return (/^(胜利|失败)\\b/.test(t) || t.includes('重新开始')) ? t.slice(0,120) : ''; })()`);
      if (overText) { report.gameOver = overText; break; }
      if (st.day === (report._lastDay || 0)) { report._same = (report._same || 0) + 1; } else { report._same = 0; }
      report._lastDay = st.day;
      if (report._same >= 3) { report.stuck = `第 ${st.day} 天连续 3 次未推进`; break; }
      if (day % 5 === 0 || day === MAX_DAYS - 1) {
        report.steps.push({ day: st.day, food: st.food, morale: st.morale, pop: st.pop, occupied: st.occupied, actions, clear: st.clear, blurred: st.blurred });
      }
    }
    const final = await cdp.eval(STATUS);
    report.final = { day: final.day, food: final.food, foodCap: final.foodCap, morale: final.morale, pop: final.pop, cap: final.cap, occupied: final.occupied, total: final.total };

    console.log("=== 新手模拟结果 ===");
    console.log("引导完成:", report.guided, "| 警告:", report.warnings.join(" / ") || "无");
    console.log("过程:", JSON.stringify(report.steps));
    console.log("最终:", JSON.stringify(report.final));
    if (report.gameOver) console.log("结局:", report.gameOver);
    if (report.stuck) console.log("卡点:", report.stuck);
    console.log((report.final.day >= 10 && report.final.pop >= 3) ? "判定：新手能正常推进到第 10 天以上。" : "判定：新手推进困难，需要降低前期压力或加强引导。");

    delete report._lastDay; delete report._same;

    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(path.join(DATA_DIR, "game_v1.2_newbie.json"), JSON.stringify(report, null, 2));
    await shot("v12_newbie_final");
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error("新手模拟异常:", e); process.exit(2); });
