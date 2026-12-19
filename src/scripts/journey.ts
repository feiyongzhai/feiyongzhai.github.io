/**
 * 首页滚动旅程 · 海岸悬崖与灯塔（原生 WebGL2，无第三方依赖）
 *
 * 仍然采用“同一个连续 3D 世界 + 一台沿路径前进的相机”：
 *   沙滩草甸 → 海岸崖壁 → 悬崖栈道 → 灯塔
 * 滚动进度经弹簧平滑后变成相机里程，全程没有场景切换。
 *
 * 美术升级：
 *   - 程序化 Canvas 绘制的草叶/野花/海岸松/橄榄树贴图卡片，轮廓更自然
 *   - 地形分层配色、岩壁地层、湿沙、海岸泡沫带、真实海面平面反射
 *   - 灯塔（可转动光束 + 暖灯泛光）、木栅栏、海蚀柱
 *   - HDR 场景缓冲 + 泛光 + ACES 色调映射 + 色彩分级 + 暗角 + 颗粒
 */

type Vec3 = [number, number, number];

/* ------------------------------------------------------------------ */
/* 数学与工具                                                          */
/* ------------------------------------------------------------------ */

const TAU = Math.PI * 2;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const fract = (v: number) => v - Math.floor(v);

function smoothstep(a: number, b: number, x: number) {
  if (a === b) return x >= b ? 1 : 0;
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function valueNoise(x: number, y: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

function fbm2d(x: number, y: number) {
  return valueNoise(x, y) * 0.55 + valueNoise(x * 2.1 + 3.7, y * 2.1 - 1.3) * 0.28 + valueNoise(x * 4.3 - 2.1, y * 4.3 + 5.9) * 0.17;
}

function mix3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function normalize3(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function rgba(c: Vec3, a: number) {
  return `rgba(${Math.round(clamp(c[0], 0, 1) * 255)},${Math.round(clamp(c[1], 0, 1) * 255)},${Math.round(clamp(c[2], 0, 1) * 255)},${a})`;
}

function mat4Perspective(fovy: number, aspect: number, near: number, far: number) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function mat4ViewFromBasis(eye: Vec3, right: Vec3, up: Vec3, forward: Vec3) {
  return new Float32Array([
    right[0], up[0], -forward[0], 0,
    right[1], up[1], -forward[1], 0,
    right[2], up[2], -forward[2], 0,
    -(right[0] * eye[0] + right[1] * eye[1] + right[2] * eye[2]),
    -(up[0] * eye[0] + up[1] * eye[1] + up[2] * eye[2]),
    forward[0] * eye[0] + forward[1] * eye[1] + forward[2] * eye[2],
    1,
  ]);
}

function mat4Multiply(a: Float32Array, b: Float32Array) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 海岸世界                                                            */
/* ------------------------------------------------------------------ */

const TOTAL_DIST = 204;
const EYE_HEIGHT = 1.68;
const WATER_Y = 0.55;
const SUN_DIR = normalize3([0.5, 0.24, -0.83]);
const FOG_COLOR: Vec3 = [0.48, 0.38, 0.48];

// 灯塔位于终点崖顶，作为整条路的视觉目的地
const LH_D = 230;
const LH_OFF = 4.4;
// 海蚀柱：[里程 d, 离路右侧距离 off, 半径, 高度]
const SEA_STACKS: [number, number, number, number][] = [
  [76, 21, 2.3, 6.4],
  [98, 34, 3.6, 9.6],
  [124, 19, 1.9, 5.2],
  [148, 44, 4.4, 11.2],
  [172, 25, 2.6, 7.4],
  [198, 52, 4.9, 12.2],
  [224, 27, 3.0, 7.8],
];
const LH_X = 0; // 在 pathX 定义后初始化
let lhWorldX = 0;
let lhWorldZ = -LH_D;
let lhBaseY = 0;

function pathX(d: number) {
  return 5.6 * Math.sin(d * 0.031) + 3.6 * Math.sin(d * 0.012 + 1.15) - 3.6 * Math.sin(1.15);
}

function pathY(d: number) {
  const base = 1.22 + 0.16 * Math.sin(d * 0.08) + 0.08 * Math.sin(d * 0.02 + 0.7);
  const climb = 11.9 * smoothstep(26, 98, d);
  const plateau = 0.9 * smoothstep(120, 204, d);
  return base + climb + plateau;
}

lhWorldX = pathX(LH_D) + LH_OFF;
lhWorldZ = -LH_D;
lhBaseY = pathY(LH_D) + 0.35;

/** 连续地形：左侧是海岸坡地，右侧向海面跌落成沙滩或海崖 */
function terrainHeight(x: number, d: number) {
  const off = x - pathX(d);
  const absOff = Math.abs(off);
  const corridor = 1 - smoothstep(1.3, 3.6, absOff);
  const base = pathY(d);
  const hills = 0.34 * Math.sin(off * 0.24 + d * 0.08) + 0.2 * Math.sin(d * 0.12 + off * 0.12);

  let land = 0;
  if (off < 0) {
    const a = -off;
    const t = smoothstep(3.4, 46, a);
    land = t * (1.8 + 3.6 * smoothstep(8, 40, a) + 3.0 * smoothstep(28, 72, a));
    land += smoothstep(8, 26, a) * (0.9 * Math.sin(x * 0.2 + d * 0.13) + 0.6 * Math.sin(x * 0.45 - d * 0.08));
    land += 0.5 * Math.sin(x * 0.11 + d * 0.07) * smoothstep(2.6, 9, a);
  }

  let sea = 0;
  if (off > 0) {
    const cliffStart = 2.7 + 0.7 * Math.sin(d * 0.045 + 0.7) + 0.3 * Math.sin(d * 0.13 + 0.4);
    const cliffFactor = smoothstep(10, 82, d);
    const dropWidth = lerp(7.5, 13.5, cliffFactor);
    const dropAmt = lerp(2.6, 17.5, cliffFactor);
    const s = smoothstep(cliffStart, cliffStart + dropWidth, off);
    sea = -dropAmt * Math.pow(s, lerp(1.3, 0.88, cliffFactor));
    // 崖壁起伏、冲沟与碎岩棱角
    sea += s * (1 - s) * (1.2 + 1.8 * cliffFactor) * Math.sin(off * 0.42 + d * 0.31) * (0.45 + cliffFactor);
    const cliffBand = smoothstep(2.8, 7, off) * (1 - smoothstep(10, 26, off));
    sea += cliffFactor * cliffBand * (1.15 * Math.sin(d * 0.62 + off * 0.85) + 0.6 * Math.sin(d * 1.7 + off * 1.25));
    sea += cliffFactor * s * (1 - s) * 0.55 * Math.sin(d * 2.3 + off * 2.1);
  }

  let h = base + (1 - corridor) * (hills + land + sea);

  // 灯塔所在的岬角平台（向外海伸出的一小块高地）
  const dl = Math.hypot((off - LH_OFF) * 0.95, d - LH_D);
  const pad = 1 - smoothstep(5.8, 9.4, dl);
  h = lerp(h, lhBaseY, pad * 0.95);

  return h;
}

function terrainNormal(x: number, d: number): Vec3 {
  const e = 0.35;
  const dhdx = (terrainHeight(x + e, d) - terrainHeight(x - e, d)) / (2 * e);
  const dhdd = (terrainHeight(x, d + e) - terrainHeight(x, d - e)) / (2 * e);
  return normalize3([-dhdx, 1, dhdd]);
}

/** 地表颜色：沙滩、湿沙、海岸草地、岩壁、灯塔平台 */
function terrainColor(x: number, d: number, y: number, off: number, normalY: number): Vec3 {
  const n = fbm2d(x * 0.12, -d * 0.12);
  const n2 = fbm2d(x * 0.45 + 5.1, -d * 0.45 + 2.3);
  const n3 = fbm2d(x * 0.06 + 9.4, -d * 0.06 + 1.2);

  // 沙滩
  let sand = mix3([0.62, 0.5, 0.35], [0.78, 0.64, 0.44], n);
  sand = mix3(sand, [0.5, 0.4, 0.29], smoothstep(0.5, 0.8, n3) * 0.45);
  sand = mix3(sand, [0.84, 0.72, 0.52], smoothstep(0.65, 0.9, n2) * 0.3);

  // 海岸草地（深翡翠绿 + 枯金）
  const grassA = mix3([0.16, 0.27, 0.12], [0.3, 0.42, 0.17], n);
  const grassB: Vec3 = [0.46, 0.43, 0.22];
  let grass = mix3(grassA, grassB, smoothstep(0.48, 0.8, n3) * 0.58);
  grass = mix3(grass, [0.09, 0.18, 0.09], smoothstep(0.52, 0.82, n2) * 0.45);
  grass = mix3(grass, [0.58, 0.5, 0.24], smoothstep(0.72, 0.94, n3) * 0.4);

  let col = mix3(sand, grass, smoothstep(20, 58, d) * (0.78 + 0.22 * smoothstep(0.35, 0.7, n)));

  // 左侧高地：偏暖的干草与灌丛
  if (off < -7) {
    const lf = smoothstep(-7, -36, off);
    col = mix3(col, [0.24, 0.3, 0.17], lf * 0.45);
    col = mix3(col, [0.42, 0.38, 0.23], lf * smoothstep(0.55, 0.85, n2) * 0.4);
  }

  // 陡坡/海崖岩石（带地层纹理）
  const slope = clamp01(1 - normalY);
  let rockBlend = smoothstep(0.14, 0.4, slope);
  if (off > 2.6 && d > 24) rockBlend = Math.max(rockBlend, smoothstep(3.0, 6.4, off) * smoothstep(18, 48, d) * 0.92);
  const strata = 0.5 + 0.5 * Math.sin(y * 1.9 + n * 3.1);
  const rockA: Vec3 = [0.46, 0.31, 0.23];
  const rockB: Vec3 = [0.26, 0.2, 0.2];
  const rockC: Vec3 = [0.64, 0.47, 0.34];
  let rock = mix3(rockB, rockA, strata);
  rock = mix3(rock, rockC, smoothstep(0.68, 0.94, n2) * 0.5);
  rock = mix3(rock, [0.16, 0.14, 0.17], smoothstep(0.45, 0.8, n) * 0.35);
  col = mix3(col, rock, clamp01(rockBlend));

  // 潮线附近的湿沙 / 湿石
  const wet = 1 - smoothstep(WATER_Y + 0.1, WATER_Y + 0.9, y);
  if (y < WATER_Y + 1.2) {
    const wetCol: Vec3 = off > 0 ? [0.21, 0.18, 0.17] : [0.28, 0.23, 0.19];
    col = mix3(col, wetCol, wet * 0.8);
  }

  // 灯塔平台：浅色石面
  const dl = Math.hypot((off - LH_OFF) * 0.95, d - LH_D);
  const pad = 1 - smoothstep(4.8, 9.0, dl);
  col = mix3(col, [0.5, 0.45, 0.39], pad * 0.55);

  return col;
}

/* ------------------------------------------------------------------ */
/* 几何构建                                                            */
/* ------------------------------------------------------------------ */

type MeshData = {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
};

function makeMeshBuilder() {
  const p: number[] = [];
  const n: number[] = [];
  const c: number[] = [];
  const idx: number[] = [];
  return {
    vert(px: number, py: number, pz: number, nx: number, ny: number, nz: number, col: Vec3) {
      const i = p.length / 3;
      p.push(px, py, pz);
      n.push(nx, ny, nz);
      c.push(col[0], col[1], col[2]);
      return i;
    },
    tri(a: number, b: number, d: number) {
      idx.push(a, b, d);
    },
    build(): MeshData {
      return {
        positions: new Float32Array(p),
        normals: new Float32Array(n),
        colors: new Float32Array(c),
        indices: new Uint32Array(idx),
      };
    },
  };
}

function buildTerrainMesh(): MeshData {
  const offsets = [
    -88, -68, -52, -39, -29, -21, -15, -11, -8, -6, -4.6, -3.4, -2.4, -1.5, -0.7, 0,
    0.7, 1.5, 2.3, 3.1, 3.9, 4.8, 5.8, 7, 8.4, 10, 12, 14.5, 17.5, 21, 26, 33, 42, 56, 76, 105,
  ];
  const rows: number[] = [];
  for (let d = -10; d <= 246; d += 1.7) rows.push(d);
  const mb = makeMeshBuilder();
  const cols = offsets.length;
  for (let j = 0; j < rows.length; j++) {
    const d = rows[j];
    const cx = pathX(d);
    for (let i = 0; i < cols; i++) {
      const off = offsets[i];
      const x = cx + off;
      const y = terrainHeight(x, d);
      const normal = terrainNormal(x, d);
      const col = terrainColor(x, d, y, off, normal[1]);
      mb.vert(x, y, -d, normal[0], normal[1], normal[2], col);
    }
  }
  for (let j = 0; j < rows.length - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const e = c + 1;
      mb.tri(a, c, b);
      mb.tri(b, c, e);
    }
  }
  return mb.build();
}

function buildPathMesh(): MeshData {
  const offsets = [-1.22, -0.62, 0, 0.62, 1.22];
  const mb = makeMeshBuilder();
  const rows: number[] = [];
  for (let d = -10; d <= 221; d += 0.9) rows.push(d);
  const cols = offsets.length;
  for (let j = 0; j < rows.length; j++) {
    const d = rows[j];
    const cx = pathX(d);
    for (let i = 0; i < cols; i++) {
      const off = offsets[i];
      const x = cx + off;
      const wobble = 0.03 * (valueNoise(x * 0.9, -d * 0.9) - 0.5);
      const y = terrainHeight(x, d) + 0.05 + (1 - Math.abs(off) / 1.22) * 0.028 + wobble;
      const normal = terrainNormal(x, d);
      const edge = Math.abs(off) / 1.22;
      const n = fbm2d(x * 0.55, -d * 0.55);
      const n2 = fbm2d(x * 1.7 + 3.0, -d * 1.7 - 2.0);
      const plank = 0.5 + 0.5 * Math.sin(d * 5.2 + Math.sin(d * 0.4) * 0.6);
      const gap = smoothstep(0.08, 0.0, Math.abs(Math.sin(d * 2.6)));
      const beach = 1 - smoothstep(24, 56, d);
      const cliff = smoothstep(54, 100, d);
      const sandPath: Vec3 = [lerp(0.58, 0.7, n), lerp(0.46, 0.56, n), lerp(0.32, 0.4, n)];
      sandPath[0] += (n2 - 0.5) * 0.05;
      const woodPath: Vec3 = [lerp(0.34, 0.52, plank), lerp(0.25, 0.4, plank), lerp(0.17, 0.28, plank)];
      const stonePath: Vec3 = [lerp(0.36, 0.48, n), lerp(0.31, 0.41, n), lerp(0.26, 0.34, n)];
      const sandMix = mix3(woodPath, sandPath, smoothstep(0, 0.5, beach));
      let col = mix3(sandMix, stonePath, cliff);
      const gapMix = gap * (1 - beach) * 0.55;
      const gapF = 1 - gapMix * 0.38;
      col = [col[0] * gapF, col[1] * gapF, col[2] * gapF];
      const grainF = 0.4 + 0.6 * (0.86 + n2 * 0.28);
      col = [col[0] * grainF, col[1] * grainF, col[2] * grainF];
      // 路面外缘柔化进周围地表
      const groundCol = terrainColor(x, d, terrainHeight(x, d), off, normal[1]);
      const edgeMix = edge > 0.9 ? 0.72 : edge > 0.45 ? 0.3 : 0;
      col = mix3(col, groundCol, edgeMix);
      mb.vert(x, y, -d, normal[0], normal[1], normal[2], col);
    }
  }
  for (let j = 0; j < rows.length - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const e = c + 1;
      mb.tri(a, c, b);
      mb.tri(b, c, e);
    }
  }
  return mb.build();
}

function pushTube(
  mb: ReturnType<typeof makeMeshBuilder>,
  p0: Vec3,
  p1: Vec3,
  r0: number,
  r1: number,
  seg: number,
  c0: Vec3,
  c1: Vec3,
  seed = 0,
) {
  const axis = normalize3([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
  const ref: Vec3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = normalize3(cross3(ref, axis));
  const v = cross3(axis, u);
  const ring0: number[] = [];
  const ring1: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * TAU;
    const dx = u[0] * Math.cos(a) + v[0] * Math.sin(a);
    const dy = u[1] * Math.cos(a) + v[1] * Math.sin(a);
    const dz = u[2] * Math.cos(a) + v[2] * Math.sin(a);
    const n: Vec3 = normalize3([dx, dy, dz]);
    const jitter = 1 + 0.04 * Math.sin(seed + i * 1.7);
    const col0 = mix3(c0, c1, 0.06 + 0.05 * Math.sin(seed + i));
    ring0.push(mb.vert(p0[0] + dx * r0 * jitter, p0[1] + dy * r0 * jitter, p0[2] + dz * r0 * jitter, n[0], n[1], n[2], col0));
    const col1 = mix3(c0, c1, 0.92 + 0.05 * Math.sin(seed + i * 1.3));
    ring1.push(mb.vert(p1[0] + dx * r1 * jitter, p1[1] + dy * r1 * jitter, p1[2] + dz * r1 * jitter, n[0], n[1], n[2], col1));
  }
  for (let i = 0; i < seg; i++) {
    mb.tri(ring0[i], ring1[i], ring0[i + 1]);
    mb.tri(ring0[i + 1], ring1[i], ring1[i + 1]);
  }
}

function pushDisc(
  mb: ReturnType<typeof makeMeshBuilder>,
  cx: number,
  y: number,
  cz: number,
  rBottom: number,
  rTop: number,
  height: number,
  seg: number,
  c0: Vec3,
  c1: Vec3,
  cap = false,
) {
  const ring0: number[] = [];
  const ring1: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * TAU;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    ring0.push(mb.vert(cx + dx * rBottom, y, cz + dz * rBottom, dx, 0.18, dz, c0));
    ring1.push(mb.vert(cx + dx * rTop, y + height, cz + dz * rTop, dx, 0.18, dz, c1));
  }
  for (let i = 0; i < seg; i++) {
    mb.tri(ring0[i], ring1[i], ring0[i + 1]);
    mb.tri(ring0[i + 1], ring1[i], ring1[i + 1]);
  }
  if (cap && rTop > 0.001) {
    const center = mb.vert(cx, y + height, cz, 0, 1, 0, c1);
    for (let i = 0; i < seg; i++) mb.tri(center, ring1[i], ring1[i + 1]);
  }
}

function pushBlob(
  mb: ReturnType<typeof makeMeshBuilder>,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  stacks: number,
  slices: number,
  seed: number,
  palette: { dark: Vec3; mid: Vec3; light: Vec3; warm: Vec3 },
) {
  const grid: number[][] = [];
  for (let s = 0; s <= stacks; s++) {
    const theta = (s / stacks) * Math.PI;
    const row: number[] = [];
    const sy = Math.cos(theta);
    const sr = Math.sin(theta);
    for (let k = 0; k <= slices; k++) {
      const phi = (k / slices) * TAU;
      const jitter = 1 + 0.2 * Math.sin(seed + s * 1.9 + k * 2.3) + 0.13 * Math.sin(seed * 2 + k * 1.3 - s * 0.7)
        + 0.08 * Math.sin(s * 4.1 + k * 3.7 + seed) + 0.04 * Math.sin(k * 9.1 + s * 2.7);
      const px = cx + sr * Math.cos(phi) * rx * jitter;
      const py = cy + sy * ry * jitter;
      const pz = cz + sr * Math.sin(phi) * rz * jitter;
      const nrm = normalize3([(sr * Math.cos(phi)) / rx, sy / ry, (sr * Math.sin(phi)) / rz]);
      const up = clamp01(sy * 0.5 + 0.5);
      const noise = 0.5 + 0.5 * Math.sin(px * 2.7 + py * 1.9 + pz * 2.1 + seed);
      let col = mix3(palette.dark, palette.mid, clamp01(0.25 + noise * 0.6));
      col = mix3(col, palette.light, clamp01((up - 0.35) * 0.9 + noise * 0.14));
      if (noise > 0.72 && up > 0.45) col = mix3(col, palette.warm, (noise - 0.72) * 1.6);
      row.push(mb.vert(px, py, pz, nrm[0], nrm[1], nrm[2], col));
    }
    grid.push(row);
  }
  for (let s = 0; s < stacks; s++) {
    for (let k = 0; k < slices; k++) {
      const a = grid[s][k];
      const b = grid[s][k + 1];
      const c = grid[s + 1][k];
      const d = grid[s + 1][k + 1];
      mb.tri(a, c, b);
      mb.tri(b, c, d);
    }
  }
}

function buildRockMesh(): MeshData {
  const mb = makeMeshBuilder();
  const palette = {
    dark: [0.26, 0.2, 0.18] as Vec3,
    mid: [0.5, 0.38, 0.29] as Vec3,
    light: [0.72, 0.56, 0.4] as Vec3,
    warm: [0.8, 0.6, 0.4] as Vec3,
  };
  pushBlob(mb, 0, 0.5, 0, 1.0, 0.82, 0.92, 7, 12, 4.2, palette);
  return mb.build();
}

/** 海岸/岛屿山脉 */
function buildMountainMesh(spec: {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  cols: number;
  rows: number;
  baseY: number;
  peaks: { x: number; z: number; h: number; rx: number; rz: number }[];
  rockLow: Vec3;
  rockHigh: Vec3;
  grassTint: Vec3;
  snow: Vec3;
  snowline: number;
  noiseSeed: number;
}): MeshData {
  const mb = makeMeshBuilder();
  const { x0, x1, z0, z1, cols, rows, baseY, peaks, rockLow, rockHigh, grassTint, snow, snowline, noiseSeed } = spec;
  const heightAt = (x: number, z: number) => {
    let mh = 0;
    for (const p of peaks) {
      const dx = (x - p.x) / p.rx;
      const dz = (z - p.z) / p.rz;
      const q = dx * dx + dz * dz;
      if (q < 1) {
        const v = p.h * Math.pow(1 - q, 1.35);
        if (v > mh) mh = v;
      }
    }
    const ex = smoothstep(x0, x0 + (x1 - x0) * 0.08, x) * (1 - smoothstep(x1 - (x1 - x0) * 0.08, x1, x));
    const ez = smoothstep(z0, z0 + (z1 - z0) * 0.22, z) * (1 - smoothstep(z1 - (z1 - z0) * 0.22, z1, z));
    mh *= ex * ez;
    mh *= 0.88 + 0.14 * Math.sin(x * 0.065 + z * 0.05 + noiseSeed);
    return baseY + mh;
  };
  const grid: number[][] = [];
  for (let j = 0; j <= rows; j++) {
    const z = lerp(z0, z1, j / rows);
    const row: number[] = [];
    for (let i = 0; i <= cols; i++) {
      const x = lerp(x0, x1, i / cols);
      const y = heightAt(x, z);
      const e = 2.2;
      const hx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e);
      const hz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
      const nrm = normalize3([-hx, 1, -hz]);
      const heightFrac = clamp01((y - baseY) / 65);
      const noise = 0.5 + 0.5 * Math.sin(x * 0.045 + z * 0.037 + noiseSeed);
      let col = mix3(rockLow, rockHigh, clamp01(heightFrac * 0.85 + noise * 0.3));
      col = mix3(col, grassTint, clamp01((nrm[1] - 0.72) * 3.0) * 0.55);
      const snowMask = smoothstep(snowline, snowline + 24, y + 12 * Math.sin(x * 0.03 + z * 0.04 + noiseSeed));
      col = mix3(col, snow, snowMask * (0.7 + 0.3 * noise));
      row.push(mb.vert(x, y, z, nrm[0], nrm[1], nrm[2], col));
    }
    grid.push(row);
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = grid[j][i];
      const b = grid[j][i + 1];
      const c = grid[j + 1][i];
      const d = grid[j + 1][i + 1];
      mb.tri(a, c, b);
      mb.tri(b, c, d);
    }
  }
  return mb.build();
}

