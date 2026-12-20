// v1.2.1 补充自检：页面版本号 / 装备卸载 / 换装回背包 / 商人回收与资源兑换
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const game = await openGame({ servePort: 8126, debugPort: 9426 });
const { check, summary } = createChecker();

try {
  await game.clickStart();

  const ver = await game.eval(`document.querySelector('h1').innerText`);
  check("页面版本号显示 v1.2.1 / v1.2.2 / v1.3", /v1\.(2\.[12]|3)/i.test(ver), ver);

  const un = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    const eq = { id:'eq_u1', type:'weapon', rarity:'common', name:'测试砍刀', stats:{attack:3}, equippedBy:s.id };
    s.equipment.weapon = eq;
    st.inventory = [eq];
    window.game.unequip(s.id, 'weapon');
    return { slot: s.equipment.weapon, inv: (st.inventory.find(e=>e.id==='eq_u1')||{}).equippedBy, count: st.inventory.length };
  })()`);
  check("卸下后装备槽为空", un.slot === null, `slot=${un.slot}`);
  check("卸下后装备回背包", un.inv === null && un.count === 1, `equippedBy=${un.inv} count=${un.count}`);

  const rep = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    const oldEq = { id:'eq_old', type:'weapon', rarity:'common', name:'旧刀', stats:{attack:3}, equippedBy:s.id };
    const newEq = { id:'eq_new', type:'weapon', rarity:'high', name:'新刀', stats:{attack:4}, equippedBy:null };
    s.equipment.weapon = oldEq;
    st.inventory = [oldEq, newEq];
    window.game.equipEquipment('eq_new', s.id);
    return { slot: s.equipment.weapon.id, oldBack: (st.inventory.find(e=>e.id==='eq_old')||{}).equippedBy };
  })()`);
  check("换装后旧装备回背包", rep.slot === 'eq_new' && rep.oldBack === null, `slot=${rep.slot} old=${rep.oldBack}`);

  const mer = await game.eval(`(() => {
    const st = window.__test.state();
    const cell = st.map.find(c => c.type === 'occupied');
    st.merchant = { cellId: cell.id, day: st.day, stock: [], traderId: null };
    const eq = { id:'eq_sell', type:'weapon', rarity:'common', name:'卖刀', stats:{attack:3}, equippedBy:null };
    st.inventory = [eq];
    const beforeFood = st.food;
    window.game.sellMerchantItem('eq_sell');
    const sold = st.food - beforeFood;
    st.med = 0; st.ammo = 0;
    const f0 = st.food;
    window.game.exchangeMerchant('food2med');
    window.game.exchangeMerchant('med2food');
    window.game.exchangeMerchant('food2ammo');
    window.game.exchangeMerchant('ammo2food');
    return { sold, foodNet: st.food - f0, med: st.med, ammo: st.ammo, inv: st.inventory.length };
  })()`);
  check("回收普通武器得 10 食物", mer.sold === 10, `sold=${mer.sold}`);
  check("回收后装备移出背包", mer.inv === 0, `inv=${mer.inv}`);
  check("四项兑换净额归零", mer.foodNet === 0 && mer.med === 0 && mer.ammo === 0, JSON.stringify(mer));

  summary("版本号/卸载/商人补充自检");
} finally {
  await game.close();
}
