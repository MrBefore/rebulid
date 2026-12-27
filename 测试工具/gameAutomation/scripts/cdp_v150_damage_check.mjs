// v1.5.0 开发：野外建筑 75% 破损 / 翻新后才能使用
// 用法：node scripts/cdp_v150_damage_check.mjs
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({
  dir: "D:\\Work\\重建僵尸大陆\\v1.5.0",
  file: "game_v1.5.0.html",
  servePort: 8059, debugPort: 9399, query: "?test=1&seed=20261227"
});
const { check, summary } = createChecker();
try {
  await game.eval(`(() => {
    window.__dmg = {
      BR: ["housing","warehouse","farm","bar","watchtower","school","hospital","police","supermarket"],
      fresh(lvl){
        const T = window.__test;
        T.closeModal(); T.clearPendingHints();
        const st = T.newGame(lvl || 1, { team: 'official' });
        st.siege.nextIn = 99; st.food = 100; st.mat = 40;
        return st;
      },
      findCell(st){
        return st.map.find(x => !x.isBase && x.type === 'zombie' && x.building &&
          !['ruin','evac','police_hq'].includes(x.building));
      },
      sel(st, c, s){
        st.selectedCellId = c.id;
        st.selectedSurvivorId = s.id;
        st.selectedSurvivorIds = [s.id];
        window.__test.renderAll();
      },
      logs(){ return window.__test.state().log.map(e => e.msg).join('\\n'); },
      uiText(){ return document.getElementById('selection-info').textContent; },
      modalOpen(){ return document.getElementById('modal-mask').style.display !== 'none'; }
    };
  })()`);

  // ---------- ① 分布：约 75%，池塘/树林不破损，超市会破损，基地/目标点不破损 ----------
  const dist = await game.eval(`(() => {
    const T = window.__test, D = window.__dmg;
    const out = { games: 0, breakable: 0, damaged: 0, nonBool: 0, badType: 0, badBase: 0, badEscape: 0,
      supermarket: 0, supermarketDamaged: 0, pond: 0, pondDamaged: 0, forest: 0, forestDamaged: 0 };
    for (let lv = 1; lv <= 5; lv++) {
      for (let i = 0; i < 80; i++) {
        const st = T.newGame(lv, { team: 'official' });
        out.games++;
        for (const c of st.map) {
          if (typeof c.damaged !== 'boolean') out.nonBool++;
          if (c.damaged) {
            if (!D.BR.includes(c.building)) out.badType++;
            if (c.isBase) out.badBase++;
            if (T.isEscapeTarget(c)) out.badEscape++;
          }
          if (c.building === 'pond') { out.pond++; if (c.damaged) out.pondDamaged++; }
          if (c.building === 'forest') { out.forest++; if (c.damaged) out.forestDamaged++; }
          if (c.building === 'supermarket') { out.supermarket++; if (c.damaged) out.supermarketDamaged++; }
          if (!c.isBase && !T.isEscapeTarget(c) && D.BR.includes(c.building)) {
            out.breakable++;
            if (c.damaged) out.damaged++;
          }
        }
      }
    }
    out.ratio = out.breakable ? out.damaged / out.breakable : 0;
    return out;
  })()`);
  check("① 400 局：可破损野外建筑全部带布尔 damaged 标记", dist.nonBool === 0, JSON.stringify(dist));
  check("① 破损概率约 75%（0.70~0.80）", dist.ratio >= 0.70 && dist.ratio <= 0.80, "ratio=" + dist.ratio.toFixed(4) + " " + dist.damaged + "/" + dist.breakable);
  check("① 池塘/树林不破损（样本里出现过）", dist.pond > 0 && dist.forest > 0 && dist.pondDamaged === 0 && dist.forestDamaged === 0, JSON.stringify({ pond: dist.pond, pd: dist.pondDamaged, forest: dist.forest, fd: dist.forestDamaged }));
  check("① 超市会破损", dist.supermarket > 0 && dist.supermarketDamaged > 0, JSON.stringify({ n: dist.supermarket, d: dist.supermarketDamaged }));
  check("① 基地格 / 撤离目标不破损", dist.badBase === 0 && dist.badEscape === 0, JSON.stringify({ badBase: dist.badBase, badEscape: dist.badEscape }));
  check("① 只有 9 类建筑可破损（其它类型 damaged 必为 false）", dist.badType === 0, "badType=" + dist.badType);

  // ---------- ② 破损格：不计入上限、防御 0、界面按钮、功能禁用、搜刮照常 ----------
  const broken = await game.eval(`(() => {
    const T = window.__test, D = window.__dmg;
    const st = D.fresh(1);
    const c = D.findCell(st);
    Object.assign(c, { scouted: true, cleared: true, zombie: 0, building: 'farm', damaged: true,
      pendingRenovation: false, buildProject: null, type: 'zombie', lootFood: 5, survivorFound: true,
      recruitTries: 0, searchCount: 0 });
    const s = st.survivors[0];
    s.actedToday = false; s.task = null; s.assignedCell = null;
    D.sel(st, c, s);
    const ui = D.uiText();
    const base = T.cellDefParts(c).base;
    const total = T.cellDefPower(c);
    const cntDamaged = T.buildingCount('farm');
    c.damaged = false; const cntIntact = T.buildingCount('farm'); c.damaged = true;
    T.game.plantMenu();
    const plantTask = s.task && s.task.type;
    const plantLog = D.logs().includes('农田破损');
    s.actedToday = false; s.task = null;
    T.game.station();
    const stationTask = s.task && s.task.type;
    const stationLog = D.logs().includes('先翻新才能驻扎');
    T.game.openRebuildMenu();
    const rebuildOpen = D.modalOpen();
    const rebuildLog = D.logs().includes('破损建筑要先翻新');
    T.closeModal();
    // 搜刮照常（换一个没行动的人）
    const s2 = st.survivors[1] || st.survivors[0];
    s2.actedToday = false; s2.task = null;
    st.selectedSurvivorId = s2.id; st.selectedSurvivorIds = [s2.id];
    const sc0 = st.stats.scavenge;
    T.game.scavenge();
    const scavenged = st.stats.scavenge - sc0;
    T.closeModal();
    return { ui, base, total, cntDamaged, cntIntact, plantTask, plantLog, stationTask, stationLog,
      rebuildOpen, rebuildLog, scavenged };
  })()`);
  check("② 破损格：农田不计入上限", broken.cntIntact === broken.cntDamaged + 1, JSON.stringify({ d: broken.cntDamaged, i: broken.cntIntact }));
  check("② 破损格：建筑基础防御与总防御为 0", broken.base === 0 && broken.total === 0, JSON.stringify({ base: broken.base, total: broken.total }));
  check("② 破损格 UI：显示搜刮/招募/翻新/拆平，无种植/驻扎",
    broken.ui.includes('搜刮') && broken.ui.includes('招募') && broken.ui.includes('翻新') && broken.ui.includes('拆平') &&
    !broken.ui.includes('种植') && !broken.ui.includes('驻扎'), broken.ui.slice(0, 260));
  check("② 破损农田不能种植（任务未开始 + 有提示）", broken.plantTask == null && broken.plantLog, JSON.stringify({ task: broken.plantTask, log: broken.plantLog }));
  check("② 破损格不能驻扎（任务未开始 + 有提示）", broken.stationTask == null && broken.stationLog, JSON.stringify({ task: broken.stationTask, log: broken.stationLog }));
  check("② 破损格不能改造（弹窗未打开 + 有提示）", broken.rebuildOpen === false && broken.rebuildLog, JSON.stringify({ open: broken.rebuildOpen, log: broken.rebuildLog }));
  check("② 破损格仍可搜刮（照常生效）", broken.scavenged === 1, "scavenges=" + broken.scavenged);

  // ---------- ③ 破损格拆平照常（返还一半建材） ----------
  const demo = await game.eval(`(() => {
    const T = window.__test, D = window.__dmg;
    const st = D.fresh(1);
    const c = D.findCell(st);
    Object.assign(c, { scouted: true, cleared: true, zombie: 0, building: 'warehouse', damaged: true,
      pendingRenovation: false, buildProject: null, type: 'zombie' });
    const s = st.survivors[0]; s.actedToday = false; s.task = null;
    D.sel(st, c, s);
    st.mat = 0;
    T.game.demolishBuilding();
    return { building: c.building, damaged: c.damaged, mat: st.mat, intact: T.isControlled(c) };
  })()`);
  check("③ 破损仓库可拆平：变荒地、破损标记清除、返还 1 建材",
    demo.building === 'ruin' && demo.damaged === false && demo.mat === 1, JSON.stringify(demo));

  // ---------- ④ 翻新：花建材/天数 → 完成恢复功能与上限 ----------
  const renovate = await game.eval(`(async () => {
    const T = window.__test, D = window.__dmg;
    const st = D.fresh(1);
    const c = D.findCell(st);
    Object.assign(c, { scouted: true, cleared: true, zombie: 0, building: 'farm', damaged: true,
      pendingRenovation: false, buildProject: null, type: 'zombie' });
    const s = st.survivors[0]; s.actedToday = false; s.task = null;
    D.sel(st, c, s);
    const mat0 = st.mat;
    const cnt0 = T.buildingCount('farm');
    const rawCost = T.buildingMatCost('farm');
    const effCost = T.effectiveMatCost(rawCost);
    const expectDays = Math.max(1, T.renovateDays('farm') - Math.floor(T.effectiveStat(s, 'construction') / 5));
    T.game.startRenovate();
    const started = c.buildProject && c.buildProject.renovate === true;
    const days = c.buildProject && c.buildProject.daysLeft;
    const taskType = s.task && s.task.type;
    const matAfter = st.mat;
    const spent = mat0 - matAfter;
    // 推进到完成
    if (c.buildProject) c.buildProject.daysLeft = 1;
    if (s.task) s.task.daysLeft = 1;
    T.game.nextDay();
    await new Promise(r => setTimeout(r, 200));
    const after = { damaged: c.damaged, buildProject: c.buildProject, cnt: T.buildingCount('farm') };
    // 完成后应能种植
    s.actedToday = false; s.task = null;
    D.sel(st, c, s);
    T.closeModal();
    T.game.plantMenu();
    const plantTask = s.task && s.task.type;
    return { started, days, expectDays, taskType, spent, effCost, cnt0, after, plantTask };
  })()`);
  check("④ 破损野外建筑可翻新：标记、天数与建造点数一致", renovate.started && renovate.taskType === 'renovate' && renovate.days === renovate.expectDays, JSON.stringify({ d: renovate.days, e: renovate.expectDays, t: renovate.taskType }));
  check("④ 翻新按现有口径花建材", renovate.spent === renovate.effCost, JSON.stringify({ spent: renovate.spent, eff: renovate.effCost }));
  check("④ 次日完成：damaged 清掉、buildProject 清空、重新计入上限 +1",
    renovate.after.damaged === false && renovate.after.buildProject == null && renovate.after.cnt === renovate.cnt0 + 1,
    JSON.stringify(renovate.after));
  check("④ 翻新后功能恢复（可种植）", renovate.plantTask === 'plant', "task=" + renovate.plantTask);

  // ---------- ⑤ 进驻事件延到翻新完成：清除时不触发 ----------
  const entry = await game.eval(`(async () => {
    const T = window.__test, D = window.__dmg;
    const st = D.fresh(1);
    st.forceEvents = true;
    st.visitedEvents = {};
    st.stats.attack = 0;
    const c = D.findCell(st);
    Object.assign(c, { scouted: true, cleared: false, zombie: 1, building: 'watchtower', damaged: true,
      pendingRenovation: false, buildProject: null, type: 'zombie', survivorFound: false, lootFood: 0 });
    const s = st.survivors[0]; s.actedToday = false; s.task = null;
    D.sel(st, c, s);
    T.game.attack();
    await new Promise(r => setTimeout(r, 120));
    const clearedNow = c.cleared;
    const seenAtClear = st.visitedEvents['watchtower'] || null;
    T.closeModal();
    // 翻新到完成
    const s2 = st.survivors[1] || st.survivors[0];
    s2.actedToday = false; s2.task = null;
    D.sel(st, c, s2);
    T.game.startRenovate();
    if (c.buildProject) c.buildProject.daysLeft = 1;
    if (s2.task) s2.task.daysLeft = 1;
    T.game.nextDay();
    await new Promise(r => setTimeout(r, 200));
    const seenAfter = st.visitedEvents['watchtower'] || null;
    T.closeModal();
    return { clearedNow, seenAtClear, seenAfter, damaged: c.damaged, hasTask: !!c.buildProject };
  })()`);
  check("⑤ 破损建筑清除成功但不触发进驻事件", entry.clearedNow === true && entry.seenAtClear == null, JSON.stringify({ cleared: entry.clearedNow, seen: entry.seenAtClear }));
  check("⑤ 翻新完成后才触发进驻事件", entry.seenAfter != null && entry.damaged === false, JSON.stringify({ seen: entry.seenAfter, damaged: entry.damaged }));

  // ---------- ⑥ 旧档兼容：缺 damaged 字段时补 false ----------
  const legacy = await game.eval(`(() => {
    const T = window.__test;
    const old = JSON.parse(JSON.stringify(T.state()));
    old.map.forEach(c => { delete c.damaged; });
    const ok = T.applyLoadedState(old);
    const allFalse = T.state().map.every(c => c.damaged === false);
    return { ok, allFalse };
  })()`);
  check("⑥ 旧档缺 damaged：读档后全部补为 false", legacy.ok === true && legacy.allFalse === true, JSON.stringify(legacy));

  // ---------- ⑦ 存档持久化：damaged=true 存进去读回来仍是 true ----------
  const persisted = await game.eval(`(() => {
    const T = window.__test, D = window.__dmg;
    const st = D.fresh(1);
    const c = D.findCell(st);
    c.damaged = true;
    T.game.saveGame(true);
    const raw = localStorage.getItem(T.SAVE_PREFIX + '1');
    const saved = raw ? JSON.parse(raw).state.map.find(x => x.id === c.id) : null;
    return { savedDamaged: saved ? saved.damaged : null };
  })()`);
  check("⑦ 存档保留 damaged 字段", persisted.savedDamaged === true, JSON.stringify(persisted));

  await sleep(120);
} catch (e) {
  check("破损专项异常", false, e.message);
} finally {
  const ok = summary("cdp_v150_damage");
  await game.close();
  process.exit(ok ? 0 : 1);
}
