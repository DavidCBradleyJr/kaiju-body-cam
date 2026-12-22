import './mediapipeQuiet';
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

export interface PoseFrame {
  /** Capture time in ms, on the performance.now() timeline. */
  t: number;
  /** 33 × (x, y, z, visibility) in normalized image space. Null when nobody is in view. */
  image: Float32Array | null;
  /** 33 × (x, y, z, visibility) in metres, hip-centred. x right, y down, z away from camera. */
  world: Float32Array | null;
  inferMs: number;
}

export type Delegate = 'GPU' | 'CPU';

export async function createLandmarker(base: string, inWorker = true, forceCpu = false): Promise<{ landmarker: PoseLandmarker; delegate: Delegate }> {
  // In a module worker MediaPipe falls back from importScripts() to import(), which needs the ES build.
  const fileset = await FilesetResolver.forVisionTasks(base + 'mediapipe', inWorker);
  const make = (delegate: Delegate) =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: base + 'mediapipe/pose_landmarker_full.task', delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  if (forceCpu) return { landmarker: await make('CPU'), delegate: 'CPU' };
  try {
    return { landmarker: await make('GPU'), delegate: 'GPU' };
  } catch {
    return { landmarker: await make('CPU'), delegate: 'CPU' };
  }
}

interface Pt { x: number; y: number; z: number; visibility: number }
function pack(pts: Pt[] | undefined): Float32Array | null {
  if (!pts || pts.length < 33) return null;
  const out = new Float32Array(33 * 4);
  for (let i = 0; i < 33; i++) {
    const p = pts[i];
    out[i * 4] = p.x;
    out[i * 4 + 1] = p.y;
    out[i * 4 + 2] = p.z;
    out[i * 4 + 3] = p.visibility ?? 1;
  }
  return out;
}

export function detect(landmarker: PoseLandmarker, img: TexImageSource, t: number): PoseFrame {
  const t0 = performance.now();
  const r = landmarker.detectForVideo(img as ImageBitmap, t);
  return { t, image: pack(r.landmarks[0] as Pt[]), world: pack(r.worldLandmarks[0] as Pt[]), inferMs: performance.now() - t0 };
}
