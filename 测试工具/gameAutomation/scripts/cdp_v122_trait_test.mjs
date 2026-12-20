// v1.2.2 特性系统基础自检
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const game = await openGame({ dir: "D:\\Work\\重建僵尸大陆\\v1.2.2", file: "game_v1.2.2.html", servePort: 8130, debugPort: 9430 });
const { check, summary } = createChecker();

try {
  await game.clickStart();

  const init = await game.eval(`(() => {
    const st = window.__test.state();
    return st.survivors.map(s => ({ name: s.name, traits: s.traits || [] }));
  })()`);
  check("初始 4 人各有 1 个特性", init.length === 4 && init.every(x => x.traits.length === 1), JSON.stringify(init));

  const bonus = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    const t = s.traits[0];
    const def = window.__test.statParts(s, "attack");
    return { trait: t, attackParts: def, hasTraitField: "trait" in def };
  })()`);
  check("statParts 含 trait 字段", bonus.hasTraitField === true, JSON.stringify(bonus.attackParts));

  const awaken = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    s.attack = 14; s.traits = []; s.equipment.weapon = null;
    s.traits.push({ id: "brawler", value: 1 });
    // 直接触发一次成长（训练完成）
    s.task = { type:"train", stat:"attack", cellId: st.map.find(c=>c.isBase).id, daysLeft:1, totalDays:4 };
    window.game.nextDay();
    return { traits: s.traits, attack: s.attack };
  })()`);
  check("攻击到 15 觉醒/强化特性", awaken.traits.length === 1 && awaken.traits[0].id === "brawler" && awaken.traits[0].value === 2, JSON.stringify(awaken));

  const ui = await game.eval(`(() => {
    const txt = document.querySelector('#survivor-list').innerText;
    return txt;
  })()`);
  check("卡片显示特性名", /格斗专家|近战专家|贪食|农业专家|科研专家|领导者|侦察专家|拾荒者|学者|医生|铁壁/.test(ui), ui.slice(0, 120));

  const ranged = await game.eval(`(() => {
    const st = window.__test.state();
    const s = st.survivors[0];
    s.equipment.weapon = { id:'r1', type:'weapon', rarity:'common', name:'猎弓', weaponKind:'ranged', stats:{attack:5}, equippedBy:s.id };
    st.ammo = 1;
    const withAmmo = window.__test.statParts(s, 'attack');
    st.ammo = 0;
    const noAmmo = window.__test.statParts(s, 'attack');
    return { withAmmo: withAmmo.equip, noAmmo: noAmmo.equip };
  })()`);
  check("远程有弹药 +5", ranged.withAmmo === 5, JSON.stringify(ranged));
  check("远程无弹药不计加成", ranged.noAmmo === 0, JSON.stringify(ranged));

  summary("v1.2.2 特性基础");
} finally {
  await game.close();
}
