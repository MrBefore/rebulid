// v1.3 野外建筑化 + 建材：口径复算（v0.2，已定密度 55% / 建材挂仓库）
const CELLS = 77; // 81 - 基地3 - 警局总部1

const TYPES = [
  { k: "housing",    w: 0.18, tier: "common",   mul: 0.9,  cost: 2 },
  { k: "warehouse",  w: 0.18, tier: "common",   mul: 0.9,  cost: 2 },
  { k: "bar",        w: 0.12, tier: "common",   mul: 0.9,  cost: 2 },
  { k: "farm",       w: 0.16, tier: "common",   mul: 0.9,  cost: 4 },
  { k: "watchtower", w: 0.13, tier: "uncommon", mul: 1.15, cost: 4 },
  { k: "school",     w: 0.10, tier: "uncommon", mul: 1.15, cost: 6 },
  { k: "hospital",   w: 0.08, tier: "uncommon", mul: 1.15, cost: 6 },
  { k: "police",     w: 0.05, tier: "rare",     mul: 1.4,  cost: 6 },
];
const wsum = TYPES.reduce((a, t) => a + t.w, 0);
const avgMul = TYPES.reduce((a, t) => a + (t.w / wsum) * t.mul, 0);
const avgCost = TYPES.reduce((a, t) => a + (t.w / wsum) * t.cost, 0);

console.log("建筑格平均战力系数", avgMul.toFixed(3), " 平均翻新成本", avgCost.toFixed(2));

for (const D of [0.45, 0.55, 0.60]) {
  const b = CELLS * D, wild = CELLS * (1 - D);
  const clear = wild * 1 + b * 2;
  const search = wild * 0.20 * 1 + b * 0.50 * 1.5;
  const total = 8 + clear + search;
  const allRenov = b * avgCost;
  console.log(`\n=== 密度 ${(D*100).toFixed(0)}% ===`);
  console.log(`建筑格 ${b.toFixed(1)} / 荒地 ${wild.toFixed(1)}；全图战力系数 ${((1-D)+D*avgMul).toFixed(3)}`);
  console.log(`建材收入：初始8 + 清除 ${clear.toFixed(0)} + 搜刮 ${search.toFixed(0)} = ${total.toFixed(0)}`);
  console.log(`翻新全部 ${b.toFixed(0)} 格需 ${allRenov.toFixed(0)}；常规自建 68 + 翻新后总支出 ${(68+allRenov).toFixed(0)}`);
  console.log(`能翻新格数（扣常规自建 68）≈ ${((total - 68)/avgCost).toFixed(1)} / ${b.toFixed(0)}`);
}

// ---- 以 55% 为主口径展开 ----
const D = 0.55, b = CELLS * D, wild = CELLS * (1 - D);
console.log("\n【主口径 55%】类型期望格数");
for (const t of TYPES) console.log(`  ${t.k.padEnd(11)} ${(b*t.w/wsum).toFixed(2)} 格`);

// 建材上限：20 + 仓库×10；基地自带 1 仓库
const matCap = (wh) => 20 + wh * 10;
console.log("\n建材上限：仓库1=30 / 2=40 / 3=50（含野外占领仓库，上限可更高）");

