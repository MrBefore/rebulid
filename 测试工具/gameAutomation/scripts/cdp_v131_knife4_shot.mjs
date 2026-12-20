// 刀 4 证据截图：状态栏分组/日耗 + 幸存者卡分组与装备折叠 + 背包排序 + 建筑面板防御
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
  await g.cdp.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await g.eval(`(() => {
    const t = window.__test; t.closeModal();
    const s = t.state();
    s.day = 18; s.food = 3; s.morale = 64; s.mat = 14; s.med = 2; s.ammo = 3; s.tech.tower = 5;
    s.svSort = { key: "points", desc: true };
    const eq = (id, type, kind, rar, stats, name) => ({ id, type, weaponKind: kind, rarity: rar, stats, equippedBy: null, name });
    const s0 = s.survivors[0];
    s0.equipment = {
      weapon: Object.assign(eq("eq_a","weapon","melee","common",{attack:3},"生锈的开山刀"), { equippedBy: s0.id }),
      armor: Object.assign(eq("eq_b","armor",null,"high",{defense:3},"加固护甲"), { equippedBy: s0.id }),
      other: null
    };
    s.inventory = [
      eq("eq_x1","weapon","ranged","high",{attack:4},"猎枪"),
      eq("eq_x2","other",null,"common",{scout:1},"旧望远镜"),
      eq("eq_x3","armor",null,"common",{defense:2},"破棉甲"),
      eq("eq_x4","weapon","melee","high",{attack:5},"消防斧")
    ];
    const cell = (x, y) => s.map.find(c => c.x === x && c.y === y);
    const setCell = (x, y, building, pend) => {
      const c = cell(x, y);
      c.type = "occupied"; c.building = building; c.pendingRenovation = !!pend;
      c.cleared = true; c.zombie = 0; c.explored = true; c.scouted = true; c.buildProject = null;
      return c;
    };
    const farm = setCell(2, 3, "farm", false);
    setCell(6, 3, "lab", true);
    s.selectedCellId = farm.id;
    t.renderAll();
    return true;
  })()`);
  await sleep(400);
  await shot("shot_knife4_main.png");

  await g.eval(`(() => window.__test.game.openInventory())()`);
  await sleep(400);
  await g.eval(`(() => { const b=[...document.querySelectorAll('#modal .inv-sort button')].find(x=>x.innerText.includes('稀有度')); if(b) b.click(); return true; })()`);
  await sleep(400);
  await shot("shot_knife4_inventory.png");
} finally {
  await g.close();
}
