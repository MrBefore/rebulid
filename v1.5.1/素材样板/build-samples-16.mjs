#!/usr/bin/env node
// v1.5.1 16×16 小母版生成器（33 张，单独画，不由 32 缩放）
// 规格见 ../美术贴图规范.md §11：旧城余烬 / 15 色 / 16×16 / 1px 深色描边 / 左上光源 / 3/4 俯视
// 用法: node build-samples-16.mjs [--ascii] [--only=key,key]

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '16');
const W = 16, H = 16;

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

// ---------- 通用绘制小工具 ----------
const newGrid = () => Array.from({ length: H }, () => Array(W).fill('.'));
const rowsToGrid = (rows) => {
  if (rows.length !== H) throw new Error(`rowsToGrid: 需要 ${H} 行，实际 ${rows.length}`);
  return rows.map((row, y) => {
    if (row.length !== W) throw new Error(`rowsToGrid: 第 ${y} 行长度 ${row.length}，应为 ${W}: ${row}`);
    return row.split('');
  });
};
const px = (g, x, y, c) => { if (x >= 0 && x < W && y >= 0 && y < H) g[y][x] = c; };
const fillRect = (g, x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) px(g, x, y, c); };
const box = (g, x0, y0, x1, y1, fill, edge = 'K') => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++)
    px(g, x, y, (x === x0 || x === x1 || y === y0 || y === y1) ? edge : fill);
};
const line = (g, x0, y0, x1, y1, c, th = 1) => {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let t = 0; t <= n; t++) {
    const x = Math.round(x0 + (x1 - x0) * t / n);
    const y = Math.round(y0 + (y1 - y0) * t / n);
    for (let dy = 0; dy < th; dy++) for (let dx = 0; dx < th; dx++) px(g, x + dx, y + dy, c);
  }
};
const ellipse = (g, cx, cy, rx, ry, fill, edge = 'K') => {
  const inside = (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  for (let y = Math.ceil(cy - ry); y <= Math.floor(cy + ry); y++) {
    for (let x = Math.ceil(cx - rx); x <= Math.floor(cx + rx); x++) {
      if (!inside(x, y)) continue;
      const border = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
      px(g, x, y, border ? edge : fill);
    }
  }
};
const ellipseFill = (g, cx, cy, rx, ry, fill) => {
  for (let y = Math.ceil(cy - ry); y <= Math.floor(cy + ry); y++) {
    for (let x = Math.ceil(cx - rx); x <= Math.floor(cx + rx); x++) {
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) px(g, x, y, fill);
    }
  }
};
const stamp = (g, rows, x0, y0) => {
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      const ch = row[dx];
      if (ch !== '.') px(g, x0 + dx, y0 + dy, ch);
    }
  });
};

// 3/4 俯视小屋顶（梯形坡屋顶）+ 墙体
function roof16(g, { cx, rt, rb, topHalf, botHalf, roof = 'A', hi = 'Y', sh = 'M' }) {
  for (let y = rt; y <= rb; y++) {
    const t = rb === rt ? 0 : (y - rt) / (rb - rt);
    const half = Math.round(topHalf + (botHalf - topHalf) * t);
    for (let x = cx - half; x <= cx + half; x++) {
      let c = roof;
      if (y === rt || y === rb || x === cx - half || x === cx + half) c = 'K';
      else if (y === rt + 1) c = hi;
      else if (x >= cx + half - 1) c = sh;
      px(g, x, y, c);
    }
  }
}
function wall16(g, { x0, x1, y0, y1, wall = 'M', hi = 'G', sh = 'B' }) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let c = wall;
      if (y === y1 || x === x0 || x === x1) c = 'K';
      else if (y === y0) c = 'B';
      else if (x === x0 + 1) c = hi;
      else if (x === x1 - 1) c = sh;
      px(g, x, y, c);
    }
  }
}

// ---------- 状态 / 角标 ----------
function damaged() {
  const g = newGrid();
  stamp(g, [
    '..KKKKKK..',
    '.KRRRRRK..',
    'KRRRRRRRK.',
    'KRRWRRRRRK',
    'KRWRRRRRRK',
    'KRRWRRRRRK',
    'KRRRWRRRRK',
    'KRRRRWRRRK',
    'KRRRRRWRRK',
    '.KRRRRWRRK',
    '.KRRRRRRKK',
    '..KRRRRRK.',
    '...KKKK...',
  ], 3, 2);
  return g;
}

function lootable() {
  return rowsToGrid([
    '................',
    '...KKKKK.....Y..',
    '..KGGGGGK....YYY',
    '.KGTTWTTGK....Y.',
    '.KGTWTWTGK......',
    '.KGTTTTTGK......',
    '.KGTTTTTGK......',
    '..KGTTTGK.......',
    '...KGTGK........',
    '........KMK.....',
    '.........KMK....',
    '..........KMK...',
    '...........KMK..',
    '............KMK.',
    '............KKK.',
    '................',
  ]);
}

function emptied() {
  return rowsToGrid([
    '................',
    '..KKKK..........',
    '.KGGGGK.........',
    '.KMMMMK.........',
    '..KMMK..........',
    '..KKKK..........',
    '.KKKKKKKKKKKKK..',
    '.KDDDDDDDDDDDK..',
    '.KMMMMMMMMMMMK..',
    '.KMYYYYYYYYYMK..',
    '.KMMMMMMMMMMMK..',
    '.KMYYYYYYYYYMK..',
    '.KMMMMMMMMMMMK..',
    '.KKKKKKKKKKKKK..',
    '................',
    '................',
  ]);
}

