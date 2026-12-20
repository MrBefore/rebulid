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
const css_add = `
/* ---------- v1.2 装备与物品栏 ---------- */
.inv-empty { color: var(--muted); padding: 20px; text-align: center; }
.inv-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; }
.inv-item { background: var(--panel2); border: 1px solid var(--border); border-radius: 6px; padding: 10px; cursor: pointer; }
.inv-item:hover { border-color: var(--accent); }
.inv-item.equipped { border-color: var(--teal); }
.inv-name { font-weight: bold; color: var(--accent2); margin-bottom: 4px; font-size: 13px; }
.inv-stat { font-size: 12px; color: var(--text); margin-bottom: 4px; }
.inv-tag { display: inline-block; font-size: 11px; padding: 1px 6px; border-radius: 3px; margin-right: 4px; background: #333; color: #ddd; }
.inv-tag.common { background: #555; color: #eee; }
.inv-tag.high { background: #6b5a1f; color: #ffd966; }
.inv-tag.eq-on { background: #2d5a4a; color: #9fd; }
.inv-tag.eq-off { background: #444; color: #aaa; }
.pick-list { display: flex; flex-direction: column; gap: 6px; }
.pick-header { font-weight: bold; margin-bottom: 4px; }
.pick-row { display: flex; justify-content: space-between; padding: 8px 10px; background: var(--panel2); border: 1px solid var(--border); border-radius: 4px; cursor: pointer; }
.pick-row:hover { border-color: var(--accent); background: #2a2e36; }
.pk-name { font-weight: bold; }
.pk-info { color: var(--muted); font-size: 12px; }
.equip-slots { font-size: 11px; color: var(--muted); margin-top: 4px; line-height: 1.5; }
.equip-slots span { color: var(--text); }
`;

if (text.includes(css_anchor)) {
    text = text.replace(css_anchor, css_anchor + css_add);
    console.log('css ok');
} else {
    console.log('css not found');
}

// 4. add equipment to makeSurvivor
const old_ms = `function makeSurvivor(id, name) {\n  return {\n    id,\n    name,\n    attack: 2,\n    defense: 2,\n    scout: 0,\n    actedToday: false,\n    task: null\n  };`;
const new_ms = `function makeSurvivor(id, name) {\n  return {\n    id,\n    name,\n    attack: 2,\n    defense: 2,\n    scout: 0,\n    search: 0,\n    leadership: 0,\n    planting: 0,\n    building: 0,\n    research: 0,\n    actedToday: false,\n    task: null,\n    equipment: { weapon: null, armor: null, other: null }\n  };`;
if (text.includes(old_ms)) {
    text = text.replace(old_ms, new_ms);
    console.log('makeSurvivor ok');
} else {
    console.log('makeSurvivor not found');
}

// 5. add state.inventory in newGame
const old_state = `    stats: { scout: 0 },\n    cityhall: null\n  };`;
const new_state = `    stats: { scout: 0 },\n    cityhall: null,\n    inventory: []\n  };`;

// find newGame function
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
const old_eff = `function effectiveStat(s, key) {\n  return s[key] || 0;\n}`;
const new_eff = `function effectiveStat(s, key) {\n  let base = s[key] || 0;\n  if (!s.equipment) return base;\n  const eqW = s.equipment.weapon;\n  if (key === "attack" && eqW && eqW.stats) base += eqW.stats.attack || 0;\n  const eqA = s.equipment.armor;\n  if (key === "defense" && eqA && eqA.stats) base += eqA.stats.defense || 0;\n  const eqO = s.equipment.other;\n  if (eqO && eqO.stats && eqO.stats[key] !== undefined) base += eqO.stats[key] || 0;\n  return base;\n}`;
if (text.includes(old_eff)) {
    text = text.replace(old_eff, new_eff);
    console.log('effectiveStat ok');
} else {
    console.log('effectiveStat not found');
}

