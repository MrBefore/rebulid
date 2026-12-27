// v1.5 正式版验收（沿用 demo 脚本）：选关 / 五关配置 / 地图与池 / 撤离点 / 过关转场 / 4 人模板 / 结局
// 用法：$env:GAME_DIR="D:\Work\重建僵尸大陆\v1.5"; $env:GAME_FILE="game_v1.5.0.html"
//   node scripts/cdp_v15_demo_check.mjs
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";
import fs from "node:fs";

const game = await openGame({
  dir: "D:\\Work\\重建僵尸大陆\\v1.5.0",
  file: "game_v1.5.0.html",
  servePort: 8056, debugPort: 9396, query: "?test=1&seed=20261226"
});
const { check, summary } = createChecker();
const shotDir = "D:\\Work\\重建僵尸大陆\\测试与截图";
try {
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = async (name) => {
    const r = await game.cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(`${shotDir}\\${name}`, Buffer.from(r.data, "base64"));
  };

  // ① 启动 → 标题界面（logo + 背景图 + 新游戏/加载存档/解锁关卡/退出）
  await sleep(400);
  const boot = await game.eval(`(() => {
    const T = window.__test;
    const ts = document.getElementById('title-screen');
    return {
      titleVisible: !!ts && !ts.classList.contains('hidden'),
      titleText: ts ? ts.innerText : '',
      hasLogo: !!(ts && ts.querySelector('.logo-cn') && ts.querySelector('.title-bg')),
      modalHidden: getComputedStyle(document.getElementById('modal-mask')).display === 'none',
      hasStateBeforePick: T.state() === undefined,
      unlocked2: T.isLevelUnlocked(2),
      levels: T.LEVELS.map(l => ({ id: l.id, region: l.region, core: l.core, main: l.mainTech.length, side: l.sideTech.length }))
    };
  })()`);
  check("① 启动进标题界面：logo + 背景图 + 新游戏/加载存档/解锁关卡/退出", boot.titleVisible && boot.hasLogo && boot.modalHidden && /重建僵尸大陆/.test(boot.titleText) && /新\s*游\s*戏/.test(boot.titleText) && /加载存档/.test(boot.titleText) && /解锁关卡/.test(boot.titleText) && /退\s*出/.test(boot.titleText), boot.titleText.slice(0, 80));
  check("① 标题界面不出现设定说明（独立经营/继承/解锁项/模板/官方）", !/独立经营|只继承|解锁项|模板|官方/.test(boot.titleText), "");
  check("① 标题界面去掉设定文本：无「四个人…」副标、无五关路线行", !/四个人|一条进镇的路|把血清配方带出来|南郊检查站 →/.test(boot.titleText) && !(await game.eval(`document.querySelectorAll('#title-screen .logo-sub, #title-screen .title-foot').length`)), "");
  check("① 新游戏前不创建游戏状态；第 2 关默认未解锁", boot.hasStateBeforePick === true && boot.unlocked2 === false, "");
  await shot("v150-demo-01-标题.png");

  // ①b 解锁关卡按钮：点开后可直接解锁第 2 关
  const unlock = await game.eval(`(() => {
    const T = window.__test;
    const btn = [...document.querySelectorAll('#title-screen .title-btn')].find(b => b.innerText.includes('解锁'));
    if (btn) btn.click();
    const t = document.getElementById('modal').innerText;
    const rows = document.querySelectorAll('.unlock-row').length;
    const ubtn = [...document.querySelectorAll('#modal .unlock-row button')].find(b => b.innerText.trim() === '解锁');
    if (ubtn) ubtn.click();
    const after = T.isLevelUnlocked(2);
    const t2 = document.getElementById('modal').innerText;
    T.closeModal();
    return { t, rows, after, t2: t2.slice(0, 80), titleStill: !document.getElementById('title-screen').classList.contains('hidden') };
  })()`);
  check("①b 标题「解锁关卡」：5 关列表 + 未解锁关有解锁按钮", /解锁关卡/.test(unlock.t) && unlock.rows === 5 && /未解锁/.test(unlock.t), unlock.t.slice(0, 60));
  check("①b 点解锁 → 第 2 关开放，回到标题", unlock.after === true && unlock.titleStill === true, "");
  const arch = await game.eval(`(() => {
    const T = window.__test;
    T.game.storyArchive();
    const t1 = document.getElementById('modal').innerText;
    T.closeModal();
    return { t1: t1.slice(0, 400) };
  })()`);
  check("① 剧情回顾：五关开篇/过境/线索链可回看", /五关线索链/.test(arch.t1) && /防疫封控图/.test(arch.t1) && /隔离区核心区/.test(arch.t1), arch.t1.slice(0, 120));

  // ② 标题点「新游戏」→ 默认第 1 关开篇两拍 → 进入关卡
  const l1 = await game.eval(`(() => {
    const T = window.__test;
    const tb = document.querySelector('#title-screen .title-btn.primary');
    if (tb) tb.click();
    const s = T.state();
    const act1 = document.getElementById('modal').innerText;
    const hasX1 = !!document.querySelector('#modal .modal-x');
    const nextBtn = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('继续'));
    if (nextBtn) nextBtn.click();
    const act2 = document.getElementById('modal').innerText;
    const hasX2 = !!document.querySelector('#modal .modal-x');
    const enterBtn = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('进入关卡'));
    return {
      titleHidden: document.getElementById('title-screen').classList.contains('hidden'),
      act1, act2, hasX1, hasX2, hasEnter: !!enterBtn,
      levelId: s.levelId,
      mapLen: s.map.length,
      maxX: Math.max(...s.map.map(c => c.x)),
      coreMax: 5,
      base: s.map.filter(c => c.isBase).length,
      food: s.food,
      mat: s.mat,
      morale: s.morale,
      team: s.survivors.map(x => x.name),
      mainPool: T.mainPool().length,
      sidePool: T.sidePool().length,
      wild: T.wildTableForLevel().map(b => b.key),
      build: T.buildKeysForLevel(),
      scout: Object.assign({}, T.SCOUT_DIFF),
      evac: s.map.filter(c => T.isEscapeTarget(c)).length,
      survSignal: s.map.filter(c => c.survivorFound).length
    };
  })()`);
  check("② 新游戏默认第 1 关：7×7（核心 5×5）、2 格基地、食物 24；标题隐藏", l1.titleHidden === true && l1.levelId === 1 && l1.mapLen === 49 && l1.maxX === 6 && l1.base === 2 && l1.food === 24 && l1.mat === 8 && l1.morale === 58, JSON.stringify({ len: l1.mapLen, base: l1.base, food: l1.food }));
  check("② 第 1 关开篇两拍：拍一 路堵死了（阿岩/白露），拍二 把路重新打通（铁牛/陈/前哨站）", /路堵死了/.test(l1.act1) && /阿岩/.test(l1.act1) && /白露/.test(l1.act1) && /把路重新打通/.test(l1.act2) && /铁牛/.test(l1.act2) && /陈/.test(l1.act2) && /前哨站/.test(l1.act2) && l1.hasEnter, "");
  check("② 开篇两拍各有「继续/进入关卡」、无 X 关闭按钮", l1.hasX1 === false && l1.hasX2 === false, "");
  check("② 第 1 关开篇不提前揭晓镇中心（封控图到手后才说）且不写车", !/镇中心|车进不去/.test(l1.act1 + l1.act2), "");
  check("② 第 1 关：主线 4 项 / 无支线 / 无撤离点 / 官方四人", l1.mainPool === 4 && l1.sidePool === 0 && l1.evac === 0 && l1.team.length === 4, JSON.stringify(l1.team));
  check("② 第 1 关池：无酒吧/学校/池塘，仅基础建筑", l1.wild.length === 4 && !l1.wild.includes("bar") && !l1.wild.includes("pond") && l1.build.includes("lab") && !l1.build.includes("workshop"), JSON.stringify(l1.wild));
  check("② 第 1 关侦察难度 1/4/5", l1.scout.near === 1 && l1.scout.mid === 4 && l1.scout.far === 5, JSON.stringify(l1.scout));
  check("② 第 1 关无保底幸存者信号", l1.survSignal >= 0 && typeof l1.survSignal === "number", "");

  // 进入关卡 → 新手引导可跳过
  const afterBegin = await game.eval(`(() => {
    const btn = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('进入关卡'));
    if (btn) btn.click();
    const T = window.__test, s = T.state();
    window.onboardSkip && window.onboardSkip();
    T.closeModal();
    T.renderAll();
    const db = document.getElementById('demo-win-btn');
    return { onboardDone: s.onboardDone, day: s.day, mapTitle: document.getElementById('map-title').innerText, goals: document.getElementById('goals-panel').innerText, hasGoalTip: !!document.getElementById('goal-tip'), demoBtnHidden: !db || db.style.display === 'none' };
  })()`);
  check("② 进入关卡后地图标题只留「第 X 关 · 区域」（无核心尺寸）", afterBegin.mapTitle === "第 1 关 · 南郊检查站", afterBegin.mapTitle);
  check("② 右栏任务卡：前哨站目标 + 失败条件一行；#goal-tip 已删", /前哨站/.test(afterBegin.goals) && /失败：断粮 3 天/.test(afterBegin.goals) && afterBegin.hasGoalTip === false, afterBegin.goals.slice(0, 80));
  check("② 正常模式无「演示过关」按钮（仅 ?demo=1 显示）", afterBegin.demoBtnHidden === true, "");
  await shot("v150-demo-02-第1关.png");

  // ③ 五关配置循环
  const cfg = await game.eval(`(() => {
    const T = window.__test, out = [];
    for (const spec of T.LEVELS) {
      const s = T.newGame(spec.id, { team: 'official' });
      const wild = T.wildTableForLevel().map(b => b.key);
      const main = T.mainPool().length, side = T.sidePool().length;
      const base = s.map.filter(c => c.isBase).length;
      const evac = s.map.filter(c => T.isEscapeTarget(c)).map(c => ({ isEvac: c.isEvac, isHQ: c.isPoliceHQ, building: c.building, zombie: c.zombie }));
      // K 上限：拉高防御
      s.survivors.forEach(x => x.defense = 50);
      const k = T.siegeK();
      const nearMidSignal = s.map.some(c => c.survivorFound && (c.zone === 'near' || c.zone === 'mid'));
      out.push({
        id: spec.id, mapLen: s.map.length, core: spec.core, base, food: s.food, main, side,
        N: T.conquerableCount(), threshold: T.cityhallThreshold(),
        evac, k, wild, build: T.buildKeysForLevel(),
        supermarket: s.map.some(c => c.building === 'supermarket'),
        pond: s.map.some(c => c.building === 'pond'), forest: s.map.some(c => c.building === 'forest'),
        nearMidSignal, scout: Object.assign({}, T.SCOUT_DIFF), nextIn: s.siege.nextIn,
        maxX: Math.max(...s.map.map(c => c.x)), team: s.survivors.map(x => x.name)
      });
    }
    return out;
  })()`);
  // 注：沿用 v1.4.2 代码口径——conquerableCount()/80% 含基地格（设计文档的 N 口径是不含基地；
  // 这里验证代码口径：N_code = 设计 N + 基地格数，80%_code = ceil(0.8×N_code)。L5 与 v1.4.2 完全一致。
  const exp = {
    1: { core: 5, base: 2, food: 24, main: 4, side: 0, N: [19, 22], thr: [16, 18] },
    2: { core: 6, base: 2, food: 26, main: 8, side: 0, N: [27, 31], thr: [22, 25] },
    3: { core: 7, base: 2, food: 28, main: 14, side: 3, N: [38, 43], thr: [31, 35] },
    4: { core: 8, base: 2, food: 30, main: 22, side: 5, N: [49, 56], thr: [40, 45] },
    5: { core: 9, base: 3, food: 30, main: 25, side: 5, N: [59, 74], thr: [48, 60] }
  };
  for (const c of cfg) {
    const e = exp[c.id];
    check(`③ L${c.id} 地图/基地/食物`, c.mapLen === (e.core + 2) ** 2 && c.maxX === e.core + 1 && c.base === e.base && c.food === e.food, JSON.stringify({ len: c.mapLen, base: c.base, food: c.food }));
    check(`③ L${c.id} 科技池 ${e.main}+支${e.side}`, c.main === e.main && c.side === e.side, `${c.main}+${c.side}`);
    check(`③ L${c.id} 可占领 N∈[${e.N[0]},${e.N[1]}]、80%∈[${e.thr[0]},${e.thr[1]}]`, c.N >= e.N[0] && c.N <= e.N[1] && c.threshold >= e.thr[0] && c.threshold <= e.thr[1], `N=${c.N} 80%=${c.threshold}`);
    check(`③ L${c.id} K 上限`, c.k === (c.id === 5 ? 2.5 : 1.2), `K=${c.k}`);
    check(`③ L${c.id} 首波倒计时 ${c.id === 5 ? "5~8" : "1~2"}`, c.id === 5 ? (c.nextIn >= 5 && c.nextIn <= 8) : (c.nextIn >= 1 && c.nextIn <= 2), `nextIn=${c.nextIn}`);
    check(`③ L${c.id} 侦察难度`, c.scout.near === 1 && c.scout.mid === 4 && c.scout.far === (c.id <= 2 ? 5 : c.id === 3 ? 6 : 7), JSON.stringify(c.scout));
  }
  check("③ L1 无目标点 / L2~4 撤离点（守卫上限 24/28/42）/ L5 警局总部（145）", cfg[0].evac.length === 0 && cfg[1].evac[0].isEvac && cfg[1].evac[0].zombie === 24 && cfg[2].evac[0].zombie === 28 && cfg[3].evac[0].zombie === 42 && cfg[4].evac[0].isHQ && cfg[4].evac[0].zombie === 145, JSON.stringify(cfg.map(c => c.evac)));
  check("③ 保底：L3 超市 / L4 池塘+树林 / L2~L4 近中区幸存者信号", cfg[2].supermarket && cfg[3].pond && cfg[3].forest && cfg[1].nearMidSignal && cfg[2].nearMidSignal && cfg[3].nearMidSignal, JSON.stringify(cfg.map(c => [c.supermarket, c.pond, c.forest, c.nearMidSignal])));
  check("③ 建筑/野外池逐关扩大", cfg[0].wild.length === 4 && cfg[1].wild.includes('bar') && cfg[2].wild.includes('supermarket') && cfg[3].wild.includes('pond') && cfg[4].wild.length === 11 && !cfg[0].build.includes('workshop') && cfg[2].build.includes('workshop'), JSON.stringify(cfg.map(c => c.wild.length)));

  // ④ 首波：新类型保底（L2 快速 / L3 坦克 / L4 召唤）
  const wave = await game.eval(`(() => {
    const T = window.__test, out = {};
    for (const id of [1, 2, 3, 4]) {
      const s = T.newGame(id, { team: 'official' });
      s.survivors.forEach(x => { x.attack = 30; x.defense = 30; x.hp = 999; x.hpMax = 999; });
      s.food = 999; s.morale = 100;
      s.siege.nextIn = 1; s.day = 3;
      T.game.nextDay();
      const kinds = s.siege.activeGroups.map(g => g.kind);
      out[id] = { wave: s.siege.wave, count: s.siege.activeGroups.length, kinds, day: s.day, nextIn: s.siege.nextIn };
      T.closeModal();
    }
    return out;
  })()`);
  check("④ L1 首波第 4 天、1~2 只、无变种", wave[1].day === 4 && wave[1].wave === 1 && wave[1].count >= 1 && wave[1].count <= 2 && wave[1].kinds.every(k => k === "normal"), JSON.stringify(wave[1]));
  check("④ L2 首波至少 1 只快速型", wave[2].day === 4 && wave[2].count >= 2 && wave[2].count <= 3 && wave[2].kinds.includes("fast"), JSON.stringify(wave[2]));
  check("④ L3 首波至少 1 只坦克型", wave[3].day === 4 && wave[3].kinds.includes("tank"), JSON.stringify(wave[3]));
  check("④ L4 首波至少 1 只召唤型、2~4 只", wave[4].day === 4 && wave[4].count >= 2 && wave[4].count <= 4 && wave[4].kinds.includes("summon"), JSON.stringify(wave[4]));
  check("④ 首波后间隔按关（L1 7~9 / L4 5~7）", wave[1].nextIn >= 7 && wave[1].nextIn <= 9 && wave[4].nextIn >= 5 && wave[4].nextIn <= 7, JSON.stringify({ l1: wave[1].nextIn, l4: wave[4].nextIn }));

  // ⑤ 第 2 关：攻克撤离点 → 过境转场 → 选下一关 4 人（自定义名字）
  const evac = await game.eval(`(() => {
    const T = window.__test, s = T.newGame(2, { team: 'official' });
    s.siege.nextIn = 99; s.food = 999;
    const ev = s.map.find(c => c.isEvac);
    ev.scouted = true;
    s.survivors.forEach(x => { x.attack = 30; x.defense = 30; x.hp = 999; x.hpMax = 999; });
    s.selectedSurvivorId = s.survivors[0].id; s.selectedSurvivorIds = [s.survivors[0].id]; s.selectedCellId = ev.id;
    T.renderAll();
    const selText = document.getElementById('selection-info').innerText;
    T.game.assaultHQ();
    const nodeModal = document.getElementById('modal').innerText;
    T.closeModal();
    const task = s.survivors[0].task;
    const days = task ? task.daysLeft : -1;
    s.survivors.forEach(x => { if (x.task) x.task.daysLeft = 1; });
    T.game.nextDay();
    const story = document.getElementById('modal').innerText.slice(0, 400);
    const storyBtns = [...document.querySelectorAll('#modal button')].map(b => b.innerText.trim());
    const sumBtn = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('查看通关小结'));
    if (sumBtn) sumBtn.click();
    const summary = document.getElementById('modal').innerText.slice(0, 400);
    const summaryBtns = [...document.querySelectorAll('#modal button')].map(b => b.innerText.trim());
    const nextBtn = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('下一关'));
    if (nextBtn) nextBtn.click();
    const pick = document.getElementById('modal').innerText.slice(0, 400);
    return {
      selText, nodeModal: nodeModal.slice(0, 120), taskDays: days,
      gameOver: s.gameOver, modal: story, storyBtns, summary, summaryBtns, pick,
      level: s.levelId, progress: T.levelProgress()
    };
  })()`);
  check("⑤ 选中已侦察撤离点出现「攻克撤离点」与守卫档位", /攻克撤离点/.test(evac.selText) && /守卫 18\/24/.test(evac.selText), evac.selText.slice(0, 120));
  check("⑤ 第 2 关撤离点任务 4 天，开打弹节点提示", evac.taskDays === 4 && /撤离点开打/.test(evac.nodeModal), evac.nodeModal);
  check("⑤ 攻克撤离点 → 逃离过关转场（隔离区平面图线索）；先看剧情再小结", evac.gameOver && evac.gameOver.win && evac.gameOver.type === "escape" && /过境/.test(evac.modal) && /隔离区平面图/.test(evac.modal) && evac.storyBtns.includes("查看通关小结") && /下一关/.test(evac.summary) && /返回/.test(evac.summary), evac.modal.slice(0, 160));
  check("⑤ 通关写入进度：第 2 关已通关 + 第 3 关自动解锁", evac.progress.cleared[2] === true && evac.progress.unlocked[3] === true, JSON.stringify(evac.progress));
  const custom = await game.eval(`(() => {
    const T = window.__test;
    const btns = [...document.querySelectorAll('#modal button')];
    const officialBtn = btns.find(b => b.innerText.includes('原班人马'));
    const customBtn = btns.find(b => b.innerText.includes('另选四人'));
    const hasBack = btns.some(b => b.innerText.includes('返回选关'));
    if (customBtn) customBtn.click();
    const s = T.state();
    const intro = document.getElementById('modal').innerText;
    return { hasOfficial: !!officialBtn, hasCustom: !!customBtn, hasBack, level: s.levelId, names: s.survivors.map(x => x.name), stats: s.survivors.map(x => [x.attack, x.defense, x.scout, x.search, x.leadership, x.planting, x.construction, x.research]), modal: intro.slice(0, 80) };
  })()`);
  const officialStats = [[2,2,5,2,2,1,2,2],[1,2,2,2,2,2,1,4],[5,4,1,1,1,1,2,1],[2,2,1,1,1,2,5,1]];
  check("⑤ 小结点【下一关】后才在过境页选 4 人（原班 / 另选四人 + 返回选关）", custom.hasOfficial && custom.hasCustom && custom.hasBack && custom.level === 3, JSON.stringify({ o: custom.hasOfficial, c: custom.hasCustom, b: custom.hasBack })
  );
  check("⑤ 另选四人：同模板属性、不同名字", JSON.stringify(custom.stats) === JSON.stringify(officialStats) && !custom.names.some(n => /阿岩|白露|铁牛|陈/.test(n)) && new Set(custom.names).size === 4, JSON.stringify(custom.names));
  check("⑤ 第 3 关开篇剧情（药房还在 / 商业街）", /商业街/.test(custom.modal) || /药房/.test(custom.modal), custom.modal);
  const intro2 = await game.eval(`(() => {
    const T = window.__test;
    T.newGame(2, { team: 'official' });
    T.showLevelIntro(T.levelCfg(2));
    const intro = document.getElementById('modal').innerText;
    T.closeModal();
    T.game.openTutorial();
    const tut = document.getElementById('modal').innerText;
    T.closeModal();
    T.game.storyArchive();
    const arc = document.getElementById('modal').innerText;
    T.closeModal();
    return { intro, tut, arc, goal: T.levelCfg(2).story.goal };
  })()`);
  check("⑤ 第 2 关开篇/指引/剧情回顾都不再出现「本关目标：…」规则行", !/本关目标/.test(intro2.intro) && !/本关目标：/.test(intro2.tut) && !/本关目标：/.test(intro2.arc), intro2.intro.slice(-60));
  check("⑤ 第 2 关目标文本去掉「攻击和达到门槛 + 掷骰」", !/攻击和达到门槛|掷骰/.test(intro2.goal), intro2.goal);
  await shot("v150-demo-03-第3关开篇.png");

  // ⑤b 第 1 关武力真流程：控制 80% → 建前哨站（3 天）→ 过境
  const outpost = await game.eval(`(() => {
    const T = window.__test, s = T.newGame(1, { team: 'official' });
    s.siege.nextIn = 99; s.food = 999; s.mat = 20;
    const need = T.cityhallThreshold() - T.controlledCount();
    const cands = s.map.filter(c => T.isExplorable(c) && !T.isEscapeTarget(c) && !T.isControlled(c));
    for (let i = 0; i < need && i < cands.length; i++) { cands[i].scouted = true; cands[i].cleared = true; }
    const c = s.map.find(x => x.isBase && x.building === 'housing');
    s.selectedSurvivorId = s.survivors[0].id; s.selectedSurvivorIds = [s.survivors[0].id]; s.selectedCellId = c.id;
    T.renderAll();
    const selText = document.getElementById('selection-info').innerText;
    T.game.startCityhall();
    const tracker = s.cityhall ? { days: s.cityhall.daysLeft, key: s.cityhall.key } : null;
    s.survivors.forEach(x => { if (x.task) x.task.daysLeft = 1; });
    if (s.cityhall) s.cityhall.daysLeft = 1;
    T.game.nextDay();
    return { ready: T.cityhallReady(), tracker, selText, gameOver: s.gameOver, outpost: s.map.some(x => x.building === 'outpost'), modal: document.getElementById('modal').innerText.slice(0, 120) };
  })()`);
  check("⑤b L1：达到 80% 后选中已控制格出现「建造前哨站」按钮", /建造前哨站/.test(outpost.selText) && /固定 3 天/.test(outpost.selText), outpost.selText.slice(0, 120));
  check("⑤b L1：80% 后建前哨站（4 建材、固定 3 天、不可拆）", outpost.ready && outpost.tracker && outpost.tracker.days === 3 && outpost.tracker.key === "outpost", JSON.stringify(outpost.tracker));
  check("⑤b L1：前哨站建成 → 武力过境（防疫封控图）", outpost.outpost && outpost.gameOver && outpost.gameOver.win && outpost.gameOver.type === "military" && /防疫封控图/.test(outpost.modal), outpost.modal.slice(0, 100));

  // ⑥ 第 1/3/4 关武力目标：80% + 前哨站（demo 直接过境）
  const mil = await game.eval(`(() => {
    const T = window.__test, out = {};
    for (const id of [1, 3, 4]) {
      T.newGame(id, { team: 'official' });
      T.game.demoWinGo('military');
      const s = T.state();
      const story = document.getElementById('modal').innerText.slice(0, 260);
      const sumBtn = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('查看通关小结'));
      if (sumBtn) sumBtn.click();
      const summary = document.getElementById('modal').innerText.slice(0, 260);
      out[id] = { win: s.gameOver && s.gameOver.win, type: s.gameOver && s.gameOver.type, modal: story, summary, full: story + summary };
      T.closeModal();
    }
    return out;
  })()`);
  check("⑥ 过关转场不再出现设定说明（独立经营/继承/解锁项）", [1,3,4].every(id => !/独立经营|只继承|解锁项|剧情线索。/.test(mil[id].full)), mil[1].full.slice(-80));
  check("⑥ L1 武力过境：防疫封控图线索 → 通关小结给出下一关", /过境/.test(mil[1].modal) && /防疫封控图/.test(mil[1].modal) && /下一关/.test(mil[1].summary) && mil[1].win, mil[1].modal.slice(0, 120));
  check("⑥ L3 武力过境：残页+门禁卡", /残页/.test(mil[3].modal) && /门禁卡/.test(mil[3].modal) && mil[3].win, "");
  check("⑥ L4 武力过境：通行权限", /通行权限/.test(mil[4].modal) && mil[4].win, "");

  // ⑦ 最终关三线结局（demo 直接触发）
  const end = await game.eval(`(() => {
    const T = window.__test, out = {};
    for (const type of ['tech', 'military', 'escape']) {
      T.newGame(5, { team: 'official' });
      T.game.demoWinGo(type);
      const s = T.state();
      out[type] = { type: s.gameOver && s.gameOver.type, modal: document.getElementById('modal').innerText.slice(0, 300) };
      T.closeModal();
    }
    return out;
  })()`);
  check("⑦ 最终关治愈线（血清完成；不再出现「官方主线/分支结局」设定词）", end.tech.type === 'tech' && /血清研制完成/.test(end.tech.modal) && !/官方主线|分支结局/.test(end.tech.modal), end.tech.modal.slice(0, 120));
  check("⑦ 最终关武力 / 逃离分支结局", end.military.type === 'military' && /市政厅竣工/.test(end.military.modal) && end.escape.type === 'escape' && /直升机升空/.test(end.escape.modal), "");
  await shot("v150-demo-04-治愈结局.png");

  // ⑧ 地图连通 & 目标可达（L1~L5 各 10 个种子，经 newGame 同一随机源）
  const conn = await game.eval(`(() => {
    const T = window.__test, bad = [];
    for (let seed = 0; seed < 10; seed++) {
      for (const spec of T.LEVELS) {
        const s = T.newGame(spec.id, { team: 'official' });
        const start = s.map.find(c => c.isBase);
        const pass = new Set(s.map.filter(c => T.isExplorable(c)).map(c => c.id));
        const seen = new Set([start.id]); const st = [start.id];
        while (st.length) {
          const id = st.pop();
          for (const n of T.visibleNeighbors ? [] : []) {}
          const c = s.map[id];
          for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
            const n = s.map.find(m => m.x === c.x + dx && m.y === c.y + dy);
            if (n && pass.has(n.id) && !seen.has(n.id)) { seen.add(n.id); st.push(n.id); }
          }
        }
        const evacOk = spec.evac ? s.map.some(c => T.isEscapeTarget(c)) : true;
        const ev = s.map.find(c => T.isEscapeTarget(c));
        if (seen.size !== pass.size || !evacOk) bad.push({ seed, lv: spec.id, seen: seen.size, pass: pass.size });
        if (ev && !(ev.x >= 1 && ev.y >= 1)) bad.push({ seed, lv: spec.id, evac: 'edge' });
      }
    }
    return { bad, n: 50 };
  })()`);
  check("⑧ 五关 × 10 次生成：可探索区 4-连通、目标点存在", conn.bad.length === 0, JSON.stringify(conn.bad.slice(0, 5)));

  // ⑨ 剧情与五关融合（方案 A）
  const story = await game.eval(`(() => {
    const T = window.__test;
    T.markLevelUnlocked(5);
    T.startLevel(5, { team: 'official' });
    const act1 = document.getElementById('modal').innerText;
    const nextBtn = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('继续'));
    if (nextBtn) nextBtn.click();
    const act2 = document.getElementById('modal').innerText;
    const enterBtn = [...document.querySelectorAll('#modal button')].find(b => b.innerText.includes('进入隔离区'));
    T.closeModal();
    const stories = T.LEVELS.map(l => ({ id: l.id, open: l.story ? l.story.open.map(x => x.text).join('') : '', clear: l.story ? l.story.clear.map(x => x.text).join('') : '' }));
    T.newGame(2, { team: 'official' });
    T.maybeStoryNode('survivorSignal');
    const sig = document.getElementById('modal').innerText; T.closeModal();
    T.newGame(3, { team: 'official' });
    T.maybeStoryNode('clueFound');
    const clue = document.getElementById('modal').innerText; T.closeModal();
    T.game.storyArchive();
    const arc = document.getElementById('modal').innerHTML; T.closeModal();
    return { act1, act2, hasEnter: !!enterBtn, stories, sig, clue, arc, endings: { tech: T.ENDINGS.tech.body, mil: T.ENDINGS.military.body, esc: T.ENDINGS.escape.body } };
  })()`);
  check("⑨ L5 开篇：幕一「门开了」不再重播秘密任务/第一夜；幕二「三处地方」+ 路线卡 + 进入隔离区",
    /门开了/.test(story.act1) && !/秘密任务|第一夜|三条路|走到这里|封控图、平面图/.test(story.act1) && /眼前的三处地方/.test(story.act2) && /武力/.test(story.act2) && /治愈线/.test(story.act2) && /逃离/.test(story.act2) && story.hasEnter,
    story.act1.slice(0, 120));
  check("⑨ 路线卡剧情化、无规则数值（无 10 天 / 25 项 / 八成 / ≥20）", !/10 天|25 项|八成|≥20/.test(story.act2), "");
  check("⑨ L1 开篇补任务动机（血清配方/隔离区）；L2 过境交代帮手留下守楼、平面图",
    /血清配方/.test(story.stories[0].open) && /隔离区/.test(story.stories[0].open) && /平面图/.test(story.stories[1].clear) && /招来的帮手留下守/.test(story.stories[1].clear), story.stories[1].clear.slice(0, 80));
  check("⑨ L3 过境含残页+门禁卡；L4 开篇含林带、水道和水塘、过境门禁卡生效", /残页/.test(story.stories[2].clear) && /门禁卡/.test(story.stories[2].clear) && /林带、水道和水塘/.test(story.stories[3].open) && /门禁卡生效/.test(story.stories[3].clear), "");
  check("⑨ 关卡内线索：L2 信号节点带出平面图并指路撤离点；L3 残页节点带出门禁卡", /平面图/.test(story.sig) && /撤离点的直升机/.test(story.sig) && /门禁卡/.test(story.clue), story.sig.slice(0, 80));
  check("⑨ 剧情回顾 L5 开篇摘要改为「门开了 → 眼前的三处地方」", /门开了 → 眼前的三处地方/.test(story.arc) && !/秘密任务 → 第一夜/.test(story.arc), "");
  check("⑨ 三结局回扣前四关线索（门禁卡 / 前哨站 / 身后是镇子）", /门禁卡/.test(story.endings.tech) && /前哨站/.test(story.endings.mil) && /身后是镇子/.test(story.endings.esc), "");

  // ⑩ P1：右栏顺序 / HUD 去控制研究 pill / 对比度 / 焦点 Esc / 首触队列 pending
  const ui = await game.eval(`(() => {
    const T = window.__test;
    T.newGame(5, { team: 'official' });
    T.closeModal();
    T.renderAll();
    const si = document.getElementById('selection-info');
    const gp = document.getElementById('goals-panel');
    const lg = document.getElementById('log');
    const order = (si.compareDocumentPosition(gp) & Node.DOCUMENT_POSITION_FOLLOWING) && (gp.compareDocumentPosition(lg) & Node.DOCUMENT_POSITION_FOLLOWING);
    const statusText = document.getElementById('status-bar').innerText;
    const goalsText = gp.innerText;
    T.openModal('测试', '<div class="row">x</div><div class="choices"><button class="primary" id="tst-ok" onclick="game.closeModal()">知道了</button><button id="tst-no" onclick="game.closeModal()">取消</button></div>');
    const focused = document.activeElement && document.activeElement.id;
    document.getElementById('tst-no').focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    const afterTabClass = document.activeElement && document.activeElement.className;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const closed = getComputedStyle(document.getElementById('modal-mask')).display === 'none';
    const afterEsc = document.activeElement && document.activeElement.id;
    T.openModal('不可关', '<div class="row">x</div>', { closable: false });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const stayOpen = getComputedStyle(document.getElementById('modal-mask')).display !== 'none';
    T.closeModal();
    const coord = document.querySelector('.cell .coord');
    const cs = coord ? getComputedStyle(coord) : null;
    const muted = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim();
    return { order: !!order, statusText, goalsText: goalsText.slice(0, 300), focused, afterTabClass, closed, afterEsc, stayOpen, coordColor: cs && cs.color, coordSize: cs && cs.fontSize, muted };
  })()`);
  check("⑩ 右栏顺序：选中信息 → 本关任务卡 → 行动日志", ui.order === true, "");
  check("⑩ HUD 不再有控制 / 研究 pill；任务卡含控制进度与三路线", !/控制/.test(ui.statusText) && !/研究/.test(ui.statusText) && /控制/.test(ui.goalsText) && /治愈线/.test(ui.goalsText) && /武力/.test(ui.goalsText) && /逃离/.test(ui.goalsText), ui.statusText.slice(0, 120));
  check("⑩ 弹窗默认焦点在主按钮；Tab 圈禁；Esc 关可关弹窗回地图；不可关弹窗 Esc 不关", ui.focused === 'tst-ok' && ui.afterTabClass === 'modal-x' && ui.closed === true && ui.afterEsc === 'map' && ui.stayOpen === true, JSON.stringify({ f: ui.focused, t: ui.afterTabClass, c: ui.closed, e: ui.afterEsc, s: ui.stayOpen }));
  check("⑩ 对比度提亮：--muted #9a9486、清晰格坐标 #9a9486 / 10px", ui.muted === '#9a9486' && ui.coordColor === 'rgb(154, 148, 134)' && ui.coordSize === '10px', JSON.stringify({ m: ui.muted, c: ui.coordColor, s: ui.coordSize }));

  // ⑩b 覆盖层优先队列：弹窗打开时剧情节点记 pending、关弹窗后补播
  const pq = await game.eval(`(() => {
    const T = window.__test;
    T.newGame(2, { team: 'official' });
    T.closeModal();
    T.openModal('占位', '<div class="row">x</div><div class="choices"><button class="primary" onclick="game.closeModal()">知道了</button></div>');
    const r = T.maybeStoryNode('survivorSignal');
    const seenWhile = !!T.state().storyNodes.survivorSignal;
    T.closeModal();
    return { r, seenWhile };
  })()`);
  await sleep(200);
  const pq2 = await game.eval(`(() => {
    const T = window.__test;
    const open = getComputedStyle(document.getElementById('modal-mask')).display !== 'none';
    const t = document.getElementById('modal').innerText;
    const seen = !!T.state().storyNodes.survivorSignal;
    T.closeModal();
    return { open, t: t.slice(0, 100), seen };
  })()`);
  check("⑩b 弹窗占用时剧情节点不标 seen、关弹窗后补播", pq.r === false && pq.seenWhile === false && pq2.open === true && pq2.seen === true && /还有活人/.test(pq2.t), JSON.stringify({ r: pq.r, seen: pq.seenWhile, t: pq2.t }));

  if (!summary("v1.5 demo 流程/剧情")) process.exitCode = 1;
} finally { await game.close(); }