function scouted() {
  return rowsToGrid([
    '................',
    '................',
    '...KKKKK........',
    '..KWWWWWK.......',
    '.KWTTTTTWK......',
    '.KWTTDTTWK......',
    '.KWTTTTTWK......',
    '..KWWWWWK.......',
    '...KKKKK......N.',
    '.............NN.',
    '............NN..',
    '.........N..NN..',
    '.........NNNN...',
    '..........NN....',
    '................',
    '................',
  ]);
}

function unscouted() {
  return rowsToGrid([
    '................',
    '................',
    '....KKKKK.......',
    '...KGGGGGK...KK.',
    '..KGGSSSGGK.KK..',
    '..KGSSDSSGKKK...',
    '..KGGSSSGGKK....',
    '...KGGGGGKK.....',
    '....KKKKKK......',
    '.......KK.......',
    '......KK........',
    '.....KK.........',
    '....KK..........',
    '...KK...........',
    '..KK............',
    '................',
  ]);
}

// ---------- 资源 ----------
function food() {
  return rowsToGrid([
    '................',
    '................',
    '................',
    '......KKKK......',
    '.....KWWWWK.....',
    '....KWWWWWWK....',
    '...KWWGWWGWWK...',
    '...KYYYYYYYYK...',
    '..KAAAAAAAAAAK..',
    '..KAAYYYYYYAAK..',
    '...KAAYYYYMAK...',
    '....KAAAAMAK....',
    '.....KKKKKK.....',
    '................',
    '................',
    '................',
  ]);
}

function medical() {
  const g = newGrid();
  // 提手（倒 U，琥珀，深描边）
  fillRect(g, 5, 1, 10, 1, 'K');
  px(g, 5, 2, 'K'); px(g, 10, 2, 'K'); fillRect(g, 6, 2, 9, 2, 'A');
  px(g, 5, 3, 'K'); px(g, 10, 3, 'K'); px(g, 6, 3, 'A'); px(g, 9, 3, 'A');
  // 箱体（铁灰蓝，左上高光、右下压暗）
  box(g, 2, 4, 13, 13, 'S');
  fillRect(g, 3, 5, 12, 5, 'G');
  for (let y = 6; y <= 12; y++) { px(g, 3, y, 'G'); px(g, 12, y, 'B'); }
  fillRect(g, 4, 12, 12, 12, 'B');
  // 红十字 + 1px 白底衬（中心 (7.5, 8.5)，上下左右对称）
  const cross = (x, y) => (x >= 7 && x <= 8 && y >= 5 && y <= 12) || (x >= 4 && x <= 11 && y >= 8 && y <= 9);
  for (let y = 5; y <= 12; y++) for (let x = 3; x <= 12; x++) if (cross(x, y)) g[y][x] = 'R';
  for (let y = 5; y <= 12; y++) for (let x = 3; x <= 12; x++) {
    if (cross(x, y)) continue;
    if (cross(x - 1, y) || cross(x + 1, y) || cross(x, y - 1) || cross(x, y + 1)) g[y][x] = 'W';
  }
  return g;
}

function ammo() {
  const g = newGrid();
  for (const x0 of [1, 6, 11]) {
    px(g, x0 + 1, 2, 'K'); px(g, x0 + 2, 2, 'K');
    for (let dx = 0; dx < 4; dx++) px(g, x0 + dx, 3, (dx === 0 || dx === 3) ? 'K' : 'Y');
    for (let y = 4; y <= 12; y++) {
      px(g, x0, y, 'K');
      px(g, x0 + 1, y, 'Y');
      px(g, x0 + 2, y, 'A');
      px(g, x0 + 3, y, 'K');
    }
    fillRect(g, x0, 13, x0 + 3, 13, 'K');
  }
  return g;
}

function material() {
  const g = newGrid();
  const planks = [[1, 10, 14, 13], [2, 6, 13, 9], [3, 2, 12, 5]];
  for (const [x0, y0, x1, y1] of planks) {
    box(g, x0, y0, x1, y1, 'M');
    fillRect(g, x0 + 1, y0 + 1, x1 - 1, y0 + 1, 'G');
    fillRect(g, x0 + 1, y1 - 1, x1 - 1, y1 - 1, 'B');
    for (let x = x0 + 3; x <= x1 - 4; x += 4) px(g, x, y0 + 2, 'B');
  }
  for (const sx of [5, 10]) {
    for (let y = 2; y <= 13; y++) { px(g, sx, y, 'A'); px(g, sx + 1, y, 'A'); }
    px(g, sx, 2, 'Y'); px(g, sx + 1, 2, 'Y');
    px(g, sx, 13, 'M'); px(g, sx + 1, 13, 'M');
  }
  return g;
}

// ---------- 建筑 / 地形 ----------
function housing() {
  const g = newGrid();
  box(g, 10, 1, 12, 3, 'M'); // 烟囱
  roof16(g, { cx: 8, rt: 3, rb: 7, topHalf: 2, botHalf: 6, roof: 'A', hi: 'Y', sh: 'M' });
  wall16(g, { x0: 4, x1: 11, y0: 8, y1: 14, wall: 'M', hi: 'G', sh: 'B' });
  fillRect(g, 5, 10, 6, 11, 'A'); // 窗
  fillRect(g, 7, 10, 8, 13, 'D'); // 门
  return g;
}

function warehouse() {
  const g = newGrid();
  roof16(g, { cx: 8, rt: 2, rb: 6, topHalf: 3, botHalf: 7, roof: 'A', hi: 'Y', sh: 'M' });
  wall16(g, { x0: 3, x1: 12, y0: 7, y1: 14, wall: 'M', hi: 'G', sh: 'B' });
  fillRect(g, 6, 9, 9, 13, 'D'); // 卷帘门
  fillRect(g, 6, 9, 9, 9, 'K');
  fillRect(g, 6, 11, 9, 11, 'B');
  fillRect(g, 6, 13, 9, 13, 'B');
  return g;
}

