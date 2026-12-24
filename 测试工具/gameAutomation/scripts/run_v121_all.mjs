// v1.2.1 一键分级测试：默认跑 14 套功能/回归，--longrun 追加长局，--only 只跑匹配的套件
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

let SUITES = [
  { name: "结构", file: "cdp_test.mjs" },
  { name: "玩法", file: "cdp_gameplay_test.mjs" },
  { name: "结局", file: "cdp_endings_test.mjs" },
  { name: "审计", file: "cdp_spec_audit.mjs" },
  { name: "引导", file: "cdp_onboard_check.mjs" },
  { name: "存档", file: "cdp_save_test.mjs" },
  { name: "成长", file: "cdp_v12_stat_test.mjs" },
  { name: "搜刮", file: "cdp_v121_scavenge_test.mjs" },
  { name: "制作", file: "cdp_v121_craft_test.mjs" },
  { name: "药品", file: "cdp_v121_medicine_test.mjs" },
  { name: "商人", file: "cdp_v121_merchant_test.mjs" },
  { name: "掉落", file: "cdp_v121_drop_test.mjs" },
  { name: "显示", file: "cdp_v121_stat_display_test.mjs" },
  { name: "命名", file: "cdp_v121_names_test.mjs" },
  { name: "多选", file: "cdp_v121_multiselect_test.mjs" },
  { name: "补充", file: "cdp_v121_merchant_ext_test.mjs" },
  { name: "UI", file: "cdp_ui_modal_test.mjs" }
];

// v1.2.2 的装备显示改为浮窗：用详情测试替换旧显示测试
const isV122 = /v1\.2\.2|v1\.3|v1\.4/.test(process.env.GAME_FILE || "");
if (isV122) {
  SUITES = SUITES.filter(s => s.file !== "cdp_v121_stat_display_test.mjs");
  SUITES.push({ name: "详情", file: "cdp_v122_detail_test.mjs" });
  SUITES.push({ name: "装备归属", file: "cdp_v122_equip_repair_test.mjs" });
}

const args = process.argv.slice(2);
const onlyArg = args.find((a) => a.startsWith("--only"));
let list = SUITES;
if (onlyArg) {
  const val = args[args.indexOf(onlyArg) + 1] || onlyArg.split("=")[1] || "";
  const keys = val.split(",").map((s) => s.trim()).filter(Boolean);
  if (keys.length) list = SUITES.filter((s) => keys.some((k) => s.file.includes(k) || s.name.includes(k)));
}
if (args.includes("--longrun")) list = [...list, { name: "长局", file: "cdp_longrun_test.mjs" }];

const env = {
  ...process.env,
  GAME_DIR: process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.1",
  GAME_FILE: process.env.GAME_FILE || "game_v1.2.1.html"
};

const t0 = Date.now();
let failed = 0;
for (const s of list) {
  const r = spawnSync(process.execPath, [path.join("scripts", s.file)], { cwd: root, env, encoding: "utf8", timeout: 600000 });
  const out = `${r.stdout || ""}\n${r.stderr || ""}`;
  const resultLine = out.split(/\r?\n/).filter((l) => l.includes("===") || l.includes("合计：") || l.includes("最终：")).pop() || (r.error ? String(r.error) : "无结果行");
  const ok = r.status === 0 && !/\bFAIL\b/.test(out);
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${s.name.padEnd(4)} ${resultLine.trim()}`);
  if (!ok) {
    const fails = out.split(/\r?\n/).filter((l) => l.includes("FAIL")).slice(0, 5);
    if (fails.length) console.log(fails.map((l) => "       " + l.trim()).join("\n"));
  }
}

const sec = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`\n=== v1.2.1 总计: ${list.length - failed}/${list.length} 套通过，用时 ${sec}s ===`);
if (failed) process.exitCode = 1;
