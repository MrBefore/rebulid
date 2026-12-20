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
  // 固定种子：同一 seed 的地图/幸存者/僵尸/事件完全可复现（game-craft：确定性测试）
  let __seed = ${Number(process.env.LONGRUN_SEED || 20261206)} >>> 0;
  Math.random = () => { __seed = (__seed * 1664525 + 1013904223) >>> 0; return __seed / 4294967296; };
  window.__test.newGame();
  window.__test.closeModal();
  const st = window.__test.state();
  const game = window.__test.game;
  // v1.3-B1 修复后：固定一名研究员做满 25 项（+1/项），避免科研点数被摊薄后没人到 20
  const researchGuyId = st.survivors.slice().sort((a,b)=>b.research-a.research)[0].id;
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
  const freePending = (key) => st.map.find(c=>c.type==='occupied'&&c.pendingRenovation&&!c.buildProject&&(!key||c.building===key));
  const bestWorker = () => st.survivors.filter(canAct).sort((a,b)=>b.construction-a.construction)[0];
  const buildCount = (key) => st.map.filter(c=>c.type==='occupied'&&c.building===key&&!c.pendingRenovation).length
    + st.map.filter(c=>c.buildProject&&c.buildProject.targetKey===key&&!c.buildProject.renovate).length;
  const COST = { housing:2, warehouse:2, bar:2, watchtower:4, farm:4, workshop:4, police:6, hospital:6, school:6, lab:6, cityhall:10 };
  const matCost = (key) => (key==='farm' && !st._farmTutorialUsed) ? 2 : (COST[key]||0);
  const affordable = (key) => (st.mat||0) >= matCost(key);

  function ensureType(key, max) {
    if (buildCount(key) >= max) return false;
    // v1.3：优先翻新野外同类建筑；没有就拆平别的残骸后自建
    const pend = freePending(key), wp = bestWorker();
    if (pend && wp && affordable(key)) { select(wp,pend); game.startRenovate(); return true; }
    const ruin = freeRuin(), worker = bestWorker();
    if (ruin && worker && affordable(key)) { select(worker, ruin); game.startBuild(key); return true; }
    if (!freeRuin() && !pend) demolishSpare();
    return false;
  }
  // 固定建造序列：先保食物，再补心情（v1.3 开局无酒吧），再保防御，再保科研
  const BUILD_PLAN = [['farm',3],['bar',1],['police',1],['lab',1],['school',1]];
  function buildPlanStep() {
    for (const [key, max] of BUILD_PLAN) {
      if (buildCount(key) >= max) continue;
      ensureType(key, max);
      return;
    }
    ensureHousing();
  }
  function ensureFarm() { ensureType('farm', 2); }
  function ensurePolice() { ensureType('police', 1); }
  function ensureLab() { ensureType('lab', 1); }
  function ensureSchool() { ensureType('school', 1); }
  function ensureHousing() {
    const alive = st.survivors.filter(s=>s.status!=='dead').length;
    const cap = 2 + buildCount('housing')*3;
    if (alive < cap) return;
    ensureType('housing', 99);
  }
  function demolishSpare() {
    if (freeRuin()) return false;
    const pend = st.map.find(c=>c.type==='occupied'&&c.pendingRenovation&&!c.buildProject&&!['farm','police','lab','school','housing'].includes(c.building));
    const w = bestWorker();
    if (pend && w) { select(w,pend); game.demolishPending(); return true; }
    return false;
  }
  function claimForBuild() {
    if (freeRuin()) return;
    const plain = st.map.find(x=>x.type!=='occupied'&&x.cleared&&!x.isPoliceHQ&&!x.building);
    const any = st.map.find(x=>x.type!=='occupied'&&x.cleared&&!x.isPoliceHQ);
    const c = plain || any;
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
    const mains = projects.filter(p => !p.side);
    const mainDone = mains.every(p => st.tech.done[p.key]);
    // 只跑主线（支线不影响血清前置，跑了只会让通关更晚）；v1.3 开局无酒吧，先补防御科技再补战斗
    const PRIORITY = { "防御":0, "战斗":1, "建筑":2, "后勤":3, "种植":4 };
    const avail = mains.filter(p => !st.tech.done[p.key] && p.req.every(k=>st.tech.done[k]))
      .sort((a,b) => (PRIORITY[a.branch] ?? 9) - (PRIORITY[b.branch] ?? 9));
    const proj = mainDone ? null : avail[0];
    const fixed = st.survivors.find(x => x.id === researchGuyId && x.status !== 'dead');
    const s = (fixed && canAct(fixed)) ? fixed : st.survivors.filter(canAct).sort((a,b)=>b.research-a.research)[0];
    if (!proj) {
      // 主线完成 → 手动发起血清研制
      if (mainDone && !st.survivors.some(s=>s.task&&s.task.type==='serum') && !st.research.serum) {
        const owner = st.survivors.filter(canAct).sort((a,b)=>b.research-a.research).find(x=>x.research >= 20);
        if (owner) { select(owner, lab); game.startSerumResearch(); }
      }
      return;
    }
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
  function plantFarm() {
    // v1.3.2：驻扎不再产粮，农田必须派「种植手」（3 天一轮：首轮 12、自动轮 10）
    const farms = st.map.filter(c=>c.type==='occupied'&&c.building==='farm'&&!c.pendingRenovation);
    const pop = st.survivors.filter(s=>s.status!=='dead').length;
    const maxPlanters = Math.max(1, Math.min(farms.length, pop - 3));
    let planters = 0;
    for (const farm of farms) {
      if (planters >= maxPlanters) break;
      if (st.survivors.some(s=>s.task&&s.task.type==='plant'&&s.task.cellId===farm.id)) { planters++; continue; }
      const s = st.survivors.filter(canAct).sort((a,b)=>b.planting-a.planting)[0];
      if (s) { select(s, farm); game.plantMenu(); if (s.task && s.task.type==='plant') planters++; }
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
    buildPlanStep();
    claimForBuild();
    // 科研优先：先让固定研究员立项，再分人去搜刮/驻扎，避免研究点被摊薄
    researchStep();
    recruitStep();
    plantFarm();
    // v1.3：不长期驻守警局/不占人训练——4 人局要留 2 个清图/搜刮的人，否则拿不到建材
    // stationPolice();
    // 商人/制作默认关闭：接入后 bot 会抢科研人手，通关拉长到 160+ 天，基准长局仍按科研线跑
    if (st.day % 3 === 0 && st.merchant && st.food > 40) merchantStep();
    // trainStep(); // 科研每完成一项 +1，25 项足够到 20，不用占人训练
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
    // v1.3：单人打不动的稀有建筑，用剩余 2–3 人组队清（游戏里 Ctrl 多选）
    {
      const rest = st.survivors.filter(canAct);
      if (rest.length >= 2) {
        const mates = rest.slice(0,3);
        const teamAtk = (c) => chance(mates.reduce((n,x)=>n+((x.attack||0)+(st.tech.atk||0))*mm(),0), c.zombie);
        const hard = pickCell(c=>c.type!=='occupied' && isVisible(c) && !c.cleared && c.zombie>0 && teamAtk(c)>=65);
        if (hard) {
          st.selectedSurvivorIds = mates.map(x=>x.id);
          st.selectedSurvivorId = mates[0].id;
          st.selectedCellId = hard.id;
          game.attack();
        }
      }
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
      mat: st.mat, labCount: buildCount('lab'), hasRuin: !!freeRuin(), affordLab: affordable('lab'),
      canBuildLab: window.__test.canBuildType('lab'), hasWorker: !!bestWorker(),
    };
  }

  while (guard++ < 200) {
    if (st.gameOver) break;
    const mm = document.getElementById('modal-mask');
    if (mm && mm.style.display === 'flex') {
      const modal = document.getElementById('modal');
      const txt = modal.innerText || '';
      if (/结局 ·|游戏失败|失败：/.test(txt) && !/剧情|危机|进驻|随机|商队/.test(txt)) break;
      const x = modal.querySelector('.modal-x');
      if (x) x.click();
      else { const b = modal.querySelector('button'); if (b) b.click(); }
    }
    history.push(snapshot(st.day));
    doActions();
    game.nextDay();
  }
  return { history, over: st.gameOver, finalDay: st.day, finalTech: {
    atk: st.tech.atk, def: st.tech.def, scout: st.tech.scout, search: st.tech.search,
    tower: st.tech.tower, farmMult: st.tech.farmMult, warehouseMult: st.tech.warehouseMult,
    foodCap: st.foodCapBase + window.__test.buildingCount('warehouse') * 30 * st.tech.warehouseMult, matCap: window.__test.matCap(), done: Object.keys(st.tech.done).length
  } };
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

    console.log("开始自动试玩（最多 200 天）…");
    console.log(`SEED=${process.env.LONGRUN_SEED || 20261206}`);
    const res = await cdp.eval(BOT);

    const h = res.history;
    console.log("天 | 食物 | 心情 | 人口 | 伤 | 占领 | 攻城 | 科技 | 血清 | 建筑");
    h.filter(x => x.day % 10 === 0 || x.day === h.length || x.day === 1).forEach(x => {
      console.log(`${String(x.day).padStart(3)} | ${String(x.food).padStart(5)} | ${String(x.morale).padStart(4)} | ${String(x.pop).padStart(3)} | ${String(x.injured).padStart(2)} | ${String(x.occupied).padStart(4)} | ${String(x.siege).padStart(2)} | ${String(x.tech).padStart(4)} | ${String(x.serum).padStart(4)} | ${x.buildings}`);
    });

    const minFood = Math.min(...h.map(x => x.food));
    const maxPop = Math.max(...h.map(x => x.pop));
    if (process.env.LONGRUN_DEBUG) h.filter(x => x.day % 10 === 0).forEach(x => console.log(`DIAG D${x.day} mat=${x.mat} lab=${x.labCount} ruin=${x.hasRuin} afford=${x.affordLab} canBuild=${x.canBuildLab} worker=${x.hasWorker} tech=${x.tech} bld=${x.buildings}`));
    console.log(`\n最终：第 ${res.finalDay} 天，结局=${res.over ? (res.over.win ? "胜利：" + res.over.msg : "失败：" + res.over.msg) : "未结束"}`);
    console.log(`最终科技：${JSON.stringify(res.finalTech)}`);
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
