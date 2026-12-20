// v1.2.2 最终版 · 事件后期（奖励递增 / 稀有池）+ 血清期尸潮
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8035, debugPort: 9365 });
const { check, summary } = createChecker();

try {
  await game.clickStart();

  // ---------- 后期事件：奖励随时长递增 ----------
  const harvest = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    st.day = 90; st.food = 0; st.foodCapBase = 999; st.morale = 50;
    g.eventChoice("harvest", "ok");
    return { food: st.food, log: (st.log[0] || {}).msg };
  })()`);
  check("第 90 天丰收 = 25 食物（10 + floor(90/30)×5）", harvest.food === 25, `${harvest.log}`);

  const harvest60 = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    st.day = 60; st.food = 0;
    g.eventChoice("harvest", "ok");
    return st.food;
  })()`);
  check("第 60 天丰收 = 20 食物", harvest60 === 20, `${harvest60}`);

  // ---------- 稀有事件效果 ----------
  const depot = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    st.day = 50; st.food = 0; st.foodCapBase = 999; st.med = 0;
    g.eventChoice("depot", "ok");
    return { food: st.food, med: st.med };
  })()`);
  check("废弃仓库：食物 +12、药品 +2", depot.food === 12 && depot.med === 2, `食物 ${depot.food} 药品 ${depot.med}`);

  const convoy = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    st.day = 50; st.food = 100; st.inventory = [];
    g.eventChoice("convoy", "yes");
    const eq = st.inventory[0];
    return { food: st.food, n: st.inventory.length, rarity: eq && eq.rarity, name: eq && eq.name };
  })()`);
  check("流浪车队：花 15 食物换 1 件精良装备", convoy.food === 85 && convoy.n === 1 && convoy.rarity === "high",
    `食物 ${convoy.food}、装备 ${convoy.name}`);

  const lost = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    st.day = 50; st.food = 200; st.foodCapBase = 999; st.inventory = [];
    st.survivors.forEach(s => { s.task = null; s.awayDays = 0; s.actedToday = false; s.hp = s.hpMax; s.status = "ok"; });
    g.eventChoice("lost", "ok");
    const away = st.survivors.filter(s => s.awayDays > 0);
    const busy = away.length ? !T.game.canAct ? null : null : null;
    const awayId = away[0] && away[0].id;
    const cand = away[0];
    const canActNow = cand ? (cand.actedToday || !!cand.task || cand.awayDays > 0) : null;
    for (let i = 0; i < 3; i++) g.nextDay();
    const back = st.survivors.find(s => s.id === awayId);
    return { nAway: away.length, awayDays: away[0] ? 3 : 0, backAway: back ? back.awayDays : null,
             inv: st.inventory.length, log: (st.log.find(l => /探路归来/.test(l.msg || "")) || {}).msg };
  })()`);
  check("失踪者 / 外出探路：3 天后带回装备", lost.nAway === 1 && lost.backAway === 0 && lost.inv >= 1,
    `外出 ${lost.nAway} 人；回来 ${lost.log || "无日志"}；库存 ${lost.inv}`);

  // ---------- 稀有池：第 40 天后才进池、约 30% ----------
  const pool = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    st.forceEvents = true; st.doctorEventDone = true; st.morale = 60;
    const rare = /废弃仓库|装备精良的流浪车队|执意外出探路/;
    function sample(day, n) {
      st.day = day;
      let hit = 0;
      for (let i = 0; i < n; i++) {
        window.__test.triggerRandomEvent();
        const t = document.getElementById("modal").innerText || "";
        if (rare.test(t)) hit++;
        g.closeModal();
      }
      return hit;
    }
    const early = sample(20, 40);
    const late = sample(90, 60);
    st.forceEvents = false;
    return { early, late };
  })()`);
  check("第 20 天抽不到稀有事件", pool.early === 0, `40 次抽到 ${pool.early}`);
  check("第 90 天稀有事件约 30%（60 次抽到 10–28）", pool.late >= 10 && pool.late <= 28, `60 次抽到 ${pool.late}`);

  // ---------- 血清期尸潮：边缘全清也能刷 ----------
  const serum = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    // 造研究所 + 把边缘全清成荒地（旧逻辑下 edgeCells 为空）
    let lab = st.map.find(c => c.type === "occupied" && c.building === "lab");
    if (!lab) {
      const c = st.map.find(x => !x.isBase && !x.isPoliceHQ && x.x > 0 && x.x < 8 && x.y > 0 && x.y < 8);
      c.type = "occupied"; c.building = "lab"; c.cleared = true; c.scouted = true; lab = c;
    }
    st.map.forEach(c => {
      const edge = c.x === 0 || c.y === 0 || c.x === 8 || c.y === 8;
      if (edge && !c.isPoliceHQ && c.type !== "occupied") { c.type = "ruin"; c.cleared = true; c.scouted = true; c.zombie = 0; }
    });
    st.day = 90; st.food = 500; st.foodCapBase = 999; st.morale = 60; st.gameOver = null; st.noFoodDays = 0;
    st.eventNextIn = 999; st.siege = { nextIn: 99, wave: 9, activeGroups: [], extraNext: 0 };
    st.tech.tower = 0;
    st.survivors.forEach(s => { s.status = "ok"; s.hp = s.hpMax; s.task = null; s.actedToday = false; s.awayDays = 0; });
    st.research.serum = { daysLeft: 5, totalDays: 10 };
    const edgeOccupied = st.map.filter(c => (c.x===0||c.y===0||c.x===8||c.y===8) && c.type === "occupied").length;
    g.nextDay();
    return { edgeOccupied, groups: st.siege.activeGroups.length,
             log: (st.log.find(l => /袭击研究所/.test(l.msg || "")) || {}).msg, serumLeft: st.research.serum ? st.research.serum.daysLeft : null };
  })()`);
  check("边缘全清时血清期仍能刷出僵尸", serum.groups >= 3, `刷出 ${serum.groups} 只；${serum.log}`);
  check("研究所在、血清进行中才会刷", /袭击研究所/.test(serum.log || ""), serum.log || "无日志");

  if (!summary("v1.2.2 最终版 事件后期/血清尸潮自检")) process.exitCode = 1;
} finally {
  await sleep(100);
  await game.close();
}
