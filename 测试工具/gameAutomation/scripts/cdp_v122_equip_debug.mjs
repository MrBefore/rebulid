// 调试：两件武器先后装备给同一人
import { openGame } from "./lib/cdpHarness.mjs";
const game = await openGame({ dir: "D:\\Work\\重建僵尸大陆\\v1.2.2", file: "game_v1.2.2.html", servePort: 8134, debugPort: 9434 });
try {
  await game.clickStart();
  const r = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    const e1 = { id:'e1', type:'weapon', rarity:'common', name:'刀1', weaponKind:'melee', stats:{attack:3}, equippedBy:null };
    const e2 = { id:'e2', type:'weapon', rarity:'common', name:'刀2', weaponKind:'melee', stats:{attack:3}, equippedBy:null };
    st.inventory = [e1, e2];
    window.game.equipEquipment('e1', s.id);
    const after1 = { slot: s.equipment.weapon && s.equipment.weapon.id, e1: e1.equippedBy, e2: e2.equippedBy };
    window.game.equipEquipment('e2', s.id);
    const after2 = { slot: s.equipment.weapon && s.equipment.weapon.id, e1: e1.equippedBy, e2: e2.equippedBy, inv: st.inventory.map(e=>({id:e.id, by:e.equippedBy})) };
    // 再给第二个人
    const s2 = st.survivors[1];
    window.game.equipEquipment('e1', s2.id);
    const after3 = { sSlot: s.equipment.weapon && s.equipment.weapon.id, s2Slot: s2.equipment.weapon && s2.equipment.weapon.id, e1: e1.equippedBy, e2: e2.equippedBy };
    return { after1, after2, after3 };
  })()`);
  console.log(JSON.stringify(r, null, 2));
} finally { await game.close(); }
