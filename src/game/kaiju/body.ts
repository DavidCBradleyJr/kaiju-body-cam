import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Bind pose joints. The monster faces -Z and is about 60 units tall. Left is -X. */
export const BONES = [
  ['hips', null, 0, 25, 1], ['spine1', 'hips', 0, 31, 0.5], ['spine2', 'spine1', 0, 37.5, -1], ['chest', 'spine2', 0, 43.5, -3],
  ['neck', 'chest', 0, 49.5, -5.5], ['head', 'neck', 0, 57, -10.5], ['jaw', 'head', 0, 54.9, -11.2],
  ['armL', 'chest', -12, 46.5, -3], ['foreL', 'armL', -20, 37, -2], ['handL', 'foreL', -25.5, 26.5, -5],
  ['armR', 'chest', 12, 46.5, -3], ['foreR', 'armR', 20, 37, -2], ['handR', 'foreR', 25.5, 26.5, -5],
  ['thighL', 'hips', -6.5, 24, 1], ['shinL', 'thighL', -9, 13.5, -4], ['footL', 'shinL', -9, 4.6, 1.5],
  ['thighR', 'hips', 6.5, 24, 1], ['shinR', 'thighR', 9, 13.5, -4], ['footR', 'shinR', 9, 4.6, 1.5],
  ['tail0', 'hips', 0, 22, 6], ['tail1', 'tail0', 0, 17.5, 13], ['tail2', 'tail1', 0, 13, 20.5], ['tail3', 'tail2', 0, 9, 28.5],
  ['tail4', 'tail3', 0, 6, 37], ['tail5', 'tail4', 0, 4.2, 45.5], ['tail6', 'tail5', 0, 3.4, 53.5],
] as const;
export type BoneName = (typeof BONES)[number][0];
export const BONE_INDEX = Object.fromEntries(BONES.map((b, i) => [b[0], i])) as Record<BoneName, number>;

/** Capsule with a radius at each end: bone, ax, ay, az, bx, by, bz, ra, rb */
type Prim = [BoneName, number, number, number, number, number, number, number, number];

/** The head is modelled around its own joint and enlarged, so the face still reads from street level. */
const HX = [0, 57, -10.5], HS = 1.34;
const hd = (bone: BoneName, ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number): Prim =>
  [bone, ax * HS, HX[1] + ay * HS, HX[2] + az * HS, bx * HS, HX[1] + by * HS, HX[2] + bz * HS, ra * HS, rb * HS];

const mirror = (p: Prim[]): Prim[] => p.flatMap((q) => {
  const r = [...q] as Prim;
  r[0] = q[0].replace(/L$/, 'R') as BoneName; r[1] = -q[1]; r[4] = -q[4];
  return [q, r];
});

