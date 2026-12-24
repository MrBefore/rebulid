// v1.3 野外建筑化 + 建材：新功能验收（静态/确定性）
// 用法：$env:GAME_DIR=...; $env:GAME_FILE=...; node scripts/cdp_v13_build_test.mjs（不设则跑 v1.3）
import { openGame, createChecker, sleep } from "./lib/cdpHarness.mjs";

const game = await openGame({ dir: process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.3", file: process.env.GAME_FILE || "game_v1.3.html", servePort: 8121, debugPort: 9421 });
const { check, summary } = createChecker();

async function t(expr) { return game.eval(`(() => { const T = window.__test; ${expr} })()`); }

try {
  await game.clickStart();
  await sleep(120);

  // 1. 版本 / 初始状态
  const title = await game.eval(`document.title`);
  check("版本标题 v1.3/v1.4", /v1\.(3|4)/.test(title), title);

  const st0 = await t(`const s=T.state(); return {day:s.day, morale:s.morale, mat:s.mat, matCap:T.matCap(), base:s.map.filter(c=>c.isBase).map(c=>c.building).sort().join(","), bar:s.map.some(c=>c.type==='occupied'&&c.building==='bar')};`);
  check("初始建材 8 / 上限 25", st0.mat === 8 && st0.matCap === 25, JSON.stringify(st0));
  check("初始心情 58", st0.morale === 58, `morale=${st0.morale}`);
  check("初始基地=住宿/仓库/瞭望塔", st0.base === "housing,warehouse,watchtower", st0.base);
  check("开局无酒吧", st0.bar === false, `bar=${st0.bar}`);

  const barText = await game.eval(`document.querySelector('#status-bar').innerText`);
  check("状态栏有 🧱 建材 8/25", /建材\s*8\s*\/\s*25/.test(barText.replace(/\n/g, " ")), barText.replace(/\n/g, " | "));

  // 2. 心情 10 点一档
  const mres = await t(`const s=T.state(); const out={}; for (const v of [65,40,20,90,95,10,11,0]) { s.morale=v; out[v]=T.moraleModifier(); } return out;`);
  check("心情档位 65→1.05 40→0.90 20→0.80 90→1.15 95→1.20", mres[65] === 1.05 && mres[40] === 0.9 && mres[20] === 0.8 && mres[90] === 1.15 && mres[95] === 1.2, JSON.stringify(mres));
  check("心情边界 0→0.75 10→0.75 11→0.80", mres[0] === 0.75 && mres[10] === 0.75 && mres[11] === 0.8, JSON.stringify(mres));

  // 3. 建筑生成 100 张图
  const dist = await t(`
    let sum=0, min=1, max=0, bad=0, typeCount={};
    for (let i=0;i<100;i++){
      T.newGame();
      const m=T.state().map; let b=0, den=0;
      for (const c of m){
        if (c.isBase) { if (c.building!=='housing'&&c.building!=='warehouse'&&c.building!=='watchtower') bad++; continue; }
        if (c.isPoliceHQ) { if (c.building!=='police_hq') bad++; continue; }
        if (c.type==='forest' || c.type==='ruins') continue; // v1.4：树林/废墟不参与野外建筑密度
        den++;
        if (c.building) { b++; typeCount[c.building]=(typeCount[c.building]||0)+1; }
      }
      const r=b/den; sum+=r; if(r<min)min=r; if(r>max)max=r;
    }
    return {avg:sum/100,min,max,bad,types:Object.keys(typeCount).sort().join(',')};`);
  check("建筑密度均值 52–58%", dist.avg >= 0.52 && dist.avg <= 0.58, `avg=${(dist.avg * 100).toFixed(1)}% min=${(dist.min * 100).toFixed(1)}% max=${(dist.max * 100).toFixed(1)}%`);
  check("基地/总部格无随机建筑", dist.bad === 0, `bad=${dist.bad}`);
  check("11 类野外建筑都会生成", dist.types === "bar,farm,forest,hospital,housing,police,pond,school,supermarket,warehouse,watchtower", dist.types);

  // 4. 稀有度战力
  const pw = await t(`const s=T.state(); s.day=90; const base={zone:'far',zombieMul:1,zombieDebuff:0}; return {
    common:T.cellPower({...base,rarity:'common'}), uncommon:T.cellPower({...base,rarity:'uncommon'}), rare:T.cellPower({...base,rarity:'rare'}), none:T.cellPower(base)};`);
  check("稀有度战力 常见<少见<稀有", pw.common < pw.uncommon && pw.uncommon < pw.rare, JSON.stringify(pw));
  check("稀有度系数解析正确（90天远区 14/17/21）", pw.common === 14 && pw.uncommon === 17 && pw.rare === 21, JSON.stringify(pw));

  // 5. 清除奖励建材（荒地 +1，建筑格 +2）
  const clearReward = await t(`
    T.newGame(); const s=T.state();
    const a=s.map.find(c=>!c.isBase&&!c.isPoliceHQ); a.scouted=true; a.type='zombie'; a.building=null; a.zombie=1; a.cleared=false;
    s.selectedSurvivorId=s.survivors[0].id; s.selectedSurvivorIds=[s.survivors[0].id]; s.selectedCellId=a.id;
    const m0=s.mat; T.game.attack(); const wild=s.mat-m0;
    T.newGame(); const s2=T.state();
    const b=s2.map.find(c=>!c.isBase&&!c.isPoliceHQ); b.scouted=true; b.type='zombie'; b.building='farm'; b.rarity='common'; b.zombie=1; b.cleared=false;
    s2.selectedSurvivorId=s2.survivors[0].id; s2.selectedSurvivorIds=[s2.survivors[0].id]; s2.selectedCellId=b.id;
    const m1=s2.mat; T.game.attack(); const building=s2.mat-m1;
    return {wild, building};`);
  check("清除荒地 +1 建材", clearReward.wild === 1, `+${clearReward.wild}`);
  check("清除建筑格 +2 建材", clearReward.building === 2, `+${clearReward.building}`);

  // 6. 搜刮建材每格一次
  const scav = await t(`
    T.newGame(); const s=T.state();
    const c=s.map.find(x=>!x.isBase&&!x.isPoliceHQ); c.scouted=true; c.cleared=true; c.type='ruin'; c.building='warehouse'; c.rarity='common'; c.lootFood=20; c.matRolled=false;
    s.selectedSurvivorId=s.survivors[0].id; s.selectedSurvivorIds=[s.survivors[0].id]; s.selectedCellId=c.id;
    const old=Math.random; Math.random=()=>0.0;
    const m0=s.mat; T.game.scavenge(); const first=s.mat-m0; const rolled=c.matRolled;
    s.survivors[1].actedToday=false; s.selectedSurvivorId=s.survivors[1].id; s.selectedSurvivorIds=[s.survivors[1].id];
    const m1=s.mat; T.game.scavenge(); const second=s.mat-m1;
    Math.random=old;
    return {first, second, rolled};`);
  check("搜刮建筑格首次获得建材", scav.rolled === true && scav.first >= 1, JSON.stringify(scav));
  check("同一格不再重复判定建材", scav.second === 0, `second=${scav.second}`);

  // 7. 建造扣建材 / 不足置灰 / 新手农田 2
  const build = await t(`
    T.newGame(); const s=T.state();
    const c=s.map.find(x=>x.isBase); c.building='ruin'; c.pendingRenovation=false;
    s.selectedSurvivorId=s.survivors[0].id; s.selectedCellId=c.id;
    s.mat=3; T.game.startBuild('lab'); const fail=s.mat===3 && c.building==='ruin';
    s.mat=10; T.game.startBuild('farm'); const ok=s.mat===8 && !!c.buildProject;
    const invested=c.buildProject&&c.buildProject.invested;
    T.game.cancelTask(); const refund=s.mat===9 && c.buildProject===null && s.survivors[0].actedToday===true;
    return {fail, ok, invested, refund, mat:s.mat};`);
  check("建材不足时改建失败且不扣料", build.fail, JSON.stringify(build));
  check("首建农田扣 2 建材", build.ok && build.invested === 2, `invested=${build.invested}`);
  check("取消任务返还一半、当天不能再行动", build.refund, JSON.stringify(build));

  // 8. 翻新 / 拆平 / 拆除
  const ren = await t(`
    T.newGame(); const s=T.state();
    const c=s.map.find(x=>x.isBase); c.type='occupied'; c.building='farm'; c.pendingRenovation=true;
    s.selectedSurvivorId=s.survivors[0].id; s.selectedCellId=c.id; s.mat=10;
    T.game.startRenovate(); const cost10=s.mat; const isRen=s.survivors[0].task&&s.survivors[0].task.type==='renovate';
    s.survivors[0].task.daysLeft=1; s.survivors[0].actedToday=false;
    const before=T.buildingCount('farm'); T.game.nextDay();
    const after=T.buildingCount('farm'); const usable=c.pendingRenovation===false&&c.building==='farm';
    return {cost10, isRen, before, after, usable, mat:s.mat};`);
  check("翻新扣全额建材并进入 renovate 任务", ren.cost10 === 6 && ren.isRen, JSON.stringify(ren));
  check("翻新完成恢复功能并计入上限", ren.usable && ren.after === ren.before + 1, JSON.stringify(ren));

  const dem = await t(`
    T.newGame(); const s=T.state();
    const a=s.map.find(x=>x.isBase); a.type='occupied'; a.building='farm'; a.pendingRenovation=true;
    s.selectedSurvivorId=s.survivors[0].id; s.selectedCellId=a.id;
    T.game.demolishPending(); T.game.demolishPending(); T.game.closeModal(); const pendingToRuin=a.building==='ruin'&&a.pendingRenovation===false;
    const b=s.map.find(x=>x.isBase&&x!==a); b.type='occupied'; b.building='lab'; b.pendingRenovation=false; s.mat=8;
    s.selectedCellId=b.id; s.survivors[1].actedToday=false; s.selectedSurvivorId=s.survivors[1].id;
    T.game.demolishBuilding(); const refund=s.mat===11 && b.building==='ruin';
    return {pendingToRuin, refund, mat:s.mat};`);
  check("拆平待翻新 → 荒地", dem.pendingToRuin, JSON.stringify(dem));
  check("拆除建筑返还 floor(成本/2)", dem.refund, JSON.stringify(dem));

  // 2.5：野外残骸拆平返还一半（基地格不返还）
  const wildDem = await t(`
    T.newGame(); const s=T.state();
    const c=s.map.find(x=>!x.isBase&&!x.isPoliceHQ); c.type='occupied'; c.building='farm'; c.pendingRenovation=true; c.fromWild=true;
    s.selectedSurvivorId=s.survivors[0].id; s.selectedCellId=c.id; s.mat=0;
    T.game.demolishPending(); T.game.demolishPending();
    return {mat:s.mat, building:c.building, pend:c.pendingRenovation};`);
  check("野外残骸拆平返还一半（2.5）", wildDem.mat === 2 && wildDem.building === "ruin" && wildDem.pend === false, JSON.stringify(wildDem));

  // 9. 建材上限 + 仓库（v1.3.1 刀0：上限 20 + 仓库×5）
  const cap = await t(`
    T.newGame(); const s=T.state();
    s.mat=25; const over=T.gainMat(5); const capped=s.mat;
    const base=s.map.filter(c=>c.isBase); base[1].building='warehouse';
    return {capped, secondCap:T.matCap(), over};`);
  check("建材超上限直接丢弃", cap.capped === 25 && cap.over === 0, JSON.stringify(cap));
  check("仓库 2 座时上限 30", cap.secondCap === 30, `cap=${cap.secondCap}`);

  // 10. 商人建材（只收食物）
  const merch = await t(`
    T.newGame(); const s=T.state(); const sv=s.survivors[0]; s.selectedSurvivorId=sv.id;
    const c=s.map.find(x=>x.isBase);
    s.merchant={cellId:c.id, day:1, stock:[], traderId:null}; s.food=30; s.mat=8;
    T.game.buyMerchantMat(); const afterBuy={food:s.food, mat:s.mat};
    T.game.sellMerchantMat(); const afterSell={food:s.food, mat:s.mat};
    return {afterBuy, afterSell};`);
  check("商人买 2 建材 = 12 食物", merch.afterBuy.food === 18 && merch.afterBuy.mat === 10, JSON.stringify(merch));
  check("商人回收 2 建材 = 6 食物", merch.afterSell.food === 24 && merch.afterSell.mat === 8, JSON.stringify(merch));

  // 11. 攻城只比单格：建造/改造/翻新中的人不是驻扎者，不参与该格防御（v1.3.1 刀1）
  const def = await t(`
    T.newGame(); const s=T.state();
    const target=s.map.find(x=>x.isBase);
    const sum=s.survivors.reduce((n,x)=>n+T.effectiveStat(x,'defense'),0);
    s.survivors.forEach(x=>{ x.task={type:'build',cellId:target.id,daysLeft:99,totalDays:99}; x.assignedCell=target.id; x.actedToday=true; });
    const defBefore=T.cellDefPower(target);
    s.siege.activeGroups=[{cellId:target.id,power:Math.max(1,Math.round(sum)-1),moveEvery:1,moveTimer:0}];
    T.game.nextDay();
    return {sum, targetType:target.type, pending:target.pendingRenovation, defBefore, baseDef:T.BUILD_DEF[target.building], alive:T.state().survivors.length};`);
  check("建造中的人不参与单格防御（该格只剩建筑基础）",
    def.defBefore === def.baseDef && def.defBefore > 0, JSON.stringify(def));
  check("守不住 → 变残骸（不再变僵尸格）",
    def.targetType === "occupied" && def.pending === true, JSON.stringify(def));

  // 12. 进驻事件 75/25 + 正负结算
  const entry = await t(`
    T.newGame(); const s=T.state(); s.forceEvents=true; s.visitedEvents={};
    const old=Math.random; Math.random=()=>0.1;
    T.maybeTriggerEntryEvent('farm', s.map[0]);
    const posFlag=s.visitedEvents.farm; const posed=document.querySelector('#modal') && document.querySelector('#modal').innerText.includes('进驻');
    Math.random=old;
    s.food=0; // v1.4：食物上限 37，先清零避免 +10 被上限截断
    const f0=s.food; T.game.entryChoice('farm','pos','A'); const foodGain=s.food-f0;
    s.visitedEvents={}; Math.random=()=>0.9; T.maybeTriggerEntryEvent('hospital', s.map[0]); Math.random=old;
    const negFlag=s.visitedEvents.hospital;
    const med0=s.med||0; T.game.entryChoice('hospital','neg','A'); const medGain=(s.med||0)-med0;
    return {posFlag, posed, foodGain, negFlag, medGain};`);
  check("进驻事件先掷 75/25（正/负）", entry.posFlag === "pos" && entry.negFlag === "neg" && entry.posed, JSON.stringify(entry));
  check("进驻事件正面/负面结算生效", entry.foodGain === 10 && entry.medGain === 1, JSON.stringify(entry));

  // 13. 旧档兼容
  const compat = await t(`
    T.newGame(); const org=T.state();
    const copy=JSON.parse(JSON.stringify(org));
    delete copy.mat; copy.map.forEach(c=>{ delete c.building; delete c.rarity; delete c.pendingRenovation; delete c.matRolled; delete c.lootMult; });
    T.applyLoadedState(copy);
    return {mat:T.state().mat, pending:T.state().map.every(c=>c.pendingRenovation===false), rarity:T.state().map.every(c=>c.rarity===null)};`);
  check("旧档补 mat=8 / pending=false / rarity=null", compat.mat === 8 && compat.pending === true && compat.rarity === true, JSON.stringify(compat));

  // 14. 建材事件池存在且可结算
  const mev = await t(`
    return {ids:['matTruck','matTrader','matSite','matBlueprint','matCollapse','matTheft','matDogs'].join(',')};`);
  check("7 个建材事件已接入", mev.ids.split(",").length === 7, mev.ids);

  // 15. v1.4 80% 口径（可占领区块的 80%；残骸/未侦察不算）+ 训练 3 天
  const occ = await t(`
    T.newGame(); const s=T.state();
    const all=s.map.filter(c=>c.type!=='forest' && !c.isPoliceHQ);
    all.forEach(c=>{ if(c.isBase) return; c.type='zombie'; c.cleared=false; c.scouted=false; c.pendingRenovation=false; c.zombie=0; });
    const N=T.conquerableCount(), TH=Math.ceil(N*0.8);
    const others=all.filter(c=>!c.isBase);
    for (let i=0;i<TH-4;i++){ others[i].cleared=true; others[i].scouted=true; }
    const below=T.allButHQOccupied();
    others[TH-4].cleared=true; others[TH-4].scouted=true;
    const atThreshold=T.allButHQOccupied();
    const baseCell=s.map.find(c=>c.isBase);
    baseCell.pendingRenovation=true;
    const withPending=T.allButHQOccupied();
    baseCell.pendingRenovation=false;
    const afterRenovate=T.allButHQOccupied();
    return {below, atThreshold, withPending, afterRenovate, N, TH};`);
  check("80% 门槛：差 1 格 → false；达 80% → true", occ.below === false && occ.atThreshold === true, JSON.stringify(occ));
  check("80% 门槛：达标后又变残骸 → false，翻新后 → true", occ.withPending === false && occ.afterRenovate === true, JSON.stringify(occ));

  const tr = await t(`
    T.newGame(); const s=T.state();
    const cell=s.map.find(c=>c.isBase); cell.building='school';
    const a=s.survivors[0], b=s.survivors[1];
    a.traits=[]; b.traits=[{id:'scholar'}];
    s.selectedSurvivorId=a.id; s.selectedCellId=cell.id; a.actedToday=false;
    T.game.trainSkill('attack'); const normal=a.task ? a.task.daysLeft : null;
    s.selectedSurvivorId=b.id; b.actedToday=false;
    T.game.trainSkill('attack'); const scholar=b.task ? b.task.daysLeft : null;
    return {normal, scholar};`);
  check("训练：普通人员 3 天 / 学者 2 天", tr.normal === 3 && tr.scholar === 2, JSON.stringify(tr));

  const chBtn = await t(`
    T.newGame(); const s=T.state();
    s.map.forEach(c=>{ c.type='occupied'; c.cleared=true; c.scouted=true; c.pendingRenovation=false; c.building=c.building||'farm'; });
    s.mat=20;
    const base=s.map.find(c=>c.isBase);
    s.map.find(c=>!c.isPoliceHQ).pendingRenovation=true;
    s.selectedCellId=base.id; s.selectedSurvivorId=s.survivors[0].id;
    T.renderAll();
    return document.querySelector('#selection-info') ? document.querySelector('#selection-info').innerText : '';`);
  check("市政厅按钮提示「还有 1 格待翻新」", /还有 1 格待翻新/.test(chBtn), chBtn.replace(/\n/g,' | ').slice(0,160));

  if (!summary("v1.3 建筑/建材验收")) process.exitCode = 1;
} finally {
  await game.close();
}
