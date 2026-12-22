import {
  BoxGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion,
  ShaderMaterial, Vector3, type Texture,
} from 'three';
import { U } from '../shaders/common';
import { CHUNK_FRAG, CHUNK_VERT } from '../shaders/chunk';

export const ROWS = 20;
export const ROW_PITCH = 46;
export const FACADE_X = 26;
/** Block edges fall on CITY_START - n * ROW_PITCH, so the kaiju starts in the crossing at z = 2. */
export const CITY_START = 94;
/** Rows behind the starting crossing stay low, leaving the camera an open view of the first towers. */
const LOW_ROWS = 2;
export const CITY_END = CITY_START - ROWS * ROW_PITCH;
const GRAVITY = 30;
const PILE_CELL = 4;
const PILE_NX = 100, PILE_NZ = 270;

const enum S { Static, Topple, Dynamic, Rest, Gone }

interface Building {
  id: number;
  x: number; z: number; hx: number; hy: number; hz: number;
  nx: number; ny: number; nz: number;
  first: number; count: number;
  /** grid cell -> chunk index, -1 for the hollow core */
  grid: Int32Array;
  perLevel: number;
  alive: number;
  destroyed: boolean;
  dirtySupport: boolean;
  topple: null | { level: number; pivot: Vector3; axis: Vector3; angle: number; omega: number; sink: number; vs: number; items: number[]; t: number };
}

export interface CityEvents {
  /** A chunk struck the ground or another tower. */
  impact(p: Vector3, energy: number, shatter: boolean): void;
  /** A tower started to go. */
  collapse(p: Vector3, height: number): void;
  toppleDust(p: Vector3): void;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const _m = new Matrix4(), _q = new Quaternion(), _q2 = new Quaternion(), _p = new Vector3(), _v = new Vector3(), _one = new Vector3(1, 1, 1);

/**
 * Every tower is a grid of chunks from the start. All chunks, intact or flying, live in one
 * InstancedMesh, so breaking a tower only rewrites matrices and never adds a draw call.
 */
export class City {
  readonly mesh: InstancedMesh;
  readonly buildings: Building[] = [];
  destroyedCount = 0;
  releasedTotal = 0;
  activeCount = 0;

  private n = 0;
  private orig!: Float32Array;
  private state!: Uint8Array;
  private pos!: Float32Array;
  private vel!: Float32Array;
  private rot!: Float32Array;
  private ang!: Float32Array;
  private size!: Float32Array;
  private rest!: Float32Array;
  private owner!: Int32Array;
  private cell!: Int32Array;
  private hit!: InstancedBufferAttribute;
  private kids = new Map<number, number[]>();
  private active: number[] = [];
  private toppling: Building[] = [];
  private pile = new Float32Array(PILE_NX * PILE_NZ);
  private lookup = new Map<number, number>();
  private domino = 0;
  private mLo = 1e9; private mHi = -1;
  private hLo = 1e9; private hHi = -1;

