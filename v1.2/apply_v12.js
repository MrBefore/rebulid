const fs = require('fs');
const p = 'D:\\Work\\重建僵尸大陆\\v1.1\\game_v1.2.html';
let t = fs.readFileSync(p, 'utf8');
function rep(old, neu, label) {
  if (t.includes(old)) { t = t.split(old).join(neu); console.log(label+': ok'); }
  else { console.log(label+': NOT FOUND'); }
}
function rep1(old, neu, label) {
  if (t.includes(old)) { t = t.replace(old, neu); console.log(label+': ok'); }
  else { console.log(label+': NOT FOUND'); }
}

// 1. title
rep1('<title>重建僵尸大陆 v1.1</title>', '<title>重建僵尸大陆 v1.2</title>', 'title');
// 2. h1
rep1('重建僵尸大陆 <span style="font-size:14px;color:#80a0d0">v1.1</span>', '重建僵尸大陆 <span style="font-size:14px;color:#80a0d0">v1.2</span>', 'h1');

// 3. inventory button
rep1(
  '  <div class="pill">回合: <span id="round-counter">1</span></div>\n  <div class="pill">当前状态: <span id="state-info">日间行动</span></div>\n  <div class="pill"><button id="next-day-btn" class="primary" style="background:var(--accent);color:#1a1a1a;padding:4px 8px;border-radius:3px;">结束回合</button></div>',
  '  <div class="pill">回合: <span id="round-counter">1</span></div>\n  <div class="pill">当前状态: <span id="state-info">日间行动</span></div>\n  <div class="pill"><button id="next-day-btn" class="primary" style="background:var(--accent);color:#1a1a1a;padding:4px 8px;border-radius:3px;">结束回合</button></div>\n  <div class="pill"><button id="inventory-btn" class="primary" onclick="game.openInventory()" style="background:#2a4a6a;color:#fff;padding:4px 8px;border-radius:3px;border:1px solid #4a7aaa;">物品栏</button></div>',
  'header-btn'
);

// 4. CSS
const cssAnchor = '.modal .choices button { min-width: 120px; }';
const cssAdd = '\n\n/* ---------- v1.2 装备与物品栏 ---------- */\n.inv-empty { color: var(--muted); padding: 20px; text-align: center; }\n.inv-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; }\n.inv-item { background: var(--panel2); border: 1px solid var(--border); border-radius: 6px; padding: 10px; cursor: pointer; }\n.inv-item:hover { border-color: var(--accent); }\n.inv-item.equipped { border-color: var(--teal); }\n.inv-name { font-weight: bold; color: var(--accent2); margin-bottom: 4px; font-size: 13px; }\n.inv-stat { font-size: 12px; color: var(--text); margin-bottom: 4px; }\n.inv-tag { display: inline-block; font-size: 11px; padding: 1px 6px; border-radius: 3px; margin-right: 4px; background: #333; color: #ddd; }\n.inv-tag.common { background: #555; color: #eee; }\n.inv-tag.high { background: #6b5a1f; color: #ffd966; }\n.inv-tag.eq-on { background: #2d5a4a; color: #9fd; }\n.inv-tag.eq-off { background: #444; color: #aaa; }\n.pick-list { display: flex; flex-direction: column; gap: 6px; }\n.pick-header { font-weight: bold; margin-bottom: 4px; }\n.pick-row { display: flex; justify-content: space-between; padding: 8px 10px; background: var(--panel2); border: 1px solid var(--border); border-radius: 4px; cursor: pointer; }\n.pick-row:hover { border-color: var(--accent); background: #2a2e36; }\n.pk-name { font-weight: bold; }\n.pk-info { color: var(--muted); font-size: 12px; }\n.equip-slots { font-size: 11px; color: var(--muted); margin-top: 4px; line-height: 1.5; }\n.equip-slots span { color: var(--text); }\n';
rep1(cssAnchor, cssAnchor + cssAdd, 'css');

// 5. makeSurvivor
const oldMs = 'function makeSurvivor(name, preset={}) {\n  const hpMax = preset.hpMax ?? rand(20, 30);\n  return {\n    id: uid(), name,\n    hpMax,\n    hp: preset.hp ?? hpMax,\n    attack: preset.attack ?? rand(1,5),\n    defense: preset.defense ?? rand(1,5),\n    scout: preset.scout ?? rand(1,5),\n    search: preset.search ?? rand(1,5),\n    leadership: preset.leadership ?? rand(1,5),\n    planting: preset.planting ?? rand(1,5),\n    construction: preset.construction ?? rand(1,5),\n    research: preset.research ?? rand(1,5),\n    status: "ok",\n    actedToday: false,\n    assignedCell: null,\n    task: null,\n    recruitFails: 0,\n  };';
const newMs = 'function makeSurvivor(name, preset={}) {\n  const hpMax = preset.hpMax ?? rand(20, 30);\n  return {\n    id: uid(), name,\n    hpMax,\n    hp: preset.hp ?? hpMax,\n    attack: preset.attack ?? rand(1,5),\n    defense: preset.defense ?? rand(1,5),\n    scout: preset.scout ?? rand(1,5),\n    search: preset.search ?? rand(1,5),\n    leadership: preset.leadership ?? rand(1,5),\n    planting: preset.planting ?? rand(1,5),\n    construction: preset.construction ?? rand(1,5),\n    research: preset.research ?? rand(1,5),\n    status: "ok",\n    actedToday: false,\n    assignedCell: null,\n    task: null,\n    recruitFails: 0,\n    equipment: { weapon: null, armor: null, other: null }\n  };';
rep1(oldMs, newMs, 'makeSurvivor');

// 6. state.inventory
const oldState = '    winFlags: { military:false, tech:false, escape:false },\n    storyShown: false,\n  };';
const newState = '    winFlags: { military:false, tech:false, escape:false },\n    storyShown: false,\n    inventory: []\n  };';
rep1(oldState, newState, 'state.inventory');

// 7. effectiveStat
const oldEff = 'function effectiveStat(s, key) {\n  if (s.status==="dead") return 0;\n  const base = s[key] || 0;\n  const bonus = { attack: state.tech.atk, defense: state.tech.def, scout: state.tech.scout, search: state.tech.search }[key] || 0;\n  return (base + bonus) * moraleModifier();\n}';
const newEff = 'function effectiveStat(s, key) {\n  if (s.status==="dead") return 0;\n  const base = s[key] || 0;\n  const bonus = { attack: state.tech.atk, defense: state.tech.def, scout: state.tech.scout, search: state.tech.search }[key] || 0;\n  let equipBonus = 0;\n  if (s.equipment) {\n    const eqW = s.equipment.weapon;\n    if (key === "attack" && eqW && eqW.stats) equipBonus += eqW.stats.attack || 0;\n    const eqA = s.equipment.armor;\n    if (key === "defense" && eqA && eqA.stats) equipBonus += eqA.stats.defense || 0;\n    const eqO = s.equipment.other;\n    if (eqO && eqO.stats && eqO.stats[key] !== undefined) equipBonus += eqO.stats[key] || 0;\n  }\n  return (base + bonus + equipBonus) * moraleModifier();\n}';
rep1(oldEff, newEff, 'effectiveStat');

fs.writeFileSync(p, t, 'utf8');
console.log('phase1 done, lines=', t.split('\n').length);