function farm() {
  const g = newGrid();
  const top = 4, bot = 13;
  const L = (y) => Math.round(5 - 3 * (y - top) / (bot - top));
  const R = (y) => Math.round(10 + 3 * (y - top) / (bot - top));
  for (let y = top; y <= bot; y++) {
    for (let x = L(y); x <= R(y); x++) {
      const edge = y === top || y === bot || x === L(y) || x === R(y);
      let c = 'M';
      if (!edge) { const k = (y - top - 1) % 3; c = k === 0 ? 'G' : k === 1 ? 'M' : 'B'; }
      px(g, x, y, edge ? 'K' : c);
    }
  }
  for (let y = top + 1; y < bot; y++) {
    if ((y - top - 1) % 3 !== 0) continue;
    const l = L(y) + 1, r = R(y) - 1;
    for (const t of [0, 0.5, 1]) {
      const x = Math.round(l + (r - l) * t);
      if (g[y][x] === 'G') px(g, x, y, 'N');
    }
  }
  return g;
}

function bar() {
  const g = newGrid();
  // 杯把（右侧）
  fillRect(g, 11, 7, 14, 7, 'K');
  fillRect(g, 11, 12, 14, 12, 'K');
  fillRect(g, 13, 8, 14, 11, 'K');
  // 杯身
  box(g, 2, 5, 10, 14, 'A');
  fillRect(g, 3, 6, 9, 6, 'G');
  for (let y = 7; y <= 12; y++) {
    px(g, 3, y, 'Y');
    for (let x = 4; x <= 8; x++) px(g, x, y, 'A');
    px(g, 9, y, 'M');
  }
  fillRect(g, 3, 13, 9, 13, 'B');
  // 泡沫
  ellipse(g, 6, 5, 4, 2.5, 'W');
  ellipse(g, 10, 5, 2.5, 1.5, 'W');
  ellipse(g, 3, 6, 2, 1.5, 'W');
  return g;
}

function watchtower() {
  const g = newGrid();
  roof16(g, { cx: 8, rt: 2, rb: 5, topHalf: 1, botHalf: 4, roof: 'A', hi: 'Y', sh: 'M' });
  box(g, 4, 6, 11, 8, 'M'); // 平台
  fillRect(g, 5, 7, 10, 7, 'M');
  px(g, 5, 7, 'Y');
  for (let y = 8; y <= 14; y++) {
    px(g, 4, y, 'K'); px(g, 5, y, 'M');
    px(g, 10, y, 'M'); px(g, 11, y, 'K');
  }
  fillRect(g, 6, 11, 9, 11, 'M'); // 横档
  fillRect(g, 6, 13, 9, 13, 'M'); // 横档
  fillRect(g, 4, 14, 11, 14, 'K'); // 塔基
  return g;
}

function school() {
  const g = newGrid();
  roof16(g, { cx: 8, rt: 3, rb: 7, topHalf: 2, botHalf: 6, roof: 'M', hi: 'A', sh: 'B' });
  wall16(g, { x0: 4, x1: 11, y0: 8, y1: 14, wall: 'M', hi: 'G', sh: 'B' });
  // 摊开的书
  box(g, 5, 9, 10, 13, 'W');
  fillRect(g, 7, 9, 8, 13, 'K');
  px(g, 6, 11, 'G'); px(g, 9, 11, 'G');
  return g;
}

function hospital() {
  const g = newGrid();
  // 无屋顶、警局式白色墙体；楼体 10×10（y=3..12），与警局屋顶+墙体总高一致
  for (let y = 3; y <= 12; y++) for (let x = 3; x <= 12; x++) {
    const edge = x === 3 || x === 12 || y === 3 || y === 12;
    let c = 'W';
    if (!edge && (x >= 11 || y === 11)) c = 'G';
    px(g, x, y, edge ? 'K' : c);
  }
  // 居中且上下左右对称的红十字（中心 (7.5, 7.5)）
  fillRect(g, 7, 5, 8, 10, 'R');
  fillRect(g, 5, 7, 10, 8, 'R');
  return g;
}

function police() {
  const g = newGrid();
  roof16(g, { cx: 8, rt: 3, rb: 6, topHalf: 2, botHalf: 5, roof: 'A', hi: 'Y', sh: 'M' });
  wall16(g, { x0: 4, x1: 11, y0: 7, y1: 12, wall: 'M', hi: 'G', sh: 'B' });
  // 盾徽
  fillRect(g, 6, 8, 10, 8, 'K');
  for (const y of [9, 10]) {
    px(g, 6, y, 'K'); px(g, 7, y, 'A'); px(g, 8, y, 'A'); px(g, 9, y, 'A'); px(g, 10, y, 'K');
  }
  px(g, 8, 9, 'W'); // 白色小星
  px(g, 7, 11, 'K'); px(g, 8, 11, 'A'); px(g, 9, 11, 'K');
  return g;
}

function lab() {
  const g = newGrid();
  roof16(g, { cx: 8, rt: 2, rb: 6, topHalf: 2, botHalf: 6, roof: 'M', hi: 'A', sh: 'B' });
  wall16(g, { x0: 4, x1: 11, y0: 7, y1: 14, wall: 'M', hi: 'G', sh: 'B' });
  // 烧瓶：细颈 + 宽身
  for (let y = 8; y <= 9; y++) { px(g, 6, y, 'K'); px(g, 7, y, 'T'); px(g, 8, y, 'T'); px(g, 9, y, 'K'); }
  for (let y = 10; y <= 12; y++) { px(g, 5, y, 'K'); px(g, 10, y, 'K'); for (let x = 6; x <= 9; x++) px(g, x, y, 'T'); }
  fillRect(g, 6, 13, 9, 13, 'K');
  px(g, 6, 11, 'W');
  px(g, 7, 12, 'W');
  return g;
}

