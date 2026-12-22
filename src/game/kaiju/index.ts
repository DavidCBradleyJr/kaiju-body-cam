import { Vector3 } from 'three';
import url from 'virtual:kaiju-asset';
import type { BodyState, Side } from '../../input/detector';
import { FACADE_X, type City } from '../city';
import { loadGlbRig } from './glb';
import { ProceduralRig } from './procedural';
import type { Rig, RigInput } from './types';

export interface KaijuEvents {
  punchHit(side: Side, at: Vector3, dir: Vector3, strength: number, solid: boolean): void;
  swing(side: Side): void;
  stomp(at: Vector3, strength: number): void;
  step(at: Vector3): void;
  /** An outstretched arm is inside the frontage at `at`. */
  scrape(side: Side, at: Vector3, dir: Vector3, first: boolean): void;
  roarStart(): void;
  roarBreath(at: Vector3, dir: Vector3): void;
}

const ROAR_LEN = 1.95;
const WALK_SPEED = 24;
const BITE = 0.15; // seconds between bites while an arm is held in a building
const STRIDE = 40; // distance covered by a full left-right cycle

/** Owns timing: when an action starts, when it connects and what it connects with. */
export class Kaiju {
  readonly pos = new Vector3(0, 0, 0);
  rig!: Rig;
  source: 'glb' | 'procedural' = 'procedural';
  live = 0;
  walkTo: number | null = null;
  marching = false;
  heldWalk = false;
  keyLean = 0;
  /** Arms held out from the keyboard or the scripted shot. */
  readonly keyReach: Record<Side, boolean> = { left: false, right: false };
  private input: RigInput = {
    dt: 0, time: 0, live: 0,
    hand: { left: [-0.4, -0.6, -0.4], right: [0.4, -0.6, -0.4] }, elbow: { left: [-0.4, -0.4, 0], right: [0.4, -0.4, 0] },
    knee: { left: 0, right: 0 }, reach: { left: 0, right: 0 }, reachDir: { left: [-1, 0, -0.2], right: [1, 0, -0.2] }, lean: 0, punch: { left: null, right: null }, stomp: null, roar: -1, walking: false, gait: 0,
  };
  private hitDone = { left: false, right: false, stomp: false };
  private solid = { left: false, right: false };
  private stompStrength = 1;
  private roarHeld = false;
  private walkBlend = 0;
  private bite = { left: 0, right: 0 };
  private touching = { left: false, right: false };

  constructor(private city: City, private ev: KaijuEvents) {}

  async load() {
    if (url) {
      try { const r = await loadGlbRig(url); if (r) { this.rig = r; this.source = 'glb'; } }
      catch (e) { console.info('kaiju.glb could not be read; using the built-in kaiju.', e); }
    }
    this.rig ??= new ProceduralRig();
  }

  get busy() { const i = this.input; return !!(i.punch.left || i.punch.right || i.stomp || i.roar >= 0); }
  get walking() { return this.input.walking; }
  get roaring() { return this.input.roar >= 0; }

  punch(side: Side, strength = 1) {
    const i = this.input, g = side === 'left' ? -1 : 1;
    if (i.punch[side] && i.punch[side]!.t < this.rig.punchTime + 0.05) return;
    const target = new Vector3();
    this.solid[side] = this.city.findTarget(this.pos.z, g, 30 + Math.random() * 15, target);
    if (!this.solid[side]) target.set(g * (FACADE_X - 4), 38, this.pos.z - 24);
    i.punch[side] = { t: 0, target, strength };
    this.hitDone[side] = false;
    this.ev.swing(side);
  }
  /** @param primed the player's knee is already up, so skip straight to the drop */
  stomp(side: Side, strength = 1, primed = false) {
    if (this.input.stomp && !this.hitDone.stomp) return;
    this.input.stomp = { t: 0, side, raise: primed ? 0 : 0.19 };
    this.stompStrength = strength;
    this.hitDone.stomp = false;
  }
  roar() {
    if (this.input.roar >= 0 && this.input.roar < 1.2) return;
    this.input.roar = 0;
    this.ev.roarStart();
  }
  reset() {
    this.pos.set(0, 0, 0); this.walkTo = null;
    const i = this.input; i.punch.left = i.punch.right = i.stomp = null; i.roar = -1; i.reach.left = i.reach.right = 0;
    this.rig.reset();
  }

