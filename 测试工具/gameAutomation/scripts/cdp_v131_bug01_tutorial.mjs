// BUG-01 回归：正常模式（不带 ?test=1）下，首波攻城教程不能被同日的「新手指引」覆盖
// 用法：$env:GAME_DIR=...; $env:GAME_FILE=...; node scripts/cdp_v131_bug01_tutorial.mjs
// 做法：先把存档改成「第 8 天、食物充足、下一波就到」，再重载继续存档，
//      用 MutationObserver 记录每一次 modal 标题回放（原来 50–70ms 的覆盖抓不住）。
import { openGame, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({ query: "" });
let fails = 0;
const ok = (name, cond, extra) => {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${extra !== undefined ? " | " + JSON.stringify(extra) : ""}`);
  if (!cond) fails++;
};

const installRecorder = () => game.eval(`(() => {
  window.__modals = [];
  const modal = document.getElementById("modal");
  let last = "";
  new MutationObserver(() => {
    const h = document.querySelector("#modal .modal-head h3");
    const t = h ? h.innerText.trim() : "";
    if (t && t !== last) { last = t; window.__modals.push({ t, at: Math.round(performance.now()) }); }
  }).observe(modal, { childList: true, subtree: true, characterData: true });
  return true;
})()`);

try {
  // 1) 进入正式回合，停掉新手引导
  await game.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return !!b; })()`);
  await sleep(600);
  await game.eval(`(() => { const a=[...document.querySelectorAll('a')].find(x=>x.innerText.includes('跳过')); if(a){a.click();return true;} return false; })()`);
  await sleep(300);
  // 推一天，让存档落盘
  await game.eval(`window.game.nextDay()`);
  await sleep(300);

  // 2) 改存档：第 8 天、粮食充足、下一波立即来、教程未看过
  const patched = await game.eval(`(() => {
    const raw = localStorage.getItem("rebuild_zombie_land_v11");
    if (!raw) return "no-save";
    const d = JSON.parse(raw);
    const s = d.state;
    s.day = 8; s.food = 5000; s.morale = 85; s.noFoodDays = 0;
    s.siege.nextIn = 0; s.siege.wave = 0; s.siege.activeGroups = [];
    s.siegeTutorialShown = false; s.siegeTutorialPending = false; s.siegeTutorialDay = 0;
    s.lastTutorialDay = 8; s.onboardDone = true; s.buildGuideDone = true;
    s.eventNextIn = 999;
    localStorage.setItem("rebuild_zombie_land_v11", JSON.stringify(d));
    return "ok";
  })()`);
  ok("能写入测试存档", patched === "ok", patched);

  // 3) 重载 → 继续存档
  await game.reload(1400);
  await installRecorder();
  await game.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('继续存档')); if(b) b.click(); return !!b; })()`);
  await sleep(500);

  // 4) 进一天 → 首波 + 教程
  await game.eval(`window.game.nextDay()`);
  await sleep(700);

  const seq = await game.eval(`window.__modals`);
  const idx = seq.findIndex(m => m.t.includes("第一波攻城来袭"));
  ok("首波攻城教程能弹出", idx >= 0, seq.map(m => m.t).join(" → ").slice(0, 300));
  if (idx >= 0) {
    const guide = seq.slice(idx + 1).find(m => m.t.includes("新手指引"));
    const replacedQuickly = guide && guide.at - seq[idx].at < 400;
    ok("首波攻城教程不被同日「新手指引」覆盖", !replacedQuickly,
      guide ? `教程 ${seq[idx].at}ms → 指引 ${guide.at}ms（间隔 ${guide.at - seq[idx].at}ms）` : "之后没有指引领取");

    // 5) 点掉教程，再进一天 → 指引应补上（只让位一天）
    // v1.4 攻城教学拆 2 页：先翻页再关
    await game.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('下一页')); if(b) b.click(); return !!b; })()`);
    await sleep(200);
    await game.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('知道了')); if(b) b.click(); return !!b; })()`);
    await sleep(300);
    await game.eval(`window.game.nextDay()`);
    await sleep(600);
    const seq2 = await game.eval(`window.__modals`);
    const guide2 = seq2.slice(idx + 1).find(m => m.t.includes("新手指引"));
    ok("次日新手指引恢复（只让位不吞掉）", !!guide2, guide2 ? `次日弹窗「${guide2.t}」` : "没再弹指引");
  }

  const errs = await game.eval(`(window.__errs || []).length`);
  ok("无未捕获 JS 异常", errs === 0, `errors=${errs}`);
} finally {
  await game.close();
}

console.log(fails === 0 ? "\nBUG-01 回归通过" : `\n${fails} 项失败`);
process.exitCode = fails === 0 ? 0 : 1;
