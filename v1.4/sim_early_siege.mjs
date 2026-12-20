// v1.4 早期尸潮模拟（前期未点防御科技）
// 条件：9×9 核心 + 初始 3 格基地（住房/仓库/瞭望塔），4 名初始幸存者基础防御 2/2/4/2；
// 无防御科技（tech.def=0、tower=0）、无防具/特性/训练、心情=58（×1.0）；wildRatio=1（最坏情况）；K=1。
// 规则：选项 A（第 1~2 波不出变种，第 3 波起 20% 变种，fast/tank/summon 各 1/3）；同波同格≤2；每波 2~4 只；5~8 天一波。
// 运行：node v1.4/sim_early_siege.mjs
const SEED = 20261220;
let _s = SEED >>> 0;
function rnd() { _s += 0x6D2B79F5; let t = _s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
function rand(a, b) { return a + Math.floor(rnd() * (b - a + 1)); }
function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// v1.4 核心坐标（11×11 中核心 9×9 偏移 +1）：原住房(4,4)→(5,5)、仓库(3,4)→(4,5)、瞭望塔(5,4)→(6,5)
const BASE = {
  housing:    { x: 5, y: 5, def: 6, weight: 5 },
  warehouse:  { x: 4, y: 5, def: 6, weight: 7 },
  watchtower: { x: 6, y: 5, def: 8, weight: 3 },
};
const NAMES = Object.keys(BASE);
const STAT = { "阿岩": 2, "白露": 2, "铁牛": 4, "木匠": 2 }; // 初始基础防御（无特性、无装备）
const PEOPLE = Object.keys(STAT);

function covers(defCell, target) {
  const d = BASE[defCell], t = BASE[target];
  const dx = Math.abs(d.x - t.x), dy = Math.abs(d.y - t.y);
  if (defCell === "watchtower") return dx <= 1 && dy <= 1;
  return (dx === 0 && dy === 0) || (dx + dy === 1);
}
function defsOf(assign) {
  const res = {};
  for (const t of NAMES) {
    const own = PEOPLE.filter(n => assign[n] === t).reduce((s, n) => s + STAT[n], 0);
    const ext = PEOPLE.filter(n => assign[n] && assign[n] !== t && covers(assign[n], t))
      .map(n => STAT[n]).sort((a, b) => b - a).slice(0, 2).reduce((s, v) => s + v, 0);
    res[t] = BASE[t].def + own + ext;
  }
  return res;
}

const scenarios = {
  "0人驻守": { "阿岩": null, "白露": null, "铁牛": null, "木匠": null },
  "常规3人（1人各1格）": { "阿岩": "housing", "白露": "warehouse", "铁牛": "watchtower", "木匠": null },
  "最优3人（白露+铁牛→住房，木匠→仓库）": { "阿岩": null, "白露": "housing", "铁牛": "housing", "木匠": "warehouse" },
  "最优4人（全驻）": null, // 下面枚举
};

// 枚举最优 4 人分配（全驻，最大化三格最小防御）
let best4 = null;
(function rec(i, assign) {
  if (i === 4) {
    const d = defsOf(assign);
    const min = Math.min(...NAMES.map(n => d[n]));
    const sum = NAMES.reduce((s, n) => s + d[n], 0);
    if (!best4 || min > best4.min || (min === best4.min && sum > best4.sum)) best4 = { min, sum, assign: { ...assign }, defs: d };
    return;
  }
  for (const c of NAMES) { assign[PEOPLE[i]] = c; rec(i + 1, assign); }
})(0, {});
scenarios["最优4人（全驻）"] = best4.assign;

function simulate(assign, optionA, runs = 30000) {
  const defs = defsOf(assign);
  const waveBreach = Array(7).fill(0);
  const waveDays = Array(7).fill(0);
  const waveEach = Array(7).fill(0);
  let everBreach = 0;
  for (let r = 0; r < runs; r++) {
    let day = 1, nextIn = rand(5, 8), wave = 0, ever = false;
    while (wave < 6 && day < 80) {
      day++;
      if (day > 3 && nextIn > 0) nextIn--;
      if (nextIn <= 0 && day > 3) {
        wave++;
        nextIn = rand(5, 8);
        const count = rand(2, 4);
        const each = clamp(Math.round(3.5 + day / 10 + wave * 1.2), 1, 45); // wildRatio=1, K=1
        waveDays[wave] += day; waveEach[wave] += each;
        const used = {};
        const broken = new Set();
        for (let i = 0; i < count; i++) {
          let kind = "normal";
          if (!(optionA && wave <= 2) && rnd() < 0.2) kind = pick(["fast", "tank", "summon"]);
          const mul = kind === "fast" ? 0.8 : kind === "tank" ? 1.5 : kind === "summon" ? 1.2 : 1;
          const power = Math.round(each * mul);
          const pool = NAMES.filter(c => (used[c] || 0) < 2);
          const total = pool.reduce((s, c) => s + BASE[c].weight, 0);
          let x = rnd() * total, tgt = pool[pool.length - 1];
          for (const c of pool) { if (x < BASE[c].weight) { tgt = c; break; } x -= BASE[c].weight; }
          used[tgt] = (used[tgt] || 0) + 1;
          if (power > defs[tgt]) broken.add(tgt);
        }
        if (broken.size) { waveBreach[wave]++; ever = true; }
      }
    }
    if (ever) everBreach++;
  }
  return {
    defs,
    waveBreach: waveBreach.map(v => v / runs),
    waveDays: waveDays.map(v => v / runs),
    waveEach: waveEach.map(v => v / runs),
    everBreach: everBreach / runs,
  };
}

const runs = 30000;
console.log("=== v1.4 早期尸潮模拟（无防御科技，选项 A：前 2 波不出变种；seed=" + SEED + "，runs=" + runs + "）===");
for (const [name, assign] of Object.entries(scenarios)) {
  const r = simulate(assign, true, runs);
  console.log("\n[" + name + "] 防御值：" + NAMES.map(n => n + "=" + r.defs[n]).join(" / "));
  console.log("波 | 平均天 | 平均单只 | 破格概率");
  for (let w = 1; w <= 6; w++) {
    console.log(`${w} | ${r.waveDays[w].toFixed(1)} | ${r.waveEach[w].toFixed(1)} | ${(r.waveBreach[w] * 100).toFixed(1)}%`);
  }
  console.log(`6 波内至少破 1 格概率：${(r.everBreach * 100).toFixed(1)}%`);
}
console.log("\n--- 对照：关闭选项 A（第 1~2 波也允许变种）--- 只列前两波破格概率 ---");
for (const name of ["0人驻守", "常规3人（1人各1格）", "最优3人（白露+铁牛→住房，木匠→仓库）", "最优4人（全驻）"]) {
  const r = simulate(scenarios[name], false, runs);
  console.log(`[${name}] 第1波破格 ${(r.waveBreach[1] * 100).toFixed(1)}% / 第2波破格 ${(r.waveBreach[2] * 100).toFixed(1)}% / 6 波内至少破 1 格 ${(r.everBreach * 100).toFixed(1)}%`);
}
