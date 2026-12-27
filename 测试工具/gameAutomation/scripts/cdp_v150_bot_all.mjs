// 重建僵尸大陆 v1.5 · 五关三线 bot 批量跑（M6 E3：3 个新种子 × 9 局，三个种子并行）
// 用法：node scripts/cdp_v150_bot_all.mjs
// 覆盖：L1 武力；L2 逃离；L3/L4 武力+逃离；L5 武力/逃离/治愈 = 9 局/种子；种子 20261227/20261228/20261229
// 种子与上界：L1~L4 maxDays=150，L5 maxDays=300（用户 2026-12-27 指定：新种子、同时三个、L5 300 天）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openGame, sleep } from "./lib/cdpHarness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BOT_FILE = path.join(HERE, "lib", "v150Bot.js");
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.5.0";
const FILE = process.env.GAME_FILE || "game_v1.5.0.html";
const DATA_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图\\数据";
const SHOT_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图";
const SEEDS = (process.env.SEEDS || "20261227,20261228,20261229").split(",").map(Number);
const CONFIGS = [
  { level: 1, mode: "military", label: "L1 武力", target: "16~25" },
  { level: 2, mode: "escape", label: "L2 逃离", target: "15~22" },
  { level: 3, mode: "military", label: "L3 武力", target: "35~48" },
  { level: 3, mode: "escape", label: "L3 逃离", target: "22~36" },
  { level: 4, mode: "military", label: "L4 武力", target: "45~60" },
  { level: 4, mode: "escape", label: "L4 逃离", target: "40~60" },
  { level: 5, mode: "military", label: "L5 武力", target: "60~85" },
  { level: 5, mode: "escape", label: "L5 逃离", target: "160~200" },
  { level: 5, mode: "tech", label: "L5 治愈", target: "105~155" },
];
const MODE_CN = { military: "武力", escape: "逃离", tech: "治愈" };
const BOT_SRC = fs.readFileSync(BOT_FILE, "utf8");
fs.mkdirSync(DATA_DIR, { recursive: true });

function resultText(res) {
  const o = res.over;
  if (!o) return "未结束";
  if (o.win) return `${o.levelClear ? "过关" : "胜利"}（D${res.finalDay}）`;
  return `失败：${o.msg}（D${res.finalDay}）`;
}

async function runSeed(seed, idx) {
  const g = await openGame({
    dir: GAME_DIR, file: FILE, query: "?test=1",
    servePort: 8300 + idx * 2, debugPort: 9600 + idx * 2, wait: 1800,
  });
  const out = [];
  try {
    await g.eval(BOT_SRC);
    for (const cfg of CONFIGS) {
      const maxDays = cfg.level === 5 ? 300 : 150;
      const res = await g.eval(`window.__v150Bot(${JSON.stringify({ levelId: cfg.level, mode: cfg.mode, seed, maxDays })})`);
      if (!res) throw new Error(`bot 没有返回结果 ${cfg.label} seed=${seed}`);
      const stem = `v150_bot_L${cfg.level}_${cfg.mode}_${seed}`;
      fs.writeFileSync(path.join(DATA_DIR, stem + ".json"), JSON.stringify(res, null, 2));
      fs.writeFileSync(path.join(SHOT_DIR, stem + ".log"), (res.recentLog || []).join("\n"));
      const line = {
        seed, level: cfg.level, mode: cfg.mode, label: cfg.label, target: cfg.target,
        finalDay: res.finalDay, result: resultText(res), win: !!(res.over && res.over.win),
        endMsg: res.over ? (res.over.msg || res.over.endTitle || "") : "未结束",
        pop: res.final.pop, controlled: res.final.controlled, conquerable: res.final.conquerable,
        threshold: res.final.threshold, teamAtk: res.final.teamAtk, tech: res.final.tech, techTotal: res.final.techTotal,
        farms: res.final.farms, stats: res.stats, stuck: res.stuckDaysAtEnd,
      };
      out.push(line);
      console.log(`[seed ${seed}] ${cfg.label}: ${line.result} · 目标 ${cfg.target} · 控制 ${line.controlled}/${line.conquerable}(门槛${line.threshold}) · 人口 ${line.pop} · 队攻 ${line.teamAtk} · 科技 ${line.tech}/${line.techTotal} · 清${res.stats.clears}/侦${res.stats.scouted}/训${res.stats.trains}/研${res.stats.researches}/攻${res.stats.assaults}`);
      await sleep(120);
    }
  } finally {
    await g.close();
  }
  return out;
}

async function main() {
  const t0 = Date.now();
  const groups = await Promise.all(SEEDS.map((seed, i) => runSeed(seed, i)));
  const all = groups.flat();
  fs.writeFileSync(path.join(DATA_DIR, "v150_bot_summary.json"), JSON.stringify({ seeds: SEEDS, generatedAt: new Date().toISOString(), rows: all }, null, 2));

  console.log("\n===== 汇总（天数 / 目标） =====");
  for (const cfg of CONFIGS) {
    const rows = all.filter((r) => r.level === cfg.level && r.mode === cfg.mode);
    console.log(`${cfg.label.padEnd(6)} 目标 ${cfg.target.padEnd(7)} | ` + rows.map((r) => `seed${r.seed}: ${r.win ? "D" + r.finalDay : "失败D" + r.finalDay}`).join(" | "));
  }
  const wins = all.filter((r) => r.win).length;
  console.log(`\n总计：${wins}/${all.length} 局通关，用时 ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  console.log(`数据：${path.join(DATA_DIR, "v150_bot_summary.json")}`);
}
main().catch((e) => { console.error("运行异常:", e); process.exitCode = 2; });
