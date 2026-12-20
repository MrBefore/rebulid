// 刀 4 验收：UI 交互（状态栏分组+日耗 / 断粮提醒 / 外出置灰 / 背包四模式 / 人员排序 / 卡片分组折叠 / 建筑面板防御 / 残骸橙边）
// 用法：$env:GAME_DIR="D:\Work\重建僵尸大陆\v1.3.1"; $env:GAME_FILE="game_v1.3.1.html"
//   node scripts/cdp_v131_knife4_ui_check.mjs
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const { check, summary } = createChecker();

// ---------- 测试模式：机制类 ----------
let game = await openGame({ query: "?test=1" });
let okA = false;
try {
  await game.clickStart();
  await game.eval(`(() => { window.__test.closeModal(); return true; })()`);

  // ① 状态栏分组 + 食物日耗
  const bar = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.day = 12; s.food = 20; s.morale = 70;
    t.renderAll();
    const el = document.getElementById("status-bar");
    const txt = el.innerText.replace(/\\s+/g, " ");
    const foodPill = [...el.querySelectorAll(".pill")].find(p => p.innerText.includes("食物"));
    const tops = new Set([...el.querySelectorAll(".pill")].map(p => Math.round(p.getBoundingClientRect().top)));
    return {
      seps: el.querySelectorAll(".bar-sep").length,
      hasNeed: /日耗\\s*−\\d+/.test(txt),
      need: t.calcDailyFoodNeed(),
      pillText: foodPill ? foodPill.innerText.replace(/\\s+/g, " ") : "",
      rows: tops.size,
      overflow: el.scrollWidth <= el.clientWidth + 1
    };
  })()`);
  check("① 状态栏分 4 组（3 条分隔线）", bar.seps === 3, `分隔线 ${bar.seps}`);
  check("① 食物行显示「日耗 −N」且与公式一致",
    bar.hasNeed && new RegExp(`日耗\\s*−${bar.need}`).test(bar.pillText), bar.pillText);
  check("① 状态栏仍是一行、不横向溢出", bar.rows === 1 && bar.overflow, `行数=${bar.rows} 溢出=${!bar.overflow}`);

  // ② 饥饿时食物 pill 标红
  const hungry = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.food = 1; t.renderAll();
    const foodPill = [...document.querySelectorAll("#status-bar .pill")].find(p => p.innerText.includes("食物"));
    return { cls: foodPill.className, need: t.calcDailyFoodNeed() };
  })()`);
  check("② 食物 < 日耗时食物 pill 标红", /bad/.test(hungry.cls), `${hungry.cls} need=${hungry.need}`);

  // ③ 外出探路：显示剩余天数、置灰、不可选
  const away = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    const sv = s.survivors.find(x => x.status !== "dead");
    sv.awayDays = 2; sv.actedToday = false; sv.task = null;
    s.selectedSurvivorIds = []; s.selectedSurvivorId = null;
    t.renderAll();
    const card = document.querySelector('.survivor-card[data-sid="' + sv.id + '"]');
    const before = { away: card.classList.contains("away"), tag: card.innerText.includes("外出探路(剩2天)"), said: card.innerText.includes("可行动") };
    card.click();
    return { before, selected: (t.state().selectedSurvivorIds || []).length, log: t.state().log[0].msg, name: sv.name };
  })()`);
  check("③ 外出人员显示「外出探路(剩N天)」且不再显示可行动",
    away.before.away === true && away.before.tag === true && away.before.said === false, JSON.stringify(away.before));
  check("③ 外出人员点不动（不选中，给提示）", away.selected === 0 && /探路/.test(away.log), away.log);

  // ④ 幸存者卡：属性三分组 + 装备折叠
  const card = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    const sv = s.survivors.find(x => x.status !== "dead");
    sv.awayDays = 0;
    sv.equipment = {
      weapon: { id: "eq_w", type: "weapon", weaponKind: "melee", rarity: "common", stats: { attack: 3 }, equippedBy: sv.id, name: "测试刀" },
      armor: null,
      other: { id: "eq_o", type: "other", rarity: "common", stats: { scout: 1 }, equippedBy: sv.id, name: "测试镜" }
    };
    t.renderAll();
    const el = document.querySelector('.survivor-card[data-sid="' + sv.id + '"]');
    const groups = [...el.querySelectorAll(".sg-label")].map(x => x.innerText.trim());
    const fold = el.querySelector(".equip-fold summary");
    return { groups, fold: fold ? fold.innerText.trim() : "", open: el.querySelector(".equip-fold").open };
  })()`);
  check("④ 属性分成 战斗/探索/后勤/状态 四行",
    JSON.stringify(card.groups) === JSON.stringify(["战斗", "探索", "后勤", "状态"]), JSON.stringify(card.groups));
  check("④ 装备折叠成「装备 2/3」且默认收起", card.fold === "装备 2/3" && card.open === false, `${card.fold} open=${card.open}`);

  // ⑤ 人员排序：按钮 + 姓名升降
  const sort = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    s.svSort = { key: "points", desc: true }; t.renderAll();
    const names = () => [...document.querySelectorAll(".survivor-name")].map(x => x.innerText.trim().split(" ")[0]);
    t.game.setSurvivorSort("name"); const up = names();
    t.game.setSurvivorSort("name"); const down = names();
    const btns = [...document.querySelectorAll("#sv-sort button")].map(b => b.innerText.trim());
    return { up, down, btns };
  })()`);
  check("⑤ 排序条有 技能点/行动/姓名 + 方向按钮",
    sort.btns.includes("技能点") && sort.btns.includes("行动") && sort.btns.includes("姓名"), JSON.stringify(sort.btns));
  const upOk = JSON.stringify(sort.up) === JSON.stringify([...sort.up].sort((a, b) => a.localeCompare(b, "zh-Hans-CN")));
  const downOk = JSON.stringify(sort.down) === JSON.stringify([...sort.down].sort((a, b) => b.localeCompare(a, "zh-Hans-CN")));
  check("⑤ 姓名排序可升可降", upOk && downOk, `升=${sort.up.join("/")} 降=${sort.down.join("/")}`);

  // ⑥ 背包四模式排序
  const inv = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    const mk = (id, type, kind, rarity, eqBy) => ({ id: "eq_k4_" + id, type, weaponKind: kind || undefined, rarity, stats: { attack: 3 }, equippedBy: eqBy || null, name: "测试装备" + id });
    s.inventory = [ mk(1,"other",null,"common",null), mk(2,"weapon","ranged","high",null), mk(3,"weapon","melee","common",null), mk(4,"armor",null,"high",null), mk(5,"weapon","melee","high",s.survivors[0].id) ];
    const order = () => [...document.querySelectorAll("#modal .inv-name")].map(x => x.innerText.trim());
    t.game.setInvSort("default"); const def = order();
    t.game.setInvSort("type"); const byType = order();
    t.game.setInvSort("rarity"); const byRar = order();
    t.game.setInvSort("equip"); const byEq = order();
    const tabs = [...document.querySelectorAll("#modal .inv-sort button")].map(b => b.innerText.trim());
    t.closeModal();
    return { def, byType, byRar, byEq, tabs };
  })()`);
  const num = (arr) => arr.map(s => (s.match(/(\d+)$/) || [])[1]).join("");
  check("⑥ 背包有 4 个排序页签", inv.tabs.length === 4, JSON.stringify(inv.tabs));
  check("⑥ 类别：近战→远程→防具→其他", num(inv.byType) === "35241" || num(inv.byType) === "32541", num(inv.byType));
  check("⑥ 稀有度：精良在前（2/4/5 在前，1/3 在后）",
    ["2", "4", "5"].every(x => num(inv.byRar).slice(0, 3).includes(x)) && num(inv.byRar).slice(3).split("").every(x => x === "1" || x === "3"),
    num(inv.byRar));
  check("⑥ 装备状态：未装备在前（已装备的 5 最后）", num(inv.byEq).endsWith("5"), num(inv.byEq));
  check("⑥ 默认：未装备在前 + 类型 + 稀有度", num(inv.def).endsWith("5"), num(inv.def));

  // ⑦ 建筑面板显示该格防御 + 残骸橙描边
  const panel = await game.eval(`(() => {
    const t = window.__test, s = t.state();
    const base = s.map.find(c => c.isBase);
    s.selectedCellId = base.id;
    t.renderAll();
    const info = document.getElementById("selection-info").innerText.replace(/\\s+/g, " ");
    const parts = t.cellDefParts(base);
    const cell2 = s.map.find(c => !c.isBase && !c.isPoliceHQ);
    cell2.type = "occupied"; cell2.building = "farm"; cell2.pendingRenovation = true;
    s.selectedCellId = cell2.id;
    t.renderAll();
    const info2 = document.getElementById("selection-info").innerText.replace(/\\s+/g, " ");
    const el = document.querySelector('.cell[data-cid="' + cell2.id + '"]');
    return { info, total: parts.total, base: parts.base, info2, border: getComputedStyle(el).borderColor };
  })()`);
  check("⑦ 建筑面板显示「防御 N（建筑 + 驻扎 + 科技）」",
    /防御/.test(panel.info) && panel.info.includes(`建筑 ${panel.base}`) && panel.info.includes("科技"), panel.info.slice(0, 130));
  check("⑦ 残骸格防御显示 0", /防御 0/.test(panel.info2), panel.info2.slice(0, 120));
  check("⑦ 残骸格橙色描边", panel.border === "rgb(217, 164, 65)", panel.border);

  okA = summary("刀 4（机制部分）");
} finally {
  await game.close();
}

