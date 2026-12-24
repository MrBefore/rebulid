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

  // 树林可见性：默认不直接展示；相邻格已侦察/已控制后才显示（中等亮度 forest 级）
  const fv = await game.eval(`(() => {
    const T = window.__test, s = T.state();
    T.renderAll();
    const forests = s.map.filter(c => c.type === "forest");
    const revealed = forests.filter(c => T.visibilityOf(c) === "forest");
    const hidden = forests.filter(c => T.visibilityOf(c) === "hidden");
    const adjOk = revealed.every(f => s.map.some(n => Math.max(Math.abs(n.x - f.x), Math.abs(n.y - f.y)) === 1 && (n.type === "occupied" || n.scouted)));
    const domForest = document.querySelectorAll("#map .cell.forest").length;
    // 选一个隐藏树林，把相邻格标为已侦察 → 应显露
    let reveal = null;
    const f = hidden.find(x => s.map.some(n => Math.max(Math.abs(n.x - x.x), Math.abs(n.y - x.y)) === 1 && n.type !== "forest"));
    if (f) {
      const nb = s.map.find(n => Math.max(Math.abs(n.x - f.x), Math.abs(n.y - f.y)) === 1 && n.type !== "forest");
      const before = T.visibilityOf(f);
      nb.scouted = true;
      reveal = { before, after: T.visibilityOf(f) };
    }
    const bg = revealed.length ? getComputedStyle(document.querySelector("#map .cell.forest")).backgroundColor : null;
    return { total: forests.length, revealed: revealed.length, hidden: hidden.length, adjOk, domForest, reveal, bg };
  })()`);
  console.log("forest visibility:", JSON.stringify(fv));
  check("树林默认不直接展示（部分隐藏）", fv.hidden > 0 && fv.revealed > 0, JSON.stringify(fv));
  check("已显示树林都相邻已侦察/已控制格", fv.adjOk === true, JSON.stringify(fv));
  check("隐藏树林不渲染为 forest 格", fv.domForest === fv.revealed, JSON.stringify(fv));
  check("侦察相邻格后隐藏树林才显示", !!fv.reveal && fv.reveal.before === "hidden" && fv.reveal.after === "forest", JSON.stringify(fv.reveal));
  check("树林为中等亮度（非清晰格配色）", fv.bg === "rgb(31, 42, 28)", String(fv.bg));
  if (!summary("v1.4 冒烟")) process.exitCode = 1;
} finally { await game.close(); }
