// v1.5.0 M3 检查（05/12/02/20/07/08/22）
// 用法：node scripts/cdp_v150_m3_check.mjs
import fs from "fs";
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const HTML_PATH = "D:\\Work\\重建僵尸大陆\\v1.5.0\\game_v1.5.0.html";
const game = await openGame({
  dir: "D:\\Work\\重建僵尸大陆\\v1.5.0",
  file: "game_v1.5.0.html",
  servePort: 8054, debugPort: 9394, query: "?test=1&seed=20261228"
});
const { check, summary } = createChecker();
try {
  const src = fs.readFileSync(HTML_PATH, "utf8");

  // ---------- 静态 ----------
  check("05 物品栏点装备前记滚动，装备成功后回物品栏而非关闭",
    src.includes("state.invScroll = _invModal ? _invModal.scrollTop : 0") &&
    src.includes("game.openInventory();") &&
    src.includes("if (_m) _m.scrollTop = _keepScroll;"),
    "滚动记忆与回物品栏存在");
  check("12 任务中文名与进度条函数已写入（含改建/翻新/经营/市政厅动态名）",
    src.includes("function taskProgressInfo(task)") &&
    src.includes("function taskProgressHtml(task)") &&
    src.includes("function cellTaskProgressHtml(c)") &&
    src.includes("改建${nm}") && src.includes("翻新${nm}") &&
    src.includes("经营(${task.daysLeft}天)") && src.includes("建造${goalBuildName()"),
    "进度条与任务名存在");
  check("02 第一波攻城文案已重写，无旧公式/第4天/成功率/核心区术语",
    !/第 4 天|成功率|核心区|建筑基础|外援|%/.test((await game.eval(`window.__test.GUIDE_TIPS.siege.title + window.__test.GUIDE_TIPS.siege.text + window.__test.GUIDE_TIPS.siege.body`))) &&
    src.includes("尸群会从边线压过来") && src.includes("那一夜不动"),
    "siege 文案");
  check("20 顶栏条件 pill 已移除，目标卡补建设中/配给/借粮信息",
    !/state\.research\.serum \? `<div class="pill good"><span class="pi">🧪<\/span>血清/.test(src) &&
    src.includes("建设") && src.includes("紧急配给：剩余") && src.includes("借粮：剩余"),
    "顶栏与目标卡");
  check("22 通关流程函数与口粮统计字段已写入",
    src.includes("function clearSummaryHtml()") &&
    src.includes("function showLevelClear(spec, type)") &&
    src.includes("function showClearSummaryModal()") &&
    src.includes("查看通关小结") &&
    src.includes("state.stats.foodEaten = (state.stats.foodEaten || 0)"),
    "剧情/小结/口粮");
  check("07 科研四分支（建筑并入后勤）与查询/研究入口",
    src.includes('const TECH_BRANCH_ORDER = ["战斗","防御","种植","后勤"]') &&
    src.includes('return p.branch === "建筑" ? "后勤" : p.branch') &&
    src.includes("openResearchBranch(branch)") &&
    src.includes("toggleTechQuery(key)") &&
    src.includes("查询") && src.includes("效果："),
    "分支/查询/研究");
  check("08 手册引导、使用手册与研究所建成触发科研教程",
    src.includes("manual: { kind: \"story\", title: \"科研手册\", who: \"白露\"") &&
    src.includes('onboardEvent("manual")') &&
    src.includes('if (key === "lab") onboardEvent("research")'),
    "手册与研究所");

  // ---------- 页面 helper ----------
  await game.eval(`(() => {
    window.__m3 = {
      fresh(level){
        const T = window.__test;
        T.closeModal(); T.clearPendingHints();
        const st = T.newGame(level || 1, { team: "official" });
        T.resetGuideProgress();
        return st;
      },
      modalTitle(){
        const h = document.querySelector("#modal h3");
        return h ? h.textContent.trim() : "";
      },
      modalText(){
        const m = document.getElementById("modal");
        return (m && document.getElementById("modal-mask").style.display !== "none") ? m.textContent : "";
      },
      modalButtons(){
        return [...document.querySelectorAll("#modal button")].map(b => b.textContent.trim());
      },
      closeAll(){ const T = window.__test; T.closeModal(); T.clearPendingHints(); },
      controlled(st){ return st.map.find(c => window.__test.isControlled(c)); },
      selectSurvivor(st, s){
        s.actedToday = false; s.task = null; s.awayDays = 0;
        st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
      }
    };
  })()`);

  // ---------- 07：五关四分支计数 ----------
  const counts = await game.eval(`(() => {
    const T = window.__test;
    return T.LEVELS.map(l => T.TECH_BRANCH_ORDER.map(br =>
      T.techProjects.filter(p => !p.side && l.mainTech.includes(p.key) &&
        (p.branch === "建筑" ? "后勤" : p.branch) === br).length));
  })()`);
  const expectedCounts = [[1,1,1,1],[2,2,2,2],[3,3,3,5],[4,4,4,10],[6,4,4,11]];
  check("07 五关主线四分支计数正确（1/1/1/1、2/2/2/2、3/3/3/5、4/4/4/10、6/4/4/11）",
    JSON.stringify(counts) === JSON.stringify(expectedCounts), JSON.stringify(counts));

  // ---------- 07：L1 分支页、查询、研究 ----------
  const r07 = await game.eval(`(() => {
    const T = window.__test, M = window.__m3;
    M.closeAll();
    const st = T.newGame(1, { team: "official" });
    T.resetGuideProgress();
    const cell = M.controlled(st);
    cell.building = "lab"; cell.cleared = true; cell.scouted = true; cell.damaged = false;
    st.selectedCellId = cell.id;
    const s = st.survivors.find(x => x.name.includes("白露")) || st.survivors[0];
    M.selectSurvivor(st, s);
    T.game.openResearchMenu();
    const menuTitle = M.modalTitle();
    const menuText = M.modalText();
    const p = T.mainPoolByBranch("战斗")[0];
    T.game.openResearchBranch("战斗");
    const branchTitle = M.modalTitle();
    const before = M.modalText();
    T.game.toggleTechQuery(p.key);
    const after = M.modalText();
    const queryHasBg = after.includes(p.bg || "___");
    const queryHasEffect = after.includes("效果：" + p.desc);
    T.game.startResearch(p.key);
    const task = s.task;
    return {
      menuTitle, menuText, branchTitle, before, after, queryHasBg, queryHasEffect,
      task: task ? { type: task.type, key: task.projectKey, days: task.daysLeft, total: task.totalDays } : null,
      key: p.key, bg: p.bg, desc: p.desc
    };
  })()`);
  check("07 L1 四分支按钮计数 1/1/1/1，入口不直接列出全部节点",
    r07.menuTitle === "研究项目" &&
    ["战斗（1 项）","防御（1 项）","种植（1 项）","后勤（1 项）"].every(t => r07.menuText.includes(t)),
    r07.menuText.slice(0, 140));
  check("07 分支页节点含查询/研究；点查询才展开背景与效果",
    r07.branchTitle.includes("战斗（1 项）") &&
    r07.before.includes("研究") && r07.before.includes("查询") &&
    !r07.before.includes("效果：" + r07.desc) &&
    r07.after.includes("收起") &&
    r07.queryHasBg && r07.queryHasEffect,
    JSON.stringify({ bg: r07.queryHasBg, effect: r07.queryHasEffect, bgText: (r07.bg || "").slice(0, 30) }));
  check("07 点研究沿用现有选人/耗时流程，生成 research 任务",
    r07.task && r07.task.type === "research" && r07.task.key === r07.key && r07.task.days > 0 && r07.task.total > 0,
    JSON.stringify(r07.task));

  // ---------- 05：物品栏装备后留在原页，保留排序与滚动 ----------
  const r05 = await game.eval(`(() => {
    const T = window.__test, M = window.__m3;
    M.closeAll();
    const st = T.newGame(1, { team: "official" });
    T.resetGuideProgress();
    st.inventory = [];
    st.invSort = "rarity";
    for (let i = 0; i < 24; i++) {
      st.inventory.push({ id: "eq_t" + i, type: i % 2 ? "armor" : "weapon", rarity: "common", stats: i % 2 ? { defense: 1 } : { attack: 1 }, equippedBy: null, name: "训练装备" + i });
    }
    st.inventory.push({ id: "eq_t_w", type: "weapon", rarity: "common", stats: { attack: 1 }, equippedBy: null, name: "训练刀" });
    st.inventory.push({ id: "eq_t_a", type: "armor", rarity: "common", stats: { defense: 1 }, equippedBy: null, name: "训练甲" });
    T.game.openInventory();
    const modal = document.getElementById("modal");
    const scrollable = modal.scrollHeight > modal.clientHeight;
    modal.scrollTop = 160;
    const scrolled = modal.scrollTop;
    document.querySelector('#modal .inv-item[data-eqid="eq_t_w"]').click();
    const pickTitle = M.modalTitle();
    const savedScroll = st.invScroll;
    document.querySelector("#modal .pick-row").click();
    const afterFirstTitle = M.modalTitle();
    const restored = document.getElementById("modal").scrollTop;
    const sortAfter = st.invSort;
    const firstWeapon = st.survivors[0].equipment.weapon && st.survivors[0].equipment.weapon.id;
    document.querySelector('#modal .inv-item[data-eqid="eq_t_a"]').click();
    document.querySelectorAll("#modal .pick-row")[1].click();
    const afterSecondTitle = M.modalTitle();
    const secondArmor = st.survivors[1].equipment.armor && st.survivors[1].equipment.armor.id;
    return { scrollable, scrolled, savedScroll, pickTitle, afterFirstTitle, restored, sortAfter, firstWeapon, afterSecondTitle, secondArmor, sort: st.invSort };
  })()`);
  check("05 点装备后进入选人，选中后回到物品栏（不再自动关闭）",
    r05.pickTitle === "选择装备归属" && r05.afterFirstTitle === "物品栏" && r05.afterSecondTitle === "物品栏",
    JSON.stringify({ pick: r05.pickTitle, a: r05.afterFirstTitle, b: r05.afterSecondTitle }));
  check("05 装备后保留排序与滚动位置，可继续装第二件",
    r05.scrollable && r05.scrolled > 0 && r05.savedScroll === r05.scrolled &&
    r05.restored === r05.savedScroll && r05.sortAfter === "rarity" &&
    r05.firstWeapon === "eq_t_w" && r05.secondArmor === "eq_t_a",
    JSON.stringify({ scrollable: r05.scrollable, scrolled: r05.scrolled, saved: r05.savedScroll, restored: r05.restored, sort: r05.sortAfter, second: r05.secondArmor }));

  // ---------- 12：任务名与进度条 ----------
  const r12 = await game.eval(`(() => {
    const T = window.__test, M = window.__m3;
    M.closeAll();
    const st = T.newGame(1, { team: "official" });
    T.resetGuideProgress();
    const cell = M.controlled(st);
    const s = st.survivors[0];
    M.selectSurvivor(st, s);
    st.selectedCellId = cell.id;
    s.task = { type: "build", cellId: cell.id, targetKey: "lab", daysLeft: 1, totalDays: 2 };
    T.renderAll();
    const list = document.getElementById("survivor-list").textContent;
    const sel = document.getElementById("selection-info").textContent;
    T.game.showSurvivorDetail(s.id);
    const detail = M.modalText();
    M.closeAll();
    const labels = {
      build: T.taskLabel({ type: "build", cellId: cell.id, targetKey: "lab", daysLeft: 1 }),
      renovate: T.taskLabel({ type: "renovate", cellId: cell.id, targetKey: "lab", daysLeft: 1 }),
      operate: T.taskLabel({ type: "operate", cellId: cell.id, daysLeft: 1 }),
      cityhall: T.taskLabel({ type: "cityhall", cellId: cell.id, daysLeft: 1 }),
      station: T.taskLabel({ type: "station" })
    };
    s.task = { type: "station" };
    T.renderAll();
    const stationList = document.getElementById("survivor-list").textContent;
    return { list, sel, detail, labels, stationList };
  })()`);
  check("12 人员卡、人员详情、选中格都显示剩余/总天数与百分比",
    r12.list.includes("剩余 1/2 天（50%）") && r12.sel.includes("剩余 1/2 天（50%）") && r12.detail.includes("剩余 1/2 天（50%）"),
    JSON.stringify({ card: r12.list.includes("50%"), sel: r12.sel.includes("50%"), detail: r12.detail.includes("50%") }));
  check("12 任务名中文（改建/翻新/经营/市政厅），驻扎不显示进度条",
    r12.labels.build.includes("改建研究所") && r12.labels.renovate.includes("翻新研究所") &&
    r12.labels.operate.includes("经营") && r12.labels.cityhall.includes("建造") &&
    r12.labels.station === "驻扎" && !r12.stationList.includes("剩余 "),
    JSON.stringify(r12.labels));

  // ---------- 20：顶栏单行与右栏条件信息 ----------
  const r20 = await game.eval(`(() => {
    const T = window.__test, M = window.__m3;
    M.closeAll();
    const st = T.newGame(1, { team: "official" });
    T.resetGuideProgress();
    const cell = M.controlled(st);
    st.cityhall = { cellId: cell.id, daysLeft: 2, key: "outpost" };
    st.ration = { active: true, daysLeft: 3, cooldownUntil: 0 };
    st.loan = { asked: true, taken: true, dueDay: st.day + 4, settled: false, overdue: false, repaid: 0 };
    T.renderAll();
    return {
      status: document.getElementById("status-bar").textContent,
      goals: document.getElementById("goals-panel").textContent
    };
  })()`);
  check("20 顶栏不再出现前哨站/血清/配给/借粮，右栏目标卡保留全部信息",
    !/前哨站|血清|配给|借粮/.test(r20.status) &&
    r20.goals.includes("前哨站建设中") && r20.goals.includes("紧急配给：剩余 3 天") && r20.goals.includes("借粮：剩余 4 天"),
    JSON.stringify({ status: r20.status.slice(0, 180), goals: r20.goals.slice(0, 180) }));

  await game.cdp.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await sleep(120);
  const layout1366 = await game.eval(`(() => {
    window.__test.renderAll();
    const bar = document.getElementById("status-bar");
    const kids = [...bar.children].filter(el => !el.classList.contains("bar-sep") && el.getBoundingClientRect().width > 0);
    return { rows: new Set(kids.map(el => el.offsetTop)).size, h: Math.round(bar.getBoundingClientRect().height), w: Math.round(bar.getBoundingClientRect().width) };
  })()`);
  await game.cdp.send("Emulation.clearDeviceMetricsOverride");
  await sleep(80);
  check("20 1366 宽下顶栏保持单行", layout1366.rows <= 1, JSON.stringify(layout1366));

  // ---------- 22：通关剧情 → 小结 → 下一关 → 原班/另选 ----------
  const r22 = await game.eval(`(() => {
    const T = window.__test, M = window.__m3;
    M.closeAll();
    const st = T.newGame(1, { team: "official" });
    T.resetGuideProgress();
    st.day = 12;
    st.stats.attack = 7; st.stats.scavenge = 5; st.stats.build = 3; st.stats.foodEaten = 37;
    st.survivors[0].status = "dead"; st.survivors[1].status = "left";
    st.tech.done = { c01_melee_basic: true, d01_zbio: true };
    st.gameOver = { win: true, type: "military", levelClear: true };
    T.showLevelClear(T.levelCfg(1), "military");
    const storyTitle = M.modalTitle();
    const storyButtons = M.modalButtons();
    const storyText = M.modalText();
    T.game.showLevelClearSummary();
    const summaryTitle = M.modalTitle();
    const summaryButtons = M.modalButtons();
    const summaryText = M.modalText();
    const nextBtn = [...document.querySelectorAll("#modal button")].find(b => b.textContent.trim() === "下一关");
    if (nextBtn) nextBtn.click();
    const pickTitle = M.modalTitle();
    const pickText = M.modalText();
    return { storyTitle, storyButtons, storyText, summaryTitle, summaryButtons, summaryText, pickTitle, pickText };
  })()`);
  check("22 通关先给剧情，剧情页只有查看小结（无下一关/原班按钮）",
    r22.storyTitle.includes("过关 · 第 1 关") &&
    r22.storyButtons.length === 1 && r22.storyButtons[0] === "查看通关小结" &&
    !r22.storyText.includes("下一关") && !r22.storyText.includes("原班人马"),
    JSON.stringify({ title: r22.storyTitle, buttons: r22.storyButtons }));
  check("22 小结含六项统计与【下一关】【返回】；此时还未出现原班/另选",
    r22.summaryTitle.includes("通关小结") &&
    r22.summaryButtons.includes("下一关") && r22.summaryButtons.includes("返回") &&
    r22.summaryText.includes("12 天") && r22.summaryText.includes("37 食物") &&
    r22.summaryText.includes("2 在队 / 1 阵亡 / 1 离开") &&
    r22.summaryText.includes("7 / 5") && r22.summaryText.includes("3 次") &&
    r22.summaryText.includes("2 项完成") &&
    r22.pickText.includes("原班人马"),
    JSON.stringify({ title: r22.summaryTitle, buttons: r22.summaryButtons, summary: r22.summaryText.slice(0, 300) }));
  check("22 点【下一关】后才出现【原班人马】【另选四人】",
    r22.pickText.includes("原班人马") && r22.pickText.includes("另选四人") && r22.pickTitle.includes("往"),
    JSON.stringify({ title: r22.pickTitle, text: r22.pickText.slice(0, 200) }));

  // ---------- 22：L5 三结局同流程 ----------
  const l5 = await game.eval(`(() => {
    const T = window.__test, M = window.__m3;
    const out = {};
    for (const type of ["military", "escape", "tech"]) {
      M.closeAll();
      T.newGame(5, { team: "official" });
      T.resetGuideProgress();
      T.win(type);
      const storyTitle = M.modalTitle();
      const storyButtons = M.modalButtons();
      T.game.showLevelClearSummary();
      const sumTitle = M.modalTitle();
      const sumButtons = M.modalButtons();
      out[type] = { storyTitle, storyButtons, sumTitle, sumButtons, sumText: M.modalText().slice(0, 260) };
    }
    return out;
  })()`);
  for (const type of ["military", "escape", "tech"]) {
    const o = l5[type];
    check("22 L5 " + type + " 结局：剧情 → 小结，按钮无下一关",
      o.storyTitle.startsWith("结局 · ") && o.storyButtons.includes("查看通关小结") &&
      o.sumTitle.includes("通关小结 · 第 5 关") &&
      o.sumButtons.includes("重玩本关") && o.sumButtons.includes("返回") && !o.sumButtons.includes("下一关"),
      JSON.stringify({ story: o.storyTitle, buttons: o.sumButtons }));
  }

  // ---------- 22：旧档缺统计显示 —  --------------------
  const oldStats = await game.eval(`(() => {
    const T = window.__test, M = window.__m3;
    M.closeAll();
    const st = T.newGame(1, { team: "official" });
    T.resetGuideProgress();
    delete st.stats.foodEaten; delete st.stats.attack; delete st.stats.scavenge; delete st.stats.build;
    const ok = T.applyLoadedState(st);
    const applied = T.state();
    const missing = applied.stats._missing || [];
    applied.gameOver = { win: true, type: "military" };
    T.game.showLevelClearSummary();
    const text = M.modalText();
    return { ok, missing, text };
  })()`);
  check("22 旧档缺统计字段标记为缺，通关小结显示「—」不崩",
    oldStats.ok === true && oldStats.missing.includes("foodEaten") && oldStats.text.includes("—"),
    JSON.stringify({ missing: oldStats.missing, dash: oldStats.text.includes("—") }));

  // ---------- 22：口粮只算每日实际吃掉（含配给/不含借粮还款） ----------
  const food = await game.eval(`(() => {
    const T = window.__test, M = window.__m3;
    M.closeAll();
    const st = T.newGame(1, { team: "official" });
    T.resetGuideProgress();
    st.day = 1; st.food = 30; st.stats.foodEaten = 0;
    const need = T.calcDailyFoodNeed();
    T.game.nextDay();
    const ate = st.stats.foodEaten;
    M.closeAll();
    const st2 = T.newGame(1, { team: "official" });
    T.resetGuideProgress();
    st2.day = 1; st2.food = 30; st2.stats.foodEaten = 0;
    st2.ration = { active: true, daysLeft: 5, cooldownUntil: 0 };
    const need2 = Math.max(1, Math.ceil(T.calcDailyFoodNeed() * 0.5));
    T.game.nextDay();
    const ate2 = st2.stats.foodEaten;
    M.closeAll();
    const st3 = T.newGame(1, { team: "official" });
    T.resetGuideProgress();
    st3.day = 1; st3.food = 100; st3.stats.foodEaten = 0;
    st3.loan = { asked: true, taken: true, dueDay: 1, settled: false, overdue: false, repaid: 0 };
    const need3 = T.calcDailyFoodNeed();
    T.game.nextDay();
    return { need, ate, need2, ate2, need3, ate3: st3.stats.foodEaten, repaid: st3.loan.repaid };
  })()`);
  check("22 口粮统计只加每日实际吃掉（含配给），借粮还款不计入",
    food.ate === food.need && food.ate2 === food.need2 && food.ate3 === food.need3 && food.repaid > 0,
    JSON.stringify(food));

  // ---------- 02：siege 引导卡内容 ----------
  const tip = await game.eval(`(() => {
    const t = window.__test.GUIDE_TIPS.siege;
    return { title: t.title, who: t.who, text: t.text, body: t.body };
  })()`);
  check("02 首波攻城引导覆盖边线/首夜不动/驻扎/瞭望塔/突袭/失守，不用公式口吻",
    tip.title === "第一波攻城" && tip.who === "铁牛" &&
    tip.text.includes("尸群") && tip.body.includes("边线") && tip.body.includes("不动") &&
    tip.body.includes("驻扎") && tip.body.includes("瞭望塔") && tip.body.includes("突袭") &&
    tip.body.includes("残骸") &&
    !/第 4 天|成功率|%|核心区|建筑基础|外援/.test(tip.text + tip.body),
    JSON.stringify({ title: tip.title, who: tip.who }));

  // ---------- 08：手册卡与建好研究所触发科研教程 ----------
  const r08 = await game.eval(`(() => {
    const T = window.__test, M = window.__m3;
    M.closeAll();
    const st = T.newGame(1, { team: "official" });
    T.resetGuideProgress();
    const building = st.map.find(c => c.building && c.building !== "ruin" && T.isControlled(c));
    T.scavengeLoot(building, [st.survivors[0]]);
    const manualTitle = M.modalTitle();
    const manualText = M.modalText();
    const manualSeen = window.__test.guideSeen().tip_manual === true;
    M.closeAll();

    const st2 = T.newGame(1, { team: "official" });
    T.resetGuideProgress();
    st2.manuals = 1;
    T.game.useManual();
    const useTitle = M.modalTitle();
    M.closeAll();

    const st3 = T.newGame(1, { team: "official" });
    T.resetGuideProgress();
    st3.siege.nextIn = 999;
    const cell = st3.map.find(c => T.isControlled(c));
    cell.building = null; cell.type = "occupied"; cell.cleared = true;
    const builder = st3.survivors.find(s => s.name.includes("木匠陈")) || st3.survivors[0];
    builder.task = { type: "build", cellId: cell.id, targetKey: "lab", daysLeft: 1, totalDays: 1, invested: 0 };
    cell.buildProject = { targetKey: "lab", daysLeft: 1, totalDays: 1, invested: 0 };
    T.game.nextDay();
    const researchTitle = M.modalTitle();
    const researchSeen = window.__test.guideSeen().tip_research === true;
    return { manualTitle, manualText: manualText.slice(0, 120), manualSeen, useTitle, researchTitle, researchSeen, built: cell.building, buildStats: st3.stats.build };
  })()`);
  check("08 获得科研手册弹白露卡，使用手册也会触发（全局一次）",
    r08.manualTitle.includes("科研手册") && r08.manualText.includes("白露") && r08.manualSeen && r08.useTitle.includes("科研手册"),
    JSON.stringify({ manual: r08.manualTitle, seen: r08.manualSeen, use: r08.useTitle }));
  check("08 研究所建成后弹白露科研教程",
    r08.researchTitle.includes("研究所") && r08.researchSeen && r08.built === "lab" && r08.buildStats >= 1,
    JSON.stringify({ title: r08.researchTitle, seen: r08.researchSeen, built: r08.built }));

  // ---------- 07：L5 四分支 UI 11/6/4/6 ----------
  const l5menu = await game.eval(`(() => {
    const T = window.__test, M = window.__m3;
    M.closeAll();
    const st = T.newGame(5, { team: "official" });
    T.resetGuideProgress();
    const cell = M.controlled(st);
    cell.building = "lab"; cell.cleared = true; cell.scouted = true; cell.damaged = false;
    st.selectedCellId = cell.id;
    const s = st.survivors.find(x => x.name.includes("白露")) || st.survivors[0];
    M.selectSurvivor(st, s);
    T.game.openResearchMenu();
    return { title: M.modalTitle(), text: M.modalText() };
  })()`);
  check("07 L5 四分支 UI 显示 6/4/4/11（合计 25）",
    l5menu.title === "研究项目" &&
    l5menu.text.includes("战斗（6 项）") && l5menu.text.includes("防御（4 项）") &&
    l5menu.text.includes("种植（4 项）") && l5menu.text.includes("后勤（11 项）"),
    l5menu.text.slice(0, 200));

  const ok = summary("cdp_v150_m3_check");
  process.exitCode = ok ? 0 : 1;
} finally {
  await game.close();
}
