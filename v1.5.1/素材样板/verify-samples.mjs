#!/usr/bin/env node
// 校验样板 PNG：两套图标（32 母版 + 16 小母版）各 33 张：尺寸 / 调色板 / 透明度 / 截图尺寸
// 用法: node verify-samples.mjs [--icons]   (--icons 只验图标，跳过截图)

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ICONS_ONLY = process.argv.includes('--icons');

const PALETTE = new Set([
  '#131518', '#1c1f24', '#23262c', '#34352e', '#e6e2d8', '#9a9486',
  '#d9a441', '#e8c07a', '#5aa9a3', '#7fae5c', '#c0504d', '#1b1a14',
  '#4e6049', '#3a4f55', '#6b5a45',
]);

const KEYS = [
  'damaged', 'lootable', 'emptied', 'scouted', 'unscouted',
  'food', 'medical', 'ammo', 'material',
  'housing', 'warehouse', 'farm', 'bar', 'watchtower', 'school', 'hospital', 'police', 'lab', 'workshop',
  'pond', 'forest', 'river', 'supermarket', 'cityhall', 'outpost', 'evac', 'police_hq', 'ruins', 'wasteland',
  'enemy_fast', 'enemy_summon', 'enemy_tank', 'merchant',
];
const ICON_COUNT = KEYS.length;

const SETS = [
  { label: '32×32 母版', dir: HERE, dim: 32, prefix: '' },
  { label: '16×16 小母版', dir: path.join(HERE, '16'), dim: 16, prefix: '16/' },
];
const SHOTS = [
  ['预览-1366x768.png', 1366, 768],
  ['预览-1578x846.png', 1578, 846],
  ['预览-1920x1080.png', 1920, 1080],
  ['预览-16-1366x768.png', 1366, 768],
  ['预览-16-1578x846.png', 1578, 846],
  ['预览-16-1920x1080.png', 1920, 1080],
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
for (const set of SETS) {
  console.log(`--- ${set.label}（${set.prefix || './'}） ---`);
  if (!fs.existsSync(set.dir)) {
    fail++;
    console.log(`FAIL 目录不存在: ${set.dir}`);
    continue;
  }
  const files = fs.readdirSync(set.dir).filter((f) => f.endsWith('.png') && !f.startsWith('预览-')).sort();
  const expected = KEYS.map((k) => `${k}.png`).sort();
  const missing = expected.filter((f) => !files.includes(f));
  const extra = files.filter((f) => !expected.includes(f));
  if (files.length !== ICON_COUNT || missing.length || extra.length) {
    fail++;
    console.log(`FAIL 图标清单不符: 期望 ${ICON_COUNT} 张，实际 ${files.length} 张` +
      (missing.length ? `；缺 ${missing.join(', ')}` : '') +
      (extra.length ? `；多 ${extra.join(', ')}` : ''));
  }
  for (const f of files) {
    try {
      const { ihdr, raw } = parsePng(path.join(set.dir, f));
      const d = set.dim;
      const okDims = ihdr.w === d && ihdr.h === d && ihdr.bitDepth === 8 &&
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
      console.log(`${set.prefix}${f}: ${ihdr.w}x${ihdr.h} OK, ${colors.size} 色, 不透明 ${opaque}px, 透明 ${transparent}px`);
    } catch (e) {
      fail++;
      console.log(`${set.prefix}${f}: FAIL ${e.message}`);
    }
  }
}

if (ICONS_ONLY) {
  console.log('SKIP 截图检查（--icons）');
} else {
  console.log('--- 三档预览截图（32 母版 + 16 小母版） ---');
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
}

console.log(fail === 0 ? 'VERIFY OK' : `VERIFY FAIL (${fail})`);
process.exit(fail === 0 ? 0 : 1);
