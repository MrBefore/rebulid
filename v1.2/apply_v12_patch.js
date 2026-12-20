const fs = require('fs');
const path = 'D:\\Work\\重建僵尸大陆\\v1.1\\game_v1.2.html';
let text = fs.readFileSync(path, 'utf-8');

// 1. version
text = text.replace('<title>重建僵尸大陆 v1.1</title>', '<title>重建僵尸大陆 v1.2</title>', 1);
text = text.replace('重建僵尸大陆 <span style="font-size:14px;color:#80a0d0">v1.1</span>', '重建僵尸大陆 <span style="font-size:14px;color:#80a0d0">v1.2</span>', 1);

// 2. add inventory button in header area
const old_header = `  <div class="pill">回合: <span id="round-counter">1</span></div>\n  <div class="pill">当前状态: <span id="state-info">日间行动</span></div>\n  <div class="pill"><button id="next-day-btn" class="primary" style="background:var(--accent);color:#1a1a1a;padding:4px 8px;border-radius:3px;">结束回合</button></div>`;
const new_header = `  <div class="pill">回合: <span id="round-counter">1</span></div>\n  <div class="pill">当前状态: <span id="state-info">日间行动</span></div>\n  <div class="pill"><button id="next-day-btn" class="primary" style="background:var(--accent);color:#1a1a1a;padding:4px 8px;border-radius:3px;">结束回合</button></div>\n  <div class="pill"><button id="inventory-btn" class="primary" onclick="game.openInventory()" style="background:#2a4a6a;color:#fff;padding:4px 8px;border-radius:3px;border:1px solid #4a7aaa;">物品栏</button></div>`;
if (text.includes(old_header)) {
    text = text.replace(old_header, new_header);
    console.log('header ok');
} else {
    console.log('header not found');
}

// 2. add equipment CSS
const css_anchor = '.modal .choices button { min-width: 120px; }';
const css_add = '\n/* ---------- v1.2 装备与物品栏 ---------- */\n.inv-empty { color: var(--muted); padding: 20px; text-align: center; }\n.inv-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; }\n.inv-item { background: var(--panel2); border: 1px solid var(--border); border-radius: 6px; padding: 10px; cursor: pointer; }\n.inv-item:hover { border-color: var(--accent); }\n.inv-item.equipped { border-color: var(--teal); }\n.inv-name { font-weight: bold; color: var(--accent2); margin-bottom: 4px; font-size: 13px; }\n.inv-stat { font-size: 12px; color: var(--text); margin-bottom: 4px; }\n.inv-tag { display: inline-block; font-size: 11px; padding: 1px 6px; border-radius: 3px; margin-right: 4px; background: #333; color: #ddd; }\n.inv-tag.common { background: #555; color: #eee; }\n.inv-tag.high { background: #6b5a1f; color: #ffd966; }\n.inv-tag.eq-on { background: #2d5a4a; color: #9fd; }\n.inv-tag.eq-off { background: #444; color: #aaa; }\n.pick-list { display: flex; flex-direction: column; gap: 6px; }\n.pick-header { font-weight: bold; margin-bottom: 4px; }\n.pick-row { display: flex; justify-content: space-between; padding: 8px 10px; background: var(--panel2); border: 1px solid var(--border); border-radius: 4px; cursor: pointer; }\n.pick-row:hover { border-color: var(--accent); background: #2a2e36; }\n.pk-name { font-weight: bold; }\n.pk-info { color: var(--muted); font-size: 12px; }\n.equip-slots { font-size: 11px; color: var(--muted); margin-top: 4px; line-height: 1.5; }\n.equip-slots span { color: var(--text); }\n';

if (text.includes(css_anchor)) {
    text = text.replace(css_anchor, css_anchor + css_add);
    console.log('css ok');
} else {
    console.log('css not found');
}