function workshop() {
  const g = newGrid();
  roof16(g, { cx: 8, rt: 2, rb: 6, topHalf: 2, botHalf: 6, roof: 'A', hi: 'Y', sh: 'M' });
  wall16(g, { x0: 4, x1: 11, y0: 7, y1: 14, wall: 'M', hi: 'G', sh: 'B' });
  stamp(g, [
    '...K...',
    '..KAK..',
    '.KAAAK.',
    'KAA.AAK',
    '.KAAAK.',
    '..KAK..',
    '...K...',
  ], 5, 8);
  return g;
}

function pond() {
  const g = newGrid();
  ellipse(g, 8, 9, 7, 4.5, 'M');
  ellipseFill(g, 8, 9, 6, 3.5, 'S');
  ellipseFill(g, 7.5, 8.5, 4.5, 2.5, 'T');
  px(g, 5, 7, 'W'); px(g, 6, 7, 'W'); px(g, 7, 7, 'W');
  px(g, 8, 10, 'W');
  for (const x of [3, 5]) {
    px(g, x, 2, 'K'); px(g, x, 3, 'N'); px(g, x, 4, 'V'); px(g, x, 5, 'V');
  }
  return g;
}

function pine16(g, cx, tiers) {
  for (const [ay, by, half] of tiers) {
    for (let y = ay; y <= by; y++) {
      const w = Math.round(half * (y - ay) / Math.max(1, by - ay));
      for (let x = cx - w; x <= cx + w; x++) {
        let c = 'V';
        const edge = y === ay || y === by || x === cx - w || x === cx + w;
        if (edge) c = 'K';
        else if (x < cx - w / 2) c = 'N';
        px(g, x, y, c);
      }
    }
  }
}

function forest() {
  const g = newGrid();
  // 左小树
  pine16(g, 4, [[4, 7, 2], [6, 9, 3]]);
  box(g, 3, 9, 5, 12, 'M');
  // 右大树
  pine16(g, 11, [[1, 4, 2], [3, 7, 3], [6, 10, 4]]);
  box(g, 10, 10, 12, 14, 'M');
  return g;
}

function river() {
  const g = newGrid();
  for (let x = 1; x <= 14; x++) {
    const top = 4 + Math.round(Math.sin(x * 0.5));
    const bot = 12 + Math.round(Math.sin(x * 0.5 + 1.1));
    for (let y = top; y <= bot; y++) {
      let c = 'T';
      if (y === top || y === bot) c = 'K';
      else if (y <= top + 1 || y >= bot - 1) c = 'M';
      else if (y <= top + 2 || y >= bot - 2) c = 'S';
      px(g, x, y, c);
    }
    if (x === 1 || x === 14) for (let y = top; y <= bot; y++) px(g, x, y, 'K');
  }
  for (const [x, y] of [[5, 8], [8, 7], [11, 9], [4, 10], [10, 7]]) {
    if (g[y] && g[y][x] === 'T') px(g, x, y, 'W');
  }
  return g;
}

function supermarket() {
  const g = newGrid();
  for (let y = 4; y <= 10; y++) {
    const t = (y - 4) / 6;
    const l = Math.round(2 + 1 * t), r = Math.round(12 - 1 * t);
    for (let x = l; x <= r; x++) {
      let c = 'G';
      if (y === 4 || y === 10 || x === l || x === r) c = 'K';
      else if (y === 5) c = 'W';
      else if (x >= r - 1) c = 'B';
      px(g, x, y, c);
    }
  }
  for (const x of [5, 8]) for (let y = 5; y <= 9; y++) if (g[y][x] !== 'K') px(g, x, y, 'K');
  for (const y of [6, 8]) for (let x = 3; x <= 11; x++) if (g[y][x] !== 'K') px(g, x, y, 'K');
  line(g, 12, 4, 14, 2, 'K', 1);
  line(g, 12, 3, 14, 2, 'K', 1);
  for (const x of [4, 10]) {
    px(g, x, 11, 'G'); px(g, x, 12, 'G');
    ellipse(g, x, 13, 1.5, 1.2, 'G');
  }
  return g;
}

function cityhall() {
  const g = newGrid();
  // 三角山墙
  for (let y = 2; y <= 5; y++) {
    const half = Math.round(1 + 6 * (y - 2) / 3);
    for (let x = 8 - half; x <= 8 + half; x++) {
      let c = 'A';
      if (y === 2 || y === 5 || x === 8 - half || x === 8 + half) c = 'K';
      else if (x < 8 - half / 2) c = 'Y';
      else if (x > 8 + half / 2) c = 'M';
      px(g, x, y, c);
    }
  }
  fillRect(g, 2, 6, 13, 6, 'A');
  fillRect(g, 2, 7, 13, 7, 'K');
  for (const cx of [3, 6, 9, 12]) {
    for (let y = 8; y <= 12; y++) { px(g, cx, y, 'K'); px(g, cx + 1, y, 'W'); }
  }
  fillRect(g, 2, 13, 13, 13, 'G');
  fillRect(g, 1, 14, 14, 14, 'K');
  return g;
}

function outpost() {
  const g = newGrid();
  for (let y = 2; y <= 14; y++) { px(g, 11, y, 'K'); px(g, 12, y, 'G'); }
  fillRect(g, 13, 2, 15, 2, 'K');
  fillRect(g, 13, 3, 15, 3, 'Y');
  fillRect(g, 13, 4, 15, 4, 'A');
  fillRect(g, 13, 5, 15, 5, 'M');
  roof16(g, { cx: 5, rt: 4, rb: 7, topHalf: 1, botHalf: 4, roof: 'M', hi: 'A', sh: 'B' });
  wall16(g, { x0: 2, x1: 9, y0: 8, y1: 14, wall: 'M', hi: 'G', sh: 'B' });
  fillRect(g, 5, 10, 6, 13, 'D');
  return g;
}

