// v1.4.2 文本/新手引导验收：文案口径 + 引导触发 + 排队 + 装备首触
// 用法：$env:GAME_DIR="D:\Work\重建僵尸大陆\v1.4.2"; $env:GAME_FILE="game_v1.4.2.html"
//   node scripts/cdp_v142_story_check.mjs
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8032, debugPort: 9372, query: "?test=1&seed=12345" });
const { check, summary } = createChecker();
try {
  await game.clickStart();
  await sleep(300);

  const copy = await game.eval(`(() => {
    const T = window.__test;
    return {
      keys: Object.keys(T.ONBOARD_LINES).length,
      l2: T.ONBOARD_LINES[2].text, l4: T.ONBOARD_LINES[4].text, l5: T.ONBOARD_LINES[5].text,
      l6: T.ONBOARD_LINES[6].text, l8: T.ONBOARD_LINES[8], l9: T.ONBOARD_LINES[9].text,
      l13: T.ONBOARD_LINES[13].text, l13btn: T.ONBOARD_LINES[13].btn,
      act2: T.PROLOGUE_ACTS[1].body, act3: T.PROLOGUE_ACTS[2].body,
      routes: T.PROLOGUE_ACTS[2].routes.map(r => r.t + '|' + r.b),
      hq: T.STORY_NODES.hqStart.text, city: T.STORY_NODES.cityhallReady.text,
      esc: T.ENDINGS.escape.body, tech: T.ENDINGS.tech.body,
      guide: T.GUIDE_SECTIONS.map(g => g.title + '|' + g.body).join('\\n'),
      tut: T.TUTORIAL_BY_DAY.map(t => t.title + '|' + t.hint).join('\\n'),
      policeName: T.BUILDINGS.police.name,
      html: document.documentElement.innerHTML
    };
  })()`);

  check("① 13 条引导台词（含装备首触）", copy.keys === 13 && /物品栏/.test(copy.l13) && copy.l13btn === "物品栏", `keys=${copy.keys}`);
  check("① 第2步不让点树林/废墟（灰色或模糊格）", /灰色\/模糊/.test(copy.l2) && !/树林/.test(copy.l2), copy.l2);
  check("① 第4步补上「清完还得再侦察」", /清完还得再侦察/.test(copy.l4) && /已侦察的格清完/.test(copy.l4), copy.l4);
  check("① 第5步不再说「搜完就空了」", !/搜完就空/.test(copy.l5) && /📭/.test(copy.l5), copy.l5);
  check("① 第5步口径统一为「已侦察且已清空」", /已侦察且已清空/.test(copy.l5), copy.l5);
  check("① 装备首触补「其他加一项属性」", /其他加一项属性/.test(copy.l13), copy.l13);
  check("① 第6步驻扎可取消/不耗行动", /取消驻扎/.test(copy.l6) && /不耗行动点/.test(copy.l6), copy.l6);
  check("① 第8步科研改白露、研究员涨点", copy.l8.who === "白露" && /研究员的科研点/.test(copy.l8.text), JSON.stringify(copy.l8));
  check("① 第9步瞭望塔 3×3", /3×3/.test(copy.l9) && /含本格/.test(copy.l9), copy.l9);

  check("② 幕二改成三处据点", /三处能落脚/.test(copy.act2) && !/三层住宅/.test(copy.act2), copy.act2);
  check("② 幕三「这里是隔离区」", /这里是隔离区/.test(copy.act3), copy.act3);
  check("② 治愈线路卡补「拼出配方」", copy.routes.some(r => /拼出配方/.test(r)), JSON.stringify(copy.routes));
  check("② 三张路卡各补一句取舍", copy.routes.some(r => /一直清、一直守/.test(r)) && copy.routes.some(r => /还得守住研究所/.test(r)) && copy.routes.some(r => /守卫最硬/.test(r)), JSON.stringify(copy.routes));
  check("② 总部开打改为「攻克它要十天」", /攻克它要十天/.test(copy.hq) && !/守住十天/.test(copy.hq), copy.hq);
  check("② 市政厅节点点到任意已控制格", /已控制格/.test(copy.city) && /市政厅/.test(copy.city), copy.city);
  check("② 逃离结局改为「活着的人都上了机」", /活着的人都上了机/.test(copy.esc) && !/四个人都/.test(copy.esc), copy.esc);
  check("② 治愈结局改研究所", /研究所里/.test(copy.tech), copy.tech);
  check("③ 81/120/145 标明三档守卫战力", /三档守卫战力 81\/120\/145/.test(copy.guide), "");
  check("③ 统一「警局」", copy.policeName === "警局" && !/警察局/.test(copy.html), copy.policeName);
  check("③ 地图说明区分最外圈与核心边线", /最外圈 40 格是地图树林/.test(copy.guide) && /核心 9×9 的边线/.test(copy.guide), "");
  check("③ 指引统一「已侦察且已清空」", /已侦察且已清空/.test(copy.guide) && !/清空\+侦察|清完\+侦察/.test(copy.guide + copy.tut), "");

  // ④ 点击基地格不推进第3步；点是灰色/模糊可侦察格才推进
  const pick = await game.eval(`(() => {
    const T = window.__test, s = T.state();
    window.onboardDismiss(); T.closeModal();
    s.onboardSeen = {}; s.onboardDone = false;
    T.onboardTest.start();
    T.onboardTest.fire("pickSurvivor");
    const base = s.map.find(c => c.isBase);
    document.querySelector('.cell[data-cid="' + base.id + '"]').click();
    const afterBase = !!s.onboardSeen[3];
    const target = s.map.find(c => c.type !== 'occupied' && c.type !== 'forest' && c.type !== 'ruins' && !c.scouted && T.visibilityOf(c) !== 'hidden');
    document.querySelector('.cell[data-cid="' + target.id + '"]').click();
    const afterTarget = !!s.onboardSeen[3];
    const tip = (document.getElementById('onboard-tip') || {}).innerText || '';
    return { afterBase, afterTarget, tip: tip.slice(0, 120), targetType: target.type };
  })()`);
  check("④ 点基地格不推进第3步", pick.afterBase === false, JSON.stringify(pick));
  check("④ 点未侦察可侦察格才出现第3步（侦察）", pick.afterTarget === true && /侦察/.test(pick.tip), JSON.stringify(pick));

  // ⑤ 主线进行中机制提示排队，不覆盖主线；主线结束后补播
  const queue = await game.eval(`(async () => {
    const T = window.__test, s = T.state();
    window.onboardDismiss(); T.closeModal();
    s.onboardSeen = {}; s.onboardDone = false;
    T.onboardTest.start();
    T.onboardTest.fire("station");
    const queued = !s.onboardSeen[6];
    ["pickSurvivor", "pickCell", "scout", "attack"].forEach(k => T.onboardTest.fire(k));
    const stillQueued = !s.onboardSeen[6];
    const mainTip = (document.getElementById('onboard-tip') || {}).innerText || '';
    const mainTipHasStation = /驻扎只负责防守/.test(mainTip);
    T.onboardTest.fire("scavenge");
    const afterMain = { done: s.onboardDone, seen6: !!s.onboardSeen[6], seen12: !!s.onboardSeen[12] };
    await new Promise(r => setTimeout(r, 4200));
    const tipAfterWait = (document.getElementById('onboard-tip') || {}).innerText || '';
    return { queued, stillQueued, mainTipHasStation, afterMain, seen6AfterWait: !!s.onboardSeen[6], tipAfterWait: tipAfterWait.slice(0, 120) };
  })()`);
  check("⑤ 主线进行中机制提示排队、不覆盖主线", queue.queued && queue.stillQueued && !queue.mainTipHasStation, JSON.stringify(queue));
  check("⑤ 主线结束后机制提示补播", queue.afterMain.done && queue.afterMain.seen12 && queue.seen6AfterWait && /驻扎只负责防守/.test(queue.tipAfterWait), JSON.stringify(queue));

  // ⑥ 装备首触（教程结束后）
  const equip = await game.eval(`(() => {
    const T = window.__test, s = T.state();
    window.onboardDismiss(); T.closeModal();
    s.onboardSeen = {}; s.onboardDone = true;
    T.onboardEvent("equip");
    const tip = (document.getElementById('onboard-tip') || {}).innerText || '';
    return { seen: !!s.onboardSeen[13], tip: tip.slice(0, 120) };
  })()`);
  check("⑥ 装备首次获得触发机制提示", equip.seen && /物品栏/.test(equip.tip), JSON.stringify(equip));

  if (!summary("v1.4.2 文本/引导")) process.exitCode = 1;
} finally { await game.close(); }
