// P0 验证：装备加成 / 人员点数增长 / 中区僵尸战力 40 的来源
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8123, debugPort: 9423 });
const { check, summary } = createChecker();

try {
  await game.clickStart();
  const day0 = await game.eval(`window.__test.state().day`);
  check("开局第1天", day0 === 1, `day=${day0}`);

  const midInit0 = await game.eval(`(() => {
    const st = window.__test.state();
    return [...new Set(st.map.filter(c=>c.zone==="mid" && c.type==="zombie").map(c=>c.zombie))];
  })()`);
  check("中区初始僵尸战力 = 4", midInit0.length === 1 && midInit0[0] === 4, `init=${JSON.stringify(midInit0)}`);

  // ---------- 1. 装备加成 ----------
  const eq = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    const before = window.__test.statParts(s, "attack");
    const effBefore = window.__test.effectiveStat(s, "attack");
    s.equipment = s.equipment || {};
    s.equipment.weapon = { id:"t1", type:"weapon", rarity:"common", name:"测试砍刀", stats:{ attack:3 } };
    const after = window.__test.statParts(s, "attack");
    const effAfter = window.__test.effectiveStat(s, "attack");
    const mod = st.morale < 30 ? 0.9 : st.morale > 80 ? 1.1 : 1.0;
    return { morale: st.morale, mod, before, after, effBefore, effAfter };
  })()`);
  check("装备不改变基础攻击", eq.after.base === eq.before.base, `base=${eq.after.base}`);
  check("statParts 装备 +3", eq.after.equip === eq.before.equip + 3, `equip ${eq.before.equip}→${eq.after.equip}`);
  const effDiff = Math.round((eq.effAfter - eq.effBefore) * 100) / 100;
  check("effectiveStat 含装备加成", Math.abs(effDiff - 3 * eq.mod) < 0.01, `Δ=${effDiff} 期望=${3 * eq.mod}`);

  // ---------- 2. 训练完成 +1 ----------
  const train = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[1];
    const before = s.attack;
    s.task = { type:"train", stat:"attack", cellId: st.map.find(c=>c.isBase).id, daysLeft:1, totalDays:4 };
    window.game.nextDay();
    return { name:s.name, before, after:s.attack, task:!!s.task };
  })()`);
  check("训练完成攻击 +1", train.after === train.before + 1, `${train.name} ${train.before}→${train.after}`);

  // ---------- 3. 科研完成 +1 ----------
  const res = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[2];
    const before = s.research;
    s.task = { type:"research", projectKey:"l01_scout_terrain", cellId: st.map.find(c=>c.isBase).id, daysLeft:1, totalDays:3 };
    window.game.nextDay();
    return { name:s.name, before, after:s.research, done:!!st.tech.done["l01_scout_terrain"], scout:st.tech.scout };
  })()`);
  check("科研完成研究点数 +1", res.after === res.before + 1, `${res.name} ${res.before}→${res.after}`);
  check("科研完成科技生效", res.done && res.scout >= 1, `done=${res.done} scout=${res.scout}`);

  // ---------- 4. 攻击每 2 次成功 +1 ----------
  const atk = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    s.attack = 10; s.attackWins = 1; s.task = null; s.hp = s.hpMax;
    st.morale = 100;
    st.stats.attack = 1;
    const before = s.attack;
    let last = null;
    for (let i = 0; i < 3; i++) {
      const cell = st.map.find(c => c.type==="zombie" && !c.isPoliceHQ && (c.zone==="near"||c.zone==="mid"));
      if (!cell) break;
      cell.scouted = true; cell.explored = true;
      s.actedToday = false;
      st.selectedSurvivorId = s.id; st.selectedCellId = cell.id;
      window.game.attack();
      last = { ok: !!cell.cleared, cell: cell.id, hp: s.hp, acted: s.actedToday };
      if (cell.cleared) break;
    }
    return { ok: last && last.ok, before, after: s.attack, wins: s.attackWins, cell: last && last.cell, hp: last && last.hp };
  })()`);
  if (atk.err) check("攻击成长采样", false, atk.err);
  else check("第2次清除攻击 +1", !atk.ok || atk.after === atk.before + 1, `ok=${atk.ok} ${atk.before}→${atk.after} wins=${atk.wins}`);

  // ---------- 5. 中区僵尸战力来源 ----------
  const z = await game.eval(`(() => {
    const st = window.__test.state();
    st.day = 116;
    st.siege.nextIn = 0; // 强制下一波攻城，采样攻城群战力
    window.game.nextDay();
    const midMax = Math.max(...st.map.filter(c=>c.zone==="mid").map(c=>c.zombie));
    const farMax = Math.max(...st.map.filter(c=>c.zone==="far" && !c.isPoliceHQ).map(c=>c.zombie));
    const wavePowers = (st.siege.activeGroups||[]).map(g=>g.power);
    return { midMax, farMax, wavePowers, wave: st.siege.wave, day: st.day };
  })()`);
  check("第116天中区上限 22", z.midMax === 22, `midMax=${z.midMax}`);
  check("第116天远区上限 23", z.farMax === 23, `farMax=${z.farMax}`);
  console.log(`  攻城群：wave=${z.wave} powers=${JSON.stringify(z.wavePowers)}`);

  summary("P0 验证");
} finally {
  await game.close();
}