function buildWaterMesh(): MeshData {
  const x0 = -320;
  const x1 = 1600;
  const zNear = 18;
  const zFar = -2300;
  const mb = makeMeshBuilder();
  const v0 = mb.vert(x0, WATER_Y, zNear, 0, 1, 0, [1, 1, 1]);
  const v1 = mb.vert(x1, WATER_Y, zNear, 0, 1, 0, [1, 1, 1]);
  const v2 = mb.vert(x0, WATER_Y, zFar, 0, 1, 0, [1, 1, 1]);
  const v3 = mb.vert(x1, WATER_Y, zFar, 0, 1, 0, [1, 1, 1]);
  mb.tri(v0, v2, v1);
  mb.tri(v1, v2, v3);
  return mb.build();
}

/** 岸边泡沫带：沿地形与水面的交线生成一条贴水面的条带（带真实 UV） */
function buildFoamMesh(): { positions: Float32Array; uvs: Float32Array; indices: Uint32Array } {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const rows: number[] = [];
  for (let d = -8; d <= 244; d += 1.5) rows.push(d);
  const cols = 5;
  for (let j = 0; j < rows.length; j++) {
    const d = rows[j];
    const cx = pathX(d);
    let shoreOff = 14;
    let found = false;
    for (let off = 2.2; off < 84; off += 0.5) {
      const h = terrainHeight(cx + off, d);
      if (h <= WATER_Y) {
        let lo = off - 0.5;
        let hi = off;
        for (let k = 0; k < 8; k++) {
          const mid = (lo + hi) * 0.5;
          if (terrainHeight(cx + mid, d) > WATER_Y) lo = mid;
          else hi = mid;
        }
        shoreOff = (lo + hi) * 0.5;
        found = true;
        break;
      }
    }
    if (!found) shoreOff = 16 + 2 * Math.sin(d * 0.1);
    const width = 4.2 + 1.1 * Math.sin(d * 0.21) + 0.5 * Math.sin(d * 0.53 + 1.0);
    for (let i = 0; i < cols; i++) {
      const u = i / (cols - 1);
      const off = shoreOff - 0.3 + u * width;
      pos.push(cx + off, WATER_Y + 0.055 - u * 0.02, -d);
      uv.push(u, d * 0.18);
    }
  }
  for (let j = 0; j < rows.length - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const e = c + 1;
      idx.push(a, b, c, b, e, c);
    }
  }
  // 海蚀柱脚下的环形浪花
  const ringSeg = 28;
  const ringCols = 3;
  for (const [d, off, sx] of SEA_STACKS) {
    const cxs = pathX(d) + off;
    const czs = -d;
    const r0 = sx * 0.72;
    const r1 = sx * 1.68;
    const base = pos.length / 3;
    for (let j = 0; j < ringSeg; j++) {
      const a = (j / ringSeg) * TAU;
      for (let i = 0; i < ringCols; i++) {
        const u = i / (ringCols - 1);
        const rr = lerp(r0, r1, u);
        pos.push(cxs + Math.cos(a) * rr, WATER_Y + 0.06, czs + Math.sin(a) * rr * 0.92);
        uv.push(u, a * sx * 0.28);
      }
    }
    for (let j = 0; j < ringSeg; j++) {
      const j2 = (j + 1) % ringSeg;
      for (let i = 0; i < ringCols - 1; i++) {
        const a = base + j * ringCols + i;
        const b = a + 1;
        const c = base + j2 * ringCols + i;
        const e = c + 1;
        idx.push(a, b, c, b, e, c);
      }
    }
  }
  return { positions: new Float32Array(pos), uvs: new Float32Array(uv), indices: new Uint32Array(idx) };
}

/** 灯塔 + 守塔人小屋 */
function buildLighthouseMesh(): MeshData {
  const mb = makeMeshBuilder();
  const cx = lhWorldX;
  const cz = lhWorldZ;
  const by = lhBaseY;

  const cream: Vec3 = [0.8, 0.74, 0.64];
  const creamHi: Vec3 = [0.94, 0.87, 0.74];
  const red: Vec3 = [0.62, 0.2, 0.15];
  const redHi: Vec3 = [0.8, 0.32, 0.22];
  const darkIron: Vec3 = [0.11, 0.12, 0.15];
  const ironHi: Vec3 = [0.24, 0.25, 0.29];
  const stone: Vec3 = [0.38, 0.34, 0.3];
  const stoneHi: Vec3 = [0.54, 0.47, 0.39];
  const glass: Vec3 = [1.15, 0.98, 0.62];
  const glassDim: Vec3 = [0.62, 0.52, 0.34];

  const addQuad = (p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, n: Vec3, c: Vec3) => {
    const a = mb.vert(p0[0], p0[1], p0[2], n[0], n[1], n[2], c);
    const b = mb.vert(p1[0], p1[1], p1[2], n[0], n[1], n[2], c);
    const cc = mb.vert(p2[0], p2[1], p2[2], n[0], n[1], n[2], c);
    const d = mb.vert(p3[0], p3[1], p3[2], n[0], n[1], n[2], c);
    mb.tri(a, b, cc);
    mb.tri(a, cc, d);
  };
  const addTri = (p0: Vec3, p1: Vec3, p2: Vec3, n: Vec3, c: Vec3) => {
    const a = mb.vert(p0[0], p0[1], p0[2], n[0], n[1], n[2], c);
    const b = mb.vert(p1[0], p1[1], p1[2], n[0], n[1], n[2], c);
    const cc = mb.vert(p2[0], p2[1], p2[2], n[0], n[1], n[2], c);
    mb.tri(a, b, cc);
  };

  // 石砌基座（两层台阶）
  pushDisc(mb, cx, by - 0.12, cz, 3.75, 3.55, 0.6, 20, stone, stoneHi, true);
  pushDisc(mb, cx, by + 0.48, cz, 2.75, 2.55, 0.36, 20, mix3(stone, stoneHi, 0.4), stoneHi, true);

  // 塔身（下宽上窄，奶油白 + 朱红环带）
  const seg = 20;
  const levels = [
    { y: by + 0.8, r: 2.34, col: cream },
    { y: by + 2.1, r: 2.2, col: cream },
    { y: by + 2.16, r: 2.2, col: red },
    { y: by + 3.95, r: 2.02, col: red },
    { y: by + 4.03, r: 2.0, col: cream },
    { y: by + 6.05, r: 1.8, col: cream },
    { y: by + 6.11, r: 1.8, col: red },
    { y: by + 7.85, r: 1.62, col: red },
    { y: by + 7.94, r: 1.6, col: cream },
    { y: by + 9.5, r: 1.46, col: cream },
  ];
  for (let l = 0; l < levels.length - 1; l++) {
    const a = levels[l];
    const b = levels[l + 1];
    const isBand = a.col === red;
    const hi = isBand ? redHi : creamHi;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU;
      const a1 = ((i + 1) / seg) * TAU;
      const dx0 = Math.cos(a0);
      const dz0 = Math.sin(a0);
      const dx1 = Math.cos(a1);
      const dz1 = Math.sin(a1);
      const n0 = normalize3([dx0, 0.07, dz0]);
      const n1 = normalize3([dx1, 0.07, dz1]);
      // 朝向落日方向（+x,-z）的砖面略亮，背光面压暗
      const sunSide = clamp01(0.5 + 0.5 * (dx0 * 0.5 - dz0 * 0.83));
      const base0 = mix3(a.col, hi, 0.12 + 0.3 * sunSide + 0.06 * Math.sin(i * 1.7));
      const base1 = mix3(a.col, hi, 0.12 + 0.3 * clamp01(0.5 + 0.5 * (dx1 * 0.5 - dz1 * 0.83)));
      const v0 = mb.vert(cx + dx0 * a.r, a.y, cz + dz0 * a.r, n0[0], n0[1], n0[2], base0);
      const v1 = mb.vert(cx + dx1 * a.r, a.y, cz + dz1 * a.r, n1[0], n1[1], n1[2], base1);
      const v2 = mb.vert(cx + dx0 * b.r, b.y, cz + dz0 * b.r, n0[0], n0[1], n0[2], base0);
      const v3 = mb.vert(cx + dx1 * b.r, b.y, cz + dz1 * b.r, n1[0], n1[1], n1[2], base1);
      mb.tri(v0, v2, v1);
      mb.tri(v1, v2, v3);
    }
  }
  // 塔身腰线（细石环）
  for (const d of [{ y: by + 2.1, r: 2.22 }, { y: by + 4.0, r: 2.02 }, { y: by + 6.05, r: 1.82 }, { y: by + 9.46, r: 1.5 }]) {
    pushDisc(mb, cx, d.y, cz, d.r + 0.07, d.r + 0.05, 0.13, seg, mix3(cream, creamHi, 0.5), creamHi, true);
  }
  // 小窗（朝向镜头与海面一侧），带窗框和暖光
  const towerWindows: [number, number, number][] = [
    [-0.62, by + 2.5, 2.14],
    [0.2, by + 4.5, 1.96],
    [-0.3, by + 6.2, 1.78],
    [0.55, by + 7.4, 1.66],
  ];
  for (let k = 0; k < towerWindows.length; k++) {
    const [aOff, wy, rr] = towerWindows[k];
    const a = Math.PI / 2 + aOff;
    const nx = Math.cos(a);
    const nz = Math.sin(a);
    const tx = -nz;
    const tz = nx;
    const wx = cx + nx * (rr + 0.035);
    const wz = cz + nz * (rr + 0.035);
    const halfW = 0.18;
    const halfH = 0.32;
    // 窗框
    addQuad(
      [wx - tx * (halfW + 0.07), wy - halfH - 0.07, wz - tz * (halfW + 0.07)],
      [wx + tx * (halfW + 0.07), wy - halfH - 0.07, wz + tz * (halfW + 0.07)],
      [wx + tx * (halfW + 0.07), wy + halfH + 0.07, wz + tz * (halfW + 0.07)],
      [wx - tx * (halfW + 0.07), wy + halfH + 0.07, wz - tz * (halfW + 0.07)],
      [nx, 0, nz],
      darkIron,
    );
    const gl = k === 0 ? glassDim : glass;
    addQuad(
      [wx - tx * halfW + nx * 0.02, wy - halfH, wz - tz * halfW + nz * 0.02],
      [wx + tx * halfW + nx * 0.02, wy - halfH, wz + tz * halfW + nz * 0.02],
      [wx + tx * halfW + nx * 0.02, wy + halfH, wz + tz * halfW + nz * 0.02],
      [wx - tx * halfW + nx * 0.02, wy + halfH, wz - tz * halfW + nz * 0.02],
      [nx, 0, nz],
      gl,
    );
    // 窗台
    pushTube(mb, [wx - tx * (halfW + 0.1), wy - halfH - 0.09, wz - tz * (halfW + 0.1)], [wx + tx * (halfW + 0.1), wy - halfH - 0.09, wz + tz * (halfW + 0.1)], 0.045, 0.045, 4, stoneHi, stoneHi, k);
  }

  // 观景平台 + 牛腿支撑
  const galY = by + 9.5;
  pushDisc(mb, cx, galY, cz, 2.22, 2.12, 0.34, 20, darkIron, ironHi, true);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    pushTube(mb, [cx + ca * 1.48, galY - 0.85, cz + sa * 1.48], [cx + ca * 2.08, galY - 0.02, cz + sa * 2.08], 0.055, 0.045, 4, darkIron, ironHi, i);
  }
  // 栏杆
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const px = cx + Math.cos(a) * 2.08;
    const pz = cz + Math.sin(a) * 2.08;
    pushTube(mb, [px, galY + 0.3, pz], [px, galY + 1.0, pz], 0.04, 0.035, 4, darkIron, ironHi, i);
  }
  for (const ry of [galY + 0.66, galY + 1.0]) {
    for (let i = 0; i < 32; i++) {
      const a0 = (i / 32) * TAU;
      const a1 = ((i + 1) / 32) * TAU;
      pushTube(
        mb,
        [cx + Math.cos(a0) * 2.08, ry, cz + Math.sin(a0) * 2.08],
        [cx + Math.cos(a1) * 2.08, ry, cz + Math.sin(a1) * 2.08],
        0.034,
        0.034,
        4,
        darkIron,
        ironHi,
        i * 1.3 + ry,
      );
    }
  }
  // 灯室：深色底座 + 暖光玻璃
  const lantY = galY + 0.34;
  pushDisc(mb, cx, lantY, cz, 1.4, 1.32, 0.28, 18, darkIron, ironHi, true);
  pushDisc(mb, cx, lantY + 0.28, cz, 1.18, 1.18, 1.65, 16, glass, [1.35, 1.18, 0.82], false);
  // 灯室竖框
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    const px = cx + Math.cos(a) * 1.22;
    const pz = cz + Math.sin(a) * 1.22;
    pushTube(mb, [px, lantY + 0.26, pz], [px, lantY + 1.94, pz], 0.062, 0.055, 4, darkIron, ironHi, i);
  }
  // 灯室顶环 + 穹顶
  pushDisc(mb, cx, lantY + 1.92, cz, 1.62, 1.55, 0.2, 18, darkIron, ironHi, true);
  pushTube(mb, [cx, lantY + 2.12, cz], [cx, lantY + 2.7, cz], 1.52, 1.02, 18, red, redHi, 2.2);
  pushTube(mb, [cx, lantY + 2.7, cz], [cx, lantY + 3.22, cz], 1.02, 0.3, 18, redHi, darkIron, 3.2);
  pushTube(mb, [cx, lantY + 3.22, cz], [cx, lantY + 3.75, cz], 0.13, 0.1, 8, darkIron, ironHi, 4.2);
  pushDisc(mb, cx, lantY + 3.7, cz, 0.24, 0.14, 0.18, 10, darkIron, ironHi, true);
  // 灯芯（高亮，供泛光）
  pushDisc(mb, cx, lantY + 0.45, cz, 0.36, 0.3, 1.15, 10, [1.7, 1.45, 0.95], [1.9, 1.65, 1.1], true);

  // ---------- 守塔人小屋 ----------
  const hx = cx - 4.7;
  const hz = cz + 1.9;
  const hy = lhBaseY - 0.02;
  const wall: Vec3 = [0.74, 0.68, 0.58];
  const wallHi: Vec3 = [0.9, 0.82, 0.68];
  const wallSide: Vec3 = [0.62, 0.56, 0.48];
  const roof: Vec3 = [0.44, 0.19, 0.14];
  const roofHi: Vec3 = [0.68, 0.33, 0.21];
  const timber: Vec3 = [0.2, 0.14, 0.1];
  const timberHi: Vec3 = [0.34, 0.24, 0.16];
  const warmPane: Vec3 = [1.28, 0.9, 0.42];
  const hw = 2.05;
  const hd = 1.7;
  const hh = 2.2;
  const eaveY = hy + hh;
  const ridgeY = eaveY + 1.18;

  // 石基与墙体（留出屋顶挑檐的位置）
  pushDisc(mb, hx, hy - 0.05, hz, 2.55, 2.5, 0.42, 4, stone, stoneHi, true);
  addQuad([hx - hw, hy, hz + hd], [hx + hw, hy, hz + hd], [hx + hw, eaveY, hz + hd], [hx - hw, eaveY, hz + hd], [0, 0, 1], wallHi);
  addQuad([hx + hw, hy, hz - hd], [hx - hw, hy, hz - hd], [hx - hw, eaveY, hz - hd], [hx + hw, eaveY, hz - hd], [0, 0, -1], wallSide);
  addQuad([hx + hw, hy, hz + hd], [hx + hw, hy, hz - hd], [hx + hw, eaveY, hz - hd], [hx + hw, eaveY, hz + hd], [1, 0, 0], mix3(wall, wallHi, 0.55));
  addQuad([hx - hw, hy, hz - hd], [hx - hw, hy, hz + hd], [hx - hw, eaveY, hz + hd], [hx - hw, eaveY, hz - hd], [-1, 0, 0], wallSide);
  // 两侧山墙（三角形）
  addTri([hx + hw, eaveY, hz - hd], [hx + hw, eaveY, hz + hd], [hx + hw, ridgeY, hz], [1, 0.15, 0], mix3(wall, wallHi, 0.55));
  addTri([hx - hw, eaveY, hz + hd], [hx - hw, eaveY, hz - hd], [hx - hw, ridgeY, hz], [-1, 0.15, 0], wallSide);

  // 墙脚石条、木构架
  for (const x of [hx - hw, hx + hw]) {
    for (const z of [hz - hd, hz + hd]) {
      pushTube(mb, [x * 0.999 + hx * 0.001, hy + 0.02, z + Math.sign(z - hz) * 0.02], [x, eaveY - 0.02, z + Math.sign(z - hz) * 0.02], 0.085, 0.075, 4, timber, timberHi, x + z);
    }
  }
  // 正面横梁与山墙木饰
  pushTube(mb, [hx - hw - 0.04, eaveY - 0.06, hz + hd + 0.05], [hx + hw + 0.04, eaveY - 0.06, hz + hd + 0.05], 0.075, 0.075, 4, timber, timberHi, 1.1);
  pushTube(mb, [hx, eaveY + 0.05, hz + hd + 0.05], [hx, ridgeY - 0.05, hz + hd + 0.05], 0.06, 0.06, 4, timber, timberHi, 2.2);

  // 屋顶：两坡各带厚度挑檐
  const eaveZ = hd + 0.34;
  const ridgeL: Vec3 = [hx - hw - 0.34, ridgeY + 0.08, hz];
  const ridgeR: Vec3 = [hx + hw + 0.34, ridgeY + 0.08, hz];
  const nRoofFront = normalize3([0, 1, 0.78]);
  const nRoofBack = normalize3([0, 1, -0.78]);
  const rx0 = hx - hw - 0.34;
  const rx1 = hx + hw + 0.34;
  // 前坡（+z）
  addQuad([rx0, eaveY - 0.09, hz + eaveZ], [rx1, eaveY - 0.09, hz + eaveZ], ridgeR, ridgeL, nRoofFront, mix3(roof, roofHi, 0.35));
  // 后坡（-z）
  addQuad([rx1, eaveY - 0.09, hz - eaveZ], [rx0, eaveY - 0.09, hz - eaveZ], ridgeL, ridgeR, nRoofBack, roof);
  // 檐口封边
  addQuad([rx0, eaveY - 0.22, hz + eaveZ], [rx1, eaveY - 0.22, hz + eaveZ], [rx1, eaveY - 0.09, hz + eaveZ], [rx0, eaveY - 0.09, hz + eaveZ], [0, -0.2, 1], timber);
  addQuad([rx1, eaveY - 0.22, hz - eaveZ], [rx0, eaveY - 0.22, hz - eaveZ], [rx0, eaveY - 0.09, hz - eaveZ], [rx1, eaveY - 0.09, hz - eaveZ], [0, -0.2, -1], timber);
  // 屋脊瓦条
  pushTube(mb, [rx0, ridgeY + 0.14, hz], [rx1, ridgeY + 0.14, hz], 0.12, 0.12, 6, redHi, roofHi, 7.7);
  // 屋面木瓦线（沿坡面的细横条）
  for (let k = 0; k < 4; k++) {
    const t = 0.18 + k * 0.21;
    const y = lerp(eaveY - 0.04, ridgeY + 0.04, t);
    const zf = hz + lerp(eaveZ - 0.02, 0.04, t);
    const zb = hz - lerp(eaveZ - 0.02, 0.04, t);
    pushTube(mb, [rx0 + 0.05, y, zf], [rx1 - 0.05, y, zf], 0.035, 0.035, 4, mix3(roof, roofHi, 0.55), roofHi, 9 + k);
    pushTube(mb, [rx0 + 0.05, y, zb], [rx1 - 0.05, y, zb], 0.035, 0.035, 4, roof, roofHi, 13 + k);
  }

  // 正门（木门 + 门框 + 台阶）
  const doorX = hx - 0.62;
  const dz0 = hz + hd + 0.07;
  addQuad([doorX - 0.52, hy + 0.04, dz0], [doorX + 0.52, hy + 0.04, dz0], [doorX + 0.52, hy + 1.72, dz0], [doorX - 0.52, hy + 1.72, dz0], [0, 0, 1], timberHi);
  addQuad([doorX - 0.42, hy + 0.12, dz0 + 0.045], [doorX + 0.42, hy + 0.12, dz0 + 0.045], [doorX + 0.42, hy + 1.62, dz0 + 0.045], [doorX - 0.42, hy + 1.62, dz0 + 0.045], [0, 0, 1], timber);
  // 门板竖条与把手
  for (const ox of [-0.2, 0, 0.2]) {
    pushTube(mb, [doorX + ox, hy + 0.16, dz0 + 0.085], [doorX + ox, hy + 1.58, dz0 + 0.085], 0.025, 0.025, 4, [0.28, 0.19, 0.13], timberHi, ox + 5);
  }
  pushDisc(mb, doorX + 0.28, hy + 0.95, dz0 + 0.12, 0.055, 0.055, 0.07, 8, [0.72, 0.52, 0.22], [0.85, 0.66, 0.32], true);
  // 门前石阶
  pushDisc(mb, doorX, hy - 0.02, hz + hd + 0.5, 0.85, 0.75, 0.18, 12, stone, stoneHi, true);

  // 正面暖光窗（带窗框、窗棂、窗台与花箱）
  const winX = hx + 1.02;
  const winY = hy + 1.38;
  const wzf = hz + hd + 0.065;
  const addWindow = (wx: number, wy: number, wzf2: number, nx: number, nz: number, face: 'z' | 'x', lit: Vec3, s: number) => {
    if (face === 'z') {
      const tx = 1;
      addQuad([wx - 0.46 * s, wy - 0.56 * s, wzf2], [wx + 0.46 * s, wy - 0.56 * s, wzf2], [wx + 0.46 * s, wy + 0.56 * s, wzf2], [wx - 0.46 * s, wy + 0.56 * s, wzf2], [nx, 0, nz], timber);
      addQuad([wx - 0.36 * s, wy - 0.46 * s, wzf2 + 0.02], [wx + 0.36 * s, wy - 0.46 * s, wzf2 + 0.02], [wx + 0.36 * s, wy + 0.46 * s, wzf2 + 0.02], [wx - 0.36 * s, wy + 0.46 * s, wzf2 + 0.02], [nx, 0, nz], lit);
      pushTube(mb, [wx, wy - 0.46 * s, wzf2 + 0.05], [wx, wy + 0.46 * s, wzf2 + 0.05], 0.04, 0.04, 4, timber, timberHi, 1 + tx);
      pushTube(mb, [wx - 0.36 * s, wy, wzf2 + 0.05], [wx + 0.36 * s, wy, wzf2 + 0.05], 0.04, 0.04, 4, timber, timberHi, 2 + tx);
      pushTube(mb, [wx - 0.5 * s, wy - 0.6 * s, wzf2 + 0.06], [wx + 0.5 * s, wy - 0.6 * s, wzf2 + 0.06], 0.07, 0.07, 4, stoneHi, stoneHi, 3 + tx);
      pushTube(mb, [wx - 0.46 * s, wy - 0.68 * s, wzf2 + 0.12], [wx + 0.46 * s, wy - 0.68 * s, wzf2 + 0.12], 0.12, 0.1, 6, [0.28, 0.22, 0.16], [0.4, 0.3, 0.2], 4 + tx);
      for (let f = 0; f < 5; f++) {
        const fx = wx + (-0.34 + f * 0.17) * s;
        pushDisc(mb, fx, wy - 0.56 * s, wzf2 + 0.14, 0.09, 0.07, 0.14, 6, f % 2 ? [0.95, 0.42, 0.34] : [0.98, 0.76, 0.38], [1.0, 0.86, 0.5], true);
      }
    } else {
      addQuad([wzf2, wy - 0.56 * s, wx - 0.46 * s], [wzf2, wy - 0.56 * s, wx + 0.46 * s], [wzf2, wy + 0.56 * s, wx + 0.46 * s], [wzf2, wy + 0.56 * s, wx - 0.46 * s], [nx, 0, nz], timber);
      addQuad([wzf2 + nx * 0.02, wy - 0.46 * s, wx - 0.36 * s], [wzf2 + nx * 0.02, wy - 0.46 * s, wx + 0.36 * s], [wzf2 + nx * 0.02, wy + 0.46 * s, wx + 0.36 * s], [wzf2 + nx * 0.02, wy + 0.46 * s, wx - 0.36 * s], [nx, 0, nz], lit);
      pushTube(mb, [wzf2 + nx * 0.05, wy - 0.46 * s, wx], [wzf2 + nx * 0.05, wy + 0.46 * s, wx], 0.04, 0.04, 4, timber, timberHi, 5);
      pushTube(mb, [wzf2 + nx * 0.05, wy, wx - 0.36 * s], [wzf2 + nx * 0.05, wy, wx + 0.36 * s], 0.04, 0.04, 4, timber, timberHi, 6);
    }
  };
  addWindow(winX, winY, wzf, 0, 1, 'z', warmPane, 1);
  addWindow(hz + hd + 0.02, winY + 0.02, hx + hw, 1, 0, 'x', warmPane, 0.92);
  // 山墙小圆窗
  pushDisc(mb, hx, eaveY + 0.55, hz + hd + 0.02, 0.22, 0.22, 0.06, 10, [1.0, 0.74, 0.36], [1.28, 0.95, 0.5], true);
  // 烟囱（带帽）
  const chx = hx - 1.22;
  const chz = hz - 0.35;
  pushTube(mb, [chx, eaveY + 0.5, chz], [chx, ridgeY + 0.62, chz], 0.27, 0.23, 8, stone, stoneHi, 4.4);
  pushDisc(mb, chx, ridgeY + 0.6, chz, 0.36, 0.3, 0.18, 10, stoneHi, stone, true);

  return mb.build();
}

