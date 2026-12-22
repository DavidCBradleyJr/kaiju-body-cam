import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Delegate, PoseFrame } from './poseCore';

export type CamStatus = 'off' | 'asking' | 'loading' | 'on' | 'error';

/** Webcam capture plus pose inference in a worker, so detection never steals time from rendering. */
export class CameraInput {
  readonly video = document.createElement('video');
  status: CamStatus = 'off';
  error = '';
  delegate: Delegate | '' = '';
  where: 'worker' | 'main thread' = 'worker';
  inferMs = 0;
  poseFps = 0;
  /** Capture-to-result delay in ms. */
  latency = 0;
  onPose: (f: PoseFrame) => void = () => {};
  private worker: Worker | null = null;
  private local: { lm: PoseLandmarker; detect: typeof import('./poseCore').detect } | null = null;
  private busy = false;
  private lastT = 0;
  private times: number[] = [];

  constructor() { this.video.muted = true; this.video.playsInline = true; }
  get aspect() { return this.video.videoWidth / this.video.videoHeight || 16 / 9; }

  async start() {
    if (this.status === 'on' || this.status === 'asking' || this.status === 'loading') return;
    this.error = '';
    this.status = 'asking';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 }, facingMode: 'user' }, audio: false });
      stream.getVideoTracks()[0].addEventListener('ended', () => { this.status = 'error'; this.error = 'The webcam was disconnected.'; });
      this.video.srcObject = stream;
      await this.video.play();
      this.status = 'loading';
      await this.initModel();
      this.status = 'on';
      this.loop();
    } catch (e) {
      this.status = 'error';
      const n = (e as DOMException).name;
      this.error = n === 'NotAllowedError' ? 'Camera access is blocked. Allow it from the address bar, then try again.'
        : n === 'NotFoundError' ? 'No webcam found. Plug one in, or play with the keyboard.'
        : n === 'NotReadableError' ? 'Another app is using the webcam. Close it, then try again.' : `The camera could not start: ${e}`;
    }
  }

  private async initModel() {
    if (this.worker || this.local) return;
    const cpu = new URLSearchParams(location.search).has('cpu'); // escape hatch for broken GPU drivers
    const base = new URL(import.meta.env.BASE_URL, location.href).href;
    try {
      const w = new Worker(new URL('./pose.worker.ts', import.meta.url), { type: 'module' });
      await new Promise<void>((ok, no) => {
        w.onerror = (e) => no(new Error(e.message));
        w.onmessage = (e) => { if (e.data.type === 'ready') { this.delegate = e.data.delegate; ok(); } else if (e.data.type === 'error') no(new Error(e.data.message)); };
        w.postMessage({ type: 'init', base, cpu });
      });
      w.onmessage = (e) => { this.busy = false; if (e.data.type === 'pose') this.deliver(e.data.frame); };
      this.worker = w;
    } catch (e) {
      console.info('Pose worker unavailable, running on the main thread.', e);
      const core = await import('./poseCore');
      const r = await core.createLandmarker(base, false, cpu);
      this.local = { lm: r.landmarker, detect: core.detect };
      this.delegate = r.delegate;
      this.where = 'main thread';
    }
  }

  private deliver(f: PoseFrame) {
    const now = performance.now();
    this.inferMs += (f.inferMs - this.inferMs) * 0.1;
    this.latency += (now - f.t - this.latency) * 0.1;
    this.times.push(now);
    while (now - this.times[0] > 1000) this.times.shift();
    this.poseFps = this.times.length;
    this.onPose(f);
  }

  private loop() {
    this.video.requestVideoFrameCallback((now, meta) => {
      this.loop();
      if (this.busy) return; // always work on the newest frame rather than queueing old ones
      const t = Math.max(this.lastT + 1, meta.captureTime ?? now);
      if (this.worker) {
        this.busy = true;
        const h = Math.min(480, this.video.videoHeight);
        createImageBitmap(this.video, { resizeHeight: h, resizeWidth: Math.round(h * this.aspect), resizeQuality: 'low' })
          .then((bitmap) => { this.lastT = t; this.worker!.postMessage({ type: 'frame', bitmap, t }, [bitmap]); })
          .catch(() => { this.busy = false; });
      } else if (this.local) { this.lastT = t; this.deliver(this.local.detect(this.local.lm, this.video, t)); }
    });
  }
}
