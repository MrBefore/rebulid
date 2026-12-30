#!/usr/bin/env node
// 校验样板 PNG：尺寸 / 调色板 / 透明度 / 截图尺寸
// 用法: node verify-samples.mjs

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const PALETTE = new Set([
  '#131518', '#1c1f24', '#23262c', '#34352e', '#e6e2d8', '#9a9486',
  '#d9a441', '#e8c07a', '#5aa9a3', '#7fae5c', '#c0504d', '#1b1a14',
  '#4e6049', '#3a4f55', '#6b5a45',
]);

const ICON_COUNT = 33;
const ICONS = fs.readdirSync(HERE).filter((f) => f.endsWith('.png') && !f.startsWith('预览-')).sort();
if (ICONS.length !== ICON_COUNT) {
  console.log(`图标数不对: 期望 ${ICON_COUNT} 张（32px 图标），实际 ${ICONS.length} 张: ${ICONS.join(', ')}`);
  process.exit(1);
}
const SHOTS = [
  ['预览-1366x768.png', 1366, 768],
  ['预览-1578x846.png', 1578, 846],
  ['预览-1920x1080.png', 1920, 1080],
];

function parsePng(file) {
  const buf = fs.readFileSync(file);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buf.subarray(0, 8).equals(sig)) throw new Error(`${path.basename(file)}: 不是 PNG`);
  let off = 8, ihdr = null;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      ihdr = {
        w: data.readUInt32BE(0), h: data.readUInt32BE(4),
        bitDepth: data[8], colorType: data[9], interlace: data[12],
      };
    } else if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  return { ihdr, raw: zlib.inflateSync(Buffer.concat(idat)) };
}

function hex(r, g, b) {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

let fail = 0;
for (const f of ICONS) {
  try {
    const { ihdr, raw } = parsePng(path.join(HERE, f));
    const okDims = ihdr.w === 32 && ihdr.h === 32 && ihdr.bitDepth === 8 &&
      ihdr.colorType === 6 && ihdr.interlace === 0;
    if (!okDims) throw new Error(`尺寸/格式不符: ${JSON.stringify(ihdr)}`);
    const stride = ihdr.w * 4 + 1;
    const colors = new Set();
    let opaque = 0, transparent = 0, softAlpha = 0;
    for (let y = 0; y < ihdr.h; y++) {
      if (raw[y * stride] !== 0) throw new Error(`第 ${y} 行使用了非 0 过滤器`);
      for (let x = 0; x < ihdr.w; x++) {
        const o = y * stride + 1 + x * 4;
        const [r, g, b, a] = [raw[o], raw[o + 1], raw[o + 2], raw[o + 3]];
        if (a === 0) { transparent++; continue; }
        if (a !== 255) { softAlpha++; continue; }
        opaque++;
        const c = hex(r, g, b);
        if (!PALETTE.has(c)) throw new Error(`用了调色板外的颜色 ${c} @(${x},${y})`);
        colors.add(c);
      }
    }
    if (softAlpha) throw new Error(`有 ${softAlpha} 个半透明像素`);
    console.log(`${f}: ${ihdr.w}x${ihdr.h} OK, ${colors.size} 色, 不透明 ${opaque}px, 透明 ${transparent}px`);
  } catch (e) {
    fail++;
    console.log(`${f}: FAIL ${e.message}`);
  }
}

for (const [f, w, h] of SHOTS) {
  try {
    const { ihdr } = parsePng(path.join(HERE, f));
    const ok = ihdr.w === w && ihdr.h === h;
    if (!ok) throw new Error(`期望 ${w}x${h}，实际 ${ihdr.w}x${ihdr.h}`);
    console.log(`${f}: ${ihdr.w}x${ihdr.h} OK`);
  } catch (e) {
    fail++;
    console.log(`${f}: FAIL ${e.message}`);
  }
}

console.log(fail === 0 ? 'VERIFY OK' : `VERIFY FAIL (${fail})`);
process.exit(fail === 0 ? 0 : 1);
