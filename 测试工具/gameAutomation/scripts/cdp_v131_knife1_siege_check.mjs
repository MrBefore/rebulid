// 刀 1 验收（v1.4 口径）：防御与攻城口径（单格防御 / 破格残骸 / 加权目标 / 防御成长 / 固定外圈刷怪 / 动态 K）
// 用法（在 测试工具\gameAutomation 下）：
//   $env:GAME_DIR="D:\Work\重建僵尸大陆\v1.4"; $env:GAME_FILE="game_v1.4.html"
//   node scripts/cdp_v131_knife1_siege_check.mjs
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const g = await openGame({ query: "?test=1&seed=20261224" });
const { check, summary } = createChecker();

// 页面内沙盘工具：重置新局 + 清图 + 造格/放僵尸群/驻扎（只在测试里用）
await g.eval(`(() => {
  window.__k1 = {
    seed() {
      const t = window.__test; t.newGame(); t.closeModal();
      const s = t.state();
      s.day = 100; s.food = 5000; s.morale = 100; s.eventNextIn = 999; s.siege.nextIn = 999;
      s.siege.activeGroups = [];
      // v1.4：除基地 3 格外，全部还原成未侦察/未清除的野外格（不形成 controlled 岛）
      s.map.forEach(c => {
        if (c.isBase || c.type === "forest" || c.isPoliceHQ) return;
        c.type = "zombie"; c.building = null; c.pendingRenovation = false;
        c.cleared = false; c.scouted = false; c.zombie = 1; c.explored = false;
      });
      return s;
    },
    cell(s, x, y) { return s.map.find(c => c.x === x && c.y === y); },
    // v1.4 测试用「我方建筑格」（type=occupied，被破走残骸——等价于基地格）
    occupy(s, x, y, building) {
      const c = this.cell(s, x, y);
      c.type = "occupied"; c.building = building; c.pendingRenovation = false;
      c.cleared = true; c.zombie = 0; c.explored = true; c.scouted = true;
      c.buildProject = null; c.isBase = false; c.isPoliceHQ = false;
      return c;
    },
    // v1.4 野外可操作格（清空+侦察）——被破后僵尸占领、不直接变残骸
    wild(s, x, y, building) {
      const c = this.cell(s, x, y);
      c.type = "zombie"; c.building = building || null; c.pendingRenovation = false;
      c.cleared = true; c.zombie = 0; c.scouted = true; c.explored = true;
      c.buildProject = null; c.isBase = false; c.isPoliceHQ = false;
      return c;
    },
    group(s, x, y, power, targetId) {
      const c = this.cell(s, x, y);
      c.type = "zombie"; c.cleared = false; c.zombie = 1; c.scouted = false;
      const grp = { cellId: c.id, power, moveEvery: 1, moveTimer: 0, targetCellId: targetId };
      s.siege.activeGroups = [grp];
      return grp;
    },
    station(s, cellId, defense) {
      const sv = s.survivors.find(x => x.status !== "dead" && x.status !== "left");
      sv.status = "alive"; sv.defense = defense;
      sv.task = { type: "station", cellId, daysLeft: 1, totalDays: 1 };
      sv.assignedCell = cellId; sv.actedToday = false;
      return sv;
    },
    logTail(n) { return window.__test.state().log.slice(0, n || 5).map(e => e.msg); }
  };
  return true;
})()`);

// ① 1 人驻守农田（4+28+15=47） vs 僵尸 32 → 守得住
const r1 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  const farm = H.occupy(s, 1, 1, "farm");
  H.station(s, farm.id, 28);
  s.tech.tower = 15;
  const def = t.cellDefPower(farm);
  H.group(s, 0, 1, 32, farm.id);
  t.game.nextDay();
  return { defBefore: def, pend: farm.pendingRenovation, log: H.logTail(3) };
})()`);
check("① 驻守农田（建筑 4 + 驻扎 + 科技 15）守住 32 战力", r1.pend === false && r1.log.join(" ").includes("防御成功"),
  `战前防御 ${r1.defBefore}｜${r1.log.join(" / ")}`);

// ② 空农田 vs 僵尸 32 → 必丢，且变残骸、不变成僵尸格
const r2 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  const farm = H.occupy(s, 1, 1, "farm");
  s.tech.tower = 0;
  H.group(s, 0, 1, 32, farm.id);
  t.game.nextDay();
  return { type: farm.type, pend: farm.pendingRenovation, building: farm.building,
           farmCount: t.buildingCount("farm"), log: H.logTail(3) };
})()`);
check("② 空农田必丢，且 type=occupied + pendingRenovation=true", r2.type === "occupied" && r2.pend === true,
  `type=${r2.type} pend=${r2.pend} 建筑=${r2.building}｜${r2.log.join(" / ")}`);
