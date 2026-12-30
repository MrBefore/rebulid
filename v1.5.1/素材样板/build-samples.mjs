#!/usr/bin/env node
// v1.5.1 美术样板生成器
// 5 个 32x32 像素图标（自绘）+ 预览页
// 规格见 ../美术贴图规范.md：旧城余烬 / 15 色 / 32px / 1px 深色描边 / 左上光源 / 3/4 俯视
// 用法: node build-samples.mjs

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const W = 32, H = 32;

// 15 色锁定调色板（与美术贴图规范一致；'.' = 透明，不上色）
const PALETTE = {
  '.': null,
  K: '#131518', // 墨 / 描边
  P: '#1c1f24', // 面板
  Q: '#23262c', // 面板 2
  B: '#34352e', // 边框 / 暗部
  W: '#e6e2d8', // 近白
  G: '#9a9486', // 次文灰
  A: '#d9a441', // 暖金 / 强调
  Y: '#e8c07a', // 高亮金
  T: '#5aa9a3', // 青 / 水
  N: '#7fae5c', // 绿 / 成功
  R: '#c0504d', // 红 / 危险
  D: '#1b1a14', // 深墨
  V: '#4e6049', // 植被暗绿
  S: '#3a4f55', // 铁灰蓝 / 水暗
  M: '#6b5a45', // 锈 / 旧木
};

const PALETTE_ROLES = [
  ['K', '墨 / 描边', '底'],
  ['P', '面板', 'UI'],
  ['Q', '面板 2', 'UI'],
  ['B', '边框 / 暗部', 'UI'],
  ['W', '正文 / 近白', 'UI'],
  ['G', '次文 / 灰', 'UI'],
  ['A', '暖金 / 强调', 'UI'],
  ['Y', '高亮金', 'UI'],
  ['T', '青 / 水 / 链接', 'UI'],
  ['N', '绿 / 成功', 'UI'],
  ['R', '红 / 危险', 'UI'],
  ['D', '深墨', 'UI'],
  ['V', '植被 / 霉绿', '材质'],
  ['S', '水暗 / 铁灰蓝', '材质'],
  ['M', '锈 / 旧木', '材质'],
];

function newGrid() {
  return Array.from({ length: H }, () => Array(W).fill('.'));
}

// ---------- 农田：3/4 俯视梯形田块 + 垄沟 + 秧苗 ----------
function farm() {
  const g = newGrid();
  const top = 7, bot = 26;
  const L = (y) => Math.round(9 - 6 * (y - top) / (bot - top));
  const R = (y) => Math.round(22 + 6 * (y - top) / (bot - top));

  // 田块底 + 1px 深描边
  for (let y = top; y <= bot; y++) {
    for (let x = L(y); x <= R(y); x++) {
      const edge = y === top || y === bot || x === L(y) || x === R(y);
      g[y][x] = edge ? 'K' : 'M';
    }
  }
  // 3 行一组：垄顶高光 G / 垄面 M / 沟 B；右侧一列压暗
  for (let y = top + 1; y < bot; y++) {
    const k = (y - top - 1) % 3;
    const base = k === 0 ? 'G' : k === 1 ? 'M' : 'B';
    const l = L(y) + 1, r = R(y) - 1;
    for (let x = l; x <= r; x++) g[y][x] = x === r ? 'B' : base;
  }
  // 每垄 4 棵苗：垄顶行 1px 芽，垄面行 3px 叶
  for (let y = top + 1; y < bot; y++) {
    if ((y - top - 1) % 3 !== 0) continue;
    const l = L(y) + 3, r = R(y) - 4;
    for (const t of [0.0, 0.33, 0.67, 1.0]) {
      const x = Math.round(l + (r - l) * t);
      g[y][x] = 'N';
      const ey = y + 1;
      g[ey][x - 1] = 'V'; g[ey][x] = 'N'; g[ey][x + 1] = 'V';
    }
  }
  return g;
}

// ---------- 仓库：金黄坡屋顶 + 木墙 + 卷帘大门 ----------
function warehouse() {
  const g = newGrid();
  const rt = 6, rb = 15;
  const RL = (y) => Math.round(10 - 6 * (y - rt) / (rb - rt));
  const RR = (y) => Math.round(21 + 6 * (y - rt) / (rb - rt));
  // 屋顶
  for (let y = rt; y <= rb; y++) {
    for (let x = RL(y); x <= RR(y); x++) {
      let c = 'A';
      if (y === rt || y === rb || x === RL(y) || x === RR(y)) c = 'K';
      else if (y < rt + 3) c = 'Y';
      else if (x > RR(y) - 2 || y === rb - 1) c = 'M';
      g[y][x] = c;
    }
  }
  // 墙
  const wt = 16, wb = 26;
  for (let y = wt; y <= wb; y++) {
    for (let x = 6; x <= 25; x++) {
      let c = 'M';
      if (y === wb || x === 6 || x === 25) c = 'K';
      else if (y === wt) c = 'B';
      else if (x <= 9) c = 'G';
      else if (x >= 23) c = 'B';
      g[y][x] = c;
    }
  }
  // 卷帘大门
  for (let y = 18; y <= 25; y++) for (let x = 11; x <= 20; x++) g[y][x] = 'D';
  for (let x = 11; x <= 20; x++) g[17][x] = 'B';
  for (let y = 18; y <= 25; y++) { g[y][10] = 'B'; g[y][21] = 'B'; }
  for (let y = 20; y <= 24; y += 2) for (let x = 12; x <= 19; x++) g[y][x] = 'B';
  g[22][18] = 'Y'; g[22][19] = 'Y';
  return g;
}

// ---------- 破损徽标：红盾 + 白裂缝 + 右上缺口 ----------
function damaged() {
  const g = newGrid();
  const x0 = 4, y0 = 4, x1 = 27, y1 = 27;
  const inBox = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  const cut = (x, y) =>
    (x - x0) + (y - y0) < 2 ||
    (x1 - x) + (y - y0) < 2 ||
    (x - x0) + (y1 - y) < 2 ||
    (x1 - x) + (y1 - y) < 2;
  const bite = (x, y) => (x1 - x) + (y - y0) < 6;
  const body = (x, y) => inBox(x, y) && !cut(x, y) && !bite(x, y);
  const edge = (x, y) =>
    !body(x - 1, y) || !body(x + 1, y) || !body(x, y - 1) || !body(x, y + 1);

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!body(x, y)) continue;
      g[y][x] = edge(x, y) ? 'K' : 'R';
    }
  }
  // 2px 宽白色折线裂缝，从顶边贯穿到底边
  const pts = [[13, 4], [11, 7], [15, 11], [12, 15], [17, 19], [13, 23], [18, 27]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
    for (let t = 0; t <= steps; t++) {
      const x = Math.round(ax + (bx - ax) * t / steps);
      const y = Math.round(ay + (by - ay) * t / steps);
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        if (body(x + dx, y + dy)) g[y + dy][x + dx] = 'W';
      }
    }
  }
  return g;
}

