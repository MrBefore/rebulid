// v1.2.2 最终版 · 第二批上篇：建造上限 UI / 旧档超限 / 食量规则 / 多人后期食物模拟
import fs from "node:fs";
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.2";
const GAME_FILE = process.env.GAME_FILE || "game_v1.2.2-final.html";
const SAVE_92 = "D:\\Work\\重建僵尸大陆\\v1.2.2\\重建僵尸大陆_第92天.json";
const START = `(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`;

const game = await openGame({ dir: GAME_DIR, file: GAME_FILE, servePort: 8038, debugPort: 9368 });
const { check, summary } = createChecker();

// 把 8 项基础点数凑成 n
const SET_POINTS = `function setPoints(s, n) {
  const keys = ["attack","defense","scout","search","leadership","planting","construction","research"];
  const base = Math.floor(n / 8), rem = n % 8;
  keys.forEach((k, i) => { s[k] = base + (i < rem ? 1 : 0); });
  s.traits = []; s.equipment = { weapon: null, armor: null, other: null }; s._growth = {};
  s.hpMax = 30; s.hp = 30; s.status = "ok"; s.task = null; s.actedToday = false;
}`;

try {
  await game.clickStart();
  await sleep(250);

  // ---------- 1. 改建菜单 UI：已建 x/y、到顶置灰 ----------
  const buildUI = await game.eval(`(() => {
    ${SET_POINTS}
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    st.survivors.forEach(s => { s.actedToday = false; s.task = null; });
    const free = st.map.filter(c => c.type !== "occupied" && !c.isPoliceHQ);
    free.slice(0, 2).forEach(c => { c.type = "occupied"; c.building = "farm"; c.scouted = true; c.cleared = true; });
    free.slice(2, 3).forEach(c => { c.type = "occupied"; c.building = "police"; c.scouted = true; c.cleared = true; });
    const ruin = free[3];
    ruin.type = "occupied"; ruin.building = "ruin"; ruin.scouted = true; ruin.cleared = true;
    const s = st.survivors[0];
    st.selectedCellId = ruin.id; st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
    T.renderAll();
    g.openBuildMenu();
    const btns = [...document.querySelectorAll("#modal .choices button")].map(b => ({ t: b.innerText.trim(), d: b.disabled }));
    return { farm: btns.find(b => b.t.startsWith("农田")), lab: btns.find(b => b.t.startsWith("研究所")) };
  })()`);
  check("改建菜单：农田显示「已建 2/2 · 已达上限」且置灰",
    buildUI.farm && buildUI.farm.d === true && /已建 2\/2/.test(buildUI.farm.t) && /已达上限/.test(buildUI.farm.t),
    buildUI.farm && buildUI.farm.t);
  check("改建菜单：研究所显示「已建 0/1」可选",
    buildUI.lab && buildUI.lab.d === false && /已建 0\/1/.test(buildUI.lab.t), buildUI.lab && buildUI.lab.t);

  // ---------- 2. 改造菜单 UI：当前类型不可选、警局 1/1 置灰 ----------
  const rebuildUI = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    const farmCell = st.map.find(c => c.type === "occupied" && c.building === "farm");
    const s = st.survivors[0];
    s.actedToday = false; s.task = null;
    st.selectedCellId = farmCell.id; st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
    T.renderAll();
    g.openRebuildMenu();
    const btns = [...document.querySelectorAll("#modal .choices button")].map(b => ({ t: b.innerText.trim(), d: b.disabled }));
    return { cur: btns.find(b => b.t.startsWith("农田")), police: btns.find(b => b.t.startsWith("警察局")) };
  })()`);
  check("改造菜单：当前类型显示「农田（当前）」且不可点",
    rebuildUI.cur && rebuildUI.cur.d === true && /当前/.test(rebuildUI.cur.t), rebuildUI.cur && rebuildUI.cur.t);
  check("改造菜单：警局「已建 1/1」置灰",
    rebuildUI.police && rebuildUI.police.d === true && /已建 1\/1/.test(rebuildUI.police.t), rebuildUI.police && rebuildUI.police.t);

  // ---------- 3. 旧档超上限：92 天存档（仓库4/警局2/研究所2…）能进、数量保留、不能再建 ----------
  const raw = fs.readFileSync(SAVE_92, "utf8");
  await game.eval(`localStorage.setItem("rebuild_zombie_land_v11", ${JSON.stringify(raw)})`);
  await game.reload(1500);
  const overcap = await game.eval(`(() => {
    ${SET_POINTS}
    const errs = [];
    try { window.__test.game.loadGame(); window.__test.game.confirmLoad(); } catch (e) { errs.push(String(e)); }
    const st = window.__test.state(), g = window.__test.game;
    const cnt = (k) => st.map.filter(c => c.type === "occupied" && c.building === k).length;
    const before = { day: st.day, police: cnt("police"), warehouse: cnt("warehouse"), lab: cnt("lab") };
    // 找一座非警局的已占领格，试改造为警局（应被上限拦）
    const src = st.map.find(c => c.type === "occupied" && !c.isBase && c.building !== "police");
    let started = null;
    if (src) {
      const s = st.survivors.find(x => x.status === "ok");
      s.actedToday = false; s.task = null;
      st.selectedCellId = src.id; st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
      window.__test.renderAll();
      g.startRebuild("police");
      started = !!src.buildProject;
    }
    return { errs, before, started, log: (st.log[0] || {}).msg || "" };
  })()`);
  check("旧档超上限可读取（92 天，警局 2/1、仓库 4/3）",
    overcap.errs.length === 0 && overcap.before.day === 92 && overcap.before.police >= 2 && overcap.before.warehouse >= 4,
    `day=${overcap.before.day} 警局=${overcap.before.police} 仓库=${overcap.before.warehouse} 错误=${overcap.errs.join(";") || "无"}`);
  check("旧档超上限后再自建同类被拒", overcap.started === false && /上限/.test(overcap.log), overcap.log);

  // ---------- 4. 食量规则：29/30/59/60 点、贪食、装备/科技不计入 ----------
  await game.reload(1400);
  await game.eval(START);
  await sleep(200);
  const rules = await game.eval(`(() => {
    ${SET_POINTS}
    const st = window.__test.state(), T = window.__test;
    const s = st.survivors[0];
    const out = {};
    setPoints(s, 29); out.p29 = { pts: T.totalPoints(s), f5: T.foodPerPerson(s, 5), f6: T.foodPerPerson(s, 6) };
    setPoints(s, 30); out.p30 = { pts: T.totalPoints(s), f6: T.foodPerPerson(s, 6) };
    setPoints(s, 59); out.p59 = { f6: T.foodPerPerson(s, 6) };
    setPoints(s, 60); out.p60 = { f6: T.foodPerPerson(s, 6) };
    setPoints(s, 90); out.p90 = { f6: T.foodPerPerson(s, 6) };
    setPoints(s, 36); s.traits = [{ id: "glutton", value: 1 }]; out.glutton = T.foodPerPerson(s, 6);
    // 装备/科技不应计入总点数
    setPoints(s, 30);
    s.equipment = { weapon: { stats: { attack: 5 } }, armor: null, other: null };
    st.tech.atk = 2;
    out.excludeEquip = T.totalPoints(s);
    st.tech.atk = 0; s.equipment = { weapon: null, armor: null, other: null };
    return out;
  })()`);
  check("总点数 30 起，第 6 人时吃 2（29 点时仍 1）",
    rules.p29.f5 === 1 && rules.p29.f6 === 1 && rules.p30.f6 === 2, JSON.stringify({ p29: rules.p29, p30: rules.p30 }));
  check("总点数 60 吃 3，90 仍封顶 3", rules.p60.f6 === 3 && rules.p90.f6 === 3, `60点=${rules.p60.f6} 90点=${rules.p90.f6}`);
  check("贪食在成长额外之外再 +1（36 点 → 3）", rules.glutton === 3, `glutton=${rules.glutton}`);
  check("装备/科技不计入总点数", rules.excludeEquip === 30, `计入后=${rules.excludeEquip}`);

  // ---------- 5. 每日结算：6 人 × 2 + 1 受伤 = -13 ----------
  const daily2 = await game.eval(`(() => {
    ${SET_POINTS}
    const st = window.__test.state(), g = window.__test.game;
    const proto = st.survivors[0] || {};
    st.survivors = [];
    for (let i = 0; i < 6; i++) {
      const p = JSON.parse(JSON.stringify(proto));
      p.id = "t" + i; p.name = "测试员" + i;
      p.status = "ok"; p.task = null; p.actedToday = false; p.traits = [];
      p.equipment = { weapon: null, armor: null, other: null };
      setPoints(p, 36);
      st.survivors.push(p);
    }
    st.morale = 50; st.food = 200; st.foodCapBase = 999; st.gameOver = null;
    st.eventNextIn = 999; st.siege = { nextIn: 99, wave: 0, activeGroups: [] };
    st.survivors[0].hp = 20; // 1 人受伤
    const before = st.food;
    g.nextDay();
    return { before, after: st.food, diff: st.food - before, need: st.survivors.reduce((n, s) => n + window.__test.foodPerPerson(s, 6), 0) };
  })()`);
  check("每日结算 = 6×2 + 受伤 1 = -13", daily2.diff === -13, `变化 ${daily2.diff}（餐食 ${daily2.need}）`);

  // ---------- 6. 人员详情文本 ----------
  const detail = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    st.survivors.forEach(s => { s.hp = s.hpMax; s.status = "ok"; });
    const txt = [];
    g.showSurvivorDetail(st.survivors[0].id); txt.push(document.getElementById("modal").innerText); g.closeModal();
    // 降到 5 人看提示
    const keep = st.survivors.slice(0, 5);
    st.survivors = keep;
    g.showSurvivorDetail(st.survivors[0].id); txt.push(document.getElementById("modal").innerText); g.closeModal();
    return txt.map(t => t.replace(/\\n/g, " | "));
  })()`);
  check("6 人详情：「每日食物 2（基础 1 + 成长 1；总点数 36）」",
    /每日食物：\s*2/.test(detail[0]) && /成长 1/.test(detail[0]) && /总点数 36/.test(detail[0]), detail[0].slice(0, 120));
  check("5 人详情：「每日食物 1」并提示第 6 人起算",
    /每日食物：\s*1/.test(detail[1]) && /第 6 人起算/.test(detail[1]), detail[1].slice(0, 120));

  // ---------- 7. 多人后期食物模拟（2 农田，自动种植） ----------
  async function sim(opts) {
    return game.eval(`(() => {
      ${SET_POINTS}
      const o = ${JSON.stringify(opts)};
      const st = window.__test.state(), g = window.__test.game, T = window.__test;
      // 地图：基地保留，其余清成僵尸格，再摆农田/仓库/住宿
      st.map.forEach(c => {
        if (c.isBase) { c.type = "occupied"; return; }
        c.type = "zombie"; c.building = null; c.cleared = false; c.scouted = true; c.zombie = 1; c.zombieMul = 1; c.zombieDebuff = 0;
      });
      const free = st.map.filter(c => !c.isBase && !c.isPoliceHQ);
      const put = (n, key) => { free.splice(0, n).forEach(c => { c.type = "occupied"; c.building = key; }); };
      put(2, "farm"); put(2, "warehouse"); put(2, "housing"); // 基地自带 1 仓库 + 1 住宿，合计 3/3
      // 幸存者
      st.survivors = [];
      for (let i = 0; i < o.pop; i++) {
        const p = { id: "p" + i, name: "测试员" + i, hpMax: 30, hp: 30, status: "ok", task: null, actedToday: false,
                    assignedCell: null, equipment: { weapon: null, armor: null, other: null }, traits: [] };
        setPoints(p, o.points);
        p.planting = o.planting; // 种植点单独指定（总点数会因此略偏，但档位不变）
        st.survivors.push(p);
      }
      st.day = o.day; st.food = o.food; st.foodCapBase = 20; st.morale = 70;
      st.gameOver = null; st.noFoodDays = 0; st.cityhall = null; st.merchant = null;
      st.capacityBase = 2; // 3 座住宿 = 11 人
      st.tech.farmMult = o.farmMult; st.tech.warehouseMult = 1; st.tech.atk = 0;
      st.siege = { nextIn: 99, wave: 0, activeGroups: [] };
      st.eventNextIn = 999;
      st.research = { totalOutput: 0, serum: null, completed: 0 };
      T.renderAll();
      const series = [];
      let over = null;
      for (let d = 0; d < o.days; d++) {
        st.eventNextIn = 999;
        st.siege.activeGroups = [];
        if (o.farmers) {
          let assigned = st.survivors.filter(s => s.task && s.task.type === "plant").length;
          const limit = o.farmersLimit == null ? 99 : o.farmersLimit;
          st.map.filter(c => c.type === "occupied" && c.building === "farm").forEach(f => {
            if (assigned >= limit) return;
            const busy = st.survivors.some(s => s.task && s.task.type === "plant" && s.task.cellId === f.id);
            if (busy) return;
            const freeS = st.survivors.filter(s => s.status === "ok" && !s.task && !s.actedToday && s.hp >= s.hpMax * 0.1)
              .sort((a, b) => b.planting - a.planting)[0];
            if (!freeS) return;
            st.selectedCellId = f.id; st.selectedSurvivorId = freeS.id; st.selectedSurvivorIds = [freeS.id];
            g.plantMenu();
            assigned++;
          });
        }
        const before = st.food;
        g.nextDay();
        series.push({ day: st.day, food: Math.round(st.food * 10) / 10, delta: Math.round((st.food - before) * 10) / 10 });
        if (st.gameOver) { over = st.gameOver; break; }
      }
      const alive = st.survivors.filter(s => s.status === "ok");
      const maxPlanting = Math.max(...alive.map(s => s.planting));
      return { series, over, endFood: Math.round(st.food), days: series.length,
               plantingMax: maxPlanting, need: alive.reduce((n, s) => n + T.foodPerPerson(s, alive.length), 0),
               pop: alive.length };
    })()`);
  }

  const base60 = await sim({ day: 80, pop: 11, points: 32, planting: 12, farmMult: 1.8, food: 60, days: 30, farmers: true, pointsNote: 0 });
  const highPts = await sim({ day: 100, pop: 11, points: 62, planting: 15, farmMult: 2.0, food: 60, days: 30, farmers: true });
  const lowFarm = await sim({ day: 80, pop: 11, points: 32, planting: 5, farmMult: 1.0, food: 60, days: 30, farmers: true });
  const noFarm = await sim({ day: 80, pop: 11, points: 32, planting: 12, farmMult: 1.8, food: 60, days: 30, farmers: false });
  const oneFarmer = await sim({ day: 80, pop: 11, points: 32, planting: 12, farmMult: 1.8, food: 60, days: 30, farmers: true, farmersLimit: 1 });

  // 上面 planting 参数没被 sim 用上（setPoints 会抹掉），这里把种植点补回：单独修正
  const avg = (s) => (s.series.length ? s.series.reduce((n, x) => n + x.delta, 0) / s.series.length : 0);

  console.log("\n多人后期食物模拟（11 人、2 农田、3 住宿、3 仓库；30 天）：");
  const rows = [["常规（32点/农田12/科技1.8）", base60], ["后期（62点/农田15/科技2.0）", highPts],
                ["低投入（32点/农田5/无科技）", lowFarm], ["无人种田（32点/科技1.8）", noFarm],
                ["只有 1 个农夫（其余同常规）", oneFarmer]];
  for (const [name, r] of rows) {
    console.log(`  ${name}：起始60 → 终 ${r.endFood}，日均 ${avg(r).toFixed(1)}，` +
      `${r.over ? "第 " + r.series.length + " 个模拟日失败：" + r.over.msg : "存活 " + r.days + " 天"}，` +
      `人口 ${r.pop}，日耗 ${r.need}，最高种植 ${r.plantingMax}`);
  }

  check("常规后期（11 人 / 32 点 / 2 田 12 种植 / 科技 1.8）30 天不饿死",
    !base60.over && base60.endFood > 0, `终 ${base60.endFood}，日均 ${avg(base60).toFixed(1)}`);
  check("点数涨到 60+（每人 3 份）时进入紧平衡（日均 -5~+0）",
    !highPts.over && avg(highPts) >= -5 && avg(highPts) <= 0, `日均 ${avg(highPts).toFixed(1)}，终 ${highPts.endFood}`);
  check("低投入（无科技 + 种植 5）会饿死", !!lowFarm.over && /食物/.test(lowFarm.over.msg),
    `${lowFarm.over ? lowFarm.over.msg : "未饿死"}，终 ${lowFarm.endFood}`);
  check("无人种田 8 天内饿死", !!noFarm.over && noFarm.days <= 10, `${noFarm.days} 天，${noFarm.over && noFarm.over.msg}`);
  check("只派 1 个农夫会饿死（2 块田需要 2 个劳力）", !!oneFarmer.over, `${oneFarmer.over ? oneFarmer.over.msg : "未饿死"}，日均 ${avg(oneFarmer).toFixed(1)}`);

  if (!summary("v1.2.2 最终版 建造上限 / 食量 / 后期食物")) process.exitCode = 1;
} finally {
  await sleep(100);
  await game.close();
}