/** 悬崖边的木栅栏 */
function buildFenceMesh(): MeshData {
  const mb = makeMeshBuilder();
  const wood: Vec3 = [0.34, 0.27, 0.2];
  const woodHi: Vec3 = [0.52, 0.41, 0.29];
  const postD: number[] = [];
  for (let d = 74; d <= 214; d += 3.1) postD.push(d);
  const off = 2.42;
  const posts: { x: number; y: number; z: number }[] = [];
  for (const d of postD) {
    const x = pathX(d) + off;
    const y = terrainHeight(x, d);
    const z = -d;
    posts.push({ x, y, z });
    pushTube(mb, [x, y - 0.1, z], [x, y + 1.02, z], 0.085, 0.07, 5, wood, woodHi, d);
  }
  for (let i = 0; i < posts.length - 1; i++) {
    const a = posts[i];
    const b = posts[i + 1];
    for (const h of [0.58, 0.94]) {
      pushTube(mb, [a.x, a.y + h, a.z], [b.x, b.y + h, b.z], 0.045, 0.045, 4, wood, woodHi, i + h);
    }
  }
  return mb.build();
}

/** 光束网格：沿 +X 延伸的十字交叉双面片 */
function buildBeamMesh(): { positions: Float32Array; uvs: Float32Array; indices: Uint32Array } {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const x0 = 1.5;
  const x1 = 86;
  const r0 = 0.16;
  const r1 = 5.2;
  // 垂直面
  const a = pos.length / 3;
  pos.push(x0, -r0, 0, x1, -r1, 0, x1, r1, 0, x0, r0, 0);
  uv.push(0, 0, 1, 0, 1, 1, 0, 1);
  idx.push(a, a + 1, a + 2, a, a + 2, a + 3);
  // 水平面
  const b = pos.length / 3;
  pos.push(x0, 0, -r0, x1, 0, -r1, x1, 0, r1, x0, 0, r0);
  uv.push(0, 0, 1, 0, 1, 1, 0, 1);
  idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  return { positions: new Float32Array(pos), uvs: new Float32Array(uv), indices: new Uint32Array(idx) };
}

function buildGlowQuad(): { positions: Float32Array; indices: Uint32Array } {
  const positions = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
  const indices = new Uint32Array([0, 2, 1, 1, 2, 3]);
  return { positions, indices };
}

/* ------------------------------------------------------------------ */
/* Canvas 贴图：草叶 / 野花 / 海岸松 / 橄榄树                           */
/* ------------------------------------------------------------------ */

function canvas2d(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}

function softPuff(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: Vec3, alpha: number) {
  g.save();
  g.translate(x, y);
  g.scale(rx, ry);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  grad.addColorStop(0, rgba(color, alpha));
  grad.addColorStop(0.5, rgba(color, alpha * 0.5));
  grad.addColorStop(1, rgba(color, 0));
  g.fillStyle = grad;
  g.beginPath();
  g.arc(0, 0, 1, 0, TAU);
  g.fill();
  g.restore();
}

function makeGrassTexture(seed: number, withFlowers: boolean) {
  const w = 512;
  const h = 256;
  const { c, g } = canvas2d(w, h);
  const r = mulberry32(seed);
  // 底部保留 10px 透明边距，避免 mipmap/CLAMP 采样出横向亮线
  g.clearRect(0, 0, w, h);
  softPuff(g, w * 0.5, h - 20, w * 0.4, 18, [0.015, 0.035, 0.02], 0.55);
  const baseCols: Vec3[] = [[0.035, 0.085, 0.045], [0.05, 0.115, 0.055], [0.075, 0.145, 0.06]];
  const tipCols: Vec3[] = [
    [0.16, 0.28, 0.11],
    [0.24, 0.34, 0.13],
    [0.36, 0.4, 0.16],
    [0.5, 0.46, 0.2],
    [0.66, 0.56, 0.28],
    [0.78, 0.66, 0.36],
    [0.2, 0.32, 0.14],
  ];
  const drawBlade = (x0: number, height: number, lean: number, width: number, bright: number) => {
    const baseY = h - 12;
    const ctrlX = x0 + lean * 0.3;
    const ctrlY = baseY - height * 0.62;
    const ex = x0 + lean;
    const ey = baseY - height;
    const grad = g.createLinearGradient(x0, baseY, ex, ey);
    const c0 = baseCols[Math.floor(r() * baseCols.length)];
    const c1 = tipCols[Math.min(tipCols.length - 1, Math.floor(r() * tipCols.length * 0.75 + bright * 0.25 * tipCols.length))];
    grad.addColorStop(0, rgba(c0, 1));
    grad.addColorStop(0.55, rgba(mix3(c0, c1, 0.55), 1));
    grad.addColorStop(1, rgba(c1, 1));
    g.strokeStyle = grad;
    g.lineCap = 'round';
    g.globalAlpha = 0.82 + r() * 0.18;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x0, baseY);
    g.quadraticCurveTo(ctrlX, ctrlY, ex, ey);
    g.stroke();
    if (r() < 0.28) {
      g.strokeStyle = 'rgba(255,214,140,0.2)';
      g.lineWidth = Math.max(0.8, width * 0.32);
      g.beginPath();
      g.moveTo(x0 + width * 0.35, baseY - 2);
      g.quadraticCurveTo(ctrlX + width * 0.35, ctrlY, ex + width * 0.25, ey + 2);
      g.stroke();
    }
    if (r() < 0.1) {
      g.strokeStyle = 'rgba(226,190,116,0.85)';
      g.lineWidth = 1.4;
      for (let k = 0; k < 5; k++) {
        const px = ex + (r() - 0.5) * 9;
        const py = ey - r() * 18;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + (r() - 0.5) * 6, py - 6 - r() * 9);
        g.stroke();
      }
    }
  };
  const blades = 122;
  const order: number[] = [];
  for (let i = 0; i < blades; i++) order.push(r());
  // 后层深色高草
  for (let i = 0; i < 44; i++) {
    const t = (i + r()) / 44;
    const x0 = w * 0.5 + (t - 0.5) * w * 0.66;
    const hh = (84 + r() * 112) * (0.62 + 0.42 * Math.sin(t * Math.PI));
    drawBlade(x0, hh, (r() - 0.5) * 160 + 26, 2.2 + r() * 2.2, 0.1 + r() * 0.25);
  }
  // 前层亮草
  for (let i = 0; i < 78; i++) {
    const t = (i + r()) / 78;
    const x0 = w * 0.5 + (t - 0.5) * w * 0.76;
    const hh = (52 + r() * 106) * (0.58 + 0.46 * Math.sin(t * Math.PI));
    drawBlade(x0, hh, (r() - 0.5) * 140 + 20, 1.7 + r() * 2.7, 0.35 + r() * 0.6);
  }
  if (withFlowers) {
    const colors: Vec3[] = [[1.0, 0.94, 0.82], [1.0, 0.84, 0.55], [0.98, 0.56, 0.42], [0.94, 0.76, 0.88], [1.0, 0.88, 0.5]];
    for (let i = 0; i < 10; i++) {
      const fx = w * (0.14 + r() * 0.72);
      const fy = h - 34 - r() * 128;
      const bend = (r() - 0.5) * 42;
      const stemBase = h - 12;
      g.strokeStyle = 'rgba(46,74,38,0.95)';
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(fx, stemBase);
      g.quadraticCurveTo(fx + bend * 0.3, (stemBase + fy) * 0.5, fx + bend, fy);
      g.stroke();
      const col = colors[Math.floor(r() * colors.length)];
      const petals = 5 + Math.floor(r() * 2);
      const tx = fx + bend;
      g.fillStyle = rgba(col, 0.95);
      for (let p = 0; p < petals; p++) {
        const a = (p / petals) * TAU + r() * 0.4;
        g.beginPath();
        g.ellipse(tx + Math.cos(a) * 6, fy + Math.sin(a) * 6, 5, 3.2, a, 0, TAU);
        g.fill();
      }
      g.fillStyle = 'rgba(255,196,72,0.98)';
      g.beginPath();
      g.arc(tx, fy, 3.1, 0, TAU);
      g.fill();
    }
  }
  g.globalAlpha = 1;
  return c;
}

