// 刀 2 验收：经济与容量（野外建筑上限 / 种植自动续轮 / 商人每批上限 / O3 紧急配给 / O4 借粮）
// 用法（在 测试工具\gameAutomation 下）：
//   $env:GAME_DIR="D:\Work\重建僵尸大陆\v1.3.1"; $env:GAME_FILE="game_v1.3.1.html"
//   node scripts/cdp_v131_knife2_econ_check.mjs
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const g = await openGame();
const { check, summary } = createChecker();

// 沙盘：重置新局 + 关掉随机事件/攻城 + 造格
await g.eval(`(() => {
  window.__k2 = {
    seed(food) {
      const t = window.__test; t.newGame(); t.closeModal();
      const s = t.state();
      s.day = 50; s.food = food == null ? 30 : food; s.morale = 70;
      s.eventNextIn = 999; s.siege.nextIn = 999; s.siege.activeGroups = [];
      s.map.forEach(c => {
        if (c.isBase) return;
        if (c.type === "occupied") { c.type = "zombie"; c.building = null; c.pendingRenovation = false; }
        c.cleared = true; c.zombie = 1; c.explored = true; c.scouted = true;
      });
      return s;
    },
    cell(s, x, y) { return s.map.find(c => c.x === x && c.y === y); },
    occupy(s, x, y, building) {
      const c = this.cell(s, x, y);
      c.type = "occupied"; c.building = building; c.pendingRenovation = false;
      c.cleared = true; c.zombie = 0; c.explored = true; c.scouted = true;
      c.buildProject = null; c.isBase = false;
      return c;
    },
    pickSurvivor(s) {
      const sv = s.survivors.find(x => x.status !== "dead" && x.status !== "left");
      s.selectedSurvivorId = sv.id; sv.actedToday = false; sv.task = null; sv.assignedCell = null;
      return sv;
    },
    logs(n) { return window.__test.state().log.slice(0, n || 6).map(e => e.msg); }
  };
  return true;
})()`);

// ① 野外同类建筑上限：仓库 4 / 农田 5 / 警局 2 / 学校 2 / 医院 3
const r1 = await g.eval(`(() => {
  const t = window.__test;
  const CAP = { warehouse: 4, farm: 5, police: 2, school: 2, hospital: 3 };
  let worst = {};
  for (let i = 0; i < 120; i++) {
    t.newGame();
    const s = t.state();
    const c = {};
    s.map.filter(x => !x.isBase && !x.isPoliceHQ && x.building).forEach(x => { c[x.building] = (c[x.building] || 0) + 1; });
    for (const k in CAP) if ((c[k] || 0) > worst[k] || worst[k] == null) worst[k] = c[k];
    for (const k in CAP) if ((c[k] || 0) > CAP[k]) return { bad: k, count: c[k], cap: CAP[k] };
  }
  return { worst, ok: true };
})()`);
check("① 野外建筑同类上限（120 局各建筑峰值 ≤ 上限）", r1.ok === true, JSON.stringify(r1.worst || r1));

// ② 种植自动续轮：首轮 12 食物 → 之后每轮 10（v1.3.2：驻扎不再产粮，种植独自扛口粮）；不取消一直种；取消即停
const r2 = await g.eval(`(() => {
  const H = window.__k2, t = window.__test;
  const s = H.seed(20);
  const farm = H.occupy(s, 1, 1, "farm");
  s.selectedCellId = farm.id;
  const sv = H.pickSurvivor(s);
  t.game.plantMenu();
  const round0 = sv.task && sv.task.round;
  for (let i = 0; i < 3; i++) t.game.nextDay();          // 第 1 轮完成
  const m1 = H.logs(4).find(m => m.includes("轮种植"));
  const round1 = sv.task && sv.task.round;
  for (let i = 0; i < 3; i++) t.game.nextDay();          // 第 2 轮完成
  const m2 = H.logs(4).find(m => m.includes("轮种植"));
  const round2 = sv.task && sv.task.round;
  t.game.cancelPlant(farm.id);
  const afterCancel = sv.task;
  const plantCountBefore = s.log.filter(e => /轮种植/.test(e.msg)).length;
  for (let i = 0; i < 4; i++) t.game.nextDay();
  const plantCountAfter = s.log.filter(e => /轮种植/.test(e.msg)).length;
  return { round0, round1, round2, m1, m2, afterCancel: afterCancel === null, newPlantLogs: plantCountAfter - plantCountBefore };
})()`);
check("② 种植首轮 = 第 1 轮，收 12 食物", r2.round0 === 1 && /第 1 轮种植，收获 12 食物/.test(r2.m1 || ""), r2.m1);
check("② 自动续轮：第 2 轮收 10 食物、task 保留", r2.round1 === 2 && /第 2 轮种植，收获 10 食物（自动续轮）/.test(r2.m2 || ""), r2.m2);
check("② 取消种植后 task 清空且不再产粮", r2.afterCancel === true && r2.newPlantLogs === 0, `取消后新种植日志=${r2.newPlantLogs}`);

