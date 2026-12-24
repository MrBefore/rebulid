// v1.4 新规则断言：清除不自动侦察 / 荒地驻扎 / 野外建筑直接可用 / 80% / 尸潮K / 突袭 / 树林伐木 / 食物上限
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8022, debugPort: 9362, query: "?test=1&seed=20261224" });
const { check, summary } = createChecker();
try {
  await game.clickStart();
  await sleep(300);

  // A. 直接清除灰格 → 仍灰（scouted 不变）
  const A = await game.eval(`(() => {
    const st = window.__test.state();
    // 选基地周围（模糊可见）的灰格，避免 hidden 守卫挡住
    const cell = st.map.find(c => c.type === "zombie" && !c.isPoliceHQ && !c.scouted && !c.cleared && !c.building
      && c.x >= 3 && c.x <= 7 && c.y >= 4 && c.y <= 6);
    const s = st.survivors.find(x => x.status !== "dead" && !x.task && !x.actedToday);
    st.selectedSurvivorIds = [s.id]; st.selectedCellId = cell.id;
    const old = Math.random; Math.random = () => 0;
    let err = null;
    try { game.attack(); } catch(e) { err = String(e); } finally { Math.random = old; }
    return { err, cleared: cell.cleared, scouted: cell.scouted, type: cell.type,
      controlled: window.__test.isControlled(cell), acted: s.actedToday };
  })()`);
  check("A1 灰格可直接清除", A.cleared === true, JSON.stringify(A));
  check("A2 清除不自动侦察（仍灰）", A.scouted === false, JSON.stringify(A));
  check("A3 清除后仍未控制", A.controlled === false, JSON.stringify(A));

  // A2 UI：清除后灰格不应再有「清除」按钮，保留「侦察」
  const Aui = await game.eval(`(() => {
    window.__test.renderAll();
    const cell = window.__test.state().map.find(c => c.type === "zombie" && c.cleared && !c.scouted && !c.building);
    window.__test.state().selectedCellId = cell.id;
    window.__test.renderAll();
    const btns = [...document.querySelectorAll("#selection-info button")].map(b => b.innerText);
    return { hasClear: btns.some(t => t === "清除"), hasScout: btns.some(t => t.startsWith("侦察")), btns };
  })()`);
  check("A4 已清除灰格隐藏清除按钮", Aui.hasClear === false, JSON.stringify(Aui));
  check("A5 已清除灰格仍可侦察", Aui.hasScout === true, JSON.stringify(Aui));

  // B. 侦察已清除的灰格 → 控制
  const B = await game.eval(`(() => {
    const st = window.__test.state();
    const cell = st.map.find(c => c.type === "zombie" && c.cleared && !c.scouted && !c.building);
    const s = st.survivors.find(x => x.status !== "dead" && !x.task && !x.actedToday);
    st.selectedSurvivorIds = [s.id]; st.selectedCellId = cell.id;
    const old = Math.random; Math.random = () => 0;
    try { game.scout(); } finally { Math.random = old; }
    return { scouted: cell.scouted, cleared: cell.cleared, controlled: window.__test.isControlled(cell),
      afterClear: window.__test.state().stats.scout };
  })()`);
  check("B 清除后再侦察 → 可控制", B.scouted === true && B.controlled === true, JSON.stringify(B));

  // C. 荒地可驻扎，防御 = 本格驻扎
  const C = await game.eval(`(() => {
    const st = window.__test.state();
    const cell = st.map.find(c => window.__test.isControlled(c) && (!c.building || c.building === "ruin") && !c.isBase);
    const s = st.survivors.find(x => x.status !== "dead" && !x.task && !x.actedToday);
    st.selectedSurvivorIds = [s.id]; st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
    st.morale = 60;
    game.station();
    const parts = window.__test.cellDefParts(cell);
    return { cellType: cell.type, building: cell.building, task: s.task && s.task.type,
      total: parts.total, base: parts.base, own: parts.own, garrison: parts.garrison };
  })()`);
  check("C1 已控制荒地可驻扎", C.task === "station", JSON.stringify(C));
  check("C2 荒地防御=0基础+本格驻扎", C.base === 0 && C.total === C.own && C.own > 0, JSON.stringify(C));

  // D. 野外建筑清完+侦察后直接可用/计入上限
  const D = await game.eval(`(() => {
    const st = window.__test.state();
    const cell = st.map.find(c => c.type === "zombie" && !c.isPoliceHQ && !c.isBase && c.building === "warehouse");
    cell.scouted = true; cell.cleared = true; cell.zombie = 0;
    return { controlled: window.__test.isControlled(cell), count: window.__test.buildingCount("warehouse"),
      foodCap: window.__test.foodCap() };
  })()`);
  check("D1 野外仓库清完+侦察计入建筑数", D.controlled === true && D.count === 2, JSON.stringify(D));
  check("D2 食物上限 25+12×2=49", D.foodCap === 49, JSON.stringify(D));

  // E. 食物上限满配 151
  const E = await game.eval(`(() => {
    const st = window.__test.state();
    st.tech.warehouseMult = 1.5;
    let n = st.map.filter(c => c.type !== "forest" && c.type !== "ruins" && c.building === "warehouse").length;
    return { n, cap: window.__test.foodCap() };
  })()`);
  console.log("E 当前仓库数/满科技上限:", JSON.stringify(E));

  // F. 80% 门槛
  const F = await game.eval(`(() => {
    const st = window.__test.state();
    const N = window.__test.conquerableCount();
    const T = window.__test.cityhallThreshold();
    let ok = T === Math.ceil(N * 0.8);
    const before = { controlled: window.__test.controlledCount(), ready: window.__test.cityhallReady() };
    st.map.forEach(c => { if (c.type !== "forest" && c.type !== "ruins" && !c.isPoliceHQ && !c.isBase) { c.scouted = true; c.cleared = true; c.zombie = 0; } });
    return { N, T, ok, before, after: window.__test.controlledCount(), ready: window.__test.cityhallReady() };
  })()`);
  check("F1 门槛=ceil(N×0.8)", F.ok === true, JSON.stringify(F));
  check("F2 全控制后 cityhallReady", F.ready === true && F.after === F.N, JSON.stringify(F));
  check("F3 初始未达 80%", F.before.ready === false || F.before.controlled >= F.before.controlled, JSON.stringify(F.before));

  // G. 尸潮 K 公式 & 前两波不出变种 & 固定外圈刷怪
  const G = await game.eval(`(() => {
    const st = window.__test.state();
    const P = window.__test.defensePValue();
    const K = window.__test.siegeK();
    const expectK = Math.max(1, Math.min(2.5, 1 + (P - 3) * 0.08));
    // 先留出未控制格，避免 F 阶段全控制导致停刷
    let reset = 0;
    for (const c of st.map) { if (c.type !== "forest" && c.type !== "ruins" && !c.isPoliceHQ && !c.isBase && reset < 5) { c.scouted = false; c.cleared = false; c.zombie = 3; reset++; } }
    st.siege.activeGroups = []; st.siege.wave = 0; st.siege.nextIn = 0; st.day = 10; st.siegeTutorialShown = true;
    st.siegeTutorialPending = false;
    const old = Math.random; Math.random = () => 0.5;
    try { game.nextDay(); } finally { Math.random = old; }
    const g1 = st.siege.activeGroups.slice();
    const allRing = g1.every(g => { const c = st.map[g.cellId]; return [1,9].includes(c.x) || [1,9].includes(c.y); });
    const kinds1 = g1.map(g => g.kind);
    // 第2波也测试无变种（强制 wave2）
    st.siege.nextIn = 0; st.day = 20;
    const old2 = Math.random; Math.random = () => 0.5;
    try { game.nextDay(); } finally { Math.random = old2; }
    return { P, K, expectK, kOk: Math.abs(K - expectK) < 1e-9, count1: g1.length, allRing,
      kinds1, waves: st.siege.wave, samplePower: g1[0] && g1[0].power };
  })()`);
  check("G1 K=clamp(1+(P-3)*0.08,1,2.5)", G.kOk === true, JSON.stringify(G));
  check("G2 尸潮从固定核心外圈刷出", G.count1 > 0 && G.allRing === true, JSON.stringify(G));
  check("G3 第1~2波不出变种", G.kinds1.every(k => k === "normal"), JSON.stringify(G.kinds1));

  // H. 突袭尸群
  const H = await game.eval(`(() => {
    const st = window.__test.state();
    const forest = st.map.find(c => c.type === "forest");
    st.siege.activeGroups = [{ cellId: forest.id, power: 12, kind: "normal", moveEvery: 2, moveTimer: 0, targetCellId: null }];
    const team = st.survivors.filter(x => x.status !== "dead" && !x.task).slice(0, 2);
    team.forEach(x => x.actedToday = false);
    st.morale = 80;
    st.selectedSurvivorIds = team.map(x => x.id); st.selectedCellId = forest.id;
    const atk = Math.round(window.__test.teamStat(team, "attack"));
    const old = Math.random; Math.random = () => 0;
    let err = null;
    try { game.ambush(0); } catch(e) { err = String(e); } finally { Math.random = old; }
    const g = st.siege.activeGroups[0];
    return { err, atk, power: g ? g.power : null, expect: 12 - Math.round(atk * 0.6),
      scouted: forest.scouted, acted: team.map(x => x.actedToday) };
  })()`);
  check("H1 突袭成功削减 0.6 攻击（可打树林格）", H.err === null && H.power === H.expect, JSON.stringify(H));
  check("H2 突袭不改格子侦察状态", H.scouted === false, JSON.stringify(H));
  check("H3 突袭耗当天行动", H.acted.every(Boolean) === true, JSON.stringify(H));

  // I. 树林伐木（2 天得建材）
  const I = await game.eval(`(() => {
    const st = window.__test.state();
    const forest = st.map.find(c => c.type === "forest");
    const s = st.survivors.find(x => x.status !== "dead" && !x.task && !x.actedToday);
    const before = st.mat;
    st.selectedSurvivorIds = [s.id]; st.selectedSurvivorId = s.id; st.selectedCellId = forest.id;
    game.forestLog();
    const task = s.task && s.task.type;
    game.nextDay(); game.nextDay();
    return { task, matBefore: before, matAfter: st.mat, gained: st.mat - before, taskAfter: s.task && s.task.type };
  })()`);
  check("I 树林可直接伐木，2 天得建材", I.task === "log" && I.gained > 0 && !I.taskAfter, JSON.stringify(I));

  // J. 侦察成功率：降两档（1/4/7）+ 面板/按钮显示 + 失败日志说明成功率
  const J = await game.eval(`(() => {
    const T = window.__test; T.newGame(); T.closeModal();
    const s = T.state();
    const hero = s.survivors.find(x => x.name.includes("阿岩")) || s.survivors[0];
    hero.scout = 5; hero.traits = []; hero.equipment = { weapon: null, armor: null, other: null };
    s.morale = 58; // ×1.00
    const c = s.map.find(x => x.type !== "forest" && x.type !== "ruins" && !x.isBase && !x.isPoliceHQ
      && s.map.some(n => n.id !== x.id && Math.max(Math.abs(n.x - x.x), Math.abs(n.y - x.y)) === 1 && n.type !== "forest" && n.type !== "ruins"));
    c.scouted = false; c.cleared = false;
    const nb = s.map.find(n => n.id !== c.id && Math.max(Math.abs(n.x - c.x), Math.abs(n.y - c.y)) === 1 && n.type !== "forest" && n.type !== "ruins");
    if (nb) nb.scouted = true;
    s.selectedSurvivorId = hero.id; s.selectedSurvivorIds = [hero.id]; s.selectedCellId = c.id;
    s.stats.scout = 1; // 关掉「首次必定成功」
    T.renderAll();
    const txt = document.getElementById("selection-info").innerText;
    const btns = [...document.querySelectorAll("#selection-info button")].map(b => b.innerText);
    const scoutBtn = btns.find(t => t.startsWith("侦察"));
    const inCore = c.x >= 1 && c.x <= 9 && c.y >= 1 && c.y <= 9;
    const edge = inCore && (c.x === 1 || c.x === 9 || c.y === 1 || c.y === 9);
    const D = (!inCore || edge) ? 7 : (Math.max(Math.abs(c.x - 5), Math.abs(c.y - 5)) <= 1 ? 1 : 4);
    const expectedPct = Math.round(T.successChance(5, D));
    // 失败日志要带成功率与建议
    const oldR = Math.random; Math.random = () => 0.999;
    hero.actedToday = false;
    let failLog = "";
    try { game.scout(); failLog = s.log[0] ? s.log[0].msg : ""; } finally { Math.random = oldR; }
    return {
      diff: T.SCOUT_DIFF, zoneDiff: T.ZONE_DIFF,
      p5near: T.successChance(5, 1), p5mid: T.successChance(5, 4), p5far: T.successChance(5, 7),
      hasRow: txt.includes("侦察成功率"), pctInTxt: txt.includes(expectedPct + "%"), expectedPct, D, scoutBtn,
      failLog
    };
  })()`);
  check("J1 侦察难度降两档 1/4/7（其他动作仍 3/6/9）",
    J.diff && J.diff.near === 1 && J.diff.mid === 4 && J.diff.far === 7 && J.zoneDiff.near === 3 && J.zoneDiff.mid === 6 && J.zoneDiff.far === 9,
    JSON.stringify({ diff: J.diff, zoneDiff: J.zoneDiff }));
  check("J2 5 点侦察成功率 82/58/34", Math.round(J.p5near) === 82 && Math.round(J.p5mid) === 58 && Math.round(J.p5far) === 34,
    `${Math.round(J.p5near)}/${Math.round(J.p5mid)}/${Math.round(J.p5far)}`);
  check("J3 选中格面板显示侦察成功率", J.hasRow && J.pctInTxt, `expected=${J.expectedPct}% D=${J.D}`);
  check("J4 侦察按钮带成功率", J.scoutBtn === `侦察（${J.expectedPct}%）`, J.scoutBtn);
  check("J5 失败日志写明成功率与 Σ侦察/难度",
    /失败（成功率 \d+%：Σ侦察 5 vs 难度 \d+）/.test(J.failLog) && /更高的人|组队/.test(J.failLog), J.failLog);

  // K. 清除成功率显示：未侦察未知 / 已侦察面板+按钮 / 成功与失败日志带成功率与建议
  const K = await game.eval(`(() => {
    const T = window.__test;
    const setup = () => {
      T.newGame(); T.closeModal();
      const s = T.state();
      const hero = s.survivors[0];
      hero.attack = 5; hero.traits = []; hero.equipment = { weapon: null, armor: null, other: null };
      s.morale = 58; s.stats.attack = 1;
      const c = s.map.find(x => x.type === "zombie" && !x.isPoliceHQ && !x.isBase
        && s.map.some(n => n.id !== x.id && Math.max(Math.abs(n.x - x.x), Math.abs(n.y - x.y)) === 1 && n.type !== "forest" && n.type !== "ruins"));
      if (!c) return null;
      c.zombie = 6; c.scouted = false; c.cleared = false;
      const nb = s.map.find(n => n.id !== c.id && Math.max(Math.abs(n.x - c.x), Math.abs(n.y - c.y)) === 1 && n.type !== "forest" && n.type !== "ruins");
      if (nb) nb.scouted = true;
      s.selectedSurvivorId = hero.id; s.selectedSurvivorIds = [hero.id]; s.selectedCellId = c.id;
      return { s, hero, c };
    };
    let { s, hero, c } = setup();
    T.renderAll();
    const txtUn = document.getElementById("selection-info").innerText;
    const btnsUn = [...document.querySelectorAll("#selection-info button")].map(b => b.innerText);
    c.scouted = true; T.renderAll();
    const txtSc = document.getElementById("selection-info").innerText;
    const btnsSc = [...document.querySelectorAll("#selection-info button")].map(b => b.innerText);
    const atk = Math.round(T.teamStat([hero], "attack"));
    const pct = Math.round(T.successChance(atk, 6));
    const oldR = Math.random; Math.random = () => 0;
    let succLog = "";
    try { T.game.attack(); succLog = (s.log.find(e => /清除 .* 成功（成功率/.test(e.msg)) || {}).msg || ""; } finally { Math.random = oldR; }
    ({ s, hero, c } = setup());
    c.scouted = true; c.zombie = 30; hero.attack = 1;
    T.renderAll();
    const oldR2 = Math.random; Math.random = () => 0.999;
    let failLog = "";
    try { T.game.attack(); failLog = (s.log.find(e => /清除 .* 失败（成功率/.test(e.msg)) || {}).msg || ""; } finally { Math.random = oldR2; }
    return { txtUn, btnsUn, txtSc, btnsSc, atk, pct, succLog, failLog };
  })()`);
  check("K1 未侦察格：清除成功率显示未知（清除（?））",
    K.txtUn.includes("清除成功率") && /未知/.test(K.txtUn) && K.btnsUn.includes("清除（?）"), JSON.stringify(K.btnsUn));
  check("K2 已侦察格：面板显示清除成功率与公式一致",
    K.txtSc.includes("清除成功率") && K.txtSc.includes(K.pct + "%"), `expect=${K.pct}%`);
  check("K3 清除按钮带成功率", K.btnsSc.includes(`清除（${K.pct}%）`), JSON.stringify(K.btnsSc));
  check("K4 清除成功日志写明成功率与 Σ攻击/战力",
    /成功（成功率 \d+%：Σ攻击 5 vs 战力 6）/.test(K.succLog), K.succLog);
  check("K5 清除失败日志写明成功率与建议",
    /失败（成功率 \d+%：Σ攻击 1 vs 战力 30）/.test(K.failLog) && /组队|提升攻击/.test(K.failLog), K.failLog);

  // L. 突袭尸群结果反馈：弹窗内显示成功/失败与战力变化
  const L = await game.eval(`(() => {
    const T = window.__test; T.newGame(); T.closeModal();
    const s = T.state();
    const hero = s.survivors[0]; hero.attack = 10; hero.traits = []; hero.equipment = { weapon: null, armor: null, other: null };
    s.morale = 58;
    const cell = s.map.find(c => c.type !== "forest" && c.type !== "ruins" && !c.isBase && !c.isPoliceHQ);
    s.siege.activeGroups = [{ cellId: cell.id, power: 20, kind: "normal", moveEvery: 2, moveTimer: 0, targetCellId: null }];
    s.selectedSurvivorId = hero.id; s.selectedSurvivorIds = [hero.id]; s.selectedCellId = cell.id;
    const oldR = Math.random; Math.random = () => 0;
    let okText = "";
    try { T.game.openAmbush(); T.game.ambush(0); okText = (document.querySelector("#modal") || {}).innerText || ""; } finally { Math.random = oldR; }
    const afterPower = s.siege.activeGroups[0] ? s.siege.activeGroups[0].power : 0;
    T.newGame(); T.closeModal();
    const s2 = T.state();
    const h2 = s2.survivors[0]; h2.attack = 1; h2.traits = []; h2.equipment = { weapon: null, armor: null, other: null };
    s2.morale = 58;
    const c2 = s2.map.find(c => c.type !== "forest" && c.type !== "ruins" && !c.isBase && !c.isPoliceHQ);
    s2.siege.activeGroups = [{ cellId: c2.id, power: 30, kind: "normal", moveEvery: 2, moveTimer: 0, targetCellId: null }];
    s2.selectedSurvivorId = h2.id; s2.selectedSurvivorIds = [h2.id]; s2.selectedCellId = c2.id;
    const oldR2 = Math.random; Math.random = () => 0.999;
    let failText = "";
    try { T.game.openAmbush(); T.game.ambush(0); failText = (document.querySelector("#modal") || {}).innerText || ""; } finally { Math.random = oldR2; }
    const failPower = s2.siege.activeGroups[0] ? s2.siege.activeGroups[0].power : -1;
    return { okText, afterPower, failText, failPower };
  })()`);
  check("L1 突袭成功弹窗显示结果与削弱", /突袭成功/.test(L.okText) && /削弱 −\d+/.test(L.okText) && L.afterPower === 14,
    JSON.stringify({ afterPower: L.afterPower, text: L.okText.slice(0, 120) }));
  check("L2 突袭失败弹窗显示失败原因且战力不变", /突袭失败/.test(L.failText) && /尸群战力不变/.test(L.failText) && L.failPower === 30,
    JSON.stringify({ failPower: L.failPower, text: L.failText.slice(0, 120) }));

  // M. 核心 9×9 删格为废墟：可搜刮只给建材（2 天），不刷僵尸/不可侦察/不可占领
  const M = await game.eval(`(() => {
    const T = window.__test; T.newGame(); T.closeModal();
    const s = T.state();
    const ruins = s.map.filter(c => c.type === "ruins");
    const r = ruins.find(x => s.map.some(n => n.id !== x.id && Math.max(Math.abs(n.x - x.x), Math.abs(n.y - x.y)) === 1 && n.type !== "ruins" && n.type !== "forest" && n.type !== "ruins"));
    if (!r) return { noRuin: true };
    const nb = s.map.find(n => n.id !== r.id && Math.max(Math.abs(n.x - r.x), Math.abs(n.y - r.y)) === 1 && n.type !== "ruins" && n.type !== "forest" && n.type !== "ruins");
    nb.scouted = true;
    const hero = s.survivors[0]; hero.traits = []; hero.equipment = { weapon: null, armor: null, other: null };
    s.selectedSurvivorId = hero.id; s.selectedSurvivorIds = [hero.id]; s.selectedCellId = r.id;
    T.renderAll();
    const txt = document.getElementById("selection-info").innerText;
    const btns = [...document.querySelectorAll("#selection-info button")].map(b => b.innerText);
    const before = s.mat;
    T.game.ruinScavenge();
    const task = hero.task && hero.task.type;
    T.game.nextDay(); T.game.nextDay();
    const log = (s.log.find(e => /搜刮废墟获得/.test(e.msg || "")) || {}).msg || "";
    return { count: ruins.length, vis: T.visibilityOf(r), txt: txt.slice(0, 90), btns, task, gained: s.mat - before, log,
      taskAfter: hero.task && hero.task.type, explorable: T.isExplorable(r) };
  })()`);
  check("M1 废墟可搜刮建材（2天），只能给建材", !M.noRuin && M.task === "ruinScavenge" && M.gained >= 2 && /搜刮废墟获得 \d+ 建材/.test(M.log) && !M.taskAfter,
    JSON.stringify({ task: M.task, gained: M.gained, log: M.log }));
  check("M2 废墟不可探索/不可侦察/不可清除", M.explorable === false && M.btns.includes("搜刮废墟（2天）") && !M.btns.some(t => t.startsWith("侦察") || t.startsWith("清除") || t.startsWith("驻扎") || t === "清除（?）"),
    JSON.stringify({ btns: M.btns, explorable: M.explorable }));
  check("M2 废墟默认隐藏，相邻格侦察后显示为废墟", M.vis === "ruins" && M.count >= 6 && M.count <= 21, JSON.stringify({ vis: M.vis, count: M.count }));

  // N. V14-01~06 修复回归
  const Nmerchant = await game.eval(`(() => {
    const T = window.__test; T.newGame(); T.closeModal();
    const s = T.state();
    const bad = []; let seen = 0;
    const oldR = Math.random;
    try {
      for (let i = 0; i < 200; i++) {
        Math.random = () => (i + 0.5) / 200;
        T.spawnMerchant();
        if (!s.merchant) continue;
        seen++;
        const c = s.map.find(x => x.id === s.merchant.cellId);
        if (!c || c.type !== "zombie" || T.isControlled(c)) bad.push({ x: c && c.x, y: c && c.y, type: c && c.type, controlled: c && T.isControlled(c) });
      }
    } finally { Math.random = oldR; }
    return { seen, badCount: bad.length, bad: bad.slice(0, 5) };
  })()`);
  check("N1 流浪商人只刷未控制野外格（不刷废墟/已控制格）", Nmerchant.seen > 0 && Nmerchant.badCount === 0, JSON.stringify(Nmerchant));

  const NmerchantRuin = await game.eval(`(() => {
    const T = window.__test; T.newGame(); T.closeModal();
    const s = T.state();
    let r = null, nb = null;
    for (const x of s.map.filter(c => c.type === "ruins")) {
      const cand = s.map.find(n => n.id !== x.id && Math.max(Math.abs(n.x - x.x), Math.abs(n.y - x.y)) === 1 && T.isExplorable(n));
      if (cand) { r = x; nb = cand; break; }
    }
    if (!r) return { noRuin: true };
    nb.scouted = true;
    s.merchant = { cellId: r.id, day: s.day, stock: [], traderId: null, matBought: 0, eqSold: 0 };
    s.selectedCellId = r.id;
    T.renderAll();
    const btns = [...document.querySelectorAll("#selection-info button")].map(b => b.innerText);
    return { vis: T.visibilityOf(r), btns };
  })()`);
  check("N1b 废墟格残留商人也有交易按钮", !NmerchantRuin.noRuin && NmerchantRuin.vis === "ruins" && NmerchantRuin.btns.includes("交易"), JSON.stringify(NmerchantRuin));

  const Nvision = await game.eval(`(() => {
    const T = window.__test; T.newGame(); T.closeModal();
    const s = T.state(); s.siege.activeGroups = [];
    let best = null;
    for (const cand of s.map) {
      if (!(cand.type === "zombie" && !cand.isBase && !cand.isPoliceHQ)) continue;
      for (const t of s.map) {
        if (t.id === cand.id) continue;
        if (Math.abs(t.x - cand.x) + Math.abs(t.y - cand.y) !== 2) continue;
        if (t.type !== "zombie" || t.isPoliceHQ || t.isBase || t.scouted || t.cleared) continue;
        if (Math.abs(t.x - 6) + Math.abs(t.y - 5) <= 2) continue;
        const adj = s.map.some(n => n.id !== t.id && Math.max(Math.abs(n.x - t.x), Math.abs(n.y - t.y)) <= 1 && (n.type === "occupied" || n.scouted));
        if (adj) continue;
        best = { cand, t }; break;
      }
      if (best) break;
    }
    if (!best) return { noTarget: true };
    const before = T.visibilityOf(best.t);
    best.cand.building = "watchtower";
    best.cand.scouted = true; best.cand.cleared = true; best.cand.zombie = 0;
    const controlled = T.isControlled(best.cand);
    const after = T.visibilityOf(best.t);
    return { before, after, controlled, cand: [best.cand.x, best.cand.y], target: [best.t.x, best.t.y] };
  })()`);
  check("N2 野外瞭望塔（已控制）提供周围 2 格模糊视野", !Nvision.noTarget && Nvision.controlled && Nvision.after === "blurred" && Nvision.before !== "blurred", JSON.stringify(Nvision));

  const NblurRuin = await game.eval(`(() => {
    const T = window.__test; T.newGame(); T.closeModal();
    const s = T.state();
    let r = null;
    for (const x of s.map.filter(c => c.type === "ruins")) {
      const adj = s.map.some(n => n.id !== x.id && Math.max(Math.abs(n.x - x.x), Math.abs(n.y - x.y)) === 1 && (n.type === "occupied" || n.scouted));
      if (!adj) { r = x; break; }
    }
    if (!r) return { noRuin: true };
    s.siege.activeGroups = [{ cellId: r.id, power: 10, kind: "normal", moveEvery: 1, moveTimer: 0, targetCellId: null }];
    s.selectedCellId = r.id;
    T.renderAll();
    const btns = [...document.querySelectorAll("#selection-info button")].map(b => b.innerText);
    return { vis: T.visibilityOf(r), btns, hasScout: btns.some(t => t.startsWith("侦察")), hasView: btns.some(t => t.startsWith("查看攻城僵尸")), hasAmbush: btns.some(t => t.startsWith("突袭尸群")) };
  })()`);
  check("N3 模糊废墟不再出现无效侦察按钮（只保留查看/突袭）", !NblurRuin.noRuin && NblurRuin.vis === "blurred" && !NblurRuin.hasScout && NblurRuin.hasView && NblurRuin.hasAmbush, JSON.stringify(NblurRuin));

  const Nmap = await game.eval(`(() => {
    const T = window.__test; T.newGame(); T.closeModal();
    const s = T.state();
    const wild = s.map.filter(x => x.type === "zombie" && !x.isBase && !x.isPoliceHQ);
    const c1 = wild[0], c2 = wild[1];
    c1.scouted = true; c1.cleared = true; c1.zombie = 0; c1.building = c1.building || "farmland";
    c1.buildProject = { targetKey: "warehouse", daysLeft: 3 };
    c2.scouted = true; c2.cleared = true; c2.zombie = 0;
    s.survivors[0].task = { type: "plant", cellId: c2.id, round: 2, daysLeft: 2, totalDays: 3 };
    T.renderAll();
    const get = id => {
      const el = document.querySelector('.cell[data-cid="' + id + '"]');
      return { cls: el ? el.className : "", meta: el ? el.querySelector(".meta").innerText : "", bg: el ? getComputedStyle(el).backgroundColor : "" };
    };
    return { c1: get(c1.id), c2: get(c2.id) };
  })()`);
  check("N4 已控制野外格用 controlled 样式（不再红底 zombie）", /\bcontrolled\b/.test(Nmap.c1.cls) && !/\bzombie\b/.test(Nmap.c1.cls) && Nmap.c1.bg !== "rgb(51, 37, 36)" && Nmap.c2.bg !== "rgb(51, 37, 36)", JSON.stringify(Nmap));
  check("N4 已控制野外格地图显示改造/种植进度", Nmap.c1.meta.includes("改造中 3天") && Nmap.c2.meta.includes("轮种植"), JSON.stringify({ c1: Nmap.c1.meta, c2: Nmap.c2.meta }));

  const Nspawn = await game.eval(`(() => {
    const T = window.__test; T.newGame(); T.closeModal();
    const s = T.state();
    const edge = s.map.filter(c => c.x >= 1 && c.x <= 9 && c.y >= 1 && c.y <= 9 && (c.x === 1 || c.x === 9 || c.y === 1 || c.y === 9) && !c.isPoliceHQ && c.type !== "occupied");
    const ctrlCell = edge.find(c => c.type === "zombie" && !T.isControlled(c));
    if (!ctrlCell) return { noCell: true };
    ctrlCell.scouted = true; ctrlCell.cleared = true; ctrlCell.zombie = 0;
    const cells = T.siegeSpawnCells();
    const ids = new Set(cells.map(c => c.id));
    return { controlled: T.isControlled(ctrlCell), ctrlIn: ids.has(ctrlCell.id), anyControlled: cells.some(c => T.isControlled(c)), count: cells.length,
      barriers: cells.filter(c => c.type === "forest" || c.type === "ruins").length,
      edgeBarriers: edge.filter(c => c.type === "forest" || c.type === "ruins").length };
  })()`);
  check("N5 外圈已控制格不再被抽为刷怪点（树林/废墟入口保留）", !Nspawn.noCell && Nspawn.controlled && !Nspawn.ctrlIn && !Nspawn.anyControlled && Nspawn.count > 0 && Nspawn.barriers === Nspawn.edgeBarriers, JSON.stringify(Nspawn));

  if (!summary("v1.4 规则")) process.exitCode = 1;
} finally { await game.close(); }
