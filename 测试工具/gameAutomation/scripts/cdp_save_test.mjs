// 存档功能自检：保存 / 自动保存 / 刷新后继续 / 导出入口
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2";
const FILE = process.env.GAME_FILE || "game_v1.2.html";
const SERVE_PORT = 8006;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}`;
const PORT = 9339;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-save-"));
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
    await sleep(300);
    await cdp.eval(`(() => { if (typeof onboardSkip === 'function') onboardSkip(); return true; })()`);
    await sleep(200);

    // 推进到第 2 天，触发自动保存
    await cdp.eval(`document.querySelector('#next-day-btn').click()`);
    await sleep(800);
    let save = await cdp.eval(`(() => { const raw = localStorage.getItem('rebuild_zombie_land_v11'); if(!raw) return null; const d=JSON.parse(raw); return { day: d.state.day, hasState: !!d.state, ts: d.ts }; })()`);
    check("换天后自动保存", !!save && save.day === 2, JSON.stringify(save));

    // 手动保存按钮
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('.save-bar button')].find(x=>x.innerText.trim()==='保存'); b.click(); return true; })()`);
    await sleep(200);
    const savedLog = await cdp.eval(`document.getElementById('log').innerText`);
    check("手动保存写入日志", /已保存/.test(savedLog), savedLog.slice(0, 60).replace(/\n/g, " | "));

    // 刷新页面 -> 出现继续存档
    await cdp.send("Page.navigate", { url: URL });
    await sleep(1200);
    const promptText = await cdp.eval(`document.getElementById('modal-mask').style.display === 'flex' ? document.getElementById('modal').innerText : ''`);
    check("刷新后询问继续存档", /继续上次存档/.test(promptText) && /第 2 天/.test(promptText), promptText.replace(/\n/g, " | ").slice(0, 80));

    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('继续存档')); b.click(); return true; })()`);
    await sleep(400);
    const dayAfterLoad = await cdp.eval(`(document.querySelector('#status-bar').innerText.match(/第\\s*(\\d+)\\s*天/)||[])[1]`);
    const onboardGone = await cdp.eval(`!document.getElementById('onboard-tip') && !document.getElementById('onboard-spot')`);
    const saveInfo = await cdp.eval(`document.getElementById('save-info').innerText`);
    check("读取后回到第2天", dayAfterLoad === "2", `day=${dayAfterLoad}`);
    check("读取后不再弹新手指引", onboardGone === true, `onboardGone=${onboardGone}`);
    check("顶部显示存档信息", /第 2 天/.test(saveInfo), saveInfo);

    // 导出入口存在（不真正下载）
    const exportOk = await cdp.eval(`/exportSave/.test(game.exportSave.toString())`);
    check("导出功能可调用", exportOk === true, "exportSave exists");

    const passed = results.filter(r => r.ok).length;
    console.log(`\n=== 存档自检: ${passed}/${results.length} 通过 ===`);
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error("自检异常:", e); process.exit(2); });
