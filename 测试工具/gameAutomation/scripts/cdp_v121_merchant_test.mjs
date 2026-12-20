// v1.2.1 流浪商人自检：刷新周期、位置、库存、地图标记、交易（食物/药品/子弹）、次日离开
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = process.env.GAME_DIR || "D:\\Work\\重建僵尸大陆\\v1.2.1";
const FILE = process.env.GAME_FILE || "game_v1.2.1.html";
const SERVE_PORT = 8013;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}?test=1`;
const PORT = 9345;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-merchant-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split("?")[0]);
    const file = path.join(GAME_DIR, rel === "/" ? FILE : rel);
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end("not found"); return; }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(data);
    });
  });
  return new Promise((r) => server.listen(SERVE_PORT, "127.0.0.1", () => r(server)));
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map();
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(expression) {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("页面 JS 异常: " + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
}

async function main() {
  const server = await startServer();
  const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run",
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`, "--window-size=1600,1000", "about:blank"],
    { stdio: "ignore" });
  let ws;
  try {
    let targets = null;
    for (let i = 0; i < 40; i++) {
      try { const r = await fetch(`http://127.0.0.1:${PORT}/json`); targets = await r.json(); if (targets?.length) break; } catch {}
      await sleep(250);
    }
    if (!targets) throw new Error("Chrome 调试端口未就绪");
    const page = targets.find((t) => t.type === "page") || targets[0];
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
    const cdp = new CDP(ws);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Page.navigate", { url: URL });
    await sleep(1800);

    const results = [];
    const check = (n, ok, d) => { results.push({ n, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${n}  ${d ?? ""}`); };

    await cdp.eval(`(() => { const b=[...document.querySelectorAll('#modal button')].find(x=>x.innerText.includes('开始游戏')); if(b) b.click(); return true; })()`);
    await sleep(400);

    // 推进到第 3 天，商人应刷新
    const r1 = await cdp.eval(`(() => {
      const st = window.__test.state();
      st.day = 2;
      game.nextDay();
      const m = st.merchant;
      if (!m) return { none: true, day: st.day };
      const c = st.map[m.cellId];
      return { day: st.day, cell: { x: c.x, y: c.y }, dist: Math.max(Math.abs(c.x-4), Math.abs(c.y-4)), stock: m.stock.map(x => ({ type: x.eq.type, price: x.price, rarity: x.eq.rarity })) };
    })()`);
    check("第 3 天刷新商人", r1 && !r1.none && r1.day === 3, JSON.stringify(r1));
    check("商人刷在基地 2 格内", r1 && r1.dist <= 2, JSON.stringify(r1 && r1.cell));
    check("第 3 天库存 4 件（1 武 1 防 2 其他）", r1 && r1.stock && r1.stock.length === 4 && r1.stock.map(x=>x.type).join(",") === "weapon,armor,other,other" && r1.stock.every(x=>x.rarity === "common"), JSON.stringify(r1 && r1.stock));
    const prices = r1 ? r1.stock.map(x => x.price) : [];
    check("价格在 ±20% 区间内", prices.length === 4 && prices[0] >= 16 && prices[0] <= 24 && prices[1] >= 16 && prices[1] <= 24 && prices[2] >= 8 && prices[2] <= 12 && prices[3] >= 8 && prices[3] <= 12, JSON.stringify(prices));

    // 阶段库存
    const phase = await cdp.eval(`(() => {
      const st = window.__test.state();
      const count = (stock, type) => stock.filter(x => x.eq.type === type).length;
      st.day = 40; __test.spawnMerchant(); const mid = st.merchant.stock;
      st.day = 70; __test.spawnMerchant(); const late = st.merchant.stock;
      return {
        mid: { n: mid.length, w: count(mid,'weapon'), a: count(mid,'armor'), o: count(mid,'other') },
        late: { n: late.length, w: count(late,'weapon'), a: count(late,'armor'), o: count(late,'other') }
      };
    })()`);
    check("中期一批 5 件且三类都有", phase && phase.mid.n === 5 && phase.mid.w >= 1 && phase.mid.a >= 1 && phase.mid.o >= 1, JSON.stringify(phase));
    check("后期一批 6 件（2 武 2 防 2 其他）", phase && phase.late.n === 6 && phase.late.w === 2 && phase.late.a === 2 && phase.late.o === 2, JSON.stringify(phase));

    // 品质概率、价格浮动、研究装权重（多次采样）
    const dist = await cdp.eval(`(() => {
      const st = window.__test.state();
      let fine = 0, total = 0, prices = [];
      for (let i = 0; i < 300; i++) {
        st.day = 70; __test.spawnMerchant();
        for (const it of st.merchant.stock) { total++; if (it.eq.rarity === 'high') fine++; if (it.eq.type === 'weapon') prices.push(it.price); }
      }
      let fine40 = 0, total40 = 0;
      for (let i = 0; i < 200; i++) {
        st.day = 40; __test.spawnMerchant();
        for (const it of st.merchant.stock) { total40++; if (it.eq.rarity === 'high') fine40++; }
      }
      let research = 0, others = 0;
      for (let i = 0; i < 300; i++) {
        st.day = 3; __test.spawnMerchant();
        for (const it of st.merchant.stock) if (it.eq.type === 'other') { others++; if (Object.keys(it.eq.stats)[0] === 'research') research++; }
      }
      return { fineRate: fine/total, fineRate40: fine40/total40, researchRate: research/others, uniquePrices: new Set(prices).size, minPrice: Math.min(...prices), maxPrice: Math.max(...prices) };
    })()`);
    check("后期精良率约 50%", dist && dist.fineRate >= 0.40 && dist.fineRate <= 0.60, JSON.stringify(dist && dist.fineRate));
    check("中期精良率约 25%", dist && dist.fineRate40 >= 0.16 && dist.fineRate40 <= 0.34, JSON.stringify(dist && dist.fineRate40));
    check("价格有浮动且落在 16–48", dist && dist.uniquePrices >= 10 && dist.minPrice >= 16 && dist.maxPrice <= 48, JSON.stringify(dist));
    check("研究装权重约 5%", dist && dist.researchRate <= 0.09, JSON.stringify(dist && dist.researchRate));

    // 地图 💰 标记 + 交易按钮
    const r2 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const m = st.merchant;
      const s = st.survivors.find(x => x.status !== 'dead');
      st.selectedSurvivorId = s.id;
      document.querySelector('.cell[data-cid="'+m.cellId+'"]').click();
      const icon = document.querySelector('.cell[data-cid="'+m.cellId+'"] .icon').innerText.trim();
      const btn = [...document.querySelectorAll('#selection-info button')].find(b=>b.innerText.trim()==='交易');
      return { icon, hasTrade: !!btn, disabled: btn ? btn.disabled : null, sid: s.id };
    })()`);
    check("商人格显示 💰", r2 && r2.icon === "💰", JSON.stringify(r2));
    check("右侧出现「交易」按钮", r2 && r2.hasTrade === true && r2.disabled === false, JSON.stringify(r2));

    // 打开交易框
    const r3 = await cdp.eval(`(() => {
      [...document.querySelectorAll('#selection-info button')].find(b=>b.innerText.trim()==='交易').click();
      const text = document.getElementById('modal').innerText;
      return { open: getComputedStyle(document.getElementById('modal-mask')).display !== 'none', hasTitle: /流浪商人/.test(text), hasBuy: /食物买/.test(text), hasClose: !!document.querySelector('#modal .modal-x') };
    })()`);
    check("交易模态框打开", r3 && r3.open && r3.hasTitle && r3.hasBuy, JSON.stringify(r3));
    check("交易模态框有关闭键", r3 && r3.hasClose === true, "");

    // 食物买第一件（武器 20）
    const r4 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const price = st.merchant.stock[0].price;
      st.food = 100;
      const before = { food: st.food, inv: st.inventory.length };
      [...document.querySelectorAll('#modal button')].find(b=>b.innerText.includes('食物买')).click();
      return { price, before, after: { food: st.food, inv: st.inventory.length }, sold: st.merchant.stock[0].sold, acted: st.survivors.find(x=>x.id==='${r2.sid}').actedToday };
    })()`);
    check("食物购买扣对应价格、装备进背包", r4 && r4.after.food === 100 - r4.price && r4.after.inv === 1 && r4.sold === true, JSON.stringify(r4));
    check("交易消耗幸存者当日行动", r4 && r4.acted === true, JSON.stringify(r4));

    // 药品买第二件（防具，按价格 /5 向上取整）
    const r5 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const price = st.merchant.stock[1].price;
      const cost = Math.ceil(price / 5);
      st.med = 20;
      game.buyMerchantItem(1, 'med');
      return { price, cost, med: st.med, inv: st.inventory.length, sold: st.merchant.stock[1].sold };
    })()`);
    check("药品支付换算正确", r5 && r5.med === 20 - r5.cost && r5.inv === 2 && r5.sold === true, JSON.stringify(r5));

    // 子弹买第三件（其他，按价格 /4 向上取整）
    const r6 = await cdp.eval(`(() => {
      const st = window.__test.state();
      const price = st.merchant.stock[2].price;
      const cost = Math.ceil(price / 4);
      st.ammo = 10;
      game.buyMerchantItem(2, 'ammo');
      return { price, cost, ammo: st.ammo, inv: st.inventory.length, sold: st.merchant.stock[2].sold };
    })()`);
    check("子弹支付换算正确", r6 && r6.ammo === 10 - r6.cost && r6.inv === 3 && r6.sold === true, JSON.stringify(r6));

    // 关闭、次日消失、第 6 天再刷新
    const r7 = await cdp.eval(`(() => {
      document.querySelector('#modal .modal-x').click();
      const st = window.__test.state();
      game.nextDay();
      const gone = !st.merchant;
      st.day = 5;
      game.nextDay();
      return { gone, day: st.day, respawn: !!st.merchant };
    })()`);
    check("次日商人离开", r7 && r7.gone === true, JSON.stringify(r7));
    check("第 6 天再次刷新", r7 && r7.day === 6 && r7.respawn === true, JSON.stringify(r7));

    const passed = results.filter(r => r.ok).length;
    console.log(`\n=== v1.2.1 商人自检: ${passed}/${results.length} 通过 ===`);
  } finally {
    try { ws?.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
