// v1.2.1 UI 弹窗可关闭性自检：物品栏/改建/改造/研究等模态框必须有可见关闭入口
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.1";
const FILE = process.env.GAME_FILE || "game_v1.2.1.html";
const SERVE_PORT = 8010;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const PORT = 9342;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-ui-"));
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

    const maskShown = () => cdp.eval(`getComputedStyle(document.getElementById('modal-mask')).display !== 'none'`);
    const closeVisible = () => cdp.eval(`(() => { const b=document.querySelector('#modal .modal-x'); if(!b) return false; const r=b.getBoundingClientRect(); return r.width>0 && r.height>0; })()`);
    const clickClose = () => cdp.eval(`(() => { const b=document.querySelector('#modal .modal-x'); if(!b) return 'missing'; b.click(); return 'clicked'; })()`);

    // 1. 物品栏
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.innerText.trim()==='物品栏'); if(!b) return 'missing'; b.click(); return 'clicked'; })()`);
    await sleep(250);
    check("物品栏能打开", await maskShown());
    check("物品栏有关闭按钮", await closeVisible());
    await clickClose();
    await sleep(200);
    check("物品栏能关闭", !(await maskShown()));

    // 2. 改建菜单（构造一块荒地）
    await cdp.eval(`(() => {
      const st = window.__test.state();
      const cell = st.map.find(c => !c.isBase && c.type !== 'occupied');
      cell.type = 'occupied'; cell.building = 'ruin'; cell.scouted = true; cell.cleared = true;
      const s = st.survivors.find(x => x.status !== 'dead');
      st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
      game.openBuildMenu();
      return true;
    })()`);
    await sleep(250);
    check("改建菜单能打开", await maskShown());
    check("改建菜单有关闭按钮", await closeVisible());
    await clickClose();
    await sleep(200);
    check("改建菜单能关闭", !(await maskShown()));

    // 3. 改造菜单
    await cdp.eval(`game.openRebuildMenu()`);
    await sleep(250);
    check("改造菜单有关闭按钮", await closeVisible());
    await clickClose();
    await sleep(200);
    check("改造菜单能关闭", !(await maskShown()));

    // 4. 研究菜单（构造研究所）
    await cdp.eval(`(() => {
      const st = window.__test.state();
      const cells = st.map.filter(c => c.type === 'occupied' && c.building !== 'ruin');
      const cell = cells[0];
      cell.building = 'lab';
      const s = st.survivors.find(x => x.status !== 'dead');
      st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
      game.openResearchMenu();
      return true;
    })()`);
    await sleep(250);
    check("研究菜单有关闭按钮", await closeVisible());
    await clickClose();
    await sleep(200);
    check("研究菜单能关闭", !(await maskShown()));

    // 5. 剧情/指引
    await cdp.eval(`game.openTutorial()`);
    await sleep(300);
    const tutorialMask = await maskShown();
    check("剧情/指引能打开", tutorialMask);
    // 剧情弹窗可能自带关闭按钮，按文字找
    const tutorialClosed = await cdp.eval(`(() => {
      const all=[...document.querySelectorAll('#modal button, .modal-x')];
      const b=all.find(x=>/关闭|知道了|开始游戏|返回/.test(x.innerText)) || document.querySelector('#modal .modal-x');
      if(!b) return 'missing';
      b.click(); return 'clicked';
    })()`);
    await sleep(250);
    check("剧情/指引能关闭", tutorialClosed !== 'missing' && !(await maskShown()), `btn=${tutorialClosed}`);

    const passed = results.filter(r => r.ok).length;
    console.log(`\n=== UI 弹窗自检: ${passed}/${results.length} 通过 ===`);
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
