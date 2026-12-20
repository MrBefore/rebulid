// v1.3-B1 回归断言：同一研究项目不能重复立项，科技效果只结算一次
// 用法：$env:GAME_DIR=...; $env:GAME_FILE=...; node scripts/cdp_v13_dup_research_check.mjs
// 修复后输出全 PASS；任一项 FAIL 时进程退出码为 1。
import { openGame, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({ query: "?test=1", servePort: 8141, debugPort: 9441 });
let fails = 0;
function ok(name, cond, extra) {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${extra !== undefined ? " | " + JSON.stringify(extra) : ""}`);
  if (!cond) fails++;
}

try {
  await game.clickStart();
  await sleep(150);
  const r = await game.eval(`(() => {
    const T = window.__test;
    T.newGame();
    const s = T.state();
    const out = {};
    const baseCells = s.map.filter(c => c.isBase);
    const lab = baseCells[0];
    lab.type = 'occupied'; lab.building = 'lab'; lab.pendingRenovation = false;
    const A = s.survivors[0], B = s.survivors[1];
    s.selectedCellId = lab.id;

    // 1) A 正常立项主线
    s.selectedSurvivorId = A.id; A.actedToday = false;
    game.startResearch('c01_melee_basic');
    out.aTask = !!A.task && A.task.projectKey === 'c01_melee_basic';

    // 2) B 的研究菜单不再列出进行中的「刀斧改良」
    s.selectedSurvivorId = B.id; B.actedToday = false;
    game.openResearchMenu();
    const menuText = ((document.querySelector('#modal') || {}).innerText) || '';
    out.listed = menuText.includes('刀斧改良');
    game.closeModal();

    // 3) 即使直接调用 startResearch，也不能重复立项
    s.selectedSurvivorId = B.id; B.actedToday = false;
    game.startResearch('c01_melee_basic');
    out.bTask = !!B.task;

    // 4) A 完成 → 攻击科技只 +1
    const atk0 = s.tech.atk;
    A.task.daysLeft = 1;
    game.nextDay();
    out.atk1 = s.tech.atk;
    out.done = !!s.tech.done['c01_melee_basic'];

    // 5) 兜底：模拟旧档/异常数据里两条重复任务同时完成 → 仍只结算一次
    const C = s.survivors.find(x => x.status !== 'dead' && x.id !== A.id);
    C.task = { type: 'research', cellId: lab.id, projectKey: 'c01_melee_basic', daysLeft: 1, totalDays: 1 };
    C.actedToday = true;
    game.nextDay();
    out.atkDup = s.tech.atk;
    out.cTaskCleared = !C.task;

    // 6) 支线（工作间）：同样不能重复立项（先给 2 工位，避免被工位上限挡住）
    s.tech.done['w02_line'] = true;
    const ws = baseCells[1];
    ws.type = 'occupied'; ws.building = 'workshop'; ws.pendingRenovation = false;
    s.selectedCellId = ws.id;
    const D = s.survivors.find(x => x.status !== 'dead' && x.id !== A.id);
    s.selectedSurvivorId = D.id; D.actedToday = false; D.task = null;
    game.startSideResearch('w01_pharma');
    out.sideTask = !!D.task && D.task.projectKey === 'w01_pharma';

    const E = s.survivors.find(x => x.status !== 'dead' && x.id !== A.id && x.id !== D.id);
    s.selectedSurvivorId = E.id; E.actedToday = false;
    game.openSideResearchMenu();
    const sideText = ((document.querySelector('#modal') || {}).innerText) || '';
    out.sideListed = sideText.includes('基础制药');
    game.closeModal();
    s.selectedSurvivorId = E.id; E.actedToday = false;
    game.startSideResearch('w01_pharma');
    out.sideBTask = !!E.task;

    // 7) 支线完成只结算一次
    D.task.daysLeft = 1;
    game.nextDay();
    out.sideDone = !!s.tech.done['w01_pharma'];
    return out;
  })()`);

  ok("A 可以正常立项主线", r.aTask === true, r.aTask);
  ok("进行中的项目不再出现在研究菜单", r.listed === false, r.listed);
  ok("B 不能重复立项同一主线", r.bTask === false, r.bTask);
  ok("主线完成攻击科技只 +1", r.atk1 === 1, r.atk1);
  ok("主线标记为已完成", r.done === true, r.done);
  ok("重复任务兜底：不会二次叠加", r.atkDup === 1, r.atkDup);
  ok("异常重复任务完成后被清理", r.cTaskCleared === true, r.cTaskCleared);
  ok("D 可以正常立项支线", r.sideTask === true, r.sideTask);
  ok("进行中的支线不再出现在工作间菜单", r.sideListed === false, r.sideListed);
  ok("E 不能重复立项同一支线", r.sideBTask === false, r.sideBTask);
  ok("支线完成标记", r.sideDone === true, r.sideDone);

  console.log(fails === 0 ? "\n全部通过：v1.3-B1 已修复（同一项目不可重复立项、科技不叠加）" : `\n${fails} 项失败：v1.3-B1 仍存在`);
  process.exitCode = fails === 0 ? 0 : 1;
} finally {
  await game.close();
}
