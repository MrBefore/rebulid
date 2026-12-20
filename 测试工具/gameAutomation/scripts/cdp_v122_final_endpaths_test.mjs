// v1.2.2 最终版 · 结局正常路径补测：逃离（攻克总部）成功/失败、10 人上限、总部格 UI
// 目的：补上 cdp_endings_test.mjs 用作弊态验不出的「正常路径」部分。
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.2";
const GAME_FILE = process.env.GAME_FILE || "game_v1.2.2-final.html";

const game = await openGame({ dir: GAME_DIR, file: GAME_FILE, servePort: 8036, debugPort: 9366 });
const { check, summary } = createChecker();

const START = `(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`;

try {
  await game.eval(START);
  await sleep(300);

  // ---------- 总部格 UI：⭐ 图标、无「清除」、未侦察时「攻克总部」禁用 ----------
  const ui = await game.eval(`(() => {
    const st = window.__test.state(), T = window.__test;
    const h = st.map.find(c => c.isPoliceHQ);
    h.scouted = true; h.explored = true;
    st.selectedCellId = h.id; st.selectedSurvivorId = st.survivors[0].id; st.selectedSurvivorIds = [st.survivors[0].id];
    T.renderAll();
    const cellEl = document.querySelector('.cell[data-cid="' + h.id + '"]');
    const icon = cellEl ? cellEl.querySelector(".icon").innerText.trim() : null;
    // 再切回未侦察，测按钮禁用（邻居给可见度）
    h.scouted = false;
    const nb = [[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy]) => [h.x+dx, h.y+dy])
      .filter(([x,y]) => x >= 0 && x < 9 && y >= 0 && y < 9).map(([x,y]) => st.map[y*9+x])[0];
    if (nb) nb.scouted = true;
    T.renderAll();
    const btns = [...document.querySelectorAll("#selection-info button")].map(b => ({ t: b.innerText.trim(), d: b.disabled }));
    const assault = btns.find(b => b.t === "攻克总部");
    return { icon, hasClear: btns.some(b => b.t === "清除"), assault: assault || null };
  })()`);
  check("总部格地图图标为 ⭐", ui.icon === "⭐", `icon=${ui.icon}`);
  check("总部格没有「清除」按钮", ui.hasClear === false, "");
  check("未侦察时「攻克总部」按钮禁用", ui.assault && ui.assault.d === true, `按钮=${JSON.stringify(ui.assault)}`);

  // ---------- 逃离成功：12 人攻 15，只派 10 人，10 天通关 ----------
  const esc = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    st.gameOver = null; st.day = 1; st.food = 400; st.foodCapBase = 500; st.morale = 70;
    st.capacityBase = 20; // 住宿容量拉高，避免超员心情惩罚干扰计时
    st.survivors.forEach(s => {
      s.status = "ok"; s.hpMax = 30; s.hp = 30; s.attack = 15; s.defense = 5;
      s.task = null; s.actedToday = false; s.traits = [];
      s.equipment = { weapon: null, armor: null, other: null };
    });
    while (st.survivors.length < 12) {
      const s = JSON.parse(JSON.stringify(st.survivors[0]));
      s.id = "r" + st.survivors.length; s.name = "增援" + st.survivors.length;
      s.task = null; s.actedToday = false;
      st.survivors.push(s);
    }
    const h = st.map.find(c => c.isPoliceHQ);
    h.scouted = true; h.explored = true; h.zombie = 145; h.zombieMax = 145;
    st.selectedCellId = h.id;
    st.selectedSurvivorId = st.survivors[0].id;
    st.selectedSurvivorIds = st.survivors.slice(0, 3).map(s => s.id);
    T.renderAll();
    const btn = [...document.querySelectorAll("#selection-info button")].find(b => b.innerText.trim() === "攻克总部");
    const clicked = btn ? (btn.disabled ? "disabled" : (btn.click(), "clicked")) : "missing";
    const started = st.survivors.filter(s => s.task && s.task.type === "hq").length;
    const saved = Math.random; Math.random = () => 0.5; // 固定随机，保证 95/95/90 三段都过
    for (let i = 0; i < 10; i++) { if (!st.gameOver) g.nextDay(); }
    Math.random = saved;
    const modal = document.getElementById("modal").innerText.replace(/\\n/g, " | ");
    return { clicked, started, over: st.gameOver, day: st.day, modal: modal.slice(0, 80),
             logs: st.log.slice(0, 2).map(l => l.msg) };
  })()`);
  check("攻克总部可点击，且最多只派 10 人（12 人里选 10）", esc.clicked === "clicked" && esc.started === 10,
    `点击=${esc.clicked} 派出=${esc.started}`);
  check("逃离：攻克总部 10 天后胜利", !!(esc.over && esc.over.win) && /逃离/.test(esc.over.msg || ""),
    `msg=${esc.over && esc.over.msg} 弹窗=${esc.modal}`);
  check("逃离：从第 1 天出发展开任务，第 11 天结算（=10 天）", esc.day === 11, `day=${esc.day}`);
  check("逃离：日志出现「攻克警局总部」", esc.logs.some(l => /攻克/.test(l || "")), esc.logs.join(" | "));

  // ---------- 逃离失败：4 人攻 5（Σ20 < 81），10 天后失败并受伤 ----------
  await game.reload(1400);
  await game.eval(START);
  await sleep(200);
  const fail = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    st.gameOver = null; st.day = 1; st.food = 400; st.foodCapBase = 500; st.morale = 70;
    st.survivors.forEach(s => {
      s.status = "ok"; s.hpMax = 30; s.hp = 30; s.attack = 5; s.defense = 5;
      s.task = null; s.actedToday = false; s.traits = [];
    });
    const h = st.map.find(c => c.isPoliceHQ);
    h.scouted = true; h.explored = true; h.zombie = 145;
    st.selectedCellId = h.id; st.selectedSurvivorId = st.survivors[0].id;
    st.selectedSurvivorIds = [st.survivors[0].id];
    T.renderAll();
    const btn = [...document.querySelectorAll("#selection-info button")].find(b => b.innerText.trim() === "攻克总部");
    btn.click();
    const saved = Math.random; Math.random = () => 0.5;
    for (let i = 0; i < 10; i++) { if (!st.gameOver) g.nextDay(); }
    Math.random = saved;
    return { over: st.gameOver,
             hp: st.survivors.map(s => s.hp),
             logs: st.log.slice(0, 3).map(l => l.msg) };
  })()`);
  check("逃离失败：攻不破 81 不胜利", !fail.over, `over=${fail.over}`);
  check("逃离失败：全员受伤 -6（固定随机 rand(3,8)=6）", fail.hp.every(hp => hp === 24), `HP=${fail.hp.join("/")}`);
  check("逃离失败：日志写明需依次突破 81/120/145",
    fail.logs.some(l => /攻克总部失败/.test(l || "") && /81/.test(l || "")), fail.logs.join(" | "));

  // ---------- 武力：除总部外全占 → 市政厅 10 天 → 胜利 ----------
  await game.reload(1400);
  await game.eval(START);
  await sleep(200);
  const mil = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    st.gameOver = null; st.day = 1; st.food = 400; st.foodCapBase = 500; st.morale = 70;
    st.capacityBase = 20; st.cityhall = null; st.mat = 20;
    st.survivors.forEach(s => {
      s.status = "ok"; s.hpMax = 30; s.hp = 30; s.task = null; s.actedToday = false; s.traits = [];
      s.equipment = { weapon: null, armor: null, other: null };
    });
    st.map.forEach(c => {
      if (c.isBase) return;
      if (c.isPoliceHQ) { c.scouted = true; c.explored = true; return; }
      c.type = "occupied"; c.building = "ruin";
    });
    const base = st.map.find(c => c.isBase);
    st.selectedCellId = base.id; st.selectedSurvivorId = st.survivors[0].id;
    st.selectedSurvivorIds = [st.survivors[0].id];
    T.renderAll();
    const btn = [...document.querySelectorAll("#selection-info button")].find(b => b.innerText.includes("建造市政厅"));
    const clicked = btn ? (btn.disabled ? "disabled" : (btn.click(), "clicked")) : "missing";
    const started = !!st.cityhall;
    const saved = Math.random; Math.random = () => 0.5;
    for (let i = 0; i < 10; i++) { if (!st.gameOver) g.nextDay(); }
    Math.random = saved;
    const modal = document.getElementById("modal").innerText.replace(/\\n/g, " | ");
    return { clicked, started, over: st.gameOver, day: st.day, modal: modal.slice(0, 80) };
  })()`);
  check("除总部外全占（80/80）时出现「建造市政厅」并可建造",
    mil.clicked === "clicked" && mil.started === true, `点击=${mil.clicked} 已开始=${mil.started}`);
  check("武力：市政厅 10 天后胜利", !!(mil.over && mil.over.win) && /武力/.test(mil.over.msg || ""),
    `msg=${mil.over && mil.over.msg} 弹窗=${mil.modal}`);
  check("武力：第 11 天结算（=10 天）", mil.day === 11, `day=${mil.day}`);

  // ---------- 武力反例：少占 1 格（79/80）不能建 ----------
  await game.reload(1400);
  await game.eval(START);
  await sleep(200);
  const neg = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    st.gameOver = null; st.day = 1; st.food = 400; st.foodCapBase = 500; st.morale = 70;
    st.capacityBase = 20; st.cityhall = null;
    st.survivors.forEach(s => { s.status = "ok"; s.hp = 30; s.task = null; s.actedToday = false; });
    st.map.forEach(c => {
      if (c.isBase) return;
      if (c.isPoliceHQ) { c.scouted = true; c.explored = true; return; }
      c.type = "occupied"; c.building = "ruin";
    });
    const one = st.map.find(c => c.type === "occupied" && !c.isBase && !c.isPoliceHQ);
    one.type = "zombie"; one.cleared = false; one.scouted = true; one.zombie = 1;
    const base = st.map.find(c => c.isBase);
    st.selectedCellId = base.id; st.selectedSurvivorId = st.survivors[0].id;
    st.selectedSurvivorIds = [st.survivors[0].id];
    T.renderAll();
    const btn = [...document.querySelectorAll("#selection-info button")].find(b => b.innerText.includes("建造市政厅"));
    g.startCityhall();
    return { btn: !!btn, cityhall: !!st.cityhall, log: (st.log[0] || {}).msg || "" };
  })()`);
  check("少占 1 格（79/80）时不出现市政厅按钮", neg.btn === false, "");
  check("少占 1 格时 startCityhall 被拒且提示总部除外", neg.cityhall === false && /总部/.test(neg.log), neg.log);

  if (!summary("v1.2.2 最终版 结局正常路径补测")) process.exitCode = 1;
} finally {
  await sleep(100);
  await game.close();
}
