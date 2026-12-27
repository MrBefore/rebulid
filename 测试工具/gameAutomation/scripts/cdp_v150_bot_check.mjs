// 重建僵尸大陆 v1.5 · 五关自动试玩 bot 单局跑（E1~E3 数值验收）
// 用法（PowerShell）：
//   $env:LEVEL="1"; $env:MODE="military"; $env:SEED="20261227"; node scripts/cdp_v150_bot_check.mjs
//   MODE: military(武力) / escape(逃离) / tech(治愈，仅 L5)；LEVEL: 1..5；SEED 新种子；MAX_DAYS 默认 L5=300、L1~L4=150
// bot 本体：scripts/lib/v150Bot.js（注入后调用 window.__v150Bot）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openGame } from "./lib/cdpHarness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BOT_FILE = path.join(HERE, "lib", "v150Bot.js");
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.5.0";
const FILE = process.env.GAME_FILE || "game_v1.5.0.html";
const LEVEL = Number(process.env.LEVEL || 1);
const DEFAULT_MODE = LEVEL === 2 ? "escape" : "military";
const MODE = process.env.MODE || DEFAULT_MODE;
const SEED = Number(process.env.SEED || 20261227);
const MAX_DAYS = Number(process.env.MAX_DAYS || (LEVEL === 5 ? 300 : 150));
const DATA_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图\\数据";
const SHOT_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图";
const MODE_CN = MODE === "escape" ? "逃离" : MODE === "tech" ? "治愈" : "武力";

function fmt(v, w) { return String(v).padStart(w); }

async function main() {
  const g = await openGame({ dir: GAME_DIR, file: FILE, query: "?test=1", servePort: 8361, debugPort: 9661, wait: 1800 });
  try {
    await g.eval(fs.readFileSync(BOT_FILE, "utf8"));
    console.log(`开始 L${LEVEL} ${MODE_CN}线自动试玩（seed=${SEED}, maxDays=${MAX_DAYS}，bot=v150Bot.js）…`);
    const res = await g.eval(`window.__v150Bot({ levelId: ${LEVEL}, mode: ${JSON.stringify(MODE)}, seed: ${SEED}, maxDays: ${MAX_DAYS} })`);
    if (!res) throw new Error("bot 没有返回结果");

    const h = res.history || [];
    console.log("\n策略：" + res.policy + "\n");
    console.log("天 | 食物/日耗(上限) | 心情 | 人口/伤 | 控制/门槛(/可占领) | 已清 | 建材 | 农田 | 酒/仓/住/研/学 | 空闲 | 攻城(群) | 目标侦 | 目标建筑");
    h.filter((x, i) => x.day <= 20 || x.day % 5 === 0 || i === h.length - 1 || x.cityhall > 0)
      .forEach((x) => {
        console.log(
          `${fmt(x.day, 3)} | ${fmt(x.food, 5)}/${fmt(x.need, 2)}(${fmt(x.cap, 3)}) | ${fmt(x.morale, 4)} | ${fmt(x.pop, 3)}/${x.injured} | ${fmt(x.controlled, 3)}/${fmt(x.threshold, 3)}(${fmt(x.conquerable, 2)}) | ${fmt(x.cleared, 3)} | ${fmt(x.mat, 3)}/${x.matCap} | ${fmt(x.farms, 3)} | ${x.bars}/${x.warehouses}/${x.housing}/${x.lab}/${x.school} | ${fmt(x.free, 3)} | ${fmt(x.siege, 3)}(${x.groups}) | ${x.hqScouted ? "是" : "否"} | ${x.cityhall || 0}`
        );
      });

    const over = res.over;
    console.log(`\n最终：L${res.levelId} ${res.mode} · 第 ${res.finalDay} 天 · ${over ? (over.win ? "胜利：" + (over.endTitle || over.msg || "") : "失败：" + over.msg) : "未结束"}`);
    console.log(`final=${JSON.stringify(res.final)}`);
    console.log(`stats=${JSON.stringify(res.stats)}`);
    if (res.stuckDaysAtEnd >= 6) console.log(`⚠️ 末段 ${res.stuckDaysAtEnd} 天无进展（卡死）`);

    fs.mkdirSync(DATA_DIR, { recursive: true });
    const stem = `v150_bot_L${LEVEL}_${MODE}_${SEED}`;
    fs.writeFileSync(path.join(DATA_DIR, stem + ".json"), JSON.stringify(res, null, 2));
    fs.writeFileSync(path.join(SHOT_DIR, stem + ".log"), (res.recentLog || []).join("\n"));
    console.log(`数据：${path.join(DATA_DIR, stem + ".json")}`);
    console.log(`日志：${path.join(SHOT_DIR, stem + ".log")}`);
    process.exitCode = over && over.win ? 0 : 1;
  } finally {
    await g.close();
  }
}
main().catch((e) => { console.error("运行异常:", e); process.exit(2); });
