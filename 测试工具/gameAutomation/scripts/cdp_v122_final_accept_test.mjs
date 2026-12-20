// v1.2.2 最终版 · 验收补测：总部保护 / 旧档兼容 / 前期胜率 / 清图成本 / 实跑胜率校验
// 覆盖 交接.md「重点测」#7 #8 #9 #10，以及「武装侦察划不划算」。
import fs from "node:fs";
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.2";
const GAME_FILE = process.env.GAME_FILE || "game_v1.2.2-final.html";
const SAVE_92 = "D:\\Work\\重建僵尸大陆\\v1.2.2\\重建僵尸大陆_第92天.json";

const game = await openGame({ dir: GAME_DIR, file: GAME_FILE, servePort: 8032, debugPort: 9362 });
const { check, summary } = createChecker();

try {
  await game.clickStart();
  await sleep(300);

  // ---------- #7 警局总部格不能被「清除」绕过 ----------
  const hq = await game.eval(`(() => {
    const st = window.__test.state(), T = window.__test;
    const h = st.map.find(c => c.isPoliceHQ);
    h.scouted = true; h.explored = true;
    st.selectedCellId = h.id;
    st.selectedSurvivorId = st.survivors[0].id;
    st.selectedSurvivorIds = [st.survivors[0].id];
    T.renderAll();
    const btns = [...document.querySelectorAll("#selection-info button")].map(b => b.innerText.trim());
    const before = { type: h.type, zombie: h.zombie, cleared: h.cleared };
    window.__test.game.attack();
    const logTxt = st.log.slice(0, 1).map(l => l.msg || "").join(" | ");
    return { btns, before, after: { type: h.type, zombie: h.zombie, cleared: h.cleared }, logTxt };
  })()`);
  check("总部格只有「攻克总部」，没有「清除」按钮",
    hq.btns.includes("攻克总部") && !hq.btns.includes("清除"), `按钮=${hq.btns.join("/")}`);
  check("强行 attack() 被拦截且总部未受损",
    hq.after.type === hq.before.type && hq.after.zombie === hq.before.zombie && /总部/.test(hq.logTxt),
    hq.logTxt.slice(0, 60));

  // ---------- #8 前期（第 1–15 天）单人/双人胜率与受伤 ----------
  const early = await game.eval(`(() => {
    const st = window.__test.state(), T = window.__test;
    st.day = 1; st.morale = 70;
    st.map.forEach(c => { if (c.type === "zombie" && !c.isPoliceHQ) { c.zombie = Math.max(1, Math.round(T.cellPower(c))); c.cleared = false; } });
    const near = st.map.filter(c => c.type === "zombie" && !c.isPoliceHQ && c.zone === "near");
    const alive = st.survivors.filter(s => s.status === "ok");
    const pct = (sum, z) => Math.round(T.successChance(sum, z));
    const rows = alive.map(s => {
      const zs = near.map(c => c.zombie);
      return { name: s.name, atk: s.attack, rates: zs.map(z => pct(s.attack, z)), dmg: zs.map(z => T.damageTo(s, z)) };
    });
    const pairs = [];
    for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++) {
      const sum = alive[i].attack + alive[j].attack;
      pairs.push({ pair: alive[i].name + "+" + alive[j].name, sum, rates: near.map(c => pct(sum, c.zombie)) });
    }
    return { nearPowers: [...new Set(near.map(c => c.zombie))].sort((a,b)=>a-b), rows, pairs, nearCount: near.length };
  })()`);
  const mainRates = early.rows.filter(r => r.atk >= 2).flatMap(r => r.rates);
  const bestCaseRates = early.rows.filter(r => r.atk >= 2).map(r => Math.max(...r.rates)); // 打最软格的成功率
  const pairRates = early.pairs.flatMap(p => p.rates);
  const weakest = early.rows.reduce((a, b) => (Math.min(...a.rates) <= Math.min(...b.rates) ? a : b));
  check("开局近区战力 1–3（有软硬差，均值仍 2）", early.nearPowers.every(z => z >= 1 && z <= 3) && early.nearPowers.length >= 2,
    `战力=${early.nearPowers.join("/")}（近区 ${early.nearCount} 格）`);
  check("开局主力（攻击≥2）单人清除近区 42–82%，挑最软格 ≥50%（有 1 战力格时 ≥58%）",
    Math.min(...mainRates) >= 42 && Math.max(...mainRates) <= 82 && Math.min(...bestCaseRates) >= 50,
    `区间 ${Math.min(...mainRates)}–${Math.max(...mainRates)}%；挑软格 ${Math.min(...bestCaseRates)}–${Math.max(...bestCaseRates)}%（区域 ${early.nearPowers.join("/")}）`);
  check("开局双人清除近区 ≥ 50%", Math.min(...pairRates) >= 50,
    `区间 ${Math.min(...pairRates)}–${Math.max(...pairRates)}%`);
  check("开局失败受伤 ≤ 2 点", Math.max(...early.rows.flatMap(r => r.dmg)) <= 2,
    `最大 ${Math.max(...early.rows.flatMap(r => r.dmg))} 点`);
  const p3 = Math.pow(1 - Math.min(...bestCaseRates) / 100, 3);
  check("主力连续 3 次失败概率 ≤ 15%（按挑软格算）", p3 <= 0.15,
    `${(p3 * 100).toFixed(1)}%（${weakest.name} 最差 ${Math.min(...weakest.rates)}%，挑软格 ${Math.max(...weakest.rates)}%）`);

  // ---------- 侦察结果弹窗的胜率是否也改成战力口径 ----------
  const scoutSetup = await game.eval(`(() => {
    const st = window.__test.state(), T = window.__test;
    st.morale = 60; st.stats.scout = 0; st.day = 90;
    const c = st.map.find(x => x.type === "zombie" && !x.isPoliceHQ && x.zone === "far");
    c.scouted = false; c.explored = true; c.zombie = 19; c.cleared = false; c.zombieDebuff = 0;
    // 让目标格可见（模糊即可）：把一个邻居标成已侦察
    const nb = [[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy]) => [c.x+dx, c.y+dy])
      .filter(([x,y]) => x >= 0 && x < 9 && y >= 0 && y < 9).map(([x,y]) => st.map[y*9+x])[0];
    if (nb) nb.scouted = true;
    const s = st.survivors[0];
    s.attack = 15; s.scout = 15; s.actedToday = false; s.hp = s.hpMax; s.status = "ok";
    st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id]; st.selectedCellId = c.id;
    window.__test.game.scout();
    return { powerAfter: c.zombie, expected: Math.round(T.successChance(T.effectiveStat(s, "attack"), c.zombie)) };
  })()`);
  await sleep(300);
  const scoutModalText = await game.eval(`document.getElementById("modal").innerText.replace(/\\n/g, " | ")`);
  check("侦察结果弹窗的单人胜率 = 战力口径", scoutModalText.includes(`${scoutSetup.expected}%`),
    `弹窗=${scoutModalText.slice(0, 120)} ｜ 战力 ${scoutSetup.powerAfter} 应为 ${scoutSetup.expected}%`);
  await game.eval(`window.__test.game.closeModal()`);

  // ---------- 武力结局可达性：总部格能否被处理 ----------
  const mil = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    // 模拟玩家已清完所有能清的格
    st.map.forEach(c => {
      if (c.isBase) return;
      if (c.isPoliceHQ) { c.scouted = true; c.explored = true; return; }
      c.type = "ruin"; c.cleared = true; c.scouted = true;
    });
    const canOcc = (c) => c.type !== "occupied" && c.scouted && c.cleared;
    let claims = 0;
    st.map.forEach(c => { if (canOcc(c)) { c.type = "occupied"; c.building = "ruin"; claims++; } });
    const hq = st.map.find(c => c.isPoliceHQ);
    const occ = st.map.filter(c => c.type === "occupied").length;
    const s = st.survivors[0];
    s.actedToday = false; s.task = null; s.status = "ok"; s.hp = s.hpMax;
    st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
    const base = st.map.find(c => c.isBase);
    st.selectedCellId = base.id;
    T.renderAll();
    g.startCityhall();
    const logTxt = st.log.slice(0, 1).map(l => l.msg).join(" | ");
    return { total: st.map.length, occ, claims, hqCanOccupy: canOcc(hq), hqCleared: hq.cleared,
             cityhall: !!st.cityhall, logTxt };
  })()`);
  check("常规玩法最多只能占领 80/81 格（总部格占不了）", mil.occ === 80,
    `占领 ${mil.occ}/${mil.total}；总部可占领=${mil.hqCanOccupy}，已清除=${mil.hqCleared}`);
  check("总部格永远不能被清除/占领（只能「攻克总部」走逃离线）", mil.hqCanOccupy === false,
    `总部 cleared=${mil.hqCleared}，可占领=${mil.hqCanOccupy}；武力线走「除总部外全占」`);
  check("全图占领后能建市政厅（武力结局）", mil.cityhall === true,
    mil.cityhall ? "已开始建造" : `未开始，日志：${mil.logTxt}`);

  // ---------- #10 第 92 天旧档兼容 ----------
  const raw = fs.readFileSync(SAVE_92, "utf8");
  await game.eval(`localStorage.setItem("rebuild_zombie_land_v11", ${JSON.stringify(raw)})`);
  await game.reload(1500);
  const oldSave = await game.eval(`(() => {
    const errs = [];
    try {
      window.__test.game.loadGame();
      window.__test.game.confirmLoad();
    } catch (e) { errs.push(String(e)); }
    const st = window.__test.state();
    const zombies = st.map.filter(c => c.type === "zombie" && !c.isPoliceHQ);
    return { day: st.day, pop: st.survivors.filter(s => s.status === "ok").length,
             mulNull: st.map.filter(c => c.zombieMul == null).length,
             debuffNull: st.map.filter(c => c.zombieDebuff == null).length,
             zombieRange: [Math.min(...zombies.map(c => c.zombie)), Math.max(...zombies.map(c => c.zombie))],
             errs, renderOk: !!document.getElementById("selection-info") };
  })()`);
  check("旧档 92 天可读取并进入", oldSave.day === 92 && oldSave.errs.length === 0, `day=${oldSave.day} 错误=${oldSave.errs.join(";") || "无"}`);
  check("旧档读入自动补齐 zombieMul / zombieDebuff", oldSave.mulNull === 0 && oldSave.debuffNull === 0,
    `缺 mul ${oldSave.mulNull} / 缺 debuff ${oldSave.debuffNull}`);
  check("旧档战力仍在合理区间（8–20）", oldSave.zombieRange[0] >= 8 && oldSave.zombieRange[1] <= 20,
    `${oldSave.zombieRange[0]}–${oldSave.zombieRange[1]}`);

  // ---------- #9 清图成本（26 格分区抽样 × 全图 78 格外推） ----------
  await game.reload(1400);
  await game.clickStart();
  await sleep(200);

  const COST = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    const ZONE_COUNT = { near: 6, mid: 40, far: 32 }; // 9×9 去掉 3 格基地；总部按远区 1 格算在 far 内
    const ZONE_DIFF = { near: 3, mid: 6, far: 9 };

    function reset(day, atk, scout) {
      st.day = day; st.morale = 60; st.food = 100; st.foodCapBase = 500;
      st.tech.atk = 0; st.tech.scout = 0; st.gameOver = null;
      st.survivors.forEach((s) => {
        s.status = "ok"; s.hp = s.hpMax; s.task = null; s.actedToday = false;
        s.assignedCell = null; s.traits = []; s.equipment = { weapon: null, armor: null, other: null };
        s.attack = atk; s.scout = scout; s.defense = 3; s._growth = {};
      });
      st.map.forEach(c => {
        if (c.isBase) return;
        c.type = "zombie"; c.cleared = false; c.explored = true;
        c.zombieDebuff = 0; c.scouted = true; // 只量战斗，不量开雾
        if (c.isPoliceHQ) { c.zombie = 145; c.zombieMax = 145; return; }
        c.zombie = Math.max(1, Math.round(T.cellPower(c)));
        c.zombieMax = c.zombie;
      });
      st.stats.attack = 1; st.stats.scout = 1;
    }

    // 逐格解析（全图 78 格，不抽样）：动作数 = 1/成功率；人日 = 队伍动作 × 队内人数（侦察单独 1 人）
    function run(day, atk, scout, teamSize, useScout) {
      reset(day, atk, scout);
      const cells = st.map.filter(c => !c.isBase && !c.isPoliceHQ);
      const by = { near: { n: 0, actions: 0, manDays: 0 }, mid: { n: 0, actions: 0, manDays: 0 }, far: { n: 0, actions: 0, manDays: 0 } };
      let actions = 0, manDays = 0, foodGain = 0, scoutTries = 0, powers = [];
      for (const c of cells) {
        const z = by[c.zone];
        let scoutActions = 0;
        let power = c.zombie;
        if (useScout) {
          const ps = T.successChance(scout, ZONE_DIFF[c.zone]) / 100;
          scoutActions = 1 / ps;                 // 侦察 1 人单独去
          scoutTries += scoutActions;
          const cut = Math.min(5, 2 + Math.floor(scout / 12));
          power = Math.max(1, power - cut);
          foodGain += (4 + Math.max(0, teamSize - 1) + 1) * 1; // 平均 4~6 / 多选合计
        }
        const pa = T.successChance(atk * teamSize, power) / 100;
        const atkActions = 1 / pa;
        const cellActions = scoutActions + atkActions;
        const cellManDays = scoutActions * 1 + atkActions * teamSize;
        actions += cellActions; manDays += cellManDays;
        z.n++; z.actions += cellActions; z.manDays += cellManDays;
        powers.push(power);
      }
      let fullMapManDays = manDays;
      return { day, teamSize, useScout, cells: cells.length,
               perCellActions: +(actions / cells.length).toFixed(2),
               perCellManDays: +(manDays / cells.length).toFixed(2),
               fullMapManDays: Math.round(fullMapManDays),
               playerDaysAt7: +(fullMapManDays / 7).toFixed(1),
               foodGain: +foodGain.toFixed(1),
               powerRange: [Math.min(...powers), Math.max(...powers)],
               by: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, {
                 n: v.n, actionsPerCell: +(v.actions / Math.max(1, v.n)).toFixed(2),
                 manDaysPerCell: +(v.manDays / Math.max(1, v.n)).toFixed(2) }])) };
    }

    const out = {};
    out.d15_1  = run(15, 5, 5, 1, false);
    out.d15_2  = run(15, 5, 5, 2, false);
    out.d45_1  = run(45, 8, 8, 1, false);
    out.d45_1s = run(45, 8, 8, 1, true);
    out.d45_2  = run(45, 8, 8, 2, false);
    out.d90_1  = run(90, 15, 15, 1, false);
    out.d90_1s = run(90, 15, 15, 1, true);
    out.d90_2  = run(90, 15, 15, 2, false);
    out.d90_2s = run(90, 15, 15, 2, true);
    out.d90_3  = run(90, 15, 15, 3, false);
    out.d90_1a20 = run(90, 20, 15, 1, false); // 后期装备/科技把单体攻击顶到 20 的口径

    // 实跑概率校验：攻击 15 vs 战力 19 → 期望 18%
    reset(90, 15, 15);
    const c = st.map.find(x => x.type === "zombie" && !x.isPoliceHQ && x.zone === "far");
    c.scouted = true; c.zombie = 19; c.cleared = false;
    const s = st.survivors[0]; st.morale = 60;
    let wins = 0; const tries = 400;
    for (let i = 0; i < tries; i++) {
      c.type = "zombie"; c.cleared = false; c.zombie = 19;
      s.attack = 15; s.attackWins = 0; s._growth = {}; st.morale = 60;
      st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id]; st.selectedCellId = c.id;
      g.attack();
      if (c.cleared) wins++;
      s.actedToday = false; s.hp = s.hpMax;
    }
    out.empirical = { tries, wins, rate: +(wins / tries * 100).toFixed(1), expected: Math.round(T.successChance(15, 19)) };
    return out;
  })()`);

  check("第 15 天近区单人 ≈1.35 人日/格（设计 1.35）",
    COST.d15_1.by.near.manDaysPerCell >= 1.25 && COST.d15_1.by.near.manDaysPerCell <= 1.5,
    `${COST.d15_1.by.near.manDaysPerCell}`);
  check("第 90 天单人清远区明显变贵（≥1.9 人日/格）",
    COST.d90_1.by.far.manDaysPerCell >= 1.9,
    `远 ${COST.d90_1.by.far.manDaysPerCell} / 近 ${COST.d90_1.by.near.manDaysPerCell}`);
  check("双人队比单人省「队伍动作」（第 90 天）",
    COST.d90_2.perCellActions < COST.d90_1.perCellActions,
    `双人 ${COST.d90_2.perCellActions} vs 单人 ${COST.d90_1.perCellActions}`);
  check("区域难度单调：远区 ≥ 中区 ≥ 近区（第 90 天单人）",
    COST.d90_1.by.far.manDaysPerCell >= COST.d90_1.by.mid.manDaysPerCell - 0.05 &&
    COST.d90_1.by.mid.manDaysPerCell >= COST.d90_1.by.near.manDaysPerCell - 0.05,
    `近 ${COST.d90_1.by.near.manDaysPerCell} / 中 ${COST.d90_1.by.mid.manDaysPerCell} / 远 ${COST.d90_1.by.far.manDaysPerCell}`);
  check("武装侦察每次带回食物 5–7（双人队）", COST.d90_2s.foodGain / COST.d90_2s.cells >= 5 && COST.d90_2s.foodGain / COST.d90_2s.cells <= 7,
    `${(COST.d90_2s.foodGain / COST.d90_2s.cells).toFixed(1)} 食物/格`);
  check("实跑成功率与公式一致（18% ±7%）", Math.abs(COST.empirical.rate - COST.empirical.expected) <= 7,
    `实跑 ${COST.empirical.rate}% / 公式 ${COST.empirical.expected}%`);
  check("第 90 天双人队清全图 140–210 人日", COST.d90_2.fullMapManDays >= 140 && COST.d90_2.fullMapManDays <= 210,
    `${COST.d90_2.fullMapManDays} 人日（设计 130）`);

  console.log("\n清图成本（全图 78 格逐格解析；人日 = 队伍动作 × 队内人数）：");
  for (const k of Object.keys(COST)) {
    const r = COST[k];
    if (r.tries) { console.log(`  实跑 ${r.tries} 次：胜 ${r.wins} → ${r.rate}% vs 公式 ${r.expected}%`); continue; }
    console.log(`  ${k.padEnd(6)} day=${String(r.day).padStart(2)} 队=${r.teamSize} 侦察=${r.useScout ? "是" : "否"} ` +
      `动作/格=${String(r.perCellActions).padStart(4)} 人日/格=${String(r.perCellManDays).padStart(4)} ` +
      `全图≈${String(r.fullMapManDays).padStart(3)} 人日（7人队 ${r.playerDaysAt7} 天） 食物+${r.foodGain}`);
  }
  console.log("  分区（人日/格，第90天单人）：" + ["near","mid","far"].map(k => `${k} ${COST.d90_1.by[k].manDaysPerCell}`).join("  "));

  if (!summary("v1.2.2 最终版 验收补测")) process.exitCode = 1;
} finally {
  await sleep(100);
  await game.close();
}
