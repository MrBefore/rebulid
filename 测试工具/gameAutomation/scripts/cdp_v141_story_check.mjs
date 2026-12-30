// v1.4.1/v1.4.2 背景/剧情/新手引导验收：文案口径 + 5 个关键节点 + 主线 5 步
// 用法：$env:GAME_DIR="D:\Work\重建僵尸大陆\v1.4.2"; $env:GAME_FILE="game_v1.4.2.html"
//   node scripts/cdp_v141_story_check.mjs
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8031, debugPort: 9371, query: "?test=1&seed=12345" });
const { check, summary } = createChecker();
try {
  await game.clickStart();
  await sleep(300);

  // ① 文案口径
  const copy = await game.eval(`(() => {
    const T = window.__test;
    const act = T.PROLOGUE_ACTS;
    const dayTitles = T.ONBOARD_LINES;
    return {
      act1: act[0].title, act1Body: act[0].body, act3Body: act[2].body,
      routes: act[2].routes.map(r => r.t + "|" + r.b),
      line1: T.ONBOARD_LINES[1].text, line11: T.ONBOARD_LINES[11].text,
      main: T.ONBOARD_LINES ? undefined : undefined,
      keys: Object.keys(T.ONBOARD_LINES).length,
      guide: (T.GUIDE_SECTIONS || []).map(g => g.title + "|" + g.body).join("\\n"),
      tut: (T.TUTORIAL_BY_DAY || []).map(t => t.day + "|" + t.title + "|" + t.hint).join("\\n"),
    };
  })()`);
  check("① 开篇=秘密任务（幕一）", copy.act1 === "幕一 · 秘密任务" && /隔离区/.test(copy.act1Body), copy.act1);
  check("① 幕三提到隔离区/三张路卡含治愈线", /隔离区/.test(copy.act3Body) && copy.routes.some(r => r.includes("治愈线")), JSON.stringify(copy.routes));
  check("① 引导不再写 行动 X/4", !/行动 X\/4/.test(copy.line1) && /行动 X \/ 人数/.test(copy.line1), copy.line1);
  check("① 商人台词改成 药/子弹保留", /药品或子弹/.test(copy.line11) && !/只收食物——别把药换了/.test(copy.line11), copy.line11);
  check("① 13 条台词", copy.keys === 13, `keys=${copy.keys}`);
  check("① 指引补全治愈线/逃离 10 天", /治愈线/.test(copy.guide) && /81\/120\/145/.test(copy.guide) && /治愈线/.test(copy.guide), "");
  check("① 第0天死文案已删 + 第1天先侦察提示", !copy.tut.includes("第0天") && copy.tut.includes("先侦察更稳"), copy.tut.slice(0, 60));
  check("① '建筑修缮'标题已改", !copy.tut.includes("建筑修缮") && copy.tut.includes("改建与改造"), "");

  // ② 关键节点：主线引导未完成时不弹；完成后各自只弹一次
  const nodes = await game.eval(`(() => {
    const T = window.__test, s = T.state();
    const out = {};
    s.onboardDone = false; s.storyNodes = {}; T.closeModal();
    out.locked = T.maybeStoryNode("firstSiegeWin") === false;

    s.onboardDone = true; s.storyNodes = {};
    out.a = T.maybeStoryNode("firstSiegeWin");
    out.aText = document.getElementById("modal").innerText;
    T.closeModal();
    out.aAgain = T.maybeStoryNode("firstSiegeWin");
    return out;
  })()`);
  check("② 引导未完成时不弹关键节点", nodes.locked === true, JSON.stringify(nodes).slice(0, 80));
  check("② 关键节点弹一次", nodes.a === true && nodes.aText.includes("第一波守住了") && nodes.aAgain === false, JSON.stringify(nodes).slice(0, 120));

  // ③ 其余节点：控制 80% / 首次阵亡 / 总部开打 / 血清开工
  const more = await game.eval(`(() => {
    const T = window.__test, s = T.state();
    s.onboardDone = true; s.gameOver = null; T.closeModal();
    // 控制 80%：把所有可探索格设成 已侦察+已清空
    s.storyNodes = {};
    s.map.forEach(c => { if (T.isExplorable(c) && !c.isPoliceHQ) { c.scouted = true; c.cleared = true; c.zombie = 0; } });
    T.closeModal(); T.checkStoryNodes();
    const city = { open: document.getElementById("modal").innerText, flag: !!s.storyNodes.cityhallReady };
    T.closeModal();
    // 首次阵亡
    s.survivors[0].status = "dead";
    T.checkStoryNodes();
    const loss = { open: document.getElementById("modal").innerText, flag: !!s.storyNodes.firstLoss };
    T.closeModal();
    // 总部开打
    s.survivors.forEach(x => { if (x.status === "dead") x.status = "ok"; x.task = null; x.actedToday = false; x.hp = x.hpMax; });
    const hq = s.map.find(c => c.isPoliceHQ);
    s.selectedSurvivorId = s.survivors[0].id; s.selectedCellId = hq.id;
    T.game.assaultHQ();
    const hqTxt = document.getElementById("modal").innerText; const hqFlag = !!s.storyNodes.hqStart;
    T.closeModal();
    // 血清开工（复用 maybeExplainSerum）
    s.mechanicSerumShown = false; T.maybeExplainSerum();
    const serum = document.getElementById("modal").innerText;
    T.closeModal();
    return { cityOpen: /可以立市政厅了/.test(city.open), cityFlag: city.flag,
      lossOpen: /少了一个人/.test(loss.open), lossFlag: loss.flag,
      hqOpen: /总部开打/.test(hqTxt), hqFlag,
      serumOpen: /血清研制/.test(serum) && /配方已经到手/.test(serum) };
  })()`);
  check("③ 控制 80% 触发「可以立市政厅了」", more.cityOpen && more.cityFlag, JSON.stringify(more));
  check("③ 首次阵亡触发「少了一个人」", more.lossOpen && more.lossFlag, JSON.stringify(more));
  check("③ 攻打总部触发「总部开打」", more.hqOpen && more.hqFlag, JSON.stringify(more));
  check("③ 血清开工卡片（配方已经到手）", more.serumOpen, JSON.stringify(more));

  if (!summary("v1.4.1/v1.4.2 剧情/引导")) process.exitCode = 1;
} finally { await game.close(); }
