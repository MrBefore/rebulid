// v1.2.2 指引弹窗自检：开篇剧情与「剧情/指引」都包含新玩法
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const game = await openGame({ dir: "D:\\Work\\重建僵尸大陆\\v1.2.2", file: "game_v1.2.2.html", servePort: 8131, debugPort: 9431 });
const { check, summary } = createChecker();

try {
  const story = await game.eval(`document.documentElement.innerHTML`);
  check("开篇剧情含 v1.2.2 新玩法", /v1\.2\.2 新玩法/.test(story) && /流浪商人/.test(story) && /随机事件/.test(story), "");

  await game.clickStart();
  const guide = await game.eval(`(() => { window.game.openTutorial(); return document.getElementById('modal').innerText; })()`);
  check("剧情/指引含 v1.2.2 新玩法", /v1\.2\.2 新玩法/.test(guide) && /远程武器/.test(guide) && /流浪医生/.test(guide), guide.slice(-220));

  summary("v1.2.2 指引弹窗");
} finally {
  await game.close();
}
