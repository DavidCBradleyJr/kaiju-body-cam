import { LandmarkFilter } from './oneEuro';
import type { PoseFrame } from './poseCore';

export type Side = 'left' | 'right';
export type ActionType = 'punch' | 'stomp' | 'roar';
export interface ActionEvent { type: ActionType; side: Side; strength: number; t: number }

/** Continuous state the kaiju mirrors every frame. Kaiju space: +x its right, +y up, -z forward. */
export interface BodyState {
  tracked: boolean;
  /** Wrist and elbow relative to the shoulder, in arm lengths. */
  hand: Record<Side, [number, number, number]>;
  elbow: Record<Side, [number, number, number]>;
  armSeen: Record<Side, boolean>;
  /** Arm held out straight, to the side or in front: it wrecks whatever it touches. */
  reach: Record<Side, boolean>;
  /** Knee lift, 0 standing to 1 thigh level. */
  knee: Record<Side, number>;
  /** Radians, positive leaning to the player's left. */
  lean: number;
  leanState: Side | null;
  roaring: boolean;
  /** Marching on the spot, or standing a step closer to the camera than at calibration. */
  walking: boolean;
  legsVisible: boolean;
}

/** Live numbers for the debug view, each normalised so that 1.0 is the trigger point. */
export interface Meters { punchL: number; punchR: number; stompL: number; stompR: number; lean: number; roar: number }

export type CalibState = 'waiting' | 'measuring' | 'done';

const L = { nose: 0, sh: [11, 12], el: [13, 14], wr: [15, 16], hip: [23, 24], kn: [25, 26], an: [27, 28] } as const;
const SIDES: Side[] = ['left', 'right'];
const CALIB_MS = 2000;
/** Pooled wrist and elbow speed that counts as a punch, in m/s. */
const NEED_PUNCH = 1.15;

interface Neutral { shoulderTilt: number; torsoTilt: number; kneeDrop: [number, number]; armLen: number; legLen: number; footTilt: number; torso: number; tall: number }
const DEFAULT_NEUTRAL: Neutral = { shoulderTilt: 0, torsoTilt: 0, kneeDrop: [0.4, 0.4], armLen: 0.5, legLen: 0.35, footTilt: 0, torso: 0, tall: 0 };

interface ArmSample { t: number; x: number; y: number; z: number; e: number }
interface Arm { hist: ArmSample[]; recent: { t: number; v: number }[]; cooldownUntil: number; armed: boolean; okSince: number; reachSince: number }
interface Leg { lifted: boolean; peak: number; liftStart: number; prev: number; prevT: number; vel: number; cooldownUntil: number }

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * Turns pose landmarks into game actions. Pure logic with no DOM access, so recorded
 * landmark tracks can be replayed through it.
 */
export class ActionDetector {
  sensitivity = 1;
  readonly body: BodyState = {
    tracked: false,
    hand: { left: [-0.3, -0.8, -0.2], right: [0.3, -0.8, -0.2] },
    elbow: { left: [-0.2, -0.45, 0], right: [0.2, -0.45, 0] },
    armSeen: { left: false, right: false },
    reach: { left: false, right: false },
    knee: { left: 0, right: 0 },
    lean: 0, leanState: null, roaring: false, walking: false, legsVisible: false,
  };
  readonly meters: Meters = { punchL: 0, punchR: 0, stompL: 0, stompR: 0, lean: 0, roar: 0 };
  calib: CalibState = 'waiting';
  calibProgress = 0;
  /** Smoothed image landmarks, for drawing. */
  smooth: Float32Array | null = null;

