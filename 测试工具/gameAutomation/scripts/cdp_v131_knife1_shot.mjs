// 刀 1 证据截图：残骸格 + 驻守格防御 + 新攻城提示弹窗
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
    s.day = 40; s.food = 60; s.morale = 72; s.tech.tower = 15;
    const cell = (x, y) => s.map.find(c => c.x === x && c.y === y);
    const setCell = (x, y, building, pend) => {
      const c = cell(x, y);
      c.type = "occupied"; c.building = building; c.pendingRenovation = !!pend;
      c.cleared = true; c.zombie = 0; c.explored = true; c.scouted = true; c.buildProject = null;
      return c;
    };
    // 驻守农田（有驻扎者 → 高防御）
    const farm = setCell(2, 3, "farm", false);
    const sv = s.survivors[2];
    sv.defense = 28; sv.task = { type: "station", cellId: farm.id, daysLeft: 1, totalDays: 1 };
    sv.assignedCell = farm.id; sv.defx = 0;
    // 残骸研究所 + 残骸住宿区
    setCell(6, 3, "lab", true);
    setCell(3, 6, "housing", true);
    // 一座警局（有驻人）
    const pol = setCell(5, 6, "police", false);
    const sv2 = s.survivors[3];
    sv2.defense = 12; sv2.task = { type: "station", cellId: pol.id, daysLeft: 1, totalDays: 1 };
    sv2.assignedCell = pol.id;
    t.renderAll();
    return true;
  })()`);
  await sleep(400);
  await shot("shot_knife1_map.png");
  await g.eval(`window.showSiegeTutorial()`);
  await sleep(400);
  await shot("shot_knife1_tutorial.png");
} finally {
  await g.close();
}