check("② 残骸不计入 buildingCount（翻新前不恢复功能）", r2.farmCount === 0, `farmCount=${r2.farmCount}`);

// ③ 破格后翻新 → 恢复功能并重新计入 buildingCount
const r3 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  const farm = H.occupy(s, 1, 1, "farm");
  H.group(s, 0, 1, 32, farm.id);
  t.game.nextDay();
  const broken = farm.pendingRenovation;
  s.mat = 100;
  s.selectedCellId = farm.id;
  const sv = s.survivors.find(x => x.status !== "dead" && x.status !== "left");
  s.selectedSurvivorId = sv.id; sv.actedToday = false; sv.task = null; sv.assignedCell = null;
  t.game.startRenovate();
  let days = 0;
  while (farm.pendingRenovation && days < 12) { t.game.nextDay(); days++; }
  return { broken, days, pend: farm.pendingRenovation, count: t.buildingCount("farm"), mat: s.mat };
})()`);
check("③ 残骸可翻新恢复，并重新计入 buildingCount", r3.broken === true && r3.pend === false && r3.count === 1,
  `破格=${r3.broken} 翻新用 ${r3.days} 天 count=${r3.count} 余建材=${r3.mat}`);

// ④ 连守 3 波 → 该格驻扎者防御 +1；成长到 10 次封顶
const r4 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  const farm = H.occupy(s, 1, 1, "farm");
  const sv = H.station(s, farm.id, 10);
  s.tech.tower = 0;
  const before = sv.defense;
  for (let i = 0; i < 3; i++) { H.group(s, 0, 1, 5, farm.id); t.game.nextDay(); }
  const after3 = sv.defense, grow3 = sv.defGrow, wins3 = sv.defWins;
  for (let i = 0; i < 3; i++) { H.group(s, 0, 1, 5, farm.id); t.game.nextDay(); }
  const after6 = sv.defense, grow6 = sv.defGrow;
  sv.defGrow = 10; sv.defWins = 0;
  const beforeCap = sv.defense;
  for (let i = 0; i < 3; i++) { H.group(s, 0, 1, 5, farm.id); t.game.nextDay(); }
  return { before, after3, grow3, wins3, after6, grow6, beforeCap, afterCap: sv.defense, winsCap: sv.defWins };
})()`);
check("④ 连守 3 波 → 该格驻扎者防御 +1", r4.after3 === r4.before + 1 && r4.grow3 === 1,
  `防御 ${r4.before}→${r4.after3}（defWins=${r4.wins3}, defGrow=${r4.grow3}）`);
check("④ 再守 3 波再 +1（每 3 次一轮）", r4.after6 === r4.before + 2 && r4.grow6 === 2,
  `防御 ${r4.after6} defGrow=${r4.grow6}`);
check("④ 成长到 10 次后封顶不再涨", r4.afterCap === r4.beforeCap,
  `defGrow=10 后守 3 次：${r4.beforeCap}→${r4.afterCap}（defWins=${r4.winsCap}）`);

