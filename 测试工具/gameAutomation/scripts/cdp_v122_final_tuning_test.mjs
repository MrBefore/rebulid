// v1.2.2 最终版 · 两处数值调整验证：近区战力离散档位（1/2/3，均值≈2）、武装侦察食物 4~6/5~7
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.2";
const GAME_FILE = process.env.GAME_FILE || "game_v1.2.2-final.html";
const START = `(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`;

const game = await openGame({ dir: GAME_DIR, file: GAME_FILE, servePort: 8037, debugPort: 9367 });
const { check, summary } = createChecker();

try {
  // ---------- 近区战力：多张图采样 ----------
  const MAPS = 20;
  const all = [];
  const perMap = [];
  for (let i = 0; i < MAPS; i++) {
    if (i > 0) await game.reload(1300);
    await game.eval(START);
    await sleep(120);
    const r = await game.eval(`(() => {
      const st = window.__test.state(), T = window.__test;
      st.day = 1;
      const near = st.map.filter(c => c.type === "zombie" && !c.isPoliceHQ && c.zone === "near");
      return near.map(c => ({ p: Math.max(1, Math.round(T.cellPower(c))), mul: c.zombieMul }));
    })()`);
    perMap.push(r.map(x => x.p));
    all.push(...r.map(x => x.p));
  }
  const avg = all.reduce((a, b) => a + b, 0) / all.length;
  const uniq = [...new Set(all)].sort((a, b) => a - b);
  check("近区战力只出现 1/2/3", uniq.every(v => v >= 1 && v <= 3), `样本 ${all.length}，取值 ${uniq.join("/")}`);
  check("近区战力均值 ≈ 2（1.8–2.2；20 张图 120 格，σ≈0.07）", avg >= 1.8 && avg <= 2.2, `均值 ${avg.toFixed(2)}`);
    const variety = perMap.filter(arr => new Set(arr).size >= 2).length;
  check("绝大多数图近区有 2 档以上（≥18/20；单图全同的概率约 0.5%）", variety >= MAPS - 2,
    `${variety}/${MAPS}：` + perMap.map(a => [...new Set(a)].sort().join("")).join(" | "));

  // ---------- 武装侦察食物：单人 4~6、双人 5~7 ----------
  await game.reload(1300);
  await game.eval(START);
  await sleep(150);
  const food = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    st.day = 1; st.morale = 70; st.food = 0; st.foodCapBase = 500;
    st.stats.scout = 1; // 关掉首枪必中，避免弹窗
    const cell = st.map.find(c => c.type === "zombie" && !c.isPoliceHQ && c.zone === "near");
    const nb = [[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy]) => [cell.x+dx, cell.y+dy])
      .filter(([x,y]) => x >= 0 && x < 9 && y >= 0 && y < 9).map(([x,y]) => st.map[y*9+x])[0];
    if (nb) nb.scouted = true;
    const s1 = st.survivors[0];
    const s2 = st.survivors[1];
    function attempts(team, n) {
      const gains = []; let tries = 0;
      while (gains.length < n && tries < n * 4) {
        tries++;
        cell.scouted = false; cell.cleared = false; cell.type = "zombie";
        cell.zombie = 5; cell.zombieDebuff = 0;
        st.food = 0;
        st.selectedCellId = cell.id;
        st.selectedSurvivorIds = team.map(x => x.id);
        st.selectedSurvivorId = team[0].id;
        team.forEach(x => { x.actedToday = false; x.hp = x.hpMax; x.status = "ok"; });
        g.scout();
        if (cell.scouted) gains.push(st.food);
        team.forEach(x => { x.actedToday = false; });
      }
      return { gains, tries };
    }
    const one = attempts([s1], 120);
    const two = attempts([s1, s2], 80);
    const dist = (arr) => { const m = {}; arr.forEach(v => m[v] = (m[v] || 0) + 1); return m; };
    return { one, two, distOne: dist(one.gains), distTwo: dist(two.gains) };
  })()`);
  const oneVals = Object.keys(food.distOne).map(Number).sort((a, b) => a - b);
  const twoVals = Object.keys(food.distTwo).map(Number).sort((a, b) => a - b);
  check("单人武装侦察带回食物 4~6", oneVals.length > 0 && oneVals[0] >= 4 && oneVals[oneVals.length - 1] <= 6,
    `取值 ${oneVals.join("/")}，分布 ${JSON.stringify(food.distOne)}`);
  check("双人武装侦察带回食物 5~7", twoVals.length > 0 && twoVals[0] >= 5 && twoVals[twoVals.length - 1] <= 7,
    `取值 ${twoVals.join("/")}，分布 ${JSON.stringify(food.distTwo)}`);

  if (!summary("v1.2.2 最终版 数值调整验证")) process.exitCode = 1;
} finally {
  await sleep(100);
  await game.close();
}