// ---------- 食物：木制黄色碗 + 白米饭堆 ----------
function food() {
  const g = newGrid();
  const cx = 16;

  // 碗身（向下收窄）：木制黄色，左亮黄、右暗棕、底部压暗
  for (let y = 16; y <= 26; y++) {
    const t = (y - 16) / 10;
    const half = Math.round(11 - 4 * t);
    for (let x = cx - half; x <= cx + half; x++) {
      let c = 'A';
      if (y === 26 || x === cx - half || x === cx + half) c = 'K';
      else if (x <= cx - half + 3) c = 'Y';
      else if (x >= cx + half - 2) c = 'M';
      else if (y === 25) c = 'M';
      g[y][x] = c;
    }
  }
  // 木纹：碗身两处短横纹（暗棕）
  for (const y of [19, 22]) {
    const t = (y - 16) / 10;
    const half = Math.round(11 - 4 * t);
    for (let x = cx - half + 4; x <= cx + half - 6; x += 4) {
      if (g[y][x] === 'A') g[y][x] = 'M';
      if (g[y][x + 1] === 'A') g[y][x + 1] = 'M';
    }
  }
  // 碗口：外缘 K、环带（左亮黄 / 右暗黄）、碗内 D
  for (let y = 10; y <= 18; y++) {
    for (let x = 4; x <= 28; x++) {
      const v = ((x - cx) / 12) ** 2 + ((y - 14) / 4) ** 2;
      if (v <= 1) {
        g[y][x] = v > 0.88 ? 'K' : v > 0.62 ? (x < cx ? 'Y' : 'A') : 'D';
      }
    }
  }
  // 饭堆（椭圆，白 + 右下灰阴影）
  for (let y = 3; y <= 17; y++) {
    for (let x = 5; x <= 27; x++) {
      const v = ((x - cx) / 11) ** 2 + ((y - 10) / 7) ** 2;
      if (v <= 1) {
        let c = 'W';
        if (v > 0.82) c = 'K';
        else if (v > 0.62 && x > cx + 2) c = 'G';
        g[y][x] = c;
      }
    }
  }
  // 前侧碗沿（盖住饭堆下缘）
  for (let y = 13; y <= 18; y++) {
    for (let x = 4; x <= 28; x++) {
      const v = ((x - cx) / 12) ** 2 + ((y - 14) / 4) ** 2;
      if (v <= 1 && v > 0.62) g[y][x] = v > 0.88 ? 'K' : (x < cx ? 'Y' : 'A');
    }
  }
  // 米粒点缀
  for (const [x, y] of [[12, 8], [17, 9], [20, 7], [14, 11], [18, 12], [22, 9]]) {
    if (g[y] && g[y][x] === 'W') g[y][x] = 'G';
  }
  return g;
}

// ---------- 医疗（药品）：3/4 俯视急救箱 + 白十字 + 琥珀提手 ----------
function medical() {
  const g = newGrid();

  // 提手（倒 U，琥珀，深描边）
  for (let y = 3; y <= 8; y++) {
    for (let x = 12; x <= 19; x++) {
      if (y === 3 || x === 12 || x === 19) g[y][x] = 'K';
      else if (!(x >= 14 && x <= 17 && y >= 5)) g[y][x] = 'A';
    }
  }
  // 箱顶（梯形，亮面）
  for (let y = 8; y <= 12; y++) {
    const t = (y - 8) / 4;
    const l = Math.round(8 - 3 * t);
    const r = Math.round(23 + 3 * t);
    for (let x = l; x <= r; x++) {
      let c = 'G';
      if (y === 8 || x === l || x === r) c = 'K';
      else if (x > r - 3) c = 'M';
      g[y][x] = c;
    }
  }
  // 正面（铁灰蓝）
  for (let y = 13; y <= 27; y++) {
    for (let x = 5; x <= 26; x++) {
      let c = 'S';
      if (y === 27 || x === 5 || x === 26) c = 'K';
      else if (x <= 8) c = 'G';
      else if (x >= 23) c = 'B';
      g[y][x] = c;
    }
  }
  // 红十字 + 1px 白底衬
  const inCross = (x, y) =>
    (x >= 14 && x <= 17 && y >= 15 && y <= 25) ||
    (x >= 10 && x <= 21 && y >= 19 && y <= 22);
  for (let y = 13; y <= 27; y++) {
    for (let x = 8; x <= 23; x++) {
      if (inCross(x, y)) { g[y][x] = 'R'; continue; }
      const near = inCross(x - 1, y) || inCross(x + 1, y) || inCross(x, y - 1) || inCross(x, y + 1);
      if (near) g[y][x] = 'W';
    }
  }
  return g;
}

// ---------- 通用绘制小工具（后续 27 个图标共用） ----------
const setPx = (g, x, y, c) => { if (x >= 0 && x < W && y >= 0 && y < H) g[y][x] = c; };
const fillRect = (g, x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setPx(g, x, y, c); };
const boxRect = (g, x0, y0, x1, y1, fill, edge = 'K') => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++)
    setPx(g, x, y, (x === x0 || x === x1 || y === y0 || y === y1) ? edge : fill);
};
const thickLine = (g, x0, y0, x1, y1, c, th = 1) => {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let t = 0; t <= n; t++) {
    const x = Math.round(x0 + (x1 - x0) * t / n);
    const y = Math.round(y0 + (y1 - y0) * t / n);
    for (let dy = 0; dy < th; dy++) for (let dx = 0; dx < th; dx++) setPx(g, x + dx, y + dy, c);
  }
};
const ellipse = (g, cx, cy, rx, ry, fill, edge = 'K') => {
  const inside = (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  for (let y = Math.ceil(cy - ry); y <= Math.floor(cy + ry); y++) {
    for (let x = Math.ceil(cx - rx); x <= Math.floor(cx + rx); x++) {
      if (!inside(x, y)) continue;
      const border = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
      setPx(g, x, y, border ? edge : fill);
    }
  }
};
const ellipseFill = (g, cx, cy, rx, ry, fill) => {
  for (let y = Math.ceil(cy - ry); y <= Math.floor(cy + ry); y++) {
    for (let x = Math.ceil(cx - rx); x <= Math.floor(cx + rx); x++) {
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) setPx(g, x, y, fill);
    }
  }
};
const gableRoof = (g, rt, rb, tL, tR, bL, bR, col, hi, sh) => {
  for (let y = rt; y <= rb; y++) {
    const t = rb === rt ? 0 : (y - rt) / (rb - rt);
    const l = Math.round(tL + (bL - tL) * t), r = Math.round(tR + (bR - tR) * t);
    for (let x = l; x <= r; x++) {
      let c = col;
      if (y === rt || y === rb || x === l || x === r) c = 'K';
      else if (y < rt + 2) c = hi;
      else if (x > r - 2) c = sh;
      setPx(g, x, y, c);
    }
  }
};
const house = (g, o = {}) => {
  const rt = o.rt ?? 9, rb = o.rb ?? 16;
  const tL = o.tL ?? 11, tR = o.tR ?? 20, bL = o.bL ?? 6, bR = o.bR ?? 25;
  gableRoof(g, rt, rb, tL, tR, bL, bR, o.roof ?? 'A', o.roofHi ?? 'Y', o.roofSh ?? 'M');
  const wl = o.wl ?? 7, wr = o.wr ?? 24, wt = rb + 1, wb = o.wb ?? 26;
  for (let y = wt; y <= wb; y++) {
    for (let x = wl; x <= wr; x++) {
      let c = o.wall ?? 'M';
      if (y === wb || x === wl || x === wr) c = 'K';
      else if (y === wt) c = 'B';
      else if (x <= wl + 2) c = o.wallHi ?? 'G';
      else if (x >= wr - 2) c = o.wallSh ?? 'B';
      setPx(g, x, y, c);
    }
  }
};
const stamp = (g, rows, x0, y0) => {
  rows.forEach((row, dy) => { for (let dx = 0; dx < row.length; dx++) { const ch = row[dx]; if (ch !== '.') setPx(g, x0 + dx, y0 + dy, ch); } });
};
const gear = (g, cx, cy, r, fill = 'A', hole = 'D') => {
  for (let a = 0; a < 8; a++) {
    const ang = a * Math.PI / 4;
    const tx = Math.round(cx + Math.cos(ang) * (r + 1));
    const ty = Math.round(cy + Math.sin(ang) * (r + 1));
    boxRect(g, tx - 1, ty - 1, tx + 1, ty + 1, fill);
  }
  ellipse(g, cx, cy, r, r, fill);
  ellipse(g, cx, cy, Math.max(1, r - 2.5), Math.max(1, r - 2.5), hole);
};
const pineTier = (g, cx, ay, by, half) => {
  for (let y = ay; y <= by; y++) {
    const w = Math.round(half * (y - ay) / Math.max(1, by - ay));
    for (let x = cx - w; x <= cx + w; x++) {
      let c = 'V';
      if (y === ay || y === by || x === cx - w || x === cx + w) c = 'K';
      else if (x < cx - w / 2) c = 'N';
      setPx(g, x, y, c);
    }
  }
};

