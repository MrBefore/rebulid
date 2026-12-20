// 刀 3 证据截图：1366×768 一屏 + 日志折叠/展开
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
    s.day = 24; s.food = 34; s.morale = 62; s.mat = 18; s.tech.tower = 5;
    s.log = [
      {day:24,msg:"(3,4)防御成功，击退攻城僵尸（建筑 4 + 驻扎者 9 + 科技 5 = 18 ≥ 僵尸 16）。",type:"good"},
      {day:24,msg:"第4波攻城来袭！3 只僵尸从地图边缘出现（单只战力 16，目标：农田(2,3)、仓库(3,4)）。",type:"bad"},
      {day:23,msg:"勘探员·阿岩 完成第 2 轮种植，收获 6 食物（自动续轮）。",type:"good"},
      {day:23,msg:"紧急配给中：今日口粮 2（减半），心情 −3，剩余 2 天。",type:"warn"},
      {day:22,msg:"流浪商人来到 (3,5) 附近，今天可以交易。",type:"good"},
      {day:22,msg:"(4,4)被攻破！住宿区变残骸（建筑 3 + 驻扎者 0 + 科技 5 = 8 < 僵尸 12）。",type:"bad"},
      {day:21,msg:"建筑工·木匠陈 完成翻新住宿区。",type:"good"},
      {day:20,msg:"很久以前：食物耗尽，两名幸存者受伤。",type:"bad"}
    ];
    t.game.setLogTab("all");
    t.renderAll();
    return true;
  })()`);
  await sleep(400);
  await shot("shot_knife3_1366_folded.png");

  await g.eval(`(() => { const b = document.querySelector("#log .log-more"); if (b) b.click(); return true; })()`);
  await sleep(300);
  await shot("shot_knife3_1366_expanded.png");
} finally {
  await g.close();
}
