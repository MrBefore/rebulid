// v1.2.1 装备加成在人员卡片上的显示自检
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.1";
const FILE = process.env.GAME_FILE || "game_v1.2.1.html";
const SERVE_PORT = 8014;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const PORT = 9346;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-statdisp-"));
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

    const setup = await cdp.eval(`(() => {
      const st = window.__test.state();
      st.morale = 50;
      const s = st.survivors[0];
      s.traits = [];
      return { sid: s.id, atk: s.attack, def: s.defense, scout: s.scout };
    })()`);

    // 装备武器 +3
    const r1 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[0];
      s.equipment.weapon = { type:'weapon', rarity:'common', stats:{ attack:3 }, id:'eq_test_w', equippedBy:s.id };
      document.querySelector('.survivor-card[data-sid="${setup.sid}"]').click();
      const card = document.querySelector('.survivor-card[data-sid="${setup.sid}"]');
      const badge = card.querySelector('.stat-bonus');
      const firstStat = card.querySelector('.stat-grid span');
      return { atk: s.attack, total: __test.effectiveStat(s,'attack'), text: card.innerText, badge: badge ? badge.innerText.trim() : null, title: firstStat ? firstStat.getAttribute('title') : null };
    })()`);
    const expectAtk = setup.atk + 3;
    check("卡片攻击显示为加成后数值", r1 && new RegExp(`攻\\s*${expectAtk}`).test(r1.text), JSON.stringify({ atk: r1.atk, expect: expectAtk }));
    check("攻击旁显示「装3」来源标识", r1 && r1.badge === "装3", JSON.stringify(r1.badge));
    check("属性悬停 title 给出拆分", r1 && /基础\s*\d+\s*\+\s*科技\s*\d+\s*\+\s*装备\s*3\s*=\s*5/.test(r1.title || ""), JSON.stringify(r1.title));
    check("卡片有「装备加成已计入」说明", r1 && /装备加成已计入上方数值：攻击 \+3/.test(r1.text), "");
    check("实际生效值同步 +3", r1 && r1.total === expectAtk, JSON.stringify(r1.total));

    // 卸下武器 -> 标识消失
    const r2 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[0];
      s.equipment.weapon = null;
      document.querySelector('.survivor-card[data-sid="${setup.sid}"]').click();
      const card = document.querySelector('.survivor-card[data-sid="${setup.sid}"]');
      return { badges: card.querySelectorAll('.stat-bonus').length, text: card.innerText };
    })()`);
    check("卸下后攻击标识消失", r2 && r2.badges === 0 && new RegExp(`攻\\s*${setup.atk}\\b`).test(r2.text), JSON.stringify(r2.badges));

    // 防具 +4
    const r3 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[0];
      s.equipment.armor = { type:'armor', rarity:'high', stats:{ defense:4 }, id:'eq_test_a', equippedBy:s.id };
      document.querySelector('.survivor-card[data-sid="${setup.sid}"]').click();
      const card = document.querySelector('.survivor-card[data-sid="${setup.sid}"]');
      const all = [...card.querySelectorAll('.stat-bonus')].map(x=>x.innerText.trim());
      return { all, total: __test.effectiveStat(s,'defense') };
    })()`);
    check("防具 +4 显示标识", r3 && r3.all.includes("装4") && r3.total === setup.def + 4, JSON.stringify(r3));

    // 其他 +2 侦察
    const r4 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[0];
      s.equipment.armor = null;
      s.equipment.other = { type:'other', rarity:'common', stats:{ scout:2 }, id:'eq_test_o', equippedBy:s.id };
      document.querySelector('.survivor-card[data-sid="${setup.sid}"]').click();
      const card = document.querySelector('.survivor-card[data-sid="${setup.sid}"]');
      const all = [...card.querySelectorAll('.stat-bonus')].map(x=>x.innerText.trim());
      return { all, total: __test.effectiveStat(s,'scout') };
    })()`);
    check("其他装备 +2 侦察显示标识", r4 && r4.all.includes("装2") && r4.total === setup.scout + 2, JSON.stringify(r4));

    // 装备槽显示属性文字
    const r5 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[0];
      s.equipment.weapon = { type:'weapon', rarity:'common', stats:{ attack:3 }, id:'eq_test_w2', equippedBy:s.id };
      s.equipment.other = null;
      document.querySelector('.survivor-card[data-sid="${setup.sid}"]').click();
      const card = document.querySelector('.survivor-card[data-sid="${setup.sid}"]');
      return { text: card.innerText };
    })()`);
    check("装备槽显示「攻击 +3」", r5 && /攻击\s*\+3/.test(r5.text), "");

    const passed = results.filter(r => r.ok).length;
    console.log(`\n=== v1.2.1 装备显示自检: ${passed}/${results.length} 通过 ===`);
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
