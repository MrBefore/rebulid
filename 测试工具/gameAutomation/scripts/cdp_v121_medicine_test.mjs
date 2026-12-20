// v1.2.1 药品使用自检：回血量、每日 1 次、满血不用、按钮状态
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.1";
const FILE = process.env.GAME_FILE || "game_v1.2.1.html";
const SERVE_PORT = 8012;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const PORT = 9344;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-med-"));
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

    const baseId = await cdp.eval(`(() => { const st = window.__test.state(); return st.map.find(c=>c.isBase).id; })()`);

    // s1: hpMax 20, hp 10
    const r1 = await cdp.eval(`(() => {
      const st = window.__test.state();
      st.med = 3;
      const s = st.survivors[0];
      s.hpMax = 20; s.hp = 10; s.lastMedDay = null; s.status = 'ok';
      st.selectedSurvivorId = s.id; st.selectedCellId = ${baseId};
      document.querySelector('.cell[data-cid="${baseId}"]').click();
      const btn = [...document.querySelectorAll('#selection-info button')].find(b=>b.innerText.includes('使用药品'));
      return { text: btn ? btn.innerText.trim() : null, disabled: btn ? btn.disabled : null, hpMax: s.hpMax };
    })()`);
    check("受伤时出现「使用药品（+8）」", r1 && /使用药品（\+8）/.test(r1.text || "") && r1.disabled === false, JSON.stringify(r1));

    const r2 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[0];
      [...document.querySelectorAll('#selection-info button')].find(b=>b.innerText.includes('使用药品')).click();
      return { hp: s.hp, med: st.med, lastMedDay: s.lastMedDay, day: st.day };
    })()`);
    check("用药后 HP 10→18、药品 3→2", r2 && r2.hp === 18 && r2.med === 2 && r2.lastMedDay === r2.day, JSON.stringify(r2));

    const r3 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[0];
      const before = { hp: s.hp, med: st.med };
      game.useMedicine();
      const btn = [...document.querySelectorAll('#selection-info button')].find(b=>b.innerText.includes('今日已用药'));
      return { before, after: { hp: s.hp, med: st.med }, buttonText: btn ? btn.innerText.trim() : null, disabled: btn ? btn.disabled : null };
    })()`);
    check("同一天第二次用药无效", r3 && r3.after.hp === r3.before.hp && r3.after.med === r3.before.med, JSON.stringify(r3));
    check("用过药后按钮显示「今日已用药」并置灰", r3 && r3.buttonText === "今日已用药" && r3.disabled === true, JSON.stringify(r3));

    // s2: hpMax 30, hp 10 → +12
    const r4 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[1];
      s.hpMax = 30; s.hp = 10; s.lastMedDay = null; s.status = 'ok';
      st.selectedSurvivorId = s.id; st.selectedCellId = ${baseId};
      document.querySelector('.cell[data-cid="${baseId}"]').click();
      const btn = [...document.querySelectorAll('#selection-info button')].find(b=>b.innerText.includes('使用药品'));
      const text = btn ? btn.innerText.trim() : null;
      if (btn) btn.click();
      return { text, hp: s.hp, med: st.med };
    })()`);
    check("hpMax 30 时回 12（10→22）", r4 && r4.hp === 22 && r4.med === 1 && /\+12/.test(r4.text || ""), JSON.stringify(r4));

    // 满血不显示使用按钮
    const r5 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[2];
      s.hp = s.hpMax; s.status = 'ok';
      st.selectedSurvivorId = s.id; st.selectedCellId = ${baseId};
      document.querySelector('.cell[data-cid="${baseId}"]').click();
      return { hasButton: [...document.querySelectorAll('#selection-info button')].some(b=>b.innerText.includes('使用药品')) };
    })()`);
    check("满血时不显示使用药品", r5 && r5.hasButton === false, JSON.stringify(r5));

    // 换天恢复可用
    const r6 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const s = st.survivors[0];
      game.nextDay();
      s.hp = 5; s.lastMedDay = st.day - 1; s.status = 'ok';
      st.med = 1;
      st.selectedSurvivorId = s.id; st.selectedCellId = ${baseId};
      document.querySelector('.cell[data-cid="${baseId}"]').click();
      const btn = [...document.querySelectorAll('#selection-info button')].find(b=>b.innerText.includes('使用药品'));
      const enabled = btn ? !btn.disabled : false;
      if (btn) btn.click();
      return { enabled, hp: s.hp, med: st.med, day: st.day };
    })()`);
    check("次日可再次用药", r6 && r6.enabled === true && r6.hp === 13 && r6.med === 0, JSON.stringify(r6));

    const passed = results.filter(r => r.ok).length;
    console.log(`\n=== v1.2.1 药品自检: ${passed}/${results.length} 通过 ===`);
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