const BODY: Prim[] = [
  ['hips', -3, 25.5, 1, 3, 25.5, 1, 7.0, 7.0],
  ['spine1', -3.4, 30, -0.5, 3.4, 30, -0.5, 7.8, 7.8], ['spine1', 0, 28, -4.6, 0, 34, -5.6, 6.4, 6.4],
  ['spine2', -3.8, 36.5, -1.2, 3.8, 36.5, -1.2, 8.4, 8.4],
  ['chest', -4, 44, -3, 4, 44, -3, 8.6, 8.6], ['chest', 0, 47.5, 1, 0, 49, -3, 7.2, 6.4],
  ['neck', 0, 48.5, -4.5, 0, 55.5, -9, 7.0, 5.2],
  hd('head', 0, 1.2, -0.5, 0, 1.3, -3, 3.7, 3.2), hd('head', 0, 0.9, -4, 0, 0.35, -9.2, 2.6, 1.7),
  ['tail0', 0, 28.5, 3.5, 0, 17.5, 13, 8.0, 6.2], ['tail0', -3.2, 25, 5, 3.2, 25, 5, 6.4, 6.4], ['tail1', 0, 17.5, 13, 0, 13, 20.5, 6.2, 4.6], ['tail2', 0, 13, 20.5, 0, 9, 28.5, 4.6, 3.5],
  ['tail3', 0, 9, 28.5, 0, 6, 37, 3.4, 2.6], ['tail4', 0, 6, 37, 0, 4.2, 45.5, 2.6, 1.8], ['tail5', 0, 4.2, 45.5, 0, 3.4, 53.5, 1.8, 1.1], ['tail6', 0, 3.4, 53.5, 0, 3.2, 60, 1.1, 0.35],
  ...mirror([
    ['chest', -5.2, 43.5, -8.2, -3.6, 41.8, -8.6, 4.6, 4.0], ['chest', -5, 48.5, -2, -11, 47.8, -3, 5.4, 5.0],
    ['spine2', -6, 40, 2.6, -4.6, 34, 3, 4.4, 3.6],
    ['armL', -12, 46.8, -3, -14.4, 44.6, -3, 5.9, 5.5], ['armL', -13, 45.5, -3, -20, 37, -2, 4.6, 3.5], ['armL', -15.6, 41.6, -4.2, -18, 39, -3.6, 3.6, 3.0],
    ['foreL', -20, 37, -1.6, -21.8, 33.6, -2.8, 3.5, 4.3], ['foreL', -21.8, 33.6, -2.8, -25.5, 26.5, -5, 4.3, 2.9],
    ['handL', -25.6, 26, -5, -26.8, 22.6, -6.2, 3.0, 3.1],
    ['handL', -28.2, 22.6, -8, -28.0, 19.2, -9.6, 1.35, 1.0], ['handL', -26.6, 21.6, -8.6, -26.2, 18.2, -10.0, 1.4, 1.05], ['handL', -25.0, 22.0, -8.2, -24.4, 18.8, -9.6, 1.35, 1.0],
    ['handL', -24.2, 24.6, -6.6, -22.6, 22.2, -8.4, 1.4, 1.05],
    ['thighL', -6.5, 24, 1, -8.8, 14.5, -3.6, 5.7, 4.4], ['thighL', -7.6, 21, -3.2, -8.4, 17, -4.6, 4.4, 3.9],
    ['shinL', -9, 13.8, -3.8, -9, 10.4, -0.4, 4.4, 4.0], ['shinL', -9, 10.4, -0.4, -9, 4.6, 1.5, 4.0, 2.9],
    ['footL', -9, 3.6, 1.8, -9.4, 2.4, -4.4, 3.1, 2.5],
    ['footL', -9.4, 2, -4, -9.6, 1.4, -8.4, 1.9, 1.35], ['footL', -10.6, 2, -3, -12.8, 1.4, -7, 1.8, 1.3], ['footL', -8, 2, -3, -6.2, 1.4, -7, 1.8, 1.3],
    hd('head', -1.2, 0.2, -3.4, -0.95, -0.2, -9.4, 1.9, 1.3), hd('head', -0.85, 1.0, -9.2, -0.8, 0.9, -9.8, 0.8, 0.7),
    hd('head', -2.2, 3.0, -1.4, -2.5, 2.35, -5.0, 1.2, 0.75), hd('head', -2.7, -0.2, -0.6, -2.0, -0.2, -4.6, 1.9, 1.4),
  ]),
];
const JAW: Prim[] = [
  hd('jaw', 0, -2.5, -0.4, 0, -3.0, -8.6, 1.7, 1.1), hd('jaw', -1.8, -2.3, -0.4, -1.0, -2.75, -8.4, 1.35, 0.85), hd('jaw', 1.8, -2.3, -0.4, 1.0, -2.75, -8.4, 1.35, 0.85),
];

function primDist(p: Prim, x: number, y: number, z: number) {
  const bx = p[4] - p[1], by = p[5] - p[2], bz = p[6] - p[3];
  const px = x - p[1], py = y - p[2], pz = z - p[3];
  const h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz + 1e-6)));
  return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (p[7] + (p[8] - p[7]) * h);
}
type Field = (x: number, y: number, z: number) => number;
function union(prims: Prim[], k: number): Field {
  return (x, y, z) => {
    let d = 1e9;
    for (const p of prims) {
      const e = primDist(p, x, y, z);
      if (e > d + k) continue;
      if (d > e + k) { d = e; continue; }
      const h = 0.5 + (0.5 * (d - e)) / k;
      d = d + (e - d) * h - k * h * (1 - h);
    }
    return d;
  };
}

