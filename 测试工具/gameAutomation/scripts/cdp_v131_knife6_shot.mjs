// 刀 6 证据截图：攻城路线虚线箭头 + 目标脉冲
import { openGame, sleep } from "./lib/cdpHarness.mjs";
import fs from "node:fs";
const OUT = process.env.OUT_DIR || "D:\\Work\\重建僵尸大陆\\v1.3.1";
const g = await openGame({ query: "?test=1" });
try {
  await g.cdp.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await g.eval(`(() => {
    const t = window.__test; t.closeModal();
    const s = t.state(); s.day = 32; s.morale = 60; s.tech.tower = 5;
    const at = (x, y) => s.map.find(c => c.x === x && c.y === y);
    const target = at(4, 4);
    s.siege.activeGroups = [
      { cellId: at(0, 0).id, power: 9, moveEvery: 1, moveTimer: 0, targetCellId: target.id },
      { cellId: at(8, 2).id, power: 7, moveEvery: 1, moveTimer: 0, targetCellId: at(3, 4).id }
    ];
    s.mechanicSiegePathShown = true;
    s.selectedCellId = null;
    t.renderAll();
    return true;
  })()`);
  await sleep(500);
  const r = await g.cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(`${OUT}\\shot_knife6_route.png`, Buffer.from(r.data, "base64"));
  console.log(`${OUT}\\shot_knife6_route.png`);
} finally { await g.close(); }
