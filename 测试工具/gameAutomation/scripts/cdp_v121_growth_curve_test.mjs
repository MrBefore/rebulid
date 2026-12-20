// 人员点数成长曲线自检：行动成长 / 种植成长 / 防御成长 / 建造减天 / 软上限减半
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8124, debugPort: 9424 });
const { check, summary } = createChecker();

try {
  await game.clickStart();

  // 1. 攻击：每 3 次成功 +1
  const atk = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    s.attack = 10; s.attackWins = 2; s.task = null; s.hp = s.hpMax;
    st.morale = 100; st.stats.attack = 1;
    const before = s.attack;
    let ok = false;
    for (let i = 0; i < 6; i++) {
      const cell = st.map.find(c => c.type==="zombie" && !c.isPoliceHQ && c.zone==="near");
      if (!cell) break;
      cell.scouted = true; cell.explored = true;
      s.actedToday = false;
      st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
      window.game.attack();
      if (cell.cleared) { ok = true; break; }
    }
    return { ok, before, after: s.attack, wins: s.attackWins };
  })()`);
  check("攻击第3次成功 +1", atk.ok && atk.after === atk.before + 1, `ok=${atk.ok} ${atk.before}→${atk.after} wins=${atk.wins}`);

  // 2. 侦察：每 3 次成功 +1
  const sco = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    s.scoutWins = 2; s.task = null; st.stats.scout = 0;
    s.hp = s.hpMax; s.status = "alive"; st.morale = 100;
    const before = s.scout;
    const cell = st.map.find(c => !c.isBase && Math.abs(c.x-4)<=1 && Math.abs(c.y-4)<=1 && !c.scouted);
    if (!cell) return { err: "没有未侦察格" };
    cell.explored = true;
    s.actedToday = false;
    st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
    window.game.scout();
    return { before, after: s.scout, wins: s.scoutWins, scouted: cell.scouted };
  })()`);
  check("侦察第3次成功 +1", sco.after === sco.before + 1, `${sco.before}→${sco.after} wins=${sco.wins}`);

  // 3. 搜索：每 3 次成功 +1
  const sea = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    s.searchWins = 2; s.task = null;
    const before = s.search;
    const cell = st.map.find(c => c.cleared && !c.isBase && c.lootFood > 0);
    if (!cell) return { err: "没有可搜刮格" };
    s.actedToday = false;
    st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
    window.game.scavenge();
    return { before, after: s.search, wins: s.searchWins };
  })()`);
  check("搜索第3次成功 +1", sea.after === sea.before + 1, `${sea.before}→${sea.after} wins=${sea.wins}`);

  // 4. 领导：每 3 次招募成功 +1
  const lead = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    s.leadWins = 2; s.task = null; s.leadership = 10;
    s.hp = s.hpMax; s.status = "alive"; st.morale = 100;
    const before = s.leadership;
    const cell = st.map.find(c => c.cleared && !c.isBase && !c.survivorFound) || st.map.find(c => c.cleared && !c.isBase);
    if (!cell) return { err: "没有招募格" };
    cell.survivorFound = true; cell.recruitTries = 0; cell.cleared = true; cell.type = "ruin";
    let ok = false;
    for (let i = 0; i < 5; i++) {
      cell.survivorFound = true; cell.recruitTries = 0;
      s.actedToday = false;
      st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
      const cnt = st.survivors.length;
      window.game.recruit();
      if (st.survivors.length > cnt) { ok = true; break; }
    }
    return { ok, before, after: s.leadership, wins: s.leadWins };
  })()`);
  check("领导第3次成功 +1", lead.ok && lead.after === lead.before + 1, `ok=${lead.ok} ${lead.before}→${lead.after} wins=${lead.wins}`);

  // 5. 种植：每成功 2 次 +1
  const plant = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[1] || st.survivors[0];
    s.plantWins = 1; s.task = { type:"plant", cellId: st.map.find(c=>c.isBase).id, daysLeft:1, totalDays:3 };
    const before = s.planting;
    window.game.nextDay();
    return { before, after: s.planting, wins: s.plantWins };
  })()`);
  check("种植第2次成功 +1", plant.after === plant.before + 1, `${plant.before}→${plant.after} wins=${plant.wins}`);

  // 6. 防御：警局驻扎者成功抵挡一次 +1
  const def = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    const base = st.map.find(c => c.isBase);
    // 找一个格改成警局并让 s 驻扎
    const pc = st.map.find(c => !c.isBase && c.cleared) || st.map.find(c => !c.isBase);
    pc.type = "occupied"; pc.building = "police"; pc.cleared = true;
    s.assignedCell = pc.id; s.task = null; s.actedToday = false; s.defense = 10; s.hp = s.hpMax; s.status = "alive";
    st.morale = 100;
    st.survivors.forEach(x => { if (x.id !== s.id) { x.assignedCell = null; x.task = null; } });
    const before = s.defense;
    st.siege.activeGroups = [{ cellId: base.id, power: 1, moveEvery: 1, moveTimer: 0 }];
    st.siege.nextIn = 99;
    window.game.nextDay();
    return { before, after: s.defense, groups: st.siege.activeGroups.length };
  })()`);
  check("防御成功抵挡 +1", def.after === def.before + 1, `${def.before}→${def.after} groups=${def.groups}`);

  // 7. 建造：每 5 点建造减 1 天（学校 5 天 → 3 天）
  const build = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    s.construction = 10; s.task = null; s.actedToday = false; st.morale = 70;
    const cell = st.map.find(c => !c.isBase && c.type === "zombie");
    if (!cell) return { err: "没有荒地格" };
    cell.type = "occupied"; cell.building = "ruin"; cell.cleared = true;
    st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
    window.game.startBuild("school");
    return { days: cell.buildProject && cell.buildProject.daysLeft, total: cell.buildProject && cell.buildProject.totalDays };
  })()`);
  check("建造减天：学校 5→3 天", build.days === 3, `days=${build.days}`);

  // 8. 软上限：15→16 需要两次成长
  const soft = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    s.attack = 15; s.attackWins = 2; s._growth = {}; s.task = null; s.hp = s.hpMax;
    st.morale = 100; st.stats.attack = 1;
    let successes = 0;
    let first = null, second = null;
    for (let round = 0; round < 20 && successes < 2; round++) {
      const cell = st.map.find(c => c.type==="zombie" && !c.isPoliceHQ && c.zone==="near");
      if (!cell) break;
      cell.scouted = true; cell.explored = true;
      s.actedToday = false;
      st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
      s.attackWins = 2; // 让下一次成功正好是第3的倍数
      window.game.attack();
      if (cell.cleared) {
        successes++;
        if (successes === 1) first = s.attack;
        if (successes === 2) second = s.attack;
      }
    }
    return { first, second, growth: s._growth.attack };
  })()`);
  check("软上限后 15→16 需两次成长", soft.first === 15 && soft.second === 16, `first=${soft.first} second=${soft.second}`);

  summary("成长曲线自检");
} finally {
  await game.close();
}
