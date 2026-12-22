import { Bone, Euler, Group, Quaternion, ShaderMaterial, Skeleton, SkinnedMesh, Vector3 } from 'three';
import { U } from '../../shaders/common';
import type { Side } from '../../input/detector';
import { BONES, buildBody, type BoneName } from './body';
import { KAIJU_FRAG, KAIJU_VERT } from './shader';
import type { Rig, RigInput } from './types';

const SIDES: Side[] = ['left', 'right'];
const sgn = (s: Side) => (s === 'left' ? -1 : 1);
const suf = (s: Side) => (s === 'left' ? 'L' : 'R');
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const STRIKE = 0.095;

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3();
const _q = new Quaternion(), _q2 = new Quaternion(), _e = new Euler();

/** Critically damped follower: quick, no overshoot, independent of frame rate. */
class Spring3 {
  readonly x = new Vector3(); private v = new Vector3(); private init = false;
  to(t: Vector3, w: number, dt: number) {
    if (!this.init) { this.x.copy(t); this.init = true; return this.x; }
    const e = Math.exp(-w * dt);
    for (const k of ['x', 'y', 'z'] as const) {
      const d = this.x[k] - t[k], m = (this.v[k] + w * d) * dt;
      this.v[k] = (this.v[k] - w * m) * e; this.x[k] = t[k] + (d + m) * e;
    }
    return this.x;
  }
  snap(t: Vector3) { this.x.copy(t); this.v.set(0, 0, 0); this.init = true; }
}
class Spring1 {
  x = 0; private v = 0;
  to(t: number, w: number, dt: number) { const e = Math.exp(-w * dt), d = this.x - t, m = (this.v + w * d) * dt; this.v = (this.v - w * m) * e; this.x = t + (d + m) * e; return this.x; }
}

/** The built-in monster: one skinned body, posed every frame with IK rather than canned clips. */
export class ProceduralRig implements Rig {
  readonly object = new Group();
  readonly punchTime = STRIKE;
  readonly stompTime = 0.085;
  private mesh: SkinnedMesh;
  private mat: ShaderMaterial;
  private b = {} as Record<BoneName, Bone>;
  private rest = {} as Record<BoneName, Vector3>;
  private hands = { left: new Spring3(), right: new Spring3() };
  private poles = { left: new Spring3(), right: new Spring3() };
  private feet = { left: new Spring3(), right: new Spring3() };
  private from = { left: new Vector3(), right: new Vector3() };
  private striking = { left: false, right: false };
  private s = { lean: new Spring1(), twist: new Spring1(), pitch: new Spring1(), drop: new Spring1(), lx: new Spring1(), lz: new Spring1(), jaw: new Spring1(), charge: new Spring1(), headY: new Spring1(), headX: new Spring1() };
  private tailYaw: number[] = [0, 0, 0, 0, 0, 0, 0];

  constructor() {
    const bones: Bone[] = [];
    for (const [name, parent, x, y, z] of BONES) {
      const bone = new Bone();
      bone.name = name;
      this.rest[name] = new Vector3(x, y, z);
      this.b[name] = bone;
      if (parent) { bone.position.copy(this.rest[name]).sub(this.rest[parent]); this.b[parent].add(bone); } else bone.position.set(x, y, z);
      bones.push(bone);
    }
    this.mat = new ShaderMaterial({ vertexShader: KAIJU_VERT, fragmentShader: KAIJU_FRAG, uniforms: { ...U, uCharge: { value: 0.3 }, uRoar: { value: 0 } } });
    this.mesh = new SkinnedMesh(buildBody(), this.mat);
    this.mesh.add(this.b.hips);
    this.mesh.frustumCulled = false;
    this.object.add(this.mesh);
    this.object.updateMatrixWorld(true);
    this.mesh.bind(new Skeleton(bones));
  }
  reset() { this.striking.left = this.striking.right = false; }