/** Naive surface nets over a sparse block grid: one smooth, watertight skin around the whole field. */
function surface(f: Field, lo: number[], hi: number[], c: number) {
  const nx = Math.ceil((hi[0] - lo[0]) / c), ny = Math.ceil((hi[1] - lo[1]) / c), nz = Math.ceil((hi[2] - lo[2]) / c);
  const sx = nx + 1, sy = ny + 1;
  const V = new Float32Array(sx * sy * (nz + 1)).fill(9);
  const B = 6, rad = (B / 2) * c * 1.8 + 1.4;
  const blocks: [number, number, number][] = [];
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const d = f(lo[0] + (i + B / 2) * c, lo[1] + (j + B / 2) * c, lo[2] + (k + B / 2) * c);
    const near = Math.abs(d) < rad;
    if (near) blocks.push([i, j, k]);
    for (let w = k; w <= Math.min(nz, k + B); w++) for (let v = j; v <= Math.min(ny, j + B); v++) for (let u = i; u <= Math.min(nx, i + B); u++) {
      const q = u + sx * (v + sy * w);
      if (near) V[q] = f(lo[0] + u * c, lo[1] + v * c, lo[2] + w * c);
      else if (V[q] === 9) V[q] = d;
    }
  }
  const id = new Int32Array(V.length).fill(-1);
  const pos: number[] = [], idx: number[] = [];
  const cells: [number, number, number][] = [];
  for (const [bi, bj, bk] of blocks)
    for (let k = bk; k < Math.min(nz, bk + B); k++) for (let j = bj; j < Math.min(ny, bj + B); j++) for (let i = bi; i < Math.min(nx, bi + B); i++) {
      const q = i + sx * (j + sy * k);
      const v = [V[q], V[q + 1], V[q + sx], V[q + sx + 1], V[q + sx * sy], V[q + sx * sy + 1], V[q + sx * sy + sx], V[q + sx * sy + sx + 1]];
      let m = 0;
      for (let e = 0; e < 8; e++) if (v[e] < 0) m |= 1 << e;
      if (m === 0 || m === 255) continue;
      let x = 0, y = 0, z = 0, n = 0;
      for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
        const b = a | bit;
        if (b === a || v[a] < 0 === v[b] < 0) continue;
        const t = v[a] / (v[a] - v[b]);
        x += (a & 1) + (bit === 1 ? t : 0); y += ((a >> 1) & 1) + (bit === 2 ? t : 0); z += ((a >> 2) & 1) + (bit === 4 ? t : 0); n++;
      }
      id[q] = pos.length / 3;
      pos.push(lo[0] + (i + x / n) * c, lo[1] + (j + y / n) * c, lo[2] + (k + z / n) * c);
      cells.push([i, j, k]);
    }
  const quad = (a: number, b: number, d: number, e: number, flip: boolean) => {
    if (a < 0 || b < 0 || d < 0 || e < 0) return;
    if (flip) idx.push(a, d, b, a, e, d); else idx.push(a, b, d, a, d, e);
  };
  for (const [i, j, k] of cells) {
    const q = i + sx * (j + sy * k), s = V[q] < 0;
    if (j > 0 && k > 0 && s !== V[q + 1] < 0) quad(id[q], id[q - sx], id[q - sx - sx * sy], id[q - sx * sy], !s);
    if (i > 0 && k > 0 && s !== V[q + sx] < 0) quad(id[q], id[q - sx * sy], id[q - sx * sy - 1], id[q - 1], !s);
    if (i > 0 && j > 0 && s !== V[q + sx * sy] < 0) quad(id[q], id[q - 1], id[q - 1 - sx], id[q - sx], !s);
  }
  return { pos, idx };
}

interface Part { pos: number[]; nor: number[]; mat: number[]; glow: number[]; si: number[]; sw: number[] }
const empty = (): Part => ({ pos: [], nor: [], mat: [], glow: [], si: [], sw: [] });