// ---------- 状态：可搜刮（放大镜 + 亮点） ----------
function lootable() {
  const g = newGrid();
  ellipse(g, 15, 14, 7.5, 7.5, 'G');
  ellipse(g, 15, 14, 5, 5, 'T');
  for (const [x, y] of [[11, 11], [12, 10], [10, 12], [9, 13]]) {
    if (g[y] && g[y][x] === 'T') g[y][x] = 'W';
  }
  thickLine(g, 21, 20, 27, 26, 'K', 4);
  thickLine(g, 22, 21, 26, 25, 'M', 2);
  fillRect(g, 25, 5, 25, 9, 'Y');
  fillRect(g, 23, 7, 27, 7, 'Y');
  return g;
}

// ---------- 状态：已搜空（掀盖空箱） ----------
function emptied() {
  const g = newGrid();
  for (let y = 6; y <= 13; y++) {
    const t = (y - 6) / 7;
    const l = Math.round(10 - 4 * t), r = Math.round(21 + 4 * t);
    for (let x = l; x <= r; x++) {
      let c = 'M';
      if (y === 6 || x === l || x === r) c = 'K';
      else if (y === 7) c = 'G';
      setPx(g, x, y, c);
    }
  }
  boxRect(g, 7, 13, 24, 17, 'D');
  boxRect(g, 5, 17, 26, 27, 'M');
  fillRect(g, 6, 18, 25, 18, 'G');
  for (const y of [21, 24]) for (let x = 6; x <= 25; x++) if (g[y][x] === 'M') g[y][x] = 'B';
  setPx(g, 12, 15, 'G'); setPx(g, 19, 15, 'G');
  return g;
}

// ---------- 状态：已侦察（眼睛 + 绿勾） ----------
function scouted() {
  const g = newGrid();
  ellipse(g, 14, 15, 11, 6.5, 'W');
  ellipse(g, 14, 15, 4, 4, 'T');
  ellipse(g, 14, 15, 2, 2, 'D');
  setPx(g, 12, 13, 'W');
  thickLine(g, 22, 23, 25, 26, 'N', 2);
  thickLine(g, 25, 26, 30, 19, 'N', 2);
  return g;
}

// ---------- 状态：未侦察（灰眼 + 斜杠） ----------
function unscouted() {
  const g = newGrid();
  ellipse(g, 16, 16, 11, 6.5, 'G');
  ellipse(g, 16, 16, 3.5, 3.5, 'S');
  ellipse(g, 16, 16, 1.5, 1.5, 'D');
  thickLine(g, 6, 25, 26, 7, 'K', 3);
  return g;
}

// ---------- 资源：子弹 ----------
function ammo() {
  const g = newGrid();
  for (const cx of [8, 16, 24]) {
    ellipse(g, cx, 9, 3, 3, 'Y');
    boxRect(g, cx - 2, 11, cx + 2, 25, 'A');
    fillRect(g, cx - 1, 12, cx - 1, 24, 'Y');
    fillRect(g, cx + 1, 12, cx + 1, 24, 'M');
    fillRect(g, cx - 1, 25, cx + 1, 25, 'G');
  }
  return g;
}

// ---------- 资源：建材（三叠木板 + 捆带） ----------
function material() {
  const g = newGrid();
  const planks = [[4, 20, 27, 25], [5, 14, 26, 19], [6, 8, 25, 13]];
  for (const [x0, y0, x1, y1] of planks) {
    boxRect(g, x0, y0, x1, y1, 'M');
    fillRect(g, x0 + 1, y0 + 1, x1 - 1, y0 + 1, 'G');
    fillRect(g, x0 + 1, y1 - 1, x1 - 1, y1 - 1, 'B');
    for (let x = x0 + 3; x <= x1 - 3; x += 6) setPx(g, x, y0 + 3, 'B');
  }
  for (const sx of [11, 21]) boxRect(g, sx, 7, sx + 3, 26, 'A');
  return g;
}

// ---------- 建筑：住宿 ----------
function housing() {
  const g = newGrid();
  boxRect(g, 18, 4, 20, 9, 'M');
  house(g, { rt: 9, rb: 16, tL: 11, tR: 20, bL: 6, bR: 25, roof: 'A', roofHi: 'Y', roofSh: 'M', wall: 'M', wallHi: 'G', wallSh: 'B' });
  boxRect(g, 9, 19, 15, 25, 'D');
  boxRect(g, 17, 19, 23, 23, 'A');
  thickLine(g, 20, 19, 20, 23, 'K', 1);
  thickLine(g, 17, 21, 23, 21, 'K', 1);
  fillRect(g, 18, 20, 19, 20, 'Y');
  setPx(g, 13, 22, 'Y');
  return g;
}

// ---------- 建筑：酒吧（啤酒杯） ----------
function bar() {
  const g = newGrid();
  for (let y = 12; y <= 22; y++) {
    for (let x = 20; x <= 27; x++) {
      const outer = x === 27 || y === 12 || y === 22;
      const hole = x >= 23 && x <= 24 && y >= 14 && y <= 20;
      if (outer) g[y][x] = 'K';
      else if (!hole) g[y][x] = 'G';
    }
  }
  boxRect(g, 8, 10, 20, 25, 'G');
  fillRect(g, 9, 13, 19, 24, 'A');
  fillRect(g, 10, 14, 11, 23, 'Y');
  fillRect(g, 17, 15, 18, 22, 'M');
  for (const [x, y] of [[14, 17], [15, 20], [12, 18], [18, 19]]) setPx(g, x, y, 'W');
  ellipse(g, 13, 8, 4.5, 3.5, 'W');
  ellipse(g, 18, 9, 3.5, 2.5, 'W');
  ellipse(g, 10, 9, 2, 2, 'W');
  return g;
}

