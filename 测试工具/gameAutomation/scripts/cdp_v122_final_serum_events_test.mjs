// v1.2.2 最终版 · 血清尸潮（真实路径/刷怪/目标/中断）+ 后期事件边界
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.2";
const GAME_FILE = process.env.GAME_FILE || "game_v1.2.2-final.html";
const START = `(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`;

const game = await openGame({ dir: GAME_DIR, file: GAME_FILE, servePort: 8040, debugPort: 9370 });
const { check, summary } = createChecker();

try {
  await game.eval(START);
  await sleep(300);

  // ---------- 1. 真实路径：点「研制血清」后，尸潮有没有被接上 ----------
  const real = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    let lab = st.map.find(c => c.type === "occupied" && c.building === "lab");
    if (!lab) {
      const c = st.map.find(x => !x.isBase && !x.isPoliceHQ);
      c.type = "occupied"; c.building = "lab"; c.cleared = true; c.scouted = true; lab = c;
    }
    st.tech.done = {};
    T.techProjects.filter(p => !p.side).forEach(p => { st.tech.done[p.key] = true; });
    st.research = { totalOutput: 0, serum: null, completed: 25 };
    st.map.forEach(c => {
      const edge = c.x === 0 || c.y === 0 || c.x === 8 || c.y === 8;
      if (edge && !c.isPoliceHQ && c.type !== "occupied") { c.type = "ruin"; c.cleared = true; c.scouted = true; c.zombie = 0; }
    });
    st.day = 90; st.food = 500; st.foodCapBase = 999; st.morale = 60; st.gameOver = null; st.noFoodDays = 0;
    st.eventNextIn = 999; st.siege = { nextIn: 99, wave: 5, activeGroups: [], extraNext: 0 }; st.tech.tower = 0;
    // 后期真实配置：防御已练起来（否则 4 个新人会被 6 只 20 战力尸潮直接推平，跑不满 10 天）
    st.survivors.forEach(s => { s.status = "ok"; s.hp = s.hpMax; s.task = null; s.actedToday = false; s.awayDays = 0; s.research = 25; s.defense = 40; });
    const s = st.survivors[0];
    st.selectedCellId = lab.id; st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
    g.startSerumResearch();
    const started = !!(s.task && s.task.type === "serum");
    const globalSerum = st.research.serum;
    let hordeDays = 0, hordeLogs = [];
    for (let i = 0; i < 10; i++) {
      if (st.gameOver) break;
      const before = st.log.length;
      g.nextDay();
      const fresh = st.log.slice(0, Math.max(0, st.log.length - before)).map(l => l.msg || "");
      const hit = fresh.find(t => /袭击研究所/.test(t));
      if (hit) { hordeDays++; hordeLogs.push(hit); }
    }
    return { started, globalSerum, hordeDays, hordeLogs,
             over: st.gameOver, day: st.day,
             taskLeft: s.task ? s.task.daysLeft : null };
  })()`);
  check("真实路径：点「研制血清」开了 10 天任务", real.started === true, `task 剩余 ${real.taskLeft}`);
  check("真实路径：血清开始后 research.serum 被置上（尸潮计时器）", !!real.globalSerum,
    `research.serum=${JSON.stringify(real.globalSerum)}`);
  check("真实路径：10 天里每天都有血清尸潮", real.hordeDays >= 8,
    `10 天中出现 ${real.hordeDays} 天；日志样例：${real.hordeLogs[0] || "无"}`);
  check("真实路径：血清 10 天后科技通关", !!(real.over && real.over.win), `over=${JSON.stringify(real.over)}`);

  // ---------- 2. 手动挂上计时器后：数量 / 战力 / 日志 ----------
  await game.reload(1400);
  await game.eval(START);
  await sleep(200);
  const wave = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    let lab = st.map.find(c => c.type === "occupied" && c.building === "lab");
    if (!lab) {
      const c = st.map.find(x => !x.isBase && !x.isPoliceHQ);
      c.type = "occupied"; c.building = "lab"; c.cleared = true; c.scouted = true; lab = c;
    }
    st.map.forEach(c => {
      const edge = c.x === 0 || c.y === 0 || c.x === 8 || c.y === 8;
      if (edge && !c.isPoliceHQ && c.type !== "occupied") { c.type = "ruin"; c.cleared = true; c.scouted = true; c.zombie = 0; }
    });
    st.day = 90; st.food = 500; st.foodCapBase = 999; st.morale = 60; st.gameOver = null; st.noFoodDays = 0;
    st.eventNextIn = 999; st.siege = { nextIn: 99, wave: 5, activeGroups: [], extraNext: 0 }; st.tech.tower = 0;
    st.survivors.forEach(s => { s.status = "ok"; s.hp = s.hpMax; s.task = null; s.actedToday = false; s.awayDays = 0; });
    st.research.serum = { daysLeft: 10, totalDays: 10 };
    const counts = [], powers = [];
    for (let i = 0; i < 5; i++) {
      const before = st.log.length;
      st.siege.activeGroups = []; // 清场，只看当天新刷
      g.nextDay();
      const fresh = st.log.slice(0, Math.max(0, st.log.length - before)).map(l => l.msg || "");
      const m = fresh.find(t => /袭击研究所/.test(t));
      if (m) {
        const c = (m.match(/(\\d+) 只僵尸/) || [])[1];
        const p = (m.match(/单只战力 (\\d+)/) || [])[1];
        counts.push(+c); powers.push(+p);
      }
    }
    return { counts, powers, expectPower: [1,2,3,4,5].map(i => Math.round(3 + (st.day - 5 + i) / 10 + 5 * 1.5)) };
  })()`);
  check("血清尸潮每天 3–6 只", wave.counts.length >= 4 && wave.counts.every(n => n >= 3 && n <= 6), `数量 ${wave.counts.join("/")}`);
  check("血清尸潮战力 = round(3 + day/10 + wave×1.5)", wave.powers.length > 0 && wave.powers.every((p, i) => p === wave.expectPower[i]),
    `实测 ${wave.powers.join("/")}；期望 ${wave.expectPower.join("/")}`);

  // ---------- 3. 尸潮是否真的「直扑研究所」 ----------
  const pursuit = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    st.research.serum = null;
    // 研究所放 (0,8)，基地中心 (3,4)/(4,4)/(5,4)
    st.map.forEach(c => { if (!c.isBase && !c.isPoliceHQ) { c.type = "ruin"; c.building = null; c.cleared = true; c.zombie = 0; } });
    const labCell = st.map[72]; // (0,8)
    labCell.type = "occupied"; labCell.building = "lab";
    const labId = labCell.id;
    // 一只尸潮放在 (0,0)，目标写研究所
    const startId = 0;
    st.siege = { nextIn: 99, wave: 5, activeGroups: [{ cellId: startId, power: 5, kind: "normal", moveEvery: 1, moveTimer: 0, targetCellId: labId }], extraNext: 0 };
    st.day = 90; st.food = 500; st.foodCapBase = 999; st.morale = 60; st.gameOver = null; st.noFoodDays = 0; st.eventNextIn = 999;
    st.survivors.forEach(s => { s.status = "ok"; s.hp = s.hpMax; s.task = null; s.actedToday = false; s.awayDays = 0; });
    g.nextDay();
    const grp = st.siege.activeGroups[0];
    const cell = grp ? st.map[grp.cellId] : null;
    return { pos: cell ? [cell.x, cell.y] : null, lab: [0, 8], base: [3, 4] };
  })()`);
  check("血清尸潮应向研究所推进（第 1 步 x 应保持 0）",
    !!pursuit.pos && pursuit.pos[0] === 0,
    `尸潮到 ${JSON.stringify(pursuit.pos)}（研究所 (0,8)，基地 (3,4)）→ 实际朝基地走`);

  // ---------- 4. 研究所被攻破应中断血清 ----------
  const interrupt = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    const lab = st.map.find(c => c.type === "occupied" && c.building === "lab") || st.map[40];
    lab.type = "occupied"; lab.building = "lab";
    st.day = 95; st.food = 500; st.foodCapBase = 999; st.morale = 60; st.gameOver = null; st.noFoodDays = 0;
    st.eventNextIn = 999; st.siege = { nextIn: 99, wave: 5, activeGroups: [], extraNext: 0 };
    st.survivors.forEach(s => { s.status = "ok"; s.hp = s.hpMax; s.task = null; s.actedToday = false; s.awayDays = 0; });
    const s = st.survivors[0];
    s.task = { type: "serum", cellId: lab.id, daysLeft: 5, totalDays: 10 };
    s.actedToday = true; s.assignedCell = lab.id;
    st.research.serum = { daysLeft: 5, totalDays: 10 };
    // 模拟研究所被攻破
    lab.type = "zombie"; lab.building = null; lab.cleared = false; lab.zombie = 30;
    for (let i = 0; i < 2; i++) g.nextDay();
    return { serum: st.research.serum, task: s.task ? s.task.type : null, over: st.gameOver };
  })()`);
  check("研究所被攻破后血清应中断（research.serum 清空/任务取消）",
    interrupt.serum == null && interrupt.task == null,
    `research.serum=${JSON.stringify(interrupt.serum)}，幸存者任务=${interrupt.task}`);

  // ---------- 5. 后期事件边界 ----------
  await game.reload(1400);
  await game.eval(START);
  await sleep(200);
  const harvest = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    const out = {};
    [30, 60, 90, 120].forEach(d => { st.day = d; st.food = 0; st.foodCapBase = 999; g.eventChoice("harvest", "ok"); out[d] = st.food; });
    return out;
  })()`);
  check("丰收奖励随天数递增：30→15 / 60→20 / 90→25 / 120→30",
    harvest[30] === 15 && harvest[60] === 20 && harvest[90] === 25 && harvest[120] === 30, JSON.stringify(harvest));

  const rare = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    st.forceEvents = true; st.doctorEventDone = true; st.morale = 60;
    const re = /废弃仓库|装备精良的流浪车队|执意外出探路/;
    function sample(day, n) {
      st.day = day;
      let hit = 0;
      for (let i = 0; i < n; i++) {
        window.__test.triggerRandomEvent();
        if (re.test(document.getElementById("modal").innerText || "")) hit++;
        g.closeModal();
      }
      return hit;
    }
    const d39 = sample(39, 200);
    const d40 = sample(40, 300);
    st.forceEvents = false;
    return { d39, d40 };
  })()`);
  check("第 39 天抽不到稀有事件", rare.d39 === 0, `200 次抽到 ${rare.d39}`);
  check("第 40 天起稀有事件约 30%（300 次 70–120）", rare.d40 >= 70 && rare.d40 <= 120, `300 次抽到 ${rare.d40}`);

  const doctor = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    st.forceEvents = true; st.doctorEventDone = false; st.day = 25; st.morale = 60;
    st.food = 100; st.med = 5; st.foodCapBase = 999;
    st.survivors.forEach(s => { s.status = "ok"; s.hp = s.hpMax; s.task = null; s.actedToday = false; s.awayDays = 0; });
    window.__test.triggerRandomEvent();
    const txt = document.getElementById("modal").innerText;
    const before = st.survivors.length;
    g.eventChoice("doctor", "yes");
    const after = st.survivors.length;
    const doc = st.survivors.find(s => (s.traits || []).some(t => t.id === "doctor" && t.value === 2));
    st.forceEvents = false;
    return { txt: txt.replace(/\\n/g, " | ").slice(0, 80), before, after, food: st.food, med: st.med, doc: !!doc };
  })()`);
  check("第 25 天触发流浪医生（弹窗可读、花 15 食物 +2 药品获医生）",
    /流浪医生/.test(doctor.txt) && doctor.after === doctor.before + 1 && doctor.food === 85 && doctor.med === 3 && doctor.doc === true,
    `${doctor.txt}；人口 ${doctor.before}→${doctor.after}，食物 ${doctor.food}，药品 ${doctor.med}`);

  const notPause = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    st.forceEvents = true; st.doctorEventDone = true; st.morale = 60; st.day = 60;
    st.eventNextIn = 1; st.food = 300; st.foodCapBase = 999; st.gameOver = null; st.noFoodDays = 0;
    st.siege = { nextIn: 99, wave: 0, activeGroups: [], extraNext: 0 };
    st.survivors.forEach(s => { s.status = "ok"; s.hp = s.hpMax; s.task = null; s.actedToday = false; s.awayDays = 0; });
    const day0 = st.day;
    g.nextDay();
    const day1 = st.day;
    const modalOpen = getComputedStyle(document.getElementById("modal-mask")).display !== "none";
    const closeBtn = !!document.querySelector("#modal .modal-x");
    g.closeModal();
    const canActAfter = st.survivors.some(s => !s.actedToday && !s.task);
    st.forceEvents = false;
    return { day0, day1, modalOpen, closeBtn, canActAfter, modalAfter: getComputedStyle(document.getElementById("modal-mask")).display };
  })()`);
  check("事件弹窗不卡流程：当天照常推进、可关闭、关完还能行动",
    notPause.day1 === notPause.day0 + 1 && notPause.modalOpen && notPause.closeBtn && notPause.canActAfter &&
    notPause.modalAfter === "none",
    `day ${notPause.day0}→${notPause.day1}，弹窗=${notPause.modalOpen}，✕=${notPause.closeBtn}，关闭后=${notPause.modalAfter}`);

  if (!summary("v1.2.2 最终版 血清尸潮 / 后期事件补测")) process.exitCode = 1;
} finally {
  await sleep(100);
  await game.close();
}