  /** Adds a world-space rotation on top of a bone's inherited pose. */
  private turn(n: BoneName, x: number, y: number, z: number) { this.b[n].quaternion.setFromEuler(_e.set(x, y, z, 'YXZ')); }

  /** Points `bone` so that its rest direction to `child` lies along a world direction. */
  private aim(bone: BoneName, child: BoneName, dir: Vector3) {
    const o = this.b[bone];
    o.parent!.getWorldQuaternion(_q);
    const r = _c.copy(this.rest[child]).sub(this.rest[bone]).normalize();
    const local = _d.copy(dir).applyQuaternion(_q2.copy(_q).invert()).normalize();
    o.quaternion.setFromUnitVectors(r, local);
    o.updateMatrixWorld(true);
  }
  private ik(root: BoneName, mid: BoneName, end: BoneName, target: Vector3, pole: Vector3) {
    const p = this.b[root].getWorldPosition(new Vector3());
    const l1 = this.rest[mid].distanceTo(this.rest[root]), l2 = this.rest[end].distanceTo(this.rest[mid]);
    const to = target.clone().sub(p);
    const d = clamp(to.length(), Math.abs(l1 - l2) + 0.5, (l1 + l2) * 0.995);
    to.normalize();
    const cos = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const side = pole.clone().addScaledVector(to, -pole.dot(to));
    if (side.lengthSq() < 1e-5) side.set(0, 0, 1);
    side.normalize();
    const elbow = to.clone().multiplyScalar(cos * l1).addScaledVector(side, Math.sqrt(1 - cos * cos) * l1);
    this.aim(root, mid, _a.copy(elbow).normalize());
    this.aim(mid, end, _b.copy(to).multiplyScalar(d).sub(elbow).normalize());
  }