function makePineTexture(seed: number) {
  const w = 512;
  const h = 768;
  const { c, g } = canvas2d(w, h);
  g.save();
  g.translate(256, 0);
  g.scale(0.82, 1);
  g.translate(-256, 0);
  const r = mulberry32(seed);
  // 树干与枝条
  const trunkPts: [number, number][] = [
    [235, 744],
    [240, 610],
    [262, 470],
    [280, 330],
    [292, 210],
    [296, 130],
  ];
  const drawTrunk = () => {
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let i = 0; i < trunkPts.length - 1; i++) {
      const [x0, y0] = trunkPts[i];
      const [x1, y1] = trunkPts[i + 1];
      const t = i / (trunkPts.length - 1);
      g.strokeStyle = 'rgba(48,33,25,0.98)';
      g.lineWidth = lerp(26, 5, t);
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo((x0 + x1) * 0.5 + 8, (y0 + y1) * 0.5, x1, y1);
      g.stroke();
      g.strokeStyle = 'rgba(168,118,74,0.4)';
      g.lineWidth = lerp(8, 2, t);
      g.beginPath();
      g.moveTo(x0 + 5, y0);
      g.quadraticCurveTo((x0 + x1) * 0.5 + 12, (y0 + y1) * 0.5, x1 + 4, y1);
      g.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const t = 0.2 + r() * 0.7;
      const idx = Math.min(trunkPts.length - 2, Math.floor(t * (trunkPts.length - 1)));
      const [x0, y0] = trunkPts[idx];
      const [x1, y1] = trunkPts[idx + 1];
      const px = lerp(x0, x1, r());
      const py = lerp(y0, y1, r());
      g.strokeStyle = r() < 0.5 ? 'rgba(24,17,13,0.55)' : 'rgba(196,146,96,0.25)';
      g.lineWidth = 1.5 + r() * 2.2;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + (r() - 0.5) * 8, py + 18 + r() * 28);
      g.stroke();
    }
  };
  drawTrunk();

  const tones = [
    '#071a16',
    '#0b2820',
    '#123a2c',
    '#1d4f35',
    '#2f6640',
    '#4a7a45',
    '#7a8b4a',
    '#b7954c',
    '#e6bf72',
  ];
  const pads: { x: number; y: number; rx: number; ry: number; light: number }[] = [];
  // 风从海面吹来，树冠整体偏向右侧
  const branches: [number, number, number, number][] = [
    [280, 335, 388, 318],
    [270, 392, 148, 372],
    [288, 286, 430, 252],
    [282, 240, 186, 222],
    [292, 188, 412, 154],
    [296, 140, 214, 118],
    [296, 112, 348, 74],
    [272, 430, 402, 426],
    [262, 482, 142, 466],
    [292, 214, 455, 206],
    [286, 160, 426, 110],
  ];
  for (const [x0, y0, x1, y1] of branches) {
    g.strokeStyle = 'rgba(42,29,22,0.95)';
    g.lineCap = 'round';
    g.lineWidth = 4.5;
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 - 12, x1, y1);
    g.stroke();
    const n = 2 + Math.floor(r() * 2);
    for (let k = 0; k < n; k++) {
      const t = 0.45 + (k / n) * 0.55;
      const px = quadPoint(x0, (x0 + x1) * 0.5, x1, t);
      const py = quadPoint(y0, (y0 + y1) * 0.5 - 12, y1, t);
      const padR = 38 + r() * 26;
      pads.push({ x: px + (r() - 0.5) * 24, y: py + (r() - 0.5) * 18, rx: padR * 1.1, ry: padR * 0.68, light: 0.42 + r() * 0.55 });
    }
  }
  // 顶部主树冠
  pads.push({ x: 304, y: 112, rx: 62, ry: 40, light: 0.8 });
  pads.push({ x: 338, y: 166, rx: 70, ry: 44, light: 0.72 });
  pads.push({ x: 232, y: 162, rx: 64, ry: 42, light: 0.45 });
  pads.push({ x: 360, y: 250, rx: 74, ry: 44, light: 0.85 });
  pads.push({ x: 210, y: 268, rx: 58, ry: 38, light: 0.4 });

  // 底层暗色团块
  for (const p of pads) {
    softPuff(g, p.x - p.rx * 0.1, p.y + p.ry * 0.2, p.rx * 1.15, p.ry * 1.1, [0.025, 0.085, 0.07], 0.62);
    softPuff(g, p.x, p.y, p.rx * 0.95, p.ry * 0.82, [0.07, 0.18, 0.14], 0.65);
  }
  // 松针笔触
  for (const p of pads) {
    const count = Math.round(75 + p.rx * 0.7);
    for (let i = 0; i < count; i++) {
      const ang = r() * TAU;
      const rad = Math.sqrt(r());
      const bx = p.x + Math.cos(ang) * rad * p.rx;
      const by = p.y + Math.sin(ang) * rad * p.ry;
      const dir = Math.atan2(by - p.y, bx - p.x) + (r() - 0.5) * 1.5;
      const len = 13 + r() * 22;
      const ex = bx + Math.cos(dir) * len;
      const ey = by + Math.sin(dir) * len * 0.8 + 4;
      const light = clamp01(p.light * 0.7 + ((bx - 256) / 512) * 0.35 + ((380 - by) / 380) * 0.2 + (r() - 0.5) * 0.35);
      g.strokeStyle = tones[Math.min(tones.length - 1, Math.max(0, Math.floor(light * (tones.length - 1))))];
      g.globalAlpha = 0.72 + r() * 0.28;
      g.lineWidth = 1.3 + r() * 1.5;
      g.beginPath();
      g.moveTo(bx, by);
      g.quadraticCurveTo((bx + ex) * 0.5, (by + ey) * 0.5 - 3, ex, ey);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
  g.restore();
  return c;
}

function makeOliveTexture(seed: number) {
  const w = 512;
  const h = 768;
  const { c, g } = canvas2d(w, h);
  g.save();
  g.translate(256, 0);
  g.scale(0.82, 1);
  g.translate(-256, 0);
  const r = mulberry32(seed);
  // 扭曲树干
  g.lineCap = 'round';
  const trunk: [number, number][] = [
    [240, 744],
    [232, 640],
    [258, 540],
    [246, 448],
    [276, 368],
  ];
  for (let i = 0; i < trunk.length - 1; i++) {
    const [x0, y0] = trunk[i];
    const [x1, y1] = trunk[i + 1];
    const t = i / (trunk.length - 1);
    g.strokeStyle = 'rgba(50,37,28,0.97)';
    g.lineWidth = lerp(28, 12, t);
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo((x0 + x1) * 0.5 - 14, (y0 + y1) * 0.5, x1, y1);
    g.stroke();
    g.strokeStyle = 'rgba(178,134,92,0.36)';
    g.lineWidth = lerp(8, 3, t);
    g.beginPath();
    g.moveTo(x0 + 6, y0);
    g.quadraticCurveTo((x0 + x1) * 0.5 - 8, (y0 + y1) * 0.5, x1 + 4, y1);
    g.stroke();
  }
  const branches: [number, number, number, number][] = [
    [252, 490, 142, 420],
    [262, 450, 380, 372],
    [268, 400, 190, 300],
    [272, 380, 358, 252],
    [274, 344, 250, 220],
    [266, 426, 436, 442],
    [248, 446, 112, 470],
  ];
  for (const [x0, y0, x1, y1] of branches) {
    g.strokeStyle = 'rgba(48,35,26,0.95)';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 - 10, x1, y1);
    g.stroke();
  }
  const tones = ['#111e14', '#1a2e1c', '#284224', '#3c5a2c', '#587438', '#7d8d48', '#a49a58', '#cfa964', '#edcb88'];
  const pads: { x: number; y: number; rx: number; ry: number; light: number }[] = [
    { x: 250, y: 286, rx: 96, ry: 78, light: 0.5 },
    { x: 146, y: 386, rx: 72, ry: 58, light: 0.38 },
    { x: 356, y: 322, rx: 86, ry: 66, light: 0.72 },
    { x: 436, y: 430, rx: 62, ry: 52, light: 0.82 },
    { x: 132, y: 462, rx: 62, ry: 50, light: 0.42 },
    { x: 300, y: 216, rx: 78, ry: 60, light: 0.66 },
    { x: 242, y: 402, rx: 68, ry: 48, light: 0.45 },
    { x: 410, y: 260, rx: 58, ry: 48, light: 0.86 },
  ];
  for (const p of pads) {
    softPuff(g, p.x - p.rx * 0.12, p.y + p.ry * 0.2, p.rx * 1.18, p.ry * 1.1, [0.05, 0.09, 0.055], 0.6);
    softPuff(g, p.x, p.y, p.rx * 1.0, p.ry * 0.88, [0.12, 0.18, 0.1], 0.62);
  }
  for (const p of pads) {
    const count = Math.round(60 + p.rx * 0.55);
    for (let i = 0; i < count; i++) {
      const ang = r() * TAU;
      const rad = Math.sqrt(r());
      const bx = p.x + Math.cos(ang) * rad * p.rx * 1.1;
      const by = p.y + Math.sin(ang) * rad * p.ry * 1.02;
      const light = clamp01(p.light * 0.7 + ((bx - 256) / 512) * 0.32 + ((380 - by) / 380) * 0.22 + (r() - 0.5) * 0.4);
      g.fillStyle = tones[Math.min(tones.length - 1, Math.max(0, Math.floor(light * (tones.length - 1))))];
      g.globalAlpha = 0.72 + r() * 0.28;
      g.save();
      g.translate(bx, by);
      g.rotate(r() * TAU);
      const sz = 6 + r() * 7;
      g.beginPath();
      g.ellipse(0, 0, sz, sz * (0.42 + r() * 0.2), 0, 0, TAU);
      g.fill();
      g.restore();
    }
  }
  g.globalAlpha = 1;
  g.restore();
  return c;
}

function quadPoint(a: number, b: number, c: number, t: number) {
  const u = 1 - t;
  return u * u * a + 2 * u * t * b + t * t * c;
}

/* ------------------------------------------------------------------ */
/* 卡片几何（草/花/树）与实例                                          */
/* ------------------------------------------------------------------ */

type CardGeometry = { positions: Float32Array; uvs: Float32Array; indices: Uint32Array };

function buildCrossCardGeometry(planes: number, width: number, height: number, swayBase = 0): CardGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let p = 0; p < planes; p++) {
    const a = (p / planes) * Math.PI;
    const dx = Math.cos(a) * width * 0.5;
    const dz = Math.sin(a) * width * 0.5;
    const base = pos.length / 3;
    pos.push(-dx, swayBase, -dz, dx, swayBase, dz, -dx, height, -dz, dx, height, dz);
    uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  return { positions: new Float32Array(pos), uvs: new Float32Array(uv), indices: new Uint32Array(idx) };
}

type Instances = { data: Float32Array; count: number };

function makeInstanceList() {
  const data: number[] = [];
  return {
    add(x: number, y: number, z: number, sx: number, sy: number, sz: number, rot: number, tint: Vec3) {
      data.push(x, y, z, sx, sy, sz, rot, tint[0], tint[1], tint[2]);
    },
    build(): Instances {
      return { data: new Float32Array(data), count: data.length / 10 };
    },
  };
}

function buildCoastInstances() {
  const rng = mulberry32(20261221);
  const grass = makeInstanceList();
  const flowers = makeInstanceList();
  const pines = makeInstanceList();
  const olives = makeInstanceList();
  const rocks = makeInstanceList();

  // 草丛与野花
  for (let i = 0; i < 2500; i++) {
    const d = rng() * 238;
    const side = rng() < 0.7 ? -1 : 1;
    const off = side < 0 ? -(2.1 + Math.pow(rng(), 1.45) * 36) : 2.45 + rng() * 1.35;
    const x = pathX(d) + off;
    const y = terrainHeight(x, d);
    if (y < WATER_Y + 0.55) continue;
    const n = terrainNormal(x, d);
    if (n[1] < 0.74) continue;
    if (Math.hypot(x - lhWorldX, d - LH_D) < 8.2) continue;
    const cliff = smoothstep(55, 100, d);
    const dry = rng() < 0.36 + cliff * 0.14;
    const tint: Vec3 = dry
      ? [1.04 + rng() * 0.16, 0.94 + rng() * 0.12, 0.66 + rng() * 0.15]
      : [0.74 + rng() * 0.22, 0.86 + rng() * 0.18, 0.66 + rng() * 0.18];
    // 临海一侧降低高度并稀疏，露出海面
    const edgeScale = side > 0 ? 0.42 + rng() * 0.25 : 0.8 + rng() * 0.42;
    const s = (0.4 + rng() * 0.7) * (0.85 + cliff * 0.25) * edgeScale;
    const list = side > 0 ? (rng() < 0.55 ? flowers : grass) : rng() < 0.2 ? flowers : grass;
    list.add(x, y - 0.03, -d, side > 0 ? s * 1.35 : s * 1.02, s, side > 0 ? s * 1.35 : s * 1.02, rng() * TAU, tint);
  }

  // 海岸松
  const placeTree = (list: ReturnType<typeof makeInstanceList>, d: number, off: number, height: number, tintScale = 1) => {
    const x = pathX(d) + off;
    const y = terrainHeight(x, d) - 0.18;
    if (y < WATER_Y + 0.4) return;
    if (Math.hypot(x - lhWorldX, d - LH_D) < 8.8) return;
    const tint: Vec3 = [
      tintScale * (0.86 + rng() * 0.16),
      tintScale * (0.86 + rng() * 0.14),
      tintScale * (0.82 + rng() * 0.16),
    ];
    list.add(x, y, -d, height * (0.9 + rng() * 0.16), height, height * (0.9 + rng() * 0.16), rng() * TAU, tint);
  };

  // 起始草甸：几棵橄榄树和海岸松
  const manualOlive: [number, number, number][] = [
    [11, -8.2, 7.2],
    [22, -12.5, 8.4],
    [33, -7.4, 6.6],
    [46, -9.6, 6.4],
    [58, -10.5, 7.6],
  ];
  for (const [d, off, h] of manualOlive) placeTree(olives, d, off, h);
  const manualPines: [number, number, number][] = [
    [40, -16, 9.5],
    [64, -8.0, 10.5],
    [76, -13.5, 11.5],
    [92, -6.4, 10.0],
    [110, -12.0, 12.0],
    [128, -7.8, 10.8],
    [146, -15.0, 12.5],
    [165, -8.2, 11.4],
    [182, -14.5, 12.4],
    [196, -8.8, 11.0],
    [212, -12.5, 12.2],
    [220, -17.5, 11.6],
    [236, -15.0, 11.2],
  ];
  for (const [d, off, h] of manualPines) placeTree(pines, d, off, h);

  for (let d = 4; d < 240; d += 3.2) {
    for (const side of [-1]) {
      if (rng() > 0.45) continue;
      const off = side * (6.5 + Math.pow(rng(), 1.3) * 32);
      const dd = d + (rng() - 0.5) * 2;
      const isPine = rng() < 0.55 + smoothstep(70, 150, dd) * 0.22;
      const h = isPine ? 8.5 + rng() * 4.5 : 5.8 + rng() * 3.4;
      if (isPine) placeTree(pines, dd, off, h);
      else placeTree(olives, dd, off, h);
    }
  }

  // 岩石：海滩礁石、崖边石块
  for (let i = 0; i < 110; i++) {
    const d = 1 + rng() * 236;
    const cliff = smoothstep(40, 96, d);
    const side = rng() < 0.35 ? 1 : -1;
    const off = side > 0 ? 3.4 + rng() * 8 : -(2.6 + Math.pow(rng(), 1.35) * (8 + cliff * 14));
    const x = pathX(d) + off;
    const y = terrainHeight(x, d);
    if (y < WATER_Y - 1) continue;
    const s = (0.24 + rng() * 0.7) * (1 + cliff * 0.4);
    rocks.add(x, y - 0.15 * s, -d, s * (0.8 + rng() * 0.5), s * (0.7 + rng() * 0.45), s * (0.8 + rng() * 0.5), rng() * TAU, [
      0.92 + rng() * 0.14,
      0.84 + rng() * 0.12,
      0.72 + rng() * 0.14,
    ]);
  }
  // 海滩礁石
  const beachRocks: [number, number, number][] = [
    [14, 6.8, 0.85],
    [24, 9.4, 1.15],
    [36, 7.6, 0.95],
    [52, 8.2, 1.3],
    [70, 10.5, 1.4],
  ];
  for (const [d, off, s] of beachRocks) {
    const x = pathX(d) + off;
    const y = Math.max(WATER_Y - 0.35, terrainHeight(x, d) - 0.15);
    rocks.add(x, y, -d, s * 1.2, s * 0.9, s * 1.05, rng() * TAU, [0.94, 0.84, 0.74]);
  }
  // 海蚀柱
  for (const [d, off, sx, sy] of SEA_STACKS) {
    const x = pathX(d) + off;
    const y = WATER_Y - 0.4;
    rocks.add(x, y, -d, sx, sy, sx * 0.9, rng() * TAU, [0.78, 0.68, 0.6]);
  }
  // 灯塔旁的石块
  const lhRocks: [number, number, number][] = [
    [LH_D + 2.5, LH_OFF + 3.4, 1.1],
    [LH_D - 2.4, LH_OFF - 3.8, 0.9],
    [LH_D + 4.5, LH_OFF - 4.0, 1.3],
  ];
  for (const [d, off, s] of lhRocks) {
    const x = pathX(d) + off;
    rocks.add(x, lhBaseY - 0.1, -d, s, s * 0.75, s * 0.9, rng() * TAU, [0.9, 0.82, 0.74]);
  }

  return { grass: grass.build(), flowers: flowers.build(), pines: pines.build(), olives: olives.build(), rocks: rocks.build() };
}

/* ------------------------------------------------------------------ */
/* 远山 / 海岸山脉                                                     */
/* ------------------------------------------------------------------ */

function buildMountains() {
  const rng = mulberry32(91827);
  const makePeaks = (
    count: number,
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    hMin: number,
    hMax: number,
    rxMin: number,
    rxMax: number,
    rz: number,
  ) =>
    Array.from({ length: count }, (_, i) => {
      const t = count === 1 ? 0.5 : i / (count - 1);
      return {
        x: lerp(x0, x1, t) + (rng() - 0.5) * (x1 - x0) * 0.1,
        z: lerp(z0, z1, rng()),
        h: hMin + rng() * (hMax - hMin),
        rx: rxMin + rng() * (rxMax - rxMin),
        rz: rz * (0.8 + rng() * 0.4),
      };
    });

  const snow: Vec3 = [0.8, 0.78, 0.86];

  const coastHills = buildMountainMesh({
    x0: -470,
    x1: -66,
    z0: -430,
    z1: 40,
    cols: 20,
    rows: 32,
    baseY: 1.1,
    peaks: [
      { x: -160, z: -60, h: 34, rx: 90, rz: 95 },
      { x: -205, z: -190, h: 58, rx: 110, rz: 120 },
      { x: -132, z: -285, h: 42, rx: 85, rz: 90 },
      { x: -270, z: -130, h: 66, rx: 120, rz: 130 },
      { x: -240, z: -330, h: 54, rx: 110, rz: 110 },
    ],
    rockLow: [0.17, 0.19, 0.24],
    rockHigh: [0.36, 0.33, 0.34],
    grassTint: [0.26, 0.32, 0.22],
    snow,
    snowline: 90,
    noiseSeed: 3.3,
  });

  const farIsland = buildMountainMesh({
    x0: -390,
    x1: -30,
    z0: -1150,
    z1: -880,
    cols: 36,
    rows: 8,
    baseY: WATER_Y - 2,
    peaks: makePeaks(5, -280, -80, -1060, -960, 34, 72, 70, 110, 70),
    rockLow: [0.24, 0.22, 0.34],
    rockHigh: [0.38, 0.3, 0.4],
    grassTint: [0.24, 0.27, 0.27],
    snow,
    snowline: 65,
    noiseSeed: 5.1,
  });

  const farSea = buildMountainMesh({
    x0: 120,
    x1: 560,
    z0: -1260,
    z1: -960,
    cols: 32,
    rows: 8,
    baseY: WATER_Y - 2,
    peaks: makePeaks(4, 230, 460, -1180, -1050, 24, 52, 80, 120, 80),
    rockLow: [0.28, 0.22, 0.34],
    rockHigh: [0.42, 0.3, 0.4],
    grassTint: [0.25, 0.24, 0.28],
    snow,
    snowline: 55,
    noiseSeed: 6.2,
  });

  return [coastHills, farIsland, farSea];
}

/* ------------------------------------------------------------------ */
/* 粒子                                                                */
/* ------------------------------------------------------------------ */

function buildParticleData() {
  const rng = mulberry32(4411);
  const count = 190;
  const pos = new Float32Array(count * 3);
  const info = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const d = 6 + rng() * 226;
    const side = rng() < 0.7 ? -1 : 1;
    const off = side < 0 ? -(2 + Math.pow(rng(), 1.4) * 20) : 2 + rng() * 8;
    const x = pathX(d) + off;
    const gy = terrainHeight(x, d);
    const y = Math.max(WATER_Y + 0.4, gy) + 0.6 + rng() * 3.4;
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = -d;
    info[i * 4] = rng() * TAU;
    info[i * 4 + 1] = 0.5 + rng() * 1.1;
    info[i * 4 + 2] = 0.5 + rng() * 1.4;
    info[i * 4 + 3] = 0.6 + rng() * 1.5;
  }
  return { pos, info, count };
}

/* ------------------------------------------------------------------ */
/* GLSL                                                                */
/* ------------------------------------------------------------------ */

