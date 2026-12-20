// v1.2.1 搜刮上限与 cleared Bug 自检（使用共享底座）
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

async function main() {
  const game = await openGame({ servePort: 8001, debugPort: 9333 });
  const { check, summary } = createChecker();
  try {
    await game.clickStart();
    await sleep(300);

    const status = await game.eval(`document.getElementById('status-bar').innerText`);
    check("状态栏显示药品", /药品\s*0\s*\/\s*5/.test(status), status.replace(/\n/g, " | ").slice(0, 120));
    check("状态栏显示子弹", /子弹\s*0\s*\/\s*5/.test(status));

    const r1 = await game.eval(`(() => {
      const st = window.__test.state();
      const cell = st.map.find(c => c.type === 'zombie' && c.lootFood > 0 && Math.abs(c.x - 4) <= 1 && Math.abs(c.y - 4) <= 1);
      if (!cell) return { error: 'no cell' };
      cell.scouted = true;
      cell.lootFood = 3;
      cell.searchCount = 0;
      const s = st.survivors.find(x => x.status !== 'dead' && x.hp >= x.hpMax * 0.1);
      st.selectedSurvivorId = s.id;
      st.selectedCellId = cell.id;
      const oldRandom = Math.random;
      Math.random = () => 0;
      try { game.scavenge(); } finally { Math.random = oldRandom; }
      return { cleared: cell.cleared, lootEmpty: !!cell.lootEmpty, lootFood: cell.lootFood, hasZombie: cell.zombie > 0 };
    })()`);
    check("搜空后未误置 cleared", r1 && r1.cleared === false, JSON.stringify(r1));
    check("搜空后标记 lootEmpty", r1 && r1.lootEmpty === true && r1.lootFood === 0);
    check("僵尸仍在（未清除）", r1 && r1.hasZombie === true);

    const ok = summary("v1.2.1 搜刮自检");
    if (!ok) process.exitCode = 1;
  } finally {
    await game.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
