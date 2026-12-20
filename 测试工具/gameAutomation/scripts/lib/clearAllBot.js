/* 重建僵尸大陆 v1.3.1 · 自动清图 bot（武力线 / 逃离线共用）
 * 由 scripts/cdp_v13_clear_all_test.mjs 注入页面后调用 window.__clearAllBot(cfg)
 * cfg: { mode:'military'|'escape', seed:number, maxDays:number }
 *
 * v2 经济段（按 2026-12-11 实测重写）：
 *   粮食：搜刮优先（1 个行动 5~8 食物，且不锁人）；只在基地旁建 1 座农田，驻最强防守者，
 *        不翻新远处野田、不种第二块田 —— 农田是「永久锁 1 人 + 吸僵尸」的重资产，前期不划算。
 *   心情：1 座酒吧 + 驻人（+2.5/天）；人口 ≥6 才驻，前期不浪费行动点。
 *   建材：建造只花现有料；翻新只给基地格（掉容量最疼）和基地旁农田，其余残骸一律拆平（1 行动、0 料）。
 *   战力：武力线靠清格自然成长（每 3 胜 +1）+ 装备；逃离线学校训练 + 研究所攻击科技。
 *   尸潮：逼近时最多抽 2 人驻守仓库/住房/酒吧/农田，天亮放回生产。
 * 说明：这是自动化下限参考，不是人类最优解；同一条线不同 bot 版本可差 40+ 天。
 */
