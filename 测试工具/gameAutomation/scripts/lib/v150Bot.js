/* 重建僵尸大陆 v1.5.0 · 自动试玩 bot（五关适配 + 数据质量修复）
 * 由 scripts/cdp_v150_bot_check.mjs / cdp_v150_bot_all.mjs 注入页面后调用 window.__v150Bot(cfg)
 * cfg: { levelId:1..5, mode:'military'|'escape'|'tech', seed:number, maxDays:number }
 * 战略沿用 clearAllBot.js（v1.3.2 底子 + v1.4 口径），v1.5.0 适配：
 *   - 地图尺寸 / 基地中心 / 目标点从 LEVELS 读；startLevel 开局并按 run 的 mode 定路线；
 *   - 武力目标建筑 = 前哨站(3天) / 市政厅(10天)；逃离目标 = 撤离点(4/5/7天) / 警局总部；
 *   - 科研池取 mainPool()/sidePool()（逐关科技池），避免选到本关没有的项目；
 *   - 侦察提前到一天前段、只用高侦察者；清除只打 ≥66%（不再吃 48% 失败）；
 *   - 有控制格可搜刮就补粮到上限附近；第二座农田提前建；
 *   - 尸潮守军最多 6 人、至少留 1 人干活；用 T.canOut 判断出门。
 * 说明：这是自动化下限参考，不是人类最优解。
 */
