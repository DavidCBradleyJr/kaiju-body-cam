import './mediapipeQuiet';
import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import { createLandmarker, detect } from './poseCore';

let landmarker: PoseLandmarker | null = null;

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      const r = await createLandmarker(m.base, true, m.cpu);
      landmarker = r.landmarker;
      self.postMessage({ type: 'ready', delegate: r.delegate });
    } catch (err) {
      self.postMessage({ type: 'error', message: String(err) });
    }
  } else if (m.type === 'frame' && landmarker) {
    const bmp = m.bitmap as ImageBitmap;
    try {
      self.postMessage({ type: 'pose', frame: detect(landmarker, bmp, m.t) });
    } catch (err) {
      self.postMessage({ type: 'dropped', message: String(err) });
    } finally {
      bmp.close();
    }
  }
};
