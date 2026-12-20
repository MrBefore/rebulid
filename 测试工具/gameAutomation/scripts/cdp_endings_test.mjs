// 三种结局端到端测试：科技 / 武力 / 逃离（真实点击 + nextDay 逻辑）
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2";
const SHOT_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图\\截图";
const DATA_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图\\数据";
const FILE = process.env.GAME_FILE || "game_v1.2.html";
const SERVE_PORT = 8002;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const PORT = 9335;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-endings-"));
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

const HELPERS = `(() => {
  const $ = (q) => document.querySelector(q);
  window.__t = {
    dismissStory(){
      const b = [...document.querySelectorAll('button')].find(x => x.innerText.includes('开始游戏'));
      if (b) { b.click(); return true; } return false;
    },
    survivorAt(i){
      const cards = [...document.querySelectorAll('.survivor-card')];
      if (!cards[i]) return false;
      cards[i].click(); return true;
    },
    cell(x,y){ const c = document.querySelector('.cell[data-cid="' + (y*9+x) + '"]'); if(!c) return false; c.click(); return true; },
    btn(text){
      const b = [...document.querySelectorAll('#selection-info button, #modal button')].find(e => e.innerText.trim().includes(text));
      if (!b) return 'missing'; b.click(); return b.disabled ? 'disabled' : 'clicked';
    },
    nextDay(){
      const saved = Math.random; Math.random = () => 0;
      document.querySelector('#next-day-btn').click();
      Math.random = saved;
    },
    modalText(){ return ($('#modal-mask').style.display === 'flex') ? $('#modal').innerText : ''; },
    modalOpen(){ return $('#modal-mask').style.display === 'flex'; },
    over(){ return window.__test ? window.__test.state().gameOver : null; },
    state(){ return window.__test.state(); },
    render(){ window.__test.game.closeModalAndStart(); }
  };
  return true;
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

    const results = [];
    const check = (name, pass, detail) => {
      results.push({ name, pass: !!pass, detail: detail ?? "" });
      console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? "  —  " + detail : ""}`);
    };
    const shot = async (file) => {
      try {
        const s = await cdp.send("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(file, Buffer.from(s.data, "base64"));
        console.log("  截图:", file);
      } catch (e) { console.log("  截图失败:", e.message); }
    };

    async function fresh() {
      await cdp.send("Page.navigate", { url: URL });
      await sleep(1800);
      await cdp.eval(HELPERS);
      await cdp.eval(`__t.dismissStory()`);
      await sleep(300);
    }
    // 连续推进到出现结算弹窗，最多 n 天
    async function advanceUntilOver(max = 15) {
      for (let i = 0; i < max; i++) {
        await cdp.eval(`__t.nextDay()`);
        await sleep(120);
        const over = await cdp.eval(`__t.over()`);
        if (over) return over;
      }
      return await cdp.eval(`__t.over()`);
    }

    // ---------- 1. 科技通关 ----------
    await fresh();
    await cdp.eval(`(() => {
      const st = __t.state();
      const keys = ['c01_melee_basic','c02_melee_adv','c03_melee_master','c04_ranged_basic','c05_ranged_adv','c06_ranged_master','d01_zbio','d02_infect','d03_mutant','d04_tacdef','f01_soil','f02_rotation','f03_greenhouse','f04_hydro','l01_scout_terrain','l02_scout_path','l03_scout_intel','l04_search_id','l05_search_pack','l06_adv_risk','b01_tower_base','b02_tower_auto','b03_tower_net','b04_bigwh','b05_modwh'];
      keys.forEach(k => st.tech.done[k] = true);
      st.research.completed = keys.length;
      st.survivors[0].research = 25;
      st.foodCapBase = 500; st.food = 400; st.mat = 20;
      // 初始基地没有研究所，手工造一个
      const lab = st.map.find(c => c.type === 'occupied' && !c.building);
      if (lab) { lab.building = 'lab'; lab.scouted = true; lab.cleared = true; }
      else { const c0 = st.map[40]; c0.type = 'occupied'; c0.building = 'lab'; c0.scouted = true; c0.cleared = true; }
      st.survivors.forEach(x => { x.task = null; x.actedToday = false; });
      __t.render();
      return true;
    })()`);
    await sleep(200);
    await cdp.eval(`__t.survivorAt(0)`);
    await sleep(120);
    const labInfo = await cdp.eval(`(() => { const st=__t.state(); const c=st.map.find(x=>x.building==='lab'); return c?{id:c.id,x:c.x,y:c.y}:null; })()`);
    console.log("研究所位置:", JSON.stringify(labInfo));
    if (labInfo) {
      await cdp.eval(`__t.cell(${labInfo.x}, ${labInfo.y})`);
      await sleep(150);
      const menuOpened = await cdp.eval(`(() => { game.openResearchMenu(); return document.querySelector('#modal')?.innerText?.slice(0,120) || ''; })()`);
      console.log("研究菜单:", menuOpened.replace(/\n/g, " | "));
      const serumBtn = await cdp.eval(`__t.btn('研制僵尸病毒血清（需10天，不受科研加成）')`);
      console.log("血清按钮点击结果:", serumBtn);
      await sleep(150);
    }
    await sleep(200);
    const serumTask = await cdp.eval(`__t.state().survivors.some(s => s.task && s.task.type === 'serum')`);
    check("研究所手动触发血清研制（10天任务）", serumTask === true, `serumTask=${serumTask}`);
    await cdp.eval(`__t.nextDay(); __t.nextDay(); __t.nextDay();`);
    await sleep(200);
    await shot(SHOT_DIR + "\\game_v1.1_serum_progress.png");

    let over = await advanceUntilOver(12);
    const techModal = await cdp.eval(`__t.modalText()`);
    check("科技通关：血清研制→胜利", over && over.win === true && /科技/.test(over.msg || ""), `msg=${over?.msg} / 弹窗=${techModal.slice(0, 40)}`);

    // ---------- 2. 武力通关 ----------
    await fresh();
    await cdp.eval(`(() => {
      const st = __t.state();
      st.map.forEach(c => { c.type = 'occupied'; c.cleared = true; c.scouted = true; if (!c.building) c.building = 'ruin'; });
      st.foodCapBase = 500; st.food = 400; st.mat = 20;
      __t.render();
      return true;
    })()`);
    await cdp.eval(`__t.survivorAt(0)`);
    await cdp.eval(`__t.cell(4,4)`);
    const cityBtn = await cdp.eval(`__t.btn('建造市政厅')`);
    const citySel = await cdp.eval(`document.querySelector('#selection-info').innerText`);
    const cityPill = await cdp.eval(`document.querySelector('#status-bar').innerText`);
    check("市政厅建造进度条", /市政厅建设中/.test(citySel) && /剩余\s*\d+\s*天/.test(citySel), citySel.replace(/\n/g, " | ").slice(0, 120));
    check("顶部栏显示市政厅倒计时", /市政厅\s*\d+\s*天/.test(cityPill), cityPill.replace(/\n/g, " | "));
    await cdp.eval(`__t.nextDay(); __t.nextDay(); __t.nextDay();`);
    await sleep(200);
    await shot(SHOT_DIR + "\\game_v1.1_cityhall_progress.png");
    over = await advanceUntilOver(14);
    const milModal = await cdp.eval(`__t.modalText()`);
    check("武力通关：建市政厅→胜利", cityBtn === "clicked" && over && over.win === true && /武力/.test(over.msg || ""), `按钮=${cityBtn} msg=${over?.msg} / 弹窗=${milModal.slice(0, 40)}`);

    // ---------- 3. 逃离通关 ----------
    await fresh();
    await cdp.eval(`(() => {
      const st = __t.state();
      const hq = st.map[0];
      hq.isPoliceHQ = true; hq.scouted = true; hq.zombie = 145; hq.cleared = false;
      st.survivors.forEach(s => { s.attack = 40; s.hp = s.hpMax; });
      st.foodCapBase = 500; st.food = 400; st.mat = 20;
      __t.render();
      return true;
    })()`);
    await cdp.eval(`__t.survivorAt(0)`);
    await cdp.eval(`__t.cell(0,0)`);
    const hqBtn = await cdp.eval(`__t.btn('攻克总部')`);
    over = await advanceUntilOver(14);
    const escModal = await cdp.eval(`__t.modalText()`);
    check("逃离通关：攻克总部→胜利", hqBtn === "clicked" && over && over.win === true && /逃离/.test(over.msg || ""), `按钮=${hqBtn} msg=${over?.msg} / 弹窗=${escModal.slice(0, 40)}`);

    const passed = results.filter((x) => x.pass).length;
    console.log(`\n=== 结局测试: ${passed}/${results.length} 通过 ===`);
    fs.writeFileSync(DATA_DIR + "\\game_v1.1_endings_test.json", JSON.stringify({ results }, null, 2));
    process.exitCode = passed === results.length ? 0 : 1;
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error("测试异常:", e); process.exit(2); });
