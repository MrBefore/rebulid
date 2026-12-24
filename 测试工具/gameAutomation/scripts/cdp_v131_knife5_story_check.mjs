// 刀 5 验收（P1）：开篇三幕 + 13 步动作触发引擎 + 三套结局尾声
// 用法：$env:GAME_DIR="D:\Work\重建僵尸大陆\v1.3.1"; $env:GAME_FILE="game_v1.3.1.html"
//   node scripts/cdp_v131_knife5_story_check.mjs
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const { check, summary } = createChecker();
let okA = false, okB = false;

// ---------- A. 测试模式：引擎与结局 ----------
let game = await openGame({ query: "?test=1" });
try {
  await game.clickStart();
  await game.eval(`(() => { window.__test.closeModal(); return true; })()`);

  // ① 12 步台词表：12 条、每条有 who/sel/text
  const lines = await game.eval(`(() => {
    const t = window.__test;
    const k = Object.keys(t.ONBOARD_LINES);
    return { n: k.length, complete: Object.values(t.ONBOARD_LINES).every(l => l.who && l.sel && l.text) };
  })()`);
  check("① 13 步台词表完整（13 条，who/sel/text 齐全）", lines.n === 13 && lines.complete, `条数 ${lines.n}`);

  // ② 动作首次触发：主线 1–9 各触发一次、重复触发不重复播
  const trig = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.onboardSeen = {}; s.onboardDone = false;
    t.onboardTest.start();
    const keys = ["pickSurvivor","pickCell","scout","attack","scavenge","station","plant","research","tower"];
    keys.forEach(k => t.onboardTest.fire(k));
    const seen1 = Object.keys(s.onboardSeen).slice().sort((a,b)=>a-b);
    t.onboardTest.fire("scout");
    return { seen1, seen2: Object.keys(s.onboardSeen).slice().sort((a,b)=>a-b), done: s.onboardDone };
  })()`);
  check("② 动作首次触发登记（2–10 步都记到 onboardSeen）",
    ["2","3","4","5","6","7","8","9","10"].every(k => trig.seen1.includes(k)), JSON.stringify(trig.seen1));
  check("② 重复触发不会重复登记", JSON.stringify(trig.seen1) === JSON.stringify(trig.seen2));

  // ③ 主线走完 1–9 → onboardDone（12 步台词在完成时播）
  const complete = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.onboardSeen = {}; s.onboardDone = false;
    t.onboardTest.start();
    ["pickSurvivor","pickCell","scout","attack","scavenge","station","plant","research","tower"].forEach(k => t.onboardTest.fire(k));
    const r = { done: s.onboardDone, seen13: !!s.onboardSeen[13] };
    t.onboardTest.stop();
    return r;
  })()`);
  check("③ 主线 1–10 全部触发 → 教程完成并播第 13 步", complete.done === true && complete.seen13 === true, JSON.stringify(complete));

  // ④ 延迟播报：教程结束后，警局(10)/商人(11) 仍能补播一次
  const delayed = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.onboardDone = true; s.onboardSeen = {};
    t.onboardEvent("police");
    const a = !!s.onboardSeen[11];
    t.onboardEvent("police");
    t.onboardEvent("merchant");
    return { a, b: !!s.onboardSeen[12], still: !!s.onboardSeen[11] };
  })()`);
  check("④ 教程结束后 11/12 步仍补播一次", delayed.a && delayed.b, JSON.stringify(delayed));

  // ⑤ 三套结局尾声：标题/正文/统计行/不可关闭
  const ending = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.day = 120; s.morale = 60;
    t.win("tech");
    const h = document.querySelector("#modal .modal-head h3");
    const body = document.getElementById("modal").innerText;
    const closeBtn = document.querySelector("#modal .modal-x");
    return { title: h ? h.innerText.trim() : "", kicker: /科技结局/.test(body), stats: /\\d+ 天 · 幸存 \\d+ 人 · 控制 \\d+ 格/.test(body), closable: !!closeBtn };
  })()`);
  check("⑤ 科技结局尾声：标题/分类/统计行齐全",
    ending.title.includes("人类的希望") && ending.kicker && ending.stats, JSON.stringify(ending));
  check("⑤ 结局弹窗不可关闭（无 ✕）", ending.closable === false);

  const ending2 = await game.eval(`(() => {
    const t = window.__test; t.closeModal(); t.win("military");
    const h = document.querySelector("#modal .modal-head h3"); const b = document.getElementById("modal").innerText;
    t.closeModal(); t.win("escape");
    const h2 = document.querySelector("#modal .modal-head h3"); const b2 = document.getElementById("modal").innerText;
    t.closeModal();
    return { mil: h ? h.innerText.trim() : "", milK: /武力结局/.test(b), esc: h2 ? h2.innerText.trim() : "", escK: /逃离结局/.test(b2) };
  })()`);
  check("⑤ 武力/逃离两套尾声文案正确",
    ending2.mil.includes("新的文明曙光") && ending2.milK && ending2.esc.includes("带所有人离开") && ending2.escK,
    JSON.stringify(ending2));

  // ⑥ 开篇三幕文案（数据层）
  const acts = await game.eval(`(() => {
    const a = window.__test.PROLOGUE_ACTS;
    return { n: a.length, routes: (a[2].routes || []).length, titles: a.map(x => x.title) };
  })()`);
  check("⑥ 开篇三幕：3 幕、幕三 3 张路卡", acts.n === 3 && acts.routes === 3, JSON.stringify(acts));

  // ⑧ 事件卡模板：分类标题 + 色条 + 头像
  const cardTpl = await game.eval(`(() => {
    const t = window.__test;
    t.openEventCard("crisis", "测试事件", "铁牛", "尸群在逼近。", '<div class="choices"><button>知道了</button></div>');
    const h = document.querySelector("#modal .modal-head h3");
    const bar = document.querySelector("#modal .ev-bar");
    const avatar = document.querySelector("#modal .ev-scene .avatar");
    return {
      title: h ? h.innerText.trim() : "",
      bar: bar ? getComputedStyle(bar).backgroundColor : "",
      avatar: avatar ? avatar.innerText.trim() : "",
      text: document.getElementById("modal").innerText.includes("尸群在逼近")
    };
  })()`);
  check("⑧ 事件卡模板：⚠️危机标题 + 红色条 + 头像 + 台词",
    /⚠️ 危机 · 测试事件/.test(cardTpl.title) && cardTpl.bar === "rgb(224, 122, 122)" && cardTpl.avatar === "牛" && cardTpl.text,
    JSON.stringify(cardTpl));

  // ⑨ M1 侦察首触（只弹一次）
  const m1 = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.mechanicScoutExplained = false;
    t.maybeExplainScout();
    const title = (document.querySelector("#modal .modal-head h3") || {}).innerText || "";
    const body = document.getElementById("modal").innerText;
    const flag = s.mechanicScoutExplained;
    t.closeModal();
    t.maybeExplainScout();
    return { title: title.trim(), flag, hasNum: /−2~5/.test(body) && /4~6/.test(body), second: document.getElementById("modal").innerText.length };
  })()`);
  check("⑨ M1 侦察首触：剧情卡 + 按代码数值 + 标记位",
    m1.title.includes("武装侦察") && m1.flag === true && m1.hasNum, JSON.stringify(m1));
  check("⑨ M1 只弹一次", m1.second === 0, `二次弹窗内容长度 ${m1.second}`);

  // ⑩ M5 驻扎分类首触
  const m5 = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.mechanicStationTypesShown = false;
    const cell = s.map.find(c => !c.isBase && !c.isPoliceHQ);
    cell.type = "occupied"; cell.building = "farm";
    t.maybeExplainStation(cell);
    const title = (document.querySelector("#modal .modal-head h3") || {}).innerText || "";
    const body = document.getElementById("modal").innerText;
    return { title: title.trim(), flag: s.mechanicStationTypesShown, hasFarm: /农田/.test(body) && /种植/.test(body), hasBar: /驻扎/.test(body) && /防御/.test(body) };
  })()`);
  check("⑩ M5 驻扎分类首触：列出建筑效果并标记",
    m5.title.includes("驻扎不是站岗") && m5.flag === true && m5.hasFarm && m5.hasBar, JSON.stringify(m5));

  // ⑪ 随机事件已迁到事件卡模板
  const ev = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    t.closeModal();
    s.day = 25; s.forceEvents = true; s.doctorEventDone = true;
    t.triggerRandomEvent();
    const title = (document.querySelector("#modal .modal-head h3") || {}).innerText || "";
    const hasBar = !!document.querySelector("#modal .ev-bar");
    const hasChoices = document.querySelectorAll("#modal .choices button").length > 0;
    return { title: title.trim(), hasBar, hasChoices };
  })()`);
  check("⑪ 随机事件走事件卡模板（分类标题 + 色条 + 选项）",
    /第 25 天/.test(ev.title) && ev.hasBar && ev.hasChoices, JSON.stringify(ev));

  okA = summary("刀 5 P1（引擎/结局）");
} finally { await game.close(); }

// ---------- B. 真实模式：开篇三幕翻页 → 开始游戏 → 首步气泡 ----------
const g2 = await openGame({ query: "" });
try {
  const title = () => g2.eval(`(() => { const h = document.querySelector("#modal .modal-head h3"); return h ? h.innerText.trim() : ""; })()`);
  const bodyText = () => g2.eval(`document.getElementById("modal").innerText.replace(/\\s+/g," ")`);
  const clickLabel = (label) => g2.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('${label}')); if(b){b.click();return true;} return false; })()`);

  await sleep(300);
  const t1 = await title();
  const b1 = await bodyText();
  check("⑦ 开局是「开篇」三幕第一屏", t1 === "开篇" && /幕一 · 回来/.test(b1), `${t1} | ${b1.slice(0, 40)}`);
  await clickLabel("继续"); await sleep(250);
  const b2 = await bodyText();
  await clickLabel("继续"); await sleep(250);
  const b3 = await bodyText();
  check("⑦ 幕二/幕三可翻页", /幕二 · 第一夜/.test(b2) && /幕三 · 三条路/.test(b3));
  const routeCards = await g2.eval(`document.querySelectorAll("#modal .route-card").length`);
  check("⑦ 幕三有三张路卡（不是选择按钮）", routeCards === 3, `路卡 ${routeCards}`);
  await clickLabel("开始游戏"); await sleep(500);
  const tip = await g2.eval(`(() => { const t = document.getElementById("onboard-tip"); return t ? t.innerText.replace(/\\s+/g," ") : ""; })()`);
  check("⑦ 开始游戏后出现第 1 步气泡（阿岩台词）", /1\/13/.test(tip) && /阿岩/.test(tip) && /先点我/.test(tip), tip.slice(0, 80));

  // 点一名幸存者 → 第 2 步
  await g2.eval(`document.querySelector(".survivor-card").click()`);
  await sleep(350);
  const tip2 = await g2.eval(`(() => { const t = document.getElementById("onboard-tip"); return t ? t.innerText.replace(/\\s+/g," ") : ""; })()`);
  check("⑦ 首次选人触发第 2 步（地图提示）", /2\/13/.test(tip2) && /灰格/.test(tip2), tip2.slice(0, 80));

  const errs = await g2.eval(`(window.__errs || []).length`);
  check("⑦ 无未捕获 JS 异常", errs === 0, `errors=${errs}`);
  okB = summary("刀 5 P1（真实模式）");
} finally { await g2.close(); }

process.exitCode = okA && okB ? 0 : 1;