function skinned(prims: Prim[], f: Field, lo: number[], hi: number[], c: number): BufferGeometry {
  const { pos, idx } = surface(f, lo, hi, c);
  const n = pos.length / 3;
  const P = empty();
  const e = 0.25;
  const byBone = new Map<number, Prim[]>();
  for (const p of prims) { const b = BONE_INDEX[p[0]]; byBone.set(b, [...(byBone.get(b) ?? []), p]); }
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l;
    P.nor.push(gx, gy, gz);
    const w: [number, number][] = [];
    for (const [b, ps] of byBone) {
      let d = 1e9;
      for (const p of ps) d = Math.min(d, primDist(p, x, y, z));
      w.push([b, 1 / Math.pow(Math.max(0, d) + 0.75, 4)]);
    }
    w.sort((a, b) => b[1] - a[1]);
    const t = w.slice(0, 4); while (t.length < 4) t.push([0, 0]);
    const s = t.reduce((a, b) => a + b[1], 0);
    for (const [b, v] of t) { P.si.push(b); P.sw.push(v / s); }
    P.mat.push(0); P.glow.push(0);
  }
  P.pos = pos;
  return toGeo(P, idx);
}
function toGeo(p: Part, idx?: number[]): BufferGeometry {
  const g = new BufferGeometry();
  const f = (a: number[], s: number) => new BufferAttribute(new Float32Array(a), s);
  g.setAttribute('position', f(p.pos, 3)); g.setAttribute('normal', f(p.nor, 3));
  g.setAttribute('aMat', f(p.mat, 1)); g.setAttribute('aGlow', f(p.glow, 1));
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(p.si), 4)); g.setAttribute('skinWeight', f(p.sw, 4));
  g.setIndex(idx ?? Array.from({ length: p.pos.length / 3 }, (_, i) => i));
  return g;
}

const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);
function tri(P: Part, bone: number, mat: number, a: Vector3, b: Vector3, c: Vector3, ga: number, gb: number, gc: number) {
  const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  [[a, ga], [b, gb], [c, gc]].forEach(([v, g]) => {
    const p = v as Vector3;
    P.pos.push(p.x, p.y, p.z); P.nor.push(n.x, n.y, n.z); P.mat.push(mat); P.glow.push(g as number); P.si.push(bone, 0, 0, 0); P.sw.push(1, 0, 0, 0);
  });
}
/** Faceted cone for claws, teeth and horns, optionally bent. */
function spike(P: Part, bone: number, mat: number, base: Vector3, tip: Vector3, r: number, bend = v3(0, 0, 0), sides = 6) {
  const rings = 4, ax = tip.clone().sub(base).normalize();
  const u = Math.abs(ax.y) > 0.9 ? v3(1, 0, 0) : v3(0, 1, 0); const s = u.clone().cross(ax).normalize(), t = ax.clone().cross(s);
  const at = (k: number, i: number) => {
    const h = k / rings, a = (i / sides) * Math.PI * 2, rr = r * (1 - h) ** 0.8;
    return base.clone().lerp(tip, h).addScaledVector(bend, Math.sin(h * Math.PI) ).addScaledVector(s, Math.cos(a) * rr).addScaledVector(t, Math.sin(a) * rr);
  };
  for (let k = 0; k < rings; k++) for (let i = 0; i < sides; i++) {
    const a = at(k, i), b = at(k, i + 1), c = at(k + 1, i + 1), d = at(k + 1, i);
    tri(P, bone, mat, a, b, c, k / rings, k / rings, (k + 1) / rings);
    if (k < rings - 1) tri(P, bone, mat, a, c, d, k / rings, (k + 1) / rings, (k + 1) / rings);
  }
}
/** Jagged dorsal plate standing on the back along `up`, blade edge along `along`. */
function plate(P: Part, bone: number, base: Vector3, up: Vector3, along: Vector3, h: number, w: number) {
  const n = up.clone().cross(along).normalize();
  const pts: [number, number][] = [[-0.36, -0.12], [-0.62, 0.16], [-0.5, 0.24], [-0.72, 0.46], [-0.46, 0.5], [-0.52, 0.74], [-0.22, 0.76], [0.02, 1.0], [0.16, 0.72], [0.42, 0.66], [0.34, 0.46], [0.6, 0.36], [0.44, 0.2], [0.54, 0.02], [0.36, -0.12]];
  const at = ([a, b]: [number, number], t = 0) => base.clone().addScaledVector(along, a * w).addScaledVector(up, b * h).addScaledVector(n, t);
  const spine: [number, number][] = [[0, -0.1], [-0.05, 0.3], [-0.02, 0.62], [0.02, 0.96]];
  const thick = [w * 0.13, w * 0.10, w * 0.055, 0];
  for (const sgn of [1, -1]) {
    const near = (b: number) => { let k = 0; while (k < 2 && spine[k + 1][1] < b - 0.08) k++; return k; };
    for (let i = 0; i < pts.length - 1; i++) {
      const k = near((pts[i][1] + pts[i + 1][1]) / 2), k0 = near(pts[i][1]), k1 = near(pts[i + 1][1]);
      const A = at(pts[i]), Bb = at(pts[i + 1]), C = at(spine[k], thick[k] * sgn);
      const g = (b: number) => Math.min(1, 0.45 + Math.max(0, b) * 0.6);
      const push = (a: Vector3, b: Vector3, c: Vector3, x: number, y: number, z: number) => (sgn > 0 ? tri(P, bone, 1, a, b, c, x, y, z) : tri(P, bone, 1, b, a, c, y, x, z));
      push(A, Bb, C, g(pts[i][1]), g(pts[i + 1][1]), 0.05);
      if (k0 !== k1) { const lo = at(spine[Math.min(k0, k1)], thick[Math.min(k0, k1)] * sgn), hiP = at(spine[Math.max(k0, k1)], thick[Math.max(k0, k1)] * sgn); push(k0 < k1 ? A : lo, k0 < k1 ? hiP : Bb, k0 < k1 ? lo : hiP, 0.5, 0.2, 0.1); }
    }
  }
}