(function () {
  "use strict";

  window.__v150Bot = function (cfg) {
    cfg = cfg || {};
    const T = window.__test;
    if (!T) throw new Error("缺少 __test 钩子（URL 需带 ?test=1）");
    const LEVEL_ID = Math.max(1, Math.min(5, Number(cfg.levelId || 5)));
    const SPEC = T.levelCfg(LEVEL_ID);
    const MODE = (cfg.mode === "escape" || cfg.mode === "tech") ? cfg.mode : "military";
    const ROUTE = MODE === "escape" ? "escape" : MODE === "tech" ? "cure" : "force";
    if (LEVEL_ID === 1 && MODE !== "military") throw new Error("第 1 关只有武力线");
    if (LEVEL_ID === 2 && MODE !== "escape") throw new Error("第 2 关只有逃离线");
    if (LEVEL_ID < 5 && MODE === "tech") throw new Error("治愈线只在第 5 关开放");
    const MAX_DAYS = Math.max(1, Math.min(600, cfg.maxDays || (LEVEL_ID === 5 ? 300 : 150)));
    // v1.5：地图尺寸与基地中心随关卡切换（与 applyLevelMap 同口径）
    const CORE = SPEC.core;
    const MAP_W = CORE + 2;
    const BASE = { x: Math.ceil(CORE / 2), y: Math.ceil(CORE / 2) };

    // 固定种子：必须在 startLevel/newGame 之前接管，地图生成才可复现
    let seed = (cfg.seed == null ? 20261227 : cfg.seed) >>> 0;
    Math.random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    T.markLevelUnlocked(LEVEL_ID);
    T.startLevel(LEVEL_ID, { team: "official" });
    // v1.5：路线（武力 force / 逃离 escape / 治愈 cure）；一开始就定线，避免自动切线干扰
    T.setRoute(ROUTE, true);
    dismissIntro(); // 点完本关两拍开篇（L5 两幕）进入关卡
    const st = T.state();
    const game = T.game;

    // ---------- 只读工具 ----------
    const alive = () => st.survivors.filter((s) => s.status !== "dead" && s.status !== "left");
    const free = () => alive().filter((s) => T.canAct(s));
    const outable = (s) => T.canOut(s);                       // v1.5：与游戏 canOut 同口径（心情 ≤0 不出门）
    const outFree = () => free().filter(outable);
    const eff = (s, k) => T.effectiveStat(s, k);
    const need = () => T.calcDailyFoodNeed();
    const cellAt = (id) => st.map[id];
    const mine = (c) => T.isControlled(c);
    const isTarget = (c) => T.isEscapeTarget(c);
    const hqCell = () => st.map.find(isTarget);
    const goalKey = () => T.goalBuildKey();
    const distBase = (c) => Math.abs(c.x - BASE.x) + Math.abs(c.y - BASE.y);
    const distHQ = (c) => {
      const h = hqCell();
      return h ? Math.abs(c.x - h.x) + Math.abs(c.y - h.y) : 0;
    };
    const count = (key) =>
      st.map.filter((c) => mine(c) && c.building === key && !c.damaged).length;
    const pendingCells = () => st.map.filter((c) => c.type === "occupied" && c.pendingRenovation);
    // v1.5.0 开发：野外破损建筑（待翻新；池塘/树林不会破损）
    const brokenCells = () => st.map.filter((c) => mine(c) && !c.isBase && c.building && c.building !== "ruin" && c.damaged);
    const ruins = () => st.map.filter((c) => mine(c) && (!c.building || c.building === "ruin") && !c.buildProject);
    const intactCells = () => st.map.filter(mine);
    const injured = () => alive().filter((s) => s.hp < s.hpMax);
    // v1.5 E2b：锁人预算 / 粮食预警（只改 bot，不改游戏规则）
    const able = () => alive().filter((s) => s.hp >= s.hpMax * 0.1 && !(s.awayDays > 0));
    const availableWorkers = () => able().filter((s) => !s.task);
    const foodDays = () => st.food / Math.max(1, need());
    // 计划 A：粮食 < 4 天日耗 → 先保粮；但人口多、粮仓上限本身不到 4 天时别永久判成「粮荒」，
    // 否则训练/研究/建造会被一直挡住（L5 10 人局 cap 61~73 / 日耗 18~20 就是这种情况）
    const foodUrgent = () => st.food < Math.min(need() * 4, T.foodCap() * 0.65);
    function minFreeTarget() {
      const pop = alive().length;
      if (pop <= 4) return 1;
      if (pop <= 7) return 2;
      return 3;
    }
    // 启动多日任务前：锁掉这个人后，还得留下足够的人去搜刮 / 清格 / 侦察 / 守城
    function canLock(extra) {
      const floor = minFreeTarget() + (extra || 0) + (foodUrgent() ? 1 : 0);
      return availableWorkers().length > floor;
    }
    const hqBusy = () => alive().some((s) => s.task && s.task.type === "hq");
    const lootLeft = () => st.map.some((c) => mine(c) && (c.lootFood || 0) > 0);
    // E2b：逃离出击计算（纯计算，不改状态）。
    //   - 粮仓撑不满攻克期时，要留 home 个人在家（保守 4 食物/天/人，且必须有搜刮格）
    //   - 留家的人取攻击最低的；其余可出击的人最多 10 个组队
    //   - ignoreActed=true 用于「训练还要不要继续」：按明天能行动来估（今天是否已行动不影响明天）
    function escapeCalc(ignoreActed) {
      if (MODE !== "escape") return null;
      const ev = SPEC.evac;
      if (!ev) return null;
      const hq = hqCell();
      if (!hq || !hq.scouted || hqBusy()) return null;
      const needAtk = Math.max(...ev.tiers);
      const needSum = ev.tiers.length >= 3 ? Math.ceil(needAtk * 1.05) : needAtk;
      const days = Math.max(1, ev.days || 4);
      const nights = Math.max(0, days - 1);
      const consume = need() * nights;
      const cap = T.foodCap();
      // 训练判断按「明天早晨」估：昨天若搜到满仓，经过今晚消耗就是 cap - 日耗
      const stock = ignoreActed ? Math.max(st.food, cap - need()) : Math.max(0, st.food);
      const healthy = alive().filter((s) => s.hp >= s.hpMax * 0.1);
      const eligible = healthy.filter((s) => (ignoreActed || !s.actedToday) &&
        (!s.task || s.task.type === "station" || s.task.type === "plant"));
      if (!eligible.length) return null;
      let home = 0;
      if (nights > 0) {
        while (stock + home * 4 * nights < consume && home < healthy.length - 1) home++;
        if (stock + home * 4 * nights < consume) return null;   // 留满也养不起
        if (home > 0 && !lootLeft()) return null;               // 没搜刮格就没法留人补粮
      }
      const teamSize = Math.min(10, Math.max(0, healthy.length - home));
      if (teamSize <= 0) return null;
      const byAtk = eligible.slice().sort((a, b) => eff(b, "attack") - eff(a, "attack"));
      const team = byAtk.slice(0, teamSize);
      const teamIds = new Set(team.map((s) => s.id));
      const designated = eligible.filter((s) => !teamIds.has(s.id));   // 今天要让它们留在家里的人
      const teamAtk = team.reduce((n, s) => n + eff(s, "attack"), 0);
      const survives = stock + home * 4 * nights >= consume;
      return {
        hq, days, nights, consume, stock, home, team, designated, teamAtk, needSum, survives,
        ok: team.length > 0 && teamAtk >= needSum && survives,
      };
    }
    // v1.5：核心专才（最高侦察/研究/攻击/建造各 1 人）不拿去做种植、经营这类长期锁人活
    function coreSpecialistIds() {
      const a = alive();
      const top = (k) => a.slice().sort((x, y) => eff(y, k) - eff(x, k))[0];
      const set = new Set();
      [top("scout"), top("research"), top("attack"), top("construction")].forEach((s) => { if (s) set.add(s.id); });
      return set;
    }
    const sel = (s, c) => {
      st.selectedSurvivorId = s ? s.id : null;
      st.selectedSurvivorIds = s ? [s.id] : [];
      st.selectedCellId = c ? c.id : null;
    };
    const selTeam = (team, c) => {
      st.selectedSurvivorIds = team.map((x) => x.id);
      st.selectedSurvivorId = team[0] ? team[0].id : null;
      st.selectedCellId = c ? c.id : null;
    };

    // 与游戏 visibilityOf 同口径：2=清晰 1=模糊 0=不可见
    function vis(c) {
      const v = T.visibilityOf(c);
      return v === "hidden" ? 0 : v === "blurred" ? 1 : 2;
    }
    // 与游戏 zoneOf / ZONE_DIFF / SCOUT_DIFF 同口径（估算成功率用）
    function zoneDiff(c) { return (T.ZONE_DIFF && T.ZONE_DIFF[c.zone]) || 6; }
    function scoutDiff(c) { return (T.SCOUT_DIFF && T.SCOUT_DIFF[c.zone]) || 7; }
    const chance = (sum, z) => T.successChance(sum, z) / 100; // successChance 返回百分数

    // 警戒（2 格内）：pendingStep 等「威胁近」判断用
    function threatGroups() {
      return (st.siege.activeGroups || []).filter((g) => {
        const c = st.map[g.cellId];
        if (!c) return false;
        return st.map.some((o) => mine(o) && Math.abs(o.x - c.x) + Math.abs(o.y - c.y) <= 2);
      });
    }
    const threatClose = () => threatGroups().length > 0;
    // 提前布防：按进军路线算 ETA（格子数 × moveEvery − moveTimer ≤ 3 天），目标格是占领格就提前派人
    function incomingGroups() {
      return (st.siege.activeGroups || []).filter((g) => {
        if (g.targetCellId == null) return false;
        const tc = st.map[g.targetCellId];
        const gc = st.map[g.cellId];
        if (!tc || !gc || !mine(tc)) return false;
        const steps = Math.max(Math.abs(gc.x - tc.x), Math.abs(gc.y - tc.y));
        const every = g.moveEvery || 1;
        const etd = steps * every - (g.moveTimer || 0);
        return etd <= 3;
      });
    }
    // 沿僵尸的实际行进路线（朝目标走一格/每 moveEvery 天）找「路上第一个已控制且非施工」的格。
    // 旧 bot 把守军放在「离尸群最近的占领格」，可能不在路径上，导致真正被撞的格没守军。
    function firstHitCell(g) {
      const tc = st.map[g.targetCellId];
      if (!tc) return null;
      let c = st.map[g.cellId];
      if (!c) return null;
      if (mine(c) && !c.buildProject) return c;
      for (let i = 0; i < 40; i++) {
        if (c.id === tc.id) return mine(tc) && !tc.buildProject ? tc : null;
        const dx = tc.x > c.x ? 1 : tc.x < c.x ? -1 : 0;
        const dy = tc.y > c.y ? 1 : tc.y < c.y ? -1 : 0;
        if (!dx && !dy) return null;
        const nx = Math.max(0, Math.min(MAP_W - 1, c.x + dx));
        const ny = Math.max(0, Math.min(MAP_W - 1, c.y + dy));
        const nc = st.map.find((m) => m.x === nx && m.y === ny);
        if (!nc) return null;
        c = nc;
        if (c.id === tc.id) return mine(tc) && !tc.buildProject ? tc : null;
        if (mine(c) && !c.buildProject) return c;
      }
      return null;
    }
    // 当前有攻城群把这格当目标，或已走到这格/紧邻这格：今晚就会被攻击。
    // 别在这类格子上翻新/建造/拆平（翻新完立刻被咬、拆平反而把残骸变回可攻击的荒地）。
    function siegeOnCell(c) {
      return (st.siege.activeGroups || []).some((g) => {
        if (g.targetCellId === c.id) return true;
        const gc = st.map[g.cellId];
        return !!gc && Math.abs(gc.x - c.x) + Math.abs(gc.y - c.y) <= 1;
      });
    }
    // 武力线收尾期：不再有「野生未清僵尸格」（只剩占领格 / 已清待占格 / 2A 攻占的 captured 格）。
    // 不能只看 allCleared——2A 攻占会把格子变 zombie、cleared=false，全清条件会来回跳（pending 卡死）
    function militaryCleanupPhase() {
      return MODE === "military" && st.map.every((c) => c.type === "forest" || c.type === "ruins" || c.type === "river" || isTarget(c) || mine(c) || c.cleared || c.captured);
    }

    const botStats = {
      clears: 0, attackFails: 0, claims: 0, demolishPending: 0, demolishBuilding: 0,
      renovate: 0, builds: 0, scavenges: 0, scouted: 0, recruits: 0, trains: 0,
      researches: 0, stations: 0, unstations: 0, medicines: 0, rations: 0, loans: 0,
      breaches: 0, deaths: 0, left: 0, births: 0, assaults: 0, cityhallTries: 0,
    };

    // ---------- 弹窗 ----------
    function modalOpen() {
      const mm = document.getElementById("modal-mask");
      return !!(mm && getComputedStyle(mm).display !== "none");
    }
    function modalBtn(pattern) {
      const modal = document.getElementById("modal");
      if (!modal) return null;
      return [...modal.querySelectorAll("button")]
        .filter((b) => !b.disabled && !b.classList.contains("modal-x"))
        .find((b) => pattern.test((b.innerText || "").replace(/\s+/g, " ").trim())) || null;
    }
    function dismissModal() {
      if (!modalOpen()) return false;
      const modal = document.getElementById("modal");
      if (!modal) return false;
      const txt = modal.innerText || "";
      if (/结局 ·|游戏失败|过关 ·|失败：|失败:/.test(txt)) return false; // 终局 / 过关交给主循环
      if (txt.includes("借粮")) {
        // 借 30 还 50 的利息太狠，且到期一扣就是 -50（实测直接饿死）；宁可硬撑搜刮
        const b = [...modal.querySelectorAll("button")].find((x) => /不借|硬撑/.test(x.innerText || ""));
        if (b) { b.click(); return true; }
      }
      // v1.5 剧情节点 / 机制首触卡：只点安全按钮（不碰路线卡 div、不替玩家做选择）
      const safe = modalBtn(/^(知道了|关闭|继续|进入关卡|进入隔离区.*|开始研制|确定|好的?|完成|继续吧)$/);
      if (safe) { safe.click(); return true; }
      const x = modal.querySelector(".modal-x");
      if (x) { x.click(); return true; }
      return false;
    }
    // 开局把本关两拍开篇（L5 两幕）点完，进入关卡
    function dismissIntro() {
      for (let i = 0; i < 12; i++) {
        if (!modalOpen()) return;
        const modal = document.getElementById("modal");
        const txt = modal ? (modal.innerText || "") : "";
        if (/结局 ·|游戏失败|过关 ·/.test(txt)) return;
        let btn = modalBtn(/^继续$/);
        if (!btn) btn = modalBtn(/^进入关卡$|^进入隔离区/);
        if (!btn) btn = modalBtn(/^(知道了|关闭|确定|好的?|完成)$/);
        if (btn) { btn.click(); continue; }
        const x = modal.querySelector(".modal-x");
        if (x) { x.click(); continue; }
        break;
      }
      if (modalOpen()) { try { T.closeModal(); } catch (e) {} }
    }

    // ---------- 心情 / 粮食 ----------
    function healStep() {
      const hurt = alive().filter((s) => s.hp < s.hpMax * 0.5 && s.lastMedDay !== st.day);
      if (!hurt.length || (st.med || 0) <= 0) return 0;
      hurt.sort((a, b) => a.hp / a.hpMax - b.hp / b.hpMax);
      sel(hurt[0], null);
      game.useMedicine();
      botStats.medicines++;
      return 1;
    }

    function barStep() {
      const bar = st.map.find((c) => mine(c) && c.building === "bar" && !c.damaged);
      if (!bar) return 0;
      // v1.3.2：驻扎酒吧不再加心情，改为派「经营」任务（完成 +5，占用几天）
      if (alive().some((s) => s.task && s.task.type === "operate")) return 0;
      if (st.morale >= 60) return 0;
      if (foodUrgent()) return 0;                         // E2b：粮食紧先不锁人经营
      if (!canLock()) return 0;                           // E2b：锁人预算（别把训练/经营把人锁空）
      if (alive().length - ecoLocks() <= 3) return 0; // v1.5：经营要占 3 天，手上得留够清格/搜刮的人
      const spec = coreSpecialistIds();
      const s = free().filter(outable).find((x) => !spec.has(x.id));
      if (!s) return 0;
      sel(s, bar);
      if (typeof game.operateMenu === "function") game.operateMenu();
      if (s.task) { botStats.stations++; return 1; }
      return 0;
    }

    function ecoLocks() {
      return alive().filter((s) => s.task && s.task.type === "station" &&
        (() => { const c = cellAt(s.task.cellId); return c && (c.building === "bar" || c.building === "farm"); })()).length
        + alive().filter((s) => s.task && s.task.type === "plant").length;
    }

    // 农田目标：L5 长线保底 2 座、最多 3 座；L1~L4 短线搜刮更划算，1 座农田兜底
    function farmTarget() {
      if (LEVEL_ID <= 4) return 1;
      return Math.min(3, Math.max(2, Math.ceil(need() / 5)));
    }

    function desiredFarmStaff() {
      const farms = st.map.filter((c) => mine(c) && c.building === "farm" && !c.damaged);
      if (!farms.length) return 0;
      if (hqBusy() && lootLeft()) return 0;   // E2b：攻克期间家里有搜刮格就改去搜刮（5~8/天 优于 种植 ~3.3/天）
      if (LEVEL_ID <= 4) {
        // L1 短线搜刮就够；L2~L4 粮食不够 6 天就保 1 个种植手，攒够粮就放人（别长期锁死）
        if (LEVEL_ID === 1) return st.food >= need() * 2.5 ? 0 : 1;
        const hasPlanter = alive().some((s) => s.task && s.task.type === "plant");
        if (hasPlanter) return st.food < need() * 8 ? 1 : 0;   //  hysteresis：种上了就多留一点余量再放手
        return st.food < need() * 5 ? 1 : 0;
      }
      // v1.3.2：驻扎不再产粮，农田必须派「种植手」；种植手数量跟日耗挂钩
      // v1.5：人口少时别锁 2 个种植手（5 人局里 1 种植 + 1 研究 + 1 建造就只剩 2 人清格）
      let want = Math.min(farms.length, Math.max(1, Math.ceil(need() / 8)));
      if (st.food < need() * 2.5) want = Math.min(farms.length, want + 1);
      return want;
    }

    function farmStaffStep() {
      const farms = st.map
        .filter((c) => mine(c) && c.building === "farm" && !c.damaged)
        .sort((a, b) => distBase(a) - distBase(b));
      if (!farms.length) return 0;
      const want = desiredFarmStaff();
      // 多余种植手取消续轮（种植会永久锁人，短线要把行动点省给扩张）
      const curPlanters = alive().filter((s) => s.task && s.task.type === "plant");
      if (curPlanters.length > want) {
        curPlanters.slice(want).forEach((s) => { try { game.cancelPlant(s.task.cellId); } catch (e) {} });
      }
      if (!want) return 0;
      const planters = alive().filter((s) => s.task && s.task.type === "plant");
      let n = 0;
      for (const f of farms) {
        if (planters.length + n >= want) break;
        if (planters.some((s) => s.task.cellId === f.id)) continue;
        if (!canLock()) break;                                // E2b：锁人预算，别把清格/搜刮的人锁光
        const spec = coreSpecialistIds();
        const pool = free().filter(outable);
        let s = pool.filter((x) => !spec.has(x.id)).sort((a, b) => MODE === "tech"
          ? (eff(a, "research") - eff(b, "research"))          // 科技线：别把科研手锁去种田
          : (eff(b, "planting") - eff(a, "planting")))[0];
        // E2b：粮食紧到快断粮、又没非专才时，允许一名专才先帮一季（攒够粮就由 desiredFarmStaff 放人）
        if (!s && foodUrgent() && planters.length + n === 0) {
          s = pool.sort((a, b) => eff(b, "planting") - eff(a, "planting"))[0];
        }
        if (!s) break; // 没有非专才的人手就先不种（别把铁牛锁进农田 17 轮）
        sel(s, f);
        game.plantMenu();
        if (s.task && s.task.type === "plant") n++;
        else break;
      }
      return n;
    }

    function plantStep() {
      // 种植（6/3 天）只在没人工驻田、且粮食吃紧时用；驻田 3/天更划算
      if (st.food > need() * 2.2) return 0;
      if (free().length <= 3) return 0;
      const f = st.map.find((c) => mine(c) && c.building === "farm" && !c.damaged &&
        !alive().some((s) => s.task && (s.task.type === "plant" || (s.task.type === "station" && s.task.cellId === c.id))));
      if (!f) return 0;
      const s = free().filter(outable).sort((a, b) => eff(b, "planting") - eff(a, "planting"))[0];
      if (!s) return 0;
      sel(s, f);
      game.plantMenu();
      return s.task ? 1 : 0;
    }

    // ---------- 搜刮（粮食主力） ----------
    function scavengeStep(maxN, fill) {
      if (st.food >= T.foodCap() - 2) return 0;
      const nd = need();
      const urgent = st.food < nd * 2.5;
      // v1.5：有控制格可搜刮就补到上限附近（给掉田 / 被围 / 攻城期留缓冲）；不再只在缺粮时才搜
      let n = 0;
      for (let i = 0; i < maxN; i++) {
        if (st.food >= T.foodCap() - 2) break;
        // 1) 已清格：100% 成功；派最不影响战力的人
        const bank = st.map
          .filter((c) => mine(c) && !isTarget(c) && (c.lootFood || 0) > 0 && vis(c) > 0)
          .sort((a, b) => (b.lootFood || 0) - (a.lootFood || 0) || distBase(a) - distBase(b))[0];
        if (bank) {
          const s = outFree().sort((a, b) => eff(a, "attack") - eff(b, "attack"))[0];
          if (!s) break;
          const before = bank.searchCount || 0;
          sel(s, bank);
          game.scavenge();
          if ((bank.searchCount || 0) > before) { botStats.scavenges++; n++; }
          else break;
          continue;
        }
        // 2) 未清格：成功率与血量都够才冒险
        const s0 = outFree().sort((a, b) => eff(b, "search") - eff(a, "search"))[0];
        if (!s0) break;
        const pool = []; // v1.4：未清空+未侦察不能直接搜刮
        const minP = urgent ? 0.32 : 0.5;
        const c = pool.filter((x) => chance(eff(s0, "search"), zoneDiff(x)) >= minP && s0.hp >= s0.hpMax * 0.4)[0];
        if (!c) break;
        const before = c.searchCount || 0;
        sel(s0, c);
        game.scavenge();
        if ((c.searchCount || 0) > before) { botStats.scavenges++; n++; }
        else break;
      }
      return n;
    }

    // ---------- 建造 / 翻新 / 拆平 ----------
    // 清完图前给目标建筑（前哨站 4 / 市政厅 10）留建材，否则料被翻新/建造花光，永远开不了工
    function hallReserve() {
      if (MODE !== "military" || !goalKey() || st.cityhall) return 0;
      if (pendingCells().length > 0) return 0;   // 残骸没处理完先别扣料，否则连翻新都做不了
      const left = st.map.filter((c) => T.isExplorable(c) && !isTarget(c) && !mine(c)).length;
      return left <= 8 ? T.buildingMatCost(goalKey()) : 0;
    }
    // 给「修不起的高价值建筑」留预算：研究所/学校/农田被破时优先攒够它们的翻新费，别被小修小补花光
    function recoveryReserve(skipId) {
      const high = [...pendingCells(), ...brokenCells()].filter((c) => c.id !== skipId && !c.buildProject && ["lab", "school", "farm"].includes(c.building));
      if (!high.length) return 0;
      return Math.max(...high.map((c) => T.effectiveMatCost(T.buildingMatCost(c.building)) + 1));
    }
    function pendingStep() {
      let done = 0;
      const endgame = militaryCleanupPhase();   // 武力线收尾：只为「全占」服务，不再反复翻新
      // 1) 住宿/仓库/瞭望塔（不管在哪都撑人口/食物/建材上限）+ 被打掉的农田（粮食引擎）
      //    武力线全清后只留「仓库+农田」修（为了攒够市政厅的 45 粮 / 10 建材），其它一律拆平加快全占
      const keep = [...pendingCells(), ...brokenCells()].filter((c) => {
        if (c.buildProject || alive().some((s) => s.task && s.task.cellId === c.id) || siegeOnCell(c)) return false;
        const wildOnly = !!(T.BUILDINGS[c.building] && T.BUILDINGS[c.building].wildOnly);   // 池塘/树林/超市不可拆，只能翻新
        if (endgame) return wildOnly || c.building === "warehouse" || (c.building === "farm" && count("farm") < farmTarget());
        return wildOnly || ["housing", "warehouse", "watchtower"].includes(c.building) ||
          ["lab", "school", "police"].includes(c.building) ||
          (c.building === "farm" && count("farm") < farmTarget());
      });
      if (keep.length) {
        // 排序：基地格（掉上限）→ 仓库（掉食物上限）→ 农田（粮食命脉）→ 研究所/学校/警局 → 其它
        keep.sort((a, b) => {
          const rank = (c) => {
            if (c.isBase && ["housing", "warehouse", "watchtower"].includes(c.building)) return 0;
            if (c.building === "warehouse") return 1;
            if (c.building === "farm") return 2;
            if (T.BUILDINGS[c.building] && T.BUILDINGS[c.building].wildOnly) return 3;
            if (["lab", "school", "police"].includes(c.building)) return 4;
            return 5;
          };
          return rank(a) - rank(b);
        });
        const c = keep[0];
        const cost = T.effectiveMatCost(T.buildingMatCost(c.building));
        const busy = alive().filter((s) => s.task && s.task.type === "renovate").length;
        const cap = alive().length >= 6 ? 2 : 1;   // 人够就同时修 2 处，破格堆积时追得上
        const reserve = c.building === "farm" ? 2 : 1;   // v1.3.2：农田留 2 就够，原来 4 导致小建材永远修不起田
        // 基地格掉的是上限，尸潮逼近也得修；仓库/农田是命脉、研究所/学校是科研命脉，威胁近也要修
        const wildOnlyCell = !!(T.BUILDINGS[c.building] && T.BUILDINGS[c.building].wildOnly);
        if (c.isBase || c.building === "warehouse" || c.building === "farm" || c.building === "lab" || c.building === "school" || wildOnlyCell || !threatClose()) {
          if (busy < cap && st.mat >= cost + reserve + hallReserve() + recoveryReserve(c.id) && free().length >= 1) {
            const s = free().sort((a, b) => eff(b, "construction") - eff(a, "construction"))[0];
            if (s) {
              sel(s, c);
              game.startRenovate();
              if (c.buildProject) { botStats.renovate++; done++; }
            }
          }
        }
      }
      // 2) 其它残骸拆平腾建址。武力线等野外全清完再统一拆（残骸可穿过，不急着清）；
      //    v1.3.2：escape/tech 必须随时拆，否则残骸占着地块，研究所/学校永远建不出来。
      if (MODE === "military" && !endgame && ruins().length >= 1) return done;
      const maxDrop = endgame ? 10 : 5;
      for (let i = 0; i < maxDrop; i++) {
        // 只拆低价值残骸；三条线的研究所/学校/警局都保护（科研/防御命脉）
        const drop = pendingCells().find((c) => {
          if (c.buildProject) return false;   // 正在翻新/施工的格子不能拆，否则材料白花、任务错乱
          if (siegeOnCell(c)) return false;   // 被攻城群盯着的残骸别拆平（保持残骸状态，僵尸会撤退）
          if (T.BUILDINGS[c.building] && T.BUILDINGS[c.building].wildOnly) return false;   // 池塘/树林/超市不可拆
          if (alive().some((s) => s.task && s.task.cellId === c.id)) return false;
          if (!endgame) {
            if (c.isBase && ["housing", "warehouse", "watchtower"].includes(c.building)) return false;
            if (["lab", "school", "police"].includes(c.building)) return false;
            if (MODE !== "military" && c.building === "farm") return false;
          }
          return true;
        });
        if (!drop) break;
        const s = free()[0];
        if (!s) break;
        sel(s, drop);
        // v1.3.2：拆平加了二次确认弹窗，确认标记必须是「格子 id」（游戏判 __pendingDemolishOk === c.id）；
        // 以前写 true 与数字格 id 恒不相等 → 只弹窗不拆，残骸占格堆到 51 个
        window.__pendingDemolishOk = drop.id;
        game.demolishPending();
        window.__pendingDemolishOk = null;
        if (!drop.pendingRenovation) { botStats.demolishPending++; done++; }
        else break;
      }
      return done;
    }

    function buildStep() {
      if (alive().some((s) => s.task && s.task.type === "build")) return 0;
      if (hqBusy()) return 0;                                    // E2b：逃离攻克期间别再锁人建造，留人保粮守家
      if (!canLock()) return 0;                                  // E2b：锁人预算
      // 武力线收尾期不再反复建东西：只为「全占 + 目标建筑」服务（目标建筑走 cityhallStep）
      if (MODE === "military" && militaryCleanupPhase()) return 0;
      const pop = alive().length;
      const order = [];
      if (MODE === "escape") {
        if (LEVEL_ID === 5) {
          // L5 逃离：长线（100~120 天），沿用旧逃离线修建顺序
          if (count("bar") === 0) order.push("bar");
          if (count("housing") < 2) order.push("housing");
          if (count("lab") === 0 && st.day >= 6) order.push("lab");
          if (count("school") === 0 && st.day >= 10) order.push("school");
          if (count("farm") === 0) order.push("farm");
          if (count("housing") < 3 && pop >= 5) order.push("housing");
          if (count("warehouse") < 2) order.push("warehouse");
          if (count("police") === 0 && st.day >= 15) order.push("police");
          if (count("watchtower") < 2 && st.day >= 15) order.push("watchtower");
          if (count("warehouse") < 3) order.push("warehouse");
          if (count("farm") < farmTarget()) order.push("farm");
          if (count("workshop") === 0 && st.day >= 20) order.push("workshop");
        } else {
          // L2~L4 逃离：短线（14~25 天）——先补住房（2 招募要位置）+ 仓库，再学校/农田
          if (count("housing") < 2) order.push("housing");
          if (count("warehouse") < 2) order.push("warehouse");
          if (count("school") === 0 && LEVEL_ID >= 3) order.push("school");
          if (count("farm") === 0) order.push("farm");
          if (count("farm") < farmTarget()) order.push("farm");
          if (count("housing") < 3 && pop >= 5) order.push("housing");
          if (count("warehouse") < 3 && T.foodCap() < need() * 3.5 + 5 && st.mat >= 2) order.push("warehouse");
        }
      } else if (MODE === "tech") {
        // L5 治愈线：必须真科研——先堆人口+粮，尽早研究所；酒吧放后面（别抢前期的建造位）
        if (count("housing") < 2) order.push("housing");
        if (count("farm") === 0) order.push("farm");
        if (count("lab") === 0) order.push("lab");
        if (count("bar") === 0 && st.day >= 6) order.push("bar");
        if (count("housing") < 3) order.push("housing");
        if (count("farm") < farmTarget()) order.push("farm");
        if (count("warehouse") < 2) order.push("warehouse");
        if (count("school") === 0 && st.day >= 12) order.push("school");
        if (count("warehouse") < 3) order.push("warehouse");
        if (count("police") === 0 && st.day >= 15) order.push("police");
        if (count("watchtower") < 2 && st.day >= 15) order.push("watchtower");
      } else {
        if (LEVEL_ID === 5) {
          // L5 武力：长线，旧武力线顺序（含研究所/学校；E2b 加警局/瞭望塔防守）
          if (count("bar") === 0) order.push("bar");
          if (count("housing") < 2 && pop >= T.housingCap() - 1) order.push("housing");
          if (count("farm") === 0) order.push("farm");
          if (count("lab") === 0 && st.day >= 8) order.push("lab");
          if (count("police") === 0 && st.day >= 10) order.push("police");
          if (count("watchtower") < 2 && st.day >= 12) order.push("watchtower");
          if (count("school") === 0 && st.day >= 12) order.push("school");
          if (count("housing") < 3 && pop >= T.housingCap() - 1) order.push("housing");
          if (count("warehouse") < 2 && (T.foodCap() < 60 && st.food > T.foodCap() - 12)) order.push("warehouse");
          if (count("farm") < farmTarget() && pop >= 5 && st.mat >= 4 && (st.day > 30 || st.food < need() * 3)) order.push("farm");
          if (count("warehouse") < 3 && st.mat >= 4 && (st.food > T.foodCap() - 15 || st.day > 40)) order.push("warehouse");
        } else if (LEVEL_ID >= 3) {
          // L3/L4 武力：短线也要防尸潮——尽早研究所（防御科技）+ 警局 + 瞭望塔
          if (count("housing") < 2 && pop >= T.housingCap() - 1) order.push("housing");
          if (count("farm") === 0) order.push("farm");
          if (count("lab") === 0 && st.day >= 6) order.push("lab");
          if (count("farm") < farmTarget() && st.food < need() * 3) order.push("farm");
          if (count("police") === 0 && st.day >= 8) order.push("police");
          if (count("watchtower") === 0 && st.day >= 10) order.push("watchtower");
          if (count("housing") < 3 && pop >= T.housingCap() - 1) order.push("housing");
          if (count("warehouse") < 3 && T.foodCap() < need() * 3.5 + 5 && st.mat >= 2) order.push("warehouse");
        } else {
          // L1 武力：短线——住房/农田/仓库，不建研究所与学校（前哨站 3 天收尾）
          if (count("housing") < 2 && pop >= T.housingCap() - 1) order.push("housing");
          if (count("farm") === 0 && st.food < need() * 2.5) order.push("farm");
          if (count("farm") < farmTarget() && st.food < need() * 2.5) order.push("farm");
          if (count("housing") < 3 && pop >= T.housingCap() - 1) order.push("housing");
          // 短线只在存粮上限真不够用时补仓库（旧口径见粮快满就建仓，白花行动点）
          if (count("warehouse") < 3 && T.foodCap() < need() * 3.5 + 5 && st.mat >= 2) order.push("warehouse");
        }
      }
      for (const key of order) {
        if (!T.canBuildType(key)) continue;
        if (foodUrgent() && key !== "farm" && key !== "warehouse") continue;   // E2b：粮食 < 4 天只补粮食链
        const raw = T.buildCostFor(key);
        const cost = T.effectiveMatCost(raw);
        // 别把留着修研究所/学校/农田的建材先花掉（建它们自己除外）
        const keepForRecovery = (key === "lab" || key === "school") ? 0 : recoveryReserve(null);
        if (st.mat < cost + hallReserve() + keepForRecovery) continue;
        // 农田只建在基地旁（4 格内），免得变成前哨靶子
        const ruin = ruins()
          .filter((c) => (key !== "farm" || distBase(c) <= 4) && !siegeOnCell(c))
          .sort((a, b) => distBase(a) - distBase(b))[0];
        const s = free().sort((a, b) => eff(b, "construction") - eff(a, "construction"))[0];
        if (!s) return 0;
        if (ruin) {
          sel(s, ruin);
          game.startBuild(key);
          if (s.task) { botStats.builds++; return 1; }
          return 0;
        }
        // v1.5：没有空地可建时，把低价值 / 多余的野外建筑改造成需要的建筑
        // （旧 bot 只认空地，L2 学校拖到第 11~15 天才建起来）
        const convertible = (c) => {
          if (!c.building || c.building === "ruin" || c.isBase || isTarget(c) || c.buildProject) return false;
          if (["bar", "watchtower", "hospital", "police", "workshop"].includes(c.building)) return true;
          if (c.building === "farm" && count("farm") > farmTarget()) return true;
          if (c.building === "warehouse" && count("warehouse") > (LEVEL_ID >= 5 ? 3 : 2)) return true;
          if (c.building === "housing" && count("housing") > 3) return true;
          return false;
        };
        const conv = st.map
          .filter((c) => mine(c) && convertible(c) && !siegeOnCell(c) && !alive().some((x) => x.task && x.task.cellId === c.id))
          .sort((a, b) => distBase(a) - distBase(b))[0];
        if (!conv) continue;
        const rawC = Math.max(0, T.buildingMatCost(key) - Math.floor(T.buildingMatCost(conv.building) / 2));
        if (st.mat < T.effectiveMatCost(rawC) + hallReserve() + keepForRecovery) continue;
        sel(s, conv);
        game.startRebuild(key);
        if (s.task) { botStats.builds++; return 1; }
        return 0;
      }
      return 0;
    }

    // ---------- 占领（v1.4 已取消：清空+侦察即为已控制，无需占格） ----------
    function claimStep(maxN) { return 0; }

    // ---------- 战斗 ----------
    function pickTarget() {
      const pool = st.map.filter((c) => c.type !== "forest" && c.type !== "ruins" && c.type !== "river" && !isTarget(c) && !mine(c) && !c.cleared && c.zombie > 0 && vis(c) > 0);
      if (!pool.length) return null;
      const top3 = outFree().sort((a, b) => eff(b, "attack") - eff(a, "attack")).slice(0, 3);
      const sum3 = top3.reduce((n, x) => n + eff(x, "attack"), 0);
      const score = (c) => {
        const p = chance(sum3, c.zombie);
        const route = MODE === "escape" ? distHQ(c) : distBase(c);
        // v1.5：手里没有可建造的空地时，优先清掉「荒地格」来腾建造位（学校/农田/住房都等它）
        const slotBonus = (ruins().length === 0 && !c.building) ? -2.5 : 0;
        return (1 - p) * 10 + route * 0.35 + slotBonus;
      };
      pool.sort((a, b) => score(a) - score(b));
      return pool[0];
    }

    function bestTeam(c, maxN) {
      const pool = outFree().sort((a, b) => eff(b, "attack") - eff(a, "attack"));
      if (!pool.length) return null;
      let best = null;
      for (let n = 1; n <= Math.min(maxN, pool.length); n++) {
        const team = pool.slice(0, n);
        const sum = team.reduce((s, x) => s + eff(x, "attack"), 0);
        const p = chance(sum, c.zombie);
        if (p >= 0.78) return { team, sum, p };
        if (!best || p > best.p) best = { team, sum, p };
      }
      return best;
    }

    function fightStep() {
      for (let i = 0; i < 8; i++) {
        if (st.gameOver) break;
        if (st.morale <= 22 || st.food <= 0) break;
        const c = pickTarget();
        if (!c) break;
        const cand = bestTeam(c, 3); // v1.5：游戏 selectedTeam 最多 3 人
        if (!cand || !cand.team.length) break;
        // v1.4 教训：48% 成功率清除失败 83 次、白吃行动点 → 主目标只打 ≥66%；
        // 但剩余人闲着也是闲着：还有 ≥3 人空闲时，允许一次 ≥55% 的尝试（打的是残留硬格）
        if (cand.p < 0.66) {
          if (!(cand.p >= 0.55 && outFree().length >= 3)) break;
        }
        // 领队给攻击最低的人：lead 每 3 胜 +1，成长摊给全队
        const team = cand.team.slice().sort((a, b) => eff(a, "attack") - eff(b, "attack"));
        selTeam(team, c);
        game.attack();
        if (c.cleared) botStats.clears++;
        else botStats.attackFails++;
      }
    }

    // ---------- 侦察 ----------
    // cleanup=false：一天前段的「主侦察」一次，只用高侦察者；cleanup=true：一天收尾时把空闲的人用去试
    function scoutStep(maxN, cleanup) {
      // v1.5：优先「已清除未侦察」（一侦察即已控制）与撤离点；空闲收尾时放宽成功率
      let n = 0;
      const cap = maxN == null ? 1 : maxN;
      const firstMin = cleanup ? 0.25 : 0.30;
      const restMin = cleanup ? 0.20 : 0.55;
      const clearedMin = cleanup ? 0.10 : 0.25;
      for (let i = 0; i < cap; i++) {
        const s = outFree().sort((a, b) => eff(b, "scout") - eff(a, "scout"))[0];
        if (!s) break;
        let target = null;
        if (MODE === "escape") {
          const hq = hqCell();
          if (hq && !hq.scouted && vis(hq) > 0) {
            const p = chance(eff(s, "scout"), scoutDiff(hq));
            if (p >= (cleanup ? 0.20 : 0.30)) target = hq;
          }
        }
        if (!target) {
          const rate = (c) => chance(eff(s, "scout"), scoutDiff(c));
          const cands = st.map.filter((c) => T.isExplorable(c) && !isTarget(c) && !c.scouted && vis(c) > 0 && !mine(c));
          const clearedCands = cands.filter((c) => c.cleared);
          if (clearedCands.length) {
            // 已清除未侦察：一侦察就变已控制，是当前最短路径；空闲的人哪怕成功率低也值得试
            const minP = i === 0 ? clearedMin : 0.10;
            target = clearedCands.filter((c) => rate(c) >= minP)
              .sort((a, b) => rate(b) - rate(a) || ((MODE === "escape" ? distHQ(a) - distHQ(b) : distBase(a) - distBase(b))))[0] || null;
          } else if (!cleanup) {
            // 主侦察（阿岩）≥30%；收尾空闲者放宽到 20~25%（只试）
            const minP = i === 0 ? firstMin : restMin;
            target = cands.filter((c) => rate(c) >= minP)
              .sort((a, b) => ((MODE === "escape" ? distHQ(a) - distHQ(b) : distBase(a) - distBase(b))) ||
                (a.zombie - b.zombie))[0] || null;
          } else {
            // 收尾只补「已清除未侦察」的格；别把空闲的人全拿去开新图（L5 曾 37 侦察 / 13 清除）
            target = null;
          }
        }
        if (!target) break;
        sel(s, target);
        game.scout();
        if (target.scouted) { botStats.scouted++; n++; }
        // 失败不整体 break——后面还有空闲/次优侦察者可以接着试
      }
      return n;
    }

    // ---------- 装备 ----------
    // v1.5.0（05）：装备后物品栏会保持打开并记住滚动位置；bot 关掉它，避免挡住后续弹窗
    function equipAndClose(itemId, survivorId) {
      game.equipEquipment(itemId, survivorId);
      if (modalOpen()) {
        try { game.closeModal(); } catch (e) {}
      }
    }
    function equipStep() {
      const inv = st.inventory || [];
      const freeItems = (type) => inv.filter((e) => e.type === type && !e.equippedBy);
      const wscore = (w) => {
        const atk = (w.stats && w.stats.attack) || 0;
        return w.weaponKind === "ranged" ? atk - ((st.ammo || 0) < 6 ? 3 : 0) : atk;
      };
      const weapons = freeItems("weapon").sort((a, b) => wscore(b) - wscore(a));
      const armors = freeItems("armor").sort((a, b) => ((b.stats && b.stats.defense) || 0) - ((a.stats && a.stats.defense) || 0));
      const others = freeItems("other").sort((a, b) => {
        const val = (e) => Object.values(e.stats || {}).reduce((n, v) => n + v, 0);
        return val(b) - val(a);
      });
      // 先给最高攻的配武器
      const fighters = alive().sort((a, b) => eff(b, "attack") - eff(a, "attack"));
      for (const s of fighters) {
        const cur = s.equipment.weapon;
        const best = weapons[0];
        if (best && (!cur || wscore(best) > wscore(cur) + 1)) {
          const id = best.id;
          equipAndClose(id, s.id);
          const idx = weapons.findIndex((w) => w.id === id);
          if (idx >= 0) weapons.splice(idx, 1);
        }
      }
      // 防具优先给驻农田/基地的人（防围殴），再轮到其他人
      const armorOrder = alive().sort((a, b) => {
        const pa = (a.task && a.task.type === "station") ? 1 : 0;
        const pb = (b.task && b.task.type === "station") ? 1 : 0;
        return pb - pa || eff(b, "defense") - eff(a, "defense");
      });
      for (const s of armorOrder) {
        if (s.equipment.armor) continue;
        const best = armors.shift();
        if (!best) break;
        equipAndClose(best.id, s.id);
      }
      for (const s of fighters) {
        if (s.equipment.other) continue;
        const best = others.shift();
        if (!best) break;
        equipAndClose(best.id, s.id);
      }
    }

    // ---------- 招募 / 训练 / 研究 / 商人 ----------
    function recruitStep() {
      // 科技线难度最高：科研/种植/防御全要人，人口目标拉到 12；逃离线 L2~L4 目标 45 用 6 人（4 原班 + 2 招募），L5 凑 10 人
      // E2b：武力线 L3/L4 拉到 8、L5 拉到 10（旧 bot 写死 6；v1.5 的 7~9 核心图 + 25 波，6 人同时清格/守家/种田不够）
      const targetPop = MODE === "escape" ? (LEVEL_ID >= 5 ? 10 : 6)
        : MODE === "tech" ? 12
        : (LEVEL_ID >= 5 ? 10 : LEVEL_ID >= 3 ? 8 : 6);
      if (alive().length >= Math.min(T.housingCap(), targetPop)) return 0;
      if (foodUrgent()) return 0;                                  // E2b：粮食 < 4 天先别添嘴
      const foodGate = MODE === "escape" ? 2.5 : 3;
      if (st.food < need() * foodGate) return 0;
      if (st.morale < (MODE === "escape" ? 30 : 38)) return 0;
      let n = 0;
      const maxTry = alive().length >= 8 ? 2 : 1; // 小人口只试 1 次（一次招募占 2 人行动）
      for (let i = 0; i < maxTry; i++) {
        if (alive().length >= Math.min(T.housingCap(), targetPop)) break;
        const c = st.map.find((x) => mine(x) && !isTarget(x) && x.survivorFound && (x.recruitTries || 0) < 3);
        if (!c) break;
        const team = outFree().sort((a, b) => eff(b, "leadership") - eff(a, "leadership")).slice(0, 2);
        if (!team.length) break;
        const sum = team.reduce((s, x) => s + eff(x, "leadership"), 0);
        // v1.3.2：原来要求成功率 ≥35% 才试，导致很多格从没试过；放宽到 15%（逃离线 10%），失败 3 次会自动弃格
        const minChance = MODE === "escape" ? 0.10 : 0.15;
        if (chance(sum, zoneDiff(c)) < minChance) break;
        selTeam(team, c);
        const before = alive().length;
        game.recruit();
        if (alive().length > before) { botStats.recruits++; n++; }
        else break;
      }
      return n;
    }

    // 武力/逃离线战力补充：学校训练攻击（研究统一走 researchStep / 防御科技优先；科技线的科研训练走 techTrainStep）
    function powerStep() {
      if (MODE === "tech") return 0;
      const school = st.map.find((c) => mine(c) && c.building === "school" && !c.damaged);
      if (!school) return 0;
      if (st.food < need() * 2.2 || st.morale < 35) return 0;
      if (foodUrgent()) return 0;                                // E2b：粮食紧先不锁人训练
      if (!canLock()) return 0;                                  // E2b：锁人预算
      // 逃离线：E2b——用「明天可出击的计划」判断够不够；够就不再新开训练（别把训练锁成无底洞）
      if (MODE === "escape" && SPEC.evac) {
        const p = escapeCalc(true);
        if (p && p.ok) return 0;
      }
      // 逃离线靠队攻堆守卫档：有学校就挂 1~2 人训练（E2b：不再开 3 人训练位，留够人搜刮/招募/清格）
      // 武力线短关不靠训练（清格/装备成长够）；L5 武力沿用旧 1~2 个训练位
      const want = MODE === "escape"
        ? Math.min(2, Math.max(1, Math.ceil(alive().length * 0.25)))
        : (LEVEL_ID >= 5 ? (alive().length >= 6 ? 2 : 1)
          : (alive().length >= 6 ? 1 : 0));
      let done = 0;
      for (let g = 0; g < want; g++) {
        const training = alive().filter((s) => s.task && s.task.type === "train").length;
        if (training >= want) break;
        const s = free().sort((a, b) => eff(a, "attack") - eff(b, "attack"))[0];
        if (!s) break;
        sel(s, school);
        game.trainSkill("attack");
        if (s.task) { botStats.trains++; done++; }
        else break;
      }
      return done;
    }

    // v1.3.2：工作间研发支线科技（宿舍扩容/制药/流水线等），不占主线科研
    function sideResearchStep() {
      if (MODE !== "escape") return 0;
      if (foodUrgent()) return 0;                                // E2b：粮食紧先不锁人
      if (!canLock()) return 0;
      const shop = st.map.find((c) => mine(c) && c.building === "workshop");
      if (!shop) return 0;
      if (T.workshopBusy(shop) >= T.workshopSlots(shop)) return 0;
      const avail = T.sidePool().filter((p) => !st.tech.done[p.key] && p.req.every((k) => st.tech.done[k]));
      if (!avail.length) return 0;
      const s = free().sort((a, b) => eff(b, "research") - eff(a, "research"))[0];
      if (!s) return 0;
      sel(s, shop);
      game.startSideResearch(avail[0].key);
      return s.task ? 1 : 0;
    }

    function merchantStep() {
      const m = st.merchant;
      if (!m || !m.stock) return 0;
      const buyer = free()[0];
      if (!buyer) return 0;
      // v1.3.2：缺建材就买建材（每批 ≤8 件、6 食物/件）——只给逃离/科技线；武力线食物要留给粮仓，买了会饿死
      if (MODE !== "military" && st.mat < 8 && st.food > need() * 2 + 10) {
        sel(buyer, st.map[m.cellId]);
        game.buyMerchantMat();
        return 1;
      }
      if (MODE !== "escape") return 0;
      // 逃离线：总攻击力已够攻克就不再买装备，把食物留给攻克那几天
      if (SPEC.evac) {
        const hq = hqCell();
        const needAtk = Math.max(...SPEC.evac.tiers);
        const needSum = SPEC.evac.tiers.length >= 3 ? Math.ceil(needAtk * 1.05) : needAtk;
        if (hq && hq.scouted && alive().reduce((n, s) => n + eff(s, "attack"), 0) >= needSum) return 0;
      }
      const naked = alive().filter((s) => !s.equipment.weapon).sort((a, b) => eff(a, "attack") - eff(b, "attack"));
      if (!naked.length) return 0;
      const idx = m.stock.findIndex((it) => !it.sold && it.eq && it.eq.type === "weapon");
      if (idx < 0) return 0;
      const price = m.stock[idx].price;
      if (st.food < price + Math.max(6, need() * 1.5)) return 0;
      sel(buyer, st.map[m.cellId]);
      game.buyMerchantItem(idx, "food");
      if (m.stock[idx].sold) { equipStep(); return 1; }
      return 0;
    }

    // v1.3.2：建材兜底——拆远处多余的野外仓库/住宿回料（各返还一半成本）
    function salvageStep() {
      if (MODE === "military") return 0;   // 武力线不拆自己建筑：会掉人口/食物上限，实测直接饿死
      if (st.mat >= 6) return 0;
      const junk = st.map.filter((c) => mine(c) && !c.isBase &&
        (c.building === "warehouse" || c.building === "housing") &&
        count(c.building) > 3 &&
        !alive().some((s) => s.task && s.task.cellId === c.id));
      const target = junk.sort((a, b) => distBase(b) - distBase(a))[0];
      if (!target) return 0;
      const s = free()[0];
      if (!s) return 0;
      sel(s, target);
      game.demolishBuilding();
      return target.building === "ruin" ? 1 : 0;
    }

    // ---------- 尸潮驻守 ----------
    function normalizeStations() {
      // 当前受威胁格（攻城群 2 格内，或是它的目标格）：守军留着，别每天放回再重新驻 → 反复驻扎/取消
      const threatened = new Set();
      for (const g of (st.siege.activeGroups || [])) {
        if (g.targetCellId != null) { const tc = st.map[g.targetCellId]; if (tc) threatened.add(tc.id); }
        const gc = st.map[g.cellId];
        if (!gc) continue;
        st.map.forEach((c) => {
          if (Math.abs(c.x - gc.x) + Math.abs(c.y - gc.y) <= 2) threatened.add(c.id);
        });
      }
      let barKept = 0;
      let released = 0;
      const list = alive().filter((s) => s.task && s.task.type === "station");
      list.sort((a, b) => {
        const ca = cellAt(a.task.cellId);
        const cb = cellAt(b.task.cellId);
        const ra = ca && ca.building === "bar" ? 1 : 2;
        const rb = cb && cb.building === "bar" ? 1 : 2;
        return ra - rb || eff(b, "defense") - eff(a, "defense");
      });
      for (const s of list) {
        const c = cellAt(s.task.cellId);
        const isBar = c && c.building === "bar" && !c.pendingRenovation;
        // v1.3.2：农田驻扎已不产粮，不再保留农田驻军（受威胁格由下方统一保留）
        if (isBar && barKept < 1 && alive().length >= 5) { barKept++; continue; }
        if (c && threatened.has(c.id)) continue;   // 守军还在岗位上，保留
        sel(s, null);
        game.unstation();
        botStats.unstations++;
        released++;
      }
      return released;
    }

    function reserveDefenders(maxOverride) {
      const groups = [...threatGroups(), ...incomingGroups()];
      if (!groups.length) return 0;
      const wanted = new Map();
      const put = (c, power) => {
        if (!c || !mine(c) || c.damaged) return;   // 破损格不能驻扎、防御按 0 算
        const cur = wanted.get(c.id);
        if (!cur || cur.power < power) wanted.set(c.id, { cell: c, power });
      };
      const seenGroups = new Set();
      for (const g of groups) {
        if (seenGroups.has(g)) continue;
        seenGroups.add(g);
        if (g.targetCellId != null) {
          const tc = st.map[g.targetCellId];
          if (!tc || !mine(tc)) continue;           // 目标已丢失 → 该群会撤退，不用守
          const hit = firstHitCell(g) || tc;        // E2b：守「路线第一个被撞的格」，不是最近的占领格
          if (hit) put(hit, g.power);
        } else {
          const gc = st.map[g.cellId];
          if (!gc) continue;
          const occ = st.map.filter(mine).sort((a, b) =>
            (Math.abs(a.x - gc.x) + Math.abs(a.y - gc.y)) - (Math.abs(b.x - gc.x) + Math.abs(b.y - gc.y)));
          if (occ.length) put(occ[0], g.power);
        }
      }
      if (!wanted.size) return 0;
      // 目标建筑 / 农田 / 仓库最贵（粮食与上限命脉），其次住房、科研/警局；待建空地（null / ruin）按 85 算
      const VALUE = { outpost: 120, cityhall: 120, farm: 110, warehouse: 105, housing: 95, lab: 85, school: 80, police: 70, bar: 60, watchtower: 40, hospital: 25, evac: 0 };
      const cellValue = (c) => {
        if (!c.building || c.building === "ruin") return 85;   // E2b：荒地/残骸是待建空地，也要守
        return VALUE[c.building] || 0;
      };
      const list = [...wanted.values()]
        .filter((w) => cellValue(w.cell) > 0 && T.cellDefPower(w.cell) < w.power)
        .sort((a, b) => cellValue(b.cell) - cellValue(a.cell));
      if (!list.length) return 0;
      const guards = free().sort((a, b) => (eff(b, "defense") - eff(b, "attack") * 0.3) - (eff(a, "defense") - eff(a, "attack") * 0.3));
      // 守军按「缺多少防御」算人头；E2b：先留够粮/干活的人（粮食紧时再留 1 个），最多 6 人
      // 攻克撤离点/总部期间家里只剩留守的人：只留 1 个搜刮手，其余优先守仓库/农田（掉仓库会把粮仓上限打掉）
      const keepFree = hqBusy() ? 1 : Math.max(1, Math.min(4, minFreeTarget() + (foodUrgent() ? 1 : 0)));
      const maxDef = maxOverride != null ? Math.min(maxOverride, guards.length) : Math.max(0, Math.min(6, guards.length - keepFree));
      let used = 0;
      const takeGuard = () => {
        while (guards.length) {
          const s = guards.shift();
          if (s && T.canAct(s)) return s;
        }
        return null;
      };
      const stationOn = (s, cell) => {
        sel(s, cell);
        game.station();
        if (!s.task) return false;
        used++;
        botStats.stations++;
        return true;
      };
      // 能给 c 提供外援的相邻占领格：普通建筑要上下左右相邻，瞭望塔 3×3；且该格自己不施工/非残骸
      const helperCells = (c) => st.map.filter((o) => o !== c && mine(o) && !o.buildProject && !o.damaged &&
        (o.building === "watchtower" ? Math.abs(o.x - c.x) <= 1 && Math.abs(o.y - c.y) <= 1 : Math.abs(o.x - c.x) + Math.abs(o.y - c.y) === 1))
        .sort((a, b) => (VALUE[b.building] || 0) - (VALUE[a.building] || 0));
      // E2b：守不住的不硬驻——用现有驻扎 + 手头能派的守军估这一格最多能堆到多少防御
      const canSave = (c, power) => {
        if (T.cellDefPower(c) >= power) return true;
        const ownSlots = Math.max(0, 2 - T.cellGarrison(c).length);
        const extSlots = Math.max(0, 2 - T.cellDefParts(c).extCount);
        const helpers = helperCells(c);
        const defs = guards.map((s) => eff(s, "defense")).sort((a, b) => b - a);
        let potential = T.cellDefPower(c);
        let idx = 0;
        for (let i = 0; i < ownSlots && idx < defs.length; i++) potential += defs[idx++];
        if (helpers.length) for (let i = 0; i < extSlots && idx < defs.length; i++) potential += defs[idx++];
        if (c.building === "police" && ownSlots > 0) potential = Math.round(potential * 1.15);   // 警局本格驻人 ×1.15（近似）
        return potential >= power;
      };
      for (const w of list) {
        if (used >= maxDef) break;
        const c = w.cell;
        if (!canSave(c, w.power)) continue;          // E2b：守不住就别浪费守军，留人去突袭/搜刮
        // 1) 本格驻 2 人
        while (T.cellDefPower(c) < w.power && T.cellGarrison(c).length < 2 && used < maxDef) {
          const s = takeGuard();
          if (!s) break;
          if (!stationOn(s, c)) break;
        }
        // 2) 还差 → 相邻格外援（每格最多额外算 2 人，按防御取高）
        if (T.cellDefPower(c) < w.power && used < maxDef) {
          for (const h of helperCells(c)) {
            if (used >= maxDef || T.cellDefPower(c) >= w.power) break;
            while (T.cellDefPower(c) < w.power && T.cellDefParts(c).extCount < 2 && T.cellGarrison(h).length < 2 && used < maxDef) {
              const s = takeGuard();
              if (!s) break;
              if (!stationOn(s, h)) break;
            }
          }
        }
      }
      return used;
    }

    // ---------- 提前突袭尸群（v1.4 机制；旧 bot 没用过，L3~L5 防线总被撞穿） ----------
    function ambushStep() {
      const groups = st.siege.activeGroups || [];
      if (!groups.length) return 0;
      // 只处理「路上第一格守不住」的尸群，按威胁小到大（先打弱的）
      const risky = groups
        .filter((g) => {
          if (g.targetCellId == null) return false;
          const tc = st.map[g.targetCellId];
          if (!(tc && mine(tc))) return false;
          const hit = firstHitCell(g) || tc;
          return !!hit && mine(hit) && T.cellDefPower(hit) < g.power;
        })
        .sort((a, b) => a.power - b.power);
      let done = 0;
      for (const g of risky) {
        if (st.gameOver || done >= 2) break;
        const gc = st.map[g.cellId];
        const tc = g.targetCellId != null ? st.map[g.targetCellId] : null;
        if (!gc || !tc) continue;
        const hit = firstHitCell(g) || tc;
        if (!hit || !mine(hit)) continue;
        // 该格如果被驻扎/状态变化已经守住，就跳过
        if (T.cellDefPower(hit) >= g.power) continue;
        const needCut = g.power - T.cellDefPower(hit);
        const pool = outFree().sort((a, b) => eff(b, "attack") - eff(a, "attack"));
        if (!pool.length) break;
        let team = null;
        for (let n = 1; n <= Math.min(3, pool.length); n++) {
          const t = pool.slice(0, n);
          const sum = t.reduce((x, s) => x + eff(s, "attack"), 0);
          const p = chance(sum, g.power);
          const cut = Math.round(sum * 0.6);
          if (p >= 0.60 && cut >= Math.min(needCut, Math.ceil(g.power * 0.5))) { team = t; break; }
        }
        if (!team) continue;
        const idx = (st.siege.activeGroups || []).filter((x) => x.cellId === gc.id).indexOf(g);
        if (idx < 0) continue;
        selTeam(team, gc);
        game.ambush(idx);
        botStats.ambushes = (botStats.ambushes || 0) + 1;
        done++;
        // ambush() 成功后可能重开弹窗；清掉再继续
        try { game.closeModal(); } catch (e) {}
      }
      return done;
    }

    // ---------- 终局 ----------
    function cityhallStep() {
      if (MODE !== "military" || st.cityhall) return 0;
      const gk = goalKey();
      if (!gk) return 0;
      if (!T.cityhallReady()) return 0;
      const buildDays = (T.BUILDINGS[gk] && T.BUILDINGS[gk].buildDays) || 3;
      const costMat = T.buildingMatCost(gk);
      // 目标建筑要 buildDays 天、每天照吃粮：粮不够先攒粮，别带着空粮仓开工
      const foodGate = Math.min(T.foodCap() - 2, Math.max(need() * (buildDays + 2), gk === "cityhall" ? 45 : 15));
      if (st.food < foodGate) return 0;
      if (st.mat < costMat) {
        const m = st.merchant;
        const buyer = free()[0];
        if (m && buyer && st.food >= 12 && (m.matBought || 0) < 8) {
          sel(buyer, st.map[m.cellId]);
          game.buyMerchantMat();
          return 1;
        }
        const spare = st.map
          .filter((c) => mine(c) && !c.isBase && ["housing", "bar", "warehouse"].includes(c.building) && !siegeOnCell(c))
          .sort((a, b) => distBase(b) - distBase(a))[0]; // 拆最远的非基地格
        const s = free()[0];
        if (spare && s) {
          sel(s, spare);
          game.demolishBuilding();
          botStats.demolishBuilding++;
          return 1;
        }
        return 0;
      }
      const s = free().sort((a, b) => eff(b, "construction") - eff(a, "construction"))[0];
      // 目标建筑建在「空地/残骸」上，别把基地住房/仓库顶掉
      const c = st.map
        .filter((x) => mine(x) && (!x.building || x.building === "ruin") && !isTarget(x) && !x.buildProject && !siegeOnCell(x))
        .sort((a, b) => distBase(a) - distBase(b))[0];
      if (!s || !c) return 0;
      sel(s, c);
      game.startCityhall();
      if (st.cityhall) { botStats.cityhallTries++; return 1; }
      return 0;
    }

    // E2b：逃离出击——按 escapeCalc 的出击计划执行。
    //  - early=true 只在「库存粮够撑满全程 + 余量」时提前走；否则等当天收尾（先让留家的人去搜刮）
    function escapePush(early) {
      const plan = escapeCalc(false);
      if (!plan || !plan.ok) return 0;
      if (early) {
        if (plan.home > 0) return 0;
        if (plan.stock < plan.consume + need()) return 0;   // 留 1 天余量，别卡线开打
      }
      // 指定留家的人必须已「退场」（已行动，或还留着种植/驻扎任务）；没退场的会被 assaultHQ 一起带走
      if (plan.designated.some((s) => !s.actedToday && !s.task)) return 0;
      // 要出击的人里，驻扎/种植的先停下（它们要一起走）
      plan.team.forEach((s) => {
        if (!s.task) return;
        if (s.task.type === "station") { sel(s, null); game.unstation(); }
        else if (s.task.type === "plant") { try { game.cancelPlant(s.task.cellId); } catch (e) {} }
      });
      // 按游戏 assaultHQ 的口径重新取队（它收走所有「无任务且今日未行动」的人，最多 10 个）
      const team = alive().filter((s) => s.hp >= s.hpMax * 0.1 && !s.task && !s.actedToday).slice(0, 10);
      const sum = team.reduce((n, s) => n + eff(s, "attack"), 0);
      if (sum < plan.needSum) return 0;
      sel(team[0], plan.hq);
      game.assaultHQ();
      botStats.assaults++;
      return 1;
    }

    // ---------- 一天 ----------
    function preDay() {
      const nd = need();
      // 配给：粮紧就开；收尾期（人口多、已没地方搜刮）主动开一轮续命
      const tight = st.food < nd * 1.6 && st.food < T.foodCap() * 0.6;
      const endgameHunger = st.day > 55 && !st.ration.active && st.food < nd * 5 && st.morale >= 55;
      const cityhallHunger = !!st.cityhall && !st.ration.active && st.food < nd * 4 && st.morale >= 30;
      // E2b：攻克撤离点/总部期间不新开配给（配给每天 -3 心情 → 有效攻击会降，可能让 7/10 天任务白跑）
      if (!st.ration.active && !hqBusy() && st.day >= (st.ration.cooldownUntil || 0) && st.morale >= 30 && (tight || endgameHunger || cityhallHunger)) {
        game.toggleRation();
        botStats.rations++;
      }
      normalizeStations();
      // reserveDefenders 放到 doActions：先看能不能用空闲的人提前突袭削弱尸群，再决定谁去驻扎
    }

    // v1.4：农田清空+侦察即为可用，无需再占（farmClaimStep 保留为空，farmStaffStep 直接用）
    function farmClaimStep() { return 0; }

    // ---------- 科技线专用（主线研究 / 血清 / 训练补点） ----------
    const mainsDone = () => T.mainResearchDone();
    const labCell = () => st.map.find((c) => mine(c) && c.building === "lab");

    // 血清：主线完成 + 有「基础科研点数 ≥20」的人空闲 → 立刻发起（必须排在训练/研究之前）
    function serumPush() {
      if (MODE !== "tech" || LEVEL_ID !== 5 || st.research.serum) return 0;
      const lab = labCell();
      if (!lab || !mainsDone()) return 0;
      const owner = alive().filter((s) => !s.task && !s.actedToday)
        .sort((a, b) => (b.research || 0) - (a.research || 0))
        .find((s) => (s.research || 0) >= 20);   // 游戏判定用基础点数，装备加成不算
      if (!owner) return 0;
      sel(owner, lab);
      game.startSerumResearch(true); // true：跳过首触讲解弹窗（bot 不需要）
      return 1;
    }

    // 主线研究（策略沿用旧 bot：防御最重要）：
    //   ① 防御科技优先：d01→d04（全员防御 +8）→ b01→b03（每格塔防 +15）
    //   ② 再按原表顺序补其他主线（c→f→l→b…）
    //   派科研点数最高的人（每次取最高，自然收敛到同一人，科研点不分摊）
    const DEF_TECH = ["d01_zbio", "d02_infect", "d03_mutant", "d04_tacdef", "b01_tower_base", "b02_tower_auto", "b03_tower_net"];
    function researchStep() {
      const lab = labCell();
      if (!lab) return 0;
      if (alive().some((s) => s.task && s.task.type === "research")) return 0;
      if (st.food < need() * 2.2 || st.morale < 30) return 0;
      if (foodUrgent()) return 0;                                // E2b：粮食 < 4 天先保粮
      if (!canLock()) return 0;                                  // E2b：锁人预算
      // v1.5：只从本关主线池里挑（逐关科技池；否则会挑到本关没有的项目永远发不动）
      const avail = T.mainPool().filter((p) => !st.tech.done[p.key] && p.req.every((k) => st.tech.done[k]));
      // 武力/逃离线只研究防御类（d01~d04 / b01~b03）；治愈线才把所有主线研究完（E2b：治愈线也先防御类）
      const pool = MODE === "tech" ? avail.slice() : avail.filter((p) => DEF_TECH.includes(p.key));
      if (!pool.length) return 0;
      const prio = (p) => {
        const di = DEF_TECH.indexOf(p.key);
        if (di >= 0) return di;
        return 100 + T.techProjects.findIndex((q) => q.key === p.key);
      };
      pool.sort((a, b) => prio(a) - prio(b));
      // E2b：固定同一位科研手（每完成一项科研研究 +1；25 项后自然 ≥20 触发血清）
      // 旧逻辑每次挑「当下最空闲的最高研究者」，换人会把点数摊开，25 项后没人到 20，只能再训练 70 天
      const s = alive().filter((x) => x.status !== "dead" && x.status !== "left")
        .sort((a, b) => (b.research || 0) - (a.research || 0))[0];
      if (!s) return 0;
      // 首席若在驻扎/种植，先停下（可逆任务）；被别的不可中断任务占着就先等
      if (s.task && (s.task.type === "station" || s.task.type === "plant")) {
        if (s.task.type === "station") { sel(s, null); game.unstation(); }
        else { try { game.cancelPlant(s.task.cellId); } catch (e) {} }
      }
      if (!T.canAct(s)) return 0;
      sel(s, lab);
      game.startResearch(pool[0].key);
      if (s.task) { botStats.researches++; return 1; }
      return 0;
    }

    // 科技线训练：主线做完、且科研点最高的人还不到 20 才练（别为了练人拖慢主线）
    function techTrainStep() {
      if (MODE !== "tech") return 0;
      if (!mainsDone()) return 0;
      const top = alive().sort((a, b) => (b.research || 0) - (a.research || 0))[0];
      if (!top || (top.research || 0) >= 20) return 0;
      const school = st.map.find((c) => mine(c) && c.building === "school" && !c.damaged);
      if (!school) return 0;
      if (alive().some((s) => s.task && s.task.type === "train")) return 0;
      if (st.food < need() * 2.2 || st.morale < 30) return 0;
      if (foodUrgent()) return 0;                                // E2b：粮食紧不锁人训练
      if (!canLock()) return 0;
      if (free().length < 1) return 0;
      // E2b：训练首席本人（基础科研点最高），别训练带装备加成的人
      if (top.task && (top.task.type === "station" || top.task.type === "plant")) {
        if (top.task.type === "station") { sel(top, null); game.unstation(); }
        else { try { game.cancelPlant(top.task.cellId); } catch (e) {} }
      }
      const s = T.canAct(top) ? top : null;
      if (!s) return 0;
      sel(s, school);
      game.trainSkill("research");
      if (s.task) { botStats.trains++; return 1; }
      return 0;
    }

    function doActions() {
      healStep();
      if (st.gameOver) return;

      // 0) 终局目标最优先
      if (MODE === "military") { cityhallStep(); }
      else if (MODE === "escape") { if (escapePush(true)) return; }   // E2b：只提前走「粮够全程」的安全出击
      else if (MODE === "tech") { if (serumPush()) return; }

      // 武力收尾冲刺：行动点优先给「清残骸 + 补侦察 + 清被攻占格」
      const rush = MODE === "military" && militaryCleanupPhase();
      const hq = hqBusy();                                            // E2b：正在攻克撤离点/总部（家里只保粮、守家）
      let evReady = false;
      if (!hq && MODE === "escape") {
        const p0 = escapeCalc(false);
        evReady = !!(p0 && p0.ok);
        if (evReady) {
          // E2b：先让「要留家搜刮」的人退出出击名单（停掉种植/驻扎去搜刮）；其余人留着当队伍
          p0.designated.forEach((s) => {
            if (s.task && s.task.type === "station") { sel(s, null); game.unstation(); }
            else if (s.task && s.task.type === "plant") { try { game.cancelPlant(s.task.cellId); } catch (e) {} }
          });
          if (p0.designated.length) scavengeStep(p0.designated.length, true);
        }
      }

      // 1) 尸潮：守不住的格先用空闲的人提前突袭削弱；再按缺多少防御驻守（驻守不耗行动点）
      // E2b：今天就要出击（evReady）时不派队去突袭/驻守，免得队伍成员被用掉
      if (!evReady) {
        if ((st.siege.activeGroups || []).length && !(hq && foodUrgent())) ambushStep();
        if (threatClose()) reserveDefenders(rush ? 1 : undefined);
      }

      // E2b：粮食 < 4 天日耗 → 先保粮（种植手 / 搜刮 / 修农田仓库），别让训练/经营/研究把人锁空
      if (foodUrgent() && !hq && !evReady) {
        farmStaffStep();
        scavengeStep(2);
        pendingStep();
      }

      // E2b：招募提到科研/侦察/训练之前——人口 = 行动点，先招人（占 2 个行动点），别让 scout/科研先把人用光
      if (!rush && !hq && !evReady) recruitStep();

      // 2) 科研先占人（真派：有研究所就立刻派最高科研者；之后侦察/训练不会再把他抢走）
      if (!rush && !hq && !evReady) {
        researchStep();
        if (MODE === "tech") techTrainStep();
      }

      // 3) 主侦察提前（v1.4 教训：排最后会被科研/训练抢走最高侦察者）；只用 1 次，别把清格的人全用了
      if (!hq && !evReady) scoutStep(1);

      // 5) 心情 + 粮食 + 训练（招募已在前面：先招人再锁训练）
      if (!rush && !hq && !evReady) barStep();
      if (!evReady) farmStaffStep();
      if (!rush && !hq && !evReady) powerStep();

      if (rush) {
        // 冲刺期也要留人找吃的：粮低于日耗×3 先搜刮 2 口；先把种植手补上（断粮=输），再清残骸
        if (st.food < need() * 3) scavengeStep(2);
        pendingStep();
        farmStaffStep();
        fightStep();
        claimStep(8);
      }

      // 6) 搜刮：粮食与建材主力
      const allCleared = st.map.every((c) => c.type === "forest" || c.type === "ruins" || c.type === "river" || isTarget(c) || c.cleared);
      const lowFood = st.food < need() * 2.5 || st.food < T.foodCap() * 0.45;
      if (hq) {
        // E2b：攻克期间留在家里的人只保粮 / 修粮食链，不锁人做别的
        scavengeStep(6, true);
        if (!foodUrgent()) pendingStep();
      } else if (!evReady) {
        if (MODE === "tech") {
          // v1.5.0：治愈线先修/先建，再搜刮。搜刮会把剩余空闲行动吃光，导致
          // 研究所/农田被攻占后长期无人施工（L5 治愈线 seed20261229 曾停在 1 项科技）。
          pendingStep();
          buildStep();
          scavengeStep(allCleared || lowFood ? 2 : 1, allCleared);
        } else {
          scavengeStep(allCleared || lowFood ? 2 : 1, allCleared);
          // 7) 修基地格/农田：掉上限会直接进死亡螺旋，排在清格前面
          pendingStep();
          // 8) 建造：必须抢在战斗前，否则行动点先被吃光
          buildStep();
        }

        // 9) 军事：清格
        fightStep();

        // 10) 扩张
        farmClaimStep();
        claimStep(allCleared ? 6 : 1);
      }

      // 11) 再补一次搜刮（攻克期间也继续保粮；等出击时别再多花行动点）
      if (!evReady) scavengeStep(1);

      // 12) 装备 / 商人
      equipStep();
      merchantStep();
      if (!hq && !evReady) sideResearchStep();
      // 12.5) 收尾：把今天还没行动的人用去补侦察（已清除未侦察的格优先）；攻克/等出击时别动队伍
      if (!hq && !evReady) scoutStep(3, true);
      // 13) 当天动作里刚达到条件 → 立刻开目标建筑 / 攻克 / 血清（不等第二天）
      if (MODE === "military") cityhallStep();
      else if (MODE === "escape") escapePush();
      else if (MODE === "tech") serumPush();
      if (!evReady) reserveDefenders(rush ? 1 : undefined);
    }

    // ---------- 快照 ----------
    function snapshot(day) {
      return {
        day,
        food: Math.round(st.food * 10) / 10,
        need: need(),
        cap: T.foodCap(),
        morale: Math.round(st.morale),
        pop: alive().length,
        injured: injured().length,
        occupied: st.map.filter((c) => mine(c) && (c.type === "occupied" || c.building)).length,
        controlled: st.map.filter((c) => mine(c)).length,
        pending: pendingCells().length,
        cleared: st.map.filter((c) => !isTarget(c) && c.cleared && c.type !== "occupied").length,
        mat: st.mat,
        matCap: T.matCap(),
        farms: count("farm"),
        bars: count("bar"),
        warehouses: count("warehouse"),
        housing: count("housing"),
        lab: count("lab"),
        school: count("school"),
        teamAtk: Math.round(alive().reduce((n, s) => n + eff(s, "attack"), 0) * 10) / 10,
        tasks: st.survivors.filter((s) => s.task).length,
        free: free().length,
        siege: st.siege.wave,
        groups: (st.siege.activeGroups || []).length,
        hqScouted: !!(hqCell() && hqCell().scouted),
        cityhall: st.cityhall ? st.cityhall.daysLeft : 0,
        tech: Object.keys(st.tech.done).length,
        ration: st.ration.active ? st.ration.daysLeft : 0,
        loan: st.loan.taken && !st.loan.settled ? st.loan.dueDay - st.day : 0,
        allOcc: T.allButHQOccupied(),
        conquerable: T.conquerableCount(),
        threshold: T.cityhallThreshold(),
        ruinsN: ruins().length,
        mineInfo: st.map.filter(mine).map((c) => (c.building || "空") + "@" + c.x + "," + c.y).join(" "),
        lootCells: st.map.filter((c) => c.type !== "forest" && c.type !== "ruins" && !isTarget(c) && !mine(c) && (c.lootFood || 0) > 0).length,
      };
    }

    const POLICY = [
      "E2b 锁人预算：任何 3 天以上的锁人任务（训练/经营/研究/建造/翻新/种植）开之前，先保证不锁的人 ≥ minFree（4 人及以下 1、5~7 人 2、8 人以上 3；粮食紧再多留 1）",
      "粮食优先：搜刮 5~8 食物/行动（不锁人），有控制格可搜刮就补到上限附近；农田目标 L5=2~3 座、L1~L4=1 座；种植手优先用非核心专才，粮食紧（<4 天日耗且 <粮仓 65%）才让专才临时帮种、攒够就放人；粮食紧时先种植/搜刮/修农田仓库，不新开训练/经营/研究/建造（farm、warehouse 除外），并先招募再训练",
      "心情：心情<60 且手上有富余人时派「经营」（+5，占 3 天）；心情≤0 不出门（T.canOut）",
      "建材预算：建造只花现有料；给研究所/学校/农田留恢复预算；住房/仓库/农田优先修；不拆施工中/被攻城群盯着的残骸；清完图前给目标建筑留料；缺建造位时改造低价值/多余野外建筑",
      "扩张：最多 3 人小队、主目标只打成功率 ≥66% 的格（空闲≥3 人时允许一次 ≥55% 的收尾尝试）；按离基地/撤离点距离挑格；清完+侦察即控制",
      "侦察：一天前段主侦察 1 次（高侦察者，优先已清除未侦察格与撤离点）；收尾只补已清除未侦察的格；不再用空闲人乱开新图",
      "科研（逐关科技池）：武力/逃离线只研究防御类（d01→d04、b01→b03）；L5 治愈线研究全部 25 项主线、防御类优先、固定同一位科研手（每完成一项研究 +1，25 项后自然到 20 触发血清，不换人摊点）",
      "战力：学校训练攻击（L2 不建学校；L3/L4 逃离建学校；L5 武力/逃离建学校）；逃离训练位最多 2 人；逃离线按「粮仓 + 留家搜刮 4 食物/天/人」估算能否撑到攻克结束：能撑满才提前走，撑不满就留低攻击的人在家搜刮、只带够攻击和的人（最多 10）走；攻克期间家里不锁人、只保粮守家、不新开配给（避免心情掉档拉低有效攻击）；L5 治愈线主线完成后补研究到 20 再发作血清",
      "尸潮：按进军路线算「路上第一个被撞的格」驻守（不是最近的占领格）；守得住才驻（荒地/待建空地也守，守不住的不硬驻）；先用空闲的人提前突袭守不住的尸群（1~3 人，成功率≥60%）；最多 6 名守军、先留够粮食/干活的人（攻克期间只留 1 个搜刮手）；攻克/出击当天不再派队突袭或驻守",
      "建造（E2b）：L2~L4 逃离先住房/仓库再学校/农田；L4/L5 优先防御科技 + 警局/瞭望塔（L5 三线都补）；粮食紧时只建 farm/warehouse",
      "终局：武力=控制 80% 可占领区块 → 前哨站(4 建材·3 天)/市政厅(10 建材·10 天)；逃离=侦察撤离点/总部 → 攻击和达标（L2 24 / L3 28 / L4 45 / L5 153）后攻克；治愈=25 项主线 + 研究≥20 的血清(10 天)",
      "已知限制：不造医院；不搜刮废墟；不建工作间（L5 逃离除外）；逃离线不追求全地图占领",
    ].join("；");

    // ---------- 主循环 ----------
    const history = [];
    let guard = 0;
    let stuck = 0;
    let lastSig = "";
    while (guard++ < MAX_DAYS) {
      if (st.gameOver) break;
      if (st.day > MAX_DAYS) break;
      dismissModal();
      const intactBefore = new Set(intactCells().map((c) => c.id));
      const popBefore = alive().length;
      const deadBefore = st.survivors.filter((s) => s.status === "dead").length;
      const leftBefore = st.survivors.filter((s) => s.status === "left").length;

      preDay();
      doActions();
      dismissModal(); // 动作里触发的剧情节点 / 机制卡，当天先关掉
      const snap = snapshot(st.day);
      history.push(snap);

      const sig = `${snap.controlled}|${snap.cleared}|${snap.food}`;
      if (sig === lastSig) stuck++; else stuck = 0;
      lastSig = sig;

      game.nextDay();
      if (st.gameOver) break;
      dismissModal(); // 跨夜触发的剧情节点 / 首触卡

      const intactAfter = new Set(intactCells().map((c) => c.id));
      for (const id of intactBefore) if (!intactAfter.has(id)) botStats.breaches++;
      botStats.deaths += st.survivors.filter((s) => s.status === "dead").length - deadBefore;
      botStats.left += st.survivors.filter((s) => s.status === "left").length - leftBefore;
      botStats.births += Math.max(0, alive().length - popBefore);
    }
    history.push(snapshot(st.day));

    return {
      levelId: LEVEL_ID,
      region: SPEC.region,
      mode: MODE,
      route: ROUTE,
      seed: cfg.seed == null ? 20261227 : cfg.seed,
      policy: POLICY,
      finalDay: st.day,
      over: st.gameOver,
      stuckDaysAtEnd: stuck,
      history,
      stats: botStats,
      recentLog: (st.log || []).map((e) => `D${e.day} ${e.msg}`),
      final: {
        day: st.day,
        food: st.food,
        morale: Math.round(st.morale),
        mat: st.mat,
        pop: alive().length,
        occupied: st.map.filter((c) => mine(c) && (c.type === "occupied" || c.building)).length,
        controlled: st.map.filter((c) => mine(c)).length,
        conquerable: T.conquerableCount(),
        threshold: T.cityhallThreshold(),
        pending: pendingCells().length,
        cleared: st.map.filter((c) => !isTarget(c) && c.cleared && c.type !== "occupied").length,
        intact: intactCells().length,
        teamAtk: Math.round(alive().reduce((n, s) => n + eff(s, "attack"), 0) * 10) / 10,
        hqScouted: !!(hqCell() && hqCell().scouted),
        allOcc: T.allButHQOccupied(),
        cityhall: !!st.cityhall,
        goalBuild: goalKey(),
        tech: Object.keys(st.tech.done).length,
        techTotal: T.mainPool().length,
        farms: count("farm"),
        topR: (() => {
          const t = alive().slice().sort((a, b) => eff(b, "research") - eff(a, "research"))[0];
          return t ? { name: t.name, r: eff(t, "research"), base: t.research, idle: !t.task && !t.actedToday } : null;
        })(),
        serum: !!st.research.serum,
        labs: st.map.filter((c) => c.building === "lab" || c.building === "school").map((c) => `${c.building}@${c.x},${c.y}${c.pendingRenovation ? "[残]" : ""}${c.buildProject ? "[建]" : ""}`),
      },
    };
  };
})();