function evac() {
  const g = newGrid();
  fillRect(g, 1, 2, 13, 2, 'K');
  fillRect(g, 2, 3, 12, 3, 'G');
  px(g, 7, 4, 'K'); px(g, 8, 4, 'M');
  px(g, 7, 5, 'K'); px(g, 8, 5, 'M');
  fillRect(g, 11, 8, 14, 8, 'M');
  fillRect(g, 11, 9, 14, 9, 'K');
  px(g, 14, 7, 'K');
  ellipse(g, 7, 9, 4, 3, 'S');
  fillRect(g, 5, 8, 6, 9, 'T');
  fillRect(g, 2, 13, 11, 13, 'K');
  px(g, 4, 11, 'G'); px(g, 4, 12, 'G');
  px(g, 9, 11, 'G'); px(g, 9, 12, 'G');
  return g;
}

function police_hq() {
  const g = newGrid();
  const spans = [
    [2, 3, 12], [3, 2, 13], [4, 2, 13], [5, 2, 13], [6, 2, 13], [7, 2, 13], [8, 2, 13], [9, 2, 13], [10, 2, 13],
    [11, 3, 12], [12, 4, 11], [13, 5, 10], [14, 7, 8],
  ];
  for (const [y, l, r] of spans) {
    for (let x = l; x <= r; x++) {
      let c = 'M';
      if (x === l || x === r) c = 'K';
      else if (x <= l + 2) c = 'G';
      else if (x >= r - 2) c = 'B';
      px(g, x, y, c);
    }
  }
  fillRect(g, 3, 2, 12, 2, 'K');
  stamp(g, [
    '...Y...',
    '..YYY..',
    '.YYYYY.',
    'YYYYYYY',
    '.YYYYY.',
    '..YYY..',
    '...Y...',
  ], 5, 6);
  return g;
}

function ruins() {
  const g = newGrid();
  const tops = [7, 6, 6, 5, 5, 4, 4, 5, 8, 7, 6, 6];
  for (let i = 0; i < tops.length; i++) {
    const x = 2 + i, top = tops[i];
    for (let y = top; y <= 13; y++) {
      let c = 'M';
      if (y === top || y === 13 || x === 2 || x === 13) c = 'K';
      else if (x <= 3) c = 'G';
      else if (x >= 12) c = 'B';
      px(g, x, y, c);
    }
  }
  for (const y of [9, 12]) for (let x = 3; x <= 12; x++) if (g[y][x] === 'M') px(g, x, y, 'B');
  for (const [y, start] of [[7, 4], [10, 3]]) for (let x = start; x <= 12; x += 4) if (g[y][x] === 'M') px(g, x, y, 'B');
  return g;
}

function wasteland() {
  const g = newGrid();
  const top = 4, bot = 13;
  const L = (y) => Math.round(3 - 2 * (y - top) / (bot - top));
  const R = (y) => Math.round(12 + 2 * (y - top) / (bot - top));
  for (let y = top; y <= bot; y++) {
    for (let x = L(y); x <= R(y); x++) {
      let c = 'M';
      if (y === top || y === bot || x === L(y) || x === R(y)) c = 'K';
      else if (y === top + 1) c = 'G';
      else if (x >= R(y) - 1) c = 'B';
      else if (y >= bot - 1) c = 'B';
      px(g, x, y, c);
    }
  }
  // 内圈琥珀虚线：标记「可建造的空地」
  const it = top + 2, ib = bot - 2;
  for (let y = it; y <= ib; y++) {
    const l = L(it) + 2 + Math.round(2 * (y - it) / (ib - it));
    const r = R(it) - 2 - Math.round(2 * (y - it) / (ib - it));
    if ((y - it) % 2 === 0) {
      if (g[y][l] === 'M') px(g, l, y, 'A');
      if (g[y][r] === 'M') px(g, r, y, 'A');
    }
    if (y === it || y === ib) for (let x = l + 2; x <= r - 2; x += 2) if (g[y][x] === 'M') px(g, x, y, 'A');
  }
  for (const [x, y] of [[7, 8], [9, 11], [5, 10]]) if (g[y] && g[y][x] === 'M') px(g, x, y, 'G');
  return g;
}

// ---------- 敌人 ----------
function enemy_fast() {
  const g = newGrid();
  const spans = [
    [2, 7, 10], [3, 6, 9], [4, 6, 9], [5, 5, 8], [6, 5, 8], [7, 5, 8],
    [8, 5, 11], [9, 8, 11], [10, 7, 10], [11, 7, 10], [12, 6, 9], [13, 6, 9], [14, 5, 8],
  ];
  for (const [y, l, r] of spans) {
    for (let x = l; x <= r; x++) {
      let c = 'N';
      if (y === 2 || y === 14 || x === l || x === r) c = 'K';
      else if (x === l + 1) c = 'Y';
      else if (x >= r - 1) c = 'V';
      px(g, x, y, c);
    }
  }
  return g;
}

