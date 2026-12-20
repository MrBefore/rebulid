// 刀 2 证据截图：配给/借粮 pill + 自动续轮农田 + 商人每批上限
import { openGame, sleep } from "./lib/cdpHarness.mjs";
import fs from "node:fs";

const OUT = process.env.OUT_DIR || "D:\\Work\\重建僵尸大陆\\v1.3.1";
const g = await openGame();
try {
  const shot = async (name) => {
    const r = await g.cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(`${OUT}\\${name}`, Buffer.from(r.data, "base64"));
    console.log(`${OUT}\\${name}`);
  };
  await g.eval(`(() => {
    const t = window.__test; t.closeModal();
    const s = t.state();
    s.day = 40; s.food = 26; s.morale = 62;
    const cell = (x, y) => s.map.find(c => c.x === x && c.y === y);
    const setCell = (x, y, building) => {
      const c = cell(x, y);
      c.type = "occupied"; c.building = building; c.pendingRenovation = false;
      c.cleared = true; c.zombie = 0; c.explored = true; c.scouted = true; c.buildProject = null;
      return c;
    };
    const farm = setCell(2, 3, "farm");
    const sv = s.survivors[0];
    sv.task = { type: "plant", cellId: farm.id, daysLeft: 2, totalDays: 3, round: 3 };
    sv.assignedCell = farm.id;
    // 配给进行中 + 借粮倒计时
    s.ration = { active: true, daysLeft: 3, cooldownUntil: 0 };
    s.loan = { asked: true, taken: true, dueDay: 42, settled: false, overdue: false };
    t.renderAll();
    return true;
  })()`);
  await sleep(400);
  await shot("shot_knife2_main.png");

  // 商人面板：每批上限提示
  await g.eval(`(() => {
    const t = window.__test, s = t.state();
    const cell = s.map.find(c => c.isBase);
    s.merchant = { cellId: cell.id, day: s.day, stock: [], traderId: null, matBought: 6, eqSold: 2 };
    s.inventory = [{ id: "eq_demo", type: "other", rarity: "common", stats: { scout: 1 }, equippedBy: null, name: "生锈的望远镜" }];
    s.selectedCellId = cell.id;
    s.selectedSurvivorId = s.survivors[1].id;
    t.game.openMerchant();
    return true;
  })()`);
  await sleep(400);
  await shot("shot_knife2_merchant.png");
} finally {
  await g.close();
}