// ---------- 建筑：瞭望塔 ----------
function watchtower() {
  const g = newGrid();
  boxRect(g, 10, 14, 14, 28, 'M');
  boxRect(g, 17, 14, 21, 28, 'M');
  for (let y = 17; y <= 27; y += 3) fillRect(g, 15, y, 16, y, 'G');
  boxRect(g, 8, 11, 23, 15, 'M');
  fillRect(g, 11, 12, 20, 13, 'B');
  gableRoof(g, 4, 11, 12, 19, 7, 24, 'A', 'Y', 'M');
  fillRect(g, 12, 13, 13, 14, 'Y');
  return g;
}

// ---------- 建筑：学校（摊开的书） ----------
function school() {
  const g = newGrid();
  house(g, { rt: 9, rb: 15, tL: 11, tR: 20, bL: 6, bR: 25, roof: 'M', roofHi: 'A', roofSh: 'B', wall: 'M', wallHi: 'G', wallSh: 'B' });
  boxRect(g, 9, 18, 22, 25, 'W');
  fillRect(g, 15, 18, 16, 25, 'K');
  for (const y of [20, 22, 24]) {
    fillRect(g, 10, y, 13, y, 'G');
    fillRect(g, 18, y, 21, y, 'G');
  }
  return g;
}

// ---------- 建筑：医院 ----------
function hospital() {
  const g = newGrid();
  // 与警局同一套墙体：去掉屋顶后保留下方墙体，并补高到「屋顶 + 墙体」的总高度
  // 警局：屋顶 y=9..15 + 墙体 y=16..26（总高 18）；无屋顶楼体同样 18×18，按画布中心放 y=7..24
  for (let y = 7; y <= 24; y++) {
    for (let x = 7; x <= 24; x++) {
      const edge = x === 7 || x === 24 || y === 7 || y === 24;
      let c = edge ? 'K' : 'W';
      // 警局式墙体明暗：左侧亮白、右侧与底部灰阴影（左上光源），主体仍为白色
      if (!edge && (x >= 22 || y === 23)) c = 'G';
      g[y][x] = c;
    }
  }
  // 中间的盾牌换成红十字：四臂等长，中心 (15.5,15.5)，上下左右对称
  for (let y = 10; y <= 21; y++) for (let x = 13; x <= 18; x++) g[y][x] = 'R';
  for (let y = 13; y <= 18; y++) for (let x = 10; x <= 21; x++) g[y][x] = 'R';
  return g;
}

// ---------- 建筑：警局（琥珀盾徽） ----------
function police() {
  const g = newGrid();
  house(g, { rt: 9, rb: 15, tL: 11, tR: 20, bL: 6, bR: 25, roof: 'A', roofHi: 'Y', roofSh: 'M', wall: 'M', wallHi: 'G', wallSh: 'B' });
  const spans = [[17, 12, 19], [18, 12, 19], [19, 12, 19], [20, 12, 19], [21, 12, 19], [22, 12, 19], [23, 13, 18], [24, 13, 18], [25, 14, 17], [26, 15, 16]];
  for (const [y, l, r] of spans) {
    for (let x = l; x <= r; x++) setPx(g, x, y, (y === 17 || x === l || x === r) ? 'K' : 'A');
  }
  fillRect(g, 15, 19, 16, 20, 'W');
  return g;
}

// ---------- 建筑：研究所（烧瓶） ----------
function lab() {
  const g = newGrid();
  house(g, { rt: 9, rb: 15, tL: 11, tR: 20, bL: 6, bR: 25, roof: 'M', roofHi: 'A', roofSh: 'B', wall: 'M', wallHi: 'G', wallSh: 'B' });
  const spans = [[18, 14, 17], [19, 14, 17], [20, 13, 18], [21, 12, 19], [22, 12, 19], [23, 11, 20], [24, 11, 20], [25, 11, 20]];
  for (const [y, l, r] of spans) {
    for (let x = l; x <= r; x++) {
      let c = 'T';
      if (x === l || x === r) c = 'K';
      if (y === 18) c = (x === l || x === r) ? 'K' : 'W';
      if (y === 25) c = 'K';
      setPx(g, x, y, c);
    }
  }
  for (const [x, y] of [[14, 22], [15, 24], [17, 23]]) if (g[y][x] === 'T') g[y][x] = 'W';
  return g;
}

// ---------- 建筑：工作间（齿轮） ----------
function workshop() {
  const g = newGrid();
  house(g, { rt: 8, rb: 14, tL: 12, tR: 21, bL: 5, bR: 26, roof: 'A', roofHi: 'Y', roofSh: 'M', wall: 'M', wallHi: 'G', wallSh: 'B', wb: 26 });
  gear(g, 15.5, 20.5, 4.2);
  return g;
}

// ---------- 地形：池塘 ----------
function pond() {
  const g = newGrid();
  ellipse(g, 16, 19, 13, 9, 'M');
  ellipseFill(g, 16, 19, 11, 7, 'S');
  ellipseFill(g, 15, 18.5, 8, 4.5, 'T');
  fillRect(g, 9, 16, 12, 16, 'W');
  if (g[22]) fillRect(g, 18, 22, 22, 22, 'T');
  fillRect(g, 20, 15, 22, 15, 'S');
  for (const [x, top] of [[7, 8], [9, 6], [24, 7], [26, 9]]) {
    fillRect(g, x, top, x, 14, 'V');
    fillRect(g, x, top, x, top + 2, 'N');
    setPx(g, x, top - 1, 'K');
  }
  return g;
}

// ---------- 地形：树林 ----------
function forest() {
  const g = newGrid();
  pineTier(g, 23, 9, 13, 3);
  pineTier(g, 23, 12, 18, 5);
  pineTier(g, 23, 17, 24, 7);
  boxRect(g, 22, 24, 24, 28, 'M');
  pineTier(g, 10, 4, 9, 4);
  pineTier(g, 10, 8, 15, 6);
  pineTier(g, 10, 14, 22, 8);
  boxRect(g, 9, 22, 11, 28, 'M');
  ellipse(g, 17, 26, 3.5, 2.5, 'V');
  return g;
}

// ---------- 地形：河流 ----------
function river() {
  const g = newGrid();
  for (let x = 2; x <= 29; x++) {
    const top = 10 + Math.round(1.6 * Math.sin(x * 0.42));
    const bot = 21 + Math.round(1.6 * Math.sin(x * 0.42 + 1.1));
    for (let y = top; y <= bot; y++) {
      let c = 'T';
      if (y === top || y === bot) c = 'K';
      else if (y <= top + 1 || y >= bot - 1) c = 'M';
      else if (y <= top + 2 || y >= bot - 2) c = 'S';
      setPx(g, x, y, c);
    }
    if (x === 2 || x === 29) for (let y = top; y <= bot; y++) setPx(g, x, y, 'K');
  }
  for (const [x, y] of [[8, 16], [15, 14], [20, 18], [24, 15], [12, 19]]) {
    if (g[y] && (g[y][x] === 'T' || g[y][x] === 'S')) g[y][x] = 'W';
  }
  for (const x of [10, 11, 12, 13]) if (g[18][x] === 'T') g[18][x] = 'W';
  return g;
}

