// v1.3.2 新内容验收：池塘钓鱼 / 树林伐木 / 超市交易 / 科研手册
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const g = await openGame();
const { check, summary } = createChecker();
try {
  await g.clickStart();
  const r = await g.eval(`(() => {
    const t = window.__test, s = t.state();
    s.siege.nextIn = 999; s.eventNextIn = 999; s.day = 1;
    s.food = 40; s.mat = 10;
    const cells = s.map.filter(c => c.isBase);
    const pond = cells[0]; pond.type = "occupied"; pond.building = "pond"; pond.pendingRenovation = false; pond.cleared = true; pond.scouted = true;
    const forest = cells[1]; forest.type = "occupied"; forest.building = "forest"; forest.pendingRenovation = false; forest.cleared = true; forest.scouted = true;
    const market = cells[2]; market.type = "occupied"; market.building = "supermarket"; market.pendingRenovation = false; market.cleared = true; market.scouted = true;
    const sv = s.survivors.filter(x => x.status === "ok");

    s.selectedSurvivorId = sv[0].id; s.selectedCellId = pond.id;
    t.game.fishMenu();
    const fishTask = !!(sv[0].task && sv[0].task.type === "fish");
    t.game.nextDay(); t.game.nextDay();
    const fishLog = s.log.slice(0, 10).map(x => x.msg).join(" ");

    s.selectedSurvivorId = sv[1].id; s.selectedCellId = forest.id;
    t.game.logMenu();
    const logTask = !!(sv[1].task && sv[1].task.type === "log");
    t.game.nextDay(); t.game.nextDay();
    const logLog = s.log.slice(0, 10).map(x => x.msg).join(" ");

    s.selectedSurvivorId = sv[2].id; s.selectedCellId = market.id; s.food = 100;
    t.game.openSupermarket();
    const marketText = document.querySelector("#modal") ? document.querySelector("#modal").innerText : "";
    const invBefore = s.inventory.length;
    const foodBefore = s.food;
    t.game.buySupermarket(market.id, 0);
    const bought = s.inventory.length > invBefore && s.food < foodBefore;

    const doneBefore = Object.keys(s.tech.done).length;
    s.manuals = 1;
    t.game.useManual();
    const manualOk = s.manuals === 0 && Object.keys(s.tech.done).length === doneBefore + 1;

    return { fishTask, fishLog: /钓鱼收获/.test(fishLog), logTask, logLog: /伐木获得/.test(logLog),
             marketText: /超市交易/.test(marketText), bought, manualOk };
  })()`);

  check("池塘钓鱼 2 天得食物", r.fishTask && r.fishLog, JSON.stringify(r));
  check("树林伐木 2 天得建材", r.logTask && r.logLog, JSON.stringify(r));
  check("超市可交易、买入进背包", r.marketText && r.bought, JSON.stringify(r));
  check("科研手册可解锁 lv1 基础科技", r.manualOk, JSON.stringify(r));

  const ok = summary("v1.3.2 新内容");
  process.exitCode = ok ? 0 : 1;
} finally {
  await g.close();
}
