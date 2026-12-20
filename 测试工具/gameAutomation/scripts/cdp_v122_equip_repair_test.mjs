// v1.2.2 装备归属修复自检：两件武器都标记同一人时，只保留槽位那件
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const game = await openGame({ dir: "D:\\Work\\重建僵尸大陆\\v1.2.2", file: "game_v1.2.2.html", servePort: 8135, debugPort: 9435 });
const { check, summary } = createChecker();

try {
  await game.clickStart();
  const r = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    const e1 = { id:'e1', type:'weapon', rarity:'common', name:'刀1', weaponKind:'melee', stats:{attack:3}, equippedBy:s.id };
    const e2 = { id:'e2', type:'weapon', rarity:'common', name:'刀2', weaponKind:'melee', stats:{attack:3}, equippedBy:s.id };
    s.equipment.weapon = e1;
    st.inventory = [e1, e2];
    window.__test.repairEquipmentLinks();
    return { sid: s.id, slot: s.equipment.weapon && s.equipment.weapon.id, e1: e1.equippedBy, e2: e2.equippedBy, inv: st.inventory.map(e=>({id:e.id,by:e.equippedBy})) };
  })()`);
  check("槽位装备保留归属", r.slot === "e1" && r.e1 === r.sid, JSON.stringify(r.inv));
  check("背包里重复武器的归属被清空", r.e2 === null, JSON.stringify(r.inv));

  const r2 = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    const e3 = { id:'e3', type:'weapon', rarity:'common', name:'刀3', weaponKind:'melee', stats:{attack:3}, equippedBy:null };
    st.inventory.push(e3);
    window.game.equipEquipment('e3', s.id);
    return { slot: s.equipment.weapon.id, e1: st.inventory.find(e=>e.id==='e1').equippedBy, e3: e3.equippedBy };
  })()`);
  check("换装后旧武器回背包", r2.slot === "e3" && r2.e1 === null && r2.e3 !== null, JSON.stringify(r2));

  const r3 = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    const e4 = { id:'e4', type:'weapon', rarity:'common', name:'投石索', weaponKind:'ranged', stats:{attack:5}, equippedBy:s.id };
    const e5 = { id:'e5', type:'weapon', rarity:'common', name:'自制长矛', weaponKind:'melee', stats:{attack:3}, equippedBy:s.id };
    s.equipment.weapon = e4;
    s.equipment.other = e5;
    st.inventory = [e4, e5];
    window.__test.repairEquipmentLinks();
    return { weapon: s.equipment.weapon && s.equipment.weapon.id, other: s.equipment.other && s.equipment.other.id, e4: e4.equippedBy, e5: e5.equippedBy };
  })()`);
  check("other 槽里的武器被移回背包", r3.weapon === "e4" && r3.other === null && r3.e5 === null, JSON.stringify(r3));

  const r4 = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    const e6 = { id:'e6', type:'weapon', rarity:'common', name:'测试刀', weaponKind:'melee', stats:{attack:3}, equippedBy:s.id };
    s.equipment.weapon = null; // 槽位没有，但 equippedBy 残留
    st.inventory = [e6];
    window.game.openInventory();
    const txt = document.getElementById('modal').innerText;
    return { txt };
  })()`);
  check("槽位没有装备时物品栏显示未装备", /未装备/.test(r4.txt) && !/装备：/.test(r4.txt), r4.txt.replace(/\n/g, "|").slice(0, 120));

  const r5 = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    const e7 = { id:'e7', type:'weapon', rarity:'common', name:'正常刀', weaponKind:'melee', stats:{attack:3}, equippedBy:s.id };
    s.equipment.weapon = e7;
    st.inventory = [e7];
    window.game.openInventory();
    return { txt: document.getElementById('modal').innerText };
  })()`);
  check("槽位有装备时显示已装备", /装备：/.test(r5.txt), r5.txt.replace(/\n/g, "|").slice(0, 120));

  summary("v1.2.2 装备归属");
} finally {
  await game.close();
}
