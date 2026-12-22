/** One Euro filter: heavy smoothing when still, almost none when moving fast. */
export class OneEuro {
  private x = NaN;
  private dx = 0;
  constructor(private minCutoff: number, private beta: number, private dCutoff = 1.5) {}
  reset() { this.x = NaN; this.dx = 0; }
  next(v: number, dt: number): number {
    if (!Number.isFinite(this.x)) { this.x = v; return v; }
    const a = (fc: number) => { const r = 2 * Math.PI * fc * dt; return r / (r + 1); };
    this.dx += a(this.dCutoff) * ((v - this.x) / dt - this.dx);
    this.x += a(this.minCutoff + this.beta * Math.abs(this.dx)) * (v - this.x);
    return this.x;
  }
}

export class LandmarkFilter {
  private f: OneEuro[] = [];
  private last = -1;
  constructor(minCutoff: number, beta: number) {
    for (let i = 0; i < 33 * 3; i++) this.f.push(new OneEuro(minCutoff, beta));
  }
  reset() { this.last = -1; for (const f of this.f) f.reset(); }
  apply(src: Float32Array, t: number): Float32Array {
    const dt = this.last < 0 ? 1 / 30 : Math.min(0.2, Math.max(0.004, (t - this.last) / 1000));
    this.last = t;
    const out = new Float32Array(src);
    for (let i = 0; i < 33; i++) for (let k = 0; k < 3; k++) out[i * 4 + k] = this.f[i * 3 + k].next(src[i * 4 + k], dt);
    return out;
  }
}
