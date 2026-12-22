import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { NO_REFLECT } from './environment';

interface Shot { pos: [number, number, number]; look: [number, number, number]; fov: number; drift: [number, number, number]; len: number }
/** All offsets are relative to the kaiju, and stay over the avenue so no tower blocks the lens. */
const SHOTS: Shot[] = [
  { pos: [-16, 14, -92], look: [1, 45, 0], fov: 50, drift: [3, 0.8, 2.4], len: 4.6 },
  { pos: [17, 7, 78], look: [-2, 34, -20], fov: 52, drift: [-3.5, 0.5, -2.5], len: 4.4 },
  { pos: [-14, 92, 64], look: [2, 22, -30], fov: 46, drift: [3, -1.5, -4], len: 4.6 },
  { pos: [18, 36, -58], look: [-2, 43, 2], fov: 44, drift: [-1.6, 1.5, 3], len: 4.2 },
  { pos: [-18, 20, 62], look: [5, 36, -26], fov: 56, drift: [1.5, 1, -2.5], len: 4.4 },
];

export class CameraRig {
  readonly cam = new PerspectiveCamera(46, 16 / 9, 2, 2600);
  cinematic = false;
  private trauma = 0;
  private t = 0;
  private shot = 0; private shotT = 0;
  private pos = new Vector3(13, 66, 84); private look = new Vector3(0, 37, -40);
  private snap = true;
  private kick = 0;
  private roarK = 0;
  constructor() { this.cam.layers.enable(NO_REFLECT); }

  shake(k: number) { this.trauma = Math.min(1, this.trauma + k); this.kick = Math.max(this.kick, k); }
  cut(shot = 0) { this.shot = shot % SHOTS.length; this.shotT = 0; this.snap = true; }
  setCinematic(on: boolean) { this.cinematic = on; this.cut(0); }

  /** @param dt real seconds, so the camera keeps moving through slow motion */
  update(dt: number, k: Vector3, roaring: boolean, lean: number) {
    this.t += dt;
    const p = new Vector3(), l = new Vector3();
    let fov = 45;
    if (this.cinematic) {
      this.shotT += dt;
      if (this.shotT > SHOTS[this.shot].len) this.cut(this.shot + 1);
      const s = SHOTS[this.shot], a = this.shotT;
      p.set(s.pos[0] + s.drift[0] * a, s.pos[1] + s.drift[1] * a, s.pos[2] + s.drift[2] * a).add(k);
      l.fromArray(s.look).add(k); fov = s.fov;
    } else {
      // Behind and slightly above, off to one side so the picture-in-picture corner stays clear.
      this.roarK += ((roaring ? 1 : 0) - this.roarK) * (1 - Math.exp(-dt * 3));
      const r = this.roarK, drift = Math.sin(this.t * 0.23) * 2.2;
      p.set(11 + drift + r * 4, 61 - r * 30, 98 - r * 20).add(k);
      l.set(4 - lean * 5, 29 + r * 7, -30).add(k);
      p.x = MathUtils.clamp(p.x, -19, 19);
    }
    if (this.snap) { this.pos.copy(p); this.look.copy(l); this.cam.fov = fov; this.snap = false; }
    const e = 1 - Math.exp(-dt * (this.cinematic ? 14 : 5));
    this.pos.lerp(p, e); this.look.lerp(l, e);
    this.trauma = Math.max(0, this.trauma - dt * 1.35);
    this.kick *= Math.exp(-dt * 7);
    const s = this.trauma * this.trauma, T = this.t;
    const n = (a: number) => Math.sin(T * 31.7 + a * 3.1) * 0.5 + Math.sin(T * 53.3 + a * 7.7) * 0.32 + Math.sin(T * 17.9 + a * 1.7) * 0.4;
    this.cam.position.set(this.pos.x + n(1) * s * 2.6, Math.max(1.6, this.pos.y + n(2) * s * 3), this.pos.z + n(3) * s * 1.6);
    this.cam.lookAt(this.look.x + n(4) * s * 2.4, this.look.y + n(5) * s * 2.4, this.look.z);
    this.cam.rotateZ(n(6) * s * 0.03 + (this.cinematic ? 0 : lean * 0.05));
    const f = fov + this.kick * 5;
    if (Math.abs(this.cam.fov - f) > 0.01) this.cam.fov += (f - this.cam.fov) * (1 - Math.exp(-dt * 18));
    this.cam.updateProjectionMatrix();
  }
}