  constructor(signs: Texture, private ev: CityEvents) {
    const P: number[] = [], Z: number[] = [], H: number[] = [], L: number[] = [], ST: number[] = [], OWN: number[] = [], CELL: number[] = [];
    const add = (wx: number, wy: number, wz: number, sx: number, sy: number, sz: number, lx: number, ly: number, lz: number, hx: number, hy: number, hz: number, style: number, seed: number, owner = -1, cell = -1) => {
      P.push(wx, wy, wz); Z.push(sx, sy, sz); H.push(hx, hy, hz); L.push(lx, ly, lz); ST.push(style, seed); OWN.push(owner); CELL.push(cell);
      return P.length / 3 - 1;
    };
    /** Decoration that falls with the chunk that carries it. */
    const prop = (parent: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, style: number, seed: number) => {
      const i = add(x, y, z, sx, sy, sz, 0, 0, 0, sx, sy, sz, style, seed, OWN[parent]);
      const k = this.kids.get(parent);
      if (k) k.push(i); else this.kids.set(parent, [i]);
      return i;
    };
    const R = rng(20261);

    const tower = (x: number, z: number, w: number, h: number, d: number, side: number, front: boolean) => {
      const c = 5.6;
      const nx = Math.max(2, Math.round(w / c)), nz = Math.max(2, Math.round(d / c)), ny = Math.max(3, Math.round(h / c));
      const sx = w / nx, sy = h / ny, sz = d / nz;
      const r = R();
      const style = h > 95 ? (r < 0.45 ? 1 : r < 0.7 ? 3 : 0) : r < 0.4 ? 0 : r < 0.72 ? 2 : r < 0.86 ? 3 : 1;
      const seed = R();
      const id = this.buildings.length;
      const grid = new Int32Array(nx * ny * nz).fill(-1);
      const first = P.length / 3;
      for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
        const core = i > 0 && i < nx - 1 && k > 0 && k < nz - 1 && j < ny - 1;
        if (core) continue;
        const lx = -w / 2 + (i + 0.5) * sx, ly = (j + 0.5) * sy, lz = -d / 2 + (k + 0.5) * sz;
        const g = i + nx * (k + nz * j);
        grid[g] = add(x + lx, ly, z + lz, sx, sy, sz, lx, ly, lz, w / 2, h / 2, d / 2, style, seed, id, g);
      }
      const count = P.length / 3 - first;
      this.buildings.push({ id, x, z, hx: w / 2, hy: h / 2, hz: d / 2, nx, ny, nz, first, count, grid, perLevel: 2 * (nx + nz) - 4, alive: count, destroyed: false, dirtySupport: false, topple: null });
      const at = (i: number, j: number, k: number) => grid[i + nx * (k + nz * j)];

      // rooftop clutter
      const top = ny - 1;
      for (let q = 0; q < 3; q++) {
        const i = (R() * nx) | 0, k = (R() * nz) | 0;
        const hh = 1.5 + R() * 3;
        prop(at(i, top, k), x - w / 2 + (i + 0.5) * sx, h + hh / 2, z - d / 2 + (k + 0.5) * sz, 2 + R() * 3, hh, 2 + R() * 3, 9, R());
      }
      if (h > 62 && R() < 0.75) {
        const i = nx >> 1, k = nz >> 1, mh = 9 + R() * 14;
        prop(at(i, top, k), x, h + mh / 2, z, 0.6, mh, 0.6, 9, R());
        prop(at(i, top, k), x, h + mh, z, 1.2, 1.2, 1.2, 10, R());
      }
      if (!front) return;
      const fi = side > 0 ? 0 : nx - 1; // column facing the avenue
      const fx = x - side * w / 2;
      // blade signs sticking out over the avenue, readable from behind the kaiju
      const blades = R() < 0.85 ? (R() < 0.4 ? 2 : 1) : 0;
      for (let q = 0; q < blades; q++) {
        const k = q === 0 ? nz - 1 : 0, bh = 13 + R() * 8, bw = bh / 4;
        const y0 = 7 + R() * Math.max(2, Math.min(h * 0.55, 42) - bh);
        const j = Math.min(top, Math.floor((y0 + bh / 2) / sy));
        const bz = z - d / 2 + (k + 0.5) * sz;
        prop(at(fi, j, k), fx - side * (bw / 2 + 0.8), y0 + bh / 2, bz, bw, bh, 0.7, 20 + ((R() * 8) | 0), R());
        prop(at(fi, j, k), fx - side * 0.5, y0 + bh * 0.8, bz, 1.2, 0.3, 0.3, 9, 0);
        prop(at(fi, j, k), fx - side * 0.5, y0 + bh * 0.2, bz, 1.2, 0.3, 0.3, 9, 0);
      }
      if (R() < 0.5 && h > 34) { // wall screen
        const s = 11 + R() * 6, y0 = Math.min(h - s, 14 + R() * 30), k = nz >> 1;
        prop(at(fi, Math.min(top, Math.floor((y0 + s / 2) / sy)), k), fx - side * 0.5, y0 + s / 2, z, 0.7, s, s, 30 + ((R() * 8) | 0), 0.9);
      }
      if (R() < 0.4) { // rooftop billboard facing back down the avenue
        const s = 12 + R() * 5;
        prop(at(nx >> 1, top, nz - 1), x, h + s / 2 + 1.5, z + d / 2 - 1.5, s, s, 0.8, 30 + ((R() * 8) | 0), 0.1);
        prop(at(nx >> 1, top, nz - 1), x, h + 0.8, z + d / 2 - 1.5, s * 0.8, 1.6, 0.5, 9, 0);
      }
    };