const WORLD_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
uniform mat4 uViewProj;
uniform float uMirror;
uniform float uWaterY;
out vec3 vNormal;
out vec3 vColor;
out vec3 vWorld;
out float vOrigY;
void main() {
  vec3 wp = aPos;
  vec3 wn = aNormal;
  vOrigY = aPos.y;
  if (uMirror > 0.5) {
    wp.y = 2.0 * uWaterY - wp.y;
    wn.y = -wn.y;
  }
  vWorld = wp;
  vNormal = wn;
  vColor = aColor;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

const WORLD_FRAG = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vColor;
in vec3 vWorld;
in float vOrigY;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uMirror;
uniform float uWaterY;
out vec4 outColor;
float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.7);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = p * 2.07 + vec2(13.1, 7.7);
    a *= 0.5;
  }
  return v;
}
void main() {
  if (uMirror > 0.5 && vOrigY < uWaterY - 0.02) discard;
  vec3 N = normalize(vNormal);
  vec3 sunDir = normalize(uSunDir);
  float ndl = max(dot(N, sunDir), 0.0);
  float hemi = 0.5 + 0.5 * N.y;

  // 程序化材质细节：大尺度色斑 + 高频颗粒 + 岩层沉积纹
  vec2 pz = vWorld.xz;
  float macro = fbm3(pz * 0.17 + vWorld.y * 0.07);
  float micro = fbm3(pz * 1.65 + vec2(vWorld.y * 1.1, -vWorld.y * 0.6));
  float steep = smoothstep(0.9, 0.52, N.y);
  float strata = sin(vWorld.y * 2.7 + macro * 5.2 + micro * 1.6) * 0.5 + 0.5;
  vec3 base = vColor;
  base *= mix(0.78, 1.22, macro * 0.55 + micro * 0.6);
  base = mix(base, base * vec3(1.08, 0.98, 0.86), macro * 0.35);
  base = mix(base, base * mix(vec3(0.76, 0.7, 0.68), vec3(1.24, 1.14, 1.0), strata), steep * 0.6);
  float moss = smoothstep(0.6, 0.84, micro + (1.0 - steep) * 0.22) * (1.0 - steep);
  base = mix(base, base * vec3(0.76, 0.96, 0.62), moss * 0.36);

  vec3 warmSun = vec3(2.35, 1.32, 0.7);
  vec3 amb = mix(vec3(0.08, 0.12, 0.23), vec3(0.3, 0.35, 0.52), hemi);
  vec3 col = base * (amb + warmSun * ndl);
  vec3 V = normalize(uCamPos - vWorld);
  // 来自海面/暖色天光的反弹
  col += base * vec3(0.28, 0.17, 0.1) * (1.0 - hemi);
  // 相机方向的柔和补光，避免背光面死黑发紫
  float fill = max(dot(N, V), 0.0);
  col += base * vec3(0.42, 0.3, 0.24) * fill * 0.45;
  // 路面的碎石与颗粒
  float flatness = smoothstep(0.86, 0.96, N.y);
  float pebble = vnoise(pz * 5.5) * 0.6 + vnoise(pz * 13.0 + 4.1) * 0.4;
  float gravel = smoothstep(0.52, 0.72, pebble) * flatness;
  base *= mix(1.0, 0.78 + pebble * 0.42, flatness);
  col = mix(col, col * vec3(1.18, 1.08, 0.92), gravel * 0.5);
  col *= 1.0 - gravel * 0.12;
  float rim = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 2.8);
  col += vec3(1.0, 0.5, 0.22) * rim * (0.25 + 0.75 * ndl) * 0.62;
  // 潮线湿石 / 湿沙高光
  float wet = smoothstep(uWaterY + 0.85, uWaterY + 0.05, vWorld.y);
  vec3 R = reflect(-V, N);
  float spec = pow(max(dot(R, sunDir), 0.0), 42.0);
  col += vec3(1.0, 0.62, 0.34) * spec * wet * 0.9;
  col *= mix(1.0, 0.72, wet * 0.55);

  float dist = length(vWorld - uCamPos);
  float fog = 1.0 - exp(-pow(dist * 0.00205, 1.55));
  vec3 vd = (vWorld - uCamPos) / max(dist, 0.001);
  float sunAmt = pow(max(dot(vd, sunDir), 0.0), 3.0);
  vec3 fogCol = mix(uFogColor, vec3(1.0, 0.58, 0.34), 0.14 + 0.62 * sunAmt);
  col = mix(col, fogCol, clamp(fog, 0.0, 0.9));
  outColor = vec4(col, 1.0);
}`;

const INST_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec3 aInstPos;
layout(location = 4) in vec3 aInstScale;
layout(location = 5) in float aInstRot;
layout(location = 6) in vec3 aInstTint;
uniform mat4 uViewProj;
uniform float uTime;
uniform float uMirror;
uniform float uWaterY;
uniform int uSwayMode;
out vec3 vNormal;
out vec3 vColor;
out vec3 vWorld;
out float vOrigY;
void main() {
  float c = cos(aInstRot);
  float s = sin(aInstRot);
  vec3 p = aPos * aInstScale;
  vec3 rp = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
  vec3 n = aNormal / max(aInstScale, vec3(0.05));
  vec3 rn = vec3(n.x * c - n.z * s, n.y, n.x * s + n.z * c);
  vec3 wp = aInstPos + rp;
  vOrigY = wp.y;
  if (uMirror > 0.5) {
    wp.y = 2.0 * uWaterY - wp.y;
    rn.y = -rn.y;
  }
  vWorld = wp;
  vNormal = rn;
  vColor = aColor * aInstTint;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

const CARD_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec3 aInstPos;
layout(location = 3) in vec3 aInstScale;
layout(location = 4) in float aInstRot;
layout(location = 5) in vec3 aInstTint;
uniform mat4 uViewProj;
uniform float uTime;
uniform float uMirror;
uniform float uWaterY;
uniform int uSwayMode;
out vec2 vUv;
out vec3 vWorld;
out vec3 vTint;
out float vOrigY;
void main() {
  vec3 p = aPos * aInstScale;
  float c = cos(aInstRot);
  float s = sin(aInstRot);
  vec3 wp = aInstPos + vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
  float h = clamp(aPos.y, 0.0, 1.0);
  if (uSwayMode == 1) {
    float wind = sin(uTime * 1.8 + aInstPos.x * 0.34 + aInstPos.z * 0.22) * 0.19
               + sin(uTime * 0.9 + aInstPos.x * 0.14 + aInstPos.z * 0.09) * 0.08;
    wp.x += wind * h * h * aInstScale.x;
    wp.z += wind * 0.4 * h * h * aInstScale.z;
  } else if (uSwayMode == 2) {
    float wind = sin(uTime * 0.75 + aInstPos.x * 0.05 + aInstPos.z * 0.04) * 0.04;
    wp.x += wind * h * h * aInstScale.y;
  }
  vOrigY = wp.y;
  if (uMirror > 0.5) {
    wp.y = 2.0 * uWaterY - wp.y;
  }
  vUv = aUv;
  vWorld = wp;
  vTint = aInstTint;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

const CARD_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vWorld;
in vec3 vTint;
in float vOrigY;
uniform sampler2D uTex;
uniform vec3 uCamPos;
uniform vec3 uFogColor;
uniform vec3 uSunDir;
uniform float uMirror;
uniform float uWaterY;
out vec4 outColor;
void main() {
  if (uMirror > 0.5 && vOrigY < uWaterY - 0.02) discard;
  vec4 tex = texture(uTex, vUv);
  if (tex.a < 0.34) discard;
  vec3 col = tex.rgb * vTint;
  if (uMirror < 0.5) {
    // 逆光透叶的暖色边缘（太阳在右前方）
    float rim = smoothstep(0.45, 0.95, vUv.y) * 0.14;
    col += vec3(1.0, 0.58, 0.28) * rim * tex.a;
  }
  float dist = length(vWorld - uCamPos);
  float fog = 1.0 - exp(-pow(dist * 0.00205, 1.55));
  vec3 vd = (vWorld - uCamPos) / max(dist, 0.001);
  float sunAmt = pow(max(dot(vd, normalize(uSunDir)), 0.0), 3.0);
  vec3 fogCol = mix(uFogColor, vec3(1.0, 0.58, 0.34), 0.14 + 0.62 * sunAmt);
  col = mix(col, fogCol, clamp(fog, 0.0, 0.88));
  outColor = vec4(col, 1.0);
}`;

const SKY_VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const SKY_FRAG = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uTanHalfFov;
uniform float uAspect;
uniform float uTime;
uniform vec3 uSunDir;
uniform float uSkyFlip;
out vec4 outColor;
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm4(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.02 + vec2(11.7, 5.3);
    a *= 0.5;
  }
  return v / 0.9375;
}
void main() {
  vec2 ndc = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
  vec3 dir = normalize(uCamForward + uCamRight * ndc.x * uAspect * uTanHalfFov + uCamUp * ndc.y * uTanHalfFov);
  if (uSkyFlip > 0.5) dir.y = -dir.y;
  float h = max(dir.y, 0.0);
  vec3 sunDir = normalize(uSunDir);
  float sdot = max(dot(dir, sunDir), 0.0);
  float sdotH = max(dot(normalize(vec3(dir.x, 0.0001, dir.z)), normalize(vec3(sunDir.x, 0.0001, sunDir.z))), 0.0);

  vec3 horizon = vec3(1.05, 0.5, 0.2);
  vec3 low = vec3(0.58, 0.22, 0.3);
  vec3 mid = vec3(0.11, 0.075, 0.27);
  vec3 zen = vec3(0.01, 0.018, 0.08);
  vec3 col = mix(horizon, low, smoothstep(0.0, 0.075, h));
  col = mix(col, mid, smoothstep(0.045, 0.25, h));
  col = mix(col, zen, smoothstep(0.22, 0.72, h));

  col += vec3(1.0, 0.42, 0.14) * pow(sdot, 8.0) * 0.2;
  col += vec3(1.0, 0.62, 0.28) * pow(sdot, 42.0) * 0.55;
  float disc = smoothstep(0.99945, 0.9998, sdot);
  col += vec3(1.0, 0.66, 0.3) * disc * 4.2;
  col += vec3(1.0, 0.55, 0.22) * pow(sdot, 150.0) * 0.9;

  // 日落云层：高空卷云 + 低空层云带
  if (dir.y > 0.006) {
    vec2 cuv = dir.xz / (dir.y + 0.16);
    float f1 = fbm4(cuv * 0.42 + vec2(uTime * 0.006, 0.0));
    float f2 = fbm4(cuv * 1.25 + vec2(uTime * 0.011, 4.2));
    float wisp = fbm4(cuv * vec2(2.6, 0.7) + vec2(-uTime * 0.004, 7.1));
    float dens = f1 * 0.55 + f2 * 0.25 + wisp * 0.2;
    float cover = smoothstep(0.42, 0.6, dens) * smoothstep(0.008, 0.1, dir.y) * (1.0 - smoothstep(0.5, 0.95, dir.y) * 0.55);
    float band = smoothstep(0.46, 0.64, f2 * 0.6 + wisp * 0.4) * smoothstep(0.0, 0.035, dir.y) * (1.0 - smoothstep(0.1, 0.3, dir.y));
    cover = clamp(cover + band * 0.85, 0.0, 1.0);
    float sunSide = pow(sdotH, 2.0);
    float ridge = smoothstep(0.36, 0.74, f1 * 0.62 + wisp * 0.38);
    vec3 shadeCol = mix(vec3(0.07, 0.06, 0.17), vec3(0.3, 0.13, 0.26), sunSide);
    vec3 litCol = mix(vec3(0.85, 0.38, 0.36), vec3(1.12, 0.64, 0.34), clamp(sunSide * 1.2 + 0.08, 0.0, 1.0));
    vec3 cloudCol = mix(shadeCol, litCol, clamp(ridge * 0.95 + sunSide * 0.3, 0.0, 1.0));
    cloudCol += vec3(1.0, 0.45, 0.18) * pow(sdot, 10.0) * 0.55;
    col = mix(col, cloudCol, cover * 0.94);
  }

  // 稀疏星星
  vec2 suv = dir.xz / (abs(dir.y) + 0.35) * 90.0;
  vec2 cell = floor(suv);
  vec2 fp = fract(suv) - 0.5;
  float sh = hash21(cell);
  float star = step(0.992, sh) * smoothstep(0.42, 0.0, length(fp)) * smoothstep(0.25, 0.6, dir.y);
  float tw = 0.65 + 0.35 * sin(uTime * 1.7 + sh * 40.0);
  col += vec3(0.86, 0.9, 1.0) * star * tw * 0.85;

  // 地平线雾带
  float hz = 1.0 - smoothstep(-0.01, 0.075, dir.y);
  col = mix(col, vec3(1.0, 0.5, 0.26), hz * 0.36);
  outColor = vec4(col, 1.0);
}`;

const WATER_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
out vec3 vWorld;
void main() {
  vWorld = aPos;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const WATER_FRAG = `#version 300 es
precision highp float;
in vec3 vWorld;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uTime;
uniform vec2 uResolution;
uniform sampler2D uReflection;
uniform vec4 uRipples[6];
out vec4 outColor;
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main() {
  vec3 toCam = uCamPos - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec2 p = vWorld.xz;
  float t = uTime;
  float atten = 1.0 / (1.0 + dist * 0.0045);
  vec2 slope = vec2(0.0);
  slope += vec2(0.85, 0.3) * cos(dot(p, vec2(0.24, 0.17)) + t * 1.05) * 0.05;
  slope += vec2(-0.4, 0.9) * cos(dot(p, vec2(-0.19, 0.41)) - t * 0.78 + 1.7) * 0.038;
  slope += vec2(0.32, -0.82) * cos(dot(p, vec2(0.72, 0.5)) + t * 1.75) * 0.02 * atten;
  slope += vec2(0.9, 0.4) * cos(dot(p, vec2(1.8, -1.15)) - t * 2.3) * 0.011 * atten;
  float e = 0.35;
  float n0 = vnoise(p * 0.55 + vec2(t * 0.18, t * 0.09));
  float nx = vnoise((p + vec2(e, 0.0)) * 0.55 + vec2(t * 0.18, t * 0.09));
  float nz = vnoise((p + vec2(0.0, e)) * 0.55 + vec2(t * 0.18, t * 0.09));
  slope += vec2(nx - n0, nz - n0) * 0.11;
  float n2 = vnoise(p * 2.4 - vec2(t * 0.3, t * 0.17));
  float n2x = vnoise((p + vec2(e * 0.3, 0.0)) * 2.4 - vec2(t * 0.3, t * 0.17));
  float n2z = vnoise((p + vec2(0.0, e * 0.3)) * 2.4 - vec2(t * 0.3, t * 0.17));
  slope += vec2(n2x - n2, n2z - n2) * 0.15 * atten;
  for (int i = 0; i < 6; i++) {
    vec4 rp = uRipples[i];
    if (rp.w > 0.001) {
      vec2 dvec = p - rp.xy;
      float d = length(dvec) + 0.0001;
      float band = d - rp.z;
      float ring = sin(band * 2.0) * exp(-abs(band) * 0.45) * rp.w;
      slope += (dvec / d) * ring * 0.55;
    }
  }
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  vec2 uv = gl_FragCoord.xy / uResolution;
  float distortAmt = clamp(16.0 / max(dist, 5.0), 0.35, 1.5);
  vec2 distort = N.xz * vec2(0.045, 0.08) * distortAmt;
  vec3 refl = texture(uReflection, clamp(uv + distort, vec2(0.002), vec2(0.998))).rgb;
  vec3 reflB = texture(uReflection, clamp(uv + distort * 1.6 - vec2(0.0, 0.004), vec2(0.002), vec2(0.998))).rgb;
  refl = mix(refl, reflB, 0.28);
  float nv = max(dot(V, N), 0.0);
  float fres = pow(1.0 - nv, 4.2);
  fres = mix(0.045, 0.92, fres);
  vec3 deep = vec3(0.008, 0.035, 0.075);
  vec3 mid = vec3(0.012, 0.085, 0.12);
  vec3 shallow = vec3(0.035, 0.19, 0.19);
  vec3 waterCol = mix(shallow, mid, smoothstep(8.0, 45.0, dist));
  waterCol = mix(waterCol, deep, smoothstep(45.0, 260.0, dist));
  float crest = smoothstep(0.5, 1.0, n0) * smoothstep(10.0, 120.0, dist);
  waterCol += vec3(0.06, 0.16, 0.14) * crest * 0.35;
  vec3 col = mix(waterCol, refl * vec3(1.0, 0.94, 0.92), fres);
  float capNoise = vnoise(p * 1.25 + vec2(t * 0.28, -t * 0.16));
  float cap = smoothstep(0.78, 0.93, capNoise) * smoothstep(0.25, 0.8, fres) * 0.35 * atten;
  col = mix(col, vec3(0.96, 0.9, 0.82), cap);
  vec3 R = reflect(-V, N);
  vec3 sunDir = normalize(uSunDir);
  float sd = max(dot(R, sunDir), 0.0);
  float glint = pow(sd, 380.0) * 7.5 + pow(sd, 64.0) * 0.8 + pow(sd, 10.0) * 0.22;
  float sparkle = step(0.9965, hash21(floor(p * 26.0) + floor(t * 4.0))) * pow(sd, 5.0);
  col += vec3(1.0, 0.68, 0.32) * glint + vec3(1.0, 0.86, 0.6) * sparkle * 3.2;
  float fog = 1.0 - exp(-pow(dist * 0.00185, 1.55));
  float sunAmt = pow(max(dot(-V, sunDir), 0.0), 3.0);
  vec3 fogCol = mix(uFogColor, vec3(1.0, 0.56, 0.32), 0.2 + 0.62 * sunAmt);
  col = mix(col, fogCol, clamp(fog * 0.88, 0.0, 0.92));
  outColor = vec4(col, 1.0);
}`;

const FOAM_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
uniform mat4 uViewProj;
uniform float uTime;
out vec2 vUv;
out vec3 vWorld;
void main() {
  vec3 p = aPos;
  p.y += sin(uTime * 1.1 + aUv.y * 0.4) * 0.02;
  vUv = aUv;
  vWorld = p;
  gl_Position = uViewProj * vec4(p, 1.0);
}
`;

const FOAM_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vWorld;
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uFogColor;
out vec4 outColor;
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main() {
  float along = vUv.y;
  float across = vUv.x;
  float tide = sin(uTime * 0.62 + along * 1.8) * 0.5 + 0.5;
  float reach = 0.55 + 0.42 * tide;
  float band = 1.0 - smoothstep(0.02, reach, across);
  float n1 = vnoise(vec2(along * 9.0 + uTime * 0.25, across * 3.2 - uTime * 0.42));
  float n2 = vnoise(vec2(along * 23.0 - uTime * 0.35, across * 7.5 + 3.0));
  float lace = n1 * 0.6 + n2 * 0.4;
  float edge = smoothstep(0.0, 0.025, across) * (1.0 - smoothstep(0.02, 0.11, across));
  float foam = smoothstep(0.36, 0.62, lace + band * 0.34) * band;
  foam = max(foam, edge * (0.5 + 0.5 * n1));
  foam *= smoothstep(0.0, 0.015, across) * (1.0 - smoothstep(0.85, 1.0, across));
  float alpha = clamp(foam * 1.05, 0.0, 0.95);
  if (alpha < 0.015) discard;
  vec3 col = mix(vec3(0.78, 0.72, 0.68), vec3(1.0, 0.95, 0.86), n1);
  float dist = length(vWorld - uCamPos);
  float fog = 1.0 - exp(-pow(dist * 0.00185, 1.55));
  vec3 fogCol = mix(uFogColor, vec3(1.0, 0.58, 0.34), 0.45);
  col = mix(col, fogCol, clamp(fog, 0.0, 0.85));
  outColor = vec4(col, alpha);
}`;

const BEAM_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
uniform mat4 uViewProj;
uniform vec3 uBeamPos;
uniform float uBeamAngle;
out vec2 vUv;
out vec3 vWorld;
void main() {
  vec3 p = aPos;
  float c = cos(uBeamAngle);
  float s = sin(uBeamAngle);
  vec3 rp = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
  vec3 wp = uBeamPos + rp;
  vUv = aUv;
  vWorld = wp;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

const BEAM_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vWorld;
uniform vec3 uCamPos;
uniform vec3 uFogColor;
out vec4 outColor;
void main() {
  float along = vUv.x;
  float across = abs(vUv.y * 2.0 - 1.0);
  float core = pow(1.0 - across, 2.0);
  float fade = smoothstep(0.0, 0.05, along) * (1.0 - smoothstep(0.3, 1.0, along));
  float a = core * fade * 0.22;
  vec3 col = vec3(1.0, 0.86, 0.58);
  float dist = length(vWorld - uCamPos);
  float fog = 1.0 - exp(-pow(dist * 0.00295, 1.55));
  col = mix(col, uFogColor, fog * 0.5);
  outColor = vec4(col * a, 1.0);
}
`;

