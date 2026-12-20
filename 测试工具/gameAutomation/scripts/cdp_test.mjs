// 使用 Chrome DevTools Protocol 做真实浏览器自动化测试（无需 chromedriver）
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2";
const SHOT_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图\\截图";
const DATA_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图\\数据";
const FILE = process.env.GAME_FILE || "game_v1.2.html";
const SERVE_PORT = 8000;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}`;
const PORT = 9333;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-test-"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 内置静态服务，测试不依赖外部进程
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
    });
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
    // 等 Chrome 起来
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
    await cdp.send("Log.enable");
    await cdp.send("Network.enable");

    // 收集页面异常 / console error / 失败请求
    const jsErrors = [];
    const failedRequests = [];
    const origPush = cdp.events.push.bind(cdp.events);
    cdp.events.push = (e) => {
      if (e.method === "Runtime.exceptionThrown") {
        jsErrors.push(
          e.params.exceptionDetails.exception?.description ||
            e.params.exceptionDetails.text
        );
      }
      if (e.method === "Log.entryAdded" && e.params.entry.level === "error") {
        jsErrors.push("[console.error] " + e.params.entry.text);
      }
      if (e.method === "Runtime.consoleAPICalled" && e.params.type === "error") {
        jsErrors.push(
          "[console.error] " +
            e.params.args.map((a) => a.value ?? a.description ?? "").join(" ")
        );
      }
      if (e.method === "Network.responseReceived" && e.params.response.status >= 400) {
        failedRequests.push(`${e.params.response.status} ${e.params.response.url}`);
      }
      return origPush(e);
    };

    // 导航
    await cdp.send("Page.navigate", { url: URL });
    await sleep(2000); // 等游戏初始化

    // v1.1 启动时会先弹出剧情弹窗，主界面不渲染 —— 先点“开始游戏”
    const storyInfo = await cdp.eval(`(() => {
      const modal = document.querySelector('.modal, #modal, .overlay');
      const btns = [...document.querySelectorAll('button')].map(b => b.innerText.trim());
      const startBtn = [...document.querySelectorAll('button')].find(b => b.innerText.includes('开始游戏'));
      if (startBtn) { startBtn.click(); return { clicked: true, btns }; }
      return { clicked: false, btns, modalHtml: (document.body.innerHTML.slice(0,200)) };
    })()`);
    console.log("剧情弹窗:", JSON.stringify(storyInfo));
    await sleep(800);
    // 跳过新手引导，避免高亮遮罩影响截图与元素检查
    await cdp.eval(`(() => { if (typeof onboardSkip === 'function') { onboardSkip(); return true; } return false; })()`);
    await sleep(300);

    const results = [];
    const check = (name, cond, detail) => {
      results.push({ name, pass: !!cond, detail });
      console.log(`${cond ? "PASS" : "FAIL"}  ${name}  ${detail ?? ""}`);
    };

    // 1. 顶部状态栏
    const statusText = await cdp.eval(
      `document.querySelector('#status-bar')?.innerText || ''`
    );
    check(
      "顶部状态栏显示",
      statusText.includes("第") && statusText.includes("天"),
      JSON.stringify(statusText.slice(0, 200))
    );

    // 2. 幸存者列表
    const survivorInfo = await cdp.eval(`(() => {
      const list = document.querySelector('#survivor-list');
      const cards = list ? list.querySelectorAll('.survivor-card') : [];
      return {
        listExists: !!list,
        listVisible: !!(list && list.offsetParent !== null),
        cardCount: cards.length,
        firstCardText: cards[0] ? cards[0].innerText.slice(0, 300) : ''
      };
    })()`);
    check(
      "左侧幸存者列表",
      survivorInfo.listExists && survivorInfo.cardCount >= 3,
      `卡片数=${survivorInfo.cardCount}`
    );
    if (survivorInfo.firstCardText) {
      console.log("  首个幸存者卡片:\n---\n" + survivorInfo.firstCardText + "\n---");
    }

    // 3. 8x8 地图
    const mapInfo = await cdp.eval(`(() => {
      const map = document.querySelector('#map');
      const cells = map ? map.querySelectorAll('.cell') : [];
      const cols = map ? getComputedStyle(map).gridTemplateColumns.split(' ').length : 0;
      return { mapExists: !!map, cellCount: cells.length, cols, firstCell: cells[0]?.innerText || '' };
    })()`);
    check(
      "9×9 地图网格",
      mapInfo.mapExists && mapInfo.cellCount === 81,
      `格子数=${mapInfo.cellCount}, 列数=${mapInfo.cols}`
    );

    // 3b. 迷雾三级可见度 + 不可见格不可选
    const fogInfo = await cdp.eval(`(() => {
      const cells = [...document.querySelectorAll('#map .cell')];
      const clear = cells.filter(c => c.classList.contains('clear')).length;
      const blurred = cells.filter(c => c.classList.contains('blurred')).length;
      const hidden = cells.filter(c => c.classList.contains('hidden')).length;
      const before = document.querySelector('#selection-info').innerText;
      const hiddenEl = cells.find(c => c.classList.contains('hidden'));
      if (hiddenEl) hiddenEl.click();
      const after = document.querySelector('#selection-info').innerText;
      const logText = document.querySelector('#log').innerText;
      return { clear, blurred, hidden, total: cells.length, before, after, blocked: before === after && /看不清/.test(logText) };
    })()`);
    check(
      "迷雾三级：清晰/模糊/不可见",
      fogInfo.clear > 0 && fogInfo.blurred > 0 && fogInfo.hidden > 0 && fogInfo.clear + fogInfo.blurred + fogInfo.hidden === 81 && fogInfo.blocked,
      JSON.stringify({ clear: fogInfo.clear, blurred: fogInfo.blurred, hidden: fogInfo.hidden, blocked: fogInfo.blocked })
    );

    // 4. 下一天按钮
    const btnInfo = await cdp.eval(`(() => {
      const b = document.querySelector('#next-day-btn');
      return { exists: !!b, text: b?.innerText || '', visible: !!(b && b.offsetParent !== null) };
    })()`);
    check("进入下一天按钮", btnInfo.exists && btnInfo.visible, JSON.stringify(btnInfo));

    // 4b. 日志分栏（全部/战斗/其他）
    const logTabs = await cdp.eval(`(() => {
      const tabs = [...document.querySelectorAll('.log-tab')].map(b => b.innerText.trim());
      document.querySelector('.log-tab[data-tab="combat"]').click();
      const activeCombat = document.querySelector('.log-tab[data-tab="combat"]').classList.contains('active');
      const combatEntries = document.querySelectorAll('#log .log-entry').length;
      document.querySelector('.log-tab[data-tab="other"]').click();
      const otherEntries = document.querySelectorAll('#log .log-entry').length;
      document.querySelector('.log-tab[data-tab="all"]').click();
      const allEntries = document.querySelectorAll('#log .log-entry').length;
      return { tabs, activeCombat, combatEntries, otherEntries, allEntries };
    })()`);
    check(
      "日志分栏：全部/战斗/其他",
      logTabs.tabs.length === 3 && logTabs.activeCombat && logTabs.allEntries >= logTabs.combatEntries && logTabs.allEntries >= logTabs.otherEntries,
      JSON.stringify(logTabs)
    );

    // 5. 点击下一天 -> 天数 +1
    const dayBefore = await cdp.eval(
      `(document.querySelector('#status-bar')?.innerText.match(/第\\s*(\\d+)\\s*天/) || [])[1] || ''`
    );
    await cdp.eval(`document.querySelector('#next-day-btn').click(); true`);
    await sleep(1200);
    const dayAfter = await cdp.eval(
      `(document.querySelector('#status-bar')?.innerText.match(/第\\s*(\\d+)\\s*天/) || [])[1] || ''`
    );
    check(
      "点击下一天后天数递增",
      Number(dayAfter) === Number(dayBefore) + 1,
      `${dayBefore} -> ${dayAfter}`
    );

    // 6. 页面 JS 异常（favicon 404 不算）
    const realFailed = failedRequests.filter((u) => !/favicon\.ico/i.test(u));
    const realJsErrors = jsErrors.filter(
      (e) =>
        !(
          /Failed to load resource.*404/i.test(e) &&
          realFailed.length === 0
        )
    );
    check(
      "无未捕获 JS 异常 / 资源加载失败",
      realJsErrors.length === 0 && realFailed.length === 0,
      realJsErrors.concat(realFailed).slice(0, 5).join(" | ")
    );

    // 截图（先驻扎一人到酒吧，展示地图上的人物标记；再关掉自动弹出的指引）
    try {
      await cdp.eval(`(() => {
        document.querySelector('.survivor-card').click();
        document.querySelector('.cell[data-cid="41"]').click();
        const b = [...document.querySelectorAll('#selection-info button')].find(x => x.innerText.trim() === '驻守酒吧');
        if (b) b.click();
        return !!b;
      })()`);
      await sleep(200);
      await cdp.eval(`(() => { if (document.getElementById('modal-mask').style.display === 'flex') game.closeModal(); return true; })()`);
      await sleep(200);
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(SHOT_DIR + "\\game_v1.1_screenshot.png", Buffer.from(shot.data, "base64"));
      console.log("截图已保存: " + SHOT_DIR + "\\game_v1.1_screenshot.png");
    } catch (e) {
      console.log("截图失败:", e.message);
    }

    // 汇总
    const passed = results.filter((r) => r.pass).length;
    console.log(`\n=== 结果: ${passed}/${results.length} 通过 ===`);
    fs.writeFileSync(
      DATA_DIR + "\\game_v1.1_test_result.json",
      JSON.stringify({ url: URL, results, jsErrors, failedRequests }, null, 2)
    );
    process.exitCode = passed === results.length ? 0 : 1;
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => {
  console.error("测试异常:", e);
  process.exit(2);
});