// ---------- 地形：超市（购物车） ----------
function supermarket() {
  const g = newGrid();
  for (let y = 10; y <= 19; y++) {
    const t = (y - 10) / 9;
    const l = Math.round(6 + 2 * t), r = Math.round(22 - 2 * t);
    for (let x = l; x <= r; x++) {
      let c = 'G';
      if (y === 10 || y === 19 || x === l || x === r) c = 'K';
      else if (y === 11) c = 'W';
      else if (x >= r - 2) c = 'B';
      setPx(g, x, y, c);
    }
  }
  for (const x of [11, 15, 19]) for (let y = 12; y <= 18; y++) if (g[y][x] === 'G' || g[y][x] === 'B') g[y][x] = 'K';
  for (const y of [14, 16]) for (let x = 8; x <= 21; x++) if (g[y][x] === 'G' || g[y][x] === 'B') g[y][x] = 'K';
  thickLine(g, 22, 10, 26, 6, 'K', 3);
  thickLine(g, 23, 10, 26, 7, 'M', 1);
  fillRect(g, 9, 19, 9, 23, 'G');
  fillRect(g, 19, 19, 19, 23, 'G');
  ellipse(g, 9, 25, 2.5, 2.5, 'G');
  ellipse(g, 19, 25, 2.5, 2.5, 'G');
  return g;
}

// ---------- 建筑：市政厅（山墙 + 柱廊） ----------
function cityhall() {
  const g = newGrid();
  for (let y = 4; y <= 13; y++) {
    const w = Math.round(11 * (y - 4) / 9);
    for (let x = 16 - w; x <= 16 + w; x++) {
      let c = 'A';
      if (y === 4 || y === 13 || x === 16 - w || x === 16 + w) c = 'K';
      else if (x < 16 - w / 2) c = 'Y';
      else if (x > 16 + w / 2) c = 'M';
      setPx(g, x, y, c);
    }
  }
  boxRect(g, 4, 14, 27, 16, 'A');
  fillRect(g, 5, 15, 12, 15, 'Y');
  fillRect(g, 5, 17, 27, 26, 'B');
  for (const cx of [5, 11, 17, 23]) {
    boxRect(g, cx, 17, cx + 4, 26, 'G');
    for (let y = 18; y <= 25; y++) {
      setPx(g, cx + 1, y, 'W');
      setPx(g, cx + 3, y, 'B');
    }
  }
  fillRect(g, 4, 27, 27, 27, 'K');
  fillRect(g, 5, 28, 26, 28, 'G');
  fillRect(g, 2, 29, 29, 29, 'K');
  ellipse(g, 16, 9, 2, 2, 'A');
  return g;
}

// ---------- 建筑：前哨站（小屋 + 旗） ----------
function outpost() {
  const g = newGrid();
  boxRect(g, 24, 4, 26, 27, 'G');
  boxRect(g, 18, 5, 23, 11, 'A');
  fillRect(g, 19, 6, 22, 6, 'Y');
  fillRect(g, 19, 10, 21, 10, 'M');
  house(g, { rt: 16, rb: 21, tL: 12, tR: 17, bL: 8, bR: 21, roof: 'M', roofHi: 'A', roofSh: 'B', wall: 'M', wallHi: 'G', wallSh: 'B', wl: 9, wr: 20, wb: 27 });
  boxRect(g, 14, 23, 17, 27, 'D');
  return g;
}

// ---------- 建筑：撤离点（直升机） ----------
function evac() {
  const g = newGrid();
  boxRect(g, 21, 16, 29, 19, 'M');
  boxRect(g, 28, 11, 30, 22, 'G');
  ellipse(g, 15, 18, 7, 5, 'S');
  boxRect(g, 9, 15, 13, 18, 'T');
  fillRect(g, 11, 21, 19, 21, 'B');
  boxRect(g, 15, 10, 17, 13, 'M');
  fillRect(g, 6, 9, 26, 9, 'K');
  fillRect(g, 7, 10, 25, 10, 'G');
  fillRect(g, 11, 23, 11, 25, 'G');
  fillRect(g, 19, 23, 19, 25, 'G');
  boxRect(g, 8, 25, 23, 27, 'G');
  return g;
}

// ---------- 建筑：警局总部（大盾 + 金星） ----------
function police_hq() {
  const g = newGrid();
  const spans = [
    [5, 6, 25], [6, 6, 25], [7, 6, 25], [8, 6, 25], [9, 6, 25], [10, 6, 25], [11, 6, 25], [12, 6, 25],
    [13, 7, 24], [14, 7, 24], [15, 8, 23], [16, 8, 23], [17, 9, 22], [18, 9, 22], [19, 10, 21],
    [20, 10, 21], [21, 11, 20], [22, 11, 20], [23, 12, 19], [24, 12, 19], [25, 13, 18], [26, 14, 17], [27, 15, 16],
  ];
  for (const [y, l, r] of spans) {
    for (let x = l; x <= r; x++) {
      let c = 'M';
      if (x === l || x === r) c = 'K';
      else if (x <= l + 2) c = 'G';
      else if (x >= r - 2) c = 'B';
      setPx(g, x, y, c);
    }
  }
  fillRect(g, 6, 5, 25, 5, 'K');
  const star = [
    '....Y....', '...YYY...', '...YYY...', 'YYYYYYYYY', '.YYYYYYY.',
    '..YYYYY..', '..YYYYY..', '.YY.Y.YY.', 'YY.....YY',
  ];
  stamp(g, star, 11, 12);
  return g;
}

// ---------- 地形：废墟（断墙残垣，不可探索、搜刮建材） ----------
function ruins() {
  const g = newGrid();
  const tops = [13, 12, 12, 11, 11, 10, 10, 9, 9, 12, 16, 15, 12, 11, 11, 10, 10, 13, 17, 16, 13, 12];
  for (let i = 0; i < tops.length; i++) {
    const x = 5 + i, top = tops[i];
    for (let y = top; y <= 27; y++) {
      let c = 'M';
      if (y === top || y === 27 || x === 5 || x === 26) c = 'K';
      else if (x <= 7) c = 'G';
      else if (x >= 24) c = 'B';
      setPx(g, x, y, c);
    }
  }
  for (const y of [17, 21, 25]) for (let x = 6; x <= 25; x++) if (g[y][x] === 'M') g[y][x] = 'B';
  for (const [y, start] of [[18, 8], [22, 7], [26, 9]]) {
    for (let x = start; x <= 25; x += 4) if (g[y][x] === 'M') g[y][x] = 'B';
  }
  return g;
}

