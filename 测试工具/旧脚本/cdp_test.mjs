// 使用 Chrome DevTools Protocol 做真实浏览器自动化测试（无需 chromedriver）
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const URL = "http://127.0.0.1:8000/game_v1.1.html";
const PORT = 9333;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-test-"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    await sleep(1200);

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
      "8×8 地图网格",
      mapInfo.mapExists && mapInfo.cellCount === 64,
      `格子数=${mapInfo.cellCount}, 列数=${mapInfo.cols}`
    );

    // 4. 下一天按钮
    const btnInfo = await cdp.eval(`(() => {
      const b = document.querySelector('#next-day-btn');
      return { exists: !!b, text: b?.innerText || '', visible: !!(b && b.offsetParent !== null) };
    })()`);
    check("进入下一天按钮", btnInfo.exists && btnInfo.visible, JSON.stringify(btnInfo));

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

    // 截图
    try {
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync("D:\\Work\\game_v1.1_screenshot.png", Buffer.from(shot.data, "base64"));
      console.log("截图已保存: D:\\Work\\game_v1.1_screenshot.png");
    } catch (e) {
      console.log("截图失败:", e.message);
    }

    // 汇总
    const passed = results.filter((r) => r.pass).length;
    console.log(`\n=== 结果: ${passed}/${results.length} 通过 ===`);
    fs.writeFileSync(
      "D:\\Work\\game_v1.1_test_result.json",
      JSON.stringify({ url: URL, results, jsErrors, failedRequests }, null, 2)
    );
    process.exitCode = passed === results.length ? 0 : 1;
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => {
  console.error("测试异常:", e);
  process.exit(2);
});
