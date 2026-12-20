// v1.2.2 人员详情浮窗自检：卡片只显示总数值，点击详情看特性与加成拆分
import { openGame, createChecker } from "./lib/cdpHarness.mjs";

const game = await openGame({ dir: "D:\\Work\\重建僵尸大陆\\v1.2.2", file: "game_v1.2.2.html", servePort: 8132, debugPort: 9432 });
const { check, summary } = createChecker();

try {
  await game.clickStart();

  const card = await game.eval(`(() => {
    const st = window.__test.state();
    st.morale = 50;
    const s = st.survivors[0];
    s.traits = [{ id: "melee", value: 1 }];
    s.equipment.weapon = { type:'weapon', rarity:'common', stats:{ attack:3 }, weaponKind:'melee', id:'w1', equippedBy:s.id };
    document.querySelector('.survivor-card[data-sid="' + s.id + '"]').click();
    const el = document.querySelector('.survivor-card[data-sid="' + s.id + '"]');
    const p = window.__test.statParts(s, 'attack');
    return { text: el.innerText, total: p.total, base: p.base, trait: p.trait, equip: p.equip };
  })()`);
  check("卡片显示总攻击值", new RegExp(`攻\\s*${card.total}`).test(card.text), `total=${card.total} text=${card.text.replace(/\n/g,"|").slice(0,80)}`);
  check("卡片不再显示「装N」角标", !/装\d/.test(card.text), "");
  check("卡片显示特性名称", /近战专家/.test(card.text), "");

  const detail = await game.eval(`(() => {
    const btn = document.querySelector('.survivor-card .small');
    if (!btn) return { err: "没有详情按钮" };
    btn.click();
    const txt = document.getElementById('modal').innerText;
    return { txt, open: document.getElementById('modal-mask').style.display === 'flex' };
  })()`);
  check("详情浮窗打开", detail.open === true, detail.err || "");
  check("浮窗含属性拆分表头", /基础/.test(detail.txt) && /科技/.test(detail.txt) && /装备/.test(detail.txt) && /特性/.test(detail.txt) && /合计/.test(detail.txt), detail.txt.slice(0,120));
  check("浮窗含特性说明", /近战专家/.test(detail.txt) && /近战武器/.test(detail.txt), "");
  check("浮窗含装备槽", /武器：/.test(detail.txt) && /防具：/.test(detail.txt) && /其他：/.test(detail.txt), "");
  check("浮窗显示装备加成合计", /装备加成合计：/.test(detail.txt) && /攻击 \+3/.test(detail.txt), "");

  summary("v1.2.2 人员详情");
} finally {
  await game.close();
}
