// 刀 3 验收：版面 + 日志（格子 clamp / 地图去硬底 / 右栏滚动 / 日志 120·3 天·5 行·bad 保留 / 战斗 tab 不折叠）
// 用法：$env:GAME_DIR="D:\Work\重建僵尸大陆\v1.3.1"; $env:GAME_FILE="game_v1.3.1.html"
//   node scripts/cdp_v131_knife3_layout_check.mjs
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const game = await openGame({ query: "?test=1" });
const { check, summary } = createChecker();

const viewport = async (w, h) => {
  await game.cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
};

try {
  await game.clickStart();
  await game.eval(`(() => { window.__test.closeModal(); return true; })()`);

  // ① 格子尺寸 / 地图去硬底 / 右栏可滚（1366×768）
  await viewport(1366, 768);
  await game.eval(`window.__test.renderAll()`);
  const layout = await game.eval(`(() => {
    const cell = document.querySelector(".cell");
    const map = document.querySelector(".map");
    const scroller = document.querySelector(".right-scroll");
    const footer = document.querySelector(".right-footer");
    const cs = getComputedStyle(cell), ms = getComputedStyle(map), rs = getComputedStyle(scroller);
    return {
      cellMin: parseFloat(cs.minHeight), mapMin: ms.minHeight,
      rightOverflowY: rs.overflowY,
      hasFooter: !!footer && footer.querySelector("#next-day-btn") !== null,
      bodyH: document.body.scrollHeight, vh: window.innerHeight,
      mapBottom: Math.round(map.getBoundingClientRect().bottom),
      footerTop: footer ? Math.round(footer.getBoundingClientRect().top) : -1
    };
  })()`);
  check("① .cell min-height 走 clamp 区间（44–62px）", layout.cellMin >= 44 && layout.cellMin < 62, `${layout.cellMin}px`);
  check("① .map 去掉 420px 硬底", parseFloat(layout.mapMin) === 0, `min-height=${layout.mapMin}`);
  check("① 右栏内容区 overflowY = auto", layout.rightOverflowY === "auto", layout.rightOverflowY);
  check("① 右栏底部常驻「进入下一天」", layout.hasFooter === true && layout.footerTop < layout.vh, `footerTop=${layout.footerTop}`);
  check("① 1366×768 页面不纵向溢出", layout.bodyH <= layout.vh, `scrollH=${layout.bodyH} vh=${layout.vh}`);
  check("① 1366×768 地图不出屏", layout.mapBottom <= layout.vh, `mapBottom=${layout.mapBottom}`);

  // ② 日志：只显近 3 天（含今天），且常驻 5 行 + 展开/收起
  const log1 = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.day = 10;
    s.log = [
      {day:10,msg:"今天A"}, {day:10,msg:"今天B"}, {day:10,msg:"今天C"}, {day:10,msg:"今天D"},
      {day:9,msg:"昨天A"}, {day:9,msg:"昨天B"}, {day:8,msg:"前天A"}, {day:7,msg:"三天前不该显示"}
    ];
    t.game.setLogTab("all");
    const box = document.getElementById("log");
    const rows = box.querySelectorAll(".log-entry").length;
    const more = box.querySelector(".log-more");
    const visible = !box.innerHTML.includes("三天前不该显示");
    const moreText = more ? more.innerText : "";
    // 展开
    if (more) more.click();
    const rowsOpen = box.querySelectorAll(".log-entry").length;
    const collapse = box.querySelector(".log-more");
    // 收起
    if (collapse) collapse.click();
    const rowsAgain = box.querySelectorAll(".log-entry").length;
    return { rows, moreText, visible, rowsOpen, collapseText: collapse ? collapse.innerText : "", rowsAgain };
  })()`);
  check("② 三天前的日志不显示", log1.visible === true);
  check("② 常驻 5 行", log1.rows === 5, `显示 ${log1.rows} 行`);
  check("② 有「展开全部」按钮且提示条数", /展开全部\s*7\s*条/.test(log1.moreText), log1.moreText);
  check("② 展开后全部显示（7 条）", log1.rowsOpen === 7, `展开后 ${log1.rowsOpen} 行`);
  check("② 可收起回 5 行", /收起/.test(log1.collapseText) && log1.rowsAgain === 5, `${log1.collapseText} / ${log1.rowsAgain} 行`);

  // ③ 最近 10 条 bad 强制保留（超过 3 天也留）
  const log2 = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.day = 10;
    s.log = [
      {day:10,msg:"新日志1",type:""}, {day:10,msg:"新日志2",type:""},
      {day:1,msg:"很久以前的惨案",type:"bad"}
    ];
    t.game.setLogTab("all");
    return { html: document.getElementById("log").innerText.includes("很久以前的惨案"), rows: document.querySelectorAll("#log .log-entry").length };
  })()`);
  check("③ 超 3 天的 bad 日志仍保留", log2.html === true, `显示 ${log2.rows} 行`);

  // ④ 战斗 tab 不折叠、只显示战斗类
  const log3 = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.day = 10;
    s.log = [
      {day:10,msg:"僵尸攻城A",type:"bad"}, {day:10,msg:"防御成功B",type:"good"}, {day:9,msg:"击退C",type:"good"},
      {day:9,msg:"受伤D",type:"warn"}, {day:8,msg:"清除E",type:"good"}, {day:8,msg:"搜刮F",type:""},
      {day:8,msg:"种植完成",type:"good"}, {day:8,msg:"喝酒",type:""}
    ];
    t.game.setLogTab("combat");
    const box = document.getElementById("log");
    const rows = box.querySelectorAll(".log-entry").length;
    const more = !!box.querySelector(".log-more");
    const hasOther = box.innerText.includes("种植完成") || box.innerText.includes("喝酒");
    t.game.setLogTab("all");
    return { rows, more, hasOther };
  })()`);
  check("④ 战斗 tab 不折叠（6 条全显）", log3.rows === 6 && log3.more === false, `显示 ${log3.rows} 行，折叠按钮=${log3.more}`);
  check("④ 战斗 tab 只显战斗类", log3.hasOther === false);

  // ⑤ 日志 120 条硬顶
  const log4 = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.log = [];
    for (let i = 0; i < 300; i++) t.log("测试日志" + i);
    return { len: s.log.length, top: s.log[0].msg };
  })()`);
  check("⑤ 日志 120 条硬顶", log4.len === 120 && log4.top === "测试日志299", `len=${log4.len} 最新=${log4.top}`);

  const ok = summary("刀 3 版面与日志");
  process.exitCode = ok ? 0 : 1;
} finally {
  await game.close();
}
