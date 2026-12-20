// CDP 测试共享底座：起静态服务器 + headless Chrome + 连接 + 常用操作
// 新测试脚本只需 import { openGame, createChecker, sleep }，不再重复 60 行样板。
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

export const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
export const DEFAULT_DIR = "D:\\Work\\重建僵尸大陆\\v1.2.1";
export const DEFAULT_FILE = "game_v1.2.1.html";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class CDP {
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

export async function openGame(opts = {}) {
  const gameDir = opts.dir || process.env.GAME_DIR || DEFAULT_DIR;
  const gameFile = opts.file || process.env.GAME_FILE || DEFAULT_FILE;
  const servePort = opts.servePort ?? 8100;
  const debugPort = opts.debugPort ?? 9400;
  const query = opts.query ?? "?test=1";
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-harness-"));

  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split("?")[0]);
    const file = path.join(gameDir, rel === "/" ? gameFile : rel);
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end("not found"); return; }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(data);
    });
  });
  await new Promise((r) => server.listen(servePort, "127.0.0.1", r));

  const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run",
    `--remote-debugging-port=${debugPort}`, `--user-data-dir=${userDataDir}`, "--window-size=1600,1000", "about:blank"],
    { stdio: "ignore" });

  const cleanup = () => {
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  };

  try {
    let targets = null;
    for (let i = 0; i < 40; i++) {
      try { const r = await fetch(`http://127.0.0.1:${debugPort}/json`); targets = await r.json(); if (targets?.length) break; } catch {}
      await sleep(250);
    }
    if (!targets) throw new Error("Chrome 调试端口未就绪");
    const page = targets.find((t) => t.type === "page") || targets[0];
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
    const cdp = new CDP(ws);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    const url = `http://127.0.0.1:${servePort}/${gameFile}${query}`;
    await cdp.send("Page.navigate", { url });
    await sleep(opts.wait ?? 1600);

    return {
      cdp, url,
      eval: (expr) => cdp.eval(expr),
      async clickStart() {
        // v1.3.1 刀5：开篇改成三幕，「开始游戏」在第三幕。自动点「继续」翻页后再点开始。
        for (let i = 0; i < 3; i++) {
          const r = await cdp.eval(`(() => {
            const btns = [...document.querySelectorAll('#modal button')];
            const start = btns.find(x => x.innerText.includes('开始游戏'));
            if (start) { start.click(); return 'start'; }
            const next = btns.find(x => x.innerText.includes('继续'));
            if (next) { next.click(); return 'next'; }
            return '';
          })()`);
          if (r === 'start') return true;
          if (r === '') return false;
          await sleep(140);
        }
        return false;
      },
      async reload(wait = 1100) {
        await cdp.send("Page.navigate", { url });
        await sleep(wait);
      },
      async close() {
        try { ws.close(); } catch {}
        cleanup();
      }
    };
  } catch (e) {
    cleanup();
    throw e;
  }
}

export function createChecker() {
  const results = [];
  const check = (name, ok, detail = "") => {
    results.push({ name, ok });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  ${detail}` : ""}`);
  };
  const summary = (label) => {
    const passed = results.filter((r) => r.ok).length;
    console.log(`\n=== ${label}: ${passed}/${results.length} 通过 ===`);
    return passed === results.length;
  };
  return { results, check, summary };
}
