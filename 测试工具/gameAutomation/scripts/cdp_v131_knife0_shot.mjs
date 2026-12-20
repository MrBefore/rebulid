// 刀 0 证据截图：开篇 + 点开始后的主界面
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
  await shot("shot_knife0_prologue.png");
  await g.clickStart();
  await sleep(900);
  await shot("shot_knife0_main.png");
} finally {
  await g.close();
}