// 7. equipment helpers
const helpers = `// ---------- Equipment System (v1.2) ----------
const RARITY_NAME = { common: "普通", high: "精良" };
function getEquipmentDisplayName(eq) {
  if (!eq) return "未知装备";
  const base = eq.type === "weapon" ? "武器" : eq.type === "armor" ? "防具" : "饰品";
  const rarity = RARITY_NAME[eq.rarity] || eq.rarity || "";
  return rarity + " " + base;
}
function getEquipmentStatText(eq) {
  if (!eq || !eq.stats) return "";
  const parts = [];
  for (const [k, v] of Object.entries(eq.stats)) {
    const label = {attack:"攻击", defense:"防御", scout:"侦察", search:"搜寻", leadership:"领导", planting:"种植", building:"建造", research:"研究"}[k] || k;
    parts.push(label + "+" + v);
  }
  return parts.join("，");
}
function openEquipSelector(eqId) {
  const equipment = (state.inventory || []).find(eq => eq.id === eqId);
  if (!equipment) return;
  const pickHtml = `
    <div class="pick-list">
      <div class="pick-header">选择装备归属：</div>
      <div class="pick-row" onclick="game.equipEquipment('${eqId}','__unequip__')">
        <div class="pk-name">卸下 / 未装备</div>
        <div class="pk-info">从当前持有者移除</div>
      </div>
      ${(state.survivors||[]).map(s => {
        const owner = equipment.equippedBy === s.id;
        return `
          <div class="pick-row" onclick="game.equipEquipment('${eqId}','${s.id}')">
            <div class="pk-name">${s.name}</div>
            <div class="pk-info">${owner ? "已装备" : "可装备"}</div>
          </div>`;
      }).join('')}
    </div>
  `;
  openModal("选择装备归属", pickHtml);
}
function equipEquipment(eqId, survivorId) {
  const equipment = (state.inventory || []).find(eq => eq.id === eqId);
  if (!equipment) return;
  if (equipment.equippedBy) {
    const prev = state.survivors.find(s => s.id === equipment.equippedBy);
    if (prev && prev.equipment) {
      if (equipment.type === "weapon") prev.equipment.weapon = null;
      else if (equipment.type === "armor") prev.equipment.armor = null;
      else prev.equipment.other = null;
      log(`${prev.name} 卸下 ${getEquipmentDisplayName(equipment)}`);
    }
  }
  if (survivorId === "__unequip__") {
    equipment.equippedBy = null;
    log(`${getEquipmentDisplayName(equipment)} 已卸下`);
    closeModal();
    renderAll();
    return;
  }
  const survivor = state.survivors.find(s => s.id === survivorId);
  if (!survivor) return;
  if (!survivor.equipment) survivor.equipment = { weapon: null, armor: null, other: null };
  const slot = equipment.type === "weapon" ? "weapon" : equipment.type === "armor" ? "armor" : "other";
  const old = survivor.equipment[slot];
  if (old && old.id !== equipment.id) {
    old.equippedBy = null;
    log(`${survivor.name} 卸下 ${getEquipmentDisplayName(old)}`);
  }
  equipment.equippedBy = survivorId;
  survivor.equipment[slot] = equipment;
  log(`${survivor.name} 装备 ${getEquipmentDisplayName(equipment)}（${getEquipmentStatText(equipment)}）`);
  closeModal();
  renderAll();
}
`;

const anchor = 'function openModal(title, contentHtml) {';
if (text.includes(anchor)) {
    text = text.replace(anchor, helpers + '\n' + anchor, 1);
    console.log('helpers ok');
} else {
    const anchor2 = 'const game = {';
    text = text.replace(anchor2, helpers + '\n' + anchor2, 1);
    console.log('helpers fallback ok');
}

// 8. Add openInventory and equipEquipment to game object
const old_game_start = `const game = {\n  openTutorial() { openTutorial(); },`;
const new_game_start = `const game = {\n  openTutorial() { openTutorial(); },
  openInventory() {
    if (!state.inventory) state.inventory = [];
    const inventoryHtml = state.inventory.length === 0
      ? `<div class="inv-empty">背包为空。搜刮荒地有 10% 概率获得装备。</div>`
      : `<div class="inv-grid">${state.inventory.map(eq => {
          const owner = eq.equippedBy ? state.survivors.find(s => s.id === eq.equippedBy) : null;
          const ownerName = owner ? owner.name : "未装备";
          const isEquipped = !!owner;
          return `
            <div class="inv-item ${isEquipped ? 'equipped' : ''}"
                 title="${isEquipped ? \`已装备：${ownerName}\` : '未装备'}"
                 data-eqid="${eq.id}">
              <div class="inv-name">${getEquipmentDisplayName(eq)}</div>
              <div class="inv-stat">${getEquipmentStatText(eq)}</div>
              <span class="inv-tag ${eq.rarity}">${RARITY_NAME[eq.rarity] || eq.rarity}</span>
              <span class="inv-tag ${isEquipped ? 'eq-on' : 'eq-off'}>${isEquipped ? `装备：${ownerName}` : '未装备'}</span>
            </div>`;
        }).join('')}</div>`;
    openModal("物品栏", inventoryHtml);
    document.querySelectorAll('.inv-item').forEach(item => {
      item.onclick = (e) => {
        const eqId = e.currentTarget.dataset.eqid;
        openEquipSelector(eqId);
      };
    });
  },
  equipEquipment(eqId, survivorId) { equipEquipment(eqId, survivorId); },`;