  private n: Neutral = { ...DEFAULT_NEUTRAL, kneeDrop: [0.4, 0.4] };
  private fImg = new LandmarkFilter(2.2, 4);
  private fWorld = new LandmarkFilter(5, 6);
  private arms: Arm[] = [0, 1].map(() => ({ hist: [], recent: [], cooldownUntil: 0, armed: true, okSince: -1, reachSince: -1 }));
  private legs: Leg[] = [0, 1].map(() => ({ lifted: false, peak: 0, liftStart: 0, prev: 0, prevT: 0, vel: 0, cooldownUntil: 0 }));
  private samples: { t: number; v: number[] }[] = [];
  private lostSince = -1;
  private leanSince = 0;
  private leanCand: Side | null = null;
  private roarSince = -1;
  private roarArmed = true;
  private lastPunch = -1e9;
  private steps: { t: number; side: number; peak: number }[] = [];
  private lastT = 0;
  private frameGap = 33;
  private relaxedAt = -1e9;
  private marching = false;
  private closer = false;
  private closerSince = -1;

  recalibrate() { this.calib = 'waiting'; this.calibProgress = 0; this.samples = []; }

  private resetMotion() {
    for (const a of this.arms) { a.hist = []; a.recent = []; a.armed = true; a.okSince = -1; a.reachSince = -1; }
    for (const g of this.legs) { g.lifted = false; g.peak = 0; g.vel = 0; g.prevT = 0; }
    this.fImg.reset(); this.fWorld.reset();
    this.marching = this.closer = false; this.closerSince = -1;
    this.steps = []; this.roarSince = -1; this.leanCand = null;
    Object.assign(this.body, { lean: 0, leanState: null, roaring: false, walking: false, legsVisible: false });
    this.body.knee.left = this.body.knee.right = 0;
    this.body.armSeen.left = this.body.armSeen.right = false;
    this.body.reach.left = this.body.reach.right = false;
    for (const k of Object.keys(this.meters) as (keyof Meters)[]) this.meters[k] = 0;
  }

