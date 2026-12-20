// 新手引导（12 步）自检：模拟真实操作
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2";
const SHOT_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图\\截图";
const FILE = process.env.GAME_FILE || "game_v1.2.html";
const SERVE_PORT = 8005;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}`;
const PORT = 9338;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-onboard-"));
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

const STATE = `(() => {
  const spot = document.getElementById('onboard-spot');
  const tip = document.getElementById('onboard-tip');
  const stepNo = tip ? (tip.innerText.match(/(\\d+)\\/12/) || [])[1] : null;
  const selByStep = ['#survivor-list .survivor-card','#map','#selection-info','#log','#survivor-list','#selection-info','#survivor-list','#selection-info','#survivor-list','#map','#selection-info','#next-day-btn'];
  let inside = null;
  if (spot && stepNo) {
    const el = document.querySelector(selByStep[Number(stepNo)-1]);
    if (el) {
      const r = el.getBoundingClientRect(), s = spot.getBoundingClientRect();
      inside = s.x <= r.x && s.y <= r.y && s.right >= r.right && s.bottom >= r.bottom;
    }
  }
  return { stepNo, tip: tip ? tip.innerText.replace(/\\n/g,' | ') : null, inside,
    modal: (document.getElementById('modal-mask')?.style.display === 'flex') ? document.getElementById('modal').innerText.slice(0,300) : null };
})()`;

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

    const shot = async (name) => {
      const s = await cdp.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(`${SHOT_DIR}\\onboard_${name}.png`, Buffer.from(s.data, "base64"));
    };
    const results = [];
    const check = (n, ok, d) => { results.push({ n, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${n}  ${d ?? ""}`); };

    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); b.click(); return true; })()`);
    await sleep(300);

    let st = await cdp.eval(STATE);
    check("1/12 选中幸存者（含行动点说明）", st.stepNo === "1" && /行动/.test(st.tip) && st.inside === true, st.tip);

    await cdp.eval(`document.querySelectorAll('.survivor-card')[0].click()`);
    await sleep(250);
    st = await cdp.eval(STATE);
    check("2/12 选地图格子", st.stepNo === "2" && st.inside === true, st.tip);

    await cdp.eval(`document.querySelector('#map .cell.blurred').click()`);
    await sleep(250);
    st = await cdp.eval(STATE);
    check("3/12 侦察", st.stepNo === "3" && st.inside === true, st.tip);

    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#selection-info button')].find(x=>x.innerText.trim()==='侦察'); b.click(); return true; })()`);
    await sleep(500);
    const scoutModal = await cdp.eval(`document.getElementById('modal-mask').style.display === 'flex' ? document.getElementById('modal').innerText : ''`);
    check("侦察弹窗给出具体建议", /建议换/.test(scoutModal) && /成功率约/.test(scoutModal), scoutModal.replace(/\n/g, " | ").slice(0, 150));
    await shot("s1_scout_popup");
    await cdp.eval(`game.closeModal()`);
    await sleep(200);
    st = await cdp.eval(STATE);
    check("4/12 侦察结果提示", st.stepNo === "4" && st.inside === true, st.tip);

    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#onboard-tip button')].find(x=>x.innerText.includes('继续')); b.click(); return true; })()`);
    await sleep(250);
    st = await cdp.eval(STATE);
    check("点继续后出现 5/12（不再断档）", st.stepNo === "5" && st.inside === true, st.tip);

    await cdp.eval(`document.querySelectorAll('.survivor-card')[1].click()`);
    await sleep(250);
    st = await cdp.eval(STATE);
    check("6/12 换人清除", st.stepNo === "6" && st.inside === true, st.tip);

    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#selection-info button')].find(x=>x.innerText.trim()==='清除'); b.click(); return true; })()`);
    await sleep(400);
    st = await cdp.eval(STATE);
    check("7/12 换人搜刮", st.stepNo === "7" && st.inside === true, st.tip);

    await cdp.eval(`document.querySelectorAll('.survivor-card')[2].click()`);
    await sleep(250);
    st = await cdp.eval(STATE);
    check("8/12 搜刮", st.stepNo === "8" && st.inside === true, st.tip);

    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#selection-info button')].find(x=>x.innerText.trim()==='搜刮'); b.click(); return true; })()`);
    await sleep(400);
    st = await cdp.eval(STATE);
    check("9/12 换人驻扎", st.stepNo === "9" && st.inside === true, st.tip);

    await cdp.eval(`document.querySelectorAll('.survivor-card')[3].click()`);
    await sleep(250);
    st = await cdp.eval(STATE);
    check("10/12 点酒吧格", st.stepNo === "10" && st.inside === true, st.tip);

    await cdp.eval(`document.querySelector('.cell[data-cid="41"]').click()`);
    await sleep(250);
    st = await cdp.eval(STATE);
    check("11/12 驻扎（所有建筑通用）", st.stepNo === "11" && st.inside === true, st.tip);

    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#selection-info button')].find(x=>x.innerText.trim()==='驻扎'); if(!b) return 'missing'; b.click(); return true; })()`);
    await sleep(350);
    st = await cdp.eval(STATE);
    check("12/12 所有人安排完，提示进入下一天", st.stepNo === "12" && /当前可行动 0 人/.test(st.tip) && st.inside === true, st.tip);
    await shot("s2_nextday");

    await cdp.eval(`document.querySelector('#next-day-btn').click()`);
    await sleep(700);
    st = await cdp.eval(STATE);
    check("点下一天后引导结束并弹当天指引", st.stepNo === null && !!st.modal && st.modal.includes("指引"), JSON.stringify(st));
    check("第2天指引含建造/改建与攻城", /建造|改建/.test(st.modal) && /攻城/.test(st.modal), st.modal.replace(/\n/g, " | ").slice(0, 120));

    // 建造引导：从第2天指引点「去建造试试」
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('去建造试试')); if(!b) return 'missing'; b.click(); return true; })()`);
    await sleep(300);
    const buildTip1 = await cdp.eval(`document.getElementById('onboard-tip').innerText`);
    check("建造引导第1步出现", /建造 1\/6/.test(buildTip1), buildTip1.replace(/\n/g, " | "));

    await cdp.eval(`(() => {
      const c = [...document.querySelectorAll('#map .cell')].find(x => x.innerText.includes('可搜刮'));
      if (!c) return 'no-cleared';
      c.click(); return 'clicked';
    })()`);
    await sleep(250);
    await cdp.eval(`document.querySelectorAll('.survivor-card')[0].click()`);
    await sleep(200);
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#selection-info button')].find(x=>x.innerText.trim()==='占领'); if(!b) return 'missing'; b.click(); return true; })()`);
    await sleep(300);
    let buildTip2 = await cdp.eval(`document.getElementById('onboard-tip')?.innerText || ''`);
    check("占领后进入换人步骤", /建造 3\/6/.test(buildTip2), buildTip2.replace(/\n/g, " | "));

    // 换一名幸存者：建筑残骸需要先「拆平」（多一步），荒地会直接跳到下一次换人
    await cdp.eval(`document.querySelectorAll('.survivor-card')[1].click()`);
    await sleep(250);
    let buildTip3 = await cdp.eval(`document.getElementById('onboard-tip')?.innerText || ''`);
    if (/拆平/.test(buildTip3)) {
      await cdp.eval(`(() => { const b=[...document.querySelectorAll('#selection-info button')].find(x=>x.innerText.includes('拆平')); if(!b) return 'missing'; b.click(); return true; })()`);
      await sleep(300);
      buildTip3 = await cdp.eval(`document.getElementById('onboard-tip')?.innerText || ''`);
    }
    check("拆平后进入下一次换人", /建造 5\/6/.test(buildTip3), buildTip3.replace(/\n/g, " | "));

    await cdp.eval(`document.querySelectorAll('.survivor-card')[2].click()`);
    await sleep(200);
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#selection-info button')].find(x=>x.innerText.trim()==='改建'); if(!b) return 'missing'; b.click(); return true; })()`);
    await sleep(250);
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.startsWith('农田')); if(!b) return 'missing'; b.click(); return true; })()`);
    await sleep(400);
    const buildLog = await cdp.eval(`document.getElementById('log').innerText`);
    check("选择农田后开始建造", /改造中 3 天|农田/.test(buildLog) && /农田动工/.test(buildLog), buildLog.replace(/\n/g, " | ").slice(0, 120));
    await shot("s3_build_guide");

    // 攻城提示弹窗渲染
    await cdp.eval(`showSiegeTutorial()`);
    await sleep(250);
    const siegeText = await cdp.eval(`document.getElementById('modal').innerText`);
    check("攻城提示包含防守公式", /防守公式/.test(siegeText) && /警察局/.test(siegeText), siegeText.replace(/\n/g, " | ").slice(0, 120));
    await shot("s4_siege_tutorial");
    await cdp.eval(`game.closeModal()`);
    await sleep(200);

    // 还有未行动人员时，点下一天应弹确认
    // v1.3 建造引导会占用 3 人，先取消第 4 人的驻扎制造「未行动人员」
    await cdp.eval(`(() => { const card=[...document.querySelectorAll('.survivor-card')].find(c=>c.innerText.includes('驻扎')); if(card) card.click(); return !!card; })()`);
    await sleep(250);
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#selection-info button')].find(x=>x.innerText.includes('取消驻扎')); if(b) b.click(); return !!b; })()`);
    await sleep(200);
    await cdp.eval(`game.closeModal()`);
    await sleep(150);
    const dayBefore = await cdp.eval(`(document.querySelector('#status-bar').innerText.match(/第\\s*(\\d+)\\s*天/)||[])[1]`);
    await cdp.eval(`document.querySelector('#next-day-btn').click()`);
    await sleep(300);
    const confirmModal = await cdp.eval(`document.getElementById('modal-mask').style.display === 'flex' ? document.getElementById('modal').innerText : ''`);
    const dayAfter = await cdp.eval(`(document.querySelector('#status-bar').innerText.match(/第\\s*(\\d+)\\s*天/)||[])[1]`);
    check("有未行动人员时点下一天弹确认", /确认进入下一天/.test(confirmModal) && /没有行动/.test(confirmModal) && dayBefore === dayAfter, confirmModal.replace(/\n/g, " | ").slice(0, 120));
    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('再想想')); if(b) b.click(); return true; })()`);
    await sleep(200);

    const passed = results.filter(r => r.ok).length;
    console.log(`\n=== 12 步引导自检: ${passed}/${results.length} 通过 ===`);
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error("自检异常:", e); process.exit(2); });
