// v1.5.0 M2 检查（10/11/13/14/15/16/18、08 保底）
// 用法：node scripts/cdp_v150_m2_check.mjs
import fs from "fs";
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const HTML_PATH = "D:\\Work\\重建僵尸大陆\\v1.5.0\\game_v1.5.0.html";
const game = await openGame({
  dir: "D:\\Work\\重建僵尸大陆\\v1.5.0",
  file: "game_v1.5.0.html",
  servePort: 8053, debugPort: 9393, query: "?test=1&seed=20261228"
});
const { check, summary } = createChecker();
try {
  // ---------- 静态 ----------
  const src = fs.readFileSync(HTML_PATH, "utf8");
  check("11 所有食物入账走 gainFood（无残留 Math.min(foodCap(), state.food +）",
    !src.includes("Math.min(foodCap(), state.food +") && src.includes("function gainFood(") && src.includes("溢出丢弃"),
    "残留数：" + (src.match(/Math\.min\(foodCap\(\), state\.food \+/g) || []).length);
  check("13 伐木 1+floor(建造×0.2)、废墟搜刮 2+floor(建造×0.4) 未变",
    src.includes('const mat = 1 + Math.floor(effectiveStat(s, "construction") * 0.2);') &&
    src.includes('const mat = 2 + Math.floor(effectiveStat(s, "construction") * 0.4);'),
    "两处公式存在");
  check("14 河流生成函数与 newGame 调用存在；L4 文案已加入河流",
    src.includes("function carveRivers(") && src.includes("carveRivers(map);") &&
    src.includes("外圈还有林带、水道和水塘") && src.includes("林带、水道与水塘") &&
    src.includes("外圈有林带、水道和水塘") && src.includes("林带和河流") &&
    src.includes("河流可直接垂钓"),
    "林带/水道/河流文案：" + (src.match(/林带[、和]?(水道|河流)/g) || []).length);
  check("18 刷点过滤排除废墟/已清除/河流；普通新刷组带 freshSpawn",
    /function siegeSpawnCells\(\)[\s\S]{0,400}c\.type !== "river" && !c\.cleared && !isControlled\(c\)/.test(src) &&
    src.includes("freshSpawn: true") && src.includes("if (g.freshSpawn)"),
    "过滤与首夜跳过均存在");
  check("10/16 商人分档/分页/引导卡/交换上限代码存在",
    src.includes("const MERCHANT_LEVEL_SPEC") && src.includes("MERCHANT_EXCHANGE_LIMIT = 8") &&
    src.includes("MERCHANT_PAGE_TIPS") && src.includes('key !== "merchant"'),
    "分档/上限/引导键抑制存在");
  check("08/16 L1 建筑格搜刮保底（手册 + +1研究饰品）已写入",
    src.includes('state.buildingScavengeCount === 1') && src.includes("l1Trinket: true") &&
    src.includes("if (CURRENT_LEVEL === 1 && state.buildingScavengeCount >= 2 && !state.l1CharmGiven)"),
    "保底两个分支存在");

  // 页面 helper
  await game.eval(`(() => {
    window.__m2 = {
      ring(st){
        const map = st.map, W = Math.round(Math.sqrt(map.length)), ring = [];
        for (let x = 0; x < W; x++) ring.push(map[x]);
        for (let y = 1; y < W; y++) ring.push(map[y * W + W - 1]);
        for (let x = W - 2; x >= 0; x--) ring.push(map[(W - 1) * W + x]);
        for (let y = W - 2; y >= 1; y--) ring.push(map[y * W]);
        return ring;
      },
      riverRuns(st){
        const ring = this.ring(st), n = ring.length;
        let start = ring.findIndex(c => c.type !== "river");
        if (start < 0) start = 0;
        const out = []; let cur = 0;
        for (let i = 0; i < n; i++) {
          const c = ring[(start + i) % n];
          if (c.type === "river") cur++;
          else if (cur) { out.push(cur); cur = 0; }
        }
        if (cur) out.push(cur);
        return out;
      },
      W(st){ return Math.round(Math.sqrt(st.map.length)); },
      coreOf(st){ return window.__test.levelCfg(st.levelId).core; },
      fresh(level){
        const T = window.__test;
        T.closeModal(); T.clearPendingHints();
        const st = T.newGame(level || 1, { team: "official" });
        T.resetGuideProgress();
        return st;
      },
      select(s){
        const st = window.__test.state();
        s.actedToday = false; s.task = null; s.awayDays = 0;
        st.selectedSurvivorId = s.id; st.selectedSurvivorIds = [s.id];
      },
      modal(){
        const mask = document.getElementById("modal-mask");
        return (mask && mask.style.display !== "none") ? document.getElementById("modal").textContent : "";
      },
      closeAll(){ const T = window.__test; T.closeModal(); T.clearPendingHints(); },
      edgeCell(st){
        const core = this.coreOf(st);
        return st.map.find(c => (c.x === 1 || c.x === core || c.y === 1 || c.y === core) &&
          c.type === "zombie" && !c.isBase && !window.__test.isControlled(c));
      }
    };
  })()`);

  // ---------- 14：五关河流 ----------
  const rivers = await game.eval(`(() => {
    const T = window.__test, M = window.__m2, out = [];
    for (let lv = 1; lv <= 5; lv++) {
      M.fresh(lv);
      const st = T.state(), ring = M.ring(st), runs = M.riverRuns(st), W = M.W(st);
      out.push({
        lv,
        river: st.map.filter(c => c.type === "river").length,
        outer: ring.length,
        target: Math.max(6, Math.round(ring.length * 0.25)),
        runs,
        coreRivers: st.map.filter(c => c.type === "river" && !(c.x === 0 || c.y === 0 || c.x === W - 1 || c.y === W - 1)).length,
        hidden: ring.every(c => T.visibilityOf(c) === "hidden")
      });
    }
    return out;
  })()`);
  check("14 五关外圈河流数量 = max(6, 25%) 且全在外圈",
    rivers.every(r => r.river === r.target && r.coreRivers === 0),
    JSON.stringify(rivers.map(r => [r.lv, r.river, r.target, r.coreRivers])));
  check("14 每关河段 2~3 段、每段 3~6 格、全在外圈",
    rivers.every(r => r.runs.length >= 2 && r.runs.length <= 3 && r.runs.every(n => n >= 3 && n <= 6)),
    JSON.stringify(rivers.map(r => [r.lv, r.runs])));
  check("14/15 开局外圈全不可见、核心无河",
    rivers.every(r => r.hidden),
    JSON.stringify(rivers.map(r => r.hidden)));

  // ---------- 15：灰显与废墟 ----------
  const grey = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1);
    const st = T.state(), W = M.W(st), ring = M.ring(st);
    const before = ring.map(c => T.visibilityOf(c));
    st.map.forEach(c => { if (c.x >= 1 && c.x <= W - 2 && c.y >= 1 && c.y <= W - 2) c.scouted = true; });
    T.renderAll();
    const vis = ring.map(c => T.visibilityOf(c));
    const rv = ring.find(c => c.type === "river"), fo = ring.find(c => c.type === "forest");
    const rvEl = document.querySelector('.cell[data-cid="' + rv.id + '"]');
    const foEl = document.querySelector('.cell[data-cid="' + fo.id + '"]');
    const ruin = st.map.find(c => c.type === "ruins");
    return {
      beforeAll: before.every(v => v === "hidden"),
      allGrey: vis.every(v => v === "grey"),
      greyDom: document.querySelectorAll(".cell.grey").length,
      ringN: ring.length,
      ruinsDom: document.querySelectorAll(".cell.ruins").length,
      coreRuins: st.map.filter(c => c.type === "ruins").length,
      riverName: rvEl.querySelector(".name").textContent, riverMeta: rvEl.querySelector(".meta").textContent,
      forestName: foEl.querySelector(".name").textContent, forestMeta: foEl.querySelector(".meta").textContent,
      ruinVis: ruin ? T.visibilityOf(ruin) : null,
      riverClass: rvEl.className, hiddenClass: ring.find(c => before[ring.indexOf(c)] === "hidden") ? "" : ""
    };
  })()`);
  check("15 核心邻格侦察后外圈森林/河流置灰（DOM .cell.grey 覆盖外圈）",
    grey.beforeAll && grey.allGrey && grey.greyDom === grey.ringN,
    JSON.stringify({ beforeAll: grey.beforeAll, allGrey: grey.allGrey, greyDom: grey.greyDom, ringN: grey.ringN }));
  check("15 灰显格仍显示地形名/用途（河流可垂钓、森林可伐木）",
    grey.riverName === "河流" && grey.riverMeta === "可垂钓" &&
    grey.forestName === "树林" && grey.forestMeta === "可伐木",
    JSON.stringify([grey.riverName, grey.riverMeta, grey.forestName, grey.forestMeta]));
  check("15 核心废墟仍为 ruins（不被灰显吞掉）",
    grey.ruinVis === "ruins" && grey.ruinsDom === grey.coreRuins && grey.coreRuins > 0,
    JSON.stringify({ ruinVis: grey.ruinVis, ruinsDom: grey.ruinsDom, coreRuins: grey.coreRuins }));

  // ---------- 14：河流只能垂钓 ----------
  const riverFish = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1);
    const st = T.state(), W = M.W(st);
    st.map.forEach(c => { if (c.x >= 1 && c.x <= W - 2 && c.y >= 1 && c.y <= W - 2) c.scouted = true; });
    const c = st.map.find(c => c.type === "river");
    const s = st.survivors[0]; M.select(s);
    st.selectedCellId = c.id; T.renderAll();
    const html = document.getElementById("selection-info").textContent;
    window.game.riverFish();
    const task = s.task ? { type: s.task.type, cellId: s.task.cellId, daysLeft: s.task.daysLeft, totalDays: s.task.totalDays } : null;
    const label = s.task ? T.taskLabel(s.task) : "";
    const expected = 5 + Math.floor(T.effectiveStat(s, "scout") * 0.6);
    st.food = 20; st.log = []; s.task.daysLeft = 1;
    window.game.nextDay();
    const logs = st.log.map(x => x.msg).join(" | ");
    return {
      html, task, label, expected,
      harvestLog: logs.includes("垂钓收获 " + expected + " 食物"),
      explorable: T.isExplorable(c), controlled: T.isControlled(c),
      hasScout: html.includes("侦察（"), hasClear: html.includes("清除（"),
      hasOccupy: html.includes("占领"), hasRenovate: html.includes("改建"),
      hasLog: html.includes("伐木"), hasHunt: html.includes("狩猎"),
      hasFishBtn: html.includes("垂钓（2天）")
    };
  })()`);
  check("14 河流只可垂钓：无侦察/清除/占领/改建/伐木/狩猎，isExplorable/isControlled 为 false",
    riverFish.explorable === false && riverFish.controlled === false &&
    !riverFish.hasScout && !riverFish.hasClear && !riverFish.hasOccupy && !riverFish.hasRenovate &&
    !riverFish.hasLog && !riverFish.hasHunt && riverFish.hasFishBtn,
    JSON.stringify({ ...riverFish, html: undefined }));
  check("14 河流垂钓 2 天，得 5+floor(侦察×0.6) 食物，任务名显示垂钓",
    riverFish.task && riverFish.task.type === "fish" && riverFish.task.daysLeft === 2 &&
    riverFish.task.totalDays === 2 && riverFish.label.includes("垂钓") &&
    riverFish.harvestLog,
    JSON.stringify({ task: riverFish.task, label: riverFish.label, expected: riverFish.expected, harvestLog: riverFish.harvestLog }));

  // ---------- 13：伐木公式 ----------
  const forest = await game.eval(`(() => {
    const T = window.__test, M = window.__m2, out = [];
    for (const name of ["木匠陈", "铁牛"]) {
      M.fresh(1);
      const st = T.state(), W = M.W(st);
      st.map.forEach(c => { if (c.x >= 1 && c.x <= W - 2 && c.y >= 1 && c.y <= W - 2) c.scouted = true; });
      const c = st.map.find(c => c.type === "forest");
      const s = st.survivors.find(x => x.name.includes(name)); M.select(s);
      st.selectedCellId = c.id; T.renderAll();
      const stat = T.effectiveStat(s, "construction");
      const expected = 1 + Math.floor(stat * 0.2);
      window.game.forestLog();
      const assigned = s.task ? s.task.type : null;
      s.task.daysLeft = 1; st.mat = 0; st.log = [];
      window.game.nextDay();
      const logs = st.log.map(x => x.msg);
      out.push({ name, stat, expected, assigned, found: logs.some(m => m.includes("伐木获得 " + expected + " 建材")) });
    }
    return out;
  })()`);
  check("13 伐木 2 天得 1+floor(建造×0.2) 建材（陈=5、普通=1）",
    forest.every(f => f.assigned === "log" && f.found && f.expected === (f.name === "木匠陈" ? 2 : 1)),
    JSON.stringify(forest));

  // ---------- 11：食物入账与溢出 ----------
  const overflow = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1);
    const st = T.state();
    st.food = T.foodCap() - 3; st.log = [];
    const ret = T.gainFood(10, "测试");
    const helper = { ret, food: st.food, cap: T.foodCap(), warn: st.log.some(x => x.msg.includes("溢出丢弃 7")) };
    M.fresh(1);
    const st2 = T.state(), s = st2.survivors[0]; M.select(s);
    const c = st2.map.find(x => !x.isBase && x.type === "zombie");
    Object.assign(c, { scouted: true, cleared: true, zombie: 0, lootFood: 100, building: null, damaged: false, searchCount: 0 });
    st2.selectedCellId = c.id;
    st2.food = T.foodCap() - 2; st2.log = [];
    const before = st2.food;
    window.game.scavenge();
    const logs = st2.log.map(x => x.msg);
    return { helper, scav: {
      before, after: st2.food, cap: T.foodCap(), got: st2.food - before,
      hasGot: logs.some(m => m.includes("获得 2 食物")),
      hasWarn: logs.some(m => m.includes("粮仓已满（50）") && m.includes("溢出丢弃 6"))
    } };
  })()`);
  check("11 gainFood 返回实际入账并提示溢出",
    overflow.helper.ret === 3 && overflow.helper.food === overflow.helper.cap && overflow.helper.warn,
    JSON.stringify(overflow.helper));
  check("11 搜刮食物溢出时日志写实际值 + 溢出丢弃",
    overflow.scav.got === 2 && overflow.scav.after === overflow.scav.cap && overflow.scav.hasGot && overflow.scav.hasWarn,
    JSON.stringify(overflow.scav));

  // ---------- 10：商人分档库存 ----------
  const stock = await game.eval(`(() => {
    const T = window.__test, M = window.__m2, out = {};
    for (let lv = 1; lv <= 5; lv++) {
      M.fresh(lv);
      T.spawnMerchant();
      const m = T.state().merchant;
      out[lv] = m ? {
        n: m.stock.length,
        cnt: m.stock.reduce((o, it) => { o[it.eq.type] = (o[it.eq.type] || 0) + 1; return o; }, {}),
        spec: T.MERCHANT_LEVEL_SPEC[lv].counts
      } : null;
    }
    return out;
  })()`);
  const stockExpect = { 1: 3, 2: 4, 3: 4, 4: 5, 5: 6 };
  check("10 商人每关库存 3/4/4/5/6 件且类别分档正确",
    Object.keys(stock).every(lv => stock[lv] && stock[lv].n === stockExpect[lv] &&
      JSON.stringify(stock[lv].cnt) === JSON.stringify(stock[lv].spec) &&
      JSON.stringify(stock[lv].spec) === JSON.stringify(
        lv === "1" ? { weapon: 1, armor: 1, other: 1 } :
        lv === "2" || lv === "3" ? { weapon: 1, armor: 1, other: 2 } :
        lv === "4" ? { weapon: 2, armor: 1, other: 2 } : { weapon: 2, armor: 2, other: 2 })),
    JSON.stringify(stock));

  // ---------- 10：概率与价格区间 ----------
  const samples = await game.eval(`(() => {
    const T = window.__test, M = window.__m2, out = {};
    for (let lv = 1; lv <= 5; lv++) {
      M.fresh(lv);
      const rec = { rarity: { common: 0, high: 0 }, ranged: 0, price: {} };
      for (let i = 0; i < 300; i++) {
        for (const type of ["weapon", "armor", "other"]) {
          const it = T.makeMerchantItem(type, 100);
          const r = it.eq.rarity, key = type + "|" + r;
          const p = rec.price[key] || (rec.price[key] = { min: 999, max: 0, n: 0 });
          p.min = Math.min(p.min, it.price); p.max = Math.max(p.max, it.price); p.n++;
          rec.rarity[r]++;
          if (type === "weapon" && it.eq.weaponKind === "ranged") rec.ranged++;
        }
      }
      out[lv] = rec;
    }
    return out;
  })()`);
  const rangeOk = (rec) => Object.entries(rec.price).every(([k, p]) => {
    const [type, rarity] = k.split("|");
    const lo = rarity === "high" ? (type === "other" ? 11 : 22) : (type === "other" ? 6 : 11);
    const hi = rarity === "high" ? (type === "other" ? 17 : 34) : (type === "other" ? 8 : 17);
    return p.min >= lo && p.max <= hi;
  });
  check("10 新买入价区间：普通武防 11~17、普通其他 6~8、精良武防 22~34、精良其他 11~17",
    Object.values(samples).every(rangeOk),
    JSON.stringify(Object.fromEntries(Object.entries(samples).map(([lv, r]) => [lv, r.price]))));
  check("10 分档概率：L1 无远程、L2 无精良、L3~L5 有精良，L2 起有远程",
    samples[1].ranged === 0 && samples[1].rarity.high === 0 &&
    samples[2].rarity.high === 0 && samples[2].ranged > 0 &&
    samples[3].rarity.high > 0 && samples[4].rarity.high > 0 && samples[5].rarity.high > 0 &&
    samples[3].ranged > 0 && samples[4].ranged > 0 && samples[5].ranged > 0,
    JSON.stringify(Object.fromEntries(Object.entries(samples).map(([lv, r]) => [lv, { high: r.rarity.high, ranged: r.ranged }]))));

  // ---------- 16：对话页 + 三页 + 每页引导卡 ----------
  const merchantUI = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1);
    T.spawnMerchant();
    const st = T.state(), m = st.merchant;
    const seenMerchantTipBefore = !!T.guideSeen().tip_merchant;
    const s = st.survivors[0]; M.select(s);
    M.closeAll();
    window.game.openMerchant();
    const dlg = M.modal();
    window.game.merchantEnter();
    const buy = M.modal();
    M.closeAll(); window.game.openMerchant();
    const again = M.modal();
    window.game.setMerchantPage("exchange"); const ex = M.modal();
    window.game.setMerchantPage("sell"); const sell = M.modal();
    const seen = {
      buy: !!T.guideSeen().tip_merchantBuy,
      sell: !!T.guideSeen().tip_merchantSell,
      exchange: !!T.guideSeen().tip_merchantExchange
    };
    T.spawnMerchant();
    const m2 = st.merchant;
    M.closeAll(); window.game.openMerchant();
    const dlg2 = M.modal();
    return {
      hasMerchant: !!m, dlg, buy, again, ex, sell, dlg2,
      dialogSeenReset: m2 ? m2.dialogSeen : null,
      seen, seenMerchantTipBefore,
      checks: {
        dlgStory: dlg.includes("进店看看") && dlg.includes("这年头，东西比命值钱") && dlg.includes("平板车"),
        dlgNoPages: !dlg.includes("【购买】") && !dlg.includes("【交换】"),
        tabs: buy.includes("购买") && buy.includes("回收") && buy.includes("交换"),
        buyTip: buy.includes("【购买】"),
        againNoDialog: !again.includes("进店看看"),
        exchangeTip: ex.includes("【交换】") && ex.includes("前 2 次固定价"),
        sellNoTip: !sell.includes("【回收】") && sell.includes("回收装备"),
        newBatchDialog: dlg2.includes("进店看看"),
        oldTipSuppressed: seenMerchantTipBefore === false
      }
    };
  })()`);
  check("16 每批首次进商人先对话页，同批再进不重复，新一批重置",
    merchantUI.hasMerchant && merchantUI.checks.dlgStory && merchantUI.checks.dlgNoPages &&
    merchantUI.checks.tabs && merchantUI.checks.againNoDialog && merchantUI.checks.newBatchDialog &&
    merchantUI.dialogSeenReset === false,
    JSON.stringify({ checks: merchantUI.checks, dialogSeenReset: merchantUI.dialogSeenReset }));
  check("16 购买/交换页每页首次给引导卡（全局一次）；回收页无饰品时不弹",
    merchantUI.checks.buyTip && merchantUI.checks.exchangeTip && merchantUI.checks.sellNoTip &&
    merchantUI.seen.buy && merchantUI.seen.exchange && merchantUI.seen.sell === false,
    JSON.stringify(merchantUI.seen));
  check("16 商人出现不再弹旧 GUIDE_TIPS.merchant",
    merchantUI.checks.oldTipSuppressed,
    "seen tip_merchant=" + merchantUI.seenMerchantTipBefore);

  // ---------- 16：回收引导只在那件饰品未装备时触发 ----------
  const sellGuide = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1); T.spawnMerchant();
    const st = T.state(), m = st.merchant, s = st.survivors[0]; M.select(s);
    m.dialogSeen = true;
    const trinket = { id: "eq_test_trinket", type: "other", rarity: "common", stats: { research: 1 }, equippedBy: s.id, name: "测试饰品", l1Trinket: true };
    if (!st.inventory) st.inventory = [];
    st.inventory.push(trinket);
    M.closeAll(); window.game.setMerchantPage("sell");
    const eqText = M.modal(), seenEq = !!T.guideSeen().tip_merchantSell;
    trinket.equippedBy = null; window.game.setMerchantPage("sell");
    const unText = M.modal(), seenUn = !!T.guideSeen().tip_merchantSell;
    window.game.setMerchantPage("buy"); window.game.setMerchantPage("sell");
    const againText = M.modal();
    return {
      eqHas: eqText.includes("【回收】"), seenEq,
      unHas: unText.includes("【回收】"), seenUn, unSellable: unText.includes("卖 " + Math.max(1, Math.round(10 * 0.5)) + " 食物") || unText.includes("测试饰品"),
      againHas: againText.includes("【回收】")
    };
  })()`);
  check("16 第 2 次建筑搜刮饰品装备时不显示回收卡，卸下进回收页才显示且只一次",
    !sellGuide.eqHas && sellGuide.seenEq === false &&
    sellGuide.unHas && sellGuide.seenUn === true && sellGuide.unSellable &&
    !sellGuide.againHas,
    JSON.stringify(sellGuide));

  // ---------- 10：交换价与 8 次上限 ----------
  const exchange = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1); T.spawnMerchant();
    const st = T.state(), m = st.merchant;
    m.dialogSeen = true; m.page = "exchange"; m.exchangeCount = 0; m.exchangeK = null;
    st.food = T.foodCap(); st.med = 0; st.ammo = 0;
    const p0 = T.merchantExchangePrices(m);
    window.game.exchangeMerchant("food2med");
    const p1 = T.merchantExchangePrices(m);
    window.game.exchangeMerchant("food2med");
    const p2 = T.merchantExchangePrices(m);
    const k = m.exchangeK;
    const text2 = M.modal();
    const before3 = st.food;
    window.game.exchangeMerchant("food2med");
    const cost3 = before3 - st.food;
    for (const kind of ["med2food", "food2med", "med2food", "food2med", "med2food"]) window.game.exchangeMerchant(kind);
    const count8 = m.exchangeCount, k8 = m.exchangeK;
    st.log = [];
    const f9 = st.food, med9 = st.med;
    window.game.exchangeMerchant("food2med");
    const limitLog = st.log.map(x => x.msg).join(" | ");
    return {
      p0, p1, p2, k, k8, cost3, count8,
      text2HasK: text2.includes("本批系数 ×") && text2.includes("本批交换 2/8"),
      thirdUsesK: cost3 === p2.buyMed,
      kRange: k >= 1.2 && k <= 1.5,
      limit: {
        count: m.exchangeCount, foodSame: st.food === f9, medSame: st.med === med9,
        log: limitLog.includes("本批交换已达 8 次上限")
      },
      expected: {
        buyMed: Math.ceil(5 * (k || 1.2)), sellMed: Math.floor(5 / (k || 1.2)),
        buyAmmo: Math.ceil(4 * (k || 1.2)), sellAmmo: Math.floor(4 / (k || 1.2))
      }
    };
  })()`);
  check("10 交换前 2 次固定价（5→药、药→5、4→弹、弹→4），第 3 次起本批 k",
    exchange.p0.fixed === true && exchange.p0.buyMed === 5 && exchange.p0.sellMed === 4 &&
    exchange.p0.buyAmmo === 4 && exchange.p0.sellAmmo === 3 &&
    exchange.p1.fixed === true && exchange.p1.buyMed === 5 &&
    exchange.p2.fixed === false && exchange.kRange &&
    exchange.p2.buyMed === exchange.expected.buyMed && exchange.p2.sellMed === exchange.expected.sellMed &&
    exchange.p2.buyAmmo === exchange.expected.buyAmmo && exchange.p2.sellAmmo === exchange.expected.sellAmmo,
    JSON.stringify({ p0: exchange.p0, p1: exchange.p1, p2: exchange.p2, k: exchange.k }));
  check("10 第 3 次起用本批 k，界面显示本批系数与本批交换 x/8",
    exchange.thirdUsesK && exchange.text2HasK,
    JSON.stringify({ cost3: exchange.cost3, p2buy: exchange.p2.buyMed, text2HasK: exchange.text2HasK }));
  check("10 每批最多 8 次成功，第 9 次被拒且不扣资源",
    exchange.count8 === 8 && exchange.k8 === exchange.k &&
    exchange.limit.count === 8 && exchange.limit.foodSame && exchange.limit.medSame && exchange.limit.log,
    JSON.stringify(exchange.limit));

  // 套利计算（不是实际运行）
  let noArb = true;
  for (let k = 1.2; k <= 1.5001; k += 0.01) {
    if (!(Math.ceil(5 * k) > Math.floor(5 / k) && Math.ceil(4 * k) > Math.floor(4 / k))) noArb = false;
  }
  check("10 计算：k∈[1.2,1.5] 时四向买卖价差均为负（无套利空间）",
    noArb && 5 > 4 && 4 > 3, "k 网格 1.20~1.50");

  // ---------- 10：失败/满仓不计次 ----------
  const exReject = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1); T.spawnMerchant();
    const st = T.state(), m = st.merchant;
    m.dialogSeen = true; m.page = "exchange"; m.exchangeCount = 0; m.exchangeK = null;
    const steps = [];
    st.food = 0; st.med = 0; st.ammo = 0; st.log = [];
    window.game.exchangeMerchant("food2med");
    steps.push({ name: "食物不足", count: m.exchangeCount, log: st.log[0] ? st.log[0].msg : "" });
    st.food = T.foodCap(); st.med = T.medCap(); st.log = [];
    window.game.exchangeMerchant("food2med");
    steps.push({ name: "药柜满", count: m.exchangeCount, log: st.log[0] ? st.log[0].msg : "" });
    st.food = T.foodCap(); st.med = 1; st.log = [];
    window.game.exchangeMerchant("med2food");
    steps.push({ name: "粮仓满", count: m.exchangeCount, log: st.log[0] ? st.log[0].msg : "" });
    st.food = 0; st.ammo = 0; st.log = [];
    window.game.exchangeMerchant("food2ammo");
    steps.push({ name: "食物不足弹", count: m.exchangeCount, log: st.log[0] ? st.log[0].msg : "" });
    st.food = 10; st.ammo = 0; st.log = [];
    window.game.exchangeMerchant("ammo2food");
    steps.push({ name: "没子弹", count: m.exchangeCount, log: st.log[0] ? st.log[0].msg : "" });
    return { count: m.exchangeCount, k: m.exchangeK, steps };
  })()`);
  check("10 资源不足/仓库满/无资源时不计数、不生成 k",
    exReject.count === 0 && exReject.k === null && exReject.steps.every(s => s.count === 0 && s.log),
    JSON.stringify(exReject.steps));

  // ---------- 08/16：L1 建筑格搜刮保底 ----------
  const guarantee = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1);
    const st = T.state(), s = st.survivors[0];
    st.buildingScavengeCount = 0; st.l1CharmGiven = false; st.manuals = 0; st.inventory = []; st.mat = 0;
    const orig = Math.random; Math.random = () => 0.999;
    const non = st.map.find(c => !c.isBase && c.type === "zombie");
    Object.assign(non, { scouted: true, cleared: true, lootFood: 30, building: null, damaged: false, searchCount: 0 });
    T.scavengeLoot(non, [s], { fromScout: true });
    const countNon = st.buildingScavengeCount;
    const c1 = st.map.find(c => !c.isBase && c.type === "zombie" && c !== non);
    Object.assign(c1, { scouted: true, cleared: true, lootFood: 60, building: "warehouse", damaged: false, searchCount: 0 });
    T.scavengeLoot(c1, [s], { fromScout: true });
    const first = { count: st.buildingScavengeCount, manuals: st.manuals, inv: st.inventory.length, l1: st.l1CharmGiven };
    c1.lootFood = 60;
    T.scavengeLoot(c1, [s], { fromScout: true });
    Math.random = orig;
    const trinkets = st.inventory.filter(e => e.l1Trinket);
    const l1 = {
      countNon, first,
      second: { count: st.buildingScavengeCount, manuals: st.manuals, l1: st.l1CharmGiven, inv: st.inventory.length },
      trinket: trinkets.length === 1 ? { type: trinkets[0].type, rarity: trinkets[0].rarity, research: (trinkets[0].stats || {}).research, equippedBy: trinkets[0].equippedBy } : null,
      trinketN: trinkets.length
    };
    // L2 不给 L1 保底
    M.fresh(2);
    const st2 = T.state(), s2 = st2.survivors[0];
    st2.buildingScavengeCount = 0; st2.l1CharmGiven = false; st2.manuals = 0; st2.inventory = [];
    const orig2 = Math.random; Math.random = () => 0.999;
    const c2 = st2.map.find(c => !c.isBase && c.type === "zombie");
    Object.assign(c2, { scouted: true, cleared: true, lootFood: 80, building: "warehouse", damaged: false, searchCount: 0 });
    T.scavengeLoot(c2, [s2], { fromScout: true });
    c2.lootFood = 80;
    T.scavengeLoot(c2, [s2], { fromScout: true });
    Math.random = orig2;
    return {
      l1,
      l2: { count: st2.buildingScavengeCount, manuals: st2.manuals, l1: st2.l1CharmGiven, trinkets: st2.inventory.filter(e => e.l1Trinket).length }
    };
  })()`);
  check("08 L1 第 1 次建筑格搜刮保底科研手册（非建筑格不计数）",
    guarantee.l1.countNon === 0 && guarantee.l1.first.count === 1 && guarantee.l1.first.manuals === 1 &&
    guarantee.l1.first.l1 === false,
    JSON.stringify({ countNon: guarantee.l1.countNon, first: guarantee.l1.first }));
  check("16 L1 第 2 次建筑格搜刮保底 1 件普通其他饰品（+1 研究、可回收）",
    guarantee.l1.second.count === 2 && guarantee.l1.second.l1 === true &&
    guarantee.l1.trinketN === 1 && guarantee.l1.trinket &&
    guarantee.l1.trinket.type === "other" && guarantee.l1.trinket.rarity === "common" &&
    guarantee.l1.trinket.research === 1 && guarantee.l1.trinket.equippedBy === null,
    JSON.stringify(guarantee.l1.trinket));
  check("08/16 L1 保底只在本关触发（L2 不给）",
    guarantee.l2.count === 2 && guarantee.l2.manuals === 0 && guarantee.l2.l1 === false && guarantee.l2.trinkets === 0,
    JSON.stringify(guarantee.l2));

  // ---------- 18：新刷尸群首夜不移动 ----------
  const siegeNight = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1);
    const st = T.state(), core = M.coreOf(st);
    st.day = 3; st.siege.nextIn = 0; st.siege.wave = 0; st.siege.activeGroups = [];
    st.siege.idleLogged = false; st.siege.edgeEmptyLogged = false; st.log = [];
    M.closeAll();
    window.game.nextDay();
    const gs = st.siege.activeGroups.slice();
    const atEdge = gs.every(g => {
      const c = st.map[g.cellId];
      return c && (c.x === 1 || c.x === core || c.y === 1 || c.y === core);
    });
    const logs = st.log.map(x => x.msg).join(" | ");
    return {
      n: gs.length, atEdge, wave: st.siege.wave,
      waveLog: logs.includes("第" + st.siege.wave + "波攻城来袭"),
      freshFlags: gs.map(g => g.freshSpawn)
    };
  })()`);
  check("18 普通新刷尸群当夜不移动/不占格（全部仍在核心边线）",
    siegeNight.n > 0 && siegeNight.atEdge && siegeNight.wave >= 1 && siegeNight.waveLog,
    JSON.stringify(siegeNight));

  // ---------- 18：首夜跳过，次夜恢复移动 ----------
  const moveTest = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1);
    const st = T.state();
    const edge = M.edgeCell(st), base = st.map.find(c => c.isBase);
    st.day = 10; st.siege.nextIn = 999;
    st.siege.activeGroups = [{ cellId: edge.id, power: 1, moveEvery: 1, moveTimer: 0, freshSpawn: true, targetCellId: base.id }];
    M.closeAll();
    window.game.nextDay();
    const g1 = st.siege.activeGroups[0];
    const stayed = !!g1 && g1.cellId === edge.id && g1.freshSpawn === false;
    const before2 = g1 ? g1.cellId : null;
    const g1snap = g1 ? { cellId: g1.cellId, fresh: g1.freshSpawn } : null;
    window.game.nextDay();
    const g2 = st.siege.activeGroups[0];
    return { stayed, before2, moved: !g2 || g2.cellId !== before2, g1: g1snap, g2: g2 ? { cellId: g2.cellId } : null };
  })()`);
  check("18 带 freshSpawn 的尸群第 1 夜原地不动，第 2 夜恢复移动/进攻",
    moveTest.stayed && moveTest.moved,
    JSON.stringify(moveTest));

  // ---------- 18：刷点被堵 vs 全控制 日志区分 ----------
  const edgeEmpty = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1);
    const st = T.state(), core = M.coreOf(st);
    st.map.forEach(c => { if ((c.x === 1 || c.x === core || c.y === 1 || c.y === core) && c.type !== "occupied") { c.cleared = true; c.scouted = false; } });
    st.day = 3; st.siege.nextIn = 0; st.siege.wave = 0; st.siege.activeGroups = [];
    st.siege.idleLogged = false; st.siege.edgeEmptyLogged = false; st.log = [];
    M.closeAll(); window.game.nextDay();
    const logs = st.log.map(x => x.msg).join(" | ");
    return {
      wildLeft: T.conquerableCount() - T.controlledCount(),
      edgeCells: T.siegeSpawnCells().length,
      wave: st.siege.wave, emptyFlag: st.siege.edgeEmptyLogged, idleFlag: st.siege.idleLogged,
      log: logs.includes("核心边线没有可落脚的刷新点") && !logs.includes("可占领区块已全部控制")
    };
  })()`);
  check("18 边线无合法刷点：日志单独说明且不刷、不误报全控制",
    edgeEmpty.wildLeft > 0 && edgeEmpty.edgeCells === 0 && edgeEmpty.wave === 0 &&
    edgeEmpty.emptyFlag === true && edgeEmpty.idleFlag === false && edgeEmpty.log,
    JSON.stringify(edgeEmpty));

  const allControl = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1);
    const st = T.state();
    st.map.forEach(c => { c.scouted = true; c.cleared = true; });
    st.day = 3; st.siege.nextIn = 0; st.siege.wave = 0; st.siege.activeGroups = [];
    st.siege.idleLogged = false; st.siege.edgeEmptyLogged = false; st.log = [];
    M.closeAll(); window.game.nextDay();
    const logs = st.log.map(x => x.msg).join(" | ");
    return {
      wildLeft: T.conquerableCount() - T.controlledCount(),
      wave: st.siege.wave, idleFlag: st.siege.idleLogged, emptyFlag: st.siege.edgeEmptyLogged,
      log: logs.includes("可占领区块已全部控制") && !logs.includes("核心边线没有可落脚的刷新点")
    };
  })()`);
  check("18 可占领区块全控制：日志为全控制且与边线无刷点区分",
    allControl.wildLeft === 0 && allControl.wave === 0 && allControl.idleFlag === true &&
    allControl.emptyFlag === false && allControl.log,
    JSON.stringify(allControl));

  // ---------- 18：刷点过滤 ----------
  const spawnF = await game.eval(`(() => {
    const T = window.__test, M = window.__m2;
    M.fresh(1);
    const st = T.state();
    const cells = T.siegeSpawnCells();
    if (cells.length < 2) return { skip: true, n: cells.length };
    const a = cells[0], b = cells[1];
    a.cleared = true; a.scouted = false;
    b.type = "ruins"; b.cleared = false; b.scouted = false; b.building = null;
    const after = T.siegeSpawnCells();
    return { skip: false, n: cells.length, aIn: after.includes(a), bIn: after.includes(b), allEdge: after.every(c => c.type !== "river" && !c.cleared && !c.isBase) };
  })()`);
  check("18 siegeSpawnCells 排除已清除与废墟格",
    spawnF.skip || (!spawnF.aIn && !spawnF.bIn && spawnF.allEdge),
    JSON.stringify(spawnF));

  await sleep(120);
} catch (e) {
  check("M2 异常", false, e.message + "\n" + (e.stack || "").slice(0, 400));
} finally {
  const ok = summary("cdp_v150_m2_check");
  await game.close();
  process.exit(ok ? 0 : 1);
}