if (text.includes(old_game_start)) {
    text = text.replace(old_game_start, new_game_start, 1);
    console.log('game methods ok');
} else {
    console.log('game methods not found');
}

// 9. scavenge drop logic
const old_scavenge_end = `    log(`${surv.name} 在 (${c.x},${c.y}) 搜刮，获得 ${found} 食物。`);
    renderAll();
  },`;
const new_scavenge_end = `    log(`${surv.name} 在 (${c.x},${c.y}) 搜刮，获得 ${found} 食物。`);
    // v1.2: 10% 概率掉落装备，普通70%/精良30%
    if (Math.random() < 0.10) {
      const rarity = Math.random() < 0.7 ? "common" : "high";
      const typeRoll = Math.random();
      const type = typeRoll < 0.34 ? "weapon" : typeRoll < 0.67 ? "armor" : "other";
      let stats = {};
      if (type === "weapon") stats.attack = rarity === "high" ? 4 : 3;
      else if (type === "armor") stats.defense = rarity === "high" ? 4 : 3;
      else {
        const keys = ["scout","search","leadership","planting","building","research"];
        const k = keys[Math.floor(Math.random()*keys.length)];
        stats[k] = 1;
      }
      const eq = { id: "eq_" + Date.now() + "_" + Math.floor(Math.random()*10000), type, rarity, stats, equippedBy: null };
      if (!state.inventory) state.inventory = [];
      state.inventory.push(eq);
      log(`${surv.name} 搜刮时发现了 ${getEquipmentDisplayName(eq)}（${getEquipmentStatText(eq)}）！`, "good");
    }
    renderAll();
  },`;
if (text.includes(old_scavenge_end)) {
    text = text.replace(old_scavenge_end, new_scavenge_end, 1);
    console.log('scavenge drop ok');
} else {
    console.log('scavenge drop not found');
}

// 10. expose state and test hooks
const old_init = `newGame();
window.game = game;
updateSaveInfo();
document.getElementById("next-day-btn").onclick = () => { game.requestNextDay(); };`;
const new_init = `newGame();
window.game = game;
window.state = state;
window.closeModal = closeModal;
window.equipEquipment = equipEquipment;
window.openEquipSelector = openEquipSelector;
window.effectiveStat = effectiveStat;
window.getEquipmentDisplayName = getEquipmentDisplayName;
updateSaveInfo();
document.getElementById("next-day-btn").onclick = () => { game.requestNextDay(); };`;
if (text.includes(old_init)) {
    text = text.replace(old_init, new_init, 1);
    console.log('init expose ok');
} else {
    console.log('init expose not found');
}

// 11. survivor card equipment display
const old_surv = `<div class="surv-stats">攻 ${s.attack} 防 ${s.defense} 侦 ${s.scout}</div>`;
const new_surv = `<div class="surv-stats">攻 ${effectiveStat(s,"attack")} 防 ${effectiveStat(s,"defense")} 侦 ${effectiveStat(s,"scout")}</div>
      <div class="equip-slots">武器: <span>${s.equipment&&s.equipment.weapon ? getEquipmentDisplayName(s.equipment.weapon) : "无"}</span> | 防具: <span>${s.equipment&&s.equipment.armor ? getEquipmentDisplayName(s.equipment.armor) : "无"}</span> | 其他: <span>${s.equipment&&s.equipment.other ? getEquipmentDisplayName(s.equipment.other) : "无"}</span></div>`;
if (text.includes(old_surv)) {
    text = text.replace(old_surv, new_surv);
    console.log('survivor equip display ok');
} else {
    console.log('survivor equip display not found');
}

fs.writeFileSync(path, text, 'utf8');
console.log('done, lines=', text.split('\n').length + 1);