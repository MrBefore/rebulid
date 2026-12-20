// v1.4 地图生成原型试算：借用 free\鲸鱼女仆-关卡生成实验室.html 的「房间+走廊」和「细胞自动机」
// 目的：看在 9x9 ~ 17x17 画布上，含基地的最大 4-连通可探索区有多少格。
// 运行：node v1.4/sim_map_gen.mjs
const mulberry32 = (a) => () => {
  a |= 0; a = a + 0x6D2B79F5 | 0;
  let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
function countFromBase(W, g, bx, by) {
  const idx = (x, y) => y * W + x;
  const seen = new Uint8Array(W * W);
  const st = idx(bx, by);
  if (g[st] !== 0) return 0;
  const q = [st]; seen[st] = 1; let n = 0;
  while (q.length) {
    const c = q.pop(); n++;
    const x = c % W, y = (c / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= W) continue;
      const k = idx(nx, ny);
      if (g[k] === 0 && !seen[k]) { seen[k] = 1; q.push(k); }
    }
  }
  return n;
}
function cave(W, seed, fill = 0.47, iters = 5) {
  const rng = mulberry32(seed);
  const idx = (x, y) => y * W + x;
  let g = new Uint8Array(W * W);
  for (let i = 0; i < g.length; i++) g[i] = rng() < fill ? 1 : 0;
  for (let x = 0; x < W; x++) { g[idx(x, 0)] = 1; g[idx(x, W - 1)] = 1; }
  for (let y = 0; y < W; y++) { g[idx(0, y)] = 1; g[idx(W - 1, y)] = 1; }
  const cx = Math.floor(W / 2), cy = Math.floor(W / 2);
  const base = [[cx, cy], [cx - 1, cy], [cx + 1, cy]];
  for (const [x, y] of base) g[idx(x, y)] = 0;
  for (let it = 0; it < iters; it++) {
    const n = new Uint8Array(W * W);
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      let w = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= W) w++;
        else w += g[idx(nx, ny)];
      }
      n[idx(x, y)] = (w >= 5 || (g[idx(x, y)] && w >= 4)) ? 1 : 0;
    }
    g = n;
  }
  for (const [x, y] of base) g[idx(x, y)] = 0;
  return countFromBase(W, g, cx, cy);
}
function rooms(W, seed, roomCount, minRoom, maxRoom) {
  const rng = mulberry32(seed);
  const idx = (x, y) => y * W + x;
  const g = new Uint8Array(W * W).fill(1);
  const rs = [];
  const ri = (a, b) => a + Math.floor(rng() * (b - a + 1));
  const inter = (a, b, p) => a.x - p < b.x + b.w && a.x + a.w + p > b.x && a.y - p < b.y + b.h && a.y + a.h + p > b.y;
  for (let i = 0; i < roomCount * 20 && rs.length < roomCount; i++) {
    const w = ri(minRoom, maxRoom), h = ri(minRoom, maxRoom);
    if (w >= W - 2 || h >= W - 2) continue;
    const r = { x: ri(1, W - w - 2), y: ri(1, W - h - 2), w, h };
    if (rs.some(o => inter(r, o, 1))) continue;
    rs.push(r);
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) g[idx(x, y)] = 0;
  }
  const cx = Math.floor(W / 2), cy = Math.floor(W / 2);
  for (const [x, y] of [[cx, cy], [cx - 1, cy], [cx + 1, cy]]) g[idx(x, y)] = 0;
  const cs = rs.map(r => ({ x: Math.floor(r.x + r.w / 2), y: Math.floor(r.y + r.h / 2) }));
  const carve = (a, b) => {
    let x = a.x, y = a.y;
    const step = (to, cur, set) => { while (cur !== to) { cur += to > cur ? 1 : -1; set(cur); } };
    if (rng() < 0.5) { step(b.x, x, nx => { x = nx; g[idx(x, y)] = 0; }); step(b.y, y, ny => { y = ny; g[idx(x, y)] = 0; }); }
    else { step(b.y, y, ny => { y = ny; g[idx(x, y)] = 0; }); step(b.x, x, nx => { x = nx; g[idx(x, y)] = 0; }); }
  };
  for (const c of cs) carve({ x: cx, y: cy }, c);
  return countFromBase(W, g, cx, cy);
}
function stats(arr) { arr.sort((a, b) => a - b); const avg = arr.reduce((a, b) => a + b, 0) / arr.length; return `avg=${avg.toFixed(1)} min=${arr[0]} median=${arr[Math.floor(arr.length / 2)]} max=${arr[arr.length - 1]}`; }
const N = 3000;
console.log('=== 细胞自动机（fill=0.47, 5 次平滑；含基地 3 格、统计含基地连通区） ===');
for (const W of [9, 11, 13, 15, 17]) {
  const arr = []; for (let s = 1; s <= N; s++) arr.push(cave(W, s * 9973 + 7));
  console.log(`W=${W}: ${stats(arr)}`);
}
console.log('\n=== 房间+走廊（房间数 / 房间尺寸；基地到各房间连通） ===');
const cfg = [[9, 4, 2, 4], [9, 8, 2, 4], [11, 8, 2, 4], [13, 10, 3, 5], [15, 12, 3, 6], [17, 16, 4, 7]];
for (const [W, rc, mn, mx] of cfg) {
  const arr = []; for (let s = 1; s <= N; s++) arr.push(rooms(W, s * 9973 + 7, rc, mn, mx));
  console.log(`W=${W} rooms=${rc} ${mn}-${mx}: ${stats(arr)}`);
}