// ③ 商人建材每批 ≤8 件
const r3 = await g.eval(`(() => {
  const H = window.__k2, t = window.__test;
  const s = H.seed(500);
  const cell = H.cell(s, 1, 1);
  s.merchant = { cellId: cell.id, day: s.day, stock: [], traderId: null, matBought: 0, eqSold: 0 };
  s.mat = 0;
  H.pickSurvivor(s);
  for (let i = 0; i < 4; i++) t.game.buyMerchantMat();
  const after4 = { mat: s.mat, food: s.food, bought: s.merchant.matBought };
  t.game.buyMerchantMat();
  const after5 = { mat: s.mat, food: s.food, bought: s.merchant.matBought };
  return { after4, after5, log: H.logs(2) };
})()`);
check("③ 建材买满 8 件后禁用（第 5 次不成交）",
  r3.after4.bought === 8 && r3.after4.mat === 8 && r3.after5.mat === 8 && r3.after5.food === r3.after4.food,
  JSON.stringify(r3));

// ④ 商人装备收购每批 ≤3 件
const r4 = await g.eval(`(() => {
  const H = window.__k2, t = window.__test;
  const s = H.seed(30);
  const cell = H.cell(s, 1, 1);
  s.merchant = { cellId: cell.id, day: s.day, stock: [], traderId: null, matBought: 0, eqSold: 0 };
  s.inventory = [1,2,3,4,5].map(i => ({ id: "eq_test_" + i, type: "other", rarity: "common", stats: { scout: 1 }, equippedBy: null, name: "测试装备" + i }));
  H.pickSurvivor(s);
  for (let i = 0; i < 3; i++) t.game.sellMerchantItem("eq_test_" + (i + 1));
  const after3 = { sold: s.merchant.eqSold, inv: s.inventory.length, food: s.food };
  t.game.sellMerchantItem("eq_test_4");
  const after4 = { sold: s.merchant.eqSold, inv: s.inventory.length, food: s.food };
  return { after3, after4, log: H.logs(2) };
})()`);
check("④ 装备收购满 3 件后禁用（第 4 件不成交）",
  r4.after3.sold === 3 && r4.after3.inv === 2 && r4.after4.inv === 2 && r4.after4.food === r4.after3.food,
  JSON.stringify(r4));

// ⑤ 紧急配给：食物减半、心情 −3/天、5 天自动关、冷却 15 天、心情 <20 不能开
const r5 = await g.eval(`(() => {
  const H = window.__k2, t = window.__test;
  // 同一个存档里连跑两天：第 1 天不配给当基线，第 2 天开配给，避免重开新局时特性随机导致误判
  const s = H.seed(40);
  H.pickSurvivor(s);
  const f0 = s.food, m0 = s.morale;
  t.game.nextDay();
  const baseNeed = f0 - s.food;
  const baseMoraleDelta = +(s.morale - m0).toFixed(2);

  t.game.toggleRation();
  const on = { active: s.ration.active, days: s.ration.daysLeft };
  const f1 = s.food, m1 = s.morale;
  t.game.nextDay();
  const rationNeed = f1 - s.food;
  const rationMoraleDelta = +(s.morale - m1).toFixed(2);
  const afterOne = { days: s.ration.daysLeft, active: s.ration.active };

  // 再跑 4 天 → 满 5 天自动关 + 冷却
  for (let i = 0; i < 4; i++) t.game.nextDay();
  const ended = { active: s.ration.active, days: s.ration.daysLeft, cd: s.ration.cooldownUntil, day: s.day };
  // 冷却期内再开 → 拒绝
  t.game.toggleRation();
  const reopenBlocked = s.ration.active === false;
  // 心情 < 20 也不能开
  s.ration.cooldownUntil = 0; s.morale = 10;
  t.game.toggleRation();
  const lowMoraleBlocked = s.ration.active === false;
  return { baseNeed, rationNeed, baseMoraleDelta, rationMoraleDelta, on, afterOne, ended, reopenBlocked, lowMoraleBlocked };
})()`);
check("⑤ 配给期间食物消耗减半", r5.baseNeed > 0 && r5.rationNeed === Math.ceil(r5.baseNeed * 0.5),
  `正常 ${r5.baseNeed}/天 → 配给 ${r5.rationNeed}/天`);
check("⑤ 配给每天多掉 3 心情", Math.abs((r5.baseMoraleDelta - r5.rationMoraleDelta) - 3) < 0.01,
  `不配给 ${r5.baseMoraleDelta}/天 → 配给 ${r5.rationMoraleDelta}/天`);
check("⑤ 开配给即 5 天，走满自动关闭", r5.on.days === 5 && r5.ended.active === false && r5.ended.days <= 0,
  JSON.stringify(r5.ended));
check("⑤ 冷却 15 天且冷却内不能再开（心情 <20 也开不了）",
  r5.ended.cd === r5.ended.day + 15 && r5.reopenBlocked && r5.lowMoraleBlocked,
  `冷却至第 ${r5.ended.cd} 天（当前 ${r5.ended.day}）`);

