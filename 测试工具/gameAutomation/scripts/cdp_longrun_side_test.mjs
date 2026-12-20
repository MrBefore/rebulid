// 长局自动试玩：从第1天跑到约200天，观察曲线并尝试科技结局
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.1";
const DATA_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图\\数据";
const FILE = process.env.GAME_FILE || "game_v1.2.1.html";
const SERVE_PORT = 8004;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const PORT = 9337;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-longrun-"));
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

const BOT = `(() => {
  const st = window.__test.state();
  const game = window.__test.game;
  const MAP_W = 9;
  const idx = (x,y) => y*MAP_W + x;
  const zoneDiff = (c) => c.x===0||c.y===0||c.x===MAP_W-1||c.y===MAP_W-1 ? 9 : (Math.max(Math.abs(c.x-4),Math.abs(c.y-4))<=1 ? 3 : 6);
  const mm = () => st.morale < 30 ? 0.9 : st.morale > 80 ? 1.1 : 1.0;
  const canAct = (s) => s && s.status!=='dead' && !s.actedToday && s.hp >= s.hpMax*0.1 && !s.task;
  const chance = (sum, diff) => Math.max(0.1, Math.min(0.95, 0.5 + (sum-diff)*0.08)) * 100;
  const atkChance = (s,c) => chance(((s.attack||0)+(st.tech.atk||0))*mm(), zoneDiff(c));
  const scoutChance = (s,c) => chance(((s.scout||0)+(st.tech.scout||0))*mm(), zoneDiff(c));
  const adjacentToOccupied = (c) => [[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy]) => {
    const x=c.x+dx, y=c.y+dy;
    if (x<0||y<0||x>=MAP_W||y>=MAP_W) return false;
    return st.map[idx(x,y)].type==='occupied';
  });
  const isVisible = (c) => {
    if (c.type==='occupied' || c.scouted) return true;
    return [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]].some(([dx,dy]) => {
      const x=c.x+dx, y=c.y+dy;
      if (x<0||y<0||x>=MAP_W||y>=MAP_W) return false;
      const n = st.map[idx(x,y)];
      return n.type==='occupied' || n.scouted;
    });
  };
  const pickCell = (fn) => st.map.find(fn);
  const history = [];
  let guard = 0;

  function select(s,c){ st.selectedSurvivorId = s? s.id : null; st.selectedCellId = c? c.id : null; }
  const freeRuin = () => st.map.find(c=>c.type==='occupied'&&c.building==='ruin'&&!c.buildProject);
  const bestWorker = () => st.survivors.filter(canAct).sort((a,b)=>b.construction-a.construction)[0];
  const buildCount = (key) => st.map.filter(c=>c.type==='occupied'&&c.building===key).length
    + st.map.filter(c=>c.buildProject&&c.buildProject.targetKey===key).length;

  function ensureFarm() {
    if (buildCount('farm') >= 2) return;
    const ruin = freeRuin(), worker = bestWorker();
    if (ruin && worker) { select(worker, ruin); game.startBuild('farm'); }
  }
  function ensurePolice() {
    if (buildCount('police') >= 1) return;
    const ruin = freeRuin(), worker = bestWorker();
    if (ruin && worker) { select(worker, ruin); game.startBuild('police'); }
  }
  function ensureLab() {
    if (buildCount('lab') >= 1) return;
    const ruin = freeRuin(), worker = bestWorker();
    if (ruin && worker) { select(worker, ruin); game.startBuild('lab'); }
  }
  function ensureSchool() {
    if (buildCount('school') >= 1) return;
    const ruin = freeRuin(), worker = bestWorker();
    if (ruin && worker) { select(worker, ruin); game.startBuild('school'); }
  }
  function ensureHousing() {
    const alive = st.survivors.filter(s=>s.status!=='dead').length;
    const cap = 2 + buildCount('housing')*3;
    if (alive < cap) return;
    const ruin = freeRuin(), worker = bestWorker();
    if (ruin && worker) { select(worker, ruin); game.startBuild('housing'); }
  }
  function claimForBuild() {
    if (freeRuin()) return;
    const c = st.map.find(x=>x.type!=='occupied'&&x.cleared&&!x.isPoliceHQ);
    const s = bestWorker();
    if (c && s) { select(s,c); game.claim(); }
  }
  function recruitStep() {
    const alive = st.survivors.filter(s=>s.status!=='dead').length;
    const cap = 2 + buildCount('housing')*3;
    if (alive >= cap) return;
    const c = st.map.find(x=>x.type!=='occupied' && x.cleared && x.survivorFound && (x.recruitTries||0)<3);
    if (!c) return;
    const s = st.survivors.filter(canAct).sort((a,b)=>b.leadership-a.leadership)[0];
    if (s) { select(s, c); game.recruit(); }
  }
  function researchStep() {
    const lab = st.map.find(c=>c.type==='occupied'&&c.building==='lab');
    if (!lab) return;
    const projects = window.__test.techProjects || [];
    const allDone = projects.every(p => st.tech.done[p.key]);
    // 实验：主线 + 支线全做（模拟玩家顺手点支线）
    const proj = projects.find(p => !st.tech.done[p.key] && p.req.every(k=>st.tech.done[k]));
    if (!proj) {
      if (allDone && !st.survivors.some(s=>s.task&&s.task.type==='serum') && !st.research.serum) {
        const s = st.survivors.filter(canAct).sort((a,b)=>b.research-a.research).find(x=>x.research >= 20);
        if (s) { select(s, lab); game.startSerumResearch(); }
      }
      return;
    }
    const s = st.survivors.filter(canAct).sort((a,b)=>b.research-a.research)[0];
    if (s) { select(s, lab); game.startResearch(proj.key); }
  }
  function trainStep() {
    if (st.research.serum || st.survivors.some(s=>s.task&&s.task.type==='serum')) return;
    const school = st.map.find(c=>c.type==='occupied'&&c.building==='school');
    if (!school) return;
    const best = st.survivors.filter(s=>s.status!=='dead').sort((a,b)=>b.research-a.research)[0];
    if (!best || best.research >= 20) return;
    const s = st.survivors.filter(canAct).sort((a,b)=>b.research-a.research)[0];
    if (s) { select(s, school); game.trainSkill('research'); }
  }
  function stationFarm() {
    const farms = st.map.filter(c=>c.type==='occupied'&&c.building==='farm');
    const pop = st.survivors.filter(s=>s.status!=='dead').length;
    const maxStations = Math.max(1, Math.min(farms.length, pop - 2));
    let stationed = 0;
    for (const farm of farms) {
      if (stationed >= maxStations) break;
      if (st.survivors.some(s=>s.task&&s.task.type==='station'&&s.task.cellId===farm.id)) { stationed++; continue; }
      const s = st.survivors.filter(canAct).sort((a,b)=>b.planting-a.planting)[0];
      if (s) { select(s, farm); game.station(); stationed++; }
    }
  }
  function stationPolice() {
    const police = st.map.find(c=>c.type==='occupied'&&c.building==='police');
    if (!police) return;
    if (st.survivors.some(s=>s.task&&s.task.type==='station'&&s.task.cellId===police.id)) return;
    const s = st.survivors.filter(canAct).sort((a,b)=>b.defense-a.defense)[0];
    if (s) { select(s, police); game.station(); }
  }
  function merchantStep() {
    const m = st.merchant;
    if (!m || !m.stock) return;
    if (st.food <= 30) return;
    const buyer = st.survivors.filter(canAct).filter(s => (s.research||0) < 10).sort((a,b)=>b.leadership-a.leadership)[0];
    if (!buyer) return;
    const cell = st.map[m.cellId];
    if (!cell) return;
    const want = m.stock.find(it => !it.sold && it.eq && it.eq.type==='weapon' && it.price <= 20);
    if (!want) return;
    const i = m.stock.indexOf(want);
    select(buyer, cell);
    game.buyMerchantItem(i, 'food');
    game.closeModal();
  }
  function craftStep() {
    const projects = window.__test.techProjects || [];
    if (st.research.completed < projects.length) return; // 科研优先，不抢人
    const police = st.map.find(c=>c.type==='occupied'&&c.building==='police');
    if (!police) return;
    const cap = 5 + st.map.filter(c=>c.type==='occupied'&&c.building==='police').length * 20;
    if ((st.ammo||0) >= cap) return;
    const s = st.survivors.filter(canAct).sort((a,b)=>b.defense-a.defense)[0];
    if (s) { select(s, police); game.craftMenu(); }
  }

  function doActions() {
    ensureFarm();
    ensureLab();
    ensurePolice();
    ensureSchool();
    ensureHousing();
    claimForBuild();
    recruitStep();
    stationFarm();
    stationPolice();
    // 商人/制作默认关闭：接入后 bot 会抢科研人手，通关拉长到 160+ 天，基准长局仍按科研线跑
    if (st.day % 3 === 0 && st.merchant && st.food > 40) merchantStep();
    researchStep();
    trainStep();
    for (const s of st.survivors.slice()) {
      if (!canAct(s)) continue;
      const loot = pickCell(c=>c.type!=='occupied' && isVisible(c) && c.cleared && (c.lootFood||0)>0);
      if (loot) { select(s,loot); game.scavenge(); continue; }
      const atk = pickCell(c=>c.type!=='occupied' && isVisible(c) && !c.cleared && c.zombie>0 && atkChance(s,c)>=60);
      if (atk) { select(s,atk); game.attack(); continue; }
      const sc = pickCell(c=>c.type!=='occupied' && isVisible(c) && !c.scouted && adjacentToOccupied(c) && scoutChance(s,c)>=50);
      if (sc) { select(s,sc); game.scout(); continue; }
      const atk2 = pickCell(c=>c.type!=='occupied' && isVisible(c) && !c.cleared && c.zombie>0 && atkChance(s,c)>=40);
      if (atk2) { select(s,atk2); game.attack(); continue; }
    }
  }

  function snapshot(day) {
    return {
      day,
      food: Math.round(st.food*10)/10,
      morale: Math.round(st.morale),
      pop: st.survivors.filter(s=>s.status!=='dead').length,
      injured: st.survivors.filter(s=>s.status!=='dead'&&s.hp<s.hpMax).length,
      occupied: st.map.filter(c=>c.type==='occupied').length,
      siege: st.siege.wave,
      buildings: st.map.filter(c=>c.type==='occupied').map(c=>c.building).join(','),
      tech: Object.keys(st.tech.done).length,
      serum: st.research.serum ? st.research.serum.daysLeft : 0,
    };
  }

  while (guard++ < 200) {
    if (st.gameOver) break;
    const mm = document.getElementById('modal-mask');
    if (mm && mm.style.display === 'flex') {
      const txt = document.getElementById('modal').innerText || '';
      if (txt.includes('侦察结果') || txt.includes('流浪商人')) game.closeModal();
      else break;
    }
    history.push(snapshot(st.day));
    doActions();
    game.nextDay();
  }
  return { history, over: st.gameOver, finalDay: st.day };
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
    await sleep(2000);
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`);

    console.log("开始自动试玩（主线+支线，最多 200 天）…");
    const res = await cdp.eval(BOT);

    const h = res.history;
    console.log("天 | 食物 | 心情 | 人口 | 伤 | 占领 | 攻城 | 科技 | 血清 | 建筑");
    h.filter(x => x.day % 10 === 0 || x.day === h.length || x.day === 1).forEach(x => {
      console.log(`${String(x.day).padStart(3)} | ${String(x.food).padStart(5)} | ${String(x.morale).padStart(4)} | ${String(x.pop).padStart(3)} | ${String(x.injured).padStart(2)} | ${String(x.occupied).padStart(4)} | ${String(x.siege).padStart(2)} | ${String(x.tech).padStart(4)} | ${String(x.serum).padStart(4)} | ${x.buildings}`);
    });

    const minFood = Math.min(...h.map(x => x.food));
    const maxPop = Math.max(...h.map(x => x.pop));
    console.log(`\n最终：第 ${res.finalDay} 天，结局=${res.over ? (res.over.win ? "胜利：" + res.over.msg : "失败：" + res.over.msg) : "未结束"}`);
    console.log(`曲线：最低食物 ${minFood}，最高人口 ${maxPop}`);
    fs.writeFileSync(DATA_DIR + "\\game_v1.1_longrun.json", JSON.stringify(res, null, 2));
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error("运行异常:", e); process.exit(2); });

