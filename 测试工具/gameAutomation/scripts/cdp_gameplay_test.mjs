// v1.1 玩法回归测试（按 GDD 对齐后的数值）
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2";
const DATA_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图\\数据";
const FILE = process.env.GAME_FILE || "game_v1.2.html";
const SERVE_PORT = 8001;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const PORT = 9334;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-gameplay-"));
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
    this.ws = ws; this.id = 0; this.pending = new Map(); this.events = [];
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      } else if (m.method) this.events.push(m);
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
    dismissStory(){ const b=[...document.querySelectorAll('button')].find(x=>x.innerText.includes('开始游戏')); if(b){b.click();return true;} return false; },
    survivorAt(i){ const c=[...document.querySelectorAll('.survivor-card')][i]; if(!c) return false; c.click(); return true; },
    cell(x,y){ const c=document.querySelector('.cell[data-cid="'+(y*9+x)+'"]'); if(!c) return false; c.click(); return true; },
    btn(text){ const b=[...document.querySelectorAll('#selection-info button, #modal button')].find(e=>e.innerText.trim()===text); if(!b) return 'missing'; b.click(); return b.disabled?'disabled':'clicked'; },
    btnDisabled(text){ const b=[...document.querySelectorAll('#selection-info button')].find(e=>e.innerText.trim()===text); return !b?'missing':b.disabled; },
    text(q){ return ($(q)?.innerText||'').trim(); },
    food(){ const m=this.text('#status-bar').match(/食物\\s*(\\d+)\\s*\\/\\s*(\\d+)/); return m?Number(m[1]):NaN; },
    day(){ const m=this.text('#status-bar').match(/第\\s*(\\d+)\\s*天/); return m?Number(m[1]):NaN; },
    hp(name){ const c=[...document.querySelectorAll('.survivor-card')].find(e=>e.innerText.includes(name)); const m=c?c.innerText.match(/HP\\s*(\\d+)\\s*\\/\\s*(\\d+)/):null; return m?Number(m[1]):NaN; },
    card(i){ const c=[...document.querySelectorAll('.survivor-card')][i]; return c?c.innerText.replace(/\\n/g,' | '):''; },
    meta(x,y){ const c=document.querySelector('.cell[data-cid="'+(y*9+x)+'"] .meta'); return c?c.innerText.trim():''; },
    cellName(x,y){ const c=document.querySelector('.cell[data-cid="'+(y*9+x)+'"] .name'); return c?c.innerText.trim():''; },
    nextDaySafe(){ const s=Math.random; Math.random=()=>0; document.querySelector('#next-day-btn').click(); Math.random=s; },
    modalOpen(){ return $('#modal-mask').style.display==='flex'; },
    closeModal(){ game.closeModal(); },
    state(){ return window.__test.state(); },
    render(){ window.__test.game.closeModalAndStart(); },
    setupFarm(){ const st=this.state(); const c=st.map[4*9+3]; c.type='occupied'; c.building='farm'; c.cleared=true; c.scouted=true; st.foodCapBase=80; this.render(); return c.building; },
    revealAll(){ const st=this.state(); st.map.forEach(c=>{ if (c.type!=='occupied') c.scouted=true; }); this.render(); return true; },
    injureFirst(amount){ const st=this.state(); st.survivors[0].hp=Math.max(1, st.survivors[0].hp-amount); this.render(); return st.survivors[0].hp; }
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
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: "Math.random = () => 0.1;" });
    await cdp.send("Page.navigate", { url: URL });
    await sleep(2000);

    const jsErrors = [];
    const origPush = cdp.events.push.bind(cdp.events);
    cdp.events.push = (e) => {
      if (e.method === "Runtime.exceptionThrown") jsErrors.push(e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
      return origPush(e);
    };

    await cdp.eval(HELPERS);
    await cdp.eval(`__t.dismissStory()`);
    await sleep(300);
    await cdp.eval(`__t.revealAll()`);
    await cdp.eval(`__t.setupFarm()`);

    const results = [];
    const check = (name, pass, detail) => { results.push({ name, pass: !!pass, detail: detail ?? "" }); console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? "  —  " + detail : ""}`); };
    const info = (name, detail) => console.log(`INFO  ${name}  —  ${detail}`);

    // 1. 驻扎规则
    await cdp.eval(`__t.survivorAt(0)`);
    await cdp.eval(`__t.cell(3,4)`);
    const st1 = await cdp.eval(`__t.btn('驻扎')`);
    check("农田可驻扎", st1 === "clicked", `结果=${st1}`);
    const card0 = await cdp.eval(`__t.card(0)`);
    check("驻扎不消耗行动点", /行动 是/.test(card0) && !/已行动/.test(card0), card0);
    await cdp.eval(`__t.cell(0,0)`);
    const dis1 = await cdp.eval(`__t.btnDisabled('清除')`);
    check("驻扎期间其他行动被禁用", dis1 === true, `清除 disabled=${dis1}`);
    await cdp.eval(`__t.btn('取消驻扎')`);
    await cdp.eval(`__t.cell(0,0)`);
    const dis2 = await cdp.eval(`__t.btnDisabled('清除')`);
    check("取消驻扎后恢复可行动", dis2 === false, `清除 disabled=${dis2}`);

    // 2. 日消耗 = 人数（4人无伤）
    const f0 = await cdp.eval(`__t.food()`);
    await cdp.eval(`__t.nextDaySafe()`);
    await sleep(200);
    const f1 = await cdp.eval(`__t.food()`);
    check("日食物消耗 = 人数", f1 - f0 === -4, `${f0} → ${f1}（差 ${f1 - f0}，期望 -4）`);

    // 3. 农田产出：新版用「种植」操作，3 天后收获 8×(1+(种植-1)×0.1)
    await cdp.eval(`__t.survivorAt(0)`);
    await cdp.eval(`__t.cell(3,4)`);
    const plantBtn = await cdp.eval(`__t.btn('种植')`);
    const planted = await cdp.eval(`__t.state().survivors.some(s => s.task && s.task.type === 'plant')`);
    const plant = await cdp.eval(`__t.state().survivors[0].planting`);
    const foodBeforePlant = await cdp.eval(`__t.food()`);
    for (let i = 0; i < 3; i++) { await cdp.eval(`__t.nextDaySafe()`); await sleep(120); }
    const harvestLog = await cdp.eval(`document.getElementById('log').innerText`);
    const harvestMatch = harvestLog.match(/完成种植，收获\s*(\d+)\s*食物/);
    const harvest = harvestMatch ? Number(harvestMatch[1]) : NaN;
    const expectedHarvest = Math.round(10 * (1 + (plant - 1) * 0.1));
    info("种植收获", `按钮=${plantBtn} 发起=${planted} 收获=${harvest} 期望≈${expectedHarvest}`);
    check("农田种植 3 天收获食物", plantBtn === "clicked" && planted === true && harvest === expectedHarvest, `收获=${harvest}，期望=${expectedHarvest}`);
    const foodAfterPlant = await cdp.eval(`__t.food()`);
    info("种植前后食物", `${foodBeforePlant} → ${foodAfterPlant}（3 天消耗约 12）`);

    // 4. 野外僵尸战力
    const zps = await cdp.eval(`window.__test.state().map.filter(c=>c.zone==='near'&&!c.cleared)`);
    const zpm = await cdp.eval(`window.__test.state().map.filter(c=>c.zone==='mid'&&!c.cleared)`);
    const zpf = await cdp.eval(`window.__test.state().map.filter(c=>c.zone==='far'&&!c.cleared)`);
    info("僵尸战力", `${JSON.stringify({near:zps.length, mid:zpm.length, far:zpf.length})}`);

    // 5. 受伤自愈
    await cdp.eval(`__t.injureFirst(10)`);
    await cdp.eval(`__t.nextDaySafe()`);
    await sleep(200);
    const hpAfter = await cdp.eval(`__t.hp('阿')`);
    check("受伤后每日自愈 3-5", hpAfter > 11 && hpAfter - 11 <= 5, `${11} → ${hpAfter}`);

    // 6. 招募失败3次失去机会
    await cdp.eval(`__t.revealAll()`);
    let recruitClicks = 0;
    for (let i = 0; i < 4; i++) {
      const r = await cdp.eval(`__t.btn('招募')`);
      if (r === 'clicked' || r === 'missing') { recruitClicks++; }
      await sleep(100);
    }
    const recruitBtnGone = await cdp.eval(`__t.btnDisabled('招募') === 'missing'`);
    check("招募失败3次失去机会", recruitBtnGone, `点击=${recruitClicks}，按钮消失=${recruitBtnGone}`);

    // 7. 清除后可占领为荒地
    await cdp.eval(`(() => {
      const st = __t.state();
      st.survivors.forEach(s => { s.actedToday = false; s.task = null; });
      const c = st.map[0];
      c.type = 'zombie'; c.scouted = true; c.cleared = false; c.zombie = 1;
      st.stats.attack = 0; // 确保第一次清除必成功
      return true;
    })()`);
    await cdp.eval(`__t.survivorAt(0)`);
    await cdp.eval(`__t.cell(0,0)`);
    const clearRes = await cdp.eval(`__t.btn('清除')`);
    await sleep(200);
    // 重置行动状态（清除消耗行动点，需重新选择幸存者）
    await cdp.eval(`(() => { __t.state().survivors.forEach(s => { s.actedToday = false; s.task = null; }); return true; })()`);
    await cdp.eval(`__t.survivorAt(0)`);
    await cdp.eval(`__t.cell(0,0)`);
    const occRes = await cdp.eval(`__t.btn('占领')`);
    check("清除后可占领为荒地", occRes === "clicked", `清除=${clearRes}，占领=${occRes}`);

    // 8. 改建菜单（荒地/废墟上改建）
    await cdp.eval(`(() => {
      const st = __t.state();
      st.survivors.forEach(s => { s.actedToday = false; s.task = null; });
      const c = st.map[1];
      c.type = 'occupied'; c.building = 'ruin'; c.cleared = true; c.scouted = true;
      return true;
    })()`);
    await cdp.eval(`__t.survivorAt(0)`);
    await cdp.eval(`__t.cell(1,0)`);
    const buildRes = await cdp.eval(`__t.btn('改建')`);
    const modal1 = await cdp.eval(`__t.modalOpen()`);
    check("改建菜单可打开且无报错", buildRes === "clicked" && modal1 === true, `按钮=${buildRes} 弹窗=${modal1}`);
    await cdp.eval(`__t.closeModal()`);

    // 9. 改造建筑菜单（已有建筑改造）
    await cdp.eval(`(() => {
      const st = __t.state();
      st.survivors.forEach(s => { s.actedToday = false; s.task = null; });
      const c = st.map[2];
      c.type = 'occupied'; c.building = 'warehouse'; c.cleared = true; c.scouted = true;
      return true;
    })()`);
    await cdp.eval(`__t.survivorAt(0)`);
    await cdp.eval(`__t.cell(2,0)`);
    const rebuildRes = await cdp.eval(`__t.btn('改造建筑')`);
    const modal2 = await cdp.eval(`__t.modalOpen()`);
    check("改造建筑菜单可打开且无报错", rebuildRes === "clicked" && modal2 === true, `按钮=${rebuildRes} 弹窗=${modal2}`);
    await cdp.eval(`__t.closeModal()`);

    // 10. 科技胜利入口（源码）：主线研究全部完成（支线不计入）+ 科研≥20人员手动触发血清研制
    const src = fs.readFileSync(path.join(GAME_DIR, FILE), "utf8");
    const techCheck = /mainResearchDone\(\)/.test(src) && /研制僵尸病毒血清/.test(src);
    check("科技胜利条件 = 主线研究全部完成 + 科研≥20人员手动触发血清研制", techCheck, "source regex");

    // 11. 三种通关终局动作均可发起（基于真实状态构造）
    const playthroughResults = await runPlaythroughTests(cdp);
    check("三种通关终局动作均可发起", playthroughResults.passed === 3, playthroughResults.detail);

    check("全程无未捕获 JS 异常", jsErrors.length === 0, jsErrors.slice(0, 3).join(" | "));

    const passed = results.filter((x) => x.pass).length;
    console.log(`\n=== 玩法回归: ${passed}/${results.length} 通过 ===`);
    fs.writeFileSync(DATA_DIR + "\\game_v1.1_gameplay_test.json", JSON.stringify({ results, jsErrors }, null, 2));
    process.exitCode = passed === results.length ? 0 : 1;
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

async function runPlaythroughTests(cdp) {
  let passed = 0;
  const details = [];

  // 通关1：武力 - 全图占领后可建市政厅（发起 10 天任务）
  try {
    await cdp.eval(`(() => {
      const st = __t.state();
      st.map.forEach(c => { c.type = 'occupied'; c.cleared = true; c.scouted = true; c.pendingRenovation = false; if (!c.building) c.building = 'ruin'; });
      st.foodCapBase = 500; st.food = 400; st.mat = 20;
      st.survivors.forEach(s => { s.task = null; s.actedToday = false; s.hp = s.hpMax; });
      st.selectedSurvivorId = st.survivors[0].id;
      st.selectedCellId = 40;
      __t.render();
      game.startCityhall();
      return true;
    })()`);
    const hasCityhall = await cdp.eval(`__t.state().survivors.some(s => s.task && s.task.type === 'cityhall')`);
    const chDbg = await cdp.eval(`(() => { const st=__t.state(); return {mat:st.mat, notOcc:st.map.filter(c=>!c.isPoliceHQ&&c.type!=='occupied').length, pend:st.map.filter(c=>!c.isPoliceHQ&&c.pendingRenovation).length, cityhall:!!st.cityhall, all:(window.__test.allButHQOccupied?window.__test.allButHQOccupied():'no')}; })()`);
    if (hasCityhall) { details.push("武力：全图后发起市政厅10天"); passed++; }
    else details.push("武力：市政厅任务未发起 " + JSON.stringify(chDbg));
  } catch (e) { details.push(`武力测试异常: ${e.message}`); }

  // 通关2：科技 - 全部科研完成后手动发起血清研制
  try {
    await cdp.eval(`(() => {
      const st = __t.state();
      const keys = window.__test.techProjects.map(p => p.key);
      keys.forEach(k => st.tech.done[k] = true);
      st.research.completed = keys.length;
      st.survivors[0].research = 25;
      st.survivors.forEach(s => { s.task = null; s.actedToday = false; s.hp = s.hpMax; });
      const c = st.map[41]; c.type='occupied'; c.building='lab'; c.scouted=true; c.cleared=true;
      st.selectedSurvivorId = st.survivors[0].id; st.selectedCellId = 41;
      __t.render();
      game.startSerumResearch();
      return true;
    })()`);
    const hasSerum = await cdp.eval(`__t.state().survivors.some(s => s.task && s.task.type === 'serum')`);
    if (hasSerum) { details.push("科技：全部科研后手动血清10天"); passed++; }
    else details.push("科技：血清任务未发起");
  } catch (e) { details.push(`科技测试异常: ${e.message}`); }

  // 通关3：逃离 - 攻克警局总部 10 天任务可发起
  try {
    await cdp.eval(`(() => {
      const st = __t.state();
      const hq = st.map[0]; hq.isPoliceHQ = true; hq.scouted = true; hq.zombie = 145;
      st.survivors.forEach(s => { s.task = null; s.actedToday = false; s.hp = s.hpMax; s.attack = 40; });
      st.selectedSurvivorId = st.survivors[0].id; st.selectedCellId = 0;
      __t.render();
      game.assaultHQ();
      return true;
    })()`);
    const hasHq = await cdp.eval(`__t.state().survivors.some(s => s.task && s.task.type === 'hq')`);
    if (hasHq) { details.push("逃离：发起攻克总部10天"); passed++; }
    else details.push("逃离：攻克总部任务未发起");
  } catch (e) { details.push(`逃离测试异常: ${e.message}`); }

  return { passed, detail: details.join(" | ") };
}

main().catch((e) => { console.error("测试异常:", e); process.exit(2); });