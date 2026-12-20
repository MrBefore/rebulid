// 刀 5 P1 证据截图：开篇三幕（1/3）+ 新手台词气泡 + 结局尾声
import { openGame, sleep } from "./lib/cdpHarness.mjs";
import fs from "node:fs";

const OUT = process.env.OUT_DIR || "D:\\Work\\重建僵尸大陆\\v1.3.1";
const g = await openGame({ query: "" });
try {
  await g.cdp.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  const shot = async (name) => {
    const r = await g.cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(`${OUT}\\${name}`, Buffer.from(r.data, "base64"));
    console.log(`${OUT}\\${name}`);
  };
  await sleep(400);
  await shot("shot_knife5_act1.png");
  await g.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('继续')); b&&b.click(); return true; })()`);
  await sleep(200);
  await g.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('继续')); b&&b.click(); return true; })()`);
  await sleep(250);
  await shot("shot_knife5_act3.png");
  await g.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); b&&b.click(); return true; })()`);
  await sleep(500);
  await g.eval(`document.querySelector(".survivor-card").click()`);
  await sleep(300);
  await shot("shot_knife5_onboard.png");
} finally {
  await g.close();
}

// 结局尾声（测试模式直接触发）
const g2 = await openGame({ query: "?test=1" });
try {
  await g2.cdp.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await g2.eval(`(() => { const t = window.__test; t.closeModal(); const s = t.state(); s.day = 120; t.win("tech"); return true; })()`);
  await sleep(400);
  const r = await g2.cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(`${OUT}\\shot_knife5_ending.png`, Buffer.from(r.data, "base64"));
  console.log(`${OUT}\\shot_knife5_ending.png`);
} finally {
  await g2.close();
}
