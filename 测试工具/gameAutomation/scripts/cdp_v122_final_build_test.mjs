// v1.2.2 最终版 · 第二批：建造上限 + 食量方案 B
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8033, debugPort: 9363 });
const { check, summary } = createChecker();

try {
  await game.clickStart();

  // ---------- 建造上限 ----------
  const caps = await game.eval(`(() => {
    const T = window.__test;
    return Object.fromEntries(["lab","police","hospital","school","farm","bar","warehouse","housing","watchtower"].map(k => [k, T.buildCapOf(k) === Infinity ? "inf" : T.buildCapOf(k)]));
  })()`);
  check("上限对照：单一功能 1 / 农田酒吧 2 / 仓库住宿 3 / 瞭望塔不限",
    caps.lab === 1 && caps.police === 1 && caps.hospital === 1 && caps.school === 1 &&
    caps.farm === 2 && caps.bar === 2 && caps.warehouse === 3 && caps.housing === 3 && caps.watchtower === "inf",
    JSON.stringify(caps));

  // 已建 2 座农田后，第 3 座应被拒（startBuild 守卫）
  const farmCap = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    // 造 2 座农田（把野外格直接改成已占领农田）
    const wild = st.map.filter(c => c.type !== "occupied" && !c.isPoliceHQ).slice(0, 2);
    wild.forEach(c => { c.type = "occupied"; c.building = "farm"; c.cleared = true; c.scouted = true; });
    // 准备一块荒地
    const ruinCell = st.map.filter(c => c.type !== "occupied" && !c.isPoliceHQ).slice(0, 1)
      .map(c => { c.type = "occupied"; c.building = "ruin"; c.cleared = true; c.scouted = true; return c; })[0];
    const farmCount = st.map.filter(c => c.type === "occupied" && c.building === "farm").length;
    const s = st.survivors.find(x => x.status === "ok");
    s.actedToday = false; s.task = null;
    st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id]; st.selectedCellId = ruinCell.id;
    T.renderAll();
    g.startBuild("farm");
    const logTxt = st.log.slice(0, 1).map(l => l.msg).join(" | ");
    return { farmCount, started: !!ruinCell.buildProject, logTxt };
  })()`);
  check("已建 2 座农田后第 3 座被拒", farmCap.farmCount >= 2 && farmCap.started === false, `农田 ${farmCap.farmCount} 座；开始建造=${farmCap.started}；日志：${farmCap.logTxt}`);

  // 上限定为「已拥有数」：野外占领可超出，且占领后不能再建
  const overflow = await game.eval(`(() => {
    const st = window.__test.state();
    const extra = st.map.find(c => c.type !== "occupied" && !c.isPoliceHQ);
    extra.type = "occupied"; extra.building = "farm"; extra.scouted = true; extra.cleared = true;
    const count = st.map.filter(c => c.type === "occupied" && c.building === "farm").length;
    let ruin = st.map.find(c => c.type === "occupied" && c.building === "ruin");
    if (!ruin) {
      const c = st.map.find(x => x.type !== "occupied" && !x.isPoliceHQ);
      c.type = "occupied"; c.building = "ruin"; c.cleared = true; c.scouted = true; ruin = c;
    }
    const s = st.survivors.find(x => x.status === "ok");
    s.actedToday = false; s.task = null;
    st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id]; st.selectedCellId = ruin.id;
    window.__test.renderAll();
    window.__test.game.startBuild("farm");
    return { count, started: !!ruin.buildProject };
  })()`);
  check("野外占领同类可超出上限", overflow.count === 3, `农田 ${overflow.count} 座（上限 2）`);
  check("超出后再建仍被拒", overflow.started === false, `开始建造=${overflow.started}`);

  // 改造也查目标上限：警局 1/1 时不能把农田改成警局
  const rebuildCap = await game.eval(`(() => {
    const st = window.__test.state();
    const policeCell = st.map.find(c => c.type === "occupied" && c.building === "police");
    if (!policeCell) {
      const c = st.map.find(x => x.type === "occupied" && x.building === "farm");
      c.building = "police";
    }
    const src = st.map.find(c => c.type === "occupied" && c.building === "farm");
    const s = st.survivors.find(x => x.status === "ok");
    s.actedToday = false; s.task = null;
    st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id]; st.selectedCellId = src.id;
    window.__test.renderAll();
    window.__test.game.startRebuild("police");
    const logTxt = st.log.slice(0, 1).map(l => l.msg).join(" | ");
    return { policeCount: st.map.filter(c => c.type === "occupied" && c.building === "police").length,
             started: !!src.buildProject, logTxt };
  })()`);
  check("改造同样查目标上限（警局 1/1）", rebuildCap.policeCount === 1 && rebuildCap.started === false,
    `警局 ${rebuildCap.policeCount} 座；开始改造=${rebuildCap.started}`);

  // ---------- 食量方案 B ----------
  const food = await game.eval(`(() => {
    const st = window.__test.state();
    // 4 人时：无成长额外
    st.survivors.forEach(s => { s.actedToday = false; s.task = null; s.hp = s.hpMax; s.traits = []; });
    const four = st.survivors.length;
    const f4 = (() => { const a = st.survivors.length; return a; })();
    // 加到 6 人：把每人总点数设成 36（=> 额外 1）
    while (st.survivors.length < 6) {
      const p = JSON.parse(JSON.stringify(st.survivors[0]));
      p.id = "extra_" + st.survivors.length; p.name = "测试员" + st.survivors.length;
      st.survivors.push(p);
    }
    st.survivors.forEach(s => {
      s.traits = [];
      s.attack = 5; s.defense = 5; s.scout = 5; s.search = 5;
      s.leadership = 5; s.planting = 5; s.construction = 5; s.research = 6; // 总点数 36
      s.hp = s.hpMax; s.status = "ok"; s.task = null; s.actedToday = false; s.equipment = { weapon:null, armor:null, other:null };
    });
    const pts = window.__test.totalPoints ? window.__test.totalPoints(st.survivors[0]) : null;
    const need = st.survivors.reduce((n, s) => n + window.__test.foodPerPerson(s, st.survivors.length), 0);
    return { four, six: st.survivors.length, pts, need, expected: st.survivors.length * 2 };
  })()`);
  check("第 6 人 + 人均总点数 36 → 每人吃 2", food.six === 6 && food.need === food.expected,
    `总点数 ${food.pts}，6 人日耗 ${food.need}（期望 ${food.expected}）`);

  const dayFood = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    st.morale = 50; st.food = 200; st.foodCapBase = 999; st.gameOver = null;
    st.survivors.forEach(s => { s.hp = s.hpMax; s.task = null; });
    const before = st.food;
    g.nextDay();
    return { before, after: st.food, diff: st.food - before, pop: st.survivors.filter(s => s.status === "ok").length };
  })()`);
  check("每日餐食结算与每人 2 份一致", dayFood.diff === -12, `食物变化 ${dayFood.diff}（6 人每人 2 份）`);

  // 详情面板显示每日食物（此时 6 人，应为 2）
  const detail = await game.eval(`(() => {
    const st = window.__test.state();
    window.__test.game.showSurvivorDetail(st.survivors[0].id);
    const txt = document.getElementById("modal").innerText;
    window.__test.game.closeModal();
    return txt.replace(/\\n/g, " | ");
  })()`);
  check("人员详情显示「每日食物 2」", /每日食物：\s*2/.test(detail), detail.slice(0, 100));

  // 4 人时不触发成长额外
  const four = await game.eval(`(() => {
    const st = window.__test.state(), T = window.__test;
    const s = st.survivors[0];
    return { need: T.foodPerPerson(s, 4), pts: T.totalPoints(s), pop: 4 };
  })()`);
  check("4 人时不触发成长额外（各吃 1）", four.need === 1, `${four.pop} 人时该员吃 ${four.need}，人均总点数 ${four.pts}`);

  // ---------- 上限与容量联动 ----------
  const housing = await game.eval(`(() => {
    const st = window.__test.state();
    const need = Math.max(0, 3 - st.map.filter(c => c.type === "occupied" && c.building === "housing").length);
    st.map.filter(c => c.type === "occupied" && !c.isBase && c.building !== "housing").slice(0, need)
      .forEach(c => { c.building = "housing"; });
    window.__test.renderAll();
    const n = st.map.filter(c => c.type === "occupied" && c.building === "housing").length;
    return { houses: n, cap: window.__test.housingCap() };
  })()`);
  check("住宿 3 座 → 容纳 11 人", housing.houses === 3 && housing.cap === 11, `住宿 ${housing.houses} 座，容纳 ${housing.cap}`);

  if (!summary("v1.2.2 最终版 建造上限 / 食量自检")) process.exitCode = 1;
} finally {
  await sleep(100);
  await game.close();
}
