// v1.2.1 制作/制药 与 建筑图标 自检
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.1";
const FILE = process.env.GAME_FILE || "game_v1.2.1.html";
const SERVE_PORT = 8011;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const PORT = 9343;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-craft-"));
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

    // 造两栋建筑：警察局、医院
    const setup = await cdp.eval(`(() => {
      const st = window.__test.state();
      const free = st.map.filter(c => !c.isBase && c.type !== 'occupied').slice(0, 2);
      const police = free[0], hospital = free[1];
      police.type = 'occupied'; police.building = 'police'; police.scouted = true; police.cleared = true;
      hospital.type = 'occupied'; hospital.building = 'hospital'; hospital.scouted = true; hospital.cleared = true;
      return { policeId: police.id, hospitalId: hospital.id };
    })()`);

    // 警察局制作子弹
    const r1 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const police = st.map[${setup.policeId}];
      const s = st.survivors.find(x => x.status !== 'dead' && !x.actedToday && !x.task);
      st.selectedSurvivorId = s.id; st.selectedCellId = police.id;
      game.craftMenu();
      return { task: s.task ? { type: s.task.type, item: s.task.item, daysLeft: s.task.daysLeft } : null, sid: s.id };
    })()`);
    check("警局出现制作子弹任务", r1 && r1.task && r1.task.type === "craft" && r1.task.item === "ammo" && r1.task.daysLeft === 2, JSON.stringify(r1));

    const meta = await cdp.eval(`document.querySelector('.cell[data-cid="${setup.policeId}"] .meta').innerText`);
    check("地图格显示制作进度", /制作\s*2\/2\s*天/.test(meta), meta);

    await cdp.eval(`game.nextDay()`);
    await cdp.eval(`game.nextDay()`);
    const r2 = await cdp.eval(`(() => { const st = window.__test.state(); const s = st.survivors.find(x=>x.id==='${r1.sid}'); return { ammo: st.ammo, task: s.task }; })()`);
    check("2 天后获得 1 子弹", r2 && r2.ammo === 1 && r2.task === null, JSON.stringify(r2));

    // 医院制药
    const r3 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const hospital = st.map[${setup.hospitalId}];
      const s = st.survivors.find(x => x.status !== 'dead' && !x.actedToday && !x.task);
      st.selectedSurvivorId = s.id; st.selectedCellId = hospital.id;
      game.craftMenu();
      return { task: s.task ? { type: s.task.type, item: s.task.item } : null, sid: s.id };
    })()`);
    check("医院出现制药任务", r3 && r3.task && r3.task.type === "craft" && r3.task.item === "med", JSON.stringify(r3));
    await cdp.eval(`game.nextDay()`);
    await cdp.eval(`game.nextDay()`);
    const r4 = await cdp.eval(`(() => { const st = window.__test.state(); return { med: st.med }; })()`);
    check("2 天后获得 1 药品", r4 && r4.med === 1, JSON.stringify(r4));

    // 上限：满仓不能开始制作
    const r5 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const cap = 5 + st.map.filter(c => c.type === 'occupied' && c.building === 'police').length * 20;
      st.ammo = cap;
      const police = st.map[${setup.policeId}];
      const s = st.survivors.find(x => x.status !== 'dead' && !x.actedToday && !x.task);
      st.selectedSurvivorId = s.id; st.selectedCellId = police.id;
      game.craftMenu();
      return { task: !!s.task, cap };
    })()`);
    check("弹药满仓时不能制作", r5 && r5.task === false, JSON.stringify(r5));

    // 取消制作
    const r6 = await cdp.eval(`(() => {
      const st = window.__test.state();
      st.ammo = 0;
      const police = st.map[${setup.policeId}];
      const s = st.survivors.find(x => x.status !== 'dead' && !x.actedToday && !x.task);
      st.selectedSurvivorId = s.id; st.selectedCellId = police.id;
      game.craftMenu();
      const started = !!s.task;
      game.cancelCraft();
      return { started, after: s.task };
    })()`);
    check("取消制作能释放幸存者", r6 && r6.started === true && r6.after === null, JSON.stringify(r6));

    // 建筑图标
    const icons = await cdp.eval(`(() => {
      const pick = id => document.querySelector('.cell[data-cid="'+id+'"] .icon').innerText.trim();
      const st = window.__test.state();
      const base = st.map.filter(c => c.isBase).map(c => ({ b: c.building, icon: pick(c.id) }));
      return { police: pick(${setup.policeId}), hospital: pick(${setup.hospitalId}), base };
    })()`);
    check("警察局图标 🚓", icons.police === "🚓", icons.police);
    check("医院图标 🏥", icons.hospital === "🏥", icons.hospital);
    const baseIcons = (icons.base || []).map(x => x.icon);
    check("基地建筑图标各不相同", new Set(baseIcons).size === baseIcons.length && baseIcons.includes("🏠") && baseIcons.includes("📦") && (baseIcons.includes("🍺") || baseIcons.includes("🗼")), JSON.stringify(baseIcons));

    const passed = results.filter(r => r.ok).length;
    console.log(`\n=== v1.2.1 制作/图标自检: ${passed}/${results.length} 通过 ===`);
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
