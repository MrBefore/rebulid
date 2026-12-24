// 刀 0 验收：版本号 + 3 处文案 + 4 条数值断言
// 用法（在 测试工具\gameAutomation 下）：
//   $env:GAME_DIR="D:\Work\重建僵尸大陆\v1.3.1"; $env:GAME_FILE="game_v1.3.1.html"
//   node scripts/cdp_v131_knife0_check.mjs
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const g = await openGame();
const { check, summary } = createChecker();

try {
  // ---------- 版本号 ----------
  // 版本号跟着 GAME_FILE 走，v1.3.1 / v1.3.2 共用同一份断言
  const expectVer = (process.env.GAME_FILE || "game_v1.3.2.html").replace(/^game_/, "").replace(/\.html$/, "");
  const pageTitle = await g.eval(`document.title`);
  check(`页面 <title> 为 ${expectVer}`, pageTitle.includes(expectVer), pageTitle);
  const h1 = await g.eval(`document.querySelector("header h1").innerText.trim()`);
  check(`<h1> 显示 ${expectVer}`, h1.toLowerCase().includes(expectVer), h1.replace(/\s+/g, " "));
  const headTxt = await g.eval(`document.title + "|" + document.querySelector("header h1").innerText`);
  const bareVer = (headTxt.match(/v1\.3(?!\.\d)/gi) || []).length;
  check("头部不残留裸 v1.3 版本号", bareVer === 0, `残留 ${bareVer} 处`);

  // ---------- 文案（查源码文本，含教程常量与 title 属性） ----------
  const srcTxt = await g.eval(`document.documentElement.innerHTML`);
  check("建材上限文案已改 ×5（全文无「仓库座数×10」）",
    srcTxt.includes("仓库座数×5") && !srcTxt.includes("仓库座数×10"));
  const research25 = await g.eval(`(() => {
    const total = window.__test.techProjects.filter(p => !p.side).length;
    return { total };
  })()`);
  check("开篇文案「25 项主线研究」与主线项目数一致",
    srcTxt.includes("25 项主线研究") && !srcTxt.includes("研究 11 项") && research25.total === 25,
    `主线 ${research25.total} 项`);
  const storyTitleDup = await g.eval(`(() => {
    const html = document.body.innerHTML; // <script> 文本也在里面
    return html.includes("TUTORIAL_STORY.title");
  })()`);
  check("开篇标题不再重复渲染（showStory 不再输出 story-title）", storyTitleDup === false);

  // ---------- 4 条数值断言 ----------
  const r = await g.eval(`(() => {
    const t = window.__test, s = t.state();
    // 只留 4 座仓库（其余格清成僵尸区，避免基础仓库/野外仓库干扰计数）
    s.map.filter(c => !c.isPoliceHQ).forEach(c => { c.type = "zombie"; c.building = null; c.pendingRenovation = false; });
    s.map.filter(c => !c.isPoliceHQ).slice(0, 4).forEach(c => { c.type = "occupied"; c.building = "warehouse"; c.pendingRenovation = false; });
    t.applyTech("b04_bigwh", null);
    t.applyTech("b05_modwh", null);
    t.renderAll();
    const pill = [...document.querySelectorAll(".pill")].find(p => (p.getAttribute("title") || "").includes("建材上限"));
    const desc = window.__test.BUILDINGS.warehouse.desc;
    return {
      food: t.foodCap(),
      mat: t.matCap(),
      mult: s.tech.warehouseMult,
      desc,
      pillTitle: pill ? pill.getAttribute("title") : "(找不到建材 pill)",
      pillText: pill ? pill.innerText.replace(/\\s+/g, " ") : ""
    };
  })()`);

  // v1.4：食物上限改为 25 + 仓库×12×科技 → 4 仓库满科技 = 25+4×12×1.5 = 97
  check("断言1：4 仓库 + 满科技 foodCap = 97（v1.4）", r.food === 97, `实际 ${r.food}`);
  check("断言2：4 仓库 matCap = 40", r.mat === 40, `实际 ${r.mat}`);
  check("断言3：仓库 desc 为「+12 食物上限、+5 建材上限」（v1.4）",
    r.desc.replace(/\s/g, "").includes("+12食物上限") && r.desc.replace(/\s/g, "").includes("+5建材上限"), r.desc);
  check("断言4：b04+b05 后 warehouseMult = 1.5", r.mult === 1.5, `实际 ${r.mult}`);

  // ---------- A+B 平衡补丁（2026-12-12） ----------
  const ab = await g.eval(`(() => {
    const t = window.__test, s = t.state();
    const m = { h: t.BUILD_DEF.housing, w: t.BUILD_DEF.warehouse };
    const s0 = s.survivors.find(x => x.status === "ok");
    s0.actedToday = false; s0.task = null; s0.hp = s0.hpMax;
    const at = (v) => { s.morale = v; return t.canOut(s0); };
    return { ...m, m15: at(15), m1: at(1), m0: at(0) };
  })()`);
  check("断言5：A+B 补丁 住房防御=6 / 仓库防御=6", ab.h === 6 && ab.w === 6, `住房 ${ab.h} / 仓库 ${ab.w}`);
  check("断言6：心情 15/1 可出门、0 不可（门槛 20→0）", ab.m15 === true && ab.m1 === true && ab.m0 === false,
    `15=${ab.m15} 1=${ab.m1} 0=${ab.m0}`);

  console.log("\n—— 明细 ——");
  console.log(JSON.stringify(r, null, 2));

  // ---------- 冒烟：开篇弹窗只有一个标题、能正常开始 ----------
  const modalTitles = await g.eval(`(() => {
    const m = document.querySelector("#modal");
    if (!m) return { open: false, hits: 0, act1: false };
    // v1.4.1 起开篇是三幕：标题「开篇」只出现一次，正文第一句是「幕一 · 秘密任务」
    return { open: true, hits: (m.innerText.match(/开篇/g) || []).length, act1: /幕一 · 秘密任务/.test(m.innerText) };
  })()`);
  check("开篇弹窗标题只出现一次（三幕第一屏）", modalTitles.open && modalTitles.hits === 1 && modalTitles.act1,
    `标题 ${modalTitles.hits} 次｜幕一=${modalTitles.act1}`);
  const started = await g.clickStart();
  const afterStart = await g.eval(`(() => {
    const mask = document.querySelector("#modal-mask");
    return { maskShown: !!(mask && getComputedStyle(mask).display !== "none"), day: window.__test.state().day };
  })()`);
  check("点「开始游戏」后进入正式回合（弹窗关闭）", started && !afterStart.maskShown, `第 ${afterStart.day} 天`);

  const ok = summary("刀 0 验收");
  process.exitCode = ok ? 0 : 1;
} finally {
  await g.close();
}
