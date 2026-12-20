// 调试：人员详情里的装备加成
import { openGame } from "./lib/cdpHarness.mjs";
const game = await openGame({ dir: "D:\\Work\\重建僵尸大陆\\v1.2.2", file: "game_v1.2.2.html", servePort: 8133, debugPort: 9433 });
try {
  await game.clickStart();
  const r = await game.eval(`(() => {
    const st = window.__test.state();
    st.morale = 50;
    const s = st.survivors[0];
    s.traits = [];
    s.equipment.weapon = { id:'w1', type:'weapon', rarity:'common', name:'生锈砍刀', weaponKind:'melee', stats:{ attack:3 }, equippedBy:s.id };
    s.equipment.armor = { id:'a1', type:'armor', rarity:'common', name:'加厚夹克', stats:{ defense:3 }, equippedBy:s.id };
    s.equipment.other = { id:'o1', type:'other', rarity:'common', name:'望远镜', stats:{ scout:2 }, equippedBy:s.id };
    const parts = { atk: window.__test.statParts(s,'attack'), def: window.__test.statParts(s,'defense'), scout: window.__test.statParts(s,'scout') };
    window.game.showSurvivorDetail(s.id);
    const txt = document.getElementById('modal').innerText;
    return { parts, txt };
  })()`);
  console.log(JSON.stringify(r.parts, null, 1));
  console.log("----详情----");
  console.log(r.txt);
} finally { await game.close(); }