// ⑤ 同一波 3 只不会全打同一格（抽目标 500 波）；欲望偏置：研究所 > 农田 > 住宿
const r5 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  H.occupy(s, 1, 1, "lab");
  H.occupy(s, 2, 2, "farm");
  H.occupy(s, 6, 6, "school");
  // v1.4：测试只留这三格 + 基地 3 格作为目标池（清掉随机野外建筑被误当目标的干扰）
  s.map.forEach(c => { if (!c.isBase && c.type === "occupied") { c.building = "ruin"; } });
  H.occupy(s, 1, 1, "lab"); H.occupy(s, 2, 2, "farm"); H.occupy(s, 6, 6, "school");
  let viol = 0, nulls = 0;
  const byBuilding = {};
  for (let w = 0; w < 500; w++) {
    const used = {};
    for (let i = 0; i < 3; i++) {
      const c = t.siegeTargetOf(used);
      if (!c) { nulls++; continue; }
      used[c.id] = (used[c.id] || 0) + 1;
      byBuilding[c.building] = (byBuilding[c.building] || 0) + 1;
    }
    for (const k in used) if (used[k] > 2) viol++;
  }
  return { viol, nulls, byBuilding };
})()`);
check("⑤ 同波同格 ≤2 只（跑 500 波无违例）", r5.viol === 0, `违例 ${r5.viol}`);
check("⑤ 目标按欲望加权（研究所 > 农田 > 住宿）",
  r5.byBuilding.lab > r5.byBuilding.farm && r5.byBuilding.farm > (r5.byBuilding.housing || 0),
  JSON.stringify(r5.byBuilding));

// ⑥ 路上遇到第一个可操作格就停下打（不改扑远处目标）
const r6 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  const far = H.occupy(s, 4, 1, "lab");
  const mid = H.occupy(s, 3, 1, "farm");
  H.group(s, 2, 1, 100, far.id);
  t.game.nextDay();
  return { farPend: far.pendingRenovation, midPend: mid.pendingRenovation,
           groups: s.siege.activeGroups.length, log: H.logTail(3) };
})()`);
check("⑥ 撞上路上第一个可操作格就停下打（远处目标未被打）",
  r6.midPend === true && r6.farPend === false,
  `路中格破=${r6.midPend} 远目标破=${r6.farPend}`);

// ⑦ 研究所被破 → 血清中断；市政厅被破 → state.cityhall = null
const r7 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  let s = H.seed();
  const lab = H.occupy(s, 1, 1, "lab");
  s.research.serum = { daysLeft: 5, totalDays: 5, labCellId: lab.id };
  H.group(s, 0, 1, 200, lab.id);
  t.game.nextDay();
  const serumAfterLab = s.research.serum;

  s = H.seed();
  const ch = H.occupy(s, 1, 1, "cityhall");
  s.cityhall = { cellId: ch.id, daysLeft: 5 };
  H.group(s, 0, 1, 200, ch.id);
  t.game.nextDay();
  return { serumAfterLab, cityhallAfter: s.cityhall, chPend: ch.pendingRenovation,
           labPend: lab.pendingRenovation };
})()`);
check("⑦ 研究所被破 → 血清研制中断", r7.labPend === true && r7.serumAfterLab === null,
  `lab 残骸=${r7.labPend} serum=${JSON.stringify(r7.serumAfterLab)}`);
check("⑦ 市政厅被破 → 施工中断（state.cityhall = null）", r7.chPend === true && r7.cityhallAfter === null,
  `市政厅残骸=${r7.chPend} cityhall=${JSON.stringify(r7.cityhallAfter)}`);

// ⑧ 血清尸潮仍固定扑研究所（防回归）
const r8 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  const lab = H.occupy(s, 6, 6, "lab");
  s.research.serum = { daysLeft: 8, totalDays: 8, labCellId: lab.id };
  s.siege.activeGroups = [];
  t.game.nextDay();
  const hs = s.siege.activeGroups.filter(g => g.serumHorde);
  return { n: hs.length, allLab: hs.length > 0 && hs.every(g => g.targetCellId === lab.id),
           targets: hs.slice(0, 4).map(g => g.targetCellId), labId: lab.id };
})()`);
check("⑧ 血清尸潮仍固定扑研究所", r8.allLab, `数量=${r8.n} 目标=${JSON.stringify(r8.targets)} lab=${r8.labId}`);