// ---------- 地形：荒地（荒无一物的空地块，可建造其他） ----------
function wasteland() {
  const g = newGrid();
  const top = 8, bot = 26;
  const L = (y) => Math.round(8 - 3 * (y - top) / (bot - top));
  const R = (y) => Math.round(23 + 3 * (y - top) / (bot - top));
  // 裸土空地块：只有土色，没有墙、没有残骸
  for (let y = top; y <= bot; y++) {
    for (let x = L(y); x <= R(y); x++) {
      let c = 'M';
      if (y === top || y === bot || x === L(y) || x === R(y)) c = 'K';
      else if (y === top + 1) c = 'G';
      else if (x >= R(y) - 2) c = 'B';
      else if (y >= bot - 1) c = 'B';
      setPx(g, x, y, c);
    }
  }
  // 内圈琥珀虚线：标记「可建造的空地」
  const it = top + 4, ib = bot - 3;
  for (let y = it; y <= ib; y++) {
    const l = L(it) + 3 + Math.round(2 * (y - it) / (ib - it));
    const r = R(it) - 3 - Math.round(2 * (y - it) / (ib - it));
    if ((y - it) % 2 === 0) { setPx(g, l, y, 'A'); setPx(g, r, y, 'A'); }
    if (y === it || y === ib) {
      for (let x = l + 2; x <= r - 2; x += 2) setPx(g, x, y, 'A');
    }
  }
  // 零星土粒
  for (const [x, y] of [[13, 14], [20, 15], [14, 20], [18, 21]]) {
    if (g[y] && g[y][x] === 'M') setPx(g, x, y, 'G');
  }
  return g;
}

// ---------- 敌人：快速（闪电） ----------
function enemy_fast() {
  const g = newGrid();
  const spans = [
    [3, 13, 19], [4, 12, 18], [5, 12, 18], [6, 11, 17], [7, 11, 17], [8, 10, 16], [9, 10, 16],
    [10, 9, 15], [11, 9, 15], [12, 9, 15], [13, 9, 15], [14, 9, 23], [15, 9, 23],
    [16, 16, 22], [17, 16, 22], [18, 15, 21], [19, 15, 21], [20, 14, 20], [21, 14, 20],
    [22, 13, 19], [23, 13, 19], [24, 12, 18], [25, 12, 18], [26, 11, 17], [27, 10, 16], [28, 10, 16],
  ];
  for (const [y, l, r] of spans) {
    for (let x = l; x <= r; x++) {
      let c = 'N';
      if (y === 3 || y === 28 || x === l || x === r) c = 'K';
      else if (x >= r - 1) c = 'V';
      else if (x === l + 1) c = 'Y';
      setPx(g, x, y, c);
    }
  }
  return g;
}

// ---------- 敌人：坦克（红盾 + 铆钉） ----------
function enemy_tank() {
  const g = newGrid();
  const spans = [
    [4, 12, 19], [5, 10, 21], [6, 8, 23], [7, 7, 24], [8, 6, 25], [9, 6, 25],
    [10, 6, 25], [11, 6, 25], [12, 6, 25], [13, 6, 25], [14, 6, 25], [15, 6, 25],
    [16, 7, 24], [17, 7, 24], [18, 8, 23], [19, 8, 23], [20, 9, 22], [21, 9, 22],
    [22, 10, 21], [23, 11, 20], [24, 11, 20], [25, 12, 19], [26, 13, 18], [27, 14, 17],
  ];
  for (const [y, l, r] of spans) {
    for (let x = l; x <= r; x++) {
      let c = 'R';
      if (x === l || x === r) c = 'K';
      else if (x <= l + 2) c = 'N';
      else if (x >= r - 2) c = 'V';
      setPx(g, x, y, c);
    }
  }
  fillRect(g, 12, 4, 19, 4, 'K');
  for (const [x, y] of [[9, 9], [22, 9], [9, 14], [22, 14], [11, 20], [20, 20]]) if (g[y][x] === 'R') setPx(g, x, y, 'Y');
  return g;
}

// ---------- 敌人：聚群（三颗僵尸头） ----------
function enemy_summon() {
  const g = newGrid();
  ellipse(g, 10, 12, 5, 4.5, 'V');
  ellipse(g, 22, 12, 5, 4.5, 'V');
  ellipse(g, 16, 20, 7, 6.5, 'V');
  for (const [x, y] of [[8, 11], [12, 11], [20, 11], [24, 11], [13, 18], [19, 18]]) {
    if (g[y] && g[y][x] === 'V') fillRect(g, x, y, x + 1, y + 1, 'R');
  }
  fillRect(g, 14, 24, 18, 24, 'K');
  return g;
}

// ---------- 商人（钱袋 + 金币） ----------
function merchant() {
  const g = newGrid();
  ellipse(g, 15, 8, 5, 3, 'G');
  boxRect(g, 10, 9, 21, 12, 'A');
  ellipse(g, 15, 19, 10, 8, 'M');
  for (let y = 12; y <= 26; y++) {
    for (let x = 6; x <= 24; x++) {
      if (g[y][x] === 'M') {
        if (x >= 20) g[y][x] = 'B';
        else if (x <= 8) g[y][x] = 'G';
      }
    }
  }
  ellipse(g, 15, 20, 4, 4, 'Y');
  ellipse(g, 15, 20, 2, 2, 'A');
  ellipse(g, 25, 26, 3, 2, 'Y');
  ellipse(g, 7, 27, 2.5, 2, 'Y');
  return g;
}

// ---------- 校验 ----------
function validate(name, rows) {
  if (rows.length !== H) throw new Error(`${name}: 需要 ${H} 行，实际 ${rows.length}`);
  for (let y = 0; y < H; y++) {
    if (rows[y].length !== W) throw new Error(`${name}: 第 ${y} 行长度 ${rows[y].length}，应为 ${W}`);
    for (const ch of rows[y]) {
      if (!(ch in PALETTE)) throw new Error(`${name}: 未知颜色字符 '${ch}'`);
    }
  }
}

// ---------- PNG 编码（RGBA，无外部依赖） ----------
function crc32(buf) {
  let crc = 0xffffffff;
  for (const b of buf) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}
