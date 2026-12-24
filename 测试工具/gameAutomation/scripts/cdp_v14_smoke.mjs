import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8021, debugPort: 9361, query: "?test=1&seed=12345" });
const { check, summary } = createChecker();
try {
  await game.clickStart();
  await sleep(300);
  const info = await game.eval(`(() => {
    const s = window.__test.state();
    const core = s.map.filter(c => c.x >= 1 && c.x <= 9 && c.y >= 1 && c.y <= 9);
    const forest = s.map.filter(c => c.type === "forest");
    const coreForest = forest.filter(c => c.x >= 1 && c.x <= 9 && c.y >= 1 && c.y <= 9);
    const hq = s.map.find(c => c.isPoliceHQ);
    const base = s.map.filter(c => c.isBase);
    return {
      len: s.map.length,
      coreForest: coreForest.length,
      ringForest: forest.length - coreForest.length,
      coreExplorable: core.length - coreForest.length,
      hq: hq ? { x: hq.x, y: hq.y, type: hq.type, zombie: hq.zombie } : null,
      base: base.map(b => [b.x, b.y, b.building, b.type]),
      foodCap: window.__test.foodCap(),
      conquered: window.__test.conquerableCount ? window.__test.conquerableCount() : -1,
      controlled: window.__test.controlledCount ? window.__test.controlledCount() : -1,
      hasClaim: typeof window.__test.game.claim,
      ver: document.title,
    };
  })()`);
  console.log(JSON.stringify(info, null, 2));
  check("地图 11x11 (121格)", info.len === 121, `len=${info.len}`);
  check("核心删格 6~21", info.coreForest >= 6 && info.coreForest <= 21, `coreForest=${info.coreForest}`);
  check("外圈树林 40", info.ringForest === 40, `ringForest=${info.ringForest}`);
  const baseSet = info.base.map(b => `${b[0]},${b[1]}`).sort().join("|");
  check("基地在中心 (4/5/6,5)", baseSet === "4,5|5,5|6,5", JSON.stringify(info.base));
  check("HQ 可探索非森林", info.hq && info.hq.type !== "forest", JSON.stringify(info.hq));
  check("初始控制 3 格", info.controlled === 3, `controlled=${info.controlled}`);
  check("可占领 N = 核心可探索 - 1(HQ)", info.conquered === info.coreExplorable - 1, `N=${info.conquered} coreExplorable=${info.coreExplorable}`);
  check("食物上限 25+12", info.foodCap === 37, `foodCap=${info.foodCap}`);
  check("无 claim 方法", info.hasClaim === "undefined", `claim=${info.hasClaim}`);
  check("标题 v1.4", info.ver.includes("v1.4"), info.ver);
  if (!summary("v1.4 冒烟")) process.exitCode = 1;
} finally { await game.close(); }
