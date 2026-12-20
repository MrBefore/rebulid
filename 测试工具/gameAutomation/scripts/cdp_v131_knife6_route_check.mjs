// 刀 6 验收：攻城路线 SVG + M2/M3/M4/M6 机制首触
import { openGame, createChecker } from "./lib/cdpHarness.mjs";
const { check, summary } = createChecker();
const g = await openGame({ query: "?test=1" });
try {
  await g.clickStart();
  await g.eval(`(() => { window.__test.closeModal(); return true; })()`);

  // ① 路线：准备一个僵尸群 + 目标格
  const svg = await g.eval(`(() => {
    const t = window.__test, s = t.state();
    s.day = 30;
    const free = s.map.filter(c => !c.isBase && c.type !== "occupied");
    const target = s.map.find(c => c.isBase);
    const start = free[0];
    s.siege.activeGroups = [{ cellId: start.id, power: 8, moveEvery: 1, moveTimer: 0, targetCellId: target.id }];
    t.renderAll();
    const svg = document.getElementById("siege-svg");
    const line = svg.querySelector(".siege-line");
    const pulse = svg.querySelector(".siege-pulse");
    const wrap = document.querySelector(".map-wrap").getBoundingClientRect();
    const d = line ? line.getAttribute("d") : null;
    const x1 = line ? +line.getAttribute("x1") : -1, y1 = line ? +line.getAttribute("y1") : -1;
    const x2 = line ? +line.getAttribute("x2") : -1, y2 = line ? +line.getAttribute("y2") : -1;
    return {
      hasLine: !!line, dash: line ? getComputedStyle(line).strokeDasharray : "",
      marker: line ? line.getAttribute("marker-end") : "",
      hasPulse: !!pulse, pulseR: pulse ? pulse.getAttribute("r") : null,
      inside: x1 > 0 && y1 > 0 && x2 < wrap.width && y2 < wrap.height,
      moved: Math.abs(x2 - x1) + Math.abs(y2 - y1) > 10
    };
  })()`);
  check("① 攻城路线：虚线 + 箭头 marker + 目标脉冲", svg.hasLine && svg.dash === "6px, 5px" && svg.marker && svg.hasPulse, JSON.stringify(svg));
  check("① 路线坐标落在面板内且首尾不同", svg.inside && svg.moved, JSON.stringify(svg));

  // ② 无攻城群时清空
  const empty = await g.eval(`(() => { const t = window.__test, s = t.state(); s.siege.activeGroups = []; t.renderAll(); return document.getElementById("siege-svg").innerHTML.length; })()`);
  check("② 没有攻城群时覆盖层清空", empty === 0, `innerHTML 长度 ${empty}`);

  // ③ M3 路线首触（只一次）
  const m3 = await g.eval(`(() => {
    const t = window.__test, s = t.state();
    s.mechanicSiegePathShown = false;
    t.maybeExplainSiegePath();
    const title = (document.querySelector("#modal .modal-head h3") || {}).innerText || "";
    const flag = s.mechanicSiegePathShown;
    t.closeModal(); t.maybeExplainSiegePath();
    return { title: title.trim(), flag, second: document.getElementById("modal").innerHTML.length };
  })()`);
  check("③ M3 攻城路线首触（剧情卡）且只弹一次",
    m3.title.includes("攻城路线") && m3.flag === true && m3.second === 0, JSON.stringify(m3));

  // ④ M4 翻新首触
  const m4 = await g.eval(`(() => {
    const t = window.__test, s = t.state();
    s.mechanicRenovateShown = false;
    const cell = s.map.find(c => !c.isBase && !c.isPoliceHQ);
    cell.type = "occupied"; cell.building = "farm"; cell.pendingRenovation = true;
    t.maybeExplainRenovate(cell);
    const title = (document.querySelector("#modal .modal-head h3") || {}).innerText || "";
    return { title: title.trim(), flag: s.mechanicRenovateShown, body: document.getElementById("modal").innerText.includes("2/4/6 建材") };
  })()`);
  check("④ M4 翻新首触（含 2/4/6 成本说明）", m4.title.includes("残骸翻新") && m4.flag && m4.body, JSON.stringify(m4));

  // ⑤ M2 建材不足：按钮 aria-disabled + 点一下弹卡
  const m2 = await g.eval(`(() => {
    const t = window.__test, s = t.state();
    t.closeModal();
    s.mechanicMaterialShown = false;
    const cell = s.map.find(c => !c.isBase && !c.isPoliceHQ);
    cell.type = "occupied"; cell.building = "farm"; cell.pendingRenovation = true;
    s.mat = 0; s.selectedCellId = cell.id; s.selectedSurvivorId = s.survivors[0].id;
    s.survivors[0].actedToday = false; s.survivors[0].task = null;
    t.renderAll();
    const btn = [...document.querySelectorAll("#selection-info button")].find(b => b.innerText.includes("翻新"));
    const aria = btn ? btn.getAttribute("aria-disabled") : null;
    const dis = btn ? btn.disabled : null;
    if (btn) btn.click();
    const title = (document.querySelector("#modal .modal-head h3") || {}).innerText || "";
    return { aria, dis, title: title.trim(), flag: s.mechanicMaterialShown };
  })()`);
  check("⑤ M2 建材不足按钮可点（aria-disabled 而非 disabled）", m2.aria === "true" && m2.dis === false, JSON.stringify(m2));
  check("⑤ M2 点击弹「建材不够」说明", m2.title.includes("建材不够") && m2.flag === true, JSON.stringify(m2));

  // ⑥ M6 血清首触
  const m6 = await g.eval(`(() => {
    const t = window.__test, s = t.state();
    t.closeModal();
    s.mechanicSerumShown = false;
    t.maybeExplainSerum();
    const title = (document.querySelector("#modal .modal-head h3") || {}).innerText || "";
    const body = document.getElementById("modal").innerText;
    return { title: title.trim(), flag: s.mechanicSerumShown, hasWave: /3~6/.test(body), hasStart: /开始研制/.test(body) };
  })()`);
  check("⑥ M6 血清首触（10 天/尸潮/开始研制）",
    m6.title.includes("血清研制") && m6.flag && m6.hasWave && m6.hasStart, JSON.stringify(m6));

  const ok = summary("刀 6 攻城路线与机制首触");
  process.exitCode = ok ? 0 : 1;
} finally { await g.close(); }
