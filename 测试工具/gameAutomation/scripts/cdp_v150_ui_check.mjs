// v1.5 正式版 P2 验收：图例折叠 / 攻城类型色点 / 幸存者卡 / 失败建议 / 标题存档摘要 / 三档分辨率 / reduced-motion
// 用法：node scripts/cdp_v15_ui_check.mjs（目标 v1.5.0 / game_v1.5.0.html；Chrome CDP）
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";
import fs from "node:fs";

const game = await openGame({
  dir: "D:\\Work\\重建僵尸大陆\\v1.5.0",
  file: "game_v1.5.0.html",
  servePort: 8058, debugPort: 9398, query: "?test=1&seed=20261226"
});
const { check, summary } = createChecker();
const shotDir = "D:\\Work\\重建僵尸大陆\\测试与截图";
const shot = async (name) => {
  const r = await game.cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(`${shotDir}\\${name}`, Buffer.from(r.data, "base64"));
};
try {
  fs.mkdirSync(shotDir, { recursive: true });
  await sleep(300);

  // ① 标题：无存档时没有摘要；有存档时「加载存档」下显示 第 x 关 · 第 y 天；选关有存档关加「继续」
  const saveInfo = await game.eval(`(() => {
    const T = window.__test;
    const empty = document.getElementById('title-save-sum').innerText;
    T.markLevelUnlocked(2);
    T.newGame(2, { team: 'official' });
    T.state().day = 5;
    T.game.saveGame(true);
    T.showTitleScreen();
    const sum = document.getElementById('title-save-sum').innerText;
    T.game.openLevelSelect();
    const rows = [...document.querySelectorAll('#modal .lvl-card')].map(x => ({ no: x.querySelector('.lc-no').innerText, t: x.innerText }));
    T.closeModal();
    return { empty, sum, rows };
  })()`);
  check("① 标题加载存档：无存档无摘要，有存档显示「第 2 关 · 第 5 天」", saveInfo.empty === "" && saveInfo.sum === "第 2 关 · 第 5 天", saveInfo.sum);
  check("① 选关有存档的关加「继续」小标", saveInfo.rows[1] && /继续/.test(saveInfo.rows[1].t) && !/继续/.test(saveInfo.rows[0].t) && !/继续/.test(saveInfo.rows[2].t), JSON.stringify(saveInfo.rows[1]));

  // ② 图例折叠：默认 6 个主状态 + 更多图例展开层
  const legend = await game.eval(`(() => {
    const T = window.__test;
    T.startLevel(1, { team: 'official' });
    T.closeModal();
    const lf = document.getElementById('legend-fold');
    const defaultOpen = lf.open;
    const main = [...document.querySelectorAll('#legend-main > span')];
    const mainText = main.map(x => x.textContent).join('|');
    const moreFold = lf.querySelector('.legend-more-fold');
    const moreDefaultOpen = moreFold.open;
    lf.open = true; moreFold.open = true;
    const mainVisible = main[0].offsetParent !== null;
    const moreText = document.getElementById('legend-more').innerText;
    return { defaultOpen, mainCount: main.length, mainText, moreDefaultOpen, mainVisible, moreText };
  })()`);
  check("② 图例收成「图例 ▾」：默认折叠，7 个主状态（含河流）", legend.defaultOpen === false && legend.mainCount === 7 && /清晰·已控制/.test(legend.mainText) && /僵尸区/.test(legend.mainText) && /树林/.test(legend.mainText) && /河流/.test(legend.mainText) && /废墟/.test(legend.mainText) && /模糊/.test(legend.mainText) && /不可见/.test(legend.mainText) && legend.mainVisible === true, legend.mainText);
  check("② 建筑/总部/商人/攻城等进「更多图例」展开层，含攻城的快速/坦克/聚群色点", legend.moreDefaultOpen === false && /建筑/.test(legend.moreText) && /警局总部/.test(legend.moreText) && /攻城/.test(legend.moreText) && /快速/.test(legend.moreText) && /坦克/.test(legend.moreText) && /聚群/.test(legend.moreText), legend.moreText);

  // ②b 攻城尸群角标：类型色点 + 与点击详情一致
  const siegeDot = await game.eval(`(() => {
    const T = window.__test;
    const s = T.newGame(1, { team: 'official' });
    T.closeModal();
    const cells = s.map.filter(c => !c.isBase && c.type === 'zombie').slice(0, 3);
    ['fast', 'tank', 'summon'].forEach((kind, i) => {
      s.siege.activeGroups.push({ cellId: cells[i].id, power: 5, kind, moveEvery: 1, moveTimer: 0, targetCellId: null });
    });
    T.renderAll();
    const dots = ['fast', 'tank', 'summon'].map((kind, i) => {
      const el = document.querySelector('.cell[data-cid="' + cells[i].id + '"] .siege .kind-dot.' + kind);
      return { kind, ok: !!el, title: el ? (el.parentElement.getAttribute('title') || '') : '' };
    });
    s.selectedCellId = cells[0].id;
    T.game.showSiegeGroup();
    const detail = document.getElementById('modal').innerText;
    T.closeModal();
    return { dots, detail: detail.slice(0, 160) };
  })()`);
  check("②b 攻城尸群角标带类型色点（快速/坦克/聚群）", siegeDot.dots.every(d => d.ok), JSON.stringify(siegeDot.dots));
  check("②b 角标 title 与点击详情一致（快速僵尸）", /快速/.test(siegeDot.dots[0].title) && /快速/.test(siegeDot.detail), siegeDot.detail.slice(0, 80));

  // ③ 幸存者卡：短标（空闲/已动）、单一状态（无重复「状态」行）、tag 不换行
  const card = await game.eval(`(() => {
    const T = window.__test;
    T.newGame(1, { team: 'official' });
    T.closeModal(); T.renderAll();
    const c = document.querySelector('.survivor-card');
    const tag = c.querySelector('.survivor-head .tag');
    return { txt: c.innerText.slice(0, 220), ws: tag ? getComputedStyle(tag).whiteSpace : '', hasIdle: /空闲|已动|受伤|重伤|死亡/.test(c.innerText), hasLong: c.innerText.includes('可行动'), hasStatusRow: c.innerText.includes('状态'), overflow: c.scrollWidth > c.clientWidth + 1 };
  })()`);
  check("③ 幸存者卡用短标（空闲/已动），不再出现「可行动」长标签与重复「状态」行", card.hasIdle && card.hasLong === false && card.hasStatusRow === false, card.txt.slice(0, 100));
  check("③ 状态 tag 不换行（white-space: nowrap）", card.ws === "nowrap", card.ws);

  // ④ 失败弹窗：三类失败各有一句可执行建议
  const fail = await game.eval(`(() => {
    const T = window.__test;
    const out = {};
    const cases = [['hungry', '食物耗尽超过3天，幸存者无法生存。'], ['dead', '全部幸存者阵亡。'], ['base', '失去全部基地。']];
    for (const [k, msg] of cases) {
      T.newGame(1, { team: 'official' });
      T.lose(msg);
      out[k] = document.getElementById('modal').innerText;
      T.closeModal();
    }
    return out;
  })()`);
  check("④ 断粮失败有建议（农田/配给）", /建议：/.test(fail.hungry) && /农田|配给/.test(fail.hungry), fail.hungry.slice(0, 100));
  check("④ 全员阵亡失败有建议（驻扎/防御）", /建议：/.test(fail.dead) && /驻扎|防御/.test(fail.dead), fail.dead.slice(0, 100));
  check("④ 失去基地失败有建议（住宿区/仓库）", /建议：/.test(fail.base) && /住宿区|仓库/.test(fail.base), fail.base.slice(0, 100));

  // ⑤ 三档分辨率：不横向滚动、header 不溢出、右栏任务卡/引导在首屏；主界面 + 引导中截图
  for (const [w, h] of [[1366, 768], [1578, 846], [1920, 1080]]) {
    await game.cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(120);
    const r1 = await game.eval(`(() => {
      const T = window.__test;
      T.newGame(5, { team: 'official' });
      T.closeModal();
      T.finishOnboarding();
      T.renderAll();
      const hd = document.querySelector('header').getBoundingClientRect();
      const goals = document.getElementById('goals-panel').getBoundingClientRect();
      const sel = document.getElementById('selection-info').getBoundingClientRect();
      const log = document.getElementById('log').getBoundingClientRect();
      return {
        noHScroll: document.documentElement.scrollWidth <= window.innerWidth + 1,
        headerOk: hd.right <= window.innerWidth + 1 && hd.left >= -1 && document.querySelector('header').scrollWidth <= document.querySelector('header').clientWidth + 1,
        selTop: sel.top < window.innerHeight, goalsBottom: goals.bottom <= window.innerHeight + 2,
        logTop: log.top < window.innerHeight, goalsH: Math.round(goals.height), selH: Math.round(sel.height)
      };
    })()`);
    check(`⑤ ${w}×${h} 主界面：不横向滚动 / header 不溢出 / 右栏任务卡在首屏`, r1.noHScroll && r1.headerOk && r1.selTop && r1.goalsBottom, JSON.stringify(r1));
    check(`⑤ ${w}×${h} 右栏日志在首屏（选中→任务卡→日志顺序）`, r1.logTop === true, JSON.stringify({ logTop: r1.logTop, goalsH: r1.goalsH, selH: r1.selH }));
    await shot(`v150-ui-P2-${w}x${h}-主界面.png`);
    const r2 = await game.eval(`(() => {
      const T = window.__test;
      T.onboardTest.start();
      const tip = document.getElementById('onboard-tip');
      const tr = tip ? tip.getBoundingClientRect() : null;
      return { hasTip: !!tip, tipInView: !!tr && tr.left >= -1 && tr.right <= window.innerWidth + 1 && tr.top >= -1 && tr.bottom <= window.innerHeight + 1 };
    })()`);
    check(`⑤ ${w}×${h} 引导中：气泡在视口内`, r2.hasTip && r2.tipInView, JSON.stringify(r2));
    await shot(`v150-ui-P2-${w}x${h}-引导中.png`);
    await game.eval(`window.__test.finishOnboarding()`);
  }

  // ⑥ prefers-reduced-motion：聚光 pulse 与攻城路径不动
  await game.cdp.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await game.cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const rm = await game.eval(`(() => {
    const T = window.__test;
    T.newGame(1, { team: 'official' });
    T.closeModal();
    T.onboardTest.start();
    const sp = document.getElementById('onboard-spot');
    return { media: matchMedia('(prefers-reduced-motion: reduce)').matches, anim: sp ? getComputedStyle(sp).animationName : 'no-spot' };
  })()`);
  check("⑥ prefers-reduced-motion：聚光 pulse 停动画", rm.media === true && rm.anim === "none", JSON.stringify(rm));
  await game.cdp.send("Emulation.setEmulatedMedia", { features: [] });

  if (!summary("v1.5 正式版 UI/P2")) process.exitCode = 1;
} finally { await game.close(); }