  update(i: RigInput) {
    const { dt, time } = i, s = this.s;
    if (dt <= 0) return;
    const breath = Math.sin(time * 1.25);
    const roar = i.roar >= 0 ? smooth(0, 0.16, i.roar) * (1 - smooth(1.45, 1.95, i.roar)) : 0;
    const shake = roar * Math.sin(time * 47) * 0.02;

    // ---- whole-body reaction to the attacks
    let twist = Math.sin(time * 0.6) * 0.04 + (i.reach.left - i.reach.right) * 0.16, pitch = 0.05 + breath * 0.012, lx = 0, lz = 0, drop = 0.6 + breath * 0.25, fast = 9;
    for (const side of SIDES) {
      const p = i.punch[side];
      if (!p) continue;
      const k = smooth(0, STRIKE, p.t) * (1 - smooth(0.24, 0.6, p.t));
      twist -= sgn(side) * 0.62 * k; pitch += 0.14 * k; lx += sgn(side) * 4.6 * k; lz -= 5.5 * k; drop += 2.2 * k;
      if (p.t < 0.24) fast = 34;
    }
    if (i.stomp) {
      const e = i.stomp.t - i.stomp.raise;
      if (e < 0) { drop -= 1.2; pitch -= 0.06; } else { const k = Math.exp(-e * 6); drop += 4.2 * k; pitch += 0.16 * k; if (e < 0.12) fast = 30; }
    }
    pitch -= roar * 0.22;
    const lean = s.lean.to(i.lean, 13, dt);
    s.twist.to(twist, fast, dt); s.pitch.to(pitch, fast, dt); s.drop.to(drop, fast, dt); s.lx.to(lx - lean * 7, fast, dt); s.lz.to(lz, fast, dt);
    const bob = i.walking ? Math.abs(Math.sin(i.gait * Math.PI * 2)) * 1.5 - 0.7 : 0;
    const sway = i.walking ? Math.sin(i.gait * Math.PI * 2) : 0;

    const h = this.b.hips;
    h.position.set(s.lx.x + sway * -1.6, this.rest.hips.y - s.drop.x + bob, this.rest.hips.z + s.lz.x);
    this.turn('hips', -s.pitch.x * 0.3, -s.twist.x * 0.25 + sway * 0.07, lean * 0.32 + sway * 0.03);
    this.turn('spine1', -s.pitch.x * 0.6, -s.twist.x * 0.25 - sway * 0.05, lean * 0.28 - sway * 0.02);
    this.turn('spine2', -s.pitch.x * 0.6, -s.twist.x * 0.3 - sway * 0.05, lean * 0.24);
    this.turn('chest', -s.pitch.x * 0.6 + breath * 0.012, -s.twist.x * 0.35 - sway * 0.06 + shake, lean * 0.16);
    const hx = s.headX.to(roar * 0.40 - 0.06 + s.pitch.x * 0.9, 14, dt), hy = s.headY.to(roar ? 0 : Math.sin(time * 0.43) * 0.28 + s.twist.x * 0.5, 7, dt);
    this.turn('neck', hx * 0.5, hy * 0.5, -lean * 0.3 + shake);
    this.turn('head', hx * 0.5 + shake * 2, hy * 0.6, -lean * 0.35);
    const jaw = s.jaw.to(roar * (0.72 + 0.07 * Math.sin(time * 31)) + 0.07 + breath * 0.025 + (i.punch.left || i.punch.right ? 0.2 : 0), 20, dt);
    this.turn('jaw', -jaw, 0, 0);

    // tail: each joint chases the one before it, so motion travels down as a whip
    const drive = Math.sin(time * 0.8) * 0.10 + s.twist.x * 0.38 + lean * 0.35 + sway * 0.10;
    for (let k = 0; k < 7; k++) {
      const goal = (k ? this.tailYaw[k - 1] : drive) * (k ? 1.02 : 1);
      this.tailYaw[k] += (goal - this.tailYaw[k]) * (1 - Math.exp(-dt * (9 - k * 0.6)));
      this.turn(`tail${k}` as BoneName, k === 0 ? s.pitch.x * 0.3 + roar * 0.12 : roar * 0.05 * Math.sin(time * 5 - k * 0.8) + Math.sin(time * 0.9 - k * 0.6) * 0.02, this.tailYaw[k] * (0.55 + k * 0.09), k === 0 ? -lean * 0.3 : 0);
    }
    this.object.updateMatrixWorld(true);

    // ---- arms
    const reach = this.rest.foreL.distanceTo(this.rest.armL) + this.rest.handL.distanceTo(this.rest.foreL);
    for (const side of SIDES) {
      const g = sgn(side), S = suf(side), spring = this.hands[side];
      const sh = this.b[`arm${S}` as BoneName].getWorldPosition(new Vector3());
      const v = i.hand[side], e = i.elbow[side];
      const idle = _a.set(g * (0.64 + 0.03 * breath), -0.52 + 0.04 * Math.sin(time * 1.1 + g), -0.52 - sway * g * 0.16);
      // Never let the big forearms sink into the thighs when the player's arms hang down.
      const live = _b.set(v[0] + g * 0.2, v[1], v[2] - 0.18 * smooth(0.2, 0.9, -v[1]));
      const out = i.reach[side], goal = idle.lerp(live, i.live).lerp(_c.fromArray(i.reachDir[side]), out).multiplyScalar(reach);
      if (roar > 0) goal.lerp(_c.set(g * 0.86, 0.10 + 0.05 * Math.sin(time * 23), -0.26).multiplyScalar(reach), roar * (1 - i.live * 0.75));
      const pole = _d.set(g * 0.75, -0.55, 0.65);
      if (i.live > 0) pole.lerp(new Vector3(e[0] + g * 0.25, e[1] - 0.1, e[2] + 0.25).normalize(), i.live * 0.8);
      const target = goal.clone().add(sh);
      const p = i.punch[side];
      const pp = this.poles[side].to(pole, 16, dt).clone();
      if (p && p.t < 0.26) {
        if (!this.striking[side]) { this.striking[side] = true; this.from[side].copy(spring.x); }
        const k = clamp(p.t / STRIKE, 0, 1), through = smooth(STRIKE, STRIKE + 0.06, p.t);
        const dir = _c.copy(p.target).sub(sh).normalize();
        const tip = p.target.clone().addScaledVector(dir, -3.4 + through * 5);
        // Accelerates into contact; there is no wind-up because the player has already done it.
        spring.snap(target.copy(this.from[side]).lerp(tip, k * k * (1.6 - 0.6 * k)));
        pp.lerp(_c.set(g, 0.1, 0.4), k);
      } else {
        this.striking[side] = false;
        target.copy(spring.to(target, p ? 13 : 24, dt));
      }
      this.ik(`arm${S}` as BoneName, `fore${S}` as BoneName, `hand${S}` as BoneName, target, pp);
      const curl = out > 0.5 ? 0.25 : p && p.t < 0.3 ? 0.5 : 0.1 + 0.05 * Math.sin(time * 1.7 + g);
      this.turn(`hand${S}` as BoneName, curl - roar * 0.5, 0, 0);
    }

    // ---- legs
    for (const side of SIDES) {
      const g = sgn(side), S = suf(side);
      const r = this.rest[`foot${S}` as BoneName];
      const t = new Vector3(r.x, r.y, r.z);
      let w = 26, roll = 0;
      if (i.walking) {
        const ph = i.gait * Math.PI * 2 + (side === 'left' ? 0 : Math.PI);
        t.z += Math.cos(ph) * 10; t.y += Math.max(0, Math.sin(ph)) * 7.5; roll = Math.max(0, Math.sin(ph)) * 0.35; w = 40;
      } else {
        const k = clamp(i.knee[side], 0, 1.1) * i.live;
        t.y += k * 14; t.z -= k * 9; roll = k * 0.25;
      }
      if (i.stomp?.side === side) {
        const { raise, t: st } = i.stomp;
        if (st < raise) { const k = smooth(0, raise * 0.8, st); t.y = r.y + 16 * k; t.z = r.z - 10 * k; roll = 0.3 * k; w = 40; }
        else if (st < raise + 0.5) { t.y = r.y; t.z = r.z - 7 * (1 - smooth(0.25, 0.5, st - raise)); roll = 0; w = 75; }
      }
      const world = this.object.localToWorld(t);
      const p = this.feet[side].to(world, w, dt);
      this.ik(`thigh${S}` as BoneName, `shin${S}` as BoneName, `foot${S}` as BoneName, p, _a.set(g * 0.45, 0.1, -1).clone());
      // soles stay level with the street
      const f = this.b[`foot${S}` as BoneName];
      f.parent!.getWorldQuaternion(_q); this.object.getWorldQuaternion(_q2);
      f.quaternion.copy(_q.invert()).multiply(_q2).multiply(new Quaternion().setFromEuler(_e.set(-roll, 0, 0)));
    }
    this.object.updateMatrixWorld(true);
    this.mat.uniforms.uRoar.value = roar;
    const charging = i.punch.left || i.punch.right || i.stomp ? 0.62 : 0.26;
    this.mat.uniforms.uCharge.value = s.charge.to(Math.max(roar, charging), 9, dt);
  }

  fist(side: Side, out: Vector3) { return this.b[`hand${suf(side)}` as BoneName].localToWorld(out.set(sgn(side) * 1.2, -4.5, -2.5)); }
  foot(side: Side, out: Vector3) { this.b[`foot${suf(side)}` as BoneName].getWorldPosition(out); out.y = 0; out.z -= 3; return out; }
  mouth(out: Vector3, dir: Vector3) {
    this.b.head.getWorldQuaternion(_q);
    dir.set(0, -0.1, -1).applyQuaternion(_q).normalize();
    return this.b.head.localToWorld(out.set(0, -2.4, -12));
  }
}