function enemy_tank() {
  const g = newGrid();
  const spans = [
    [2, 6, 9], [3, 4, 11], [4, 3, 12], [5, 2, 13], [6, 2, 13], [7, 2, 13], [8, 2, 13], [9, 2, 13],
    [10, 3, 12], [11, 4, 11], [12, 5, 10], [13, 7, 8],
  ];
  for (const [y, l, r] of spans) {
    for (let x = l; x <= r; x++) {
      let c = 'R';
      if (x === l || x === r) c = 'K';
      else if (x <= l + 1) c = 'N';
      else if (x >= r - 1) c = 'V';
      px(g, x, y, c);
    }
  }
  fillRect(g, 6, 2, 9, 2, 'K');
  for (const [x, y] of [[4, 5], [11, 5], [4, 8], [11, 8]]) if (g[y][x] === 'R') px(g, x, y, 'Y');
  return g;
}

function enemy_summon() {
  const g = newGrid();
  ellipse(g, 4.5, 5.5, 3, 2.5, 'V');
  ellipse(g, 11.5, 5.5, 3, 2.5, 'V');
  ellipse(g, 8, 10.5, 4, 3.5, 'V');
  for (const [x, y] of [[3, 4], [10, 4], [6, 8], [7, 8]]) if (g[y][x] === 'V') px(g, x, y, 'N');
  for (const [x, y] of [[3, 5], [5, 5], [10, 5], [12, 5], [6, 10], [9, 10]]) if (g[y][x] === 'V') px(g, x, y, 'R');
  fillRect(g, 7, 12, 8, 12, 'K');
  return g;
}

// ---------- 商人 ----------
function merchant() {
  const g = newGrid();
  // 钱袋：束口 + 琥珀扎带 + 袋身 + 袋面金币
  stamp(g, [
    '....KKKK....',
    '...KGGGGK...',
    '...KAAAAK...',
    '..KKKGGKKK..',
    '.KGMMMMMMBK.',
    'KGMMMMMMMMBK',
    'KGMMYYYYMMBK',
    'KGMYYAAYYMBK',
    'KGMMYYYYMMBK',
    'KGMMMMMMMMBK',
    '.KGMMMMMMBK.',
    '..KKKKKKKK..',
  ], 2, 2);
  // 右下角散落的一枚小金币
  stamp(g, ['.K.', 'KYK', '.K.'], 13, 13);
  return g;
}

// ---------- 图标清单（顺序同 §11：状态 5 → 资源 4 → 建筑/地形 20 → 敌人 3 → 商人 1） ----------
const ICONS = [
  { key: 'damaged', name: '破损徽标', role: '状态 / 地图角标', alt: '破损徽标：红盾、白裂缝与右上缺口', build: damaged },
  { key: 'lootable', name: '可搜刮', role: '状态', alt: '可搜刮：青色镜片的放大镜与金色闪光', build: lootable },
  { key: 'emptied', name: '已搜空', role: '状态', alt: '已搜空：掀盖的空木箱', build: emptied },
  { key: 'scouted', name: '已侦察', role: '状态', alt: '已侦察：白眼与绿色对勾', build: scouted },
  { key: 'unscouted', name: '未侦察', role: '状态', alt: '未侦察：灰眼与黑斜杠', build: unscouted },
  { key: 'food', name: '食物', role: '资源', alt: '食物：木制黄碗盛着白米饭', build: food },
  { key: 'medical', name: '医疗（药品）', role: '资源', alt: '医疗：铁灰急救箱、白底衬红十字、琥珀提手', build: medical },
  { key: 'ammo', name: '子弹', role: '资源', alt: '子弹：三发竖立的黄铜子弹', build: ammo },
  { key: 'material', name: '建材', role: '资源', alt: '建材：三叠木板与两道琥珀捆带', build: material },
  { key: 'housing', name: '住宿', role: '建筑', alt: '住宿：暖色屋顶小屋，带烟囱、门窗', build: housing },
  { key: 'warehouse', name: '仓库', role: '建筑', alt: '仓库：金屋顶木屋与卷帘大门', build: warehouse },
  { key: 'farm', name: '农田', role: '地形', alt: '农田：梯形田块、垄沟与绿色秧苗', build: farm },
  { key: 'bar', name: '酒吧', role: '建筑', alt: '酒吧：带泡沫的琥珀色啤酒杯', build: bar },
  { key: 'watchtower', name: '瞭望塔', role: '建筑', alt: '瞭望塔：木柱平台与暖色塔顶', build: watchtower },
  { key: 'school', name: '学校', role: '建筑', alt: '学校：暖棕屋顶建筑与摊开的白色书本', build: school },
  { key: 'hospital', name: '医院', role: '建筑', alt: '医院：警局式白色墙体无屋顶楼体，居中对称红十字', build: hospital },
  { key: 'police', name: '警局', role: '建筑', alt: '警局：暖色屋顶建筑与正面盾徽', build: police },
  { key: 'lab', name: '研究所', role: '建筑', alt: '研究所：屋顶建筑与正面青色烧瓶', build: lab },
  { key: 'workshop', name: '工作间', role: '建筑', alt: '工作间：屋顶建筑与正面琥珀齿轮', build: workshop },
  { key: 'pond', name: '池塘', role: '地形', alt: '池塘：泥岸围着青色池水，上方几株芦苇', build: pond },
  { key: 'forest', name: '树林', role: '地形', alt: '树林：两棵高低针叶树与一丛灌木', build: forest },
  { key: 'river', name: '河流', role: '地形', alt: '河流：波状青色水带，两侧泥岸', build: river },
  { key: 'supermarket', name: '超市', role: '建筑', alt: '超市：灰色购物车，网格车篮与两只车轮', build: supermarket },
  { key: 'cityhall', name: '市政厅', role: '建筑', alt: '市政厅：三角山墙、四根柱子与台阶', build: cityhall },
  { key: 'outpost', name: '前哨站', role: '建筑', alt: '前哨站：小屋旁立着旗杆与琥珀旗', build: outpost },
  { key: 'evac', name: '撤离点', role: '建筑', alt: '撤离点：带主旋翼、尾桨与起落架的直升机', build: evac },
  { key: 'police_hq', name: '警局总部', role: '建筑', alt: '警局总部：铁灰大盾与金色五角星', build: police_hq },
  { key: 'ruins', name: '废墟', role: '地形', alt: '废墟：断墙残垣、参差墙头', build: ruins },
  { key: 'wasteland', name: '荒地', role: '地形', alt: '荒地：裸土空地块与内圈琥珀虚线', build: wasteland },
  { key: 'enemy_fast', name: '敌人 · 快速', role: '敌人 / 攻城', alt: '敌人快速型：僵尸绿闪电与金色高光', build: enemy_fast },
  { key: 'enemy_summon', name: '敌人 · 聚群', role: '敌人 / 攻城', alt: '敌人聚群型：三颗暗绿僵尸头与红色眼睛', build: enemy_summon },
  { key: 'enemy_tank', name: '敌人 · 坦克', role: '敌人 / 攻城', alt: '敌人坦克型：红色重盾、僵尸绿高光与金色铆钉', build: enemy_tank },
  { key: 'merchant', name: '商人', role: '商人 / 角色', alt: '商人：系口钱袋、袋面金币与散落金币', build: merchant },
];

