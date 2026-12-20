// 刀 5 P2 证据截图：事件卡模板 / M5 驻扎分类首触
import { openGame, sleep } from "./lib/cdpHarness.mjs";
import fs from "node:fs";
const OUT = process.env.OUT_DIR || "D:\\Work\\重建僵尸大陆\\v1.3.1";
const g = await openGame({ query: "?test=1" });
try {
  await g.cdp.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  const shot = async (n) => { const r = await g.cdp.send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${OUT}\\${n}`, Buffer.from(r.data, "base64")); console.log(`${OUT}\\${n}`); };
  await g.eval(`(() => {
    const t = window.__test; t.closeModal();
    const s = t.state(); s.day = 23;
    t.openEventCard("crisis", "第 23 天", "铁牛", "尸群从四边涌来，瞄准咱们的重点建筑。红线是它们的进攻路线，守住终点就是守住命。",
      '<div class="choices"><button class="primary">我记住了</button><button>看看谁最危险</button></div>');
    return true;
  })()`);
  await sleep(350);
  await shot("shot_knife5_eventcard.png");

  await g.eval(`(() => {
    const t = window.__test, s = t.state();
    t.closeModal();
    s.mechanicStationTypesShown = false;
    const cell = s.map.find(c => !c.isBase && !c.isPoliceHQ);
    cell.type = "occupied"; cell.building = "farm";
    t.maybeExplainStation(cell);
    return true;
  })()`);
  await sleep(350);
  await shot("shot_knife5_m5.png");
} finally { await g.close(); }