const GLOW_VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform mat4 uViewProj;
uniform vec3 uCenter;
uniform vec2 uSize;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
out vec2 vUv;
void main() {
  vec3 wp = uCenter + uCamRight * aPos.x * uSize.x + uCamUp * aPos.y * uSize.y;
  vUv = aPos;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

const GLOW_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec3 uColor;
uniform float uAlpha;
out vec4 outColor;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float a = pow(1.0 - r, 2.4) * uAlpha;
  outColor = vec4(uColor * a, 1.0);
}
`;

const PARTICLE_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aInfo;
uniform mat4 uViewProj;
uniform float uTime;
uniform float uDpr;
out float vGlow;
void main() {
  vec3 p = aPos;
  float ph = aInfo.x;
  float sp = aInfo.y;
  float rad = aInfo.w;
  p.x += sin(uTime * 0.55 * sp + ph) * rad;
  p.y += sin(uTime * 0.45 * sp + ph * 2.0) * 0.55;
  p.z += cos(uTime * 0.38 * sp + ph) * rad;
  vec4 cp = uViewProj * vec4(p, 1.0);
  gl_Position = cp;
  float tw = 0.5 + 0.5 * sin(uTime * 1.9 * sp + ph * 3.0);
  gl_PointSize = min(aInfo.z * uDpr * (135.0 / max(cp.w, 2.0)) * (0.75 + 0.5 * tw), 46.0 * uDpr);
  vGlow = tw;
}
`;

const PARTICLE_FRAG = `#version 300 es
precision highp float;
in float vGlow;
out vec4 outColor;
void main() {
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r = length(uv);
  if (r > 1.0) discard;
  float a = pow(1.0 - r, 2.2);
  outColor = vec4(vec3(1.0, 0.78, 0.44) * (0.8 + 0.5 * vGlow), a * (0.32 + 0.6 * vGlow));
}
`;