  /** @param aspect video width / height, needed to measure true angles in image space. */
  feed(frame: PoseFrame, aspect: number): ActionEvent[] {
    const { t } = frame;
    const events: ActionEvent[] = [];
    const b = this.body;
    const seen = frame.image && frame.world && frame.image[11 * 4 + 3] > 0.5 && frame.image[12 * 4 + 3] > 0.5;
    if (!seen) {
      if (this.lostSince < 0) this.lostSince = t;
      if (t - this.lostSince > 350 && b.tracked) { b.tracked = false; this.smooth = null; this.resetMotion(); }
      return events;
    }
    // A long gap means the old history no longer describes this movement.
    if (this.lostSince >= 0 || t - this.lastT > 400) this.resetMotion();
    this.lostSince = -1;
    this.frameGap += (Math.min(200, t - this.lastT) - this.frameGap) * 0.2;
    this.lastT = t;
    b.tracked = true;

    const im = (this.smooth = this.fImg.apply(frame.image!, t));
    const w = this.fWorld.apply(frame.world!, t);
    const vis = (i: number) => frame.image![i * 4 + 3];
    const W = (i: number, k: number) => w[i * 4 + k];

    // ---- body measurements
    const ix = (i: number) => im[i * 4] * aspect;
    const iy = (i: number) => im[i * 4 + 1];
    const shoulderTilt = Math.atan2(iy(11) - iy(12), Math.max(0.02, Math.abs(ix(11) - ix(12))));
    const hipsSeen = vis(23) > 0.5 && vis(24) > 0.5;
    const torsoTilt = hipsSeen
      ? Math.atan2((ix(11) + ix(12)) / 2 - (ix(23) + ix(24)) / 2, Math.max(0.02, (iy(23) + iy(24)) / 2 - (iy(11) + iy(12)) / 2))
      : shoulderTilt;
    const dist = (a: number, c: number) => Math.hypot(W(a, 0) - W(c, 0), W(a, 1) - W(c, 1), W(a, 2) - W(c, 2));
    const armLen = Math.max(dist(11, 13) + dist(13, 15), dist(12, 14) + dist(14, 16));
    const kneeDrop: [number, number] = [W(25, 1) - W(23, 1), W(26, 1) - W(24, 1)];
    b.legsVisible = vis(25) > 0.5 && vis(26) > 0.5;

    const legLen = (iy(27) + iy(28) - iy(23) - iy(24)) / 2;
    const torsoLen = hipsSeen ? Math.hypot((ix(11) + ix(12) - ix(23) - ix(24)) / 2, (iy(11) + iy(12) - iy(23) - iy(24)) / 2) : 0;
    const tall = b.legsVisible ? Math.max(iy(25), iy(26)) - iy(0) : 0;
    // Which foot is higher, by foot and knee together: positive while the left one is up.
    const sway = (iy(28) - iy(27) + 0.7 * (iy(26) - iy(25))) / Math.max(0.05, legLen);
    this.calibrate(t, [shoulderTilt, torsoTilt, kneeDrop[0], kneeDrop[1], armLen, legLen, sway, torsoLen, tall], im);

    const s = this.sensitivity;

    // ---- arms
    const wristUp: [number, number] = [0, 0];
    const upVel: [number, number] = [0, 0];
    const drive: { ok: boolean; v: number; meter: number; level: boolean }[] = [];
    const nl = this.n.armLen;
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i];
      const side = SIDES[i];
      const out = i === 0 ? 1 : -1; // the player's left is +x in the unmirrored image
      const sh = L.sh[i], el = L.el[i], wr = L.wr[i];
      const ok = vis(wr) > 0.35 && vis(el) > 0.35;
      b.armSeen[side] = ok;
      const rx = W(wr, 0) - W(sh, 0), ry = W(wr, 1) - W(sh, 1), rz = W(wr, 2) - W(sh, 2);
      const ey = W(el, 1) - W(sh, 1);
      wristUp[i] = W(L.nose, 1) - W(wr, 1);
      if (ok) {
        b.hand[side] = [-rx / nl, -ry / nl, rz / nl];
        b.elbow[side] = [-(W(el, 0) - W(sh, 0)) / nl, -ey / nl, (W(el, 2) - W(sh, 2)) / nl];
      } else arm.hist = [];
      // Landmarks sometimes swap sides or teleport for a frame. Sit out until they settle.
      const last = arm.hist.at(-1);
      if (last) {
        const f = Math.max(1, (t - last.t) / 33);
        if (ry - last.y > 0.15 * f || ry - last.y < -0.2 * f || rx * out - last.x < -0.25 * f || rx * out < -0.2) arm.cooldownUntil = Math.max(arm.cooldownUntil, t + 170);
      }
      arm.hist.push({ t, x: rx * out, y: ry, z: rz, e: ey });
      while (arm.hist.length && t - arm.hist[0].t > 260) arm.hist.shift();
      // Velocity over ~65 ms: long enough to reject jitter, short enough to feel instant.
      let ref = arm.hist[0];
      for (const h of arm.hist) if (t - h.t >= 55) ref = h;
      const dt = (t - ref.t) / 1000;
      if (!ok || dt < 0.03) { drive.push({ ok: false, v: 0, meter: 0, level: false }); continue; }
      // A single camera barely sees depth, so a jab at the lens shows up mostly as the elbow
      // snapping up to shoulder height. Outward travel, elbow rise and depth are pooled.
      const seenMove = (h: ArmSample) => Math.max(0, rx * out - h.x) + 1.25 * Math.max(0, h.e - ey);
      const v = (seenMove(ref) + 0.6 * Math.max(0, ref.z - rz)) / dt;
      const travel = Math.max(...arm.hist.map(seenMove));
      upVel[i] = (ref.y - ry) / dt;
      arm.recent.push({ t, v });
      while (t - arm.recent[0].t > 110) arm.recent.shift();
      const peak = Math.max(...arm.recent.map((r) => r.v));
      // At full extension the forearm is level and the hand has stopped climbing: that
      // separates a punch from a wave, a scratch or a hand on its way up.
      const level = ey - ry < 0.082 && ry > -0.14 && ry < 0.2 && (ey < 0.14 || rx * out > 0.14) && rx * out > -0.03 && upVel[i] < 1.3;
      const need = NEED_PUNCH / s;
      const extended = Math.hypot(rx, ry, rz) / nl > 0.5;
      const cocked = ey > 0.13 || rx * out < 0.16;
      if (!arm.armed && cocked && v < need * 0.6) arm.armed = true;
      drive.push({
        ok: level && extended && peak > need && travel > 0.075 / s && arm.armed && t > arm.cooldownUntil,
        v: peak,
        level,
        meter: (peak / need) * (level && extended ? 1 : 0.5),
      });
    }
    this.meters.punchL = drive[0].meter;
    this.meters.punchR = drive[1].meter;

    // ---- roar: both wrists above the head
    const armsKnown = b.armSeen.left && b.armSeen.right;
    const up = Math.min(wristUp[0], wristUp[1]);
    this.meters.roar = armsKnown ? clamp(1 + (up - 0.08) / 0.5, 0, 1.4) : 0;
    const raised = armsKnown && up > 0.08 / s;
    if (raised) {
      if (this.roarSince < 0) this.roarSince = t;
      if (this.roarArmed && t - this.roarSince >= 60) {
        this.roarArmed = false;
        b.roaring = true;
        events.push({ type: 'roar', side: 'left', strength: 1, t });
      }
    } else {
      this.roarSince = -1;
      if (up < -0.12 || !armsKnown) { b.roaring = false; this.roarArmed = armsKnown ? true : this.roarArmed; }
    }

    // ---- punches, held back while both arms are on their way up
    const bothRising = upVel[0] > 0.7 && upVel[1] > 0.7;
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i];
      if (!drive[i].ok || bothRising || raised || b.roaring) { arm.okSince = -1; continue; }
      // It has to hold for about 30 ms, i.e. two frames of a 30 fps webcam; a one-frame landmark
      // jump does not. Below 20 fps there is no second frame to wait for.
      if (arm.okSince < 0) arm.okSince = t;
      if (t - arm.okSince < 28 && this.frameGap < 50) continue;
      // Both arms shooting out together is a stretch or a shrug unless one clearly leads.
      const other = drive[1 - i];
      if (other.v > drive[i].v * 1.15 || (other.level && other.v > drive[i].v * 0.7)) continue;
      arm.okSince = -1;
      arm.armed = false;
      arm.cooldownUntil = t + 380;
      this.lastPunch = t;
      events.push({ type: 'punch', side: SIDES[i], strength: clamp(drive[i].v / 3.2, 0.45, 1), t });
    }

    this.updateReach(t, bothRising || raised || b.roaring);

    // How far each foot is off the floor compared with the other one, 1 = a proper stomp lift.
    // Falls back to the knee alone when the feet are out of frame.
    const anklesSeen = vis(27) > 0.5 && vis(28) > 0.5;
    const lifts = [0, 1].map((i) => {
      const knee = 1 - kneeDrop[i] / this.n.kneeDrop[i];
      if (!anklesSeen) return knee * 1.6;
      const foot = (iy(L.an[1 - i]) - iy(L.an[i])) / this.n.legLen;
      return foot * 4 + clamp(foot * 10, 0, 1) * Math.max(0, knee) * 0.25;
    }) as [number, number];
    const swing = anklesSeen ? (sway - this.n.footTilt) * 4 : (lifts[0] - lifts[1]) * 0.7;
    this.updateLegs(t, lifts, b.legsVisible ? swing : 0, [vis(25) > 0.5 && vis(23) > 0.4, vis(26) > 0.5 && vis(24) > 0.4], events);
    // One step towards the camera and the kaiju walks until the player steps back. Torso and
    // head-to-knee height both have to grow, since raised arms can fool either one.
    const grown = this.n.torso > 0 && torsoLen > 0 ? torsoLen / this.n.torso : 1;
    // With the knees out of frame only the torso is left, so ask for a bigger step.
    const size = tall > 0 && this.n.tall > 0 ? Math.min(grown, tall / this.n.tall) : 1 + (grown - 1) * 0.6;
    const near = size > 1 + (this.closer ? 0.06 : 0.12) / s;
    if (near === this.closer) this.closerSince = -1;
    else if (this.closerSince < 0) this.closerSince = t;
    else if (t - this.closerSince > 160) { this.closer = near; this.closerSince = -1; }
    b.walking = this.marching || this.closer;
    this.updateLean(t, shoulderTilt - this.n.shoulderTilt, torsoTilt - this.n.torsoTilt, raised || b.roaring);

    if (this.calib !== 'done') return [];
    return events;
  }

  /** Straight, lifted arms. Slack once engaged, so the arm can sweep up and down without letting go. */
  private updateReach(t: number, busy: boolean) {
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i], side = SIDES[i], on = this.body.reach[side];
      const [hx, hy, hz] = this.body.hand[side], [ex, ey, ez] = this.body.elbow[side];
      const straight = Math.hypot(hx, hy, hz) / Math.max(0.3, Math.hypot(ex, ey, ez) + Math.hypot(hx - ex, hy - ey, hz - ez));
      const out = Math.hypot(hx, hz) > (on ? 0.38 : 0.5) && straight > (on ? 0.72 : 0.84)
        && ey > (Math.abs(hx) > 0.5 ? -0.35 : -0.2) - (on ? 0.1 : 0) && hy > (on ? -0.62 : -0.5) && hy < (on ? 0.9 : 0.8);
      // Pointing at the lens, the arm looks short and its depth is a guess, but wrist and elbow
      // both sit level with the shoulder, which a bent or hanging arm never does.
      const g = i === 0 ? -1 : 1, slack = on ? 0.1 : 0;
      const front = ey > -0.24 - slack && Math.abs(hy) < 0.32 + slack && Math.abs(hy - ey) < 0.22 + slack && hx * g > -0.02 - slack;
      const want = !busy && this.body.armSeen[side] && (out || front);
      if (want === on) { arm.reachSince = -1; continue; }
      if (arm.reachSince < 0) arm.reachSince = t;
      if (busy || t - arm.reachSince >= 130) { this.body.reach[side] = want; arm.reachSince = -1; }
    }
  }

  private updateLegs(t: number, lifts: [number, number], swing: number, ok: [boolean, boolean], events: ActionEvent[]) {
    const s = this.sensitivity;
    // Marching: the feet take turns. Small steps are enough, because a rhythm of alternating feet
    // is hard to make by accident.
    const th = clamp(0.12 / s, 0.07, 0.2);
    const now = swing > th ? 0 : swing < -th ? 1 : -1;
    const last = this.steps.at(-1);
    if (now >= 0) {
      if (last?.side === now && t - last.t < 1100) last.peak = Math.max(last.peak, Math.abs(swing));
      else { this.steps.push({ t, side: now, peak: Math.abs(swing) }); if (this.steps.length > 4) this.steps.shift(); }
    }
    let run = this.steps.length ? 1 : 0;
    for (let i = this.steps.length - 1; i > 0; i--) {
      const gap = this.steps[i].t - this.steps[i - 1].t;
      if (this.steps[i].side === this.steps[i - 1].side || gap < 150 || gap > 850) break;
      run++;
    }
    const newest = this.steps.at(-1);
    const bold = run >= 2 && this.steps.slice(-2).every((q) => q.peak > 0.28);
    if (newest && t - newest.t < 1100 && (run >= 3 || bold || this.marching)) this.marching = true;
    else this.marching = false;

    const need = clamp(0.55 / s, 0.3, 0.9);
    for (let i = 0; i < 2; i++) {
      const g = this.legs[i];
      const side = SIDES[i];
      if (!ok[i]) { g.lifted = false; g.peak = 0; g.prevT = 0; this.body.knee[side] *= 0.8; continue; }
      const lift = clamp(lifts[i], 0, 1.3);
      const dt = g.prevT ? (t - g.prevT) / 1000 : 0;
      if (dt > 0) g.vel += (1 - Math.exp(-dt / 0.03)) * ((lift - g.prev) / dt - g.vel);
      g.prev = lift; g.prevT = t;
      this.body.knee[side] = lift;
      const meter = lift / need;
      if (i === 0) this.meters.stompL = meter; else this.meters.stompR = meter;

      if (!g.lifted) {
        if (lift > 0.19) { g.lifted = true; g.peak = lift; g.liftStart = t; }
        continue;
      }
      g.peak = Math.max(g.peak, lift);
      // Fire on the way down, not at rest, so the kaiju's foot lands with the player's.
      if (lift < g.peak * 0.7 && g.peak >= need && g.vel < -1.6 / s && t > g.cooldownUntil && !this.marching) {
        events.push({ type: 'stomp', side, strength: clamp(g.peak, 0.5, 1), t });
        // One foot comes down at a time, so the other leg is quiet for a moment too.
        for (const o of this.legs) o.cooldownUntil = t + 380;
        g.peak = 0;
        g.lifted = false;
      }
      if (lift < 0.13) {
        g.lifted = false; g.peak = 0;
      }
    }
  }

  private updateLean(t: number, shoulder: number, torso: number, busy: boolean) {
    const b = this.body;
    // Punching drops one shoulder, so shoulders must agree with the torso to count as a lean.
    const agree = Math.sign(shoulder) === Math.sign(torso) ? 1 : 0.45;
    const lean = (shoulder * 0.6 + torso * 0.4) * agree;
    b.lean = busy ? b.lean * 0.9 : lean;
    const enter = 0.17 / this.sensitivity;
    this.meters.lean = b.lean / enter;
    if (t - this.lastPunch < 350) return;
    const cand: Side | null = b.lean > enter ? 'left' : b.lean < -enter ? 'right' : null;
    if (b.leanState) {
      const still = b.leanState === 'left' ? b.lean : -b.lean;
      if (still < enter * 0.6) b.leanState = null;
    }
    if (cand !== this.leanCand) { this.leanCand = cand; this.leanSince = t; }
    if (cand && t - this.leanSince > 110) b.leanState = cand;
  }

  private calibrate(t: number, v: number[], im: Float32Array) {
    if (this.calib === 'done') return;
    const y = (i: number) => im[i * 4 + 1];
    // Hands down and nothing moving: that is "neutral". Judged in the image, where jitter is lowest.
    const torso = Math.max(0.08, (y(23) + y(24) - y(11) - y(12)) / 2);
    const down = y(15) > y(11) + torso * 0.35 && y(16) > y(12) + torso * 0.35;
    if (down) this.relaxedAt = t;
    this.samples.push({ t, v: [...v, im[0], y(0)] });
    const recent = this.samples.filter((k) => t - k.t < 450);
    const spread = (k: number) => { const a = recent.map((r) => r.v[k]); return Math.max(...a) - Math.min(...a); };
    const still = recent.length < 3 || (spread(0) < 0.14 && spread(1) < 0.12 && spread(9) < torso * 0.3 && spread(10) < torso * 0.3);
    // Hands hidden against the body flicker, so brief glitches do not restart the count.
    if (t - this.relaxedAt > 350 || !still) { this.samples = []; this.calib = 'waiting'; this.calibProgress = 0; return; }
    this.calib = 'measuring';
    const dur = t - this.samples[0].t;
    this.calibProgress = clamp(dur / CALIB_MS, 0, 1);
    if (dur < CALIB_MS) return;
    const m = v.map((_, k) => median(this.samples.map((r) => r.v[k])));
    this.n = {
      shoulderTilt: clamp(m[0], -0.2, 0.2),
      torsoTilt: clamp(m[1], -0.2, 0.2),
      kneeDrop: [clamp(m[2], 0.28, 0.6), clamp(m[3], 0.28, 0.6)],
      armLen: clamp(m[4], 0.35, 0.75),
      legLen: clamp(m[5], 0.12, 0.8),
      footTilt: clamp(m[6], -0.12, 0.12),
      torso: m[7],
      tall: m[8],
    };
    this.calib = 'done';
    this.samples = [];
  }
}
