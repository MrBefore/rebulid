// v1.5.0 M0 冒烟：新版本文件 / 新状态默认值 / 旧 v1.5 存档只读兜底 / 新存档写入
// 用法：node scripts/cdp_v150_smoke.mjs
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({
  dir: "D:\\Work\\重建僵尸大陆\\v1.5.0",
  file: "game_v1.5.0.html",
  servePort: 8051, debugPort: 9391, query: "?test=1&seed=20261227"
});
const { check, summary } = createChecker();
try {
  // ① 版本号 / 测试钩子
  const info = await game.eval(`(() => ({
    title: document.title,
    badge: (document.querySelector('.title-badge') || {}).textContent || '',
    h1: [...document.querySelectorAll('h1')].map(x => x.outerHTML).join(' '),
    hasTest: !!window.__test,
    hasGame: !!window.game
  }))()`);
  check("M0 版本号 v1.5.0（title/badge/h1）",
    /v1\.5\.0/.test(info.title) && /v1\.5\.0/.test(info.badge) && /v1\.5\.0/.test(info.h1),
    JSON.stringify(info));
  check("M0 ?test=1 测试钩子存在", info.hasTest && info.hasGame, JSON.stringify(info));

  // ② 新开 L1：新状态默认值 + 新食物上限
  const fresh = await game.eval(`(() => {
    const T = window.__test;
    const s = T.newGame(1, { team: 'official' });
    return {
      foodCapBase: s.foodCapBase, cap: T.foodCap(), food: s.food,
      stats: s.stats,
      scoutFailCount: s.scoutFailCount, buildingScavengeCount: s.buildingScavengeCount,
      l1CharmGiven: s.l1CharmGiven, harvestTipSeen: s.harvestTipSeen, farmTut: s._farmTutorialUsed,
      level: s.levelId, day: s.day
    };
  })()`);
  check("M0 L1 开局食物上限 50（40+10）", fresh.foodCapBase === 40 && fresh.cap === 50, JSON.stringify(fresh));
  check("M0 新字段默认值齐备",
    fresh.scoutFailCount === 0 && fresh.buildingScavengeCount === 0 && fresh.l1CharmGiven === false &&
    fresh.harvestTipSeen === false && fresh.farmTut === false &&
    ["scout", "attack", "scavenge", "build", "recruit", "siege", "renovate", "tech", "foodEaten"].every(k => fresh.stats[k] === 0),
    JSON.stringify(fresh));

  // ③ 旧 v1.5 存档只读兜底：塞一份 v1.5 格式存档（foodCapBase=25、无新字段）
  const legacy = await game.eval(`(() => {
    const T = window.__test, s = T.state();
    const old = JSON.parse(JSON.stringify(s));
    old.foodCapBase = 25;
    delete old.scoutFailCount; delete old.buildingScavengeCount;
    delete old.l1CharmGiven; delete old.harvestTipSeen; delete old._farmTutorialUsed;
    delete old.stats.renovate; delete old.stats.tech; delete old.stats.foodEaten;
    localStorage.setItem('rebuild_zombie_land_v15_save_1', JSON.stringify({ v: 2, ts: 1700000000000, levelId: 1, day: old.day, state: old }));
    localStorage.removeItem(T.SAVE_PREFIX + '1');
    const slot = T.readSaveSlot(1);
    return { legacy: slot && slot.legacy, bad: slot && slot.bad, day: slot && slot.day };
  })()`);
  check("M0 旧 v1.5 存档可被 readSaveSlot 识别（legacy 兜底）",
    legacy.legacy === true && legacy.bad === false, JSON.stringify(legacy));

  const loaded = await game.eval(`(() => {
    const T = window.__test;
    T.game.confirmLoad(1);
    const s = T.state();
    return {
      loaded: !!s && s.levelId === 1,
      foodCapBase: s.foodCapBase, cap: T.foodCap(),
      scoutFailCount: s.scoutFailCount, stats: s.stats,
      legacyStillThere: !!localStorage.getItem('rebuild_zombie_land_v15_save_1'),
      newKey: localStorage.getItem(T.SAVE_PREFIX + '1') != null
    };
  })()`);
  check("M0 旧档读入后 foodCapBase=40 / cap=50（旧 25 不参与）",
    loaded.loaded && loaded.foodCapBase === 40 && loaded.cap === 50, JSON.stringify(loaded));
  check("M0 旧档读入后补新字段默认值（scoutFailCount/stats 新键）",
    loaded.scoutFailCount === 0 && loaded.stats.renovate === 0 && loaded.stats.tech === 0 && loaded.stats.foodEaten === 0,
    JSON.stringify(loaded));
  check("M0 读旧档不改写旧键、未生成新键", loaded.legacyStillThere === true && loaded.newKey === false, JSON.stringify(loaded));

  // ④ 保存写到新键（旧键保留不动）
  const saved = await game.eval(`(() => {
    const T = window.__test;
    T.game.saveGame(true);
    const nw = localStorage.getItem(T.SAVE_PREFIX + '1');
    const old = localStorage.getItem('rebuild_zombie_land_v15_save_1');
    const slot = T.readSaveSlot(1);
    return { newWritten: !!nw, legacyKept: !!old, legacyFlagAfterSave: slot && slot.legacy, bad: slot && slot.bad };
  })()`);
  check("M0 保存写入新键、旧键不删", saved.newWritten && saved.legacyKept && saved.legacyFlagAfterSave === false && saved.bad === false, JSON.stringify(saved));

  // ⑤ 旧 v1.5 全局进度只读兜底（解锁/通关/引导 seen）
  const prog = await game.eval(`(() => {
    localStorage.removeItem(window.__test.LEVEL_PROGRESS_KEY);
    localStorage.setItem('rebuild_zombie_land_v15_progress', JSON.stringify({ v: 1, cleared: { 1: true }, unlocked: { 1: true, 2: true }, guideSeen: { tip_plant: true } }));
    const p = window.__test.levelProgress();
    return { cleared1: !!p.cleared[1], unlocked2: !!p.unlocked[2], seenPlant: !!p.guideSeen.tip_plant, prefs: p.prefs };
  })()`);
  check("M0 旧 v1.5 进度可读（解锁/通关/引导 seen）、prefs 默认 harvestTip=true",
    prog.cleared1 && prog.unlocked2 && prog.seenPlant && prog.prefs && prog.prefs.harvestTip === true, JSON.stringify(prog));

  // ⑥ 刷新后仍能进标题且无异常（快速冒烟）
  await game.reload(900);
  const after = await game.eval(`(() => ({ hasTest: !!window.__test, titleVisible: !document.getElementById('title-screen').classList.contains('hidden') }))()`);
  check("M0 刷新后可启动、标题界面正常", after.hasTest && after.titleVisible, JSON.stringify(after));
  await sleep(120);
} catch (e) {
  check("M0 异常", false, e.message);
} finally {
  const ok = summary("cdp_v150_smoke");
  await game.close();
  process.exit(ok ? 0 : 1);
}
