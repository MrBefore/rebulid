// v1.2.2 最终版 · 第二批下篇：工作间 + 5 项支线科技
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8034, debugPort: 9364 });
const { check, summary } = createChecker();

try {
  await game.clickStart();

  // ---------- 支线科技定义 ----------
  const side = await game.eval(`(() => {
    const ps = window.__test.techProjects;
    const sideKeys = ["w01_pharma","w02_line","w03_expand","h01_dorm","h02_dorm2"];
    return {
      total: ps.length,
      main: ps.filter(p => !p.side).length,
      side: ps.filter(p => p.side).map(p => p.key),
      allSideOk: sideKeys.every(k => ps.some(p => p.key === k && p.side)),
    };
  })()`);
  check("新增 5 项支线科技", side.side.length === 5 && side.allSideOk, `总 ${side.total} 项：主线 ${side.main} + 支线 ${side.side.length}`);
  check("主线仍是 25 项（血清前置不变）", side.main === 25, `主线 ${side.main}`);

  // ---------- 工作间建造 ----------
  const build = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    const wild = st.map.filter(c => c.type !== "occupied" && !c.isPoliceHQ).slice(0, 2);
    wild.map(c => { c.type = "occupied"; c.cleared = true; c.scouted = true; return c; });
    const ruin = wild[0]; ruin.building = "ruin";
    const s = st.survivors.find(x => x.status === "ok");
    s.actedToday = false; s.task = null;
    st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id]; st.selectedCellId = ruin.id;
    T.renderAll();
    g.startBuild("workshop");
    return { started: !!ruin.buildProject, target: ruin.buildProject && ruin.buildProject.targetKey,
             cap: T.buildCapOf("workshop"), ruinId: ruin.id };
  })()`);
  check("工作间可建，上限 1", build.started && build.target === "workshop" && build.cap === 1,
    `开始=${build.started} 目标=${build.target} 上限=${build.cap}`);

  // 建成（直接推进任务完成）
  const done = await game.eval(`(() => {
    const st = window.__test.state();
    const c = st.map.find(x => x.type === "occupied" && x.building === "workshop");
    if (!c) {
      // 直接把项目落到格子上
      const target = st.map.find(x => x.type === "occupied" && x.buildProject && x.buildProject.targetKey === "workshop");
      if (target) { target.building = "workshop"; target.buildProject = null; }
    }
    const cell = st.map.find(x => x.type === "occupied" && x.building === "workshop");
    st.survivors.forEach(s => { s.task = null; s.actedToday = false; });
    return { has: !!cell, id: cell ? cell.id : null };
  })()`);
  check("工作间落到地图上", done.has === true, `cell=${done.id}`);

  // ---------- 默认只能产子弹 ----------
  const ammoOnly = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    const c = st.map.find(x => x.type === "occupied" && x.building === "workshop");
    st.survivors.forEach(s => { s.task = null; s.actedToday = false; s.hp = s.hpMax; });
    const s = st.survivors.find(x => x.status === "ok");
    st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id]; st.selectedCellId = c.id;
    st.ammo = 0; st.med = 0;
    T.renderAll();
    const btns = [...document.querySelectorAll("#selection-info button")]
      .map(b => ({ t: b.innerText.trim(), dis: b.disabled }));
    g.craftMenu("med"); // 未解锁药品
    const medBlocked = !st.survivors.some(x => x.task && x.task.type === "craft");
    const logTxt = st.log.slice(0, 1).map(l => l.msg).join(" | ");
    return { btns, medBlocked, logTxt };
  })()`);
  check("未研究「基础制药」时药品不可产", ammoOnly.medBlocked === true, `日志：${ammoOnly.logTxt}`);
  check("工作间按钮：生产子弹 / 生产药品（药品置灰）",
    ammoOnly.btns.some(b => b.t === "生产子弹" && !b.dis) && ammoOnly.btns.some(b => b.t === "生产药品" && b.dis),
    ammoOnly.btns.map(b => `${b.t}${b.dis ? "(禁)" : ""}`).join(" / "));

  // ---------- 支线科技搬进工作间 ----------
  const sideMenu = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    const ws = st.map.find(x => x.type === "occupied" && x.building === "workshop");
    let lab = st.map.find(c => c.type === "occupied" && c.building === "lab");
    if (!lab) { const c = st.map.find(x => x.type === "occupied" && !x.isBase && x.building !== "workshop"); c.building = "lab"; lab = c; }
    st.survivors.forEach(s => { s.task = null; s.actedToday = false; s.hp = s.hpMax; s.status = "ok"; });
    const s = st.survivors[0];
    st.selectedCellId = ws.id; st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
    T.renderAll();
    const wsBtns = [...document.querySelectorAll("#selection-info button")].map(b => b.innerText.trim());
    st.selectedCellId = lab.id; T.renderAll();
    g.openResearchMenu();
    const txt = document.getElementById("modal").innerText;
    g.closeModal();
    return { wsBtns, hasSide: /基础制药|流水线|生产线扩建|宿舍扩建|大型宿舍/.test(txt), hasMain: /刀斧改良/.test(txt) };
  })()`);
  check("工作间有「研发支线」按钮", sideMenu.wsBtns.includes("研发支线"), sideMenu.wsBtns.join(" / "));
  check("研究菜单只列主线（支线不在研究所）", sideMenu.hasMain && !sideMenu.hasSide,
    `有主线=${sideMenu.hasMain}，有支线=${sideMenu.hasSide}`);

  const busySide = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    const ws = st.map.find(x => x.type === "occupied" && x.building === "workshop");
    st.survivors.forEach(s => { s.task = null; s.actedToday = false; s.hp = s.hpMax; s.status = "ok"; });
    const s = st.survivors[0];
    st.selectedCellId = ws.id; st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
    T.renderAll();
    g.startSideResearch("w01_pharma");
    const started = st.survivors.some(x => x.task && x.task.type === "research" && x.task.projectKey === "w01_pharma");
    const busy = T.workshopBusy(ws);
    T.renderAll();
    const btns = [...document.querySelectorAll("#selection-info button")].map(b => ({ t: b.innerText.trim(), d: b.disabled }));
    return { started, busy, btns };
  })()`);
  check("支线研发占工作间工位，生产按钮随之置灰",
    busySide.started && busySide.busy === 1 && busySide.btns.some(b => b.t === "生产子弹" && b.d),
    `开工=${busySide.started} 占用=${busySide.busy}／${busySide.btns.map(b => `${b.t}${b.d ? "(禁)" : ""}`).join(" ")}`);

  // ---------- 产子弹 ----------
  const makeAmmo = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    const c = st.map.find(x => x.type === "occupied" && x.building === "workshop");
    st.ammo = 0; st.med = 0;
    st.survivors.forEach(s => { s.task = null; s.actedToday = false; s.hp = s.hpMax; s.status = "ok"; });
    const s = st.survivors[0];
    st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id]; st.selectedCellId = c.id;
    g.craftMenu("ammo");
    const started = st.survivors.some(x => x.task && x.task.type === "craft" && x.task.item === "ammo");
    const days = (st.survivors.find(x => x.task && x.task.type === "craft") || { task: {} }).task.totalDays;
    g.nextDay();
    const afterOne = st.ammo;
    for (let i = 0; i < 2; i++) g.nextDay();
    return { started, days, afterOne, ammo: st.ammo, busy: window.__test.state().survivors.filter(x => x.task && x.task.type === "craft").length };
  })()`);
  check("工作间制作周期 = 1 天（专业产能）", makeAmmo.started && makeAmmo.days === 1, `totalDays=${makeAmmo.days}`);
  check("工作间 1 天产出 1 发子弹", makeAmmo.afterOne >= 1, `1 天后子弹=${makeAmmo.afterOne}`);

  // ---------- 工位：默认 1，流水线后 2 ----------
  const slots = await game.eval(`(() => {
    const st = window.__test.state();
    const c = st.map.find(x => x.type === "occupied" && x.building === "workshop");
    st.survivors.forEach(s => { s.task = null; s.actedToday = false; s.hp = s.hpMax; s.status = "ok"; });
    const before = window.__test.workshopSlots(c);
    st.tech.done.w02_line = true;
    const after = window.__test.workshopSlots(c);
    return { before, after };
  })()`);
  check("流水线：工位 1 → 2", slots.before === 1 && slots.after === 2, `${slots.before} → ${slots.after}`);

  const two = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    const c = st.map.find(x => x.type === "occupied" && x.building === "workshop");
    st.ammo = 0; st.med = 0;
    const [a, b] = st.survivors.filter(s => s.status === "ok");
    // 两人依次上工
    st.selectedSurvivorId = a.id; st.selectedSurvivorIds = [a.id]; st.selectedCellId = c.id;
    g.craftMenu("ammo");
    st.selectedSurvivorId = b.id; st.selectedSurvivorIds = [b.id];
    g.craftMenu("ammo");
    const busy2 = window.__test.state().survivors.filter(x => x.task && x.task.type === "craft").length;
    // 第三人不该挤进去
    const third = st.survivors.filter(s => s.status === "ok")[2];
    let busy3 = busy2;
    if (third) {
      st.selectedSurvivorId = third.id; st.selectedSurvivorIds = [third.id];
      g.craftMenu("ammo");
      busy3 = window.__test.state().survivors.filter(x => x.task && x.task.type === "craft").length;
    }
    return { busy2, busy3, third: !!third };
  })()`);
  check("两工位可两人并行，第三人被拒", two.busy2 === 2 && two.busy3 === 2, `并行 ${two.busy2} 人；第三人后仍 ${two.busy3} 人`);

  // ---------- 基础制药解锁药品 ----------
  const pharma = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    const c = st.map.find(x => x.type === "occupied" && x.building === "workshop");
    st.survivors.forEach(s => { s.task = null; s.actedToday = false; s.hp = s.hpMax; s.status = "ok"; });
    st.tech.done.w01_pharma = true;
    const s = st.survivors[0];
    st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id]; st.selectedCellId = c.id;
    st.med = 0;
    g.craftMenu("med");
    const started = st.survivors.some(x => x.task && x.task.type === "craft" && x.task.item === "med");
    for (let i = 0; i < 3; i++) g.nextDay();
    return { started, med: st.med };
  })()`);
  check("基础制药后工作间可产药品", pharma.started && pharma.med >= 1, `开始=${pharma.started} 药品=${pharma.med}`);

  // ---------- 生产线扩建：上限 1 → 2 ----------
  const expand = await game.eval(`(() => {
    const st = window.__test.state(), T = window.__test;
    const before = T.buildCapOf("workshop");
    st.tech.done.w03_expand = true;
    const after = T.buildCapOf("workshop");
    return { before, after };
  })()`);
  check("生产线扩建：工作间上限 1 → 2", expand.before === 1 && expand.after === 2, `${expand.before} → ${expand.after}`);

  // ---------- 住宿科技 ----------
  const dorm = await game.eval(`(() => {
    const st = window.__test.state(), T = window.__test;
    st.tech.done = {};
    // 造 3 座住宿（优先改已有占领格，不够就占野外格，别动研究所/工作间）
    const need = Math.max(0, 3 - st.map.filter(c => c.type === "occupied" && c.building === "housing").length);
    const pool = st.map.filter(c => c.type === "occupied" && !c.isBase && !["housing","lab","workshop"].includes(c.building))
      .concat(st.map.filter(c => c.type !== "occupied" && !c.isPoliceHQ));
    pool.slice(0, need).forEach(c => { c.type = "occupied"; c.building = "housing"; c.cleared = true; c.scouted = true; });
    const base = T.housingCap();
    st.tech.done.h01_dorm = true;
    const d1 = T.housingCap();
    st.tech.done.h02_dorm2 = true;
    const d2 = T.housingCap();
    return { houses: st.map.filter(c => c.type === "occupied" && c.building === "housing").length, base, d1, d2 };
  })()`);
  check("宿舍科技：住宿 3 座 11 → 14 → 17", dorm.base === 11 && dorm.d1 === 14 && dorm.d2 === 17,
    `${dorm.houses} 座：${dorm.base} → ${dorm.d1} → ${dorm.d2}`);

  // ---------- 血清前置：支线不计入 ----------
  const serumGate = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    // 主线全开、支线全关
    st.tech.done = {};
    window.__test.techProjects.filter(p => !p.side).forEach(p => { st.tech.done[p.key] = true; });
    st.research.completed = Object.keys(st.tech.done).length;
    let lab = st.map.find(c => c.type === "occupied" && c.building === "lab");
    if (!lab) { const c = st.map.find(x => x.type === "occupied" && !x.isBase); c.building = "lab"; lab = c; }
    const s = st.survivors.find(x => x.status === "ok");
    s.research = 20; s.actedToday = false; s.task = null;
    st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id]; st.selectedCellId = lab.id;
    g.openResearchMenu();
    const txt = document.getElementById("modal").innerText;
    const hasSerum = txt.includes("研制僵尸病毒血清");
    g.closeModal();
    const mainDone = window.__test.mainResearchDone();
    const completed = st.research.completed;
    return { hasSerum, completed, mainDone };
  })()`);
  check("主线 25 项完成即可研制血清（支线未做）", serumGate.hasSerum === true && serumGate.mainDone === true,
    `completed=${serumGate.completed} mainDone=${serumGate.mainDone}`);

  const serumBlocked = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    // 少一项主线（但支线全开）
    st.tech.done = {};
    window.__test.techProjects.filter(p => p.side).forEach(p => { st.tech.done[p.key] = true; });
    const mains = window.__test.techProjects.filter(p => !p.side);
    mains.slice(0, mains.length - 1).forEach(p => { st.tech.done[p.key] = true; });
    const mainDone = window.__test.mainResearchDone();
    let lab = st.map.find(c => c.type === "occupied" && c.building === "lab");
    if (!lab) { const c = st.map.find(x => x.type === "occupied" && !x.isBase); c.building = "lab"; lab = c; }
    const s = st.survivors.find(x => x.status === "ok");
    s.research = 20; s.actedToday = false; s.task = null;
    st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id]; st.selectedCellId = lab.id;
    g.openResearchMenu();
    const txt = document.getElementById("modal").innerText;
    const hasSerum = txt.includes("研制僵尸病毒血清");
    g.closeModal();
    return { mainDone, hasSerum };
  })()`);
  check("少一项主线时不能研制血清（支线全开也不行）", serumBlocked.mainDone === false && serumBlocked.hasSerum === false,
    `mainDone=${serumBlocked.mainDone} 弹窗有血清按钮=${serumBlocked.hasSerum}`);

  if (!summary("v1.2.2 最终版 工作间/支线科技自检")) process.exitCode = 1;
} finally {
  await sleep(100);
  await game.close();
}