  update(dt: number, time: number, body: BodyState | null) {
    const i = this.input;
    i.dt = dt; i.time = time;
    const tracked = !!body?.tracked;
    this.live += ((tracked ? 1 : 0) - this.live) * (1 - Math.exp(-dt * 6));
    i.live = this.live;
    if (body && tracked) {
      for (const s of ['left', 'right'] as Side[]) { if (body.armSeen[s]) { i.hand[s] = body.hand[s]; i.elbow[s] = body.elbow[s]; } i.knee[s] = body.knee[s]; }
      this.roarHeld = body.roaring;
      this.marching = body.walking;
    } else { this.roarHeld = false; this.marching = false; i.knee.left = i.knee.right = 0; }
    const camLean = body && tracked ? Math.max(-0.6, Math.min(0.6, body.lean * 1.15)) : 0;
    i.lean = this.keyLean !== 0 ? this.keyLean * 0.42 : camLean;

    // ---- arms held out
    for (const s of ['left', 'right'] as Side[]) {
      const g = s === 'left' ? -1 : 1, seen = !!body && tracked && body.reach[s];
      const on = (seen || this.keyReach[s]) && i.roar < 0;
      i.reach[s] += ((on ? 1 : 0) - i.reach[s]) * (1 - Math.exp(-dt * (on ? 16 : 9)));
      // Whether the player points sideways or at the camera, the arm must end up in the buildings.
      const [hx, hy, hz] = seen ? body!.hand[s] : [g, 0.05, -0.25];
      const x = Math.max(0.8, hx * g), y = Math.max(-0.7, Math.min(0.9, hy)), z = Math.max(-0.75, Math.min(0.1, hz)), l = Math.hypot(x, y, z);
      const to = [(g * x) / l, y / l, z / l], ease = 1 - Math.exp(-dt * 14);
      if (on) for (let k = 0; k < 3; k++) i.reachDir[s][k] += (to[k] - i.reachDir[s][k]) * ease;
    }

    // ---- walking
    const go = this.marching || this.heldWalk || (this.walkTo !== null && this.pos.z > this.walkTo);
    if (this.walkTo !== null && this.pos.z <= this.walkTo) this.walkTo = null;
    const moving = go && !i.stomp && i.roar < 0;
    this.walkBlend += ((moving ? 1 : 0) - this.walkBlend) * (1 - Math.exp(-dt * 8));
    if (this.walkBlend > 0.06) {
      const dz = WALK_SPEED * this.walkBlend * dt, before = i.gait;
      this.pos.z -= dz;
      this.pos.x = Math.max(-5, Math.min(5, this.pos.x - i.lean * dz * 0.5));
      i.gait += dz / STRIDE;
      i.walking = true;
      if (Math.floor(before * 2) !== Math.floor(i.gait * 2)) this.ev.step(this.rig.foot(Math.floor(i.gait * 2) % 2 ? 'left' : 'right', new Vector3()));
    } else i.walking = false;
    this.rig.object.position.copy(this.pos);

    // ---- advance attacks, pose, then resolve contacts against the posed skeleton
    for (const s of ['left', 'right'] as Side[]) { const p = i.punch[s]; if (p) { p.t += dt; if (p.t > 0.75) i.punch[s] = null; } }
    if (i.stomp) { i.stomp.t += dt; if (i.stomp.t > i.stomp.raise + 0.55) i.stomp = null; }
    if (i.roar >= 0) {
      i.roar += dt;
      if (this.roarHeld && i.roar > 1.3 && i.roar < 1.45) i.roar = 1.3; // hold the roar while the arms stay up
      if (i.roar > ROAR_LEN) i.roar = -1;
    }
    this.rig.update(i);

    for (const s of ['left', 'right'] as Side[]) {
      const p = i.punch[s];
      if (!p || this.hitDone[s] || p.t < this.rig.punchTime) continue;
      this.hitDone[s] = true;
      const at = this.solid[s] ? p.target.clone() : this.rig.fist(s, new Vector3());
      const dir = at.clone().sub(this.pos).setY(0).normalize();
      dir.y = 0.12;
      this.ev.punchHit(s, at, dir, p.strength, this.solid[s]);
    }
    for (const s of ['left', 'right'] as Side[]) {
      this.bite[s] -= dt;
      if (i.reach[s] < 0.75) { this.touching[s] = false; continue; }
      if (i.punch[s]) { this.touching[s] = true; continue; } // the punch was the first contact
      if (this.bite[s] > 0) continue;
      this.bite[s] = BITE;
      const g = s === 'left' ? -1 : 1, d = i.reachDir[s], at = this.rig.fist(s, new Vector3());
      // A model with canned clips may not follow the arm, so the contact point never falls short of the facade.
      at.x = g * Math.max(FACADE_X + 3, at.x * g);
      at.y += (Math.random() - 0.5) * 9; at.z -= 3 + Math.random() * 7;
      this.ev.scrape(s, at, new Vector3(d[0], 0.1, d[2] - (i.walking ? 0.5 : 0)).normalize(), !this.touching[s]);
      this.touching[s] = true;
    }
    if (i.stomp && !this.hitDone.stomp && i.stomp.t >= i.stomp.raise + this.rig.stompTime) {
      this.hitDone.stomp = true;
      this.ev.stomp(this.rig.foot(i.stomp.side, new Vector3()), this.stompStrength);
    }
    if (i.roar > 0.12 && i.roar < 1.5 && dt > 0) { const d = new Vector3(), m = this.rig.mouth(new Vector3(), d); this.ev.roarBreath(m, d); }
  }
}