// ⑨ 警局驻人 ×1.15；残骸格防御 0；地图 tooltip 显示防御
const r9 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  const pol = H.occupy(s, 1, 1, "police");
  const plain = { base: t.cellDefParts(pol).base, total: t.cellDefParts(pol).total };
  const sv = H.station(s, pol.id, 10);
  const withMan = { parts: t.cellDefParts(pol), power: t.cellDefPower(pol) };
  const farm = H.occupy(s, 2, 2, "farm");
  farm.pendingRenovation = true;
  const ruinPower = t.cellDefPower(farm);
  farm.pendingRenovation = false;
  t.renderAll();
  const el = document.querySelector('.cell[data-cid="' + pol.id + '"]');
  return { plain, withMan, ruinPower, tip: el ? el.getAttribute("title") : "(无)" };
})()`);
check("⑨ 警局空守 = 基础 10", r9.plain.base === 10 && r9.plain.total === 10, JSON.stringify(r9.plain));
const rawWithMan = r9.withMan.parts.base + r9.withMan.parts.garrison + r9.withMan.parts.tower;
check("⑨ 警局驻人后本格防御 ×1.15", rawWithMan > 0 && r9.withMan.power === Math.round(rawWithMan * 1.15) && r9.withMan.parts.police > 0,
  `(建筑 ${r9.withMan.parts.base} + 驻扎 ${r9.withMan.parts.garrison}) = ${rawWithMan} → ×1.15 = ${r9.withMan.power}（加成 ${r9.withMan.parts.police}）`);
check("⑨ 残骸格防御 = 0", r9.ruinPower === 0, `实际 ${r9.ruinPower}`);
check("⑨ 地图 tooltip 显示该格防御拆项", /防御 \d+（建筑 \d+ \+ 驻扎 \d+ \+ 科技 \d+/.test(r9.tip || ""), r9.tip);

// ⑩ 旧档兼容：攻城群目标指向未控制格 → 载入后置空（走最近可操作格兜底）
const r10 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  const zombieCell = H.cell(s, 2, 2);
  s.siege.activeGroups = [{ cellId: zombieCell.id, power: 5, moveEvery: 1, moveTimer: 0, targetCellId: zombieCell.id }];
  const clone = JSON.parse(JSON.stringify(s));
  t.applyLoadedState(clone);
  const g0 = window.__test.state().siege.activeGroups[0];
  return { before: zombieCell.id, after: g0 ? g0.targetCellId : "no-group" };
})()`);
check("⑩ 旧档目标指向未控制格 → 载入后置空", r10.after === null, `targetCellId ${r10.before}→${r10.after}`);

// ⑪ 1A：相邻格驻扎可支援本格（本格 100%，外援最多 2 人）
const r11 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  s.morale = 58;
  const housing = H.cell(s, 5, 5); // 基地 住宿
  const wh = H.cell(s, 4, 5);      // 基地 仓库
  wh.type = "occupied"; wh.building = "warehouse"; wh.pendingRenovation = false;
  const sv = s.survivors[0]; sv.status = "alive"; sv.defense = 8;
  sv.traits = []; sv.equipment = { weapon: null, armor: null, other: null };
  sv.task = { type: "station", cellId: wh.id, daysLeft: 1, totalDays: 1 }; sv.assignedCell = wh.id;
  const p = t.cellDefParts(housing);
  return { own: p.own, ext: p.ext, extCount: p.extCount, total: p.total, base: p.base };
})()`);
check("⑪ 驻扎外援：相邻格驻扎可支援本格（1A）",
  r11.own === 0 && r11.ext === 8 && r11.extCount === 1 && r11.total === r11.base + 8, JSON.stringify(r11));

// ⑫ 2A：野外可操作建筑被攻占 → 僵尸占领（建筑未毁），需清除
const r12 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  const farm = H.wild(s, 1, 1, "farm");
  H.group(s, 0, 1, 32, farm.id);
  t.game.nextDay();
  return { type: farm.type, captured: !!farm.captured, building: farm.building,
           pend: farm.pendingRenovation, cleared: farm.cleared, log: H.logTail(3) };
})()`);
check("⑫ 野外可操作建筑被攻占→僵尸占领、不直接变残骸（2A）",
  r12.type === "zombie" && r12.captured && r12.building === "farm" && r12.pend === false && r12.cleared === false, JSON.stringify(r12));