function encodePng(rows) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 4 + 1)] = 0;
    for (let x = 0; x < W; x++) {
      const hex = PALETTE[rows[y][x]];
      const off = y * (W * 4 + 1) + 1 + x * 4;
      if (!hex) {
        raw[off] = raw[off + 1] = raw[off + 2] = raw[off + 3] = 0;
      } else {
        raw[off] = parseInt(hex.slice(1, 3), 16);
        raw[off + 1] = parseInt(hex.slice(3, 5), 16);
        raw[off + 2] = parseInt(hex.slice(5, 7), 16);
        raw[off + 3] = 255;
      }
    }
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- 图标清单 ----------
const ICONS = [
  { key: 'farm', name: '农田', file: 'farm.png', role: '建筑 / 地形', alt: '农田：梯形田块、垄沟与绿色秧苗', build: farm },
  { key: 'warehouse', name: '仓库', file: 'warehouse.png', role: '建筑', alt: '仓库：金色坡屋顶木屋与卷帘大门', build: warehouse },
  { key: 'housing', name: '住宿', file: 'housing.png', role: '建筑', alt: '住宿：蓝灰屋顶小屋，亮着琥珀窗灯，带烟囱', build: housing },
  { key: 'bar', name: '酒吧', file: 'bar.png', role: '建筑', alt: '酒吧：带泡沫的琥珀色啤酒，玻璃杯带把手', build: bar },
  { key: 'watchtower', name: '瞭望塔', file: 'watchtower.png', role: '建筑', alt: '瞭望塔：木高塔、平台灯与梯档', build: watchtower },
  { key: 'school', name: '学校', file: 'school.png', role: '建筑', alt: '学校：蓝灰屋顶教室，正面摊开的白色书本', build: school },
  { key: 'hospital', name: '医院', file: 'hospital.png', role: '建筑', alt: '医院：警局式白色墙体的无屋顶楼体（高度与有屋顶时一致），居中对称的红色十字', build: hospital },
  { key: 'police', name: '警局', file: 'police.png', role: '建筑', alt: '警局：蓝灰屋顶建筑，正面琥珀色盾徽', build: police },
  { key: 'lab', name: '研究所', file: 'lab.png', role: '建筑', alt: '研究所：蓝灰屋顶建筑，正面铁青烧瓶', build: lab },
  { key: 'workshop', name: '工作间', file: 'workshop.png', role: '建筑', alt: '工作间：蓝灰屋顶建筑，正面琥珀齿轮', build: workshop },
  { key: 'pond', name: '池塘', file: 'pond.png', role: '地形', alt: '池塘：泥岸围着青色池水，上方几株芦苇', build: pond },
  { key: 'forest', name: '树林', file: 'forest.png', role: '地形', alt: '树林：两棵高低针叶树与一丛灌木', build: forest },
  { key: 'river', name: '河流', file: 'river.png', role: '地形', alt: '河流：波状青色水带，两侧泥岸', build: river },
  { key: 'supermarket', name: '超市', file: 'supermarket.png', role: '建筑', alt: '超市：灰色购物车，网格车篮与两只车轮', build: supermarket },
  { key: 'cityhall', name: '市政厅', file: 'cityhall.png', role: '建筑', alt: '市政厅：三角山墙、四根柱子与台阶', build: cityhall },
  { key: 'outpost', name: '前哨站', file: 'outpost.png', role: '建筑', alt: '前哨站：小屋旁立着旗杆与琥珀旗', build: outpost },
  { key: 'evac', name: '撤离点', file: 'evac.png', role: '建筑', alt: '撤离点：带主旋翼、尾桨与起落架的直升机', build: evac },
  { key: 'police_hq', name: '警局总部', file: 'police_hq.png', role: '建筑', alt: '警局总部：铁灰大盾，中间一颗金色五角星', build: police_hq },
  { key: 'ruins', name: '废墟', file: 'ruins.png', role: '地形', alt: '废墟：断墙残垣，墙头参差，砖缝裸露（不可探索，搜刮建材）', build: ruins },
  { key: 'wasteland', name: '荒地', file: 'wasteland.png', role: '地形', alt: '荒地：荒无一物的裸土空地块，内圈琥珀虚线标记可建造', build: wasteland },
  { key: 'damaged', name: '破损徽标', file: 'damaged.png', role: '状态 / 地图角标', alt: '破损徽标：红色盾面、白色裂缝、右上缺口', build: damaged },
  { key: 'lootable', name: '可搜刮', file: 'lootable.png', role: '状态', alt: '可搜刮：青色镜片的放大镜，右上金色闪光', build: lootable },
  { key: 'emptied', name: '已搜空', file: 'emptied.png', role: '状态', alt: '已搜空：掀开盖子的木箱，箱内空空', build: emptied },
  { key: 'scouted', name: '已侦察', file: 'scouted.png', role: '状态', alt: '已侦察：睁开的白色眼睛，右下绿色对勾', build: scouted },
  { key: 'unscouted', name: '未侦察', file: 'unscouted.png', role: '状态', alt: '未侦察：灰色眼睛，被黑色斜杠划过', build: unscouted },
  { key: 'food', name: '食物', file: 'food.png', role: '资源', alt: '食物：木制黄色碗盛着白米饭', build: food },
  { key: 'medical', name: '医疗（药品）', file: 'medical.png', role: '资源', alt: '医疗：蓝灰急救箱、白底衬红色十字、琥珀提手', build: medical },
  { key: 'ammo', name: '子弹', file: 'ammo.png', role: '资源', alt: '子弹：三发竖立的黄铜子弹', build: ammo },
  { key: 'material', name: '建材', file: 'material.png', role: '资源', alt: '建材：三叠木板，用两道琥珀捆带扎住', build: material },
  { key: 'enemy_fast', name: '敌人 · 快速', file: 'enemy_fast.png', role: '敌人 / 攻城', alt: '敌人快速型：僵尸绿闪电，金色高光与暗绿侧面', build: enemy_fast },
  { key: 'enemy_tank', name: '敌人 · 坦克', file: 'enemy_tank.png', role: '敌人 / 攻城', alt: '敌人坦克型：红色重盾，僵尸绿高光与暗部，金色铆钉', build: enemy_tank },
  { key: 'enemy_summon', name: '敌人 · 聚群', file: 'enemy_summon.png', role: '敌人 / 攻城', alt: '敌人聚群型：三颗前后叠放的暗绿僵尸头，红色眼睛', build: enemy_summon },
  { key: 'merchant', name: '商人', file: 'merchant.png', role: '商人 / 角色', alt: '商人：系口钱袋，袋面一枚金币，旁散落两枚', build: merchant },
];

// ---------- 写 PNG ----------
const usedChars = new Set();
for (const it of ICONS) {
  const rows = it.build();
  validate(it.key, rows);
  for (const row of rows) for (const ch of row) if (ch !== '.') usedChars.add(ch);
  fs.writeFileSync(path.join(HERE, it.file), encodePng(rows));
  console.log(`wrote ${it.file} (32x32)`);
}

// 调色板越界检查
for (const ch of usedChars) {
  if (!PALETTE[ch]) throw new Error(`使用了调色板外的颜色: ${ch}`);
}
console.log(`调色板检查: 用了 ${usedChars.size} 色 (${[...usedChars].sort().join(' ')})`);

