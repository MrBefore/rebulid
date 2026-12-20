// 刀 1 冒烟：连跑 60 天（不驻扎、不操作，只补食物），看 JS 异常 / 攻城队列 / 残骸分布
import { openGame } from "./lib/cdpHarness.mjs";

const g = await openGame();
try {
  await g.eval(`window.__errs = []; window.addEventListener("error", e => window.__errs.push(String(e.message))); true`);
  await g.eval(`(() => { window.__test.closeModal(); return true; })()`);
  for (let d = 0; d < 60; d++) {
    await g.eval(`(() => { const s = window.__test.state(); s.food = 300; s.morale = 70; return window.__test.game.nextDay(); })()`);
  }
  const out = await g.eval(`(() => {
    const s = window.__test.state();
    return {
      errs: window.__errs,
      day: s.day,
      gameOver: s.gameOver && s.gameOver.title,
      wave: s.siege.wave,
      groups: s.siege.activeGroups.length,
      occupied: s.map.filter(c => c.type === "occupied").length,
      ruinCells: s.map.filter(c => c.type === "occupied" && c.pendingRenovation).map(c => c.building + "(" + c.x + "," + c.y + ")"),
      waveLogs: s.log.filter(e => /攻城来袭/.test(e.msg)).slice(0, 4).map(e => e.msg),
      lastSiegeLogs: s.log.filter(e => /防御成功|被攻破|撤退|守城成长/.test(e.msg)).slice(0, 6).map(e => e.msg),
      food: s.food, morale: s.morale, alive: s.survivors.filter(x => x.status !== "dead").length
    };
  })()`);
  console.log(JSON.stringify(out, null, 2));
} finally {
  await g.close();
}
