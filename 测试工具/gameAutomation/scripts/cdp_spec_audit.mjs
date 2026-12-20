// 按《游戏设计文档》核对当前实现的关键数值（只读审计，不改游戏）
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2";
const DATA_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图\\数据";
const FILE = process.env.GAME_FILE || "game_v1.2.html";
const SERVE_PORT = 8003;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const PORT = 9336;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-audit-"));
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
    await sleep(2000);
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`);

    const snap = await cdp.eval(`(() => {
      const st = __test.state();
      const occ = st.map.filter(c => c.type === 'occupied');
      const zs = st.map.filter(c => c.type === 'zombie' && !c.isPoliceHQ).map(c => c.zombie);
      const skills = ['attack','defense','scout','search','leadership','planting','construction','research'];
      const allVals = [];
      st.survivors.forEach(s => skills.forEach(k => allVals.push(s[k])));
      return {
        day: st.day, food: st.food, foodCapBase: st.foodCapBase,
        mood: st.morale, population: st.survivors.length,
        // 期望日消耗 = Σ(贪食?2:1) + 受伤人数（与 nextDay 的 foodNeed 同口径，避免随机特性导致假偏差）
        foodNeed: st.survivors.filter(x => x.status !== "dead" && x.status !== "left")
          .reduce((n, s) => n + ((s.traits || []).some(t => t.id === "glutton") ? 2 : 1) + (s.hp < s.hpMax ? 1 : 0), 0),
        housingCap: 2 + occ.filter(c=>c.building==='housing').length*3,
        buildings: occ.map(c => c.building),
        hpMax: st.survivors.map(s => s.hpMax),
        skillMin: Math.min(...allVals), skillMax: Math.max(...allVals),
        skillsPlanting: st.survivors[0].planting,
        mapCount: st.map.length,
        zombieMin: Math.min(...zs), zombieMax: Math.max(...zs),
        siegeNextIn: st.siege.nextIn, siegeWave: st.siege.wave
      };
    })()`);

    // 把 (3,4) 设成农田（初始基地按 GDD 只有 住宿/仓库/酒吧）
    await cdp.eval(`(() => { const st=__test.state(); const c=st.map[4*9+3]; c.type='occupied'; c.building='farm'; c.cleared=true; c.scouted=true; st.foodCapBase=80; __test.game.closeModalAndStart(); return true; })()`);
    // 先测纯消耗（无驻扎），再测农田产出
    const food0 = await cdp.eval(`__test.state().food`);
    await cdp.eval(`(() => { const s=Math.random; Math.random=()=>0; document.querySelector('#next-day-btn').click(); Math.random=s; })()`);
    await sleep(250);
    const food1 = await cdp.eval(`__test.state().food`);

    // 新版农田：用「种植」操作，3 天后收获
    const planted = await cdp.eval(`(() => {
      const cards=[...document.querySelectorAll('.survivor-card')]; cards[0].click();
      document.querySelector('.cell[data-cid="39"]').click();
      const b=[...document.querySelectorAll('#selection-info button')].find(x=>x.innerText.trim()==='种植');
      if(b) b.click();
      return !!b;
    })()`);
    for (let i = 0; i < 3; i++) {
      await cdp.eval(`(() => { const s=Math.random; Math.random=()=>0; document.querySelector('#next-day-btn').click(); Math.random=s; })()`);
      await sleep(200);
    }
    const harvestLog = await cdp.eval(`document.getElementById('log').innerText`);
    const harvestMatch = harvestLog.match(/完成种植，收获\s*(\d+)\s*食物/);
    const harvest = harvestMatch ? Number(harvestMatch[1]) : NaN;

    const plant = snap.skillsPlanting ?? 1;
    const spec = [
      { key: "人口", actual: `${snap.population}`, expect: "4", dev: snap.population !== 4, sev: "中" },
      { key: "初始食物/上限", actual: `${snap.food} / ${snap.foodCapBase + 30}`, expect: "30 / 50（新手模拟后 +10）", dev: !(snap.food === 30 && snap.foodCapBase + 30 === 50), sev: "高" },
      { key: "初始心情", actual: `${snap.mood}`, expect: "58（v1.3 落 ×1.00 区）", dev: snap.mood !== 58, sev: "低" },
      { key: "住宿容量", actual: `${snap.housingCap}`, expect: "5（按用户要求放宽：每座+3）", dev: snap.housingCap !== 5, sev: "中" },
      { key: "初始建筑", actual: snap.buildings.map(b => b === "housing" ? "shelter" : b).join(","), expect: "shelter,warehouse,watchtower（v1.3 酒吧移出）", dev: snap.buildings.map(b => b === "housing" ? "shelter" : b).sort().join(",") !== "shelter,warehouse,watchtower", sev: "高" },
      { key: "初始 HP", actual: `${snap.hpMax.join("/")}`, expect: "20-30", dev: snap.hpMax.some(v => v < 20 || v > 30), sev: "高" },
      { key: "初始技能区间", actual: `${snap.skillMin}-${snap.skillMax}`, expect: "1-5", dev: snap.skillMin < 1 || snap.skillMax > 5, sev: "中" },
      { key: "地图格数", actual: `${snap.mapCount}`, expect: "81（用户改 9×9）", dev: snap.mapCount !== 81, sev: "信息" },
      { key: "野外僵尸战力", actual: `${snap.zombieMin}-${snap.zombieMax}`, expect: "1-8（v1.3 野外建筑稀有度 ×0.9~×1.4）", dev: snap.zombieMin < 1 || snap.zombieMax > 8, sev: "高" },
      { key: "首波攻城倒计时", actual: `${snap.siegeNextIn}天`, expect: "5-8天", dev: snap.siegeNextIn < 5 || snap.siegeNextIn > 8, sev: "中" },
      { key: "日食物消耗", actual: `${food1 - food0}`, expect: `-${snap.foodNeed}（Σ贪食2/受伤+1）`, dev: food1 - food0 !== -snap.foodNeed, sev: "低" },
      { key: "农田种植收获(种植"+plant+")", actual: `${planted ? harvest : "未发起"}`, expect: `${Math.round(10 * (1 + (plant - 1) * 0.1))}（10×(1+(种植-1)×0.1)，新版种植3天）`, dev: !(planted && harvest === Math.round(10 * (1 + (plant - 1) * 0.1))), sev: "中" },
    ];

    console.log("=== 数值审计（对照 GDD） ===");
    for (const s of spec) {
      console.log(`${s.dev ? "偏差" : "一致"}  ${s.key}: 实测 ${s.actual} / 规范 ${s.expect}  [${s.sev}]`);
    }
    const devs = spec.filter(s => s.dev && s.sev !== "信息");
    console.log(`\n合计：${devs.length} 项偏差（高 ${devs.filter(d=>d.sev==="高").length} / 中 ${devs.filter(d=>d.sev==="中").length} / 低 ${devs.filter(d=>d.sev==="低").length}）`);
    fs.writeFileSync(DATA_DIR + "\\game_v1.1_spec_audit.json", JSON.stringify({ snap, spec }, null, 2));
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error("审计异常:", e); process.exit(2); });