// ⑥ 借粮：首次断粮只问一次；借 30；到期分 3 期扣 5/15/30（v1.3.2 改，扣到 0 顺延）；逾期心情 −3/天
const r6 = await g.eval(`(() => {
  const H = window.__k2, t = window.__test;
  // 借
  let s = H.seed(2);
  s.survivors.forEach(x => { x.traits = []; }); // 去掉随机「贪食」特性，稳定日耗（否则借粮分期测试会因随机 traits 抖动）
  H.pickSurvivor(s);
  t.game.nextDay();                       // 食物变负 → 弹借粮
  const asked = s.loan.asked;
  const modal = (() => { const h = document.querySelector("#modal .modal-head h3"); return h ? h.innerText.trim() : ""; })();
  const foodBefore = s.food;
  t.game.acceptLoan();
  const afterLoan = { taken: s.loan.taken, due: s.loan.dueDay, day: s.day, food: s.food };
  const dueAt = s.loan.dueDay;
  const daysToRepay = dueAt - s.day;
  for (let i = 0; i < daysToRepay; i++) t.game.nextDay();
  const due1 = { repaid: s.loan.repaid, settled: s.loan.settled, food: s.food };
  // v1.4：清图测试态仓库更多 → 食物上限 85；只补到 20，保证第 2 期能还（15）、第 3 期（30）扣到 0 顺延
  s.food = 20;
  t.game.nextDay();
  const due2 = { repaid: s.loan.repaid, food: s.food };
  s.food = 0;
  t.game.nextDay();
  const due3 = { repaid: s.loan.repaid, food: s.food, settled: s.loan.settled };
  const settled = { settled: s.loan.settled, food: s.food, overdue: s.loan.overdue, day: s.day };
  const mBefore = s.morale;
  t.game.nextDay();                       // 无粮：只掉逾期心情，欠款扣不动
  const mAfter = s.morale;
  // v1.3.2：补粮后应继续扣（上限太小，补满后逐日扣，最多两天扣清剩余欠款）
  s.food = 999; t.game.nextDay();
  s.food = 999; t.game.nextDay();
  const afterFeed = { repaid: s.loan.repaid, settled: s.loan.settled };

  // 不借：也只问一次
  s = H.seed(2);
  H.pickSurvivor(s);
  t.game.nextDay();
  t.game.declineLoan();
  const declined = { asked: s.loan.asked, taken: s.loan.taken };
  const foodAfterDecline = s.food;
  for (let i = 0; i < 6; i++) t.game.nextDay();
  return { asked, modal, foodBefore, afterLoan, settled, mBefore, mAfter, declined, foodAfterDecline, foodEnd: s.food, due1, due2, due3, afterFeed };
})()`);
check("⑥ 首次断粮弹「借粮」弹窗（每档只问一次）",
  r6.asked === true && /借粮/.test(r6.modal), `弹窗=${r6.modal}`);
check("⑥ 借到 30 食物、5 天后到期",
  r6.afterLoan.taken === true && r6.afterLoan.due === r6.afterLoan.day + 5 &&
  r6.afterLoan.food === Math.min(40, r6.foodBefore + 30), `到期第 ${r6.afterLoan.due} 天、食物 ${r6.afterLoan.food}`);
check("⑥ 到期开始分期：第 1 期扣 ≤5、未还清不 settled",
  r6.due1.repaid > 0 && r6.due1.repaid <= 5 && r6.due1.settled === false,
  `已还 ${r6.due1.repaid}/50，食物 ${r6.due1.food}`);
check("⑥ 无粮时扣到 0 顺延、逾期心情 −3",
  r6.settled.overdue === true && r6.mAfter < r6.mBefore,
  `逾期=${r6.settled.overdue} 心情 ${r6.mBefore}→${r6.mAfter}`);
check("⑥ 补粮后继续扣、还清即 settled",
  r6.afterFeed.settled === true && r6.afterFeed.repaid === 50,
  JSON.stringify({ d1: r6.due1, d2: r6.due2, d3: r6.due3, af: r6.afterFeed }));
check("⑥ 拒绝借粮后不再追问、不扣款", r6.declined.asked === true && r6.declined.taken === false, JSON.stringify(r6.declined));

// ⑦ 状态栏 pill：配给剩余天数 / 借粮剩余天数
const r7 = await g.eval(`(() => {
  const H = window.__k2, t = window.__test;
  const s = H.seed(60);
  H.pickSurvivor(s);
  t.game.toggleRation();
  s.loan.taken = true; s.loan.settled = false; s.loan.dueDay = s.day + 3;
  t.renderAll();
  const txt = document.getElementById("status-bar").innerText.replace(/\\s+/g, " ");
  const btn = document.getElementById("ration-btn");
  return { txt, btn: btn ? btn.textContent : "(无配给按钮)" };
})()`);
check("⑦ 状态栏显示「配给 N 天」与「借粮 N 天」",
  /配给 5 天/.test(r7.txt) && /借粮 3 天/.test(r7.txt), r7.txt);
check("⑦ 右栏有「配给」按钮并显示状态", /配给/.test(r7.btn), r7.btn);

const ok = summary("刀 2 经济与容量");
process.exitCode = ok ? 0 : 1;
await g.close();