// ---------- 预览页 ----------
const iconAltAttr = (it, suffix = '') =>
  `${it.alt}${suffix}`.replace(/"/g, '&quot;');

const cards = ICONS.map((it) => `
  <div class="card">
    <div class="cardHead"><b>${it.name}</b><span class="role">${it.role}</span></div>
    <div class="sizes">
      <figure><img class="pix" src="${it.file}" width="32" height="32" alt="${iconAltAttr(it)}"><figcaption>1× · 32px</figcaption></figure>
      <figure><img class="pix" src="${it.file}" width="64" height="64" alt="${iconAltAttr(it)}"><figcaption>2× · 64px</figcaption></figure>
      <figure><img class="pix" src="${it.file}" width="128" height="128" alt="${iconAltAttr(it)}"><figcaption>4× · 128px</figcaption></figure>
      <figure class="light"><img class="pix gray" src="${it.file}" width="64" height="64" alt="${iconAltAttr(it, '（灰阶）')}"><figcaption>灰阶</figcaption></figure>
      <figure class="light"><img class="pix sil" src="${it.file}" width="64" height="64" alt="${iconAltAttr(it, '（剪影）')}"><figcaption>剪影</figcaption></figure>
    </div>
  </div>`).join('');

const allGrid = ICONS.map((it) => `
  <div class="allItem"><img class="pix" src="${it.file}" width="32" height="32" alt="${iconAltAttr(it)}"><span>${it.name}</span></div>`).join('');

const stateStrip = ['damaged', 'lootable', 'emptied', 'scouted', 'unscouted'].map((k) => {
  const it = ICONS.find((i) => i.key === k);
  const label = { damaged: '破损（角标）', lootable: '可搜刮', emptied: '已搜空', scouted: '已侦察', unscouted: '未侦察' }[k];
  return `<div class="allItem"><img class="pix" src="${it.file}" width="32" height="32" alt="${iconAltAttr(it)}"><span>${label}</span></div>`;
}).join('');

const palBlocks = PALETTE_ROLES.map(([k, role, group]) =>
  `<div class="sw"><span class="chip" style="background:${PALETTE[k]}"></span><code>${PALETTE[k]}</code><b>${role}</b><i>${group}</i></div>`
).join('');

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>v1.5.1 美术样板 · 旧城余烬</title>
<style>
  :root{
    --bg:#131518; --panel:#1c1f24; --panel2:#23262c; --border:#34352e;
    --text:#e6e2d8; --muted:#9a9486; --accent:#d9a441; --accent2:#e8c07a;
    --teal:#5aa9a3; --good:#7fae5c; --bad:#c0504d;
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--text);font:13px/1.55 "Microsoft YaHei",system-ui,sans-serif;padding:16px 24px 30px}
  h1{font-size:18px;margin:0 0 2px}
  h2{font-size:13px;margin:18px 0 6px;color:var(--accent2);letter-spacing:.3px}
  .sub{color:var(--muted);font-size:11px;margin:0 0 8px}
  .pix{image-rendering:pixelated;image-rendering:crisp-edges;display:block}
  .all{display:flex;flex-wrap:wrap;gap:8px}
  .allItem{width:80px;display:flex;flex-direction:column;align-items:center;gap:2px;background:var(--panel);border:1px solid var(--border);border-radius:3px;padding:5px 3px 4px}
  .allItem img{background:var(--panel2);border:1px solid var(--border);border-radius:2px}
  .allItem span{font-size:9px;color:var(--muted);line-height:1.2;text-align:center}
  .cards{display:flex;gap:10px;flex-wrap:wrap}
  .card{flex:1 1 240px;min-width:240px;background:var(--panel);border:1px solid var(--border);border-radius:4px;padding:8px 10px 10px}
  .cardHead{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:4px}
  .cardHead b{font-size:13px}
  .role{font-size:10px;color:var(--muted)}
  .sizes{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end}
  figure{margin:0;text-align:center}
  figure img{background:var(--panel2);border:1px solid var(--border);border-radius:2px;margin:0 auto}
  figcaption{font-size:9px;color:var(--muted);margin-top:2px;line-height:1.2}
  .light{background:#d8d3c6;padding:2px;border-radius:3px}
  .light img{background:transparent;border:0}
  .gray{filter:grayscale(1)}
  .sil{filter:brightness(0)}
  .map{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start}
  .cell{position:relative;width:104px;padding:6px 4px 4px;background:#242e22;border:1px solid #4a5f3f;border-radius:2px;display:flex;flex-direction:column;align-items:center;gap:2px;font-size:10px}
  .cell .name{font-size:11px;line-height:1.2}
  .cell .meta{font-size:9px;color:#93a485;line-height:1.2}
  .cell.damaged{background:#2b2422;border:1px dashed #c0504d;filter:saturate(.55)}
  .cell.damaged .meta{color:#e0a09d}
  .cell .badge{position:absolute;top:2px;right:2px;line-height:0}
  .cell .badge img{width:32px;height:32px;image-rendering:pixelated}
  .cell .ico{line-height:0}
  .pal{display:flex;flex-wrap:wrap;gap:6px}
  .sw{display:flex;align-items:center;gap:6px;background:var(--panel);border:1px solid var(--border);border-radius:3px;padding:3px 7px;font-size:10px}
  .chip{width:14px;height:14px;border-radius:2px;border:1px solid #555}
  .sw code{font-size:10px;color:var(--muted)}
  .sw b{font-weight:normal}
  .sw i{color:var(--muted);font-style:normal;font-size:9px}
  .note{margin-top:14px;font-size:11px;color:var(--muted);border-top:1px solid var(--border);padding-top:8px}
  .note b{color:var(--text);font-weight:normal}
</style>
</head>
<body>
  <h1>重建僵尸大陆 · v1.5.1 核心图标集（${ICONS.length} 个）</h1>
  <p class="sub">风格「旧城余烬（Faded Ruin Town Pixel）」· 2D 顶视/正投影像素 · 32×32 母版 · 15 色 · 1px 深描边 · 左上光源 · 3/4 俯视 · 自绘、未接入游戏</p>

  <h2>核心图标一览（${ICONS.length} 个 · 1× 实际大小）</h2>
  <div class="all">${allGrid}</div>

  <h2>逐个查看（1× / 2× / 4× / 灰阶 / 剪影）</h2>
  <div class="cards">${cards}</div>

  <h2>地图格示意 · 完整 vs 破损（模拟，不是游戏实机）</h2>
  <p class="sub">格宽/底色取 v1.5.0 的 .cell 样式近似；破损＝红徽标角标（32px 母版）+ meta 文字 + 虚线边框 + 去饱和。</p>
  <div class="map">
    <div class="cell">
      <span class="ico"><img class="pix" src="warehouse.png" width="32" height="32" alt="完整仓库（模拟地图格）"></span>
      <span class="name">仓库</span><span class="meta">可操作</span>
    </div>
    <div class="cell damaged">
      <span class="badge"><img class="pix" src="damaged.png" width="32" height="32" alt="破损徽标（模拟地图格）"></span>
      <span class="ico"><img class="pix" src="warehouse.png" width="32" height="32" alt="破损仓库（模拟地图格）"></span>
      <span class="name">仓库</span><span class="meta">破损 · 需翻新</span>
    </div>
    <div class="cell">
      <span class="ico"><img class="pix" src="farm.png" width="32" height="32" alt="农田（模拟地图格）"></span>
      <span class="name">农田</span><span class="meta">可操作</span>
    </div>
  </div>

  <h2>状态与标记（形状 + 颜色 + 文字，完整态不加标记）</h2>
  <div class="all">${stateStrip}</div>

  <h2>调色板（15 色，无纯白 / 纯黑）</h2>
  <div class="pal">${palBlocks}</div>

  <p class="note"><b>说明：</b>${ICONS.length} 张图均为自绘（无外部素材，未用 PixelSRPG-Forge）；32px 为母版，按 1× / 2× / 4× 整数倍展示；未做 16/24 小图标母版（按规范需另画，本批未出）。游戏文件与数值一律未改；参考库未进入本目录。灰阶 / 剪影只用于核对形状，最终观感仍需人工看。<br><b>废墟 / 荒地：</b>废墟＝断墙残垣（不可探索、搜刮建材）；荒地＝荒无一物的空地块，内圈琥珀虚线标记可建造其他。规则未改，只拆图标。</p>
</body>
</html>
`;

fs.writeFileSync(path.join(HERE, '预览.html'), html, 'utf8');
console.log('wrote 预览.html');

// 终端 ASCII 视图：当前模型看不了图片时，用它核对像素构成
if (process.argv.includes('--ascii')) {
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice(7).split(',') : null;
  for (const it of ICONS) {
    if (only && !only.includes(it.key)) continue;
    const rows = it.build();
    console.log(`\n== ${it.name} (${it.key}) ==`);
    rows.forEach((row, y) => console.log(String(y).padStart(2, '0') + ' ' + row.join('')));
  }
}
console.log('done');
