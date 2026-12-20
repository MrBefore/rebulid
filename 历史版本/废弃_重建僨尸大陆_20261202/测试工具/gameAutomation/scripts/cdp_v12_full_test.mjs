// v1.2 装备系统完整 CDP 测试 + 基础游玩流程
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = "D:\\Work\\重建僨尸大陆\\v1.1";
const FILE = "game_v1.2.html";
const SERVE_PORT = 8002;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}`;
const PORT = 9335;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-v12-full-"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split("?")[0]);
    const file = path.join(GAME_DIR, rel === "/" ? FILE : rel);
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end("not found"); return; }
      const ext = path.extname(file);
      const type = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" }[ext] || "application/octet-stream";
      res.writeHead(200, { "Content-Type": type });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(SERVE_PORT, "127.0.0.1", () => resolve(server)));
}

async function getJson(url) {
  const res = await fetch(url);
  return res.json();
}

function startChrome() {
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--no-first-run",
    "--no-default-browser-check",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDataDir}`,
    "--window-size=1600,1000",
    "about:blank",
  ];
  const proc = spawn(CHROME, args, { stdio: "ignore", detached: false });
  return proc;
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(expression) {
    const r = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) {
      throw new Error("页面 JS 异常: " + JSON.stringify(r.exceptionDetails));
    }
    return r.result.value;
  }
}

async function main() {
  const server = await startServer();
  const chrome = startChrome();
  let ws;
  try {
    let targets = null;
    for (let i = 0; i < 40; i++) {
      try {
        targets = await getJson(`http://127.0.0.1:${PORT}/json`);
        if (targets && targets.length) break;
      } catch {}
      await sleep(250);
    }
    if (!targets) throw new Error("Chrome 调试端口未就绪");

    const page = targets.find((t) => t.type === "page") || targets[0];
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener("open", res);
      ws.addEventListener("error", rej);
    });

    const cdp = new CDP(ws);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");

    const jsErrors = [];
    const origPush = cdp.events.push.bind(cdp.events);
    cdp.events.push = (e) => {
      if (e.method === "Runtime.exceptionThrown") {
        jsErrors.push(e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
      }
      if (e.method === "Runtime.consoleAPICalled" && e.params.type === "error") {
        jsErrors.push("[console.error] " + e.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
      }
      return origPush(e);
    };

    await cdp.send("Page.navigate", { url: URL });
    
    // 等待游戏 state 加载完成（轮询）
    for (let i = 0; i < 40; i++) {
      try {
        const hasState = await cdp.eval(`typeof window.state !== 'undefined'`);
        if (hasState) break;
      } catch {}
      await sleep(250);
    }
    await sleep(500);

    // 跳过剧情和引导
    await cdp.eval(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.includes('开始游戏')); if(b) b.click(); })()`);
    await sleep(500);
    await cdp.eval(`(() => { if (typeof onboardSkip === 'function') onboardSkip(); })()`);
    await sleep(300);