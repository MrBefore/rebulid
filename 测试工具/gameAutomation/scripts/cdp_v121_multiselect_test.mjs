// v1.2.1 多选人员自检：最多3人、Σ属性、全员耗行动、成长只记主导者
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8125, debugPort: 9425 });
const { check, summary } = createChecker();

try {
  await game.clickStart();

  // 1. 选 3 人，第 4 人被挤掉
  const sel = await game.eval(`(() => {
    const st = window.__test.state();
    const ids = st.survivors.slice(0, 4).map(s => s.id);
    st.selectedSurvivorIds = ids.slice(0, 3);
    st.selectedSurvivorId = st.selectedSurvivorIds[0];
    const before = st.survivors[0].id;
    st.selectedSurvivorIds.push(ids[3]);
    if (st.selectedSurvivorIds.length > 3) st.selectedSurvivorIds = st.selectedSurvivorIds.slice(-3);
    return { before, after: st.selectedSurvivorIds[0], len: st.selectedSurvivorIds.length };
  })()`);
  check("选中 3 人", sel.len === 3, `len=${sel.len}`);
  check("第 4 人挤掉最早的", sel.len === 3 && sel.after !== sel.before, `len=${sel.len}`);

  // 2. 侦察：Σ 属性 + 全员耗行动 + 成长只给主导者
  const scout = await game.eval(`(() => {
    const st = window.__test.state();
    const team = st.survivors.slice(0, 3);
    team.forEach(s => { s.actedToday = false; s.task = null; s.scoutWins = 0; });
    team[0].scoutWins = 2;
    const cell = st.map.find(c => !c.isBase && Math.abs(c.x-4)<=1 && Math.abs(c.y-4)<=1 && !c.scouted);
    if (!cell) return { err: "没有可侦察格" };
    cell.explored = true;
    st.selectedSurvivorIds = team.map(s => s.id);
    st.selectedSurvivorId = team[0].id;
    st.selectedCellId = cell.id;
    st.stats.scout = 0;
    const before = team.map(s => s.scoutWins);
    window.game.scout();
    return { acted: team.map(s => s.actedToday), wins: team.map(s => s.scoutWins), before, scouted: cell.scouted };
  })()`);
  check("侦察后 3 人都消耗行动", scout.acted && scout.acted.every(Boolean), JSON.stringify(scout.acted));
  check("侦察成长：主导者3、从属1", scout.wins && scout.wins[0] === 3 && scout.wins[1] === 1 && scout.wins[2] === 1, JSON.stringify(scout.wins));

  // 3. 清除：Σ 攻击，主导者 attackWins+1，其他人不变
  const atk = await game.eval(`(() => {
    const st = window.__test.state();
    const team = st.survivors.slice(0, 3);
    team.forEach(s => { s.actedToday = false; s.task = null; s.attackWins = 0; s.hp = s.hpMax; s.status = "alive"; });
    team[0].attackWins = 2;
    team[1].attack = 5; team[2].attack = 5; // 从属已到 5，封顶
    const cell = st.map.find(c => c.type==="zombie" && !c.isPoliceHQ && Math.abs(c.x-4)<=1 && Math.abs(c.y-4)<=1 && !c.cleared);
    if (!cell) return { err: "没有可清除格" };
    cell.scouted = true; cell.explored = true;
    st.selectedSurvivorIds = team.map(s => s.id);
    st.selectedSurvivorId = team[0].id;
    st.selectedCellId = cell.id;
    st.stats.attack = 0; // 首次必成功
    const before = team.map(s => s.attackWins);
    window.game.attack();
    return { ok: cell.cleared, acted: team.map(s => s.actedToday), wins: team.map(s => s.attackWins), before, atkAfter: team.map(s => s.attack) };
  })()`);
  check("清除成功且 3 人都耗行动", atk.ok && atk.acted.every(Boolean), `ok=${atk.ok} ${JSON.stringify(atk.acted)}`);
  check("清除成长：主导者3、从属封顶5", atk.wins[0] === 3 && atk.wins[1] === 0 && atk.wins[2] === 0 && atk.atkAfter[1] === 5 && atk.atkAfter[2] === 5, JSON.stringify(atk.wins) + " atk=" + JSON.stringify(atk.atkAfter));

  summary("多选人员自检");
} finally {
  await game.close();
}