    for (let r = 0; r < ROWS; r++) {
      const zc = CITY_START - (r + 0.5) * ROW_PITCH;
      for (const side of [-1, 1]) {
        const deep = ROW_PITCH - 11;
        // avenue frontage: one broad tower or two slim ones per block
        if (r < LOW_ROWS) {
          for (const o of [-1, 1]) { const w = 22 + R() * 8; tower(side * (FACADE_X + 4 + w / 2), zc + o * (deep / 4 + 0.2), w, 9 + R() * 9, deep / 2 - 0.8, side, false); }
        } else if (R() < 0.4) {
          const w = 24 + R() * 6;
          tower(side * (FACADE_X + w / 2), zc, w, 52 + R() * 62, deep, side, true);
        } else {
          for (const o of [-1, 1]) {
            const w = 20 + R() * 9, d = deep / 2 - 0.8;
            tower(side * (FACADE_X + w / 2), zc + o * (deep / 4 + 0.2), w, 34 + R() * 68, d, side, true);
          }
        }
        tower(side * (FACADE_X + 50 + R() * 6), zc + (R() - 0.5) * 6, 26, r < LOW_ROWS ? 40 + R() * 30 : 70 + R() * 75, deep - 4, side, false);
        // solid skyline behind; never reached, so each is a single instance
        for (let k = 0; k < 4; k++) {
          const w = 26 + R() * 16, h = 60 + R() * 110 + k * 16, d = deep - R() * 8, x = side * (118 + k * 48 + R() * 14);
          add(x, h / 2, zc, w, h, d, 0, h / 2, 0, w / 2, h / 2, d / 2, (R() * 4) | 0, R());
          if (R() < 0.6) add(x, h + 6, zc, 0.8, 12, 0.8, 0, 0, 0, 1, 1, 1, 9, 0), add(x, h + 12, zc, 1.8, 1.8, 1.8, 0, 0, 0, 1, 1, 1, 10, R());
          if (R() < 0.35) { const s = 18 + R() * 14; add(x, h + s / 2, zc + d / 2, s, s, 1, 0, 0, 0, 1, 1, 1, 30 + ((R() * 8) | 0), 0.1); }
        }
      }
      // street lamps, knocked over like everything else
      for (const side of [-1, 1]) for (const o of [-0.25, 0.25]) {
        const lz = zc + o * ROW_PITCH, lx = side * (FACADE_X - 3.4);
        const post = add(lx, 4.6, lz, 0.35, 9.2, 0.35, 0, 0, 0, 1, 1, 1, 9, 0, -2);
        prop(post, lx - side * 1.3, 9.2, lz, 3, 0.35, 0.5, 9, 0);
        prop(post, lx - side * 2.5, 8.95, lz, 1.5, 0.25, 0.6, 11, 0);
        this.posts.push(post);
      }
    }
    // the avenue ends in a wall of light far ahead
    for (let k = 0; k < 26; k++) {
      const w = 26 + R() * 22, h = 90 + R() * 150, x = (k - 12.5) * 30 + R() * 8;
      add(x, h / 2, CITY_END - 60 - R() * 60, w, h, 30, 0, h / 2, 0, w / 2, h / 2, 15, (R() * 4) | 0, R());
    }

    const n = (this.n = P.length / 3);
    const geo = new BoxGeometry(1, 1, 1, 2, 2, 2);
    const mat = new ShaderMaterial({ vertexShader: CHUNK_VERT, fragmentShader: CHUNK_FRAG, uniforms: { ...U, uSigns: { value: signs } } });
    this.mesh = new InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    geo.setAttribute('aLocal', new InstancedBufferAttribute(new Float32Array(L), 3));
    geo.setAttribute('aSize', new InstancedBufferAttribute(new Float32Array(Z), 3));
    geo.setAttribute('aHalf', new InstancedBufferAttribute(new Float32Array(H), 3));
    geo.setAttribute('aStyle', new InstancedBufferAttribute(new Float32Array(ST), 2));
    this.hit = new InstancedBufferAttribute(new Float32Array(n).fill(-1000), 1);
    this.hit.setUsage(DynamicDrawUsage);
    geo.setAttribute('aHit', this.hit);

