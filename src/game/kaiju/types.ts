import type { Object3D, Vector3 } from 'three';
import type { Side } from '../../input/detector';

/** Everything a rig needs to pose itself this frame. */
export interface RigInput {
  dt: number;
  time: number;
  /** 0 = scripted idle, 1 = arms and legs follow the player. */
  live: number;
  hand: Record<Side, [number, number, number]>;
  elbow: Record<Side, [number, number, number]>;
  knee: Record<Side, number>;
  /** 0 to 1: how far the arm is stretched out into the buildings, and where it points. */
  reach: Record<Side, number>;
  reachDir: Record<Side, [number, number, number]>;
  /** Positive leans to the monster's left. */
  lean: number;
  punch: Record<Side, { t: number; target: Vector3; strength: number } | null>;
  stomp: { t: number; side: Side; raise: number } | null;
  /** Seconds into the roar, or -1. */
  roar: number;
  walking: boolean;
  /** Gait phase in cycles; a foot lands at every half. */
  gait: number;
}

export interface Rig {
  readonly object: Object3D;
  /** Seconds from trigger to contact. */
  readonly punchTime: number;
  readonly stompTime: number;
  update(i: RigInput): void;
  fist(side: Side, out: Vector3): Vector3;
  foot(side: Side, out: Vector3): Vector3;
  mouth(out: Vector3, dir: Vector3): Vector3;
  reset(): void;
}