// ⑬ 2A 边界：基地 3 格被破仍走残骸翻新
const r13 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  const housing = H.cell(s, 5, 5);
  H.group(s, 5, 4, 999, housing.id);
  t.game.nextDay();
  return { pend: housing.pendingRenovation, type: housing.type, captured: !!housing.captured };
})()`);
check("⑬ 基地格被破仍变残骸（2A 边界）",
  r13.pend === true && r13.type === "occupied" && r13.captured === false, JSON.stringify(r13));

// ⑭ 6：瞭望塔驻扎时不能发起侦察
const r14 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  const wt = H.cell(s, 6, 5); // 基地 瞭望塔
  const sv = s.survivors[0]; sv.status = "alive"; sv.defense = 4;
  sv.task = { type: "station", cellId: wt.id, daysLeft: 1, totalDays: 1 }; sv.assignedCell = wt.id;
  const sv2 = s.survivors[1]; sv2.status = "alive"; sv2.task = null; sv2.actedToday = false; sv2.hp = sv2.hpMax;
  s.selectedSurvivorId = sv2.id; s.selectedCellId = wt.id;
  t.game.scoutMenu();
  return { started: !!(sv2.task && sv2.task.type === "scout"), log: H.logTail(2) };
})()`);
check("⑭ 瞭望塔驻扎时不能侦察（6）",
  r14.started === false && r14.log.join(" ").includes("驻扎"), JSON.stringify(r14));

// ⑮ 7：v1.4 固定 9×9 外圈刷怪（含树林入口），日志写坐标
const r15 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  s.day = 10; s.siege.wave = 0; s.siege.nextIn = 0; s.siege.idleLogged = false;
  t.game.nextDay();
  const log = s.log.slice(0, 6).map(x => x.msg).join(" ");
  const m = log.match(/从核心 9×9 外圈 ([^ ]+) 出现/);
  const coords = m ? m[1].split("、").map(p => p.split(",").map(Number)) : [];
  const onEdge = coords.length > 0 && coords.every(([x, y]) => x === 1 || x === 9 || y === 1 || y === 9);
  return { n: s.siege.wave, onEdge, coords, log };
})()`);
check("⑮ 固定 9×9 外圈刷出、日志写坐标（7）",
  r15.n === 1 && r15.onEdge && /核心 9×9 外圈 \d,\d/.test(r15.log), JSON.stringify(r15));

// ⑯ 8：点攻城僵尸可查详情（战力/目标/目标格防御）
const r16 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  const farm = H.occupy(s, 1, 1, "farm");
  H.group(s, 0, 1, 32, farm.id);
  const gc = s.map.find(c => c.x === 0 && c.y === 1);
  s.selectedCellId = gc.id;
  t.renderAll();
  t.game.showSiegeGroup();
  const txt = document.querySelector("#modal") ? document.querySelector("#modal").innerText : "";
  return { hasPower: /战力 \\d+/.test(txt), hasTarget: /目标/.test(txt), hasDef: /目标格防御 \\d+/.test(txt) };
})()`);
check("⑯ 点攻城僵尸可查详情（8）", r16.hasPower && r16.hasTarget && r16.hasDef, JSON.stringify(r16));

