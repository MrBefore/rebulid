// v1.5 正式版专属验收（M5）：线索格 / 独立存档与跨关进度 / 演示入口 / 三通关
// 用法：node scripts/cdp_v15_formal_check.mjs
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({
  dir: "D:\\Work\\重建僵尸大陆\\v1.5.0",
  file: "game_v1.5.0.html",
  servePort: 8055, debugPort: 9395, query: "?test=1&seed=20261227"
});
const { check, summary } = createChecker();
try {
  // ============ F1 线索格 / 线索节点（Q3） ============
  // ① L3：仅侦察医院/学校不触发；清空并受控后才触发残页 + 门禁卡
  const l3scout = await game.eval(`(() => {
    const T = window.__test;
    const s = T.newGame(3, { team: 'official' });
    const cell = s.map.find(c => !c.isBase && !T.isEscapeTarget(c) && (c.building === 'hospital' || c.building === 'school'));
    const nb = s.map.find(n => n.type !== 'forest' && n.type !== 'ruins' && !n.isBase && !T.isEscapeTarget(n) && Math.abs(n.x - cell.x) + Math.abs(n.y - cell.y) === 1);
    if (nb) nb.scouted = true;
    cell.survivorFound = false;
    const sv = s.survivors.find(x => x.status !== 'dead' && !x.actedToday);
    s.stats.scout = 0;
    s.selectedSurvivorIds = [sv.id];
    s.selectedCellId = cell.id;
    T.game.scout();
    return { cellId: cell.id, scouted: cell.scouted, cleared: cell.cleared, controlled: T.isControlled(cell),
      guideFired: !!(s.guideFired && s.guideFired.clueFound), node: !!(s.storyNodes && s.storyNodes.clueFound) };
  })()`);
  check("F1 L3 仅侦察医院/学校：不触发 clueFound（清空前不算线索）",
    l3scout.scouted === true && l3scout.cleared === false && l3scout.controlled === false && l3scout.guideFired === false && l3scout.node === false,
    JSON.stringify(l3scout));
  await sleep(220);
  const l3clear = await game.eval(`(() => {
    const T = window.__test, s = T.state();
    T.closeModal();
    const cell = s.map.find(c => c.id === ${l3scout.cellId});
    const sv = s.survivors.find(x => x.status !== 'dead');
    sv.actedToday = false; sv.task = null;
    s.stats.attack = 0;
    s.selectedSurvivorIds = [sv.id];
    s.selectedCellId = cell.id;
    T.game.attack();
    const t = document.getElementById('modal').innerText || '';
    return { cleared: cell.cleared, controlled: T.isControlled(cell), guideFired: !!s.guideFired.clueFound, node: !!s.storyNodes.clueFound,
      open: getComputedStyle(document.getElementById('modal-mask')).display !== 'none', modal: t.slice(0, 160) };
  })()`);
  check("F1 L3 清空并受控的医院/学校：触发残页 + 门禁卡节点，标记引导完成",
    l3clear.cleared === true && l3clear.controlled === true && l3clear.guideFired === true && l3clear.node === true && l3clear.open === true && /残页/.test(l3clear.modal) && /门禁卡/.test(l3clear.modal),
    JSON.stringify(l3clear));

  // ② L3：未侦察直接清空不算受控 → 不触发；随后侦察使其受控 → 补触发
  const l3late = await game.eval(`(() => {
    const T = window.__test;
    const s = T.newGame(3, { team: 'official' });
    T.closeModal();
    const cell = s.map.find(c => !c.isBase && !T.isEscapeTarget(c) && (c.building === 'hospital' || c.building === 'school'));
    const nb = s.map.find(n => n.type !== 'forest' && n.type !== 'ruins' && !n.isBase && !T.isEscapeTarget(n) && Math.abs(n.x - cell.x) + Math.abs(n.y - cell.y) === 1);
    if (nb) nb.scouted = true;
    cell.survivorFound = false;
    const sv = s.survivors.find(x => x.status !== 'dead' && !x.actedToday);
    s.stats.attack = 0;
    s.selectedSurvivorIds = [sv.id];
    s.selectedCellId = cell.id;
    T.game.attack();
    const afterAttack = { cleared: cell.cleared, scouted: cell.scouted, controlled: T.isControlled(cell), node: !!s.storyNodes.clueFound, fired: !!s.guideFired.clueFound };
    sv.actedToday = false; sv.task = null;
    s.stats.scout = 0;
    s.selectedSurvivorIds = [sv.id];
    s.selectedCellId = cell.id;
    T.game.scout();
    const t = document.getElementById('modal').innerText || '';
    return { afterAttack, afterScout: { cleared: cell.cleared, scouted: cell.scouted, controlled: T.isControlled(cell), node: !!s.storyNodes.clueFound, fired: !!s.guideFired.clueFound, modal: t.slice(0, 120) } };
  })()`);
  check("F1 L3 未侦察直接清空：不触发；侦察后受控才补触发线索节点",
    l3late.afterAttack.cleared === true && l3late.afterAttack.scouted === false && l3late.afterAttack.controlled === false && l3late.afterAttack.node === false &&
    l3late.afterScout.scouted === true && l3late.afterScout.controlled === true && l3late.afterScout.node === true && /残页/.test(l3late.afterScout.modal),
    JSON.stringify(l3late));

  // ③ L2：幸存者信号节点带出「隔离区平面图」并指路撤离点
  const l2sig = await game.eval(`(() => {
    const T = window.__test;
    const s = T.newGame(2, { team: 'official' });
    T.closeModal();
    const cell = s.map.find(c => c.survivorFound && c.type !== 'forest' && c.type !== 'ruins' && !c.isBase && !T.isEscapeTarget(c) && !c.scouted);
    const nb = s.map.find(n => n.type !== 'forest' && n.type !== 'ruins' && !n.isBase && !T.isEscapeTarget(n) && Math.abs(n.x - cell.x) + Math.abs(n.y - cell.y) === 1);
    if (nb) nb.scouted = true;
    const sv = s.survivors.find(x => x.status !== 'dead' && !x.actedToday);
    s.stats.scout = 0;
    s.selectedSurvivorIds = [sv.id];
    s.selectedCellId = cell.id;
    T.game.scout();
    const t = document.getElementById('modal').innerText || '';
    return { scouted: cell.scouted, node: !!s.storyNodes.survivorSignal, modal: t.slice(0, 200) };
  })()`);
  check("F1 L2 首次侦察幸存者信号格：触发「还有活人」，节点带出隔离区平面图并指路撤离点",
    l2sig.scouted === true && l2sig.node === true && /平面图/.test(l2sig.modal) && /撤离点的直升机/.test(l2sig.modal),
    JSON.stringify(l2sig));

  // ④ L2：医院/学校的 clueFound 触发已去掉（侦察不触发）
  const l2clue = await game.eval(`(() => {
    const T = window.__test;
    const s = T.newGame(2, { team: 'official' });
    T.closeModal();
    const cell = s.map.find(c => !c.isBase && !T.isEscapeTarget(c) && (c.building === 'hospital' || c.building === 'school'));
    const nb = s.map.find(n => n.type !== 'forest' && n.type !== 'ruins' && !n.isBase && !T.isEscapeTarget(n) && Math.abs(n.x - cell.x) + Math.abs(n.y - cell.y) === 1);
    if (nb) nb.scouted = true;
    cell.survivorFound = false;
    const sv = s.survivors.find(x => x.status !== 'dead' && !x.actedToday);
    s.stats.scout = 0;
    s.selectedSurvivorIds = [sv.id];
    s.selectedCellId = cell.id;
    T.game.scout();
    return { scouted: cell.scouted, fired: !!(s.guideFired && s.guideFired.clueFound), node: !!(s.storyNodes && s.storyNodes.clueFound) };
  })()`);
  check("F1 L2 医院/学校不再触发 clueFound（L2 线索改挂幸存者信号）",
    l2clue.scouted === true && l2clue.fired === false && l2clue.node === false, JSON.stringify(l2clue));

  // ⑤ L3 引导 brief 改为「清空医院或学校」
  const l3brief = await game.eval(`(() => {
    const T = window.__test;
    const step = (T.GUIDE_MAIN[3] || []).find(x => x.id === 'l3_clue');
    return step ? step.brief : '';
  })()`);
  check("F1 L3 引导 brief = 清空医院或学校", l3brief === "清空医院或学校", l3brief);

  // ============ F2 独立存档槽 + 跨关全局进度（Q6=A；12-27 用户三问全选 A） ============
  // ① 旧 demo 的 progress / guide 键不迁移、不删除，正式版全新进度
  const f2fresh = await game.eval(`(() => {
    const T = window.__test;
    T.closeModal();
    localStorage.clear();
    localStorage.setItem('rebuild_zombie_land_v15demo_progress', JSON.stringify({ v: 2, cleared: { 2: true }, unlocked: { 2: true, 3: true } }));
    localStorage.setItem('rebuild_zombie_land_v15demo_guide', JSON.stringify({ l1_pickSurvivor: true, tip_siege: true }));
    return {
      unlocked2: T.isLevelUnlocked(2),
      seen: Object.keys(T.guideSeen()).length,
      oldKept: !!localStorage.getItem('rebuild_zombie_land_v15demo_progress') && !!localStorage.getItem('rebuild_zombie_land_v15demo_guide'),
      progressKey: T.LEVEL_PROGRESS_KEY,
      savePrefix: T.SAVE_PREFIX
    };
  })()`);
  check("F2 旧 demo 进度/引导不迁移（选 A）：正式版全新进度；旧键保留",
    f2fresh.unlocked2 === false && f2fresh.seen === 0 && f2fresh.oldKept === true && f2fresh.progressKey === "rebuild_zombie_land_v150_progress" && f2fresh.savePrefix === "rebuild_zombie_land_v150_save_",
    JSON.stringify(f2fresh));

  // ② 每关独立槽：L2 + L5 并存；标题摘要 = 最近存档；列表 → 读 L2 槽恢复
  const f2save = await game.eval(`(() => {
    const T = window.__test;
    T.closeModal();
    ['rebuild_zombie_land_v15demo_progress', 'rebuild_zombie_land_v15demo_guide'].forEach(k => localStorage.removeItem(k));
    T.newGame(2, { team: 'official' });
    T.state().day = 5; T.state().food = 77; T.state().onboardDone = true;
    T.game.saveGame(true);
    T.newGame(5, { team: 'official' });
    T.state().day = 9; T.state().food = 99; T.state().onboardDone = true;
    T.game.saveGame(true);
    const k2 = T.saveKeyFor(2), k5 = T.saveKeyFor(5);
    const d2 = JSON.parse(localStorage.getItem(k2)); d2.ts = 1000; localStorage.setItem(k2, JSON.stringify(d2));
    const d5 = JSON.parse(localStorage.getItem(k5)); d5.ts = 2000; localStorage.setItem(k5, JSON.stringify(d5));
    T.updateSaveInfo();
    const infos = T.allSavedInfos().map(x => ({ lv: x.levelId, day: x.day, bad: x.bad }));
    const titleSum = document.getElementById('title-save-sum').innerText;
    const slotPayloads = [k2, k5].map(k => { const d = JSON.parse(localStorage.getItem(k)); return { v: d.v, lv: d.levelId, day: d.day, hasState: !!d.state }; });
    // 切到 L5，再读 L2 槽
    T.newGame(5, { team: 'official' });
    T.state().day = 9;
    T.game.loadGame();
    const listText = document.getElementById('modal').innerText;
    const listRows = document.querySelectorAll('#modal .lvl-card').length;
    T.game.confirmLoad(2);
    const s = T.state();
    return { infos, titleSum, slotPayloads, listText: listText.replace(/\\s+/g, ' ').slice(0, 300), listRows,
      after: { levelId: s.levelId, day: s.day, food: s.food, mapLen: s.map.length, titleHidden: document.getElementById('title-screen').classList.contains('hidden') } };
  })()`);
  check("F2 每关独立存档槽：L2（第 5 天）与 L5（第 9 天）并存，写独立键且带 v/ts/关卡号/天数",
    f2save.infos.length === 2 && f2save.infos.some(x => x.lv === 2 && x.day === 5 && !x.bad) && f2save.infos.some(x => x.lv === 5 && x.day === 9 && !x.bad) &&
    f2save.slotPayloads.every(x => x.v === 2 && x.hasState && x.day > 0) && f2save.slotPayloads[0].lv === 2 && f2save.slotPayloads[1].lv === 5,
    JSON.stringify(f2save.slotPayloads));
  check("F2 标题摘要 = 最近一次存档（第 5 关 · 第 9 天）", f2save.titleSum === "第 5 关 · 第 9 天", f2save.titleSum);
  check("F2 加载存档列表：列出有存档的关（第 2/5 关、第 5/9 天）",
    f2save.listRows === 2 && /旧住宅区/.test(f2save.listText) && /隔离区核心区/.test(f2save.listText) && /第 5 天/.test(f2save.listText) && /第 9 天/.test(f2save.listText),
    f2save.listText.slice(0, 160));
  check("F2 L2 存档 → 开 L5 → 读 L2 槽恢复（关卡/天数/食物/地图 8×8/标题隐藏）",
    f2save.after.levelId === 2 && f2save.after.day === 5 && f2save.after.food === 77 && f2save.after.mapLen === 64 && f2save.after.titleHidden === true,
    JSON.stringify(f2save.after));

  // ③ 全局进度：L2 通关解锁 L3、L4 仍锁；选关「继续」按每关槽显示
  const f2levels = await game.eval(`(() => {
    const T = window.__test;
    T.closeModal();
    T.markLevelCleared(2);
    const p = T.levelProgress();
    const unlocked = { u1: T.isLevelUnlocked(1), u2: T.isLevelUnlocked(2), u3: T.isLevelUnlocked(3), u4: T.isLevelUnlocked(4) };
    const cleared = { c2: T.isLevelCleared(2), c1: T.isLevelCleared(1) };
    T.markLevelUnlocked(5);
    T.showTitleScreen();
    T.game.openLevelSelect();
    const rows = [...document.querySelectorAll('#modal .lvl-card')].map(x => ({ t: x.innerText }));
    T.closeModal();
    const row = (name) => rows.find(r => r.t.includes(name)) || { t: '' };
    return { p: { v: p.v, cleared: p.cleared, unlocked: p.unlocked, hasGuideSeen: !!p.guideSeen }, unlocked, cleared,
      tag1: /继续/.test(row('南郊检查站').t), tag2: /继续/.test(row('旧住宅区').t), tag3: /继续/.test(row('商业街与中心医院').t), tag5: /继续/.test(row('隔离区核心区').t) };
  })()`);
  check("F2 全局进度：通关 L2 解锁 L3、L4 仍锁；进度对象含 cleared/unlocked/guideSeen",
    f2levels.unlocked.u1 === true && f2levels.unlocked.u2 === true && f2levels.unlocked.u3 === true && f2levels.unlocked.u4 === false &&
    f2levels.cleared.c2 === true && f2levels.cleared.c1 === false && f2levels.p.hasGuideSeen === true && f2levels.p.cleared["2"] === true,
    JSON.stringify(f2levels.unlocked) + JSON.stringify(f2levels.cleared));
  check("F2 选关「继续」标按每关存档显示：L2/L5 有，L1/L3 无",
    f2levels.tag2 === true && f2levels.tag5 === true && f2levels.tag1 === false && f2levels.tag3 === false,
    JSON.stringify({ t1: f2levels.tag1, t2: f2levels.tag2, t3: f2levels.tag3, t5: f2levels.tag5 }));

  // ④ 引导 seen 跨新游戏保留；resetGuideProgress 只清引导
  const f2guide = await game.eval(`(() => {
    const T = window.__test;
    T.closeModal();
    T.newGame(2, { team: 'official' });
    T.guideMarkSeen('l2_signal');
    T.newGame(2, { team: 'official' });
    const seen = T.guideSeen();
    const raw = JSON.parse(localStorage.getItem(T.LEVEL_PROGRESS_KEY) || '{}');
    T.resetGuideProgress();
    return { hasSeen: !!seen.l2_signal, progHas: !!(raw.guideSeen && raw.guideSeen.l2_signal), seenAfterReset: Object.keys(T.guideSeen()).length,
      clearedKept: T.isLevelCleared(2), unlockedKept: T.isLevelUnlocked(3) };
  })()`);
  check("F2 引导 seen 跨新游戏保留（存于全局进度）；resetGuideProgress 只清引导不清解锁",
    f2guide.hasSeen === true && f2guide.progHas === true && f2guide.seenAfterReset === 0 && f2guide.clearedKept === true && f2guide.unlockedKept === true,
    JSON.stringify(f2guide));

  // ⑤ 坏档只影响该槽
  const f2bad = await game.eval(`(() => {
    const T = window.__test;
    T.closeModal();
    localStorage.setItem(T.saveKeyFor(3), '{bad json');
    const s4 = T.newGame(4, { team: 'official' });
    const broken4 = Object.assign({}, s4, { map: s4.map.slice(0, 3), day: 3 });
    localStorage.setItem(T.saveKeyFor(4), JSON.stringify({ v: 2, ts: 3000, levelId: 4, day: 3, state: broken4 }));
    T.newGame(2, { team: 'official' });
    const infos = T.allSavedInfos().map(x => ({ lv: x.levelId, bad: !!x.bad }));
    T.game.loadGame();
    const listText = document.getElementById('modal').innerText;
    T.game.confirmLoad(3);
    const err3 = document.getElementById('modal').innerText;
    const lvAfter3 = T.state().levelId;
    T.closeModal();
    T.game.loadGame();
    T.game.confirmLoad(4);
    const err4 = document.getElementById('modal').innerText;
    const lvAfter4 = T.state().levelId;
    T.closeModal();
    const slot2 = T.readSaveSlot(2);
    return { infos, listHasBad: /损坏/.test(listText), err3: /损坏/.test(err3), lvAfter3, err4: /对不上/.test(err4), lvAfter4, slot2Valid: !!(slot2 && !slot2.bad && slot2.day === 5) };
  })()`);
  check("F2 坏档只影响该槽：列表标损坏 / 读档弹提示 / 当前进度与有效 L2 槽不受损",
    f2bad.infos.find(x => x.lv === 3).bad === true && f2bad.infos.find(x => x.lv === 4).bad === true && f2bad.listHasBad === true &&
    f2bad.err3 === true && f2bad.lvAfter3 === 2 && f2bad.err4 === true && f2bad.lvAfter4 === 2 && f2bad.slot2Valid === true,
    JSON.stringify(f2bad).slice(0, 240));

  // ⑥ 读档后 syncGuide 恢复未完成引导
  const f2sync = await game.eval(`(() => {
    const T = window.__test;
    T.closeModal();
    T.resetGuideProgress();
    T.newGame(2, { team: 'official' });
    const s = T.state();
    s.onboardDone = false; s.onboardSeen = {}; s.day = 2;
    T.game.saveGame(true);
    T.newGame(5, { team: 'official' });
    T.game.confirmLoad(2);
    const g = T.guideState();
    const tip = document.getElementById('onboard-tip');
    return { active: g.active, queue: g.queue, first: g.queue[0], len: g.queue.length, hasTip: !!tip && tip.innerText.length > 0,
      tipText: tip ? tip.innerText.slice(0, 60) : '', lv: T.state().levelId, day: T.state().day };
  })()`);
  check("F2 读档后 syncGuide() 恢复未完成引导（L2 队列 11 步、气泡显示、状态为存档第 2 天）",
    f2sync.active === true && f2sync.len === 11 && f2sync.first === 'l1_pickSurvivor' && f2sync.hasTip === true && f2sync.lv === 2 && f2sync.day === 2,
    JSON.stringify({ a: f2sync.active, len: f2sync.len, first: f2sync.first, tip: f2sync.tipText }));

  // ⑦ 导出 / 导入单关 JSON 往返
  const f2export = await game.eval(`(async () => {
    const T = window.__test;
    T.closeModal();
    T.newGame(3, { team: 'official' });
    T.state().day = 7; T.state().food = 66; T.state().onboardDone = true;
    const origCreate = URL.createObjectURL, origRevoke = URL.revokeObjectURL, origClick = HTMLAnchorElement.prototype.click;
    let captured = null;
    URL.createObjectURL = (b) => { captured = b; return 'blob:test'; };
    URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = function () {};
    T.game.exportSave();
    HTMLAnchorElement.prototype.click = origClick;
    URL.createObjectURL = origCreate; URL.revokeObjectURL = origRevoke;
    const text = captured ? await captured.text() : '';
    const obj = text ? JSON.parse(text) : null;
    return { text, hasText: !!text, v: obj && obj.v, levelId: obj && obj.levelId, day: obj && obj.day, stateDay: obj && obj.state && obj.state.day, stateFood: obj && obj.state && obj.state.food };
  })()`);
  check("F2 导出单关 JSON：含 v/ts/关卡号/天数/state（L3 第 7 天 食物 66）",
    f2export.hasText === true && f2export.v === 2 && f2export.levelId === 3 && f2export.day === 7 && f2export.stateDay === 7 && f2export.stateFood === 66,
    JSON.stringify({ v: f2export.v, lv: f2export.levelId, day: f2export.day, food: f2export.stateFood }));

  const importExpr = `(async () => {
    const T = window.__test;
    T.closeModal();
    T.newGame(5, { team: 'official' });
    localStorage.removeItem(T.saveKeyFor(3));
    const origCreateEl = document.createElement.bind(document);
    let inputEl = null;
    document.createElement = function (tag) {
      const el = origCreateEl(tag);
      if (String(tag).toLowerCase() === 'input') { inputEl = el; el.click = function () {}; }
      return el;
    };
    T.game.importSave();
    document.createElement = origCreateEl;
    if (!inputEl) return { error: 'no input' };
    const file = new File([${JSON.stringify(f2export.text)}], 'save.json', { type: 'application/json' });
    Object.defineProperty(inputEl, 'files', { value: [file], configurable: true });
    inputEl.onchange();
    await new Promise(r => setTimeout(r, 300));
    const s = T.state();
    const slot = T.readSaveSlot(3);
    return { error: null, lv: s.levelId, day: s.day, food: s.food, mapLen: s.map.length, slot: slot || null,
      slotExists: !!localStorage.getItem(T.saveKeyFor(3)), titleSum: document.getElementById('title-save-sum').innerText };
  })()`;
  const f2import = await game.eval(importExpr);
  check("F2 导入单关 JSON：写入对应 L3 槽并进入该关（关卡/天数/食物/地图 9×9 一致，标题摘要更新）",
    f2import.error === null && f2import.lv === 3 && f2import.day === 7 && f2import.food === 66 && f2import.mapLen === 81 && f2import.slot && f2import.slot.levelId === 3 && f2import.slot.day === 7 && !f2import.slot.bad && f2import.slotExists === true && f2import.titleSum === "第 3 关 · 第 7 天",
    JSON.stringify(f2import).slice(0, 220));

  // ⑧ 仅存在旧 demo 单档：列表提示 demo 存档，不读不删
  const f2old = await game.eval(`(() => {
    const T = window.__test;
    T.closeModal();
    [1,2,3,4,5].forEach(i => localStorage.removeItem(T.saveKeyFor(i)));
    localStorage.setItem(T.OLD_DEMO_SAVE_KEY, JSON.stringify({ v: 1, ts: 123456, state: { levelId: 2, day: 4 } }));
    T.game.loadGame();
    const t = document.getElementById('modal').innerText.replace(/\\s+/g, ' ');
    const oldKept = !!localStorage.getItem(T.OLD_DEMO_SAVE_KEY);
    T.closeModal();
    return { t: t.slice(0, 240), oldKept, slots: T.allSavedInfos().length };
  })()`);
  check("F2 只存在旧 demo 单档时：列表显示 demo 存档提示（不用于正式版，未删除），不当作正式存档",
    /没有找到本机存档/.test(f2old.t) && /demo 存档/.test(f2old.t) && /不用于正式版/.test(f2old.t) && /未删除/.test(f2old.t) && f2old.oldKept === true && f2old.slots === 0,
    f2old.t.slice(0, 140));

  if (!summary("v1.5 正式版专属 F1+F2")) process.exitCode = 1;
} finally { await game.close(); }