export function buildBody(): BufferGeometry {
  const raw = union(BODY, 2.3);
  // Cut the mouth line so the separately skinned jaw has somewhere to close.
  const f: Field = (x, y, z) => Math.max(raw(x, y, z), Math.min(HX[1] - 1.0 * HS - y, HX[2] - 1.6 * HS - z, y - 50.5));
  const skin = skinned(BODY, f, [-32, -0.6, -27], [32, 65, 61.5], 0.58);
  const jaw = skinned(JAW, union(JAW, 0.9), [-6, 49, -26], [6, 58, -8], 0.42);

  const P = empty(), B = BONE_INDEX;
  // --- dorsal plates: walk the back, find the skin, plant a plate
  const line: [BoneName, Vector3][] = [
    ['neck', v3(0, 52.5, -7.2)], ['chest', v3(0, 48, -3.5)], ['chest', v3(0, 44, -2)], ['spine2', v3(0, 39, -1)], ['spine1', v3(0, 33.4, 0)], ['hips', v3(0, 27.5, 1)],
    ['tail0', v3(0, 21.8, 6.2)], ['tail1', v3(0, 16.8, 14.2)], ['tail2', v3(0, 12.4, 21.6)], ['tail3', v3(0, 8.8, 29)], ['tail4', v3(0, 6, 37)], ['tail5', v3(0, 4.2, 45)],
  ];
  const H = [5, 9, 13, 15, 13.5, 11.5, 9.4, 7.6, 6, 4.6, 3.4, 2.3];
  line.forEach(([bn, c], i) => {
    const a = line[Math.max(0, i - 1)][1], b = line[Math.min(line.length - 1, i + 1)][1];
    const along = b.clone().sub(a).normalize();
    const back = v3(1, 0, 0).cross(along).normalize(); if (back.z + back.y * 0.8 < 0) back.negate();
    const plant = (dir: Vector3, h: number, w: number, off: number, yaw: number) => {
      const o = c.clone().addScaledVector(along, off);
      let t = 0; for (let s = 0; s < 40; s++) { const d = f(o.x + dir.x * t, o.y + dir.y * t, o.z + dir.z * t); t += Math.max(0.05, -d); if (d > -0.05) break; }
      plate(P, B[bn], o.clone().addScaledVector(dir, t - 0.5), dir.clone().addScaledVector(along, 0.28).normalize(), along.clone().applyAxisAngle(dir, yaw), h, w);
    };
    // staggered and turned out, so the blades show their faces to a camera standing behind
    plant(back, H[i], H[i] * 0.72, 0, (i % 2 ? 1 : -1) * 0.62);
    if (i > 0 && i < 10) for (const s of [-1, 1]) plant(back.clone().multiplyScalar(0.86).add(v3(s * 0.62, 0, 0)).normalize(), H[i] * 0.5, H[i] * 0.42, i % 2 ? 1.4 : -1.4, -s * 0.75);
  });
  // --- claws, spikes, horns, teeth
  for (const s of [-1, 1]) {
    const hand = s < 0 ? B.handL : B.handR, foot = s < 0 ? B.footL : B.footR, fore = s < 0 ? B.foreL : B.foreR, arm = s < 0 ? B.armL : B.armR;
    const m = (x: number, y: number, z: number) => v3(-s * x, y, z);
    for (const [x, y, z] of [[-28, 19.4, -9.5], [-26.2, 18.4, -9.9], [-24.4, 19, -9.5]]) spike(P, hand, 2, m(x, y, z), m(x + 0.4, y - 3.6, z + 0.9), 0.95, v3(0, 0, -0.9));
    spike(P, hand, 2, m(-22.6, 22.2, -8.3), m(-20.9, 19.4, -9.2), 0.95, v3(0, 0, -0.6));
    for (const [x, z, dx] of [[-9.6, -8.6, 0], [-13, -7.2, -1.5], [-6, -7.2, 1.2]]) spike(P, foot, 2, m(x, 1.5, z), m(x + dx, 0.2, z - 3.4), 1.15, v3(0, 0.6, 0));
    for (const [x, y, z, l] of [[-24.3, 34.6, -1, 3.6], [-25.8, 31.4, -2.2, 3.1], [-27, 28.6, -3.4, 2.4]]) spike(P, fore, 2, m(x, y, z), m(x - l * 0.8, y + l * 0.75, z + l * 0.7), 0.95);
    for (const [x, y, z, l] of [[-14, 51.0, -2, 4.6], [-17, 48.6, -1.6, 3.6], [-11, 52, 0.6, 3.6]]) spike(P, arm, 2, m(x, y, z), m(x - l * 0.6, y + l * 0.85, z + l * 0.35), 1.2);
    const h = (x: number, y: number, z: number) => v3(-s * x * HS, HX[1] + y * HS, HX[2] + z * HS);
    // crown of horns swept back
    spike(P, B.head, 2, h(-2.5, 3.2, -0.6), h(-6.2, 7.4, 5.2), 1.6, m(-0.8, 1.6, 0.4), 7);
    spike(P, B.head, 2, h(-3.5, 1.4, 0), h(-7.2, 2.6, 4.8), 1.25, m(-0.9, 0.6, 0));
    spike(P, B.head, 2, h(-3.6, -0.6, -0.4), h(-6.4, -1.6, 3.0), 1.0);
    spike(P, B.head, 2, h(-1.1, 4.4, -1.4), h(-2.1, 7.2, 2.2), 1.0);
    // eyes sit on the skin, just under the brow, looking forwards and out
    const eo = h(0, 1.75, -4.2), ed = v3(s * 0.86, 0.02, -0.42).normalize();
    let et = 0; for (let k = 0; k < 40; k++) { const d = f(eo.x + ed.x * et, eo.y, eo.z + ed.z * et); if (d > -0.03) break; et += Math.max(0.04, -d); }
    const ep = eo.addScaledVector(ed, et - 0.35);
    spike(P, B.head, 3, ep, ep.clone().addScaledVector(ed, 0.85).add(v3(0, 0, -0.25)), 0.72, v3(0, 0, 0), 8);
    // teeth follow the lip line, with a fang near the front
    for (let i = 0; i < 8; i++) {
      const u = i / 7, x = -(2.95 - 1.25 * u * u), z = -2.4 - u * 7.4, l = i === 6 ? 2.3 : i === 3 ? 1.7 : 1.15 + 0.3 * ((i * 7) % 3) * 0.5;
      spike(P, B.head, 2, h(x, -0.85, z), h(x * 0.94, -1.0 - l, z - 0.1), 0.52, v3(0, 0, 0), 5);
    }
    spike(P, B.head, 2, h(-0.6, -0.85, -10.3), h(-0.6, -2.2, -10.35), 0.45, v3(0, 0, 0), 5);
    for (let i = 0; i < 7; i++) {
      const u = i / 6, x = -(2.55 - 1.05 * u * u), z = -2.0 - u * 6.8, l = i === 6 ? 2.0 : 1.05 + 0.25 * ((i * 5) % 3) * 0.5;
      spike(P, B.jaw, 2, h(x, -2.05 - u * 0.3, z), h(x * 1.04, -1.95 - u * 0.3 + l, z - 0.1), 0.48, v3(0, 0, 0), 5);
    }
  }
  // furnace in the throat, seen only when the jaw drops
  spike(P, B.head, 4, v3(0, HX[1] - 1.5 * HS, HX[2] - 1.2 * HS), v3(0, HX[1] - 1.7 * HS, HX[2] - 6.4 * HS), 2.0, v3(0, 0, 0), 8);
  return mergeGeometries([skin, jaw, toGeo(P)])!;
}
