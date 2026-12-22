import type { ActionDetector, Side } from '../input/detector';

const BONES: [number, number][] = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [15, 19], [16, 20]];

export interface Highlight { arm: Side | 'both' | null; leg: Side | null; k: number }

/** Draws the mirrored webcam with the skeleton on top. Shared by the corner picture and the debug view. */
export function drawFeed(cv: HTMLCanvasElement, video: HTMLVideoElement, det: ActionDetector, skeleton: boolean, hl: Highlight, big = false) {
  const g = cv.getContext('2d')!;
  const W = cv.width, H = cv.height;
  g.save();
  g.translate(W, 0); g.scale(-1, 1);
  // cover-fit
  const vw = video.videoWidth || 16, vh = video.videoHeight || 9, s = big ? Math.min(W / vw, H / vh) : Math.max(W / vw, H / vh);
  const dw = vw * s, dh = vh * s, ox = (W - dw) / 2, oy = (H - dh) / 2;
  if (big) { g.fillStyle = '#07080d'; g.fillRect(0, 0, W, H); }
  g.drawImage(video, ox, oy, dw, dh);
  if (skeleton && det.smooth) {
    const p = det.smooth;
    bones(g, (i) => [ox + p[i * 4] * dw, oy + p[i * 4 + 1] * dh, p[i * 4 + 3]], hl, dh / 100, true);
  }
  g.restore();
}

function bones(g: CanvasRenderingContext2D, at: (i: number) => [number, number, number], hl: Highlight, u: number, head: boolean) {
  g.lineCap = 'round';
  const hot = (i: number) => {
    const left = i % 2 === 1;
    if (i >= 13 && i <= 22) return hl.arm === 'both' || (hl.arm === 'left' && left) || (hl.arm === 'right' && !left);
    if (i >= 25) return (hl.leg === 'left' && left) || (hl.leg === 'right' && !left);
    return false;
  };
  for (const pass of [0, 1]) for (const [a, b] of BONES) {
    const A = at(a), B = at(b);
    if (Math.min(A[2], B[2]) < 0.4) continue;
    const on = hl.k > 0 && hot(b);
    g.strokeStyle = pass ? (on ? '#fff3e6' : '#ff8a3c') : on ? '#ff5a1f' : '#1a0800cc';
    g.lineWidth = (pass ? 1.1 : 2.6) * u * (on ? 1.7 : 1);
    g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); g.stroke();
  }
  g.fillStyle = '#fff3e6';
  for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) { const A = at(i); if (A[2] < 0.4) continue; g.beginPath(); g.arc(A[0], A[1], u * (hl.k > 0 && hot(i) ? 2 : 1.15), 0, 7); g.fill(); }
  if (head) { const n = at(0), l = at(7), r = at(8); if (n[2] > 0.4) { g.strokeStyle = '#ff8a3c'; g.lineWidth = u * 0.9; g.beginPath(); g.arc((l[0] + r[0]) / 2, (l[1] + r[1]) / 2, Math.max(u * 4, Math.hypot(l[0] - r[0], l[1] - r[1]) * 0.8), 0, 7); g.stroke(); } }
}

export interface Puppet { punchL: number; punchR: number; stompL: number; stompR: number; roar: number; lean: number; walk: number; t: number }

/** With no camera, a stand-in figure performs whatever the keys ask for. */
export function drawPuppet(cv: HTMLCanvasElement, q: Puppet, hl: Highlight) {
  const g = cv.getContext('2d')!, W = cv.width, H = cv.height, u = H / 100;
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0d0f18'); bg.addColorStop(1, '#1b1016');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#ffffff10'; g.lineWidth = 1;
  for (let k = -9; k <= 9; k++) { g.beginPath(); g.moveTo(W / 2 + k * u * 9, H * 0.86); g.lineTo(W / 2 + k * u * 26, H); g.stroke(); }
  for (const y of [0.86, 0.9, 0.96]) { g.beginPath(); g.moveTo(0, H * y); g.lineTo(W, H * y); g.stroke(); }
  const P: [number, number, number][] = Array.from({ length: 33 }, () => [0, 0, 0]);
  const cx = W / 2, b = Math.sin(q.t * 2) * 0.5, L = q.lean * 0.42;
  const rot = (x: number, y: number): [number, number, number] => { const dy = 58 - y; return [cx + (x * Math.cos(L) - dy * Math.sin(L)) * u, (58 - (dy * Math.cos(L) + x * Math.sin(L)) ) * u, 1]; };
  const mix = (a: number[], c: number[], k: number) => a.map((v, i) => v + (c[i] - v) * k);
  // mirrored like the webcam: the player's left is on the left of the picture
  const arm = (s: number, punch: number, sh: number, el: number, wr: number, hand: number) => {
    let e = [13 * s, 45 + b], w = [9 * s, 33 + b];
    e = mix(e, [19 * s, 31], punch); w = mix(w, [34 * s, 29], punch);
    e = mix(e, [14 * s, 17], q.roar); w = mix(w, [17 * s, 3], q.roar);
    P[sh] = rot(9 * s, 31 + b * 0.5); P[el] = rot(e[0], e[1]); P[wr] = rot(w[0], w[1]); P[hand] = P[wr];
  };
  arm(-1, q.punchL, 11, 13, 15, 19); arm(1, q.punchR, 12, 14, 16, 20);
  const leg = (s: number, k: number, hip: number, kn: number, an: number, toe: number) => {
    P[hip] = [cx + 5.5 * s * u, 57 * u, 1]; P[kn] = [cx + (7 + k * 4) * s * u, (74 - k * 17) * u, 1]; P[an] = [cx + 7.5 * s * u, (90 - k * 21) * u, 1]; P[toe] = [cx + 9.5 * s * u, (91.5 - k * 20) * u, 1];
  };
  const wk = Math.sin(q.t * 7);
  leg(-1, Math.max(q.stompL, q.walk * Math.max(0, wk) * 0.6), 23, 25, 27, 31); leg(1, Math.max(q.stompR, q.walk * Math.max(0, -wk) * 0.6), 24, 26, 28, 32);
  bones(g, (i) => P[i], hl, u * 1.25, false);
  const hd = rot(0, 19 + b * 0.5);
  g.strokeStyle = '#ff8a3c'; g.lineWidth = u * 1.4; g.beginPath(); g.arc(hd[0], hd[1], u * 6, 0, 7); g.stroke();
}
