// v1.5.0 M1 检查（01/04、17、19、21、03、06、23、09）
// 用法：node scripts/cdp_v150_m1_check.mjs
import fs from "fs";
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const HTML_PATH = "D:\\Work\\重建僵尸大陆\\v1.5.0\\game_v1.5.0.html";
const game = await openGame({
  dir: "D:\\Work\\重建僵尸大陆\\v1.5.0",
  file: "game_v1.5.0.html",
  servePort: 8052, debugPort: 9392, query: "?test=1&seed=20261227"
});
const { check, summary } = createChecker();
try {
  // ---------- 静态：01/04 自动旧教程已删 ----------
  const src = fs.readFileSync(HTML_PATH, "utf8");
  check("01/04 nextDay 自动旧教程块已删除（无 lastTutorialDay 判定）",
    !src.includes("state.lastTutorialDay !== state.day") && !src.includes("state.day >= 2 && state.day <= 10"),
    "剩余 lastTutorialDay 引用：" + (src.match(/lastTutorialDay/g) || []).length);
  const tutFn = src.slice(src.indexOf("function openTutorial()"), src.indexOf("function openTutorial()") + 2500);
  check("01/04 openTutorial 不再渲染 GUIDE_SECTIONS",
    !tutFn.includes("GUIDE_SECTIONS") && !tutFn.includes("背景与机制") && tutFn.includes("操作速查"),
    "片段长度 " + tutFn.length);

  // 页面内 helper
  await game.eval(`(() => {
    window.__m1 = {
      modalOpen(){ return document.getElementById('modal-mask').style.display !== 'none'; },
      modalText(){ return this.modalOpen() ? document.getElementById('modal').textContent : ''; },
      async drain(limit){
        const texts = [];
        for (let i = 0; i < (limit || 8); i++) {
          await new Promise(r => setTimeout(r, 160));
          if (!this.modalOpen()) break;
          texts.push(this.modalText());
          window.game.closeModal();
        }
        return texts;
      },
      reset(){ const T = window.__test; T.closeModal(); T.clearPendingHints(); T.resetGuideProgress(); },
      fresh(){ const T = window.__test; T.closeModal(); T.clearPendingHints(); return T.newGame(1, { team: 'official' }); },
      pickCell(){ const st = window.__test.state(); return st.map.find(c => !c.isBase && c.type === 'zombie' && c.id > 0); }
    };
  })()`);

  // ---------- 01/04：手动入口内容 ----------
  const tut = await game.eval(`(() => {
    window.__m1.fresh();
    window.game.openTutorial();
    const m = document.getElementById('modal');
    return { title: (m.querySelector('h3') || {}).textContent || '', text: m.textContent };
  })()`);
  check("01/04 手动「剧情/指引」= 本关引导 + 操作速查（无三条结局/背景机制）",
    tut.text.includes("本关引导") && tut.text.includes("操作速查") && !tut.text.includes("三条结局") && !tut.text.includes("背景与机制"),
    tut.title + " | " + tut.text.slice(0, 80));

  // ---------- 17：机制首触卡提前到选中格子时 ----------
  const tips = await game.eval(`(() => {
    const T = window.__test;
    const out = {};
    function one(label, building, pending) {
      window.__m1.reset();
      const st = window.__m1.fresh();
      const c = window.__m1.pickCell();
      Object.assign(c, { scouted: true, cleared: true, zombie: 0, building: building || null, pendingRenovation: false, damaged: false });
      if (pending) { c.type = 'occupied'; c.building = 'housing'; c.pendingRenovation = true; }
      const s = st.survivors[0]; s.actedToday = false; s.task = null;
      st.selectedSurvivorIds = [s.id];
      T.renderAll();
      const el = document.querySelector('.cell[data-cid="' + c.id + '"]');
      if (!el) { out[label] = { error: 'no cell element' }; return; }
      el.click();
      out[label] = { open: window.__m1.modalOpen(), title: (document.getElementById('modal').querySelector('h3') || {}).textContent || '', text: window.__m1.modalText() };
    }
    one('farm', 'farm');
    one('tower', 'watchtower');
    one('police', 'police');
    one('lab', 'lab');
    one('workshop', 'workshop');
    one('build', null);
    one('station', 'housing');
    one('renovate', null, true);
    return out;
  })()`);
  check("17 农场：点开即弹种植提示", tips.farm.open && tips.farm.text.includes("种出口粮") && tips.farm.text.includes("点「种植」"), JSON.stringify(tips.farm.title));
  check("17 瞭望塔：选中即弹提示", tips.tower.open && tips.tower.text.includes("瞭望塔") && tips.tower.text.includes("2 天"), tips.tower.title);
  check("17 警局：选中即弹提示", tips.police.open && tips.police.text.includes("警局"), tips.police.title);
  check("17 研究所：选中即弹提示", tips.lab.open && tips.lab.text.includes("研究所"), tips.lab.title);
  check("17 工作间：选中即弹支线研发", tips.workshop.open && tips.workshop.text.includes("支线研发"), tips.workshop.title);
  check("17 荒地改建：选中即弹建造提示", tips.build.open && tips.build.text.includes("改建与改造"), tips.build.title);
  check("17 已建建筑：选中即弹驻扎提示", tips.station.open && tips.station.text.includes("驻扎"), tips.station.title);
  check("17 残骸：选中即弹翻新提示", tips.renovate.open && tips.renovate.text.includes("残骸翻新"), tips.renovate.title);

  const plantFlow = await game.eval(`(async () => {
    window.__m1.reset();
    const st = window.__m1.fresh();
    const c = window.__m1.pickCell();
    Object.assign(c, { scouted: true, cleared: true, zombie: 0, building: 'farm', type: 'zombie', damaged: false });
    const s = st.survivors[0]; s.actedToday = false; s.task = null;
    st.selectedSurvivorIds = [s.id]; st.selectedSurvivorId = s.id;
    window.__test.renderAll();
    document.querySelector('.cell[data-cid="' + c.id + '"]').click();
    const before = window.__m1.modalText();
    window.game.closeModal();
    await new Promise(r => setTimeout(r, 160));
    window.game.plantMenu();
    await new Promise(r => setTimeout(r, 160));
    return { before, afterOpen: window.__m1.modalOpen(), afterText: window.__m1.modalText(), task: s.task && s.task.type };
  })()`);
  check("17 先提示再点种植：点完后不再补弹、任务已开始",
    plantFlow.before.includes("种出口粮") && plantFlow.afterOpen === false && plantFlow.task === "plant",
    JSON.stringify({ afterOpen: plantFlow.afterOpen, task: plantFlow.task }));

  // ---------- 19：事件选择后结果卡 ----------
  const evRes = await game.eval(`(() => {
    const T = window.__test;
    window.__m1.reset(); const st = window.__m1.fresh();
    st.food = 0;
    window.game.eventChoice('doctor', 'yes');
    const a = { title: (document.getElementById('modal').querySelector('h3') || {}).textContent || '', text: window.__m1.modalText(), open: window.__m1.modalOpen() };
    window.__m1.reset(); window.__m1.fresh();
    window.game.eventChoice('doctor', 'no');
    const b = { text: window.__m1.modalText(), open: window.__m1.modalOpen() };
    window.__m1.reset(); window.__m1.fresh();
    window.game.entryChoice('warehouse', 'pos', 'B');
    const c = { title: (document.getElementById('modal').querySelector('h3') || {}).textContent || '', text: window.__m1.modalText(), open: window.__m1.modalOpen() };
    return { a, b, c, logHas: window.__test.state().log.some(e => e.msg.includes('婉拒了流浪医生')) };
  })()`);
  check("19 医生·资源不足：结果卡说明缺什么", evRes.a.open && evRes.a.text.includes("结果") && evRes.a.text.includes("食物或药品不足"), evRes.a.title);
  check("19 医生·婉拒：也有结果卡", evRes.b.open && evRes.b.text.includes("婉拒了流浪医生"), evRes.b.text);
  check("19 进驻事件：选择后弹结果卡", evRes.c.open && evRes.c.text.includes("只拿走了食物 +6"), evRes.c.title);

  // 19 延迟效果：上一回放过尸群 → 下一波真正多来 1 只
  const siegeDelay = await game.eval(`(async () => {
    const st = window.__m1.fresh();
    st.day = 4; st.siege.nextIn = 1; st.siege.extraNext = 1;
    window.game.nextDay();
    const texts = await window.__m1.drain(8);
    return { texts, extraNext: st.siege.extraNext, wave: st.siege.wave };
  })()`);
  check("19 延迟效果：警讯应验在下一波补结果卡",
    siegeDelay.texts.some(t => t.includes("警讯应验") && t.includes("多来了 1 只")) && siegeDelay.extraNext === 0,
    "extraNext=" + siegeDelay.extraNext + " wave=" + siegeDelay.wave + " cards=" + siegeDelay.texts.length);

  // 19 延迟效果：外出探路归来
  const lostDelay = await game.eval(`(async () => {
    const st = window.__m1.fresh();
    st.siege.nextIn = 99;
    const s = st.survivors[1] || st.survivors[0];
    s.awayDays = 1; s.awayEvent = 'lost';
    window.game.nextDay();
    const texts = await window.__m1.drain(8);
    return { texts, awayDays: s.awayDays, awayEvent: s.awayEvent || null, inv: (st.inventory || []).length };
  })()`);
  check("19 延迟效果：探路归来补结果卡",
    lostDelay.texts.some(t => t.includes("探路归来") && t.includes("带回")) && lostDelay.awayDays === 0,
    "cards=" + lostDelay.texts.length + " inv=" + lostDelay.inv);

  // ---------- 21：自动续轮收获弹窗 ----------
  const harvest = await game.eval(`(async () => {
    const T = window.__test;
    const st = window.__m1.fresh();
    st.food = 20; st.siege.nextIn = 99;
    const cells = st.map.filter(c => !c.isBase && c.type === 'zombie').slice(0, 2);
    cells.forEach((c) => Object.assign(c, { scouted: true, cleared: true, zombie: 0, building: 'farm', type: 'zombie', damaged: false }));
    const ss = st.survivors.slice(0, 2);
    ss.forEach((s, i) => { s.actedToday = true; s.assignedCell = cells[i].id; s.task = { type: 'plant', cellId: cells[i].id, daysLeft: 1, totalDays: 3, round: 2 }; });
    window.game.nextDay();
    const texts = await window.__m1.drain(6);
    return { texts, farms: cells.length };
  })()`);
  check("21 第 2 轮自动续轮：合并一张弹窗",
    harvest.texts.some(t => t.includes("农田收获") && t.includes("2 块农田") && t.includes("以后每轮也提醒")),
    "cards=" + harvest.texts.length);

  const harvestPref = await game.eval(`(async () => {
    const T = window.__test;
    const p1 = T.levelProgress();
    T.game.setHarvestTipPref(false);
    const p2 = T.levelProgress().prefs.harvestTip;
    window.__m1.reset(); const st = window.__m1.fresh();
    st.food = 20; st.siege.nextIn = 99;
    const c = window.__m1.pickCell();
    Object.assign(c, { scouted: true, cleared: true, zombie: 0, building: 'farm', type: 'zombie', damaged: false });
    const s = st.survivors[0]; s.actedToday = true; s.task = { type: 'plant', cellId: c.id, daysLeft: 1, totalDays: 3, round: 2 };
    window.game.nextDay();
    const texts = await window.__m1.drain(6);
    return { before: p1.prefs.harvestTip, after: p2, texts };
  })()`);
  check("21 取消勾选后不再弹、偏好写入全局进度",
    harvestPref.before === true && harvestPref.after === false && !harvestPref.texts.some(t => t.includes("农田收获")),
    JSON.stringify({ before: harvestPref.before, after: harvestPref.after, cards: harvestPref.texts.length }));

  const round1 = await game.eval(`(async () => {
    window.__m1.reset(); window.__test.game.setHarvestTipPref(true);
    const st = window.__m1.fresh();
    st.food = 20; st.siege.nextIn = 99;
    const c = window.__m1.pickCell();
    Object.assign(c, { scouted: true, cleared: true, zombie: 0, building: 'farm', type: 'zombie', damaged: false });
    const s = st.survivors[0]; s.actedToday = true; s.task = { type: 'plant', cellId: c.id, daysLeft: 1, totalDays: 3, round: 1 };
    window.game.nextDay();
    const texts = await window.__m1.drain(6);
    return { texts };
  })()`);
  check("21 第 1 轮手动种植不弹收获窗口", !round1.texts.some(t => t.includes("农田收获")), "cards=" + round1.texts.length);

  // ---------- 03：突袭一步执行 ----------
  const ambush = await game.eval(`(async () => {
    window.__m1.reset(); const st = window.__m1.fresh();
    const c = window.__m1.pickCell();
    const base = st.map.find(x => x.isBase && x.type === 'occupied');
    st.siege.activeGroups.push({ cellId: c.id, power: 20, moveEvery: 1, moveTimer: 0, targetCellId: base.id });
    const s = st.survivors[0]; s.actedToday = false; s.task = null; s.attack = 200;
    st.selectedSurvivorIds = [s.id]; st.selectedCellId = c.id;
    window.__m1.reset();
    window.__test.renderAll();
    const el = document.querySelector('.cell[data-cid="' + c.id + '"]');
    el.click();
    const tip = window.__m1.modalText();
    window.game.closeModal();
    await new Promise(r => setTimeout(r, 160));
    window.__test.renderAll();
    const info = document.getElementById('selection-info').textContent;
    const btns = [...document.querySelectorAll('#selection-info button')].map(b => b.textContent);
    const ambBtn = [...document.querySelectorAll('#selection-info button')].find(b => b.textContent.includes('突袭'));
    if (ambBtn) ambBtn.click();
    await new Promise(r => setTimeout(r, 150));
    const log0 = st.log[0] && st.log[0].msg;
    return { tip, info, btns, modalAfter: window.__m1.modalOpen(), acted: s.actedToday, log0 };
  })()`);
  check("03 选中尸群格：首触引导提示尸群", ambush.tip.includes("尸群") && ambush.tip.includes("突袭"), ambush.tip.slice(0, 40));
  check("03 右侧栏逐只列出（成功率 + 突袭（%））；无旧的查看/突袭弹窗按钮",
    ambush.info.includes("成功率") && ambush.btns.some(b => b.includes("突袭（")) && !ambush.btns.some(b => b.includes("查看攻城僵尸") || b.includes("突袭尸群（")),
    JSON.stringify(ambush.btns.slice(0, 6)));
  check("03 点一次直接执行：无二次确认弹窗、耗当天行动、有日志",
    ambush.modalAfter === false && ambush.acted === true && !!ambush.log0 && ambush.log0.includes("突袭"),
    JSON.stringify({ modalAfter: ambush.modalAfter, acted: ambush.acted, log0: ambush.log0 }));

  // ---------- 06：清除不给物资；已清未侦察格侦察顺带搜刮 ----------
  const clear = await game.eval(`(() => {
    window.__m1.reset(); const st = window.__m1.fresh();
    const c = window.__m1.pickCell();
    Object.assign(c, { scouted: true, cleared: false, zombie: 1, lootFood: 10, building: null, type: 'zombie' });
    st.mat = 0; st.stats.attack = 0;
    const s = st.survivors[0]; s.actedToday = false; s.task = null;
    st.selectedSurvivorIds = [s.id]; st.selectedCellId = c.id;
    window.game.attack();
    return { mat: st.mat, cleared: c.cleared, lootFood: c.lootFood, logs: st.log.slice(0, 6).map(e => e.msg), hasMatLog: st.log.some(e => e.msg.includes('回收建材') || e.msg.includes('清除获得建材')) };
  })()`);
  check("06 清除成功不给建材、日志明确要搜刮",
    clear.cleared === true && clear.mat === 0 && clear.hasMatLog === false && clear.logs.some(m => m.includes("清除不带回物资")),
    JSON.stringify({ mat: clear.mat, logs: clear.logs.slice(0, 3) }));

  const scoutLoot = await game.eval(`(() => {
    window.__m1.reset(); const st = window.__m1.fresh();
    const c = st.map.find(m => !m.isBase && m.type === 'zombie' && window.__test.visibilityOf(m) !== 'hidden');
    Object.assign(c, { scouted: false, cleared: true, zombie: 0, lootFood: 12, building: null, type: 'zombie', searchCount: 0, matRolled: true });
    st.stats.scout = 0; st.food = 10; st.mat = 0;
    const s = st.survivors[0]; s.actedToday = false; s.task = null;
    st.selectedSurvivorIds = [s.id]; st.selectedSurvivorId = s.id; st.selectedCellId = c.id;
    window.game.scout();
    const first = { scouted: c.scouted, food: st.food, loot: c.lootFood, searchCount: c.searchCount, logs: st.log.slice(0, 8).map(e => e.msg) };
    const n = st.log.length; const lootBefore = c.lootFood; const countBefore = c.searchCount;
    window.game.scout();
    const second = { logGrew: st.log.length !== n, lootSame: c.lootFood === lootBefore, countSame: c.searchCount === countBefore };
    return { first, second };
  })()`);
  check("06 已清未侦察格首次侦察成功顺带搜刮一次",
    scoutLoot.first.scouted === true && scoutLoot.first.loot < 12 && scoutLoot.first.logs.some(m => m.includes("顺带搜刮")),
    JSON.stringify({ loot: scoutLoot.first.loot, food: scoutLoot.first.food }));
  check("06 同一格再次侦察不重复搜刮（已侦察格 scout 直接返回）",
    scoutLoot.second.logGrew === false && scoutLoot.second.lootSame === true && scoutLoot.second.countSame === true,
    JSON.stringify(scoutLoot.second));

  // ---------- 23：瞭望塔 2 天 1 格；无未知格禁用 ----------
  const tower = await game.eval(`(async () => {
    window.__m1.reset(); const st = window.__m1.fresh();
    const c = window.__m1.pickCell();
    Object.assign(c, { scouted: true, cleared: true, zombie: 0, building: 'watchtower', type: 'zombie', damaged: false });
    const s = st.survivors[0]; s.actedToday = false; s.task = null;
    st.selectedSurvivorIds = [s.id]; st.selectedSurvivorId = s.id; st.selectedCellId = c.id;
    const target = window.__test.towerScoutUnknown(c);
    window.game.scoutMenu();
    const taskDays = s.task && s.task.daysLeft, taskTotal = s.task && s.task.totalDays, taskTarget = s.task && s.task.targetCellId;
    const unBefore = st.map.filter(m => !m.scouted && m.type === 'zombie').length;
    s.task.daysLeft = 1; st.siege.nextIn = 99;
    window.game.nextDay();
    const unAfter = st.map.filter(m => !m.scouted && m.type === 'zombie').length;
    const targetScouted = target ? target.scouted : null;
    // 无未知格 -> 禁用
    st.map.forEach(m => { m.scouted = true; });
    st.siege.nextIn = 99;
    window.__test.renderAll();
    const btn = [...document.querySelectorAll('#selection-info button')].find(b => b.textContent.trim() === '侦察');
    return { taskDays, taskTotal, taskTarget, targetId: target && target.id, unBefore, unAfter, targetScouted, disabled: btn ? btn.disabled : null, btnTitle: btn ? btn.title : null };
  })()`);
  check("23 瞭望塔任务 2 天、指向最近的 1 个未知格",
    tower.taskDays === 2 && tower.taskTotal === 2 && tower.taskTarget === tower.targetId && tower.unBefore - tower.unAfter === 1 && tower.targetScouted === true,
    JSON.stringify(tower));
  check("23 没有未知格时侦察按钮禁用", tower.disabled === true && /附近没有值得瞭望的地方/.test(tower.btnTitle || ""), JSON.stringify({ disabled: tower.disabled, title: tower.btnTitle }));

  // ---------- 09：本关累计 3 次侦察失败，阿岩提示 ----------
  const scoutFail = await game.eval(`(() => {
    window.__m1.reset(); const st = window.__m1.fresh();
    st.stats.scout = 1; st.scoutFailCount = 2;
    const c = st.map.find(m => !m.isBase && m.type === 'zombie' && m.scouted === false && window.__test.visibilityOf(m) !== 'hidden');
    Object.assign(c, { scouted: false, cleared: false, zombie: 50, lootFood: 5, building: null, type: 'zombie' });
    const s = st.survivors[0]; s.actedToday = false; s.task = null; s.scout = 1;
    st.selectedSurvivorIds = [s.id]; st.selectedSurvivorId = s.id; st.selectedCellId = c.id;
    const orig = Math.random; Math.random = () => 0.999;
    window.game.scout();
    Math.random = orig;
    return { count: st.scoutFailCount, open: window.__m1.modalOpen(), text: window.__m1.modalText(), seen: !!window.__test.guideSeen().tip_scoutFail };
  })()`);
  check("09 第 3 次侦察失败弹阿岩提示（多选 + 瞭望塔）",
    scoutFail.count === 3 && scoutFail.open && scoutFail.text.includes("侦察失手") && scoutFail.text.includes("瞭望塔") && scoutFail.seen === true,
    JSON.stringify({ count: scoutFail.count, open: scoutFail.open, seen: scoutFail.seen }));

  const towerAll = await game.eval(`(() => {
    const T = window.__test;
    const has = [1,2,3,4,5].map(id => T.buildKeysForLevel(id).includes('watchtower'));
    return { has };
  })()`);
  check("09/23 五关建筑表都能建瞭望塔", towerAll.has.every(Boolean), JSON.stringify(towerAll.has));

  await sleep(120);
} catch (e) {
  check("M1 异常", false, e.message + "\n" + (e.stack || "").slice(0, 400));
} finally {
  const ok = summary("cdp_v150_m1_check");
  await game.close();
  process.exit(ok ? 0 : 1);
}