// 4. add equipment to makeSurvivor
const old_ms = 'function makeSurvivor(id, name) {\n  return {\n    id,\n    name,\n    attack: 2,\n    defense: 2,\n    scout: 0,\n    actedToday: false,\n    task: null\n  };';
const new_ms = 'function makeSurvivor(id, name) {\n  return {\n    id,\n    name,\n    attack: 2,\n    defense: 2,\n    scout: 0,\n    search: 0,\n    leadership: 0,\n    planting: 0,\n    building: 0,\n    research: 0,\n    actedToday: false,\n    task: null,\n    equipment: { weapon: null, armor: null, other: null }\n  };';
if (text.includes(old_ms)) {
    text = text.replace(old_ms, new_ms);
    console.log('makeSurvivor ok');
} else {
    console.log('makeSurvivor not found');
}

// 5. add state.inventory in newGame
const old_state = '    stats: { scout: 0 },\n    cityhall: null\n  };';
const new_state = '    stats: { scout: 0 },\n    cityhall: null,\n    inventory: []\n  };';

const newGameIndex = text.indexOf('function newGame()');
if (newGameIndex !== -1) {
    const rest = text.slice(newGameIndex + 'function newGame()'.length);
    const stateMatch = rest.indexOf('stats: { scout: 0 }') !== -1;
    if (stateMatch) {
        const before = text.slice(0, newGameIndex + 'function newGame()'.length);
        const after = text.slice(rest.indexOf('cityhall: null') + 'cityhall: null'.length);
        text = before + new_state + after;
        console.log('state.inventory ok');
    } else {
        console.log('state.inventory not found in newGame');
    }
} else {
    console.log('newGame not found');
}

// 6. effectiveStat with equipment
const old_eff = 'function effectiveStat(s, key) {\n  return s[key] || 0;\n}';
const new_eff = 'function effectiveStat(s, key) {\n  let base = s[key] || 0;\n  if (!s.equipment) return base;\n  const eqW = s.equipment.weapon;\n  if (key === "attack" && eqW && eqW.stats) base += eqW.stats.attack || 0;\n  const eqA = s.equipment.armor;\n  if (key === "defense" && eqA && eqA.stats) base += eqA.stats.defense || 0;\n  const eqO = s.equipment.other;\n  if (eqO && eqO.stats && eqO.stats[key] !== undefined) base += eqO.stats[key] || 0;\n  return base;\n}';
if (text.includes(old_eff)) {
    text = text.replace(old_eff, new_eff);
    console.log('effectiveStat ok');
} else {
    console.log('effectiveStat not found');
}

// 7. equipment helpers - write as separate lines to avoid backtick escaping issues
const helpers = [
'// ---------- Equipment System (v1.2) ----------',
'const RARITY_NAME = { common: "普通", high: "精良" };',
'function getEquipmentDisplayName(eq) {',
'  if (!eq) return "未知装备";',
'  const base = eq.type === "weapon" ? "武器" : eq.type === "armor" ? "防具" : "饰品";',
'  const rarity = RARITY_NAME[eq.rarity] || eq.rarity || "";',
'  return rarity + " " + base;',
'}',
'function getEquipmentStatText(eq) {',
'  if (!eq || !eq.stats) return "";',
'  const parts = [];',
'  for (const [k, v] of Object.entries(eq.stats)) {',
'    const label = {attack:"攻击", defense:"防御", scout:"侦察", search:"搜寻", leadership:"领导", planting:"种植", building:"建造", research:"研究"}[k] || k;',
'    parts.push(label + "+" + v);',
'  }',
'  return parts.join("，");',
'}',
'function openEquipSelector(eqId) {',
'  const equipment = (state.inventory || []).find(eq => eq.id === eqId);',
'  if (!equipment) return;',
'  const pickHtml = [',
'    "<div class=\"pick-list\">",',
'    "<div class=\"pick-header\">选择装备归属：</div>",',
'    "<div class=\"pick-row\" onclick=\"game.equipEquipment(\\'", eqId, "', '\\__unequip__')\">", // placeholder, fix below
'    "</div>",',
'  "].join("");',
'}',
];

console.log('skipping helpers (manual edit needed)');
fs.writeFileSync(path, text, 'utf-8');
console.log('done, lines=', text.split('\n').length);
