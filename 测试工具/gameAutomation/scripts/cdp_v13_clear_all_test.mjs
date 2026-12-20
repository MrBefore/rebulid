// v1.3.1 三结局计时（武力 / 逃离）：固定种子 + 外部 bot 文件，方便迭代策略
// 用法：$env:GAME_DIR="D:\Work\重建僵尸大陆\v1.3.1"; $env:GAME_FILE="game_v1.3.1.html"; node scripts/cdp_v13_clear_all_test.mjs
//       $env:MODE="escape" 跑逃离线；$env:LONGRUN_SEED 换种子（默认 20261206）；$env:MAX_DAYS 上限（默认 400）
// bot 策略在 scripts/lib/clearAllBot.js（纯浏览器脚本，注入后调用 window.__clearAllBot）
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { CDP, CHROME, sleep } from "./lib/cdpHarness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BOT_FILE = path.join(HERE, "lib", "clearAllBot.js");
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.3.1";
const FILE = process.env.GAME_FILE || "game_v1.3.1.html";
const SERVE_PORT = Number(process.env.SERVE_PORT || 8151);
const PORT = Number(process.env.DEBUG_PORT || 9451);
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const DATA_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图\\数据";

function fmtNum(v, w) { return String(v).padStart(w); }

async function main() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-clearall-"));
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split("?")[0]);
    const file = path.join(GAME_DIR, rel === "/" ? FILE : rel);
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end("not found"); return; }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(data);
    });
  });
  await new Promise((r) => server.listen(SERVE_PORT, "127.0.0.1", r));
  const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run",
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`, "--window-size=1600,1000", "about:blank"], { stdio: "ignore" });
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
    await sleep(2000);

    const MODE = ["escape", "tech"].includes(process.env.MODE) ? process.env.MODE : "military";
    const SEED = Number(process.env.LONGRUN_SEED || 20261206);
    const MAX_DAYS = Number(process.env.MAX_DAYS || 400);

    await cdp.eval(fs.readFileSync(BOT_FILE, "utf8"));
    console.log(`开始${MODE === "escape" ? "逃离" : MODE === "tech" ? "科技" : "武力"}线自动试玩（seed=${SEED}, maxDays=${MAX_DAYS}，bot=clearAllBot.js）…`);
    const res = await cdp.eval(`window.__clearAllBot({ mode: ${JSON.stringify(MODE)}, seed: ${SEED}, maxDays: ${MAX_DAYS} })`);
    if (!res) throw new Error("bot 没有返回结果");

    const h = res.history || [];
    console.log("\n策略：" + res.policy + "\n");
    console.log("天 | 食物/日耗(上限) | 心情 | 人口/伤 | 占领 | 待翻新 | 建材 | 农田 | 酒/仓/住 | 队伍攻 | 空闲 | 攻城(群) | 总部侦 | 市政厅");
    h.filter((x, i) => x.day <= 25 || x.day % 10 === 0 || i === h.length - 1 || x.cityhall > 0)
      .forEach((x) => {
        console.log(
          `${fmtNum(x.day, 3)} | ${fmtNum(x.food, 5)}/${fmtNum(x.need, 2)}(${fmtNum(x.cap, 3)}) | ${fmtNum(x.morale, 4)} | ${fmtNum(x.pop, 3)}/${x.injured} | ${fmtNum(x.occupied, 4)} | ${fmtNum(x.pending, 3)} | ${fmtNum(x.mat, 3)}/${x.matCap} | ${fmtNum(x.farms, 3)} | ${x.bars}/${x.warehouses}/${x.housing} | ${fmtNum(x.teamAtk, 5)} | ${fmtNum(x.free, 3)} | ${fmtNum(x.siege, 3)}(${x.groups}) | ${x.hqScouted ? "是" : "否"} | ${x.cityhall || 0}`
        );
      });

    const over = res.over;
    console.log(`\n最终：第 ${res.finalDay} 天，结局=${over ? (over.win ? "胜利：" + (over.endTitle || over.msg || "") : "失败：" + over.msg) : "未结束"}`);
    console.log(`final=${JSON.stringify(res.final)}`);
    console.log(`stats=${JSON.stringify(res.stats)}`);
    if (process.env.DEBUG_LOG === "1") {
      console.log("\n—— 最近日志 ——");
      (res.recentLog || []).slice(0, 120).forEach((l) => console.log(l));
    }
    if (res.stuckDaysAtEnd >= 6) console.log(`⚠️ 末段 ${res.stuckDaysAtEnd} 天无进展（卡死）`);

    const outName = MODE === "escape" ? "game_v1.3.1_escape.json" : MODE === "tech" ? "game_v1.3.1_tech.json" : "game_v1.3.1_clear_all.json";
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(path.join(DATA_DIR, outName), JSON.stringify(res, null, 2));
    console.log(`数据：${path.join(DATA_DIR, outName)}`);
    process.exitCode = over && over.win ? 0 : 1;
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    await sleep(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}
main().catch((e) => { console.error("运行异常:", e); process.exit(2); });
