// v1.2.2 最终版 · 工作间研发支线：菜单/占工位/完成/不涨主线/研究所不能做
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.2";
const GAME_FILE = process.env.GAME_FILE || "game_v1.2.2-final.html";
const START = `(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`;

const game = await openGame({ dir: GAME_DIR, file: GAME_FILE, servePort: 8041, debugPort: 9371 });
const { check, summary } = createChecker();

try {
  await game.eval(START);
  await sleep(300);

  const setup = await game.eval(`(() => {
    const st = window.__test.state(), T = window.__test;
    const free = st.map.filter(c => !c.isBase && !c.isPoliceHQ);
    const ws = free[0]; ws.type = "occupied"; ws.building = "workshop"; ws.cleared = true; ws.scouted = true;
    const lab = free[1]; lab.type = "occupied"; lab.building = "lab"; lab.cleared = true; lab.scouted = true;
    st.tech.done = {};
    st.day = 30; st.food = 500; st.foodCapBase = 999; st.morale = 60; st.gameOver = null;
    st.eventNextIn = 999; st.siege = { nextIn: 99, wave: 0, activeGroups: [], extraNext: 0 };
    st.survivors.forEach(s => {
      s.status = "ok"; s.hpMax = 30; s.hp = 30; s.task = null; s.actedToday = false;
      s.awayDays = 0; s.research = 20; s.traits = []; s.equipment = { weapon: null, armor: null, other: null };
    });
    T.renderAll();
    return { ws: ws.id, lab: lab.id };
  })()`);

  // ---------- 菜单：工作间有「研发支线」，研究所只列主线 ----------
  const menus = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    const ws = st.map.find(c => c.building === "workshop");
    const s = st.survivors[0];
    st.selectedCellId = ws.id; st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
    T.renderAll();
    const wsBtns = [...document.querySelectorAll("#selection-info button")].map(b => b.innerText.trim());
    g.openSideResearchMenu();
    const sideTxt = document.getElementById("modal").innerText;
    g.closeModal();
    const lab = st.map.find(c => c.building === "lab");
    st.selectedCellId = lab.id;
    T.renderAll();
    g.openResearchMenu();
    const labTxt = document.getElementById("modal").innerText;
    g.closeModal();
    return { wsBtns, sideTxt, labTxt };
  })()`);
  check("工作间有「研发支线」按钮", menus.wsBtns.includes("研发支线"), menus.wsBtns.join(" / "));
  check("工作间研发菜单列出支线（基础制药/流水线/生产线扩建/宿舍扩建）",
    /基础制药/.test(menus.sideTxt) && /流水线/.test(menus.sideTxt) && /生产线扩建/.test(menus.sideTxt) && /宿舍扩建/.test(menus.sideTxt),
    menus.sideTxt.replace(/\n/g, " | ").slice(0, 100));
  check("研究所菜单只有主线（不出现支线名）",
    /研究项目/.test(menus.labTxt) && !/基础制药|流水线|生产线扩建|宿舍扩建/.test(menus.labTxt),
    menus.labTxt.replace(/\n/g, " | ").slice(0, 100));

  // ---------- 研发：占 1 工位、期间不能生产 ----------
  const research = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    const ws = st.map.find(c => c.building === "workshop");
    const a = st.survivors[0], b = st.survivors[1];
    st.selectedCellId = ws.id; st.selectedSurvivorId = a.id; st.selectedSurvivorIds = [a.id];
    g.startSideResearch("w01_pharma");
    const task = a.task;
    const started = !!task && task.type === "research" && task.cellId === ws.id;
    const days = task ? task.daysLeft : null;
    // 1 工位被研究占用 → 第二个人不能生产
    st.selectedSurvivorId = b.id; st.selectedSurvivorIds = [b.id];
    g.craftMenu("ammo");
    const bTask = !!b.task;
    const log = (st.log[0] || {}).msg || "";
    // 推进到完成
    for (let i = 0; i < (days || 3); i++) g.nextDay();
    return { started, days, bTask, log,
             done: window.__test.techDone("w01_pharma"), main: T.mainResearchCount(),
             taskAfter: a.task ? a.task.type : null,
             doneLog: (st.log.find(l => /完成研究/.test(l.msg || "")) || {}).msg || "" };
  })()`);
  check("工作间可研发支线，占 1 工位", research.started === true && research.days >= 3, `任务 ${research.days} 天`);
  check("研发期间 1 工位不能同时生产（工位已满）", research.bTask === false && /工位已满/.test(research.log), research.log);
  check("研发完成后支线生效（基础制药 done）", research.done === true && research.taskAfter === null,
    `done=${research.done}；${research.doneLog}`);
  check("研发支线不涨「研究 x/25」", research.main === 0, `mainResearchCount=${research.main}`);

  // ---------- 研究所不能做支线 ----------
  const labBlock = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    const lab = st.map.find(c => c.building === "lab");
    const s = st.survivors.find(x => x.status === "ok" && !x.task);
    s.actedToday = false;
    st.selectedCellId = lab.id; st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
    g.startResearch("w02_line");
    return { task: s.task ? s.task.type : null, log: (st.log[0] || {}).msg || "" };
  })()`);
  check("研究所有支线时被拒并提示去工作间", labBlock.task === null && /工作间/.test(labBlock.log), labBlock.log);

  // ---------- 完成研发后生产恢复 ----------
  const resume = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    const ws = st.map.find(c => c.building === "workshop");
    const s = st.survivors.find(x => x.status === "ok" && !x.task);
    s.actedToday = false;
    st.selectedCellId = ws.id; st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
    st.ammo = 0;
    g.craftMenu("ammo");
    return { started: !!s.task && s.task.type === "craft", days: s.task ? s.task.daysLeft : null };
  })()`);
  check("研发完成后工位可恢复生产", resume.started === true && resume.days === 1, `制作 ${resume.days} 天`);

  // ---------- 全部支线做完后按钮置灰 ----------
  const allDone = await game.eval(`(() => {
    const st = window.__test.state(), T = window.__test;
    T.techProjects.filter(p => p.side).forEach(p => { st.tech.done[p.key] = true; });
    st.survivors.forEach(s => { s.task = null; s.actedToday = false; });
    const ws = st.map.find(c => c.building === "workshop");
    st.selectedCellId = ws.id; st.selectedSurvivorId = st.survivors[0].id; st.selectedSurvivorIds = [st.survivors[0].id];
    T.renderAll();
    const btn = [...document.querySelectorAll("#selection-info button")].find(b => b.innerText.trim() === "研发支线");
    return { found: !!btn, disabled: btn ? btn.disabled : null };
  })()`);
  check("支线全部完成后「研发支线」置灰", allDone.found && allDone.disabled === true, JSON.stringify(allDone));

  if (!summary("v1.2.2 最终版 工作间研发支线")) process.exitCode = 1;
} finally {
  await sleep(100);
  await game.close();
}