(function () {
  "use strict";

  window.__clearAllBot = function (cfg) {
    cfg = cfg || {};
    const T = window.__test;
    if (!T) throw new Error("缺少 __test 钩子（URL 需带 ?test=1）");
    const MODE = (cfg.mode === "escape" || cfg.mode === "tech") ? cfg.mode : "military";
    // v1.3.2：固定研究员——每完成一项科研 +1 科研点，分红会到不了 20（血清门槛）
    let researchGuyId = null;
    const MAX_DAYS = Math.max(1, Math.min(600, cfg.maxDays || 400));

    // 固定种子：必须在 newGame 之前接管，地图生成才可复现
    let seed = (cfg.seed == null ? 20261206 : cfg.seed) >>> 0;
    Math.random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    T.newGame();
    T.closeModal();
    const st = T.state();
    const game = T.game;
    const MAP_W = 9;
    const BASE = { x: 4, y: 4 };

    // ---------- 只读工具 ----------
    const alive = () => st.survivors.filter((s) => s.status !== "dead" && s.status !== "left");
    const free = () => alive().filter((s) => T.canAct(s));
    const outable = (s) => T.canAct(s) && st.morale > 0;
    const outFree = () => free().filter(outable);
    const eff = (s, k) => T.effectiveStat(s, k);
    const need = () => T.calcDailyFoodNeed();
    const cellAt = (id) => st.map[id];
    const hqCell = () => st.map.find((c) => c.isPoliceHQ);
    const distBase = (c) => Math.abs(c.x - BASE.x) + Math.abs(c.y - BASE.y);
    const distHQ = (c) => {
      const h = hqCell();
      return h ? Math.abs(c.x - h.x) + Math.abs(c.y - h.y) : 0;
    };
    const count = (key) =>
      st.map.filter((c) => c.type === "occupied" && c.building === key && !c.pendingRenovation).length;
    const pendingCells = () => st.map.filter((c) => c.type === "occupied" && c.pendingRenovation);
    const ruins = () => st.map.filter((c) => c.type === "occupied" && c.building === "ruin" && !c.pendingRenovation && !c.buildProject);
    const intactCells = () => st.map.filter((c) => c.type === "occupied" && !c.pendingRenovation);
    const injured = () => alive().filter((s) => s.hp < s.hpMax);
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
      if (c.type === "occupied" || c.scouted) return 2;
      if (T.visibleNeighbors(c.id).some((id) => {
        const n = st.map[id];
        return n && (n.type === "occupied" || n.scouted);
      })) return 1;
      if (st.map.some((o) => o.type === "occupied" && o.building === "watchtower" && Math.abs(o.x - c.x) + Math.abs(o.y - c.y) <= 2)) return 1;
      return 0;
    }
    // 与游戏 zoneOf / ZONE_DIFF 同口径（估算成功率用）
    function zoneDiff(c) {
      if (c.x === 0 || c.y === 0 || c.x === MAP_W - 1 || c.y === MAP_W - 1) return 9;
      return Math.max(Math.abs(c.x - BASE.x), Math.abs(c.y - BASE.y)) <= 1 ? 3 : 6;
    }
    const chance = (sum, z) => T.successChance(sum, z) / 100; // successChance 返回百分数

    // 警戒（2 格内）：pendingStep 等「威胁近」判断用
    function threatGroups() {
      return (st.siege.activeGroups || []).filter((g) => {
        const c = st.map[g.cellId];
        if (!c) return false;
        return st.map.some((o) => o.type === "occupied" && Math.abs(o.x - c.x) + Math.abs(o.y - c.y) <= 2);
      });
    }
    const threatClose = () => threatGroups().length > 0;
    // 提前布防：按进军路线算 ETA（格子数 × moveEvery − moveTimer ≤ 3 天），目标格是占领格就提前派人
    function incomingGroups() {
      return (st.siege.activeGroups || []).filter((g) => {
        if (g.targetCellId == null) return false;
        const tc = st.map[g.targetCellId];
        const gc = st.map[g.cellId];
        if (!tc || !gc || tc.type !== "occupied" || tc.pendingRenovation) return false;
        const steps = Math.max(Math.abs(gc.x - tc.x), Math.abs(gc.y - tc.y));
        const every = g.moveEvery || 1;
        const etd = steps * every - (g.moveTimer || 0);
        return etd <= 3;
      });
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
      return MODE === "military" && st.map.every((c) => c.isPoliceHQ || c.type === "occupied" || c.cleared || c.captured);
    }

    const botStats = {
      clears: 0, attackFails: 0, claims: 0, demolishPending: 0, demolishBuilding: 0,
      renovate: 0, builds: 0, scavenges: 0, scouted: 0, recruits: 0, trains: 0,
      researches: 0, stations: 0, unstations: 0, medicines: 0, rations: 0, loans: 0,
      breaches: 0, deaths: 0, left: 0, births: 0, assaults: 0, cityhallTries: 0,
    };

    // ---------- 弹窗 ----------
    function dismissModal() {
      const mm = document.getElementById("modal-mask");
      if (!mm || mm.style.display !== "flex") return false;
      const modal = document.getElementById("modal");
      if (!modal) return false;
      const txt = modal.innerText || "";
      if (/结局 ·|游戏失败|失败：/.test(txt)) return false; // 终局交给主循环
      if (txt.includes("借粮")) {
        // 借 30 还 50 的利息太狠，且到期一扣就是 -50（实测直接饿死）；宁可硬撑搜刮
        const b = [...modal.querySelectorAll("button")].find((x) => x.innerText.includes("不借") || x.innerText.includes("硬撑"));
        if (b) { b.click(); return true; }
      }
      const x = modal.querySelector(".modal-x");
      if (x) { x.click(); return true; }
      const b = modal.querySelector("button");
      if (b) { b.click(); return true; }
      return false;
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
      const bar = st.map.find((c) => c.type === "occupied" && c.building === "bar" && !c.pendingRenovation);
      if (!bar) return 0;
      // v1.3.2：驻扎酒吧不再加心情，改为派「经营」任务（完成 +5，占用几天）
      if (alive().some((s) => s.task && s.task.type === "operate")) return 0;
      if (st.morale >= 60) return 0;
      if (alive().length - ecoLocks() <= 2) return 0;
      const s = free()[0];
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

    // 农田目标跟日耗挂钩：保底 2 座、最多 3 座
    function farmTarget() {
      return Math.min(3, Math.max(2, Math.ceil(need() / 5)));
    }

    function desiredFarmStaff() {
      const farms = st.map.filter((c) => c.type === "occupied" && c.building === "farm" && !c.pendingRenovation);
      if (!farms.length) return 0;
      // v1.3.2：驻扎不再产粮，农田必须派「种植手」；种植手数量跟日耗挂钩（保底 2 个），粮紧再加 1
      let want = Math.min(farms.length, Math.max(2, Math.ceil(need() / 4)));
      if (st.food < need() * 2.5) want = Math.min(farms.length, want + 1);
      return want;
    }

    function farmStaffStep() {
      const farms = st.map
        .filter((c) => c.type === "occupied" && c.building === "farm" && !c.pendingRenovation)
        .sort((a, b) => distBase(a) - distBase(b));
      if (!farms.length) return 0;
      const want = desiredFarmStaff();
      if (!want) return 0;
      const planters = alive().filter((s) => s.task && s.task.type === "plant");
      let n = 0;
      for (const f of farms) {
        if (planters.length + n >= want) break;
        if (planters.some((s) => s.task.cellId === f.id)) continue;
        if (alive().length - ecoLocks() <= 1) break;
        const s = free().filter(outable).sort((a, b) => MODE === "tech"
          ? (eff(a, "research") - eff(b, "research"))          // 科技线：别把科研手锁去种田
          : (eff(b, "planting") - eff(a, "planting")))[0];
        if (!s) break;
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
      const f = st.map.find((c) => c.type === "occupied" && c.building === "farm" && !c.pendingRenovation &&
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
      if (!fill && st.food >= nd * 3.5 && st.food >= T.foodCap() * 0.5) return 0;
      let n = 0;
      for (let i = 0; i < maxN; i++) {
        if (st.food >= T.foodCap() - 2) break;
        // 1) 已清格：100% 成功；派最不影响战力的人
        const bank = st.map
          .filter((c) => c.type !== "occupied" && !c.isPoliceHQ && c.cleared && (c.lootFood || 0) > 0 && vis(c) > 0)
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
        const pool = st.map.filter((c) => c.type !== "occupied" && !c.isPoliceHQ && !c.cleared && (c.lootFood || 0) > 0 && vis(c) > 0);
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
    // v1.3.2：清完图前给市政厅留 10 建材，否则料被翻新/建造花光，永远开不了工
    function hallReserve() {
      if (MODE !== "military" || st.cityhall) return 0;
      if (pendingCells().length > 0) return 0;   // 残骸没处理完先别扣料，否则连翻新都做不了
      const left = st.map.filter((c) => c.type !== "occupied" && !c.isPoliceHQ).length;
      return left <= 8 ? 10 : 0;
    }
    // 给「修不起的高价值建筑」留预算：研究所/学校/农田被破时优先攒够它们的翻新费，别被小修小补花光
    function recoveryReserve(skipId) {
      const high = pendingCells().filter((c) => c.id !== skipId && !c.buildProject && ["lab", "school", "farm"].includes(c.building));
      if (!high.length) return 0;
      return Math.max(...high.map((c) => T.effectiveMatCost(T.buildingMatCost(c.building)) + 1));
    }
    function pendingStep() {
      let done = 0;
      const endgame = militaryCleanupPhase();   // 武力线收尾：只为「全占」服务，不再反复翻新
      // 1) 住宿/仓库/瞭望塔（不管在哪都撑人口/食物/建材上限）+ 被打掉的农田（粮食引擎）
      //    武力线全清后只留「仓库+农田」修（为了攒够市政厅的 45 粮 / 10 建材），其它一律拆平加快全占
      const keep = pendingCells().filter((c) => {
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
      // 武力线收尾期不再反复建东西：只为「全占 + 市政厅」服务（市政厅走 cityhallStep）
      if (MODE === "military" && militaryCleanupPhase()) return 0;
      const pop = alive().length;
      const order = [];
      if (MODE === "escape") {
        // 逃离线：学校/研究所是战力引擎，但先要第 2 座住房把人口上限从 5 撑到 8，否则永远招不到 8 人
        if (count("bar") === 0) order.push("bar");
        if (count("housing") < 2) order.push("housing");
        if (count("lab") === 0 && st.day >= 6) order.push("lab");
        if (count("school") === 0 && st.day >= 10) order.push("school");
        // v1.3.2：没有田就立刻建，别再要求人口 ≥5——初始 4 人时「没田→招不了人→永远没田」会死锁
        if (count("farm") === 0) order.push("farm");
        if (count("housing") < 3 && pop >= 5) order.push("housing");
        if (count("warehouse") < 2) order.push("warehouse");
        if (count("warehouse") < 3) order.push("warehouse");
        if (count("farm") < farmTarget() && st.day >= 20) order.push("farm");
        if (count("housing") < 3 && pop >= T.housingCap() - 1) order.push("housing");
      } else if (MODE === "tech") {
        // 科技线：难度最高——科研/种植/防御都要人，先堆人口+粮+警局，再上研究所/学校
        if (count("bar") === 0) order.push("bar");
        // 警局必须比住房/农田先建：被破 17 次说明防御是瓶颈，排后面永远轮不到
        if (count("police") === 0 && st.day >= 10) order.push("police");
        // 先扩张人口和粮（3 房 3 田），再上研究所；lab 排最前会把建材吃光、田修不起
        if (count("housing") < 3) order.push("housing");
        if (count("farm") < farmTarget()) order.push("farm");
        if (count("lab") === 0 && st.day >= 10) order.push("lab");
        if (count("school") === 0 && st.day >= 25) order.push("school");
        if (count("warehouse") < 2) order.push("warehouse");
        if (count("farm") < farmTarget()) order.push("farm");
        if (count("warehouse") < 3) order.push("warehouse");
        // 工作间/支线只给逃离线：科技线（研究所是僵尸首选目标）和武力线（建材要留粮仓/市政厅）实测都负收益
        if (count("workshop") === 0 && st.day >= 20 && MODE === "escape") order.push("workshop");
      } else {
        if (count("bar") === 0) order.push("bar");
        if (count("housing") < 2 && pop >= T.housingCap() - 1) order.push("housing");
        // v1.3.2：没有田就立刻建，别再要求人口 ≥5——初始 4 人时「没田→招不了人→永远没田」会死锁
        if (count("farm") === 0) order.push("farm");
        // 三线都科研（防御最重要）：武力线也要建研究所，否则永远造不出防御科技
        if (count("lab") === 0 && st.day >= 8) order.push("lab");
        // 战力：武力线补学校 + 训练攻击（把剩下的强格清掉）
        if (count("school") === 0 && st.day >= 12) order.push("school");
        // 及时重建住宿区（防心情崩→离队）：人口顶到上限 −1 就补第 2、3 座
        if (count("housing") < 3 && pop >= T.housingCap() - 1) order.push("housing");
        if (count("warehouse") < 2 && (T.foodCap() < 60 && st.food > T.foodCap() - 12)) order.push("warehouse");
        if (count("farm") < farmTarget() && pop >= 5 && st.mat >= 4 && (st.day > 30 || st.food < need() * 3)) order.push("farm");
        if (count("warehouse") < 3 && st.mat >= 4 && (st.food > T.foodCap() - 15 || st.day > 40)) order.push("warehouse");
      }
      for (const key of order) {
        if (!T.canBuildType(key)) continue;
        const raw = T.buildCostFor(key);
        const cost = T.effectiveMatCost(raw);
        // 别把留着修研究所/学校/农田的建材先花掉（建它们自己除外）
        const keepForRecovery = (key === "lab" || key === "school") ? 0 : recoveryReserve(null);
        if (st.mat < cost + hallReserve() + keepForRecovery) continue;
        // 农田只建在基地旁（3 格内），免得变成前哨靶子
        const ruin = ruins()
          .filter((c) => (key !== "farm" || distBase(c) <= 3) && !siegeOnCell(c))
          .sort((a, b) => distBase(a) - distBase(b))[0];
        if (!ruin) continue;
        const s = free().sort((a, b) => eff(b, "construction") - eff(a, "construction"))[0];
        if (!s) return 0;
        sel(s, ruin);
        game.startBuild(key);
        if (s.task) { botStats.builds++; return 1; }
        return 0;
      }
      return 0;
    }

    // ---------- 占领 ----------
    function claimStep(maxN) {
      // 武力线：平时占「建址」和「搜空的格子」，野外全清后一次占满；
      // 逃离线：只占建址（不需要全占，省下行动点）。
      const plain = (c) => !c.building || c.building === "ruin";
      const allCleared = st.map.every((c) => c.isPoliceHQ || c.cleared);
      const cleanup = militaryCleanupPhase();
      const needSite = ruins().length < 2;
      let n = 0;
      for (let i = 0; i < maxN; i++) {
        const unclaimed = st.map.filter((c) => c.type !== "occupied" && c.scouted && c.cleared && !c.isPoliceHQ);
        if (!unclaimed.length) break;
        let target = null;
        if (MODE === "military" && cleanup) {
          // 收尾期：集中占格，不再等「粮仓满」阈值（只留最后 6 格粮仓；pending 清完且粮<45 才停下来等粮）
          const minBanks = 6;
          if (unclaimed.length <= minBanks && pendingCells().length === 0 && st.food < 45) {
            target = null;
          } else {
            target = unclaimed.slice().sort((a, b) => (a.lootFood || 0) - (b.lootFood || 0) || distBase(a) - distBase(b))[0];
          }
        } else {
          const site = needSite
            ? unclaimed.filter((c) => plain(c) && distBase(c) <= 3).sort((a, b) => distBase(a) - distBase(b))[0]
            : null;
          const drained = (MODE === "military" || MODE === "tech")
            ? unclaimed.filter((c) => (c.lootFood || 0) <= 2).sort((a, b) => distBase(a) - distBase(b))[0]
            : null;
          target = site || drained || null;
        }
        if (!target) break;
        const s = outFree()[0];
        if (!s) break;
        sel(s, target);
        game.claim();
        if (target.type === "occupied") { botStats.claims++; n++; }
        else break;
      }
      return n;
    }

    // ---------- 战斗 ----------
    function pickTarget() {
      const pool = st.map.filter((c) => c.type !== "occupied" && !c.isPoliceHQ && !c.cleared && c.zombie > 0 && vis(c) > 0);
      if (!pool.length) return null;
      const top2 = outFree().sort((a, b) => eff(b, "attack") - eff(a, "attack")).slice(0, 2);
      const sum2 = top2.reduce((n, x) => n + eff(x, "attack"), 0);
      const score = (c) => {
        const p = chance(sum2, c.zombie);
        const route = MODE === "escape" ? distHQ(c) : distBase(c);
        return (1 - p) * 10 + route * 0.35;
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
        const cand = bestTeam(c, 4);
        if (!cand || !cand.team.length) break;
        const thr = st.day >= 45 ? 0.58 : 0.66;
        if (cand.p < thr && !(st.day >= 20 && cand.p >= 0.48)) break;
        // 领队给攻击最低的人：lead 每 3 胜 +1，成长摊给全队
        const team = cand.team.slice().sort((a, b) => eff(a, "attack") - eff(b, "attack"));
        selTeam(team, c);
        game.attack();
        if (c.cleared) botStats.clears++;
        else botStats.attackFails++;
      }
    }

    // ---------- 侦察 ----------
    function scoutStep() {
      const s = outFree().sort((a, b) => eff(b, "scout") - eff(a, "scout"))[0];
      if (!s) return 0;
      if (MODE === "escape") {
        const hq = hqCell();
        if (hq && !hq.scouted && vis(hq) > 0) {
          sel(s, hq);
          game.scout();
          if (hq.scouted) botStats.scouted++;
          return 1;
        }
      }
      // 三线都放开侦察门槛：原来「粮≥日耗×3.5 就不侦察」，武力/科技线卡在迷雾里扩不出去
      if (outFree().length < 2) return 0;
      const target = st.map
        .filter((c) => c.type !== "occupied" && !c.isPoliceHQ && !c.scouted && vis(c) > 0)
        .sort((a, b) => distBase(a) - distBase(b))[0];
      if (!target) return 0;
      sel(s, target);
      game.scout();
      if (target.scouted) botStats.scouted++;
      return 1;
    }

    // ---------- 装备 ----------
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
          game.equipEquipment(id, s.id);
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
        game.equipEquipment(best.id, s.id);
      }
      for (const s of fighters) {
        if (s.equipment.other) continue;
        const best = others.shift();
        if (!best) break;
        game.equipEquipment(best.id, s.id);
      }
    }

    // ---------- 招募 / 训练 / 研究 / 商人 ----------
    function recruitStep() {
      // 科技线难度最高：科研/种植/防御全要人，人口目标拉到 12；逃离线要凑 10 人 + 队攻，目标拉到 10
      const targetPop = MODE === "escape" ? 10 : MODE === "tech" ? 12 : 6;
      if (alive().length >= Math.min(T.housingCap(), targetPop)) return 0;
      const foodGate = MODE === "escape" ? 2.5 : 3;
      if (st.food < need() * foodGate) return 0;
      if (st.morale < (MODE === "escape" ? 30 : 38)) return 0;
      let n = 0;
      for (let i = 0; i < 2; i++) {
        if (alive().length >= Math.min(T.housingCap(), targetPop)) break;
        const c = st.map.find((x) => x.type !== "occupied" && x.cleared && x.scouted && x.survivorFound && (x.recruitTries || 0) < 3);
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
      const school = st.map.find((c) => c.type === "occupied" && c.building === "school" && !c.pendingRenovation);
      if (school && st.food >= need() * 2.2 && st.morale >= 35 && free().length >= 1) {
        const training = alive().filter((s) => s.task && s.task.type === "train").length;
        // 逃离线靠队攻堆到 145 打总部：有学校就长期挂 2 个训练位
        const want = MODE === "escape" ? 2 : (alive().length >= 6 ? 2 : 1);
        if (training < want) {
          const s = free().sort((a, b) => eff(a, "attack") - eff(b, "attack"))[0];
          if (s) {
            sel(s, school);
            game.trainSkill("attack");
            if (s.task) { botStats.trains++; return 1; }
          }
        }
      }
      return 0;
    }

    // v1.3.2：工作间研发支线科技（宿舍扩容/制药/流水线等），不占主线科研
    function sideResearchStep() {
      if (MODE !== "escape") return 0;
      const shop = st.map.find((c) => c.type === "occupied" && c.building === "workshop" && !c.pendingRenovation);
      if (!shop) return 0;
      if (T.workshopBusy(shop) >= T.workshopSlots(shop)) return 0;
      const avail = T.techProjects.filter((p) => p.side && !st.tech.done[p.key] && p.req.every((k) => st.tech.done[k]));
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
      const naked = alive().filter((s) => !s.equipment.weapon).sort((a, b) => eff(a, "attack") - eff(b, "attack"));
      if (!naked.length) return 0;
      const idx = m.stock.findIndex((it) => !it.sold && it.eq && it.eq.type === "weapon");
      if (idx < 0) return 0;
      const price = m.stock[idx].price;
      if (st.food < price + 30) return 0;
      sel(buyer, st.map[m.cellId]);
      game.buyMerchantItem(idx, "food");
      if (m.stock[idx].sold) { equipStep(); return 1; }
      return 0;
    }

    // v1.3.2：建材兜底——拆远处多余的野外仓库/住宿回料（各返还一半成本）
    function salvageStep() {
      if (MODE === "military") return 0;   // 武力线不拆自己建筑：会掉人口/食物上限，实测直接饿死
      if (st.mat >= 6) return 0;
      const junk = st.map.filter((c) => c.type === "occupied" && !c.isBase && !c.pendingRenovation &&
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
        if (!c) return;
        const cur = wanted.get(c.id);
        if (!cur || cur.power < power) wanted.set(c.id, { cell: c, power });
      };
      for (const g of groups) {
        if (g.targetCellId != null) {
          const c = st.map[g.targetCellId];
          if (c && c.type === "occupied" && !c.pendingRenovation) put(c, g.power);
        }
        const gc = st.map[g.cellId];
        if (gc) {
          const occ = st.map
            .filter((c) => c.type === "occupied" && !c.pendingRenovation)
            .sort((a, b) => (Math.abs(a.x - gc.x) + Math.abs(a.y - gc.y)) - (Math.abs(b.x - gc.x) + Math.abs(b.y - gc.y)));
          if (occ.length) put(occ[0], g.power);
        }
      }
      if (!wanted.size) return 0;
      // 农田 / 仓库最贵（粮食与上限命脉），其次住房、科研/警局
      const VALUE = { farm: 110, warehouse: 105, housing: 95, lab: 85, school: 80, police: 70, bar: 60, watchtower: 40, hospital: 25 };
      const list = [...wanted.values()]
        .filter((w) => (VALUE[w.cell.building] || 0) > 0 && T.cellDefPower(w.cell) < w.power)
        .sort((a, b) => (VALUE[b.cell.building] || 0) - (VALUE[a.cell.building] || 0));
      if (!list.length) return 0;
      const guards = free().sort((a, b) => (eff(b, "defense") - eff(b, "attack") * 0.3) - (eff(a, "defense") - eff(a, "attack") * 0.3));
      // 守军按「缺多少防御」算人头；至少留 2 个当前可行动的人干活（种植手已占用，不再算进可行动人数）
      const maxDef = maxOverride != null ? Math.min(maxOverride, guards.length) : Math.max(0, Math.min(4, guards.length - 2));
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
      const helperCells = (c) => st.map.filter((o) => o !== c && o.type === "occupied" && !o.pendingRenovation && !o.buildProject &&
        (o.building === "watchtower" ? Math.abs(o.x - c.x) <= 1 && Math.abs(o.y - c.y) <= 1 : Math.abs(o.x - c.x) + Math.abs(o.y - c.y) === 1))
        .sort((a, b) => (VALUE[b.building] || 0) - (VALUE[a.building] || 0));
      for (const w of list) {
        if (used >= maxDef) break;
        const c = w.cell;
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

    // ---------- 终局 ----------
    function cityhallStep() {
      if (MODE !== "military" || st.cityhall) return 0;
      if (!T.allButHQOccupied()) return 0;
      // 市政厅要 10 天、每天照吃粮：粮不够先攒粮（农田/配给），别带着空粮仓开工
      if (st.food < 45) return 0;
      if (st.mat < 10) {
        const m = st.merchant;
        const buyer = free()[0];
        if (m && buyer && st.food >= 40 && (m.matBought || 0) < 8) {
          sel(buyer, st.map[m.cellId]);
          game.buyMerchantMat();
          return 1;
        }
        const spare = st.map
          .filter((c) => c.type === "occupied" && !c.pendingRenovation && ["housing", "bar", "warehouse"].includes(c.building))
          .sort((a, b) => distBase(a) - distBase(b))[0];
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
      // 市政厅建在「空地/残骸」上，别把基地住房/仓库顶掉
      const c = st.map
        .filter((x) => x.type === "occupied" && !x.pendingRenovation && x.building === "ruin" && !x.isPoliceHQ)
        .sort((a, b) => distBase(a) - distBase(b))[0];
      if (!s || !c) return 0;
      sel(s, c);
      game.startCityhall();
      if (st.cityhall) { botStats.cityhallTries++; return 1; }
      return 0;
    }

    function escapePush() {
      if (MODE !== "escape") return 0;
      const hq = hqCell();
      if (!hq || !hq.scouted) return 0;
      const team = alive().filter((s) => s.hp >= s.hpMax * 0.1 && !s.task && !s.actedToday).slice(0, 10);
      const sum = team.reduce((n, s) => n + eff(s, "attack"), 0);
      if (sum < 165) return 0;
      // v1.3.2：原来要求 food ≥ need×5，但 8 人 foodCap 只有 80、threshold 85，永远攒不够 → 死锁
      if (st.food < Math.min(T.foodCap() - 2, Math.max(45, need() * 4))) return 0;
      const s = team[0];
      if (!s) return 0;
      sel(s, hq);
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
      if (!st.ration.active && st.day >= (st.ration.cooldownUntil || 0) && st.morale >= 30 && (tight || endgameHunger || cityhallHunger)) {
        game.toggleRation();
        botStats.rations++;
      }
      normalizeStations();
      reserveDefenders();
    }

    // v1.3.2：农田数量跟日耗挂钩（farmTarget：保底 2、最多 3 座）；武力线基地最多 2 座，达到目标数前也要占野外农田
    function farmClaimStep() {
      const farms = st.map.filter((c) => c.type === "occupied" && c.building === "farm" && !c.pendingRenovation);
      if (farms.length >= farmTarget()) return 0;
      const target = st.map.find((c) => c.type !== "occupied" && c.scouted && c.cleared && c.building === "farm" && !c.isPoliceHQ);
      if (!target) return 0;
      const s = outFree()[0];
      if (!s) return 0;
      sel(s, target);
      game.claim();
      return target.type === "occupied" ? 1 : 0;
    }

    // ---------- 科技线专用（主线研究 / 血清 / 训练补点） ----------
    const mainsDone = () => T.techProjects.filter((p) => !p.side).every((p) => st.tech.done[p.key]);
    const labCell = () => st.map.find((c) => c.type === "occupied" && c.building === "lab" && !c.pendingRenovation);

    // 血清：主线完成 + 有「基础科研点数 ≥20」的人空闲 → 立刻发起（必须排在训练/研究之前）
    function serumPush() {
      if (MODE !== "tech" || st.research.serum) return 0;
      const lab = labCell();
      if (!lab || !mainsDone()) return 0;
      const owner = alive().filter((s) => !s.task && !s.actedToday)
        .sort((a, b) => (b.research || 0) - (a.research || 0))
        .find((s) => (s.research || 0) >= 20);   // 游戏判定用基础点数，装备加成不算
      if (!owner) return 0;
      sel(owner, lab);
      game.startSerumResearch();
      return 1;
    }

    // 主线研究（三条线通用的策略：防御最重要）：
    //   ① 防御科技优先：d01→d04（全员防御 +8）→ b01→b03（每格塔防 +15）
    //   ② 再按原表顺序补其他主线（c→f→l→b…）
    //   派科研点数最高的人（每次取最高，自然收敛到同一人，科研点不分摊）
    const DEF_TECH = ["d01_zbio", "d02_infect", "d03_mutant", "d04_tacdef", "b01_tower_base", "b02_tower_auto", "b03_tower_net"];
    function researchStep() {
      const lab = labCell();
      if (!lab) return 0;
      if (alive().some((s) => s.task && s.task.type === "research")) return 0;
      if (st.food < need() * 2.2 || st.morale < 30) return 0;
      const avail = T.techProjects.filter((p) => !p.side && !st.tech.done[p.key] && p.req.every((k) => st.tech.done[k]));
      if (!avail.length) return 0;
      const prio = (p) => {
        const di = DEF_TECH.indexOf(p.key);
        if (di >= 0) return di;
        return 100 + T.techProjects.findIndex((q) => q.key === p.key);
      };
      avail.sort((a, b) => prio(a) - prio(b));
      const s = free().sort((a, b) => eff(b, "research") - eff(a, "research"))[0];
      if (!s) return 0;
      sel(s, lab);
      game.startResearch(avail[0].key);
      if (s.task) { botStats.researches++; return 1; }
      return 0;
    }

    // 科技线训练：主线做完、且科研点最高的人还不到 20 才练（别为了练人拖慢主线）
    function techTrainStep() {
      if (MODE !== "tech") return 0;
      if (!mainsDone()) return 0;
      const top = alive().sort((a, b) => (b.research || 0) - (a.research || 0))[0];
      if (!top || (top.research || 0) >= 20) return 0;
      const school = st.map.find((c) => c.type === "occupied" && c.building === "school" && !c.pendingRenovation);
      if (!school) return 0;
      if (alive().some((s) => s.task && s.task.type === "train")) return 0;
      if (st.food < need() * 2.2 || st.morale < 30) return 0;
      if (free().length < 1) return 0;
      const s = free().sort((a, b) => eff(b, "research") - eff(a, "research"))[0];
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
      else if (MODE === "escape") { if (escapePush()) return; }
      else if (MODE === "tech") { if (serumPush()) return; }

      // 武力收尾冲刺：行动点优先给「清残骸 + 清被攻占格 + 占格」，科研/训练/经营/招募都往后排
      // （插桩：收尾期 free 只有 1~4，claim 被其他步骤吃光 → 从 8 格占到 70 格花了 80 天）
      const rush = MODE === "military" && militaryCleanupPhase();

      // 1) 尸潮：只在有威胁时驻守，不常驻；驻守不耗行动点，别 return（冲刺期最多留 1 个守军）
      if (threatClose()) reserveDefenders(rush ? 1 : undefined);

      if (rush) {
        // 冲刺期也要留人找吃的：粮低于日耗×3 先搜刮 2 口；先把种植手补上（断粮=输），再清残骸/占格
        if (st.food < need() * 3) scavengeStep(2);
        pendingStep();
        farmStaffStep();
        fightStep();
        claimStep(8);
      }

      // 2) 三线都科研：优先加防御的科技（d01-d04 全员防御 → b01-b03 塔防），然后按原顺序补其他主线
      if (!rush) {
        researchStep();
        if (MODE === "tech") techTrainStep();
        // 2.5) 武力/逃离线训练攻击：提前到搜刮/建造之前
        powerStep();
      }

      // 3) 心情 + 粮食（三线通用）
      if (!rush) barStep();
      farmStaffStep();
      // 人口 = 行动点：必须排在战斗/建造前，否则行动点被吃光，永远 0 招募
      if (!rush) recruitStep();

      // 4) 搜刮：粮食与建材主力
      const allCleared = st.map.every((c) => c.isPoliceHQ || c.cleared);
      const lowFood = st.food < need() * 2.5 || st.food < T.foodCap() * 0.45;
      scavengeStep(allCleared || lowFood ? 2 : (MODE === "military" ? 1 : 2), allCleared);

      // 5) 修基地格/农田：掉上限会直接进死亡螺旋，排在清格前面
      pendingStep();

      // 5.5) 建造：必须抢在战斗/占领前，否则行动点先被吃光（12-15 插桩：武力 22/25 天、科技 40/40 天 free()=0，农田/研究所建不出）
      buildStep();

      // 6) 军事：清格
      fightStep();

      // 7) 扩张：野外农田 + 占领
      farmClaimStep();
      claimStep(allCleared ? 6 : 1);

      // 8) 再补一次搜刮
      scavengeStep(1);

      // 9) 装备 / 商人（研究走 researchStep，训练已在第 2.5 步）
      scoutStep();
      equipStep();
      merchantStep();
      sideResearchStep();
      reserveDefenders(rush ? 1 : undefined);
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
        occupied: st.map.filter((c) => c.type === "occupied").length,
        pending: pendingCells().length,
        cleared: st.map.filter((c) => !c.isPoliceHQ && c.cleared && c.type !== "occupied").length,
        mat: st.mat,
        matCap: T.matCap(),
        farms: count("farm"),
        bars: count("bar"),
        warehouses: count("warehouse"),
        housing: count("housing"),
        lab: count("lab"),
        school: count("school"),
        teamAtk: Math.round(outFree().reduce((n, s) => n + eff(s, "attack"), 0) * 10) / 10,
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
        lootCells: st.map.filter((c) => c.type !== "occupied" && !c.isPoliceHQ && (c.lootFood || 0) > 0).length,
      };
    }

    const POLICY = [
      "粮食优先：搜刮 5~8 食物/行动（不锁人）；农田派「种植手」自动续轮（首轮 12、之后 10，3 天一轮）；农田目标 2~3 座、种植手数量跟日耗挂钩（保底 2 个）",
      "心情：1 座酒吧（建筑 +1/天），心情<60 派「经营」（+5，占几天）；心情≤0 才只做基地内动作",
      "建材预算：建造只花现有料；给研究所/学校/农田留恢复预算（recoveryReserve），仓库/农田优先修；不拆施工中/被攻城群盯着的残骸",
      "扩张：2~3 人小队按成功率挑格（≥66%，45 天后 ≥58%，实在没得打才 48%），清完即占领；建址优先占基地 3 格内荒地/残骸",
      "科研（三条线都做，防御最重要）：先 d01→d04 全员防御（+8）→ b01→b03 塔防（每格+15），再按原表补其他主线；派科研点数最高者",
      "战力：武力/逃离线学校训练攻击（武力线也建学校）、装备，科技线科研；侦察放开粮门槛（三线有可见未侦察格就派 1 人侦察）",
      "尸潮：攻城群进 3 格就提前布防；守军按缺多少防御算人头（总最多 4 人、至少留 2 人干活）；本格最多 2 人 + 相邻格外援最多 2 人；农田/仓库最优先，其次住房/科研/警局",
      "收尾（武力线）：野外全清后集中占格（claim 提前、一次最多 8 格）、不再建新建筑、只修仓库/农田、其余残骸拆平 → 市政厅（粮<45 不开工，开工期允许配给）",
      "已知限制：不造医院/工作间；逃离线不追求全地图占领",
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
      const snap = snapshot(st.day);
      history.push(snap);

      const sig = `${snap.occupied}|${snap.cleared}|${snap.food}`;
      if (sig === lastSig) stuck++; else stuck = 0;
      lastSig = sig;

      game.nextDay();
      if (st.gameOver) break;

      const intactAfter = new Set(intactCells().map((c) => c.id));
      for (const id of intactBefore) if (!intactAfter.has(id)) botStats.breaches++;
      botStats.deaths += st.survivors.filter((s) => s.status === "dead").length - deadBefore;
      botStats.left += st.survivors.filter((s) => s.status === "left").length - leftBefore;
      botStats.births += Math.max(0, alive().length - popBefore);
    }
    history.push(snapshot(st.day));

    return {
      mode: MODE,
      seed: cfg.seed == null ? 20261206 : cfg.seed,
      policy: POLICY,
      finalDay: st.day,
      over: st.gameOver,
      stuckDaysAtEnd: stuck,
      history,
      stats: botStats,
      recentLog: (st.log || []).slice(0, 160).map((e) => `D${e.day} ${e.msg}`),
      final: {
        day: st.day,
        food: st.food,
        morale: Math.round(st.morale),
        mat: st.mat,
        pop: alive().length,
        occupied: st.map.filter((c) => c.type === "occupied").length,
        pending: pendingCells().length,
        cleared: st.map.filter((c) => !c.isPoliceHQ && c.cleared && c.type !== "occupied").length,
        intact: intactCells().length,
        teamAtk: Math.round(outFree().reduce((n, s) => n + eff(s, "attack"), 0) * 10) / 10,
        hqScouted: !!(hqCell() && hqCell().scouted),
        allOcc: T.allButHQOccupied(),
        cityhall: !!st.cityhall,
        tech: Object.keys(st.tech.done).length,
        farms: count("farm"),
        // 调试：科研点最高者与血清状态（排查科技线为什么发不起血清）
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