// ---------- 真实模式：断粮确认框 ----------
const g2 = await openGame({ query: "" });
let okB = false;
try {
  const patchSave = async (food) => {
    await g2.eval(`(() => {
      const raw = localStorage.getItem("rebuild_zombie_land_v11");
      const d = JSON.parse(raw); const s = d.state;
      s.day = 8; s.food = ${food}; s.morale = 70; s.noFoodDays = 0;
      s.eventNextIn = 999; s.siege.nextIn = 999; s.siege.activeGroups = [];
      s.onboardDone = true; s.buildGuideDone = true; s.lastTutorialDay = 8; s.siegeTutorialShown = true;
      localStorage.setItem("rebuild_zombie_land_v11", JSON.stringify(d));
      return true;
    })()`);
  };
  const boot = async () => {
    await g2.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('继续存档')); if(b) b.click(); return !!b; })()`);
    await sleep(500);
  };
  await g2.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`);
  await sleep(600);
  await g2.eval(`window.game.nextDay()`);
  await sleep(400);

  await patchSave(1);
  await g2.reload(1500);
  await boot();
  await g2.eval(`document.getElementById("next-day-btn").click()`);
  await sleep(300);
  const short = await g2.eval(`(() => { const h = document.querySelector("#modal .modal-head h3"); const body = document.getElementById("modal").innerText; return { title: h ? h.innerText.trim() : "", need: /明天要吃/.test(body), bailuLine: /白露：粮仓/.test(body) }; })()`);
  check("⑧ 断粮时确认框有白露提醒",
    short.title.includes("确认进入下一天") && short.need && short.bailuLine, `弹窗=${short.title}`);

  await g2.eval(`window.game.closeModal()`);
  await g2.eval(`window.game.nextDay()`);
  await sleep(400);
  await patchSave(100);
  await g2.reload(1500);
  await boot();
  await g2.eval(`document.getElementById("next-day-btn").click()`);
  await sleep(300);
  const plenty = await g2.eval(`(() => { const h = document.querySelector("#modal .modal-head h3"); return { need: /明天要吃/.test(document.getElementById("modal").innerText), title: h ? h.innerText.trim() : "" }; })()`);
  check("⑧ 粮食充足时没有白露提醒", plenty.need === false, `弹窗=${plenty.title}`);

  okB = summary("刀 4（断粮提醒）");
} finally {
  await g2.close();
}

process.exitCode = okA && okB ? 0 : 1;