const POST_VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const BRIGHT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform vec2 uResolution;
uniform float uThreshold;
out vec4 outColor;
vec3 sampleScene(vec2 uv) {
  return texture(uScene, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec2 px = 1.0 / uResolution;
  vec3 c = sampleScene(uv + vec2(-px.x, -px.y)) + sampleScene(uv + vec2(px.x, -px.y))
         + sampleScene(uv + vec2(-px.x, px.y)) + sampleScene(uv + px);
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(uThreshold, uThreshold + 0.45, l);
  outColor = vec4(c * k, 1.0);
}
`;

const BLUR_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uResolution;
uniform vec2 uDir;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec2 stepv = uDir / uResolution;
  vec3 c = texture(uTex, clamp(uv, vec2(0.001), vec2(0.999))).rgb * 0.227027;
  c += texture(uTex, clamp(uv + stepv * 1.3846, vec2(0.001), vec2(0.999))).rgb * 0.316216;
  c += texture(uTex, clamp(uv - stepv * 1.3846, vec2(0.001), vec2(0.999))).rgb * 0.316216;
  c += texture(uTex, clamp(uv + stepv * 3.2308, vec2(0.001), vec2(0.999))).rgb * 0.07027;
  c += texture(uTex, clamp(uv - stepv * 3.2308, vec2(0.001), vec2(0.999))).rgb * 0.07027;
  outColor = vec4(c, 1.0);
}
`;

const COMPOSITE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uResolution;
uniform float uTime;
uniform float uExposure;
uniform float uBloomStrength;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec3 scene = texture(uScene, uv).rgb;
  vec3 bloom = texture(uBloom, uv).rgb;
  vec3 hdr = (scene + bloom * uBloomStrength) * uExposure;
  vec3 x = max(hdr, vec3(0.0));
  vec3 mapped = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  vec3 col = clamp(mapped, 0.0, 1.0);
  // 柔和 S 曲线增加电影感对比
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.32);
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, col * vec3(0.9, 0.98, 1.09), (1.0 - luma) * 0.2);
  col = mix(col, col * vec3(1.06, 1.0, 0.94), smoothstep(0.55, 0.92, luma) * 0.26);
  col = mix(vec3(luma), col, 1.17);
  vec2 q = uv - 0.5;
  float vig = 1.0 - smoothstep(0.34, 0.88, length(q * vec2(1.05, 1.0))) * 0.3;
  col *= vig;
  float grain = fract(sin(dot(gl_FragCoord.xy + vec2(uTime * 13.0, uTime * 7.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  col += grain * 0.015;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

/* ------------------------------------------------------------------ */
/* 初始化与渲染                                                        */
/* ------------------------------------------------------------------ */

type Drawable = { vao: WebGLVertexArrayObject; count: number };
type InstancedDrawable = { vao: WebGLVertexArrayObject; count: number; instances: number };
type CardDrawable = { vao: WebGLVertexArrayObject; count: number; instances: number };
type RT = {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
};

function initJourney(root: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-journey-canvas]');
  const stage = root.querySelector<HTMLElement>('[data-journey-stage]');
  if (!canvas || !stage) return;

  const heroEl = root.querySelector<HTMLElement>('[data-journey-hero]');
  const chapterEls = [...root.querySelectorAll<HTMLElement>('[data-journey-chapter]')];
  const numEl = root.querySelector<HTMLElement>('[data-journey-num]');
  const nameEl = root.querySelector<HTMLElement>('[data-journey-name]');
  const barEl = root.querySelector<HTMLElement>('[data-journey-bar]');
  const cueEl = root.querySelector<HTMLElement>('[data-journey-cue]');
  const endCueEl = root.querySelector<HTMLElement>('[data-journey-end-cue]');

  const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: true,
    depth: true,
    powerPreference: 'high-performance',
  });

  let W = 800;
  let H = 600;
  let dpr = 1;
  let targetP = 0;
  let ps = 0;
  let dist = 0;
  let distVel = 0;
  let elapsed = 0;
  let pointerActive = false;
  let pointerX = 0;
  let pointerY = 0;
  let mx = 0;
  let my = 0;
  let smx = 0;
  let smy = 0;
  let staticMode = reducedQuery.matches;
  let inView = true;
  let rafId = 0;
  let lastFrame = 0;
  let lastRippleAt = 0;
  let lastPX = 0;
  let lastPY = 0;
  let fishTimer = 3.2;
  let activeStage = -1;
  let walkPhase = 0;
  let fallbackCtx2d: CanvasRenderingContext2D | null = null;

  const ripples: { x: number; z: number; age: number; life: number; maxR: number; strength: number }[] = [];

  let camPos: Vec3 = [0, 2, 0];
  let camForward: Vec3 = [0, 0, -1];
  let camRight: Vec3 = [1, 0, 0];
  let camUp: Vec3 = [0, 1, 0];
  let camYaw = 0;
  let camPitch = 0;
  let fovY = (58 * Math.PI) / 180;
  let baseFovDeg = 58;
  let aspect = 1;

  let glRef = gl;
  let canRender = !!gl;
  let postReady = false;
  let useFloatRT = false;

  let skyVao: WebGLVertexArrayObject | null = null;
  let postVao: WebGLVertexArrayObject | null = null;
  let terrainDraw: Drawable | null = null;
  let pathDraw: Drawable | null = null;
  let lighthouseDraw: Drawable | null = null;
  let fenceDraw: Drawable | null = null;
  let waterDraw: Drawable | null = null;
  let foamDraw: Drawable | null = null;
  let beamDraw: { vao: WebGLVertexArrayObject; count: number } | null = null;
  let glowDraw: { vao: WebGLVertexArrayObject; count: number } | null = null;
  let mountainDraws: Drawable[] = [];
  let rockDraw: InstancedDrawable | null = null;
  let grassDraw: CardDrawable | null = null;
  let flowerDraw: CardDrawable | null = null;
  let pineDraw: CardDrawable | null = null;
  let oliveDraw: CardDrawable | null = null;
  let particleVao: WebGLVertexArrayObject | null = null;
  let particleCount = 0;

  let reflFbo: WebGLFramebuffer | null = null;
  let reflTex: WebGLTexture | null = null;
  let reflRbo: WebGLRenderbuffer | null = null;
  let reflW = 512;
  let reflH = 288;
  let sceneRT: RT | null = null;
  let bloomRT1: RT | null = null;
  let bloomRT2: RT | null = null;

  const tex = {
    grass: null as WebGLTexture | null,
    flower: null as WebGLTexture | null,
    pine: null as WebGLTexture | null,
    olive: null as WebGLTexture | null,
  };

  let skyProg: WebGLProgram | null = null;
  let worldProg: WebGLProgram | null = null;
  let instProg: WebGLProgram | null = null;
  let cardProg: WebGLProgram | null = null;
  let waterProg: WebGLProgram | null = null;
  let foamProg: WebGLProgram | null = null;
  let beamProg: WebGLProgram | null = null;
  let glowProg: WebGLProgram | null = null;
  let particleProg: WebGLProgram | null = null;
  let brightProg: WebGLProgram | null = null;
  let blurProg: WebGLProgram | null = null;
  let compositeProg: WebGLProgram | null = null;

  const uni = {
    sky: {} as Record<string, WebGLUniformLocation | null>,
    world: {} as Record<string, WebGLUniformLocation | null>,
    inst: {} as Record<string, WebGLUniformLocation | null>,
    card: {} as Record<string, WebGLUniformLocation | null>,
    water: {} as Record<string, WebGLUniformLocation | null>,
    foam: {} as Record<string, WebGLUniformLocation | null>,
    beam: {} as Record<string, WebGLUniformLocation | null>,
    glow: {} as Record<string, WebGLUniformLocation | null>,
    particle: {} as Record<string, WebGLUniformLocation | null>,
    bright: {} as Record<string, WebGLUniformLocation | null>,
    blur: {} as Record<string, WebGLUniformLocation | null>,
    composite: {} as Record<string, WebGLUniformLocation | null>,
  };

  /* ------------------------------ GL 工具 ------------------------------ */

  function compileShader(type: number, src: string) {
    if (!glRef) return null;
    const sh = glRef.createShader(type);
    if (!sh) return null;
    glRef.shaderSource(sh, src);
    glRef.compileShader(sh);
    if (!glRef.getShaderParameter(sh, glRef.COMPILE_STATUS)) {
      console.warn('[journey] shader error:', glRef.getShaderInfoLog(sh));
      glRef.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function makeProgram(vsSrc: string, fsSrc: string, names: string[]) {
    if (!glRef) return null;
    const vs = compileShader(glRef.VERTEX_SHADER, vsSrc);
    const fs = compileShader(glRef.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const prog = glRef.createProgram();
    if (!prog) return null;
    glRef.attachShader(prog, vs);
    glRef.attachShader(prog, fs);
    glRef.linkProgram(prog);
    glRef.deleteShader(vs);
    glRef.deleteShader(fs);
    if (!glRef.getProgramParameter(prog, glRef.LINK_STATUS)) {
      console.warn('[journey] link error:', glRef.getProgramInfoLog(prog));
      glRef.deleteProgram(prog);
      return null;
    }
    const locs: Record<string, WebGLUniformLocation | null> = {};
    for (const name of names) locs[name] = glRef.getUniformLocation(prog, name);
    return { prog, locs };
  }

  function makeMeshDrawable(mesh: MeshData): Drawable | null {
    if (!glRef) return null;
    const vao = glRef.createVertexArray();
    if (!vao) return null;
    glRef.bindVertexArray(vao);
    const addAttr = (loc: number, data: Float32Array, size: number) => {
      const buf = glRef!.createBuffer();
      glRef!.bindBuffer(glRef!.ARRAY_BUFFER, buf);
      glRef!.bufferData(glRef!.ARRAY_BUFFER, data, glRef!.STATIC_DRAW);
      glRef!.enableVertexAttribArray(loc);
      glRef!.vertexAttribPointer(loc, size, glRef!.FLOAT, false, 0, 0);
    };
    addAttr(0, mesh.positions, 3);
    addAttr(1, mesh.normals, 3);
    addAttr(2, mesh.colors, 3);
    const ib = glRef.createBuffer();
    glRef.bindBuffer(glRef.ELEMENT_ARRAY_BUFFER, ib);
    glRef.bufferData(glRef.ELEMENT_ARRAY_BUFFER, mesh.indices, glRef.STATIC_DRAW);
    glRef.bindVertexArray(null);
    return { vao, count: mesh.indices.length };
  }

  function makeUvMeshDrawable(mesh: { positions: Float32Array; uvs: Float32Array; indices: Uint32Array }): Drawable | null {
    if (!glRef) return null;
    const vao = glRef.createVertexArray();
    if (!vao) return null;
    glRef.bindVertexArray(vao);
    const addAttr = (loc: number, data: Float32Array, size: number) => {
      const buf = glRef!.createBuffer();
      glRef!.bindBuffer(glRef!.ARRAY_BUFFER, buf);
      glRef!.bufferData(glRef!.ARRAY_BUFFER, data, glRef!.STATIC_DRAW);
      glRef!.enableVertexAttribArray(loc);
      glRef!.vertexAttribPointer(loc, size, glRef!.FLOAT, false, 0, 0);
    };
    addAttr(0, mesh.positions, 3);
    addAttr(1, mesh.uvs, 2);
    const ib = glRef.createBuffer();
    glRef.bindBuffer(glRef.ELEMENT_ARRAY_BUFFER, ib);
    glRef.bufferData(glRef.ELEMENT_ARRAY_BUFFER, mesh.indices, glRef.STATIC_DRAW);
    glRef.bindVertexArray(null);
    return { vao, count: mesh.indices.length };
  }

  function makeInstancedDrawable(mesh: MeshData, instances: Instances): InstancedDrawable | null {
    if (!glRef) return null;
    const vao = glRef.createVertexArray();
    if (!vao) return null;
    glRef.bindVertexArray(vao);
    const addAttr = (loc: number, data: Float32Array, size: number) => {
      const buf = glRef!.createBuffer();
      glRef!.bindBuffer(glRef!.ARRAY_BUFFER, buf);
      glRef!.bufferData(glRef!.ARRAY_BUFFER, data, glRef!.STATIC_DRAW);
      glRef!.enableVertexAttribArray(loc);
      glRef!.vertexAttribPointer(loc, size, glRef!.FLOAT, false, 0, 0);
    };
    addAttr(0, mesh.positions, 3);
    addAttr(1, mesh.normals, 3);
    addAttr(2, mesh.colors, 3);
    const ibuf = glRef.createBuffer();
    glRef.bindBuffer(glRef.ARRAY_BUFFER, ibuf);
    glRef.bufferData(glRef.ARRAY_BUFFER, instances.data, glRef.STATIC_DRAW);
    const stride = 40;
    const instAttr = (loc: number, size: number, offset: number) => {
      glRef!.enableVertexAttribArray(loc);
      glRef!.vertexAttribPointer(loc, size, glRef!.FLOAT, false, stride, offset);
      glRef!.vertexAttribDivisor(loc, 1);
    };
    instAttr(3, 3, 0);
    instAttr(4, 3, 12);
    instAttr(5, 1, 24);
    instAttr(6, 3, 28);
    const ib = glRef.createBuffer();
    glRef.bindBuffer(glRef.ELEMENT_ARRAY_BUFFER, ib);
    glRef.bufferData(glRef.ELEMENT_ARRAY_BUFFER, mesh.indices, glRef.STATIC_DRAW);
    glRef.bindVertexArray(null);
    return { vao, count: mesh.indices.length, instances: instances.count };
  }

  function makeCardDrawable(geo: CardGeometry, instances: Instances): CardDrawable | null {
    if (!glRef) return null;
    const vao = glRef.createVertexArray();
    if (!vao) return null;
    glRef.bindVertexArray(vao);
    const addBuf = (loc: number, data: Float32Array, size: number) => {
      const b = glRef!.createBuffer();
      glRef!.bindBuffer(glRef!.ARRAY_BUFFER, b);
      glRef!.bufferData(glRef!.ARRAY_BUFFER, data, glRef!.STATIC_DRAW);
      glRef!.enableVertexAttribArray(loc);
      glRef!.vertexAttribPointer(loc, size, glRef!.FLOAT, false, 0, 0);
    };
    addBuf(0, geo.positions, 3);
    addBuf(1, geo.uvs, 2);
    const ibuf = glRef.createBuffer();
    glRef.bindBuffer(glRef.ARRAY_BUFFER, ibuf);
    glRef.bufferData(glRef.ARRAY_BUFFER, instances.data, glRef.STATIC_DRAW);
    const stride = 40;
    const instAttr = (loc: number, size: number, offset: number) => {
      glRef!.enableVertexAttribArray(loc);
      glRef!.vertexAttribPointer(loc, size, glRef!.FLOAT, false, stride, offset);
      glRef!.vertexAttribDivisor(loc, 1);
    };
    instAttr(2, 3, 0);
    instAttr(3, 3, 12);
    instAttr(4, 1, 24);
    instAttr(5, 3, 28);
    const ib = glRef.createBuffer();
    glRef.bindBuffer(glRef.ELEMENT_ARRAY_BUFFER, ib);
    glRef.bufferData(glRef.ELEMENT_ARRAY_BUFFER, geo.indices, glRef.STATIC_DRAW);
    glRef.bindVertexArray(null);
    return { vao, count: geo.indices.length, instances: instances.count };
  }

  function makeTextureFromCanvas(src: HTMLCanvasElement) {
    if (!glRef) return null;
    const t = glRef.createTexture();
    glRef.bindTexture(glRef.TEXTURE_2D, t);
    glRef.pixelStorei(glRef.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    glRef.pixelStorei(glRef.UNPACK_FLIP_Y_WEBGL, true);
    glRef.texImage2D(glRef.TEXTURE_2D, 0, glRef.RGBA, glRef.RGBA, glRef.UNSIGNED_BYTE, src);
    glRef.pixelStorei(glRef.UNPACK_FLIP_Y_WEBGL, false);
    glRef.texParameteri(glRef.TEXTURE_2D, glRef.TEXTURE_MIN_FILTER, glRef.LINEAR_MIPMAP_LINEAR);
    glRef.texParameteri(glRef.TEXTURE_2D, glRef.TEXTURE_MAG_FILTER, glRef.LINEAR);
    glRef.texParameteri(glRef.TEXTURE_2D, glRef.TEXTURE_WRAP_S, glRef.CLAMP_TO_EDGE);
    glRef.texParameteri(glRef.TEXTURE_2D, glRef.TEXTURE_WRAP_T, glRef.CLAMP_TO_EDGE);
    glRef.generateMipmap(glRef.TEXTURE_2D);
    return t;
  }

  function createRT(w: number, h: number, withDepth: boolean): RT | null {
    if (!glRef) return null;
    const texture = glRef.createTexture();
    if (!texture) return null;
    glRef.bindTexture(glRef.TEXTURE_2D, texture);
    const internal = useFloatRT ? glRef.RGBA16F : glRef.RGBA;
    const type = useFloatRT ? glRef.HALF_FLOAT : glRef.UNSIGNED_BYTE;
    glRef.texImage2D(glRef.TEXTURE_2D, 0, internal, w, h, 0, glRef.RGBA, type, null);
    glRef.texParameteri(glRef.TEXTURE_2D, glRef.TEXTURE_MIN_FILTER, glRef.LINEAR);
    glRef.texParameteri(glRef.TEXTURE_2D, glRef.TEXTURE_MAG_FILTER, glRef.LINEAR);
    glRef.texParameteri(glRef.TEXTURE_2D, glRef.TEXTURE_WRAP_S, glRef.CLAMP_TO_EDGE);
    glRef.texParameteri(glRef.TEXTURE_2D, glRef.TEXTURE_WRAP_T, glRef.CLAMP_TO_EDGE);
    const fbo = glRef.createFramebuffer();
    if (!fbo) return null;
    glRef.bindFramebuffer(glRef.FRAMEBUFFER, fbo);
    glRef.framebufferTexture2D(glRef.FRAMEBUFFER, glRef.COLOR_ATTACHMENT0, glRef.TEXTURE_2D, texture, 0);
    if (withDepth) {
      const rbo = glRef.createRenderbuffer();
      glRef.bindRenderbuffer(glRef.RENDERBUFFER, rbo);
      glRef.renderbufferStorage(glRef.RENDERBUFFER, glRef.DEPTH_COMPONENT24, w, h);
      glRef.framebufferRenderbuffer(glRef.FRAMEBUFFER, glRef.DEPTH_ATTACHMENT, glRef.RENDERBUFFER, rbo);
    }
    const ok = glRef.checkFramebufferStatus(glRef.FRAMEBUFFER) === glRef.FRAMEBUFFER_COMPLETE;
    glRef.bindFramebuffer(glRef.FRAMEBUFFER, null);
    if (!ok) return null;
    return { fbo, tex: texture, w, h };
  }

  function initGL() {
    if (!glRef) {
      canRender = false;
      return;
    }
    useFloatRT = !!glRef.getExtension('EXT_color_buffer_float');
    const sky = makeProgram(SKY_VERT, SKY_FRAG, ['uResolution', 'uCamForward', 'uCamRight', 'uCamUp', 'uTanHalfFov', 'uAspect', 'uTime', 'uSunDir', 'uSkyFlip']);
    const world = makeProgram(WORLD_VERT, WORLD_FRAG, ['uViewProj', 'uMirror', 'uWaterY', 'uCamPos', 'uSunDir', 'uFogColor']);
    const inst = makeProgram(INST_VERT, WORLD_FRAG, ['uViewProj', 'uTime', 'uMirror', 'uWaterY', 'uSwayMode', 'uCamPos', 'uSunDir', 'uFogColor']);
    const card = makeProgram(CARD_VERT, CARD_FRAG, ['uViewProj', 'uTime', 'uMirror', 'uWaterY', 'uSwayMode', 'uTex', 'uCamPos', 'uFogColor', 'uSunDir']);
    const water = makeProgram(WATER_VERT, WATER_FRAG, ['uViewProj', 'uCamPos', 'uSunDir', 'uFogColor', 'uTime', 'uResolution', 'uReflection', 'uRipples[0]']);
    const foam = makeProgram(FOAM_VERT, FOAM_FRAG, ['uViewProj', 'uTime', 'uCamPos', 'uFogColor']);
    const beam = makeProgram(BEAM_VERT, BEAM_FRAG, ['uViewProj', 'uBeamPos', 'uBeamAngle', 'uCamPos', 'uFogColor']);
    const glow = makeProgram(GLOW_VERT, GLOW_FRAG, ['uViewProj', 'uCenter', 'uSize', 'uCamRight', 'uCamUp', 'uColor', 'uAlpha']);
    const particle = makeProgram(PARTICLE_VERT, PARTICLE_FRAG, ['uViewProj', 'uTime', 'uDpr']);
    const bright = makeProgram(POST_VERT, BRIGHT_FRAG, ['uScene', 'uResolution', 'uThreshold']);
    const blur = makeProgram(POST_VERT, BLUR_FRAG, ['uTex', 'uResolution', 'uDir']);
    const composite = makeProgram(POST_VERT, COMPOSITE_FRAG, ['uScene', 'uBloom', 'uResolution', 'uTime', 'uExposure', 'uBloomStrength']);

    if (!sky || !world || !inst || !card || !water || !foam || !beam || !glow || !particle) {
      canRender = false;
      return;
    }
    skyProg = sky.prog;
    worldProg = world.prog;
    instProg = inst.prog;
    cardProg = card.prog;
    waterProg = water.prog;
    foamProg = foam.prog;
    beamProg = beam.prog;
    glowProg = glow.prog;
    particleProg = particle.prog;
    uni.sky = sky.locs;
    uni.world = world.locs;
    uni.inst = inst.locs;
    uni.card = card.locs;
    uni.water = water.locs;
    uni.foam = foam.locs;
    uni.beam = beam.locs;
    uni.glow = glow.locs;
    uni.particle = particle.locs;

    if (bright && blur && composite) {
      brightProg = bright.prog;
      blurProg = blur.prog;
      compositeProg = composite.prog;
      uni.bright = bright.locs;
      uni.blur = blur.locs;
      uni.composite = composite.locs;
    }

    skyVao = glRef.createVertexArray();
    postVao = glRef.createVertexArray();

    terrainDraw = makeMeshDrawable(buildTerrainMesh());
    pathDraw = makeMeshDrawable(buildPathMesh());
    lighthouseDraw = makeMeshDrawable(buildLighthouseMesh());
    fenceDraw = makeMeshDrawable(buildFenceMesh());
    waterDraw = makeMeshDrawable(buildWaterMesh());
    foamDraw = makeUvMeshDrawable(buildFoamMesh());
    const mountains = buildMountains().map((m) => makeMeshDrawable(m)).filter((d): d is Drawable => !!d);
    mountainDraws = mountains;

    // 光束
    const beamMesh = buildBeamMesh();
    const beamVao = glRef.createVertexArray();
    if (beamVao) {
      glRef.bindVertexArray(beamVao);
      const b = glRef.createBuffer();
      glRef.bindBuffer(glRef.ARRAY_BUFFER, b);
      glRef.bufferData(glRef.ARRAY_BUFFER, beamMesh.positions, glRef.STATIC_DRAW);
      glRef.enableVertexAttribArray(0);
      glRef.vertexAttribPointer(0, 3, glRef.FLOAT, false, 0, 0);
      const u = glRef.createBuffer();
      glRef.bindBuffer(glRef.ARRAY_BUFFER, u);
      glRef.bufferData(glRef.ARRAY_BUFFER, beamMesh.uvs, glRef.STATIC_DRAW);
      glRef.enableVertexAttribArray(1);
      glRef.vertexAttribPointer(1, 2, glRef.FLOAT, false, 0, 0);
      const ib = glRef.createBuffer();
      glRef.bindBuffer(glRef.ELEMENT_ARRAY_BUFFER, ib);
      glRef.bufferData(glRef.ELEMENT_ARRAY_BUFFER, beamMesh.indices, glRef.STATIC_DRAW);
      glRef.bindVertexArray(null);
      beamDraw = { vao: beamVao, count: beamMesh.indices.length };
    }

    // 灯光光晕面片
    const gq = buildGlowQuad();
    const glowVao = glRef.createVertexArray();
    if (glowVao) {
      glRef.bindVertexArray(glowVao);
      const b = glRef.createBuffer();
      glRef.bindBuffer(glRef.ARRAY_BUFFER, b);
      glRef.bufferData(glRef.ARRAY_BUFFER, gq.positions, glRef.STATIC_DRAW);
      glRef.enableVertexAttribArray(0);
      glRef.vertexAttribPointer(0, 2, glRef.FLOAT, false, 0, 0);
      const ib = glRef.createBuffer();
      glRef.bindBuffer(glRef.ELEMENT_ARRAY_BUFFER, ib);
      glRef.bufferData(glRef.ELEMENT_ARRAY_BUFFER, gq.indices, glRef.STATIC_DRAW);
      glRef.bindVertexArray(null);
      glowDraw = { vao: glowVao, count: gq.indices.length };
    }

    // 卡片贴图
    tex.grass = makeTextureFromCanvas(makeGrassTexture(31, false));
    tex.flower = makeTextureFromCanvas(makeGrassTexture(67, true));
    tex.pine = makeTextureFromCanvas(makePineTexture(13));
    tex.olive = makeTextureFromCanvas(makeOliveTexture(29));

    const instData = buildCoastInstances();
    rockDraw = makeInstancedDrawable(buildRockMesh(), instData.rocks);
    grassDraw = makeCardDrawable(buildCrossCardGeometry(3, 1.85, 1), instData.grass);
    flowerDraw = makeCardDrawable(buildCrossCardGeometry(3, 1.85, 1), instData.flowers);
    pineDraw = makeCardDrawable(buildCrossCardGeometry(3, 0.667, 1), instData.pines);
    oliveDraw = makeCardDrawable(buildCrossCardGeometry(3, 0.667, 1), instData.olives);

    // 粒子
    const particles = buildParticleData();
    particleCount = particles.count;
    const pVao = glRef.createVertexArray();
    if (pVao) {
      glRef.bindVertexArray(pVao);
      const b = glRef.createBuffer();
      glRef.bindBuffer(glRef.ARRAY_BUFFER, b);
      glRef.bufferData(glRef.ARRAY_BUFFER, particles.pos, glRef.STATIC_DRAW);
      glRef.enableVertexAttribArray(0);
      glRef.vertexAttribPointer(0, 3, glRef.FLOAT, false, 0, 0);
      const ib = glRef.createBuffer();
      glRef.bindBuffer(glRef.ARRAY_BUFFER, ib);
      glRef.bufferData(glRef.ARRAY_BUFFER, particles.info, glRef.STATIC_DRAW);
      glRef.enableVertexAttribArray(1);
      glRef.vertexAttribPointer(1, 4, glRef.FLOAT, false, 0, 0);
      glRef.bindVertexArray(null);
      particleVao = pVao;
    }

    // 反射 FBO（尺寸随画布更新，见 recreateReflectionRT）
    recreateReflectionRT(reflW, reflH);

    glRef.enable(glRef.DEPTH_TEST);
    glRef.depthFunc(glRef.LEQUAL);
    glRef.disable(glRef.CULL_FACE);
    glRef.clearColor(0.06, 0.07, 0.13, 1);
  }

  function recreateReflectionRT(w: number, h: number) {
    if (!glRef) return;
    if (!reflTex) {
      reflTex = glRef.createTexture();
    }
    if (!reflFbo) {
      reflFbo = glRef.createFramebuffer();
    }
    if (!reflRbo) {
      reflRbo = glRef.createRenderbuffer();
    }
    if (!reflTex || !reflFbo || !reflRbo) {
      reflFbo = null;
      return;
    }
    glRef.bindTexture(glRef.TEXTURE_2D, reflTex);
    glRef.texImage2D(glRef.TEXTURE_2D, 0, glRef.RGBA, w, h, 0, glRef.RGBA, glRef.UNSIGNED_BYTE, null);
    glRef.texParameteri(glRef.TEXTURE_2D, glRef.TEXTURE_MIN_FILTER, glRef.LINEAR);
    glRef.texParameteri(glRef.TEXTURE_2D, glRef.TEXTURE_MAG_FILTER, glRef.LINEAR);
    glRef.texParameteri(glRef.TEXTURE_2D, glRef.TEXTURE_WRAP_S, glRef.CLAMP_TO_EDGE);
    glRef.texParameteri(glRef.TEXTURE_2D, glRef.TEXTURE_WRAP_T, glRef.CLAMP_TO_EDGE);
    glRef.bindFramebuffer(glRef.FRAMEBUFFER, reflFbo);
    glRef.framebufferTexture2D(glRef.FRAMEBUFFER, glRef.COLOR_ATTACHMENT0, glRef.TEXTURE_2D, reflTex, 0);
    glRef.bindRenderbuffer(glRef.RENDERBUFFER, reflRbo);
    glRef.renderbufferStorage(glRef.RENDERBUFFER, glRef.DEPTH_COMPONENT24, w, h);
    glRef.framebufferRenderbuffer(glRef.FRAMEBUFFER, glRef.DEPTH_ATTACHMENT, glRef.RENDERBUFFER, reflRbo);
    const ok = glRef.checkFramebufferStatus(glRef.FRAMEBUFFER) === glRef.FRAMEBUFFER_COMPLETE;
    glRef.bindFramebuffer(glRef.FRAMEBUFFER, null);
    glRef.bindRenderbuffer(glRef.RENDERBUFFER, null);
    if (!ok) reflFbo = null;
  }

  function recreatePostRT() {
    if (!glRef || !brightProg || !blurProg || !compositeProg) {
      postReady = false;
      return;
    }
    const sw = Math.max(2, canvas.width);
    const sh = Math.max(2, canvas.height);
    const halfW = Math.max(2, Math.round(sw / 2));
    const halfH = Math.max(2, Math.round(sh / 2));
    sceneRT = createRT(sw, sh, true);
    bloomRT1 = createRT(halfW, halfH, false);
    bloomRT2 = createRT(halfW, halfH, false);
    postReady = !!(sceneRT && bloomRT1 && bloomRT2);
  }

  /* ------------------------------ 相机 ------------------------------ */

  function updateCamera(dt: number, t: number) {
    const targetD = ps * TOTAL_DIST;
    const acc = (targetD - dist) * 11.0 - distVel * 5.6;
    distVel += acc * dt;
    dist += distVel * dt;
    if (Math.abs(targetD - dist) < 0.002 && Math.abs(distVel) < 0.004) {
      dist = targetD;
      distVel = 0;
    }
    dist = clamp(dist, 0, TOTAL_DIST + 4);
    const speed = Math.abs(distVel);
    const moving = clamp01(speed / 5.0);
    walkPhase += dt * (2.2 + Math.min(11, speed * 3.0));
    const bob = Math.sin(walkPhase * 2.0) * 0.04 * moving + Math.sin(t * 1.1) * 0.012;
    const sway = Math.sin(walkPhase * 0.5) * 0.055 * moving;
    const d = clamp(dist, 0, TOTAL_DIST + 4);
    camPos = [pathX(d) + sway + smx * 0.16, pathY(d) + EYE_HEIGHT + bob, -d];
    const dx = pathX(d + 3) - pathX(d - 3);
    const yawBase = Math.atan2(dx, 6.0) * 0.8;
    const pitchBase = -0.018 - 0.022 * smoothstep(60, 170, d);
    camYaw = yawBase + 0.1 + smx * 0.42;
    camPitch = clamp(pitchBase - smy * 0.2, -0.55, 0.5);
    const cp = Math.cos(camPitch);
    camForward = [Math.sin(camYaw) * cp, Math.sin(camPitch), -Math.cos(camYaw) * cp];
    camRight = [Math.cos(camYaw), 0, Math.sin(camYaw)];
    camUp = [-Math.sin(camYaw) * Math.sin(camPitch), cp, Math.cos(camYaw) * Math.sin(camPitch)];
  }

  /* ------------------------------ 渲染辅助 ------------------------------ */

  function drawSkyPass(t: number, resW: number, resH: number, flip: number) {
    if (!glRef || !skyProg || !skyVao) return;
    glRef.useProgram(skyProg);
    const u = uni.sky;
    glRef.uniform2f(u.uResolution, resW, resH);
    glRef.uniform3fv(u.uCamForward, camForward);
    glRef.uniform3fv(u.uCamRight, camRight);
    glRef.uniform3fv(u.uCamUp, camUp);
    glRef.uniform1f(u.uTanHalfFov, Math.tan(fovY / 2));
    glRef.uniform1f(u.uAspect, aspect);
    glRef.uniform1f(u.uTime, t);
    glRef.uniform3fv(u.uSunDir, SUN_DIR);
    glRef.uniform1f(u.uSkyFlip, flip);
    glRef.bindVertexArray(skyVao);
    glRef.disable(glRef.DEPTH_TEST);
    glRef.depthMask(false);
    glRef.drawArrays(glRef.TRIANGLES, 0, 3);
    glRef.depthMask(true);
    glRef.enable(glRef.DEPTH_TEST);
    glRef.bindVertexArray(null);
  }

  function drawWorldGeometry(viewProj: Float32Array, t: number, mirror: number, reflectionPass: boolean) {
    if (!glRef || !worldProg || !instProg || !cardProg) return;

    glRef.useProgram(worldProg);
    const wu = uni.world;
    glRef.uniformMatrix4fv(wu.uViewProj, false, viewProj);
    glRef.uniform1f(wu.uMirror, mirror);
    glRef.uniform1f(wu.uWaterY, WATER_Y);
    glRef.uniform3fv(wu.uCamPos, camPos);
    glRef.uniform3fv(wu.uSunDir, SUN_DIR);
    glRef.uniform3fv(wu.uFogColor, FOG_COLOR);

    const drawMesh = (d: Drawable | null) => {
      if (!d) return;
      glRef!.bindVertexArray(d.vao);
      glRef!.drawElements(glRef!.TRIANGLES, d.count, glRef!.UNSIGNED_INT, 0);
    };
    drawMesh(terrainDraw);
    drawMesh(pathDraw);
    drawMesh(lighthouseDraw);
    drawMesh(fenceDraw);
    for (const m of mountainDraws) drawMesh(m);

    // 岩石实例
    glRef.useProgram(instProg);
    const iu = uni.inst;
    glRef.uniformMatrix4fv(iu.uViewProj, false, viewProj);
    glRef.uniform1f(iu.uTime, t);
    glRef.uniform1f(iu.uMirror, mirror);
    glRef.uniform1f(iu.uWaterY, WATER_Y);
    glRef.uniform1i(iu.uSwayMode, 0);
    glRef.uniform3fv(iu.uCamPos, camPos);
    glRef.uniform3fv(iu.uSunDir, SUN_DIR);
    glRef.uniform3fv(iu.uFogColor, FOG_COLOR);
    if (rockDraw) {
      glRef.bindVertexArray(rockDraw.vao);
      glRef.drawElementsInstanced(glRef.TRIANGLES, rockDraw.count, glRef.UNSIGNED_INT, 0, rockDraw.instances);
    }

    // 卡片：树、草、野花
    glRef.useProgram(cardProg);
    const cu = uni.card;
    glRef.uniformMatrix4fv(cu.uViewProj, false, viewProj);
    glRef.uniform1f(cu.uTime, t);
    glRef.uniform1f(cu.uMirror, mirror);
    glRef.uniform1f(cu.uWaterY, WATER_Y);
    glRef.uniform3fv(cu.uCamPos, camPos);
    glRef.uniform3fv(cu.uFogColor, FOG_COLOR);
    glRef.uniform3fv(cu.uSunDir, SUN_DIR);
    glRef.uniform1i(cu.uTex, 0);
    const drawCard = (d: CardDrawable | null, texId: WebGLTexture | null, sway: number) => {
      if (!d || !texId) return;
      glRef!.activeTexture(glRef!.TEXTURE0);
      glRef!.bindTexture(glRef!.TEXTURE_2D, texId);
      glRef!.uniform1i(cu.uSwayMode, sway);
      glRef!.bindVertexArray(d.vao);
      glRef!.drawElementsInstanced(glRef!.TRIANGLES, d.count, glRef!.UNSIGNED_INT, 0, d.instances);
    };
    drawCard(pineDraw, tex.pine, 2);
    drawCard(oliveDraw, tex.olive, 2);
    if (!reflectionPass) {
      drawCard(grassDraw, tex.grass, 1);
      drawCard(flowerDraw, tex.flower, 1);
    }
    glRef.bindVertexArray(null);
  }

  function renderReflection(viewProj: Float32Array, t: number) {
    if (!glRef || !reflFbo || !reflTex) return;
    glRef.bindFramebuffer(glRef.FRAMEBUFFER, reflFbo);
    glRef.viewport(0, 0, reflW, reflH);
    glRef.clearColor(0.85, 0.56, 0.45, 1);
    glRef.clear(glRef.COLOR_BUFFER_BIT | glRef.DEPTH_BUFFER_BIT);
    drawSkyPass(t, reflW, reflH, 1);
    drawWorldGeometry(viewProj, t, 1, true);
    glRef.bindFramebuffer(glRef.FRAMEBUFFER, null);
  }

  function buildRippleUniforms() {
    const arr = new Float32Array(24);
    for (let i = 0; i < 6; i++) {
      const r = ripples[ripples.length - 1 - i];
      if (!r) continue;
      const k = clamp01(r.age / r.life);
      arr[i * 4] = r.x;
      arr[i * 4 + 1] = r.z;
      arr[i * 4 + 2] = r.maxR * (1 - Math.pow(1 - k, 2.2));
      arr[i * 4 + 3] = Math.pow(1 - k, 1.5) * r.strength;
    }
    return arr;
  }

  function drawScenePass(viewProj: Float32Array, t: number) {
    if (!glRef) return;
    glRef.clearColor(0.06, 0.07, 0.13, 1);
    glRef.clear(glRef.COLOR_BUFFER_BIT | glRef.DEPTH_BUFFER_BIT);
    drawSkyPass(t, canvas.width, canvas.height, 0);
    drawWorldGeometry(viewProj, t, 0, false);

    // 海面
    if (waterProg && waterDraw && reflTex) {
      const u = uni.water;
      glRef.useProgram(waterProg);
      glRef.uniformMatrix4fv(u.uViewProj, false, viewProj);
      glRef.uniform3fv(u.uCamPos, camPos);
      glRef.uniform3fv(u.uSunDir, SUN_DIR);
      glRef.uniform3fv(u.uFogColor, FOG_COLOR);
      glRef.uniform1f(u.uTime, t);
      glRef.uniform2f(u.uResolution, canvas.width, canvas.height);
      glRef.activeTexture(glRef.TEXTURE0);
      glRef.bindTexture(glRef.TEXTURE_2D, reflTex);
      glRef.uniform1i(u.uReflection, 0);
      glRef.uniform4fv(u['uRipples[0]'], buildRippleUniforms());
      glRef.bindVertexArray(waterDraw.vao);
      glRef.drawElements(glRef.TRIANGLES, waterDraw.count, glRef.UNSIGNED_INT, 0);
      glRef.bindVertexArray(null);
    }

    // 岸边泡沫
    if (foamProg && foamDraw) {
      const u = uni.foam;
      glRef.useProgram(foamProg);
      glRef.uniformMatrix4fv(u.uViewProj, false, viewProj);
      glRef.uniform1f(u.uTime, t);
      glRef.uniform3fv(u.uCamPos, camPos);
      glRef.uniform3fv(u.uFogColor, FOG_COLOR);
      glRef.enable(glRef.BLEND);
      glRef.blendFunc(glRef.SRC_ALPHA, glRef.ONE_MINUS_SRC_ALPHA);
      glRef.depthMask(false);
      glRef.bindVertexArray(foamDraw.vao);
      glRef.drawElements(glRef.TRIANGLES, foamDraw.count, glRef.UNSIGNED_INT, 0);
      glRef.bindVertexArray(null);
      glRef.depthMask(true);
      glRef.disable(glRef.BLEND);
    }

    // 灯塔光束
    const lanternY = lhBaseY + 9.4 + 0.32 + 0.75;
    const lanternPos: Vec3 = [lhWorldX, lanternY, lhWorldZ];
    if (beamProg && beamDraw) {
      const u = uni.beam;
      glRef.useProgram(beamProg);
      glRef.uniformMatrix4fv(u.uViewProj, false, viewProj);
      glRef.uniform3fv(u.uBeamPos, lanternPos);
      glRef.uniform3fv(u.uCamPos, camPos);
      glRef.uniform3fv(u.uFogColor, FOG_COLOR);
      glRef.enable(glRef.BLEND);
      glRef.blendFunc(glRef.ONE, glRef.ONE);
      glRef.depthMask(false);
      glRef.bindVertexArray(beamDraw.vao);
      const a = t * 0.42 + 0.7;
      glRef.uniform1f(u.uBeamAngle, a);
      glRef.drawElements(glRef.TRIANGLES, beamDraw.count, glRef.UNSIGNED_INT, 0);
      glRef.uniform1f(u.uBeamAngle, a + Math.PI);
      glRef.drawElements(glRef.TRIANGLES, beamDraw.count, glRef.UNSIGNED_INT, 0);
      glRef.bindVertexArray(null);
      glRef.depthMask(true);
      glRef.disable(glRef.BLEND);
    }

    // 林间/海边的暖色光点
    if (particleProg && particleVao) {
      const u = uni.particle;
      glRef.useProgram(particleProg);
      glRef.uniformMatrix4fv(u.uViewProj, false, viewProj);
      glRef.uniform1f(u.uTime, t);
      glRef.uniform1f(u.uDpr, dpr);
      glRef.enable(glRef.BLEND);
      glRef.blendFunc(glRef.SRC_ALPHA, glRef.ONE);
      glRef.depthMask(false);
      glRef.bindVertexArray(particleVao);
      glRef.drawArrays(glRef.POINTS, 0, particleCount);
      glRef.bindVertexArray(null);
      glRef.depthMask(true);
      glRef.disable(glRef.BLEND);
    }

    // 灯塔灯火泛光
    if (glowProg && glowDraw) {
      const u = uni.glow;
      glRef.useProgram(glowProg);
      glRef.uniformMatrix4fv(u.uViewProj, false, viewProj);
      glRef.uniform3fv(u.uCenter, lanternPos);
      glRef.uniform3fv(u.uCamRight, camRight);
      glRef.uniform3fv(u.uCamUp, camUp);
      glRef.enable(glRef.BLEND);
      glRef.blendFunc(glRef.ONE, glRef.ONE);
      glRef.disable(glRef.DEPTH_TEST);
      glRef.bindVertexArray(glowDraw.vao);
      glRef.uniform2f(u.uSize, 7.5, 7.5);
      glRef.uniform3f(u.uColor, 1.0, 0.56, 0.25);
      glRef.uniform1f(u.uAlpha, 0.2);
      glRef.drawElements(glRef.TRIANGLES, glowDraw.count, glRef.UNSIGNED_INT, 0);
      glRef.uniform2f(u.uSize, 3.0, 3.0);
      glRef.uniform3f(u.uColor, 1.0, 0.82, 0.5);
      glRef.uniform1f(u.uAlpha, 0.45);
      glRef.drawElements(glRef.TRIANGLES, glowDraw.count, glRef.UNSIGNED_INT, 0);
      glRef.bindVertexArray(null);
      glRef.enable(glRef.DEPTH_TEST);
      glRef.disable(glRef.BLEND);
    }
  }

  function runPost(t: number) {
    if (!glRef || !postReady || !sceneRT || !bloomRT1 || !bloomRT2 || !brightProg || !blurProg || !compositeProg) return;
    glRef.disable(glRef.DEPTH_TEST);
    glRef.depthMask(false);
    glRef.bindVertexArray(postVao);

    // 亮部提取
    glRef.bindFramebuffer(glRef.FRAMEBUFFER, bloomRT1.fbo);
    glRef.viewport(0, 0, bloomRT1.w, bloomRT1.h);
    glRef.useProgram(brightProg);
    glRef.activeTexture(glRef.TEXTURE0);
    glRef.bindTexture(glRef.TEXTURE_2D, sceneRT.tex);
    glRef.uniform1i(uni.bright.uScene, 0);
    glRef.uniform2f(uni.bright.uResolution, bloomRT1.w, bloomRT1.h);
    glRef.uniform1f(uni.bright.uThreshold, 1.22);
    glRef.drawArrays(glRef.TRIANGLES, 0, 3);

    // 高斯模糊 H/V × 2
    glRef.useProgram(blurProg);
    glRef.uniform1i(uni.blur.uTex, 0);
    const pingpong: [RT, RT][] = [
      [bloomRT1, bloomRT2],
      [bloomRT2, bloomRT1],
      [bloomRT1, bloomRT2],
      [bloomRT2, bloomRT1],
    ];
    const dirs: [number, number][] = [
      [1.5, 0],
      [0, 1.5],
      [2.6, 0],
      [0, 2.6],
    ];
    for (let i = 0; i < 4; i++) {
      const src = pingpong[i][0];
      const dst = pingpong[i][1];
      glRef.bindFramebuffer(glRef.FRAMEBUFFER, dst.fbo);
      glRef.viewport(0, 0, dst.w, dst.h);
      glRef.activeTexture(glRef.TEXTURE0);
      glRef.bindTexture(glRef.TEXTURE_2D, src.tex);
      glRef.uniform2f(uni.blur.uResolution, dst.w, dst.h);
      glRef.uniform2f(uni.blur.uDir, dirs[i][0], dirs[i][1]);
      glRef.drawArrays(glRef.TRIANGLES, 0, 3);
    }

    // 合成到屏幕
    glRef.bindFramebuffer(glRef.FRAMEBUFFER, null);
    glRef.viewport(0, 0, canvas.width, canvas.height);
    glRef.useProgram(compositeProg);
    glRef.activeTexture(glRef.TEXTURE0);
    glRef.bindTexture(glRef.TEXTURE_2D, sceneRT.tex);
    glRef.uniform1i(uni.composite.uScene, 0);
    glRef.activeTexture(glRef.TEXTURE1);
    glRef.bindTexture(glRef.TEXTURE_2D, bloomRT1.tex);
    glRef.uniform1i(uni.composite.uBloom, 1);
    glRef.uniform2f(uni.composite.uResolution, canvas.width, canvas.height);
    glRef.uniform1f(uni.composite.uTime, t);
    glRef.uniform1f(uni.composite.uExposure, 1.04);
    glRef.uniform1f(uni.composite.uBloomStrength, 0.34);
    glRef.drawArrays(glRef.TRIANGLES, 0, 3);
    glRef.bindVertexArray(null);
    glRef.activeTexture(glRef.TEXTURE0);
    glRef.enable(glRef.DEPTH_TEST);
    glRef.depthMask(true);
  }

  function renderFrame(now: number) {
    if (!glRef) return;
    void now;
    const t = elapsed;
    aspect = W / Math.max(1, H);
    const proj = mat4Perspective(fovY, aspect, 0.22, 2400);
    const view = mat4ViewFromBasis(camPos, camRight, camUp, camForward);
    const viewProj = mat4Multiply(proj, view);

    renderReflection(viewProj, t);

    if (postReady && sceneRT) {
      glRef.bindFramebuffer(glRef.FRAMEBUFFER, sceneRT.fbo);
      glRef.viewport(0, 0, sceneRT.w, sceneRT.h);
      drawScenePass(viewProj, t);
      runPost(t);
    } else {
      glRef.bindFramebuffer(glRef.FRAMEBUFFER, null);
      glRef.viewport(0, 0, canvas.width, canvas.height);
      drawScenePass(viewProj, t);
    }
  }

  /* ------------------------------ 2D 降级 ------------------------------ */

  function drawFallback() {
    const c = fallbackCtx2d;
    if (!c) return;
    const sky = c.createLinearGradient(0, 0, 0, H * 0.58);
    sky.addColorStop(0, '#0c1332');
    sky.addColorStop(0.45, '#663f78');
    sky.addColorStop(1, '#ffb36b');
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgba(255,210,140,0.92)';
    c.beginPath();
    c.arc(W * 0.72, H * 0.4, Math.min(W, H) * 0.06, 0, TAU);
    c.fill();
    c.fillStyle = '#14172b';
    c.beginPath();
    c.moveTo(0, H * 0.64);
    c.quadraticCurveTo(W * 0.28, H * 0.55, W * 0.5, H * 0.68);
    c.quadraticCurveTo(W * 0.7, H * 0.62, W, H * 0.7);
    c.lineTo(W, H);
    c.lineTo(0, H);
    c.closePath();
    c.fill();
    const sea = c.createLinearGradient(0, H * 0.58, 0, H);
    sea.addColorStop(0, '#c98c6a');
    sea.addColorStop(0.22, '#405d80');
    sea.addColorStop(1, '#08162b');
    c.fillStyle = sea;
    c.fillRect(W * 0.5, H * 0.58, W * 0.5, H * 0.42);
  }

  function fallbackLoop() {
    if (!fallbackCtx2d) return;
    if (staticMode) {
      rafId = 0;
      return;
    }
    targetPFromScroll();
    ps += (targetP - ps) * 0.12;
    drawFallback();
    updateDom();
    rafId = requestAnimationFrame(fallbackLoop);
  }

  /* ------------------------------ 尺寸与交互 ------------------------------ */

  function resize() {
    const rect = stage.getBoundingClientRect();
    W = Math.max(320, rect.width || window.innerWidth);
    H = Math.max(420, rect.height || window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, W < 760 ? 1.5 : 1.8);
    const aspectNow = W / Math.max(1, H);
    baseFovDeg = aspectNow < 1 ? lerp(57, 71, clamp01((1.05 - aspectNow) / 0.55)) : lerp(57, 50, clamp01((aspectNow - 1.4) / 0.6));
    fovY = (baseFovDeg * Math.PI) / 180;
    if (canRender && glRef) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    } else {
      canvas.width = Math.round(W);
      canvas.height = Math.round(H);
    }
    ripples.length = 0;
    if (canRender && glRef) {
      const rw = clamp(Math.round(canvas.width * 0.62), 256, 1280);
      const rh = clamp(Math.round(canvas.height * 0.62), 256, 1280);
      if (rw !== reflW || rh !== reflH) {
        reflW = rw;
        reflH = rh;
        recreateReflectionRT(reflW, reflH);
      }
      recreatePostRT();
    }
  }

  function targetPFromScroll() {
    const rect = root.getBoundingClientRect();
    const total = Math.max(1, root.offsetHeight - window.innerHeight);
    targetP = clamp01(-rect.top / total);
  }

  function screenRay(clientX: number, clientY: number) {
    const rect = canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
    const tanHalf = Math.tan(fovY / 2);
    const dir = normalize3([
      camForward[0] + camRight[0] * nx * aspect * tanHalf + camUp[0] * ny * tanHalf,
      camForward[1] + camRight[1] * nx * aspect * tanHalf + camUp[1] * ny * tanHalf,
      camForward[2] + camRight[2] * nx * aspect * tanHalf + camUp[2] * ny * tanHalf,
    ]);
    if (Math.abs(dir[1]) < 0.0001) return null;
    const tHit = (WATER_Y - camPos[1]) / dir[1];
    if (tHit <= 0) return null;
    const x = camPos[0] + dir[0] * tHit;
    const z = camPos[2] + dir[2] * tHit;
    if (z > 16 || z < -2280 || x < -310 || x > 1580) return null;
    return { x, z };
  }

  function spawnRipple(x: number, z: number, strength = 1) {
    ripples.push({
      x,
      z,
      age: 0,
      life: 1.9 + Math.random() * 0.9,
      maxR: 3.2 + Math.random() * 4.6,
      strength: strength * (0.85 + Math.random() * 0.3),
    });
    if (ripples.length > 18) ripples.shift();
  }

  function updateRipples(dt: number) {
    for (const r of ripples) r.age += dt;
    for (let i = ripples.length - 1; i >= 0; i--) {
      if (ripples[i].age >= ripples[i].life) ripples.splice(i, 1);
    }
    fishTimer -= dt;
    if (fishTimer <= 0) {
      fishTimer = 3.4 + Math.random() * 4.6;
      const x = camPos[0] + 8 + Math.random() * 60;
      const z = camPos[2] - 14 - Math.random() * 50;
      if (z < 16) spawnRipple(x, z, 0.4);
    }
  }

  function updatePointer(e: PointerEvent) {
    const r = stage.getBoundingClientRect();
    const x = clamp(e.clientX - r.left, 0, r.width);
    const y = clamp(e.clientY - r.top, 0, r.height);
    pointerActive = true;
    pointerX = x;
    pointerY = y;
    mx = clamp((x / r.width - 0.5) * 2, -1, 1);
    my = clamp((y / r.height - 0.5) * 2, -1, 1);
    const now = performance.now();
    const xyDist = Math.hypot(x - lastPX, y - lastPY);
    if (xyDist > 12 && now - lastRippleAt > 90) {
      const hit = screenRay(e.clientX, e.clientY);
      if (hit) {
        spawnRipple(hit.x, hit.z, 0.55 + Math.min(0.6, xyDist / 160));
        lastRippleAt = now;
      }
    }
    lastPX = x;
    lastPY = y;
  }

  /* ------------------------------ DOM ------------------------------ */

  function updateDom() {
    if (heroEl) {
      const heroA = 1 - smoothstep(0.045, 0.16, ps);
      heroEl.style.opacity = heroA.toFixed(3);
      heroEl.style.setProperty('--hero-shift', `${(-(1 - heroA) * 34).toFixed(2)}px`);
      heroEl.classList.toggle('is-hidden', heroA < 0.03);
    }
    const weights = [
      smoothstep(0.19, 0.27, ps) * (1 - smoothstep(0.44, 0.51, ps)),
      smoothstep(0.52, 0.59, ps) * (1 - smoothstep(0.71, 0.78, ps)),
      smoothstep(0.79, 0.87, ps),
    ];
    chapterEls.forEach((el, i) => {
      const w = weights[i] ?? 0;
      el.style.opacity = w.toFixed(3);
      el.style.setProperty('--shift', `${((1 - w) * 28).toFixed(2)}px`);
      el.classList.toggle('is-active', w > 0.06);
      el.style.visibility = w > 0.02 ? 'visible' : 'hidden';
    });
    const stages = [
      { limit: 0.22, name: '启程' },
      { limit: 0.52, name: '海岸' },
      { limit: 0.78, name: '海崖' },
      { limit: 2, name: '灯塔' },
    ];
    let idx = stages.length - 1;
    for (let i = 0; i < stages.length; i++) {
      if (ps < stages[i].limit) {
        idx = i;
        break;
      }
    }
    if (idx !== activeStage) {
      activeStage = idx;
      if (numEl) numEl.textContent = String(idx + 1).padStart(2, '0');
      if (nameEl) nameEl.textContent = stages[idx].name;
    }
    if (barEl) barEl.style.transform = `scaleX(${ps.toFixed(4)})`;
    if (cueEl) {
      const a = 1 - smoothstep(0.012, 0.06, ps);
      cueEl.style.opacity = a.toFixed(3);
      cueEl.classList.toggle('is-hidden', a < 0.02);
    }
    if (endCueEl) {
      const a = smoothstep(0.962, 0.994, ps);
      endCueEl.style.opacity = a.toFixed(3);
      endCueEl.classList.toggle('is-hidden', a < 0.02);
    }
  }

  /* ------------------------------ 循环 ------------------------------ */

  function tick(now: number) {
    rafId = 0;
    if (document.hidden || !inView) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;
    elapsed += dt;
    ps += (targetP - ps) * 0.09;
    if (Math.abs(targetP - ps) < 0.00015) ps = targetP;
    smx += (mx - smx) * Math.min(1, dt * 5);
    smy += (my - smy) * Math.min(1, dt * 5);
    updateCamera(dt, elapsed);
    updateRipples(dt);
    if (canRender) renderFrame(now);
    updateDom();
    if (!rafId && !staticMode) rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (staticMode || rafId) return;
    if (document.hidden || !inView) return;
    lastFrame = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function renderStaticFrame() {
    targetPFromScroll();
    ps = targetP;
    dist = ps * TOTAL_DIST;
    distVel = 0;
    elapsed = 0;
    smx = 0;
    smy = 0;
    updateCamera(0.016, 0.8);
    updateDom();
    if (glRef && canRender) renderFrame(0);
  }

  function applyMode() {
    staticMode = reducedQuery.matches;
    root.classList.toggle('is-ready', !staticMode);
    root.classList.toggle('is-static', staticMode);
    stopLoop();
    resize();
    targetPFromScroll();
    if (staticMode) {
      renderStaticFrame();
      return;
    }
    ps = targetP;
    dist = ps * TOTAL_DIST;
    distVel = 0;
    startLoop();
  }

  /* ------------------------------ 启动 ------------------------------ */

  if (gl) {
    initGL();
    if (!canRender) {
      fallbackCtx2d = canvas.getContext('2d');
      glRef = null;
    }
  } else {
    fallbackCtx2d = canvas.getContext('2d');
  }

  window.addEventListener('scroll', () => targetPFromScroll(), { passive: true });

  stage.addEventListener('pointermove', (e) => {
    updatePointer(e);
    if (staticMode && canRender) renderStaticFrame();
  });
  stage.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement | null)?.closest('a, button')) return;
    updatePointer(e);
    const hit = screenRay(e.clientX, e.clientY);
    if (hit) {
      spawnRipple(hit.x, hit.z, 1.15);
      spawnRipple(hit.x + 1.2, hit.z - 1.0, 0.8);
      if (staticMode && canRender) renderStaticFrame();
    }
  });
  stage.addEventListener('pointerleave', () => {
    pointerActive = false;
  });
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse') pointerActive = false;
  });

  const resizeObserver = new ResizeObserver(() => {
    resize();
    targetPFromScroll();
    if (staticMode) renderStaticFrame();
    else if (!rafId) startLoop();
  });
  resizeObserver.observe(stage);

  const intersectionObserver = new IntersectionObserver(
    (entries) => {
      inView = entries[0]?.isIntersecting ?? true;
      if (inView) startLoop();
      else stopLoop();
    },
    { rootMargin: '80px' },
  );
  intersectionObserver.observe(root);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else startLoop();
  });

  reducedQuery.addEventListener('change', applyMode);

  if (!gl || !canRender) {
    if (!fallbackCtx2d) fallbackCtx2d = canvas.getContext('2d');
    root.classList.toggle('is-ready', !reducedQuery.matches);
    root.classList.toggle('is-static', reducedQuery.matches);
    resize();
    if (fallbackCtx2d) {
      if (reducedQuery.matches) {
        stopLoop();
        targetPFromScroll();
        ps = targetP;
        drawFallback();
        updateDom();
      } else {
        lastFrame = performance.now();
        rafId = requestAnimationFrame(fallbackLoop);
      }
    }
    return;
  }

  applyMode();
}

const journeyRoot = document.querySelector<HTMLElement>('[data-journey]');
if (journeyRoot) initJourney(journeyRoot);