// ---------- 校验 ----------
function validate(name, rows) {
  if (rows.length !== H) throw new Error(`${name}: 需要 ${H} 行，实际 ${rows.length}`);
  for (let y = 0; y < H; y++) {
    if (rows[y].length !== W) throw new Error(`${name}: 第 ${y} 行长度 ${rows[y].length}，应为 ${W}`);
    for (const ch of rows[y]) if (!(ch in PALETTE)) throw new Error(`${name}: 未知颜色字符 '${ch}'`);
  }
  if (!rows.some((row) => row.some((ch) => ch !== '.'))) throw new Error(`${name}: 全透明`);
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

// ---------- 写 PNG ----------
fs.mkdirSync(OUT, { recursive: true });
const usedChars = new Set();
const built = [];
for (const it of ICONS) {
  const rows = it.build();
  validate(it.key, rows);
  for (const row of rows) for (const ch of row) if (ch !== '.') usedChars.add(ch);
  fs.writeFileSync(path.join(OUT, `${it.key}.png`), encodePng(rows));
  built.push({ it, rows });
  console.log(`wrote 16/${it.key}.png (16x16)`);
}
for (const ch of usedChars) if (!PALETTE[ch]) throw new Error(`使用了调色板外的颜色: ${ch}`);
console.log(`调色板检查: 用了 ${usedChars.size} 色 (${[...usedChars].sort().join(' ')})`);

// ---------- 预览页 ----------
const iconAltAttr = (it, suffix = '') => `${it.alt}${suffix}`.replace(/"/g, '&quot;');
const cards = ICONS.map((it) => `
  <div class="card">
    <div class="cardHead"><b>${it.name}</b><span class="role">${it.role}</span></div>
    <div class="sizes">
      <figure><img class="pix" src="16/${it.key}.png" width="16" height="16" alt="${iconAltAttr(it)}"><figcaption>1× · 16px</figcaption></figure>
      <figure><img class="pix" src="16/${it.key}.png" width="32" height="32" alt="${iconAltAttr(it, '（2×）')}"><figcaption>2× · 32px</figcaption></figure>
      <figure><img class="pix" src="16/${it.key}.png" width="64" height="64" alt="${iconAltAttr(it, '（4×）')}"><figcaption>4× · 64px</figcaption></figure>
      <figure class="light"><img class="pix gray" src="16/${it.key}.png" width="64" height="64" alt="${iconAltAttr(it, '（灰阶）')}"><figcaption>灰阶</figcaption></figure>
      <figure class="light"><img class="pix sil" src="16/${it.key}.png" width="64" height="64" alt="${iconAltAttr(it, '（剪影）')}"><figcaption>剪影</figcaption></figure>
    </div>
  </div>`).join('');
const allGrid = ICONS.map((it) => `
  <div class="allItem"><img class="pix" src="16/${it.key}.png" width="16" height="16" alt="${iconAltAttr(it)}"><span>${it.name}</span></div>`).join('');
const stateStrip = ['damaged', 'lootable', 'emptied', 'scouted', 'unscouted'].map((k) => {
  const it = ICONS.find((i) => i.key === k);
  const label = { damaged: '破损（角标）', lootable: '可搜刮', emptied: '已搜空', scouted: '已侦察', unscouted: '未侦察' }[k];
  return `<div class="allItem"><img class="pix" src="16/${it.key}.png" width="16" height="16" alt="${iconAltAttr(it)}"><span>${label}</span></div>`;
}).join('');
const pillStrip = [['food', '食物 12'], ['medical', '药品 3'], ['ammo', '子弹 8'], ['material', '建材 20']].map(([k, text]) => {
  const it = ICONS.find((i) => i.key === k);
  return `<span class="pill"><img class="pix" src="16/${it.key}.png" width="16" height="16" alt="${iconAltAttr(it)}">${text}</span>`;
}).join('');
const palBlocks = [
  ['K', '墨 / 描边', '底'], ['P', '面板', 'UI'], ['Q', '面板 2', 'UI'], ['B', '边框 / 暗部', 'UI'],
  ['W', '正文 / 近白', 'UI'], ['G', '次文 / 灰', 'UI'], ['A', '暖金 / 强调', 'UI'], ['Y', '高亮金', 'UI'],
  ['T', '青 / 水 / 链接', 'UI'], ['N', '绿 / 成功', 'UI'], ['R', '红 / 危险', 'UI'], ['D', '深墨', 'UI'],
  ['V', '植被 / 霉绿', '材质'], ['S', '水暗 / 铁灰蓝', '材质'], ['M', '锈 / 旧木', '材质'],
].map(([k, role, group]) => `<div class="sw"><span class="chip" style="background:${PALETTE[k]}"></span><code>${PALETTE[k]}</code><b>${role}</b><i>${group}</i></div>`).join('');

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>v1.5.1 美术样板 · 16×16 小母版</title>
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
  .allItem{width:76px;display:flex;flex-direction:column;align-items:center;gap:2px;background:var(--panel);border:1px solid var(--border);border-radius:3px;padding:5px 3px 4px}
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
  .cell16{position:relative;width:56px;min-height:48px;padding:2px 1px 1px;background:#242e22;border:1px solid #4a5f3f;border-radius:2px;display:flex;flex-direction:column;align-items:center;gap:1px;font-size:8px;line-height:1.15}
  .cell16 .name{font-size:9px;line-height:1.15}
  .cell16 .meta{font-size:8px;color:#93a485;line-height:1.15}
  .cell16.damaged{background:#2b2422;border:1px dashed #c0504d;filter:saturate(.55)}
  .cell16.damaged .meta{color:#e0a09d}
  .cell16 .badge{position:absolute;top:1px;right:1px;line-height:0}
  .cell16 .badge img{width:16px;height:16px;image-rendering:pixelated}
  .cell16 .ico{line-height:0}
  .pills{display:flex;flex-wrap:wrap;gap:6px}
  .pill{display:inline-flex;align-items:center;gap:4px;background:var(--panel2);border:1px solid var(--border);border-radius:3px;padding:2px 6px 2px 3px;font-size:11px}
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
  <h1>重建僵尸大陆 · v1.5.1 图标 16×16 小母版（${ICONS.length} 个）</h1>
  <p class="sub">风格「旧城余烬（Faded Ruin Town Pixel）」· 2D 顶视/正投影像素 · 16×16 母版（单独画，不由 32px 缩放）· 15 色 · 1px 深描边 · 左上光源 · 3/4 俯视 · 自绘、未接入游戏</p>

  <h2>小母版一览（${ICONS.length} 个 · 1× 实际大小 16px）</h2>
  <div class="all">${allGrid}</div>

  <h2>逐个查看（1× / 2× / 4× / 灰阶 / 剪影）</h2>
  <div class="cards">${cards}</div>

  <h2>地图格示意 · L4/L5 的 16px 落点（模拟，不是游戏实机）</h2>
  <p class="sub">格宽约 56px（1366 下 L5 实测格子 55.5×47.6 的近似）；破损＝16px 红徽标角标 + meta 文字 + 虚线边框 + 去饱和；完整态不加标记。</p>
  <div class="map">
    <div class="cell16">
      <span class="ico"><img class="pix" src="16/warehouse.png" width="16" height="16" alt="完整仓库（16px 地图格模拟）"></span>
      <span class="name">仓库</span><span class="meta">可操作</span>
    </div>
    <div class="cell16 damaged">
      <span class="badge"><img class="pix" src="16/damaged.png" width="16" height="16" alt="破损徽标（16px 地图格模拟）"></span>
      <span class="ico"><img class="pix" src="16/warehouse.png" width="16" height="16" alt="破损仓库（16px 地图格模拟）"></span>
      <span class="name">仓库</span><span class="meta">破损 · 需翻新</span>
    </div>
    <div class="cell16">
      <span class="ico"><img class="pix" src="16/farm.png" width="16" height="16" alt="农田（16px 地图格模拟）"></span>
      <span class="name">农田</span><span class="meta">可操作</span>
    </div>
    <div class="cell16">
      <span class="ico"><img class="pix" src="16/hospital.png" width="16" height="16" alt="医院（16px 地图格模拟）"></span>
      <span class="name">医院</span><span class="meta">可操作</span>
    </div>
    <div class="cell16">
      <span class="ico"><img class="pix" src="16/police.png" width="16" height="16" alt="警局（16px 地图格模拟）"></span>
      <span class="name">警局</span><span class="meta">可操作</span>
    </div>
  </div>

  <h2>顶部资源 pill 示意（16px 落点 · 模拟）</h2>
  <div class="pills">${pillStrip}</div>

  <h2>状态与标记（形状 + 颜色 + 文字，完整态不加标记）</h2>
  <div class="all">${stateStrip}</div>

  <h2>调色板（15 色，无纯白 / 纯黑）</h2>
  <div class="pal">${palBlocks}</div>

  <p class="note"><b>说明：</b>${ICONS.length} 张 16×16 小母版均为单独绘制的像素图案（未由 32px 缩放 / 重采样，未用 PixelSRPG-Forge）；按 1× / 2× / 4× 整数倍展示，<b>1× 实尺寸最重要</b>。游戏文件与数值一律未改；参考库未进入本目录。灰阶 / 剪影 / 地图格 / pill 均为核对用模拟，不是游戏实机；最终观感需人工看了确认。<br><b>医院：</b>沿用 2026-12-30 已确认的第二版样式——无屋顶、警局式白色墙体、与警局总高一致、居中且上下左右对称的红十字。</p>
</body>
</html>
`;
fs.writeFileSync(path.join(HERE, '预览-16.html'), html, 'utf8');
console.log('wrote 预览-16.html');

// 终端 ASCII 视图：核对像素构成
if (process.argv.includes('--ascii')) {
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice(7).split(',') : null;
  for (const { it, rows } of built) {
    if (only && !only.includes(it.key)) continue;
    console.log(`\n== ${it.name} (${it.key}) ==`);
    rows.forEach((row, y) => console.log(String(y).padStart(2, '0') + ' ' + row.join('')));
  }
}
console.log('done');
