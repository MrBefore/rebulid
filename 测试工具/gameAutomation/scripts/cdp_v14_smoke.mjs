import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8021, debugPort: 9361, query: "?test=1&seed=12345" });
const { check, summary } = createChecker();
try {
  await game.clickStart();
  await sleep(300);
  const info = await game.eval(`(() => {
    const s = window.__test.state();
    const inCore = (c) => c.x >= 1 && c.x <= 9 && c.y >= 1 && c.y <= 9;
    const core = s.map.filter(inCore);
    const forest = s.map.filter(c => c.type === "forest");
    const ruins = s.map.filter(c => c.type === "ruins");
    const coreRuins = ruins.filter(inCore);
    const hq = s.map.find(c => c.isPoliceHQ);
    const base = s.map.filter(c => c.isBase);
    return {
      len: s.map.length,
      coreRuins: coreRuins.length,
      ringForest: forest.filter(c => !inCore(c)).length,
      forestInCore: forest.filter(inCore).length,
      ruinsOutside: ruins.filter(c => !inCore(c)).length,
      coreExplorable: core.length - coreRuins.length,
      hq: hq ? { x: hq.x, y: hq.y, type: hq.type, zombie: hq.zombie } : null,
      base: base.map(b => [b.x, b.y, b.building, b.type]),
      foodCap: window.__test.foodCap(),
      conquered: window.__test.conquerableCount ? window.__test.conquerableCount() : -1,
      controlled: window.__test.controlledCount ? window.__test.controlledCount() : -1,
      hasClaim: typeof window.__test.game.claim,
      ver: document.title,
      ruinExplorable: ruins.length ? window.__test.isExplorable(ruins[0]) : null,
    };
  })()`);
  console.log(JSON.stringify(info, null, 2));
  check("地图 11x11 (121格)", info.len === 121, `len=${info.len}`);
  check("核心删格变废墟 6~21", info.coreRuins >= 6 && info.coreRuins <= 21, `coreRuins=${info.coreRuins}`);
  check("核心内没有树林、废墟只出现在核心", info.forestInCore === 0 && info.ruinsOutside === 0, JSON.stringify({ forestInCore: info.forestInCore, ruinsOutside: info.ruinsOutside }));
  check("外圈树林 40", info.ringForest === 40, `ringForest=${info.ringForest}`);
  const baseSet = info.base.map(b => `${b[0]},${b[1]}`).sort().join("|");
  check("基地在中心 (4/5/6,5)", baseSet === "4,5|5,5|6,5", JSON.stringify(info.base));
  check("HQ 可探索非树林/废墟", info.hq && info.hq.type !== "forest" && info.hq.type !== "ruins", JSON.stringify(info.hq));
  check("初始控制 3 格", info.controlled === 3, `controlled=${info.controlled}`);
  check("可占领 N = 核心可探索 - 1(HQ)", info.conquered === info.coreExplorable - 1, `N=${info.conquered} coreExplorable=${info.coreExplorable}`);
  check("废墟不可探索（不计入可占领）", info.ruinExplorable === false, String(info.ruinExplorable));
  check("食物上限 25+12", info.foodCap === 37, `foodCap=${info.foodCap}`);
  check("无 claim 方法", info.hasClaim === "undefined", `claim=${info.hasClaim}`);
  check("标题 v1.4", info.ver.includes("v1.4"), info.ver);

  // 树林/废墟可见性：默认不直接展示；相邻格已侦察/已控制后才显示（中等亮度）；废墟可搜刮建材、树林可伐木
  const fv = await game.eval(`(() => {
    const T = window.__test, s = T.state();
    T.renderAll();
    const forests = s.map.filter(c => c.type === "forest");
    const ruins = s.map.filter(c => c.type === "ruins");
    const revealedF = forests.filter(c => T.visibilityOf(c) === "forest");
    const hiddenF = forests.filter(c => T.visibilityOf(c) === "hidden");
    const ruinsRevealed = ruins.filter(c => T.visibilityOf(c) === "ruins");
    const hiddenR = ruins.filter(c => T.visibilityOf(c) === "hidden");
    const adj = (f) => s.map.some(n => Math.max(Math.abs(n.x - f.x), Math.abs(n.y - f.y)) === 1 && (n.type === "occupied" || n.scouted));
    const adjOk = revealedF.every(adj) && ruinsRevealed.every(adj);
    const domF = document.querySelectorAll("#map .cell.forest").length;
    const domR = document.querySelectorAll("#map .cell.ruins").length;
    // 选一个隐藏树林，把相邻非阻挡格标为已侦察 → 应显露
    let revealF = null;
    const f = hiddenF.find(x => s.map.some(n => Math.max(Math.abs(n.x - x.x), Math.abs(n.y - x.y)) === 1 && n.type !== "forest"));
    if (f) {
      const nb = s.map.find(n => Math.max(Math.abs(n.x - f.x), Math.abs(n.y - f.y)) === 1 && n.type !== "forest");
      const before = T.visibilityOf(f); nb.scouted = true;
      T.renderAll();
      const elF = document.querySelector('#map .cell[data-cid="' + f.id + '"]');
      revealF = { before, after: T.visibilityOf(f), cls: elF ? elF.className : "", bg: elF ? getComputedStyle(elF).backgroundColor : null };
    }
    // 隐藏废墟：相邻格侦察后显示（并给个背景色）
    let revealR = null;
    const r = hiddenR.find(x => s.map.some(n => Math.max(Math.abs(n.x - x.x), Math.abs(n.y - x.y)) === 1 && n.type !== "ruins"));
    if (r) {
      const nb = s.map.find(n => Math.max(Math.abs(n.x - r.x), Math.abs(n.y - r.y)) === 1 && n.type !== "ruins");
      const before = T.visibilityOf(r); nb.scouted = true;
      T.renderAll();
      const el = document.querySelector('#map .cell[data-cid="' + r.id + '"]');
      revealR = { before, after: T.visibilityOf(r), cls: el ? el.className : "", bg: el ? getComputedStyle(el).backgroundColor : null };
    }
    const bgF = revealedF.length ? getComputedStyle(document.querySelector("#map .cell.forest")).backgroundColor : null;
    return { totalF: forests.length, revealedF: revealedF.length, hiddenF: hiddenF.length,
      totalR: ruins.length, revealedR: ruinsRevealed.length, hiddenR: hiddenR.length,
      adjOk, domF, domR, revealF, revealR, bgF };
  })()`);
  console.log("forest/ruins visibility:", JSON.stringify(fv));
  check("树林/废墟默认不直接展示（隐藏）", fv.hiddenF === fv.totalF && fv.revealF !== null && fv.revealF.before === "hidden", JSON.stringify(fv));
  check("已显示的树林/废墟都相邻已侦察/已控制格", fv.adjOk === true, JSON.stringify(fv));
  check("隐藏的树林/废墟不渲染为可见格", fv.domF === fv.revealedF && fv.domR === fv.revealedR, JSON.stringify(fv));
  check("侦察相邻格后隐藏树林才显示", !!fv.revealF && fv.revealF.after === "forest", JSON.stringify(fv.revealF));
  check("侦察相邻格后隐藏废墟才显示", !!fv.revealR && fv.revealR.before === "hidden" && fv.revealR.after === "ruins" && /ruins/.test(fv.revealR.cls), JSON.stringify(fv.revealR));
  check("树林出现后为中等亮度（非清晰格配色）", !!fv.revealF && /forest/.test(fv.revealF.cls) && fv.revealF.bg === "rgb(31, 42, 28)", JSON.stringify(fv.revealF));
  check("废墟为中灰亮度（区别于树林/清晰格）", fv.revealR && fv.revealR.bg === "rgb(42, 38, 34)", String(fv.revealR && fv.revealR.bg));
  if (!summary("v1.4 冒烟")) process.exitCode = 1;
} finally { await game.close(); }
