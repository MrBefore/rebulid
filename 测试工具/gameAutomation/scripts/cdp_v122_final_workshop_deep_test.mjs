// v1.2.2 最终版 · 第二批下篇补测：工作间建造/图标/取消/工位上限/研究计数/任务中防御
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.2";
const GAME_FILE = process.env.GAME_FILE || "game_v1.2.2-final.html";
const START = `(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`;

const game = await openGame({ dir: GAME_DIR, file: GAME_FILE, servePort: 8039, debugPort: 9369 });
const { check, summary } = createChecker();

try {
  await game.eval(START);
  await sleep(300);

  // ---------- 建造/改造天数 ----------
  const days = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    const free = st.map.filter(c => c.type !== "occupied" && !c.isPoliceHQ);
    const ruin = free[0]; ruin.type = "occupied"; ruin.building = "ruin"; ruin.cleared = true; ruin.scouted = true;
    const s = st.survivors[0];
    s.construction = 0; s.actedToday = false; s.task = null; s.status = "ok";
    st.selectedCellId = ruin.id; st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
    T.renderAll();
    g.startBuild("workshop");
    const buildDays = ruin.buildProject && ruin.buildProject.daysLeft;
    // 清掉建造任务，直接把工作间落上去
    st.survivors.forEach(x => { x.task = null; x.actedToday = false; });
    ruin.buildProject = null; ruin.building = "workshop";
    // 改造天数：拿一块农田来改造成工作间（先拆掉工作间上限阻碍：把工作间格改回农田前先测）
    const farmCell = st.map.find(c => c.type === "occupied" && c.building === "farm") || free[1];
    if (farmCell) { farmCell.type = "occupied"; farmCell.building = "farm"; }
    // 让工作间数量暂时为 0 才能测改造：把上面的工作间改成 ruin？会丢图标测试，先记录
    return { buildDays, ruinId: ruin.id, farmId: farmCell ? farmCell.id : null };
  })()`);
  check("工作间建造 2 天", days.buildDays === 2, `buildDays=${days.buildDays}`);

  // ---------- 地图图标 🔧 ----------
  const icon = await game.eval(`(() => {
    const st = window.__test.state(), T = window.__test;
    T.renderAll();
    const c = st.map.find(x => x.type === "occupied" && x.building === "workshop");
    const el = document.querySelector('.cell[data-cid="' + c.id + '"]');
    return { icon: el && el.querySelector(".icon") ? el.querySelector(".icon").innerText.trim() : null,
             title: el ? el.getAttribute("title") : "" };
  })()`);
  check("地图显示工作间 🔧", icon.icon === "🔧", `icon=${icon.icon}；title=${(icon.title || "").slice(0, 40)}`);

  // ---------- 取消制作：2 天后不产出 ----------
  const cancel = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    const c = st.map.find(x => x.type === "occupied" && x.building === "workshop");
    st.survivors.forEach(s => { s.task = null; s.actedToday = false; s.hp = s.hpMax; s.status = "ok"; });
    const s = st.survivors[0];
    st.selectedCellId = c.id; st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
    st.ammo = 0; st.med = 0;
    st.eventNextIn = 999; st.siege = { nextIn: 99, wave: 0, activeGroups: [] };
    T.renderAll();
    g.craftMenu("ammo");
    const started = !!s.task;
    g.cancelCraft();
    const cancelled = !s.task;
    for (let i = 0; i < 2; i++) g.nextDay();
    return { started, cancelled, ammo: st.ammo, log: st.log.slice(0, 2).map(l => l.msg) };
  })()`);
  check("取消制作后 2 天不产出子弹", cancel.started && cancel.cancelled && cancel.ammo === 0,
    `开始=${cancel.started} 取消=${cancel.cancelled} 子弹=${cancel.ammo}`);
  check("取消制作有日志提示", cancel.log.some(l => /取消制作/.test(l || "")), cancel.log.join(" | "));

  // ---------- 第三个人被拒的具体提示 ----------
  const third = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    const c = st.map.find(x => x.type === "occupied" && x.building === "workshop");
    st.tech.done.w02_line = true; // 2 工位
    st.survivors.forEach(s => { s.task = null; s.actedToday = false; s.hp = s.hpMax; s.status = "ok"; });
    st.ammo = 0;
    const [a, b, d] = st.survivors;
    st.selectedCellId = c.id;
    st.selectedSurvivorId = a.id; st.selectedSurvivorIds = [a.id]; g.craftMenu("ammo");
    st.selectedSurvivorId = b.id; st.selectedSurvivorIds = [b.id]; g.craftMenu("ammo");
    const busy2 = st.survivors.filter(s => s.task && s.task.type === "craft").length;
    st.selectedSurvivorId = d.id; st.selectedSurvivorIds = [d.id]; g.craftMenu("ammo");
    const busy3 = st.survivors.filter(s => s.task && s.task.type === "craft").length;
    return { busy2, busy3, log: st.log.slice(0, 1).map(l => l.msg).join(" | ") };
  })()`);
  check("工位满时第三人有「工位已满」提示", third.busy2 === 2 && third.busy3 === 2 && /工位已满/.test(third.log),
    `并行 ${third.busy2}→${third.busy3}；日志：${third.log}`);

  // ---------- 研究计数只随主线增长 ----------
  const counter = await game.eval(`(() => {
    const st = window.__test.state(), T = window.__test;
    st.tech.done = {};
    st.research.completed = 0;
    T.renderAll();
    const read = () => (document.getElementById("status-bar").innerText.match(/研究\\s*(\\d+)\\s*\\/\\s*25/) || [])[1];
    const a = read();
    st.tech.done.w01_pharma = true; st.tech.done.w02_line = true;
    st.research.completed = 2;
    T.renderAll();
    const b = read();
    st.tech.done.c01_melee_basic = true; st.research.completed = 3;
    T.renderAll();
    const c = read();
    return { a, b, c, main: T.mainResearchCount() };
  })()`);
  check("做支线不涨「研究 x/25」（只有主线涨）",
    counter.a === "0" && counter.b === "0" && counter.c === "1" && counter.main === 1,
    `0→支线2项=${counter.b}→主线1项=${counter.c}`);

  // ---------- 制作任务中的人是否参与攻城防御 ----------
  await game.reload(1400);
  await game.eval(START);
  await sleep(200);
  const defense = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    const free = st.map.filter(c => c.type !== "occupied" && !c.isPoliceHQ);
    const ws = free[0]; ws.type = "occupied"; ws.building = "workshop"; ws.cleared = true; ws.scouted = true;
    st.survivors.forEach(s => {
      s.status = "ok"; s.hp = s.hpMax; s.defense = 3; s.task = null; s.actedToday = false;
      s.assignedCell = null; s.traits = []; s.equipment = { weapon: null, armor: null, other: null };
    });
    const worker = st.survivors[0];
    worker.defense = 10;
    worker.task = { type: "craft", cellId: ws.id, item: "ammo", daysLeft: 2, totalDays: 2 };
    worker.assignedCell = ws.id;
    st.day = 10; st.food = 200; st.foodCapBase = 500; st.morale = 50; st.gameOver = null; st.noFoodDays = 0;
    st.tech.tower = 0; st.tech.def = 0;
    const base = st.map.find(c => c.isBase);
    st.siege = { nextIn: 99, wave: 1, activeGroups: [{ cellId: base.id, power: 13, kind: "normal", moveEvery: 1, moveTimer: 0, targetCellId: base.id }] };
    T.renderAll();
    g.nextDay();
    return { totalDef: st.survivors.reduce((n, s) => n + s.defense, 0),
             workerStill: !!worker.task, baseType: base.type,
             logs: st.log.slice(0, 3).map(l => l.msg) };
  })()`);
  const defLogs = defense.logs.join(" | ");
  check("任务中的制作工不应参与攻城防御（9 vs 13 应失败）",
    /防御失败|突破|区块丢失/.test(defLogs) && defense.baseType !== "occupied",
    `防御日志：${defLogs}；基地格=${defense.baseType}；制作者仍在任务=${defense.workerStill}`);

  // ---------- 研究是否按人并行（主线在研究所、支线在工作间，互不排队） ----------
  await game.reload(1400);
  await game.eval(START);
  await sleep(200);
  const parallel = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    let lab = st.map.find(c => c.type === "occupied" && c.building === "lab");
    if (!lab) {
      const c = st.map.find(x => !x.isBase && !x.isPoliceHQ);
      c.type = "occupied"; c.building = "lab"; c.cleared = true; c.scouted = true; lab = c;
    }
    let ws = st.map.find(c => c.type === "occupied" && c.building === "workshop");
    if (!ws) {
      const c = st.map.find(x => x.type !== "occupied" && !x.isPoliceHQ);
      c.type = "occupied"; c.building = "workshop"; c.cleared = true; c.scouted = true; ws = c;
    }
    st.tech.done = {};
    st.food = 400; st.foodCapBase = 500; st.morale = 60; st.day = 20; st.gameOver = null;
    st.eventNextIn = 999; st.siege = { nextIn: 99, wave: 0, activeGroups: [] };
    st.survivors.forEach(s => { s.status = "ok"; s.hp = s.hpMax; s.task = null; s.actedToday = false; s.research = 20; });
    const [a, b] = st.survivors;
    // 主线在研究所
    st.selectedCellId = lab.id;
    st.selectedSurvivorId = a.id; st.selectedSurvivorIds = [a.id]; g.startResearch("c01_melee_basic");
    // 支线在工作间
    st.selectedCellId = ws.id;
    st.selectedSurvivorId = b.id; st.selectedSurvivorIds = [b.id]; g.startSideResearch("w01_pharma");
    const both = st.survivors.filter(s => s.task && s.task.type === "research").length;
    const sideAtLab = (() => {
      st.survivors.forEach(s => { s.task = null; s.actedToday = false; });
      st.selectedCellId = lab.id;
      st.selectedSurvivorId = a.id; st.selectedSurvivorIds = [a.id];
      g.startResearch("w02_line");
      return st.survivors.some(s => s.task && s.task.projectKey === "w02_line");
    })();
    // 重新挂上主线（研究所）与支线（工作间）去跑完
    st.survivors.forEach(s => { s.task = null; s.actedToday = false; });
    st.selectedCellId = lab.id;
    st.selectedSurvivorId = a.id; st.selectedSurvivorIds = [a.id]; g.startResearch("c01_melee_basic");
    st.selectedCellId = ws.id;
    st.selectedSurvivorId = b.id; st.selectedSurvivorIds = [b.id]; g.startSideResearch("w01_pharma");
    for (let i = 0; i < 7; i++) g.nextDay();
    return { both, sideAtLab, main: !!st.tech.done.c01_melee_basic, side: !!st.tech.done.w01_pharma };
  })()`);
  check("研究可按人并行（主线在研究所、支线在工作间，都完成）",
    parallel.both === 2 && parallel.main && parallel.side,
    `同时开工 ${parallel.both} 人；主线完成=${parallel.main} 支线完成=${parallel.side}`);
  check("支线不能在研究所开（必须走工作间）", parallel.sideAtLab === false, `研究所开支线=${parallel.sideAtLab}`);

  if (!summary("v1.2.2 最终版 工作间深度补测")) process.exitCode = 1;
} finally {
  await sleep(100);
  await game.close();
}