    const arr = this.mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < n; i++) _m.makeTranslation(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).toArray(arr, i * 16);
    this.orig = arr.slice();
    this.state = new Uint8Array(n);
    this.pos = new Float32Array(P);
    this.vel = new Float32Array(n * 3);
    this.ang = new Float32Array(n * 3);
    this.rot = new Float32Array(n * 4);
    this.rest = new Float32Array(n);
    this.size = new Float32Array(Z);
    this.owner = new Int32Array(OWN);
    this.cell = new Int32Array(CELL);
    for (const b of this.buildings)
      for (let x = Math.floor((b.x - b.hx) / 4); x <= Math.floor((b.x + b.hx) / 4); x++)
        for (let z = Math.floor((b.z - b.hz) / 4); z <= Math.floor((b.z + b.hz) / 4); z++) this.lookup.set(x * 10007 + z, b.id);
  }
  private posts: number[] = [];
  get count() { return this.n; }

  reset() {
    (this.mesh.instanceMatrix.array as Float32Array).set(this.orig);
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.needsUpdate = true;
    (this.hit.array as Float32Array).fill(-1000);
    this.hit.clearUpdateRanges();
    this.hit.needsUpdate = true;
    this.state.fill(S.Static);
    for (let i = 0; i < this.n; i++) for (let k = 0; k < 3; k++) this.pos[i * 3 + k] = this.orig[i * 16 + 12 + k];
    this.active.length = 0;
    this.toppling.length = 0;
    this.pile.fill(0);
    this.destroyedCount = 0;
    this.releasedTotal = 0;
    for (const b of this.buildings) { b.alive = b.count; b.destroyed = false; b.topple = null; b.dirtySupport = false; }
  }

  private write(i: number) {
    const a = this.mesh.instanceMatrix.array as Float32Array;
    _p.fromArray(this.pos, i * 3);
    _q.fromArray(this.rot, i * 4);
    _m.compose(_p, _q, _one).toArray(a, i * 16);
    if (i < this.mLo) this.mLo = i;
    if (i > this.mHi) this.mHi = i;
  }
  private touch(i: number) {
    (this.hit.array as Float32Array)[i] = U.uTime.value;
    if (i < this.hLo) this.hLo = i;
    if (i > this.hHi) this.hHi = i;
  }

  private release(i: number, vx: number, vy: number, vz: number, spin = 1) {
    const st = this.state[i];
    if (st >= S.Dynamic) return false;
    if (st === S.Static) { this.rot.set([0, 0, 0, 1], i * 4); }
    this.state[i] = S.Dynamic;
    this.rest[i] = 0;
    this.vel.set([vx, vy, vz], i * 3);
    this.ang.set([(Math.random() - 0.5) * 3 * spin, (Math.random() - 0.5) * 2 * spin, (Math.random() - 0.5) * 3 * spin], i * 3);
    this.active.push(i);
    this.touch(i);
    const o = this.owner[i];
    if (o >= 0 && this.cell[i] >= 0) {
      const b = this.buildings[o];
      b.alive--;
      b.dirtySupport = true;
      this.releasedTotal++;
      if (!b.destroyed && b.alive < b.count * 0.55) { b.destroyed = true; this.destroyedCount++; }
    }
    const kids = this.kids.get(i);
    if (kids) for (const k of kids) this.release(k, vx * 0.9 + (Math.random() - 0.5) * 4, vy, vz * 0.9 + (Math.random() - 0.5) * 4, spin);
    return true;
  }

  /** Breaks everything near `p`. Returns the number of chunks knocked loose. */
  hitSphere(p: Vector3, radius: number, dir: Vector3, power: number, chance = 1): number {
    let n = 0;
    for (const b of this.buildings) {
      const dx = Math.max(0, Math.abs(p.x - b.x) - b.hx), dz = Math.max(0, Math.abs(p.z - b.z) - b.hz);
      if (dx * dx + dz * dz > radius * radius * 2.6) continue;
      for (let i = b.first; i < b.first + b.count; i++) {
        if (this.state[i] > S.Topple) continue;
        const x = this.pos[i * 3] - p.x, y = this.pos[i * 3 + 1] - p.y, z = this.pos[i * 3 + 2] - p.z;
        const d = Math.hypot(x, y, z);
        const edge = radius * (0.82 + Math.random() * 0.36);
        if (d < edge && Math.random() < chance) {
          const k = (1 - (d / radius) * 0.6) * power, inv = 1 / (d + 0.5);
          this.release(i, dir.x * k + x * inv * k * 0.45 + (Math.random() - 0.5) * 7, dir.y * k + Math.abs(y * inv) * k * 0.3 + Math.random() * 9, dir.z * k + z * inv * k * 0.45 + (Math.random() - 0.5) * 7, 1.6);
          n++;
        } else if (d < radius * 1.7) this.touch(i); // lights die around the wound
      }
    }
    for (const i of this.posts) {
      if (this.state[i] !== S.Static) continue;
      const x = this.pos[i * 3] - p.x, z = this.pos[i * 3 + 2] - p.z, d = Math.hypot(x, z);
      if (d < radius && p.y < 14) this.release(i, (x / d) * power * 0.6, 10 + Math.random() * 10, (z / d) * power * 0.6, 2);
    }
    return n;
  }

  /** Shakes signs and rooftop clutter loose and kills lights in a forward cone. */
  roar(o: Vector3, range: number): number {
    let n = 0;
    for (const b of this.buildings) {
      const dz = o.z - b.z, dx = b.x - o.x;
      if (dz < -20 || Math.hypot(dx, dz) > range || Math.abs(dx) > 62) continue;
      for (let i = b.first; i < b.first + b.count; i++) {
        if (this.state[i] !== S.Static) continue;
        const r = Math.random();
        if (r < 0.35) this.touch(i);
        const kids = this.kids.get(i);
        if (kids && Math.random() < 0.5) for (const k of kids) if (this.state[k] === S.Static) { this.release(k, Math.sign(dx) * 6, 4, -14 - Math.random() * 14, 2); n++; }
        if (r > 0.988 && this.pos[i * 3 + 1] > 12) { this.release(i, -Math.sign(dx) * 8, 5, -12, 1.4); n++; }
      }
    }
    return n;
  }

  /** Best chunk for a fist to land on: beside and ahead of the kaiju, around chest height. */
  findTarget(kz: number, side: number, y: number, out: Vector3): boolean {
    let best = 1e9;
    for (const b of this.buildings) {
      if (Math.sign(b.x) !== side || Math.abs(b.x) - b.hx > FACADE_X + 1) continue;
      if (b.z + b.hz < kz - 34 || b.z - b.hz > kz - 4) continue;
      for (let i = b.first; i < b.first + b.count; i++) {
        if (this.state[i] !== S.Static) continue;
        const px = this.pos[i * 3], py = this.pos[i * 3 + 1], pz = this.pos[i * 3 + 2];
        if (Math.abs(px) > FACADE_X + 9 || py < 9 || py > 62) continue;
        const dz = pz - (kz - 17);
        const s = Math.abs(py - y) + Math.abs(dz) * 0.9 + (Math.abs(px) - FACADE_X) * 1.5;
        if (pz < kz - 32 || pz > kz - 4) continue;
        if (s < best) { best = s; out.set(px - side * this.size[i * 3] * 0.35, py, pz); }
      }
    }
    return best < 60;
  }

  /** The camera-facing wall of the tower at (x, z), or `z` itself between towers. */
  nearWall(x: number, z: number) {
    for (const b of this.buildings) if (!b.destroyed && Math.abs(x - b.x) < b.hx && Math.abs(z - b.z) < b.hz) return b.z + b.hz;
    return z;
  }

  /** Next crossing down the avenue from `z`. */
  nextCrossing(z: number) { return CITY_START - (Math.floor((CITY_START - z) / ROW_PITCH + 0.12) + 1) * ROW_PITCH - 2; }

  /** Share of the frontage near the kaiju that is still standing at punching height. */
  standing(kz: number): number {
    let a = 0, t = 0;
    for (const b of this.buildings) {
      if (Math.abs(b.x) - b.hx > FACADE_X + 1 || b.z + b.hz < kz - 34 || b.z - b.hz > kz - 4 || b.hy < 12) continue;
      for (let i = b.first; i < b.first + b.count; i++) {
        const y = this.orig[i * 16 + 13], z = this.orig[i * 16 + 14];
        if (y < 10 || y > 58 || z > kz - 4 || z < kz - 32) continue;
        t++; if (this.state[i] === S.Static) a++;
      }
    }
    return t ? a / t : 0;
  }

  private support(b: Building, dir: Vector3) {
    b.dirtySupport = false;
    const { nx, ny, nz, grid } = b;
    const alive = (g: number) => grid[g] >= 0 && this.state[grid[g]] === S.Static;
    // flood fill up from the pavement
    const seen = new Uint8Array(grid.length), stack: number[] = [];
    for (let g = 0; g < nx * nz; g++) if (alive(g)) { seen[g] = 1; stack.push(g); }
    while (stack.length) {
      const g = stack.pop()!;
      const i = g % nx, k = ((g / nx) | 0) % nz, j = (g / (nx * nz)) | 0;
      const go = (h: number) => { if (!seen[h] && alive(h)) { seen[h] = 1; stack.push(h); } };
      if (i > 0) go(g - 1); if (i < nx - 1) go(g + 1);
      if (k > 0) go(g - nx); if (k < nz - 1) go(g + nx);
      if (j > 0) go(g - nx * nz); if (j < ny - 1) go(g + nx * nz);
    }
    // a storey with too little left can no longer carry what is above it
    let weak = -1;
    let cx = 0, cz = 0, miss = 0;
    for (let j = 0; j < ny - 1; j++) {
      let a = 0;
      for (let g = j * nx * nz; g < (j + 1) * nx * nz; g++) if (grid[g] >= 0 && seen[g]) a++;
      if (a > 0 && a / b.perLevel < 0.6) {
        weak = j;
        for (let g = j * nx * nz; g < (j + 1) * nx * nz; g++) if (grid[g] >= 0 && !seen[g]) { cx += ((g % nx) + 0.5) / nx - 0.5; cz += ((((g / nx) | 0) % nz) + 0.5) / nz - 0.5; miss++; }
        break;
      }
    }
    const loose: number[] = [];
    for (let g = 0; g < grid.length; g++) {
      if (!alive(g)) continue;
      const above = weak >= 0 && ((g / (nx * nz)) | 0) > weak;
      if (above) loose.push(grid[g]);
      else if (!seen[g]) this.release(grid[g], (Math.random() - 0.5) * 4, -2, (Math.random() - 0.5) * 4, 0.6);
    }
    if (!loose.length) return;
    if (loose.length < 14 || b.topple) { for (const i of loose) this.release(i, dir.x * 3, 0, dir.z * 3, 0.8); return; }
    // Fall mostly along the avenue ahead, biased towards the bite taken out of the tower.
    const fx = (miss ? cx / miss : 0) * 1.5 + dir.x * 0.25, fz = (miss ? cz / miss : 0) * 0.7 + Math.min(0, dir.z) * 0.6 - 0.35;
    const l = Math.hypot(fx, fz) || 1;
    const f = new Vector3(fx / l, 0, fz / l);
    const y = (weak + 0.6) * ((b.hy * 2) / ny);
    b.topple = {
      level: weak, angle: 0, omega: 0.05, sink: 0, vs: 0, t: 0, items: loose,
      axis: new Vector3(f.z, 0, -f.x).normalize(),
      pivot: new Vector3(b.x + f.x * b.hx * 0.7, y, b.z + f.z * b.hz * 0.7),
    };
    // pieces below still standing keep their state; those above now move as one body
    for (const i of loose) { this.state[i] = S.Topple; if (Math.random() < 0.6) this.touch(i); }
    this.toppling.push(b);
    this.ev.collapse(b.topple.pivot, b.hy * 2 - y);
  }

  private updateTopple(b: Building, dt: number) {
    const t = b.topple!;
    t.t += dt;
    const h = b.hy * 2 - t.pivot.y;
    t.omega += (Math.sin(t.angle + 0.10) * 36 / Math.max(18, h)) * dt;
    t.angle += t.omega * dt;
    t.vs += 7 * dt;
    t.sink += t.vs * dt * 0.8;
    _q2.setFromAxisAngle(t.axis, t.angle);
    const keep: number[] = [];
    let dusted = 0;
    for (const i of t.items) {
      if (this.state[i] !== S.Topple) continue;
      const o = i * 16 + 12;
      _p.set(this.orig[o] - t.pivot.x, this.orig[o + 1] - t.pivot.y, this.orig[o + 2] - t.pivot.z);
      const up = _p.y;
      _p.applyQuaternion(_q2);
      const rx = _p.x, ry = _p.y, rz = _p.z;
      const wx = rx + t.pivot.x, wy = ry + t.pivot.y - t.sink, wz = rz + t.pivot.z;
      this.pos.set([wx, wy, wz], i * 3);
      this.rot.set([_q2.x, _q2.y, _q2.z, _q2.w], i * 4);
      const kids = this.kids.get(i);
      if (kids) for (const k of kids) if (this.state[k] <= S.Topple) {
        const q = k * 16 + 12;
        _v.set(this.orig[q] - t.pivot.x, this.orig[q + 1] - t.pivot.y, this.orig[q + 2] - t.pivot.z).applyQuaternion(_q2).add(t.pivot);
        this.state[k] = S.Topple;
        this.pos.set([_v.x, _v.y - t.sink, _v.z], k * 3);
        this.rot.set([_q2.x, _q2.y, _q2.z, _q2.w], k * 4);
        this.write(k);
      }
      // The crushed bottom sheds first; the rest lets go as the lean grows or when it meets something.
      const crush = up - t.sink * 1.5 < -1 || wy < this.size[i * 3 + 1];
      const shed = t.angle > 0.42 + ((i * 7919) % 97) / 97 * 0.75;
      const other = t.angle > 0.12 ? this.solidAt(wx, wy, wz, b.id) : -1;
      if (crush || shed || other >= 0) {
        // v = omega × r
        const vx = (t.axis.y * rz - t.axis.z * ry) * t.omega, vy = (t.axis.z * rx - t.axis.x * rz) * t.omega, vz = (t.axis.x * ry - t.axis.y * rx) * t.omega;
        this.release(i, vx + (Math.random() - 0.5) * 5, vy - t.vs, vz + (Math.random() - 0.5) * 5, 0.8);
        if (other >= 0 && this.domino < 14) { this.domino++; this.release(other, vx * 0.6, vy * 0.3, vz * 0.6, 1); this.ev.impact(_v.set(wx, wy, wz), 30, false); }
        if (crush && dusted < 2 && Math.random() < 0.4) { dusted++; this.ev.toppleDust(_v.set(wx, Math.max(2, wy), wz)); }
      } else { this.write(i); keep.push(i); }
    }
    t.items = keep;
    return keep.length > 0;
  }

  /** Static chunk occupying a point, ignoring one building. */
  private solidAt(x: number, y: number, z: number, skip: number): number {
    const id = this.lookup.get(Math.floor(x / 4) * 10007 + Math.floor(z / 4));
    if (id === undefined || id === skip) return -1;
    const b = this.buildings[id];
    const i = Math.floor(((x - b.x + b.hx) / (2 * b.hx)) * b.nx), k = Math.floor(((z - b.z + b.hz) / (2 * b.hz)) * b.nz), j = Math.floor((y / (2 * b.hy)) * b.ny);
    if (i < 0 || j < 0 || k < 0 || i >= b.nx || j >= b.ny || k >= b.nz) return -1;
    const c = b.grid[i + b.nx * (k + b.nz * j)];
    return c >= 0 && this.state[c] === S.Static ? c : -1;
  }

  /**
   * @param body capsule around the kaiju that shoves debris aside
   */
  update(dt: number, dir: Vector3, body: { x: number; z: number; r: number; h: number }) {
    this.domino = 0;
    for (const b of this.buildings) if (b.dirtySupport) this.support(b, dir);
    this.toppling = this.toppling.filter((b) => { const on = this.updateTopple(b, dt); if (!on) b.topple = null; return on; });

    const { pos, vel, ang, rot, size, state } = this;
    let w = 0;
    for (let a = 0; a < this.active.length; a++) {
      const i = this.active[a], p = i * 3, r = i * 4;
      vel[p + 1] -= GRAVITY * dt;
      const drag = 1 - 0.12 * dt;
      vel[p] *= drag; vel[p + 2] *= drag;
      pos[p] += vel[p] * dt; pos[p + 1] += vel[p + 1] * dt; pos[p + 2] += vel[p + 2] * dt;
      _q.fromArray(rot, r);
      const wx = ang[p] * dt * 0.5, wy = ang[p + 1] * dt * 0.5, wz = ang[p + 2] * dt * 0.5;
      _q2.set(wx, wy, wz, 0).multiply(_q);
      _q.set(_q.x + _q2.x, _q.y + _q2.y, _q.z + _q2.z, _q.w + _q2.w).normalize().toArray(rot, r);

      const kx = pos[p] - body.x, kz = pos[p + 2] - body.z, kd = Math.hypot(kx, kz);
      if (kd < body.r && pos[p + 1] < body.h && pos[p + 1] > 3) {
        const push = (body.r - kd) * 8;
        vel[p] += (kx / (kd + 0.01)) * push * dt * 8; vel[p + 2] += (kz / (kd + 0.01)) * push * dt * 8;
      }

      const speed = Math.hypot(vel[p], vel[p + 1], vel[p + 2]);
      if (speed > 17 && this.domino < 14) {
        const o = this.solidAt(pos[p], pos[p + 1], pos[p + 2], this.owner[i]);
        if (o >= 0) {
          this.domino++;
          this.release(o, vel[p] * 0.45, vel[p + 1] * 0.2, vel[p + 2] * 0.45, 1);
          this.ev.impact(_v.set(pos[p], pos[p + 1], pos[p + 2]), speed, false);
          vel[p] *= -0.15; vel[p + 2] *= -0.15; vel[p + 1] *= 0.5;
        }
      }

      const small = Math.min(size[p], size[p + 1], size[p + 2]);
      const half = Math.max(0.3, small * 0.42);
      const cx = Math.floor(pos[p] / PILE_CELL) + PILE_NX / 2, cz = Math.floor((CITY_START + 60 - pos[p + 2]) / PILE_CELL);
      const inside = cx >= 0 && cz >= 0 && cx < PILE_NX && cz < PILE_NZ;
      const pc = cx + cz * PILE_NX;
      const floor = half + (inside ? this.pile[pc] : 0);
      if (pos[p + 1] < floor) {
        const vy = vel[p + 1];
        pos[p + 1] = floor;
        const big = size[p] * size[p + 1] * size[p + 2] > 40;
        if (vy < -13) {
          const shatter = big && Math.random() < 0.38;
          this.ev.impact(_v.set(pos[p], pos[p + 1], pos[p + 2]), -vy, shatter);
          if (shatter) {
            state[i] = S.Gone; pos[p + 1] = -50; this.write(i);
            continue;
          }
        }
        vel[p + 1] = -vy * (vy < -6 ? 0.24 : 0);
        vel[p] *= 0.62; vel[p + 2] *= 0.62;
        ang[p] *= 0.6; ang[p + 1] *= 0.6; ang[p + 2] *= 0.6;
        if (speed < 5) {
          this.rest[i] += dt;
          if (this.rest[i] > 0.12) {
            state[i] = S.Rest;
            pos[p + 1] -= half * 0.35;
            if (inside) this.pile[pc] = Math.min(11, this.pile[pc] + (small * size[p] * size[p + 2]) / 110);
            this.write(i);
            continue;
          }
        }
      }
      this.write(i);
      this.active[w++] = i;
    }
    this.active.length = w;
    this.activeCount = w + this.toppling.reduce((s, b) => s + (b.topple?.items.length ?? 0), 0);
    // One contiguous upload beats thousands of tiny ones.
    if (this.mHi >= 0) {
      this.mesh.instanceMatrix.addUpdateRange(this.mLo * 16, (this.mHi - this.mLo + 1) * 16);
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mLo = 1e9; this.mHi = -1;
    }
    if (this.hHi >= 0) {
      this.hit.addUpdateRange(this.hLo, this.hHi - this.hLo + 1);
      this.hit.needsUpdate = true;
      this.hLo = 1e9; this.hHi = -1;
    }
  }
}