// 阶段预算：清格数 / 已花
const phases = [
  { day: 30,  cleared: 20, spent: ["farm","housing","police","lab"] },
  { day: 60,  cleared: 45, spent: ["farm","housing","police","lab","farm","bar","housing"] },
  { day: 90,  cleared: 65, spent: ["farm","housing","police","lab","farm","bar","housing","warehouse","hospital","school"], renov: ["farm"] },
  { day: 110, cleared: 77, spent: ["farm","housing","police","lab","farm","bar","housing","warehouse","hospital","school","housing","warehouse","workshop","watchtower","watchtower","cityhall"], renov: ["farm","bar","police","hospital"] },
];
const COST = { housing:2, warehouse:2, bar:2, watchtower:4, farm:4, workshop:4, police:6, hospital:6, school:6, lab:6, cityhall:10 };
console.log("\n阶段建材预算（55% 密度；含上限 30 的截断提示）");
let prevIncome = 0, prevSpend = 0;
for (const p of phases) {
  const income = 8
    + p.cleared * ((1-D)*1 + D*2)
    + p.cleared * ((1-D)*0.20*1 + D*0.50*1.5);
  const spend = p.spent.reduce((a,k)=>a+COST[k],0) + (p.renov||[]).reduce((a,k)=>a+COST[k],0);
  console.log(`  D${p.day}: 清${p.cleared}格 收入≈${income.toFixed(0)} 支出${spend} 余量≈${(income-spend).toFixed(0)}（增量 收入${(income-prevIncome).toFixed(0)}/支出${spend-prevSpend}）`);
  prevIncome = income; prevSpend = spend;
}

// 清图人日
const wild_p = (day, zone) => 2 + Math.floor(day/18)*2 + (zone==="far"?3:zone==="mid"?2:0);
const succ = (atk, z) => Math.min(0.95, Math.max(0.10, 0.5 + (atk-z)*0.08));
const cellMul = (1-D) + D*avgMul;
console.log("\n单格期望行动（旧版系数1 vs 55% 建筑化）");
for (const [day,atk] of [[30,8],[60,12],[90,15]]) {
  let oldS = 0, newS = 0;
  for (const [zone,w] of [["near",0.33],["mid",0.34],["far",0.33]]) {
    oldS += w / succ(atk, Math.max(1, Math.round(wild_p(day,zone))));
    newS += w / succ(atk, Math.max(1, Math.round(wild_p(day,zone)*cellMul)));
  }
  console.log(`  D${day} ATK${atk}: 旧 ${oldS.toFixed(2)} → 新 ${newS.toFixed(2)}`);
}

// 稀有格难度（55% 下约 2.1 个警局格）
console.log("\n稀有格（第90天远区基础15，单人ATK15）：稀有 ×1.4 → 战力21，胜率",
  (succ(15,21)*100).toFixed(0) + "%");

// ================= v0.5：心情按 10 点一档细分（0.75 → 1.20，每档 5%） =================
const mod = m => m <= 10 ? 0.75 : m <= 20 ? 0.80 : m <= 30 ? 0.85 : m <= 40 ? 0.90
  : m <= 50 ? 0.95 : m <= 60 ? 1.00 : m <= 70 ? 1.05 : m <= 80 ? 1.10 : m <= 90 ? 1.15 : 1.20;
const clampM = m => Math.max(0, Math.min(100, m));

console.log("\n=== 心情档位（10 点一档，每档差 5%）===");
console.log(" 0–10 ×0.75 | 11–20 ×0.80 | 21–30 ×0.85 | 31–40 ×0.90 | 41–50 ×0.95");
console.log("51–60 ×1.00 | 61–70 ×1.05 | 71–80 ×1.10 | 81–90 ×1.15 | 91–100 ×1.20");

// 逐日推演心情；events: Map(day -> 心情修正)
function moodTraj({ start, daily, dailyAfter, startBarDay, eventEvery, eventDelta }) {
  let m = start, out = {};
  for (let d = 1; d <= 60; d++) {
    const delta = (startBarDay && d >= startBarDay) ? dailyAfter : daily;
    m = clampM(m + delta);
    if (eventEvery && d > 1 && d % eventEvery === 0) m = clampM(m + (eventDelta || 0));
    if ([1,5,10,15,20,30,45,60].includes(d)) out[d] = m;
  }
  return out;
}
const firstAt = (start, step, target, startDay = 1) => {
  let m = start;
  for (let d = startDay; d < 200; d++) { m = clampM(m + step); if (m >= target) return d; }
  return null;
};

