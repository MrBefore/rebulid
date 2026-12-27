// v1.5 正式版新引导验收：整套新引导（主线引导 / 机制首触 / 全局 seen / 直接开第 x 关补播 / 旧引导已移除）
// 用法：node scripts/cdp_v15_guide_check.mjs（GAME_DIR 默认 v1.5、GAME_FILE 默认 game_v1.5.0.html）
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({
  dir: "D:\\Work\\重建僵尸大陆\\v1.5.0",
  file: "game_v1.5.0.html",
  servePort: 8055, debugPort: 9395, query: "?test=1&seed=20261226"
});
const { check, summary } = createChecker();
try {
  await sleep(300);

  // ① 旧引导已被整体移除 / 新数据存在
  const data = await game.eval(`(() => {
    const T = window.__test, all = document.documentElement.innerHTML;
    return {
      hasMain: !!T.GUIDE_MAIN, hasTips: !!T.GUIDE_TIPS,
      levels: Object.keys(T.GUIDE_MAIN),
      counts: Object.fromEntries(Object.entries(T.GUIDE_MAIN).map(([k, v]) => [k, v.length])),
      tipKeys: Object.keys(T.GUIDE_TIPS),
      old: {
        lines: all.includes('const ONBOARD_LINES') || all.includes('ONBOARD_BY_KEY'), day: all.includes('const TUTORIAL_BY_DAY'), early: all.includes('const EARLY_GOALS'),
        build: all.includes('去建造试试') || all.includes('BUILD_GUIDE_STEPS'),
        earlyGoal: all.includes('前期目标 (前15天)'), d1: all.includes('第1天 · 基础勘探')
      },
      guideSections: T.GUIDE_SECTIONS.map(g => g.title)
    };
  })()`);
  check("① 新引导数据：5 关主线引导 + 机制首触卡", data.hasMain && data.hasTips && data.levels.join(",") === "1,2,3,4,5" && data.counts[1] === 6 && data.counts[2] === 5 && data.counts[3] === 4 && data.counts[4] === 3 && data.counts[5] === 3, JSON.stringify(data.counts));
  check("① 机制首触卡齐全（驻扎/瞭望塔/警局/种植/科研/商人/装备/建造/翻新/建材/攻城）", ["station","tower","police","plant","research","merchant","equip","build","renovate","material","siege"].every(k => data.tipKeys.includes(k)), data.tipKeys.join(","));
  check("① 旧引导整体移除（ONBOARD_LINES / TUTORIAL_BY_DAY / EARLY_GOALS / 建造引导 / 前期目标前15天）", Object.values(data.old).every(v => v === false), JSON.stringify(data.old));
  check("① 新指引分节（这趟任务 / 怎么过一关 / 侦察与清除 / … / 三条结局）", data.guideSections[0] === "这趟任务" && data.guideSections.includes("三条结局") && data.guideSections.length === 7, data.guideSections.join("|"));

  // ② 第 1 关：开篇两拍 → 进入关卡（test=1 下不自动弹引导）→ 强制开始主线引导
  const l1 = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    const tb = document.querySelector('#title-screen .title-btn.primary');
    if (tb) tb.click();
    const cont = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('继续'));
    if (cont) cont.click();
    const btn = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('进入关卡'));
    if (btn) btn.click();
    const s = T.state();
    const autoActive = T.guideState().active;
    T.onboardTest.start();
    const g = T.guideState();
    const tip = (document.getElementById('onboard-tip') || {}).innerText || '';
    return { autoActive, onboardDone: s.onboardDone, active: g.active, queue: g.queue, tip: tip.slice(0, 220), level: s.levelId };
  })()`);
  check("② 进入关卡后引导开始：第 1 关 6 步队列", l1.active && l1.queue.length === 6 && l1.queue[0] === "l1_pickSurvivor", JSON.stringify(l1.queue));
  check("② 第 1 步：阿岩 + 路障入口 + 本关引导 1/6", /阿岩/.test(l1.tip) && /路障|入口/.test(l1.tip) && /本关引导 1\/6/.test(l1.tip), l1.tip);

  // ②b P0a 引导层：气泡不压 header；弹窗打开时隐藏、关闭后恢复
  await sleep(120);
  const layer = await game.eval(`(() => {
    const T = window.__test;
    const tip = document.getElementById('onboard-tip');
    const hd = document.querySelector('header').getBoundingClientRect();
    const tr = tip ? tip.getBoundingClientRect() : null;
    const overlapHeader = !!(tr && tr.top < hd.bottom && tr.bottom > hd.top && tr.left < hd.right && tr.right > hd.left);
    const tipBefore = tip ? getComputedStyle(tip).display : 'none';
    T.openModal('测试弹窗', '<div class="row">占位</div>');
    const tipInModal = tip ? getComputedStyle(tip).display : 'none';
    T.closeModal();
    return { overlapHeader, tipBefore, tipInModal, hasTip: !!tip };
  })()`);
  check("②b 引导气泡不与 header 相交", layer.hasTip && layer.overlapHeader === false, JSON.stringify(layer));
  check("②b 弹窗打开时引导层隐藏", layer.tipBefore !== 'none' && layer.tipInModal === 'none', JSON.stringify(layer));
  await sleep(160);
  const layer2 = await game.eval(`(() => { const tip = document.getElementById('onboard-tip'); return { shown: !!tip && getComputedStyle(tip).display !== 'none' }; })()`);
  check("②b 关掉弹窗后引导气泡恢复", layer2.shown === true, JSON.stringify(layer2));

  // ③ 按动作推进第 1 关主线引导 → 收尾
  const l1done = await game.eval(`(() => {
    const T = window.__test;
    const steps = ['pickSurvivor','pickCell','scout','attack','scavenge','nextDay'];
    const labels = [];
    for (const k of steps) {
      T.onboardEvent(k);
      const tip = (document.getElementById('onboard-tip') || {}).innerText || '';
      labels.push(tip.split('\\n')[0].slice(0, 30));
    }
    const g = T.guideState();
    const seen = T.guideSeen();
    return { active: g.active, queue: g.queue, onboardDone: g.onboardDone, seenL1: steps.length, seenIds: Object.keys(seen).filter(k => k.startsWith('l1_')), labels };
  })()`);
  check("③ 6 步动作逐条推进（选人→选格→侦察→清除→搜刮→下一天）", l1done.seenIds.length === 6 && l1done.queue.length === 0, JSON.stringify(l1done.labels));
  check("③ 主线引导完成：active=false / onboardDone=true / 全局 seen 记录 6 条", l1done.active === false && l1done.onboardDone === true, JSON.stringify(l1done));

  // ④ 机制首触卡：首次弹、全局只弹一次（带剧情口吻）
  const mech = await game.eval(`(() => {
    const T = window.__test;
    T.closeModal();
    T.onboardEvent('station');
    const open1 = getComputedStyle(document.getElementById('modal-mask')).display !== 'none';
    const t1 = document.getElementById('modal').innerText;
    T.closeModal();
    T.onboardEvent('station');
    const open2 = getComputedStyle(document.getElementById('modal-mask')).display !== 'none';
    T.closeModal();
    T.onboardEvent('equip');
    const t2 = document.getElementById('modal').innerText;
    T.closeModal();
    return { open1, t1: t1.slice(0, 160), open2, t2: t2.slice(0, 120), seen: T.guideSeen().tip_station === true && T.guideSeen().tip_equip === true };
  })()`);
  check("④ 机制首触：第一次驻扎弹「驻扎」卡（白露）", mech.open1 && /驻扎/.test(mech.t1) && /白露/.test(mech.t1), mech.t1.slice(0, 80));
  check("④ 同一机制第二次不再弹", mech.open2 === false, "");
  check("④ 装备首触卡（物品栏）", /物品栏/.test(mech.t2), mech.t2.slice(0, 80));

  // ⑤ 全局 seen：重新开第 1 关不再重复教；第 2 关只排第 2 关的 5 步
  const l2 = await game.eval(`(() => {
    const T = window.__test;
    T.newGame(1, { team: 'official' });
    T.onboardTest.start();
    const replayL1 = { active: T.guideState().active, onboardDone: T.guideState().onboardDone, queue: T.guideState().queue };
    T.newGame(2, { team: 'official' });
    T.onboardTest.start();
    const g = T.guideState();
    const tip = (document.getElementById('onboard-tip') || {}).innerText || '';
    return { replayL1, active: g.active, queue: g.queue, tip: tip.slice(0, 200), level: T.state().levelId };
  })()`);
  check("⑤ 重开第 1 关：引导已全部看过 → 不重播", l2.replayL1.active === false && l2.replayL1.queue.length === 0, JSON.stringify(l2.replayL1));
  check("⑤ 第 2 关：接在第 1 关之后只教第 2 关的 5 步（信号/招募/住宿/撤离点侦察/攻克）", l2.queue.length === 5 && l2.queue[0] === "l2_signal" && l2.queue[4] === "l2_evacStart", JSON.stringify(l2.queue));
  check("⑤ 第 2 关第 1 步带剧情：白露 + 旧住宅区活人", /白露/.test(l2.tip) && /活人/.test(l2.tip) && /本关引导 1\/5/.test(l2.tip), l2.tip);

  // ⑥ 第 2 关 5 个动作全走完
  const l2done = await game.eval(`(() => {
    const T = window.__test;
    ['scoutSignal','recruit','buildHousing','evacScout','evacStart'].forEach(k => T.onboardEvent(k));
    T.closeModal();
    const g = T.guideState();
    return { active: g.active, queue: g.queue, onboardDone: g.onboardDone, seen: Object.keys(T.guideSeen()).filter(k => k.startsWith('l2_')).length };
  })()`);
  check("⑥ 第 2 关主线：侦察信号→招募→改建住宿区→侦察撤离点→攻克撤离点", l2done.active === false && l2done.queue.length === 0 && l2done.seen === 5, JSON.stringify(l2done));

  // ⑦ 直接开第 2 关（没看过第 1 关）：先补播基础引导 6 步，再排第 2 关 5 步
  const prep = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    T.newGame(2, { team: 'official' });
    T.onboardTest.start();
    const g = T.guideState();
    const tip = (document.getElementById('onboard-tip') || {}).innerText || '';
    return { queue: g.queue, len: g.queue.length, tip: tip.slice(0, 140), prepLabel: tip.includes('基础引导') };
  })()`);
  check("⑦ 直接开第 2 关：未看过基础引导 → 队列 11 步（6 基础 + 5 本关），首条标「基础引导」", prep.len === 11 && prep.queue[0] === "l1_pickSurvivor" && prep.queue[6] === "l2_signal" && prep.prepLabel, JSON.stringify(prep.queue));

  // ⑧ 第 3 关：保底医院/学校 + 4 步引导
  const l3 = await game.eval(`(() => {
    const T = window.__test;
    let guarantee = true;
    for (let i = 0; i < 12; i++) {
      const s = T.newGame(3, { team: 'official' });
      if (!s.map.some(c => !c.isBase && !T.isEscapeTarget(c) && (c.building === 'hospital' || c.building === 'school'))) guarantee = false;
    }
    T.resetGuideProgress();
    T.GUIDE_MAIN[1].forEach(s => T.guideMarkSeen(s.id));
    T.newGame(3, { team: 'official' });
    T.onboardTest.start();
    const first = (document.getElementById('onboard-tip') || {}).innerText || '';
    ['clueFound','buildWorkshop','sideResearch','supermarket'].forEach(k => T.onboardEvent(k));
    T.closeModal();
    const g = T.guideState();
    return { guarantee, first: first.slice(0, 160), active: g.active, queue: g.queue, seen: Object.keys(T.guideSeen()).filter(k => k.startsWith('l3_')).length };
  })()`);
  check("⑧ 第 3 关保底：每局都有医院或学校（线索格可达成）", l3.guarantee === true, "");
  check("⑧ 第 3 关主线 4 步：残页→工作间→支线→超市交易", l3.active === false && l3.queue.length === 0 && l3.seen === 4 && /白露/.test(l3.first) && /医院/.test(l3.first), l3.first.slice(0, 100));

  // ⑨ 第 4 关：双线引导（Q4=A）——默认/未选线 = 逃离；evacScout 不算切线
  const l4 = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    T.GUIDE_MAIN[1].forEach(s => T.guideMarkSeen(s.id));
    T.newGame(4, { team: 'official' });
    const route0 = T.state().route;
    const stepsDefault = T.guideMainSteps(4).map(s => s.id);
    T.onboardTest.start();
    const first = (document.getElementById('onboard-tip') || {}).innerText || '';
    T.onboardEvent('evacScout');
    T.closeModal();
    const routeAfterScout = T.state().route;
    ['wildSpecial','evacScout','evacStart'].forEach(k => T.onboardEvent(k));
    const g = T.guideState();
    return { route0, stepsDefault, first: first.slice(0, 160), routeAfterScout, active: g.active, queue: g.queue, seen: Object.keys(T.guideSeen()).filter(k => k.startsWith('l4_')).length };
  })()`);
  check("⑨ 第 4 关默认路线：route=null → 逃离 3 步；evacScout 不算切线", l4.route0 === null && JSON.stringify(l4.stepsDefault) === JSON.stringify(["l4_wild", "l4_escape_scout", "l4_escape_start"]) && l4.routeAfterScout === null, JSON.stringify({ r: l4.route0, s: l4.stepsDefault, a: l4.routeAfterScout }));
  check("⑨ 第 4 关逃离线 3 步走完（池塘/树林→撤离点侦察→攻克）", l4.active === false && l4.queue.length === 0 && l4.seen === 3 && /池塘/.test(l4.first) && /铁牛|阿岩/.test(l4.first), l4.first.slice(0, 100));

  // ⑨b 第 4 关武力线：点右栏武力 → route=force，队列换武力步；goalReady→l4_force_80、goalBuildStart→l4_force_outpost
  const l4f = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    T.GUIDE_MAIN[1].forEach(s => T.guideMarkSeen(s.id));
    T.newGame(4, { team: 'official' });
    T.onboardTest.start();
    T.guideMarkSeen('l4_wild');
    T.onboardEvent('wildSpecial');
    T.game.pickRoute('force');
    const route = T.state().route, picked = T.state().routePicked, q1 = T.guideState().queue;
    const steps = T.guideMainSteps(4).map(s => s.id);
    T.onboardEvent('goalReady');
    const q2 = T.guideState().queue;
    const seen1 = !!T.guideSeen().l4_force_80;
    T.onboardEvent('goalBuildStart');
    const g = T.guideState();
    return { route, picked, steps, q1, q2, seen1, active: g.active, queue: g.queue };
  })()`);
  check("⑨b L4 点右栏武力线：route=force / routePicked / 引导换武力 2 步", l4f.route === 'force' && l4f.picked === true && JSON.stringify(l4f.steps) === JSON.stringify(["l4_wild", "l4_force_80", "l4_force_outpost"]) && JSON.stringify(l4f.q1) === JSON.stringify(["l4_force_80", "l4_force_outpost"]), JSON.stringify({ r: l4f.route, q: l4f.q1 }));
  check("⑨b L4 武力线：goalReady 完成 80%，goalBuildStart 完成前哨站，引导收尾", l4f.seen1 === true && l4f.active === false && l4f.queue.length === 0, JSON.stringify({ seen: l4f.seen1, q: l4f.queue }));

  // ⑩ 第 5 关：route 初始 null、未选线引导 = l5_route；首个 research 自动定治愈线（只完成 l5_route）
  const l5 = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    T.GUIDE_MAIN[1].forEach(s => T.guideMarkSeen(s.id));
    T.newGame(5, { team: 'official' });
    const r0 = T.state().route;
    T.onboardTest.start();
    const q0 = T.guideState().queue;
    T.onboardEvent('research');
    T.closeModal();
    const stateAfter = { route: T.state().route, q: T.guideState().queue, l5_route: !!T.guideSeen().l5_route, fired: T.state().guideFired.research === true };
    const tip = (document.getElementById('onboard-tip') || {}).innerText || '';
    T.onboardEvent('research');
    const q2 = T.guideState().queue;
    T.onboardEvent('researchAll');
    const q3 = T.guideState().queue;
    T.onboardEvent('serumStart');
    const g = T.guideState();
    return { r0, q0, stateAfter, tip: tip.slice(0, 180), q2, q3, active: g.active, queue: g.queue, seen: Object.keys(T.guideSeen()).filter(k => k.startsWith('l5_')).sort() };
  })()`);
  check("⑩ L5 开局 route=null，引导步骤 = 选路线", l5.r0 === null && JSON.stringify(l5.q0) === JSON.stringify(["l5_route"]), JSON.stringify(l5.q0));
  check("⑩ 首次 research 自动定治愈线：只完成 l5_route，不连推第 1 步", l5.stateAfter.route === 'cure' && l5.stateAfter.l5_route === true && l5.stateAfter.fired === true && JSON.stringify(l5.stateAfter.q) === JSON.stringify(["l5_cure_lab", "l5_cure_25", "l5_cure_serum"]) && /白露/.test(l5.tip) && /研究/.test(l5.tip), JSON.stringify(l5.stateAfter));
  check("⑩ 治愈线 3 步：research→researchAll→serumStart 依次推进并收尾", JSON.stringify(l5.q2) === JSON.stringify(["l5_cure_25", "l5_cure_serum"]) && JSON.stringify(l5.q3) === JSON.stringify(["l5_cure_serum"]) && l5.active === false && l5.queue.length === 0 && l5.seen.length === 4, JSON.stringify({ q2: l5.q2, q3: l5.q3, seen: l5.seen }));

  // ⑩b 手选武力后科研仍 force；切回治愈靠 guideFired 跳过已触发 research
  const l5f = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    T.GUIDE_MAIN[1].forEach(s => T.guideMarkSeen(s.id));
    T.newGame(5, { team: 'official' });
    T.onboardTest.start();
    T.game.pickRoute('force');
    const r1 = T.state().route, picked = T.state().routePicked, q1 = T.guideState().queue;
    T.onboardEvent('research');
    T.closeModal();
    const r2 = T.state().route, q2 = T.guideState().queue;
    T.onboardEvent('goalReady');
    const q3 = T.guideState().queue;
    T.onboardEvent('goalBuildStart');
    const g1 = T.guideState();
    T.resetGuideProgress();
    T.GUIDE_MAIN[1].forEach(s => T.guideMarkSeen(s.id));
    T.newGame(5, { team: 'official' });
    T.onboardTest.start();
    T.game.pickRoute('force');
    T.onboardEvent('research');
    T.closeModal();
    T.game.pickRoute('cure');
    const r3 = T.state().route, q4 = T.guideState().queue, seenLab = !!T.guideSeen().l5_cure_lab;
    return { r1, picked, q1, r2, q2, q3, active: g1.active, queue: g1.queue, r3, q4, seenLab };
  })()`);
  check("⑩b 手选武力：引导换武力 2 步；科研不会把线抢回治愈", l5f.r1 === 'force' && l5f.picked === true && JSON.stringify(l5f.q1) === JSON.stringify(["l5_force_80", "l5_force_cityhall"]) && l5f.r2 === 'force' && JSON.stringify(l5f.q2) === JSON.stringify(["l5_force_80", "l5_force_cityhall"]), JSON.stringify({ r1: l5f.r1, r2: l5f.r2, q1: l5f.q1 }));
  check("⑩b 武力线 goalReady→80%、goalBuildStart→市政厅，引导收尾", JSON.stringify(l5f.q3) === JSON.stringify(["l5_force_cityhall"]) && l5f.active === false && l5f.queue.length === 0, JSON.stringify(l5f.q3));
  check("⑩b 切回治愈线：已触发的 research 由 guideFired 追赶（l5_cure_lab 完成）", l5f.r3 === 'cure' && l5f.seenLab === true && JSON.stringify(l5f.q4) === JSON.stringify(["l5_cure_25", "l5_cure_serum"]), JSON.stringify({ q4: l5f.q4, seenLab: l5f.seenLab }));

  // ⑩c 逃离线：evacScout 自动定逃离并完成第一步；hqStart 收尾
  const l5e = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    T.GUIDE_MAIN[1].forEach(s => T.guideMarkSeen(s.id));
    T.newGame(5, { team: 'official' });
    T.onboardTest.start();
    T.onboardEvent('evacScout');
    T.closeModal();
    const route = T.state().route, q1 = T.guideState().queue;
    T.onboardEvent('evacScout');
    const q2 = T.guideState().queue;
    T.onboardEvent('hqStart');
    const g = T.guideState();
    return { route, q1, q2, active: g.active, queue: g.queue, seen: Object.keys(T.guideSeen()).filter(k => k.startsWith('l5_')).sort() };
  })()`);
  check("⑩c L5 侦察总部（evacScout）自动定逃离线：只完成 l5_route，首步 l5_escape_scout", l5e.route === 'escape' && JSON.stringify(l5e.q1) === JSON.stringify(["l5_escape_scout", "l5_escape_hq"]), JSON.stringify(l5e.q1));
  check("⑩c 逃离线：evacScout→l5_escape_scout、hqStart→l5_escape_hq 收尾", JSON.stringify(l5e.q2) === JSON.stringify(["l5_escape_hq"]) && l5e.active === false && l5e.seen.length === 3, JSON.stringify({ q2: l5e.q2, seen: l5e.seen }));

  // ⑩d L5 开篇路线卡：点选高亮 + 按钮「进入隔离区 · 治愈线」+ l5_route 已看，进入后引导直接治愈 3 步
  const pro = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    T.GUIDE_MAIN[1].forEach(s => T.guideMarkSeen(s.id));
    T.markLevelUnlocked(5);
    T.startLevel(5, { team: 'official' });
    const next = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('继续'));
    if (next) next.click();
    const card = document.querySelector('#modal .route-card[data-route="cure"]');
    if (card) card.click();
    const afterRoute = { route: T.state().route, picked: T.state().routePicked, l5RouteSeen: !!T.guideSeen().l5_route, fired: T.state().guideFired.routeChosen === true, selected: !!document.querySelector('#modal .route-card.selected[data-route="cure"]') };
    const enter = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('进入隔离区'));
    return { afterRoute, enter: enter ? enter.innerText : '' };
  })()`);
  check("⑩d L5 开篇路线卡可点选：高亮 + 按钮「进入隔离区 · 治愈线」+ l5_route 已看", pro.afterRoute.route === 'cure' && pro.afterRoute.picked === true && pro.afterRoute.l5RouteSeen === true && pro.afterRoute.fired === true && pro.afterRoute.selected === true && /进入隔离区 · 治愈线/.test(pro.enter), JSON.stringify(pro));
  const pro2 = await game.eval(`(() => {
    const T = window.__test;
    const enter = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('进入隔离区'));
    if (enter) enter.click();
    const s = T.state();
    T.onboardTest.start();
    const q = T.guideState().queue;
    const tip = (document.getElementById('onboard-tip') || {}).innerText || '';
    T.closeModal();
    return { level: s.levelId, q, tip: tip.slice(0, 140) };
  })()`);
  check("⑩d 点卡后进入 L5：引导直接为治愈线 3 步（不再有选路线步）", pro2.level === 5 && JSON.stringify(pro2.q) === JSON.stringify(["l5_cure_lab", "l5_cure_25", "l5_cure_serum"]) && /白露/.test(pro2.tip), JSON.stringify(pro2.q));

  // ⑩e researchAll 挂 applyTech；旧档 route 推断
  const evt = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    T.newGame(5, { team: 'official' });
    const keys = T.mainPool().map(p => p.key);
    keys.slice(0, -1).forEach(k => { T.state().tech.done[k] = true; });
    T.applyTech(keys[keys.length - 1]);
    const rAll = T.state().guideFired.researchAll === true;
    const route = T.state().route;
    const s5 = T.newGame(5, { team: 'official' });
    s5.route = undefined; const inf0 = T.inferRouteFromState();
    s5.cityhall = { cellId: 0, daysLeft: 10, key: 'cityhall' }; const inf1 = T.inferRouteFromState();
    s5.cityhall = null; s5.research.serum = { daysLeft: 10, totalDays: 10, labCellId: 0 }; const inf2 = T.inferRouteFromState();
    return { rAll, route, inf0, inf1, inf2 };
  })()`);
  check("⑩e applyTech 完成最后一项主线 → researchAll 入 guideFired（并自动定治愈线）", evt.rAll === true && evt.route === 'cure', JSON.stringify(evt));
  check("⑩e 旧档 route 推断：无目标 null / 有市政厅 force / 有血清 cure", evt.inf0 === null && evt.inf1 === 'force' && evt.inf2 === 'cure', JSON.stringify(evt));

  // ⑩f 侦察警局总部（isPoliceHQ）触发 evacScout
  const hq = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    T.GUIDE_MAIN[1].forEach(s => T.guideMarkSeen(s.id));
    const s = T.newGame(5, { team: 'official' });
    T.onboardTest.start();
    const base = s.map.find(c => c.isBase);
    const c = s.map.find(x => !x.isBase && Math.abs(x.x - base.x) + Math.abs(x.y - base.y) === 1 && !T.isControlled(x) && x.type !== 'forest' && x.type !== 'ruins');
    c.isPoliceHQ = true; c.type = 'zombie'; c.building = 'police_hq'; c.scouted = false; c.cleared = false; c.zombie = 10;
    s.stats.scout = 0;
    const p = s.survivors[0];
    s.selectedSurvivorId = p.id; s.selectedSurvivorIds = [p.id]; s.selectedCellId = c.id;
    T.renderAll();
    T.game.scout();
    const fired = T.state().guideFired.evacScout === true;
    const route = T.state().route;
    T.closeModal();
    return { fired, route, ok: !!c.scouted };
  })()`);
  check("⑩f 侦察警局总部触发 evacScout → L5 自动定逃离线", hq.fired === true && hq.route === 'escape' && hq.ok === true, JSON.stringify(hq));

  // ⑩g 建造前哨站成功入口触发 goalBuildStart
  const gbs = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    const s = T.newGame(1, { team: 'official' });
    s.siege.nextIn = 99; s.food = 999; s.mat = 20;
    const need = T.cityhallThreshold() - T.controlledCount();
    const cands = s.map.filter(c => T.isExplorable(c) && !T.isEscapeTarget(c) && !T.isControlled(c));
    for (let i = 0; i < need && i < cands.length; i++) { cands[i].scouted = true; cands[i].cleared = true; }
    const c = s.map.find(x => x.isBase && x.building === 'housing');
    s.selectedSurvivorId = s.survivors[0].id; s.selectedSurvivorIds = [s.survivors[0].id]; s.selectedCellId = c.id;
    T.renderAll();
    T.game.startCityhall();
    return { fired: T.state().guideFired.goalBuildStart === true };
  })()`);
  check("⑩g 建造前哨站/市政厅成功入口触发 goalBuildStart", gbs.fired === true, "");

  // ⑪ 指引弹窗：新内容（剧情背景 + 本关引导 + 机制分节），无旧内容
  const tut = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    T.newGame(2, { team: 'official' });
    T.game.openTutorial();
    const t = document.getElementById('modal').innerText;
    const html = document.getElementById('modal').innerHTML;
    T.closeModal();
    return { t: t.slice(0, 600), html, hasOldBtn: t.includes('去建造试试'), hasQuick: t.includes('操作速查'), hasStory: t.includes('旧住宅区里还有灯'), hasSteps: t.includes('侦察带「幸存者信号」的格子'), hasGuide: t.includes('本关引导'), hasOldBg: t.includes('背景与机制'), hasTask: t.includes('这趟任务') };
  })()`);
  check("⑪ 指引弹窗：本关剧情背景 + 本关引导步骤 + 操作速查（不再有旧『背景与机制』分节）", tut.hasQuick && tut.hasStory && tut.hasSteps && tut.hasGuide && !tut.hasOldBg && !tut.hasTask && !tut.hasOldBtn, tut.t.slice(0, 160));
  check("⑪ 指引弹窗不再出现设定说明（独立经营/解锁项/官方主线/模板/从零开始）", !/独立经营|解锁项|官方主线|模板|从零开始/.test(tut.html), "");

  // ⑫ 右栏「本关目标与引导」显示步骤勾选；剧情节点不再被引导卡住
  const side = await game.eval(`(() => {
    const T = window.__test;
    const s = T.newGame(1, { team: 'official' });
    T.resetGuideProgress();
    T.onboardEvent('pickSurvivor');
    T.closeModal();
    T.renderAll();
    const panel = document.getElementById('goals-panel').innerText;
    const head = [...document.querySelectorAll('h3')].map(x => x.innerText).join('|');
    s.onboardDone = false; s.stats.siege = 1;
    T.closeModal();
    T.checkStoryNodes();
    const modal = document.getElementById('modal').innerText;
    T.closeModal();
    return { panel: panel.slice(0, 200), head, nodeModal: modal.slice(0, 80) };
  })()`);
  check("⑫ 右栏显示「本关引导」勾选，不再有「前期目标 (前15天)」", /本关引导/.test(side.panel) && /点一名幸存者/.test(side.panel) && !/前期目标/.test(side.head), side.head);
  check("⑫ 引导进行中，剧情节点仍能触发（第一波守住了）", /第一波守住了/.test(side.nodeModal), side.nodeModal);

  // ⑬ P0b 敌人类型首触卡：同波 siege 先、类型卡后；任一波首次出现；全局只弹一次；聚群型命名
  const order = await game.eval(`(() => {
    const T = window.__test;
    T.resetGuideProgress();
    T.newGame(1, { team: 'official' });
    T.queueMechTip('enemy_fast');
    window.showSiegeTutorial();
    const first = document.getElementById('modal').innerText;
    T.closeModal();
    return { first: first.slice(0, 160) };
  })()`);
  check("⑬ 同波首触顺序：siege 卡先于类型卡", /第一波攻城/.test(order.first), order.first);
  await sleep(200);
  const order2 = await game.eval(`(() => {
    const T = window.__test;
    const t = document.getElementById('modal').innerText;
    return { t: t.slice(0, 160), seen: T.guideSeen().tip_enemy_fast === true, open: getComputedStyle(document.getElementById('modal-mask')).display !== 'none' };
  })()`);
  check("⑬ siege 关闭后接类型卡（快速型，白露一句）", order2.open && /楼里窜出来的/.test(order2.t) && /白露/.test(order2.t) && order2.seen, order2.t);
  await game.eval(`window.__test.closeModal()`);
  await sleep(150);

  const types = await game.eval(`(() => {
    const T = window.__test, out = {};
    const clearNodes = (s) => { s.storyNodes = { firstSiegeWin: true, firstLoss: true, goalReady: true, survivorSignal: true, clueFound: true, evacStart: true, hqStart: true }; };
    const fire = (lv, preSeen) => {
      T.resetGuideProgress();
      (preSeen || []).forEach(k => T.guideMarkSeen(k));
      const s = T.newGame(lv, { team: 'official' });
      s.survivors.forEach(x => { x.attack = 30; x.defense = 30; x.hp = 999; x.hpMax = 999; });
      s.food = 999; s.morale = 100;
      s.siege.nextIn = 1; s.day = 3;
      clearNodes(s);
      T.game.nextDay();
      const open = getComputedStyle(document.getElementById('modal-mask')).display !== 'none';
      const t = document.getElementById('modal').innerText;
      T.closeModal();
      return { open, t: t.slice(0, 180) };
    };
    out.fast = fire(2);
    out.fastAgain = (() => {
      const s = T.newGame(2, { team: 'official' });
      s.survivors.forEach(x => { x.attack = 30; x.defense = 30; x.hp = 999; x.hpMax = 999; });
      s.food = 999; s.morale = 100; s.siege.nextIn = 1; s.day = 3;
      clearNodes(s);
      T.game.nextDay();
      const open = getComputedStyle(document.getElementById('modal-mask')).display !== 'none';
      const t = document.getElementById('modal').innerText;
      T.closeModal();
      return { open, t: t.slice(0, 120) };
    })();
    out.tank = fire(3, ['tip_enemy_fast']);
    out.summon = fire(4, ['tip_enemy_fast', 'tip_enemy_tank']);
    out.noEvac = !T.GUIDE_TIPS.evac;
    out.noSummonWord = !document.documentElement.innerHTML.includes('召唤');
    out.tipBody = T.GUIDE_TIPS.enemy_summon.body;
    return out;
  })()`);
  check("⑬ L2 任一波首次出现快速型 → 快速卡（只弹一次）", types.fast.open && /楼里窜出来的/.test(types.fast.t) && /快速型/.test(types.fast.t) && types.fastAgain.open === false, types.fast.t);
  check("⑬ L3 首次出现坦克型 → 坦克卡（铁牛）", types.tank.open && /大家伙/.test(types.tank.t) && /坦克型/.test(types.tank.t) && /铁牛/.test(types.tank.t), types.tank.t);
  check("⑬ L4 首次出现聚群型 → 聚群卡（阿岩，不写召唤机制）", types.summon.open && /聚成堆的/.test(types.summon.t) && /聚群型/.test(types.summon.t) && /阿岩/.test(types.summon.t) && types.noSummonWord, types.summon.t);
  check("⑬ 无撤离点首触卡（Q3=A）；聚群卡文案不含召唤", types.noEvac === true && !/召唤/.test(types.tipBody), types.tipBody);

  if (!summary("v1.5 新引导")) process.exitCode = 1;
} finally { await game.close(); }
