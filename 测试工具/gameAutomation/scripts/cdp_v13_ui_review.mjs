// v1.3 测试会话：UI 布局与交互流程巡检
// 阶段 1 真实模式（无 test=1）：开始界面 / 新手引导 / 三种分辨率布局
// 阶段 2 test=1：读取状态、指引页、改建菜单、物品栏、进驻事件、商人面板
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";
import fs from "node:fs";
import path from "node:path";

const SHOT_DIR = "D:\\Work\\重建僵尸大陆\\测试与截图";
const game = await openGame({ dir: process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.3", file: process.env.GAME_FILE || "game_v1.3.html", servePort: 8131, debugPort: 9431, query: "" });
const { check, summary } = createChecker();

const jsErrors = [];
game.cdp.ws.addEventListener("message", (ev) => {
  try {
    const m = JSON.parse(ev.data);
    if (m.method === "Runtime.exceptionThrown") jsErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  } catch {}
});

async function shot(name) {
  const r = await game.cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(r.data, "base64"));
}
async function layout() {
  return game.eval(`(() => {
    const sb = document.querySelector('.status-bar');
    const pills = [...document.querySelectorAll('.status-bar .pill')];
    const rows = new Set(pills.map(p => Math.round(p.getBoundingClientRect().top)));
    const map = document.querySelector('#map').getBoundingClientRect();
    const cont = document.querySelector('.container').getBoundingClientRect();
    return {
      vw: innerWidth, vh: innerHeight,
      bodyH: document.documentElement.scrollHeight, bodyW: document.documentElement.scrollWidth,
      headerH: Math.round(document.querySelector('header')?.getBoundingClientRect().height || 0),
      pillRows: rows.size, pillCount: pills.length,
      pillRightMax: Math.round(Math.max(...pills.map(p => p.getBoundingClientRect().right))),
      mapBottom: Math.round(map.bottom), mapRight: Math.round(map.right),
      contBottom: Math.round(cont.bottom),
      statusText: sb.innerText.replace(/\\s+/g, ' ')
    };
  })()`);
}
async function viewport(w, h) {
  await game.cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  return layout();
}

try {
  // ===== 阶段 1：真实模式 =====
  await sleep(250);
  await shot("v13_ui_0_start.png");
  const startModal = await game.eval(`(() => { const m = document.querySelector('#modal'); return {
    shown: getComputedStyle(document.querySelector('#modal-mask')).display !== 'none',
    hasStart: !!([...m.querySelectorAll('button')].find(x => x.innerText.includes('开始游戏') || x.innerText.includes('继续'))),
    acts: /幕一/.test(m.innerText),
    title: (m.querySelector('h3') || {}).innerText || '', hasX: !!m.querySelector('.modal-x') }; })()`);
  check("开始界面是开篇三幕第一屏（有翻页/开始按钮）", startModal.shown && startModal.hasStart && startModal.acts, JSON.stringify(startModal));

  await game.clickStart();
  await sleep(400);
  const onboard = await game.eval(`(() => { const tip = document.querySelector('#onboard-tip'); return {
    tip: !!tip, skip: !!tip && /跳过/.test(tip.innerText), text: tip ? tip.innerText.slice(0, 60) : '' }; })()`);
  await shot("v13_ui_1_onboard.png");
  check("开局新手引导出现且可跳过", onboard.tip && onboard.skip, JSON.stringify(onboard).slice(0, 140));
  await game.eval(`window.onboardSkip && window.onboardSkip()`);
  await sleep(200);

  const l1600 = await viewport(1600, 1000);
  await shot("v13_ui_2_1600x1000.png");
  check("1600×1000 无纵向溢出", l1600.bodyH <= l1600.vh + 1, `scrollH=${l1600.bodyH} vh=${l1600.vh}`);
  check("1600×1000 状态栏一行不溢出", l1600.pillRows === 1 && l1600.pillRightMax <= l1600.vw, `rows=${l1600.pillRows} right=${l1600.pillRightMax}/${l1600.vw}`);

  const l1366 = await viewport(1366, 768);
  await shot("v13_ui_3_1366x768.png");
  check("1366×768 无纵向溢出", l1366.bodyH <= l1366.vh + 1, `scrollH=${l1366.bodyH} vh=${l1366.vh} rows=${l1366.pillRows}`);
  check("1366×768 地图/右栏不出屏", l1366.mapBottom <= l1366.vh && l1366.contBottom <= l1366.vh + 1, `mapBottom=${l1366.mapBottom} contBottom=${l1366.contBottom}`);

  const l1920 = await viewport(1920, 1080);
  await shot("v13_ui_4_1920x1080.png");
  check("1920×1080 无溢出且状态栏一行", l1920.bodyH <= l1920.vh + 1 && l1920.pillRows === 1, `scrollH=${l1920.bodyH} rows=${l1920.pillRows}`);

  // ===== 阶段 2：test=1 模式（开测试钩子）=====
  await game.cdp.send("Page.navigate", { url: game.url + "?test=1" });
  await sleep(1400);
  await game.clickStart();
  await sleep(300);
  await game.eval(`window.onboardSkip && window.onboardSkip()`);
  await viewport(1600, 1000);

  const st = await game.eval(`(() => { const T = window.__test, s = T.state(); return {
    day: s.day, food: s.food, mat: s.mat, cap: T.matCap(), morale: s.morale,
    base: s.map.filter(c => c.isBase).map(c => c.building).sort().join(','),
    bar: s.map.some(c => c.type === 'occupied' && c.building === 'bar') }; })()`);
  check("开局 建材=8/25、心情=58、基地=住宿/仓库/瞭望塔、无酒吧",
    st.mat === 8 && st.cap === 25 && st.morale === 58 && st.base === "housing,warehouse,watchtower" && st.bar === false, JSON.stringify(st));
  check("状态栏含 🧱 建材 8/25", /建材\s*8\s*\/\s*25/.test(l1600.statusText), l1600.statusText.slice(0, 180));

  // 指引
  await game.eval(`game.openTutorial()`);
  await sleep(200);
  const tut = await game.eval(`(() => { const m = document.querySelector('#modal'); return { shown: getComputedStyle(document.querySelector('#modal-mask')).display !== 'none',
    hasV13: /地图与迷雾|尸潮与防御|搜刮与改建/.test(m.innerText), hasX: !!m.querySelector('.modal-x'), text: m.innerText.slice(0, 80) }; })()`);
  await shot("v13_ui_5_guide.png");
  check("指引弹窗含 v1.4 分条指引且有 ✕", tut.shown && tut.hasV13 && tut.hasX, JSON.stringify(tut).slice(0, 160));
  await game.eval(`game.closeModal()`);

  // 选人 + 选格
  const flow = await game.eval(`(() => {
    const card = document.querySelector('.survivor-card'); card.click();
    const c = window.__test.state().map.find(x => x.isBase && x.building === 'warehouse');
    document.querySelector('.cell[data-cid="' + c.id + '"]').click();
    return { selSurvivor: !!window.__test.state().selectedSurvivorId, panel: document.querySelector('#selection-info').innerText.replace(/\\n/g,' | ').slice(0, 260) };
  })()`);
  await shot("v13_ui_6_selection.png");
  check("选人+选格后右栏显示仓库信息", flow.selSurvivor && /仓库/.test(flow.panel), flow.panel.slice(0, 160));
  check("右侧面板有操作按钮", (await game.eval(`document.querySelectorAll('#selection-info button').length`)) > 0, flow.panel.replace(/\n/g, " | ").slice(0, 160));

  // 改建菜单
  const bm = await game.eval(`(() => {
    const T = window.__test, s = T.state();
    const c = s.map.find(x => x.isBase); c.type = 'occupied'; c.building = 'ruin'; c.pendingRenovation = false; c.cleared = true;
    s.selectedCellId = c.id; s.selectedSurvivorId = s.survivors.find(x => !x.actedToday).id; s.mat = 3;
    window.__test.renderAll(); game.openBuildMenu();
    const m = document.querySelector('#modal');
    return { shown: getComputedStyle(document.querySelector('#modal-mask')).display !== 'none', text: m.innerText.replace(/\\n/g,' | ').slice(0, 400),
      disabled: [...m.querySelectorAll('button[disabled]')].length, hasX: !!m.querySelector('.modal-x') };
  })()`);
  await shot("v13_ui_7_buildmenu.png");
  check("改建菜单标注「X 建材 · Y 天」并置灰不足项", bm.shown && /建材/.test(bm.text) && /天/.test(bm.text) && bm.disabled > 0, JSON.stringify({ shown: bm.shown, disabled: bm.disabled }).slice(0, 120));
  check("改建菜单可 ✕ 关闭", bm.hasX);
  await game.eval(`game.closeModal()`);

  // 物品栏
  const inv = await game.eval(`(() => { const b = [...document.querySelectorAll('header button')].find(x => x.innerText.includes('物品栏')); if (!b) return { err: 'no button' };
    b.click(); const m = document.querySelector('#modal'); return { shown: getComputedStyle(document.querySelector('#modal-mask')).display !== 'none', hasX: !!m.querySelector('.modal-x'), text: m.innerText.slice(0, 60) }; })()`);
  await shot("v13_ui_8_inventory.png");
  check("物品栏弹窗可开可关", inv.shown && inv.hasX, JSON.stringify(inv).slice(0, 120));
  await game.eval(`game.closeModal()`);

  // 进驻事件
  const ev = await game.eval(`(() => {
    const s = window.__test.state(); s.forceEvents = true; s.visitedEvents = {};
    const old = Math.random; Math.random = () => 0.1;
    window.__test.maybeTriggerEntryEvent('farm', s.map[0]);
    Math.random = old;
    const shown = getComputedStyle(document.querySelector('#modal-mask')).display !== 'none';
    const hasX = !!document.querySelector('#modal').querySelector('.modal-x');
    const title = document.querySelector('#modal').querySelector('h3')?.innerText || '';
    if (hasX) game.closeModal();
    return { shown, hasX, title, closed: getComputedStyle(document.querySelector('#modal-mask')).display === 'none' };
  })()`);
  check("进驻事件弹窗有 ✕ 且能关闭（不卡流程）", ev.shown && ev.hasX && ev.closed, JSON.stringify(ev));

  // 商人面板
  const merch = await game.eval(`(() => {
    const s = window.__test.state();
    const c = s.map.find(x => x.isBase);
    s.merchant = { cellId: c.id, day: 1, stock: [], traderId: null };
    s.food = 30; s.mat = 8; s.selectedCellId = c.id;
    s.selectedSurvivorId = s.survivors.find(x => !x.actedToday).id;
    window.__test.renderAll();
    const btn = [...document.querySelectorAll('#selection-info button')].find(x => x.innerText.includes('交易'));
    if (btn) btn.click();
    const m = document.querySelector('#modal');
    return { shown: getComputedStyle(document.querySelector('#modal-mask')).display !== 'none', text: m.innerText.replace(/\\n/g, ' | ').slice(0, 500) };
  })()`);
  check("商人面板出现建材买卖（只收食物）", merch.shown && /建材/.test(merch.text) && /食物/.test(merch.text), merch.text.slice(0, 260));

  check("全程无未捕获 JS 异常", jsErrors.length === 0, jsErrors.slice(0, 3).join(" / "));
  if (!summary("v1.3 UI 巡检")) process.exitCode = 1;
} finally {
  await game.close();
}