// ⑰ 可占领区块全控制 → 本波不刷（停刷；wave 不增、extraNext 保留、写停刷提示）
const r17 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const s = H.seed();
  s.map.forEach(c => {
    if (c.type !== "forest" && !c.isPoliceHQ && !c.isBase) {
      c.type = "zombie"; c.building = null; c.pendingRenovation = false;
      c.cleared = true; c.scouted = true; c.zombie = 0;
    }
  });
  s.day = 30; s.siege.wave = 3; s.siege.nextIn = 0; s.siege.extraNext = 1;
  s.siege.activeGroups = []; s.siege.idleLogged = false;
  t.game.nextDay();
  const idleLog = (s.log.find(e => /尸潮不再刷新/.test(e.msg || "")) || {}).msg || "";
  return { groups: s.siege.activeGroups.length, wave: s.siege.wave, extra: s.siege.extraNext,
           idle: s.siege.idleLogged, nextIn: s.siege.nextIn, idleLog };
})()`);
check("⑰ 可占领区块全控制 → 不刷尸潮（wave 不增、extraNext 保留、写停刷提示）",
  r17.groups === 0 && r17.wave === 3 && r17.extra === 1 && r17.idle === true && r17.nextIn >= 5 && r17.nextIn <= 8 && r17.idleLog.includes("尸潮不再刷新"),
  JSON.stringify(r17));

// ⑱ 单只战力随野外占比缩放 + 动态 K + ⑲ 上限 45（公式复算）
const r18 = await g.eval(`(() => {
  const H = window.__k1, t = window.__test;
  const mulOf = { normal: 1, fast: 0.8, tank: 1.5, summon: 1.2 };
  function run(wildLeft, day, waveBefore) {
    const s = H.seed();
    const N = t.conquerableCount();
    const nonBase = s.map.filter(c => c.type !== "forest" && !c.isPoliceHQ && !c.isBase);
    const controlledNonBase = Math.max(0, N - 3 - wildLeft);
    nonBase.forEach((c, i) => {
      c.type = "zombie"; c.building = null; c.pendingRenovation = false; c.zombie = 0; c.buildProject = null;
      if (i < controlledNonBase) { c.scouted = true; c.cleared = true; } else { c.scouted = false; c.cleared = false; }
    });
    s.day = day; s.siege.wave = waveBefore; s.siege.nextIn = 0; s.siege.extraNext = 0;
    s.siege.activeGroups = []; s.siege.idleLogged = false;
    const K = t.siegeK();
    t.game.nextDay();
    const wave = s.siege.wave;
    const base = 3.5 + s.day / 10 + wave * 1.2;
    const ratio = wildLeft / N;
    const expectEach = Math.max(1, Math.min(45, Math.round(base * (0.35 + 0.65 * ratio) * K)));
    const log = s.log.find(e => /波攻城来袭/.test(e.msg || ""));
    const m = log && log.msg.match(/单只战力 (\\d+)/);
    const each = m ? Number(m[1]) : null;
    const groups = s.siege.activeGroups.map(gr => ({ kind: gr.kind || "normal", power: gr.power }));
    const ok = groups.length > 0 && groups.every(gr => gr.power === Math.round(each * (mulOf[gr.kind] || 1)));
    return { day: s.day, wave, wildLeft, N, K, expectEach, each, ok, n: groups.length, log: log ? log.msg : "" };
  }
  return { many: run(60, 30, 3), mid: run(35, 30, 3), few: run(10, 30, 3), cap: run(35, 300, 45) };
})()`);
check("⑱ wildRatio 缩放：同 day/wave，未控制越多单只越强",
  r18.many.expectEach > r18.mid.expectEach && r18.mid.expectEach > r18.few.expectEach && r18.many.each === r18.many.expectEach && r18.mid.each === r18.mid.expectEach && r18.few.each === r18.few.expectEach,
  `wildLeft 60=${r18.many.each}/${r18.many.expectEach} / 35=${r18.mid.each}/${r18.mid.expectEach} / 10=${r18.few.each}/${r18.few.expectEach}`);
check("⑱ 单只 power = round(each × 变种倍率)，与公式一致（含 K）", r18.many.ok && r18.mid.ok && r18.few.ok,
  JSON.stringify({ many: r18.many.ok, mid: r18.mid.ok, few: r18.few.ok, K: r18.many.K }));
check("⑲ 单只上限 45（D300 高波次仍 ≤45，坦克最高 68）", r18.cap.expectEach === 45 && r18.cap.each === 45 && r18.cap.ok,
  `cap each=${r18.cap.each} expectEach=${r18.cap.expectEach} ok=${r18.cap.ok} n=${r18.cap.n}`);
check("⑳ 刷怪日志不再出现「占领区涌入」", !/占领区涌入/.test(r18.many.log) && /核心 9×9 外圈/.test(r18.many.log), r18.many.log);

const ok = summary("刀 1 攻城口径");
process.exitCode = ok ? 0 : 1;
await g.close();
