// v1.2.2 最终版 · 收尾冒烟：版本号 / 菜单开关 / 12 天混合操作无 JS 异常 / 存档往返
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.2";
const GAME_FILE = process.env.GAME_FILE || "game_v1.2.2-final.html";

const game = await openGame({ dir: GAME_DIR, file: GAME_FILE, servePort: 8042, debugPort: 9372 });
const { check, summary } = createChecker();

try {
  await game.eval(`(() => {
    window.__errs = [];
    window.addEventListener("error", (e) => window.__errs.push(String(e.message || e.error || e)));
    window.addEventListener("unhandledrejection", (e) => window.__errs.push("rejection:" + String(e.reason)));
    return true;
  })()`);
  await game.clickStart();
  await sleep(300);

  const title = await game.eval(`(() => ({
    title: document.title,
    h1: (document.querySelector("h1") || {}).innerText || "",
    mask: getComputedStyle(document.getElementById("modal-mask")).display
  }))()`);
  check("页面标题/主标题显示 v1.2.2 最终版 / v1.3",
    /v1\.(2\.2|3)/i.test(title.title) && /v1\.(2\.2|3)/i.test(title.h1), `${title.title} ｜ ${title.h1.replace(/\n/g, " ")}`);
  check("开局剧情可关闭（遮罩已收起）", title.mask === "none", `mask=${title.mask}`);

  // ---------- 菜单开关：物品栏 / 指引 ----------
  const menus = await game.eval(`(() => {
    const g = window.__test.game;
    const opened = [];
    g.openInventory();
    opened.push({ name: "物品栏", open: getComputedStyle(document.getElementById("modal-mask")).display !== "none",
                  hasX: !!document.querySelector("#modal .modal-x") });
    g.closeModal();
    g.openTutorial();
    opened.push({ name: "指引", open: getComputedStyle(document.getElementById("modal-mask")).display !== "none",
                  hasX: !!document.querySelector("#modal .modal-x") });
    g.closeModal();
    return { opened, mask: getComputedStyle(document.getElementById("modal-mask")).display };
  })()`);
  check("物品栏 / 指引都能打开且有关闭入口",
    menus.opened.every(m => m.open && m.hasX) && menus.mask === "none",
    menus.opened.map(m => `${m.name}:打开=${m.open}/✕=${m.hasX}`).join("；"));

  // ---------- 12 天混合操作（侦察/搜刮/清除/下一天） ----------
  const play = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game, T = window.__test;
    st.food = 400; st.foodCapBase = 999; st.morale = 70; st.capacityBase = 20;
    st.eventNextIn = 999; st.siege = { nextIn: 99, wave: 0, activeGroups: [], extraNext: 0 };
    st.gameOver = null; st.noFoodDays = 0;
    st.survivors.forEach(s => { s.status = "ok"; s.hp = s.hpMax; s.task = null; s.actedToday = false; s.awayDays = 0; });
    const acts = { scout: 0, scavenge: 0, attack: 0 };
    for (let d = 0; d < 12; d++) {
      for (const s of st.survivors) {
        if (s.status !== "ok" || s.task || s.actedToday) continue;
        st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
        let c = st.map.find(x => x.type === "zombie" && !x.isPoliceHQ && !x.scouted &&
          (x.x === 4 || x.y === 4 || x.x === 3 || x.y === 3));
        if (c) { st.selectedCellId = c.id; g.scout(); acts.scout++; continue; }
        c = st.map.find(x => x.type !== "occupied" && x.cleared && (x.lootFood || 0) > 0);
        if (c) { st.selectedCellId = c.id; g.scavenge(); acts.scavenge++; continue; }
        c = st.map.find(x => x.type === "zombie" && !x.isPoliceHQ && !x.cleared);
        if (c) { st.selectedCellId = c.id; g.attack(); acts.attack++; continue; }
      }
      g.nextDay();
      if (st.gameOver) break;
    }
    return { acts, day: st.day, over: st.gameOver, errs: window.__errs.slice(),
             mask: getComputedStyle(document.getElementById("modal-mask")).display };
  })()`);
  check("12 天混合操作没有 JS 异常", play.errs.length === 0, play.errs.slice(0, 3).join(" | ") || "无异常");
  check("12 天正常推进、没有卡在弹窗", play.day >= 12 && play.mask === "none",
    `day=${play.day} mask=${play.mask} 操作=${JSON.stringify(play.acts)}`);

  // ---------- 存档往返 ----------
  const save = await game.eval(`(() => {
    const st = window.__test.state(), g = window.__test.game;
    st.ammo = 5; st.med = 3; // 无警局/医院时上限都是 5；超上限会被读档夹回，这里取上限内值
    g.saveGame(true);
    const savedDay = st.day;
    g.nextDay();
    g.loadGame();
    g.confirmLoad();
    const loaded = window.__test.state(); // loadGame 会整体替换 state，必须重新取
    return { savedDay, loadedDay: loaded.day, ammo: loaded.ammo, med: loaded.med,
             mask: getComputedStyle(document.getElementById("modal-mask")).display };
  })()`);
  check("存档往返：天数与消耗品都恢复",
    save.loadedDay === save.savedDay && save.ammo === 5 && save.med === 3 && save.mask === "none",
    `第 ${save.savedDay} 天 → ${save.loadedDay} 天；子弹 ${save.ammo}、药品 ${save.med}`);

  const errs = await game.eval(`window.__errs.slice()`);
  check("全程 0 个未捕获异常", errs.length === 0, errs.slice(0, 3).join(" | ") || "无");

  if (!summary("v1.2.2 最终版 收尾冒烟")) process.exitCode = 1;
} finally {
  await sleep(100);
  await game.close();
}
