// v1.2.2 最终版 · 战力判定 / 随机系数 / 武装侦察 / 受伤公式
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8031, debugPort: 9361 });
const { check, summary } = createChecker();
try {
  await game.clickStart();

  // 1. 每格战力系数在 0.75~1.25，且同区域有差异
  const spread = await game.eval(`(() => {
    const st = window.__test.state();
    const cells = st.map.filter(c => c.type === "zombie" && !c.isPoliceHQ);
    const muls = cells.map(c => c.zombieMul);
    const mids = st.map.filter(c => c.zone === "mid" && c.type === "zombie" && !c.isPoliceHQ).map(c => c.zombie);
    return { count: muls.length, min: Math.min(...muls), max: Math.max(...muls),
             uniqMul: new Set(muls.map(m => m.toFixed(3))).size, uniqMidPower: new Set(mids).size };
  })()`);
  check("每格战力系数在 0.75~1.25", spread.min >= 0.75 && spread.max <= 1.25, `min=${spread.min.toFixed(3)} max=${spread.max.toFixed(3)}`);
  check("同区域战力不再雷同", spread.uniqMul > 5 && spread.uniqMidPower > 2, `不同系数 ${spread.uniqMul} 个／中区不同战力 ${spread.uniqMidPower} 个`);

  // 2. 成功率公式 = clamp(0.5 + (ATK - 战力) * 0.08, 0.1, 0.95)
  const formula = await game.eval(`(() => {
    const f = window.__test.successChance;
    return { even: f(10, 10), plus4: f(14, 10), cap: f(40, 1), floor: f(1, 40) };
  })()`);
  check("成功率公式（同值 50%）", Math.round(formula.even) === 50, `${formula.even}%`);
  check("成功率公式（+4 战力差 = 82%）", Math.round(formula.plus4) === 82, `${formula.plus4}%`);
  check("成功率上下限 95% / 10%", Math.round(formula.cap) === 95 && Math.round(formula.floor) === 10, `${formula.cap}% / ${formula.floor}%`);

  // 3. 已侦察格面板显示预计成功率，且吃战力与人数
  const ui = await game.eval(`(() => {
    const st = window.__test.state(), T = window.__test;
    const c = st.map.find(x => x.type === "zombie" && !x.isPoliceHQ);
    c.scouted = true; c.zombie = 6; c.zombieDebuff = 0;
    st.stats.attack = 1; // v1.4：面板会标「首次清除必定成功 100%」，先关掉首击必成再比公式
    st.selectedCellId = c.id;
    // 取攻击最高的两人，避免成功率撞 10% 下限
    const byAtk = [...st.survivors].sort((a, b) => b.attack - a.attack);
    const [s1, s2] = byAtk;
    st.selectedSurvivorId = s1.id; st.selectedSurvivorIds = [s1.id];
    T.renderAll();
    const one = document.getElementById("selection-info").innerText;
    st.selectedSurvivorIds = [s1.id, s2.id];
    T.renderAll();
    const two = document.getElementById("selection-info").innerText;
    const pick = (txt) => { const m = txt.match(/清除成功率\\s*(\\d+)%/); return m ? +m[1] : null; };
    const atk1 = Math.round(T.teamStat([s1], "attack"));
    const atk2 = Math.round(T.teamStat([s1, s2], "attack"));
    return { one: pick(one), two: pick(two), expectOne: Math.round(T.successChance(atk1, 6)), expectTwo: Math.round(T.successChance(atk2, 6)), atk1, atk2 };
  })()`);
  check("已侦察格显示清除成功率", ui.one !== null && ui.one === ui.expectOne, `面板 ${ui.one}% / 公式 ${ui.expectOne}%`);
  check("加人明显提升成功率（1→2 人）", ui.two !== null && ui.two > ui.one, `1人 ${ui.one}%（Σ攻 ${ui.atk1}）→ 2人 ${ui.two}%（Σ攻 ${ui.atk2}）`);

  // 4. 武装侦察：首次侦察降战力 + 带回食物 + 打标记
  const armed = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    // v1.4 雾区修复：必须选「可见」（模糊/清晰）的未侦察格；否则 scout() 会因 hidden 直接 return，测试随机失败
    const c = st.map.find(x => x.type === "zombie" && !x.isPoliceHQ && !x.scouted && x.zombie > 2 && window.__test.visibilityOf(x) !== "hidden");
    const s = st.survivors[0];
    st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id]; st.selectedCellId = c.id;
    const before = { zombie: c.zombie, food: st.food, debuff: c.zombieDebuff || 0 };
    st.stats.scout = 0; // 首枪不落空，保证确定性
    g.scout();
    return { before, after: { zombie: c.zombie, food: st.food, debuff: c.zombieDebuff || 0 },
             scouted: c.scouted, logs: st.log.slice(-6).map(l => l.text || l.msg || String(l)) };
  })()`);
  check("武装侦察：首次侦察削弱战力", armed.scouted && armed.after.zombie < armed.before.zombie,
    `${armed.before.zombie} → ${armed.after.zombie}`);
  check("武装侦察：记录削弱值（防止次日回涨）", armed.after.debuff > 0, `debuff=${armed.after.debuff}`);
  check("武装侦察：带回少量食物", armed.after.food > armed.before.food, `${armed.before.food} → ${armed.after.food}`);

  // 5. 已侦察格不再出现「侦察」按钮
  const noScoutBtn = await game.eval(`(() => {
    const st = window.__test.state();
    const c = st.map.find(x => x.scouted && x.type === "zombie");
    st.selectedCellId = c.id; st.selectedSurvivorId = null; st.selectedSurvivorIds = [];
    window.__test.renderAll();
    const txt = document.getElementById("selection-info").innerText;
    return { hasScout: />\\s*侦察/.test(txt), text: txt.slice(0, 60) };
  })()`);
  check("已侦察格不再显示「侦察」按钮", noScoutBtn.hasScout === false, noScoutBtn.text.replace(/\\n/g, " "));

  // 6. damageTo 恢复规格口径：只有防御 ≥ 战力+5 才免伤
  const dmg = await game.eval(`(() => {
    const st = window.__test.state(); st.morale = 58; // 心情 ×1.00 档（10 点一档：51–60 = ×1.00）
    const mk = (def) => ({ defense: def, equipment: null, traits: [], status: "ok", assignedCell: null });
    return { a: window.__test.damageTo(mk(9), 14), b: window.__test.damageTo(mk(20), 14), c: window.__test.damageTo(mk(3), 2) };
  })()`);
  check("受伤公式：防御 9 vs 战力 14 → 5 点", dmg.a === 5, `${dmg.a} 点`);
  check("受伤公式：防御 20 vs 战力 14 → 免伤", dmg.b === 0, `${dmg.b} 点`);
  check("受伤公式：防御 3 vs 战力 2 → 保底 1 点", dmg.c === 1, `${dmg.c} 点`);

  // 7. 战力斜率下调（day/18）
  const slope = await game.eval(`(() => {
    const f = window.__test.wildPower;
    return { d90far: f(90, "far"), d90mid: f(90, "mid"), d1near: f(1, "near") };
  })()`);
  check("战力斜率 day/18（第90天远区 = 15）", slope.d90far === 15, `${slope.d90far}`);
  check("开局近区战力（第1天 = 2）", slope.d1near === 2, `${slope.d1near}`);

  if (!summary("v1.2.2 最终版 战力/侦察自检")) process.exitCode = 1;
} finally {
  await sleep(100);
  await game.close();
}