const A = moodTraj({ start: 70, daily: 1.5 });                    // v1.2.2：70 起步 + 酒吧 1
const B = moodTraj({ start: 58, daily: 0.5 });                    // v1.3：58 起步（×1.00 区内）、无酒吧
const C = moodTraj({ start: 58, daily: 0.5, startBarDay: 16, dailyAfter: 2.5 }); // 第15天建好酒吧
const Dd = moodTraj({ start: 58, daily: 0.5, eventEvery: 10, eventDelta: -5 });  // 每10天一次小负事件

console.log("\n=== 心情曲线（D1 / D5 / D10 / D20 / D30 / D45 / D60 / 首次×1.15 / 首次×1.2）===");
const row = (name, t, s, st, t115, t120) =>
  console.log(`${name.padEnd(24)} ${[1,5,10,20,30,45,60].map(d=>String(Math.round(t[d]??s)).padStart(4)).join("")}   ` +
    `×${mod(t[60]??s).toFixed(2)}   ${t115 ?? firstAt(s, st, 81)}   ${t120 ?? firstAt(s, st, 91)}`);
row("v1.2.2 70+1.5/天", A, 70, 1.5);
row("v1.3 58+0.5/天(无酒吧)", B, 58, 0.5);
row("v1.3 +D15 建酒吧", C, 58, 0.5, 22, 26);
row("v1.3 每10天-5", Dd, 58, 0.5);

console.log("\n初始心情 58：开局 ×1.00（无加成）；单次 −1~−7 仍 ≥51 不掉档，−8 以下才进 ×0.95（−10 死亡单独算事故）");
console.log("30 天内 ×1.00~1.10（相对 v1.2.2 ×1.15~1.20 低 8%~12%）；×1.00 维持约 4 天后自然爬升");
console.log(`无酒吧、无事件：D${firstAt(58,0.5,81)} 到 ×1.15、D${firstAt(58,0.5,91)} 到 ×1.20（v1.2.2 是 D${firstAt(70,1.5,91)}）；第15天建好酒吧则 D${15 + Math.ceil((91 - (58+0.5*15)) / 2.5)} 追平 1.20`);

// ================= 进驻事件 3:1 =================
const P_NEG = 0.25;
const evCount = 8;
console.log("\n=== 野外进驻事件（8 类，正:负 = 3:1）===");
console.log(`每局期望：正面 ${(evCount*(1-P_NEG)).toFixed(0)} 次 / 负面 ${(evCount*P_NEG).toFixed(0)} 次`);
// 负面平均强度：1 人 −7.5HP（≈0.19 药品 / 自愈约 2 天）+ 心情 −2.5 + 资源 −2
console.log("负面强度（取 8 条负版均值）：1 人 −7.5HP（≈0.19 药品，自愈约 2 天）+ 心情 −2.5 + 资源 −2");
console.log(`8 类期望负面损失：${(evCount*P_NEG*7.5).toFixed(1)} HP ≈ ${(evCount*P_NEG*7.5/40).toFixed(2)} 药品 + 心情 ${(evCount*P_NEG*2.5).toFixed(1)}`);
console.log("→ 单次负面不致命；作用是让 25% 有感，不至于破坏节奏");

// ================= 初始基地改动净值 =================
console.log("\n=== 初始基地：酒吧 → 瞭望塔 + 心情 70→58 ===");
console.log("免费瞭望塔：省 4 建材 + 2 天建造；前 3 天锁 1 人换 3 格侦察（≈1 人日/格，手动侦察期望约 2 行动/格）");
console.log("失去酒吧：心情日增 +1.5 → +0.5（少 +1/天）；自建酒吧需 2 建材 + 2 天，建好回到 +2.5/天");
console.log("净值：建材 +4 −2 = +2；天数 0；心情前 30 天比 v1.2.2 低 8%~12%（逐档下滑，不是断崖），建酒吧后追平");
console.log("D30 建材预算：收入 49、支出 18+2(酒吧)=20 → 余 29，仍在 30 上限内");
console.log(`风险点：若玩家 20 天内不建酒吧且吃到 2 次负事件（−10~−15），心情≈${Math.round(clampM(58+0.5*20-15))} → ×0.95（−20.8% 属性），需指引提示`);
