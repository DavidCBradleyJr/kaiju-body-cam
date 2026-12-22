/** Everything is synthesised; there are no sound files. Starts on the first input, as browsers require. */
export class Sound {
  private c: AudioContext | null = null;
  private master!: GainNode; private tone!: BiquadFilterNode; private wet!: GainNode; private noise!: AudioBuffer; private brown!: AudioBuffer;
  private lastImpact = 0;
  private micStream: MediaStream | null = null;
  private mic: { an: AnalyserNode; buf: Float32Array<ArrayBuffer>; floor: number; hold: number } | null = null;

  get started() { return !!this.c; }
  start() {
    if (this.c) { if (this.c.state === 'suspended') void this.c.resume(); return; }
    const c = (this.c = new AudioContext({ latencyHint: 'interactive' }));
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.18;
    this.master = c.createGain(); this.master.gain.value = 0.8;
    this.tone = c.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 20000;
    this.master.connect(this.tone).connect(comp).connect(c.destination);
    const len = c.sampleRate * 3;
    this.noise = c.createBuffer(1, len, c.sampleRate); this.brown = c.createBuffer(1, len, c.sampleRate);
    const n = this.noise.getChannelData(0), b = this.brown.getChannelData(0);
    let acc = 0;
    for (let i = 0; i < len; i++) { n[i] = Math.random() * 2 - 1; acc = (acc + 0.02 * n[i]) / 1.02; b[i] = acc * 3.5; }
    // street-canyon reverb
    const ir = c.createBuffer(2, c.sampleRate * 2.6, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.8) * (i < 900 ? i / 900 : 1); }
    const conv = c.createConvolver(); conv.buffer = ir;
    this.wet = c.createGain(); this.wet.gain.value = 0.5; this.wet.connect(conv).connect(this.master);
    this.ambience();
  }
  private src(buf: AudioBuffer, loop = false, rate = 1) { const s = this.c!.createBufferSource(); s.buffer = buf; s.loop = loop; s.playbackRate.value = rate; return s; }
  private filt(type: BiquadFilterType, f: number, q = 0.7) { const n = this.c!.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; }
  private env(at: number, attack: number, peak: number, decay: number) { const g = this.c!.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay); return g; }

  private ambience() {
    const c = this.c!, t = c.currentTime;
    for (const [type, f, g, pan] of [['highpass', 3800, 0.030, -0.5], ['bandpass', 1300, 0.045, 0.5], ['lowpass', 260, 0.10, 0]] as const) {
      const s = this.src(this.noise, true, 0.9 + Math.random() * 0.2), v = c.createGain(), p = c.createStereoPanner();
      v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g, t + 1.5); p.pan.value = pan;
      s.connect(this.filt(type, f)).connect(v).connect(p).connect(this.master); s.start(t, Math.random() * 2);
    }
    for (const [f0, depth, rate, pan, vol] of [[620, 210, 0.27, -0.7, 0.017], [760, 160, 1.7, 0.75, 0.009]] as const) {
      const o = c.createOscillator(), l = c.createOscillator(), lg = c.createGain(), v = c.createGain(), p = c.createStereoPanner(), sw = c.createOscillator(), sg = c.createGain();
      o.type = 'triangle'; o.frequency.value = f0; l.type = rate > 1 ? 'square' : 'sine'; l.frequency.value = rate; lg.gain.value = depth; l.connect(lg).connect(o.frequency);
      sw.frequency.value = 0.05; sg.gain.value = vol * 0.6; sw.connect(sg).connect(v.gain); v.gain.value = vol; p.pan.value = pan;
      const f = this.filt('lowpass', 1100); o.connect(f).connect(v).connect(p); p.connect(this.wet); p.connect(this.master);
      o.start(); l.start(); sw.start();
    }
  }
  private thump(at: number, f0: number, f1: number, dur: number, vol: number, pan = 0) {
    const c = this.c!, o = c.createOscillator(), g = this.env(at, 0.004, vol, dur), p = c.createStereoPanner();
    o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur * 0.7); p.pan.value = pan;
    o.connect(g).connect(p).connect(this.master); o.start(at); o.stop(at + dur + 0.1);
  }
  private burst(at: number, type: BiquadFilterType, f0: number, f1: number, dur: number, vol: number, pan = 0, wet = 0.5, buf = this.noise) {
    const c = this.c!, s = this.src(buf, true, 0.8 + Math.random() * 0.4), f = this.filt(type, f0), g = this.env(at, 0.004, vol, dur), p = c.createStereoPanner(), w = c.createGain();
    f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(f1, at + dur); p.pan.value = pan; w.gain.value = wet;
    s.connect(f).connect(g).connect(p).connect(this.master); p.connect(w).connect(this.wet);
    s.start(at, Math.random() * 2); s.stop(at + dur + 0.1);
  }
  swing(pan: number) { if (this.c) this.burst(this.c.currentTime, 'bandpass', 300, 1100, 0.16, 0.22, pan, 0.1); }
  punch(k: number, pan: number, solid: boolean) {
    if (!this.c) return; const t = this.c.currentTime;
    if (!solid) { this.burst(t, 'lowpass', 900, 120, 0.3, 0.3, pan); return; }
    this.thump(t, 135, 30, 0.6, 1.0 * k, pan * 0.4); this.burst(t, 'lowpass', 3200, 140, 0.5, 0.85 * k, pan);
    this.burst(t + 0.012, 'bandpass', 1900, 500, 0.24, 0.6 * k, pan, 0.7);
    for (let i = 0; i < 6; i++) this.burst(t + 0.04 + Math.random() * 0.5, 'highpass', 4200 + Math.random() * 3000, 3000, 0.07 + Math.random() * 0.1, 0.10, pan + (Math.random() - 0.5) * 0.5, 0.6);
  }
  scrape(pan: number) {
    if (!this.c) return; const t = this.c.currentTime;
    this.burst(t, 'lowpass', 1500, 160, 0.34, 0.42, pan, 0.4, this.brown); this.burst(t, 'bandpass', 1100 + Math.random() * 900, 420, 0.2, 0.2, pan, 0.5);
    this.thump(t, 96 + Math.random() * 30, 34, 0.3, 0.4, pan * 0.5);
  }
  stomp(k: number) { if (!this.c) return; const t = this.c.currentTime; this.thump(t, 88, 22, 1.0, 1.25 * k); this.thump(t, 190, 42, 0.18, 0.7 * k); this.burst(t, 'lowpass', 1400, 70, 0.95, 0.9 * k, 0, 0.8, this.brown); this.burst(t + 0.03, 'bandpass', 900, 260, 0.4, 0.35 * k, 0, 0.6); }
  step() { if (!this.c) return; const t = this.c.currentTime; this.thump(t, 72, 26, 0.5, 0.75); this.burst(t, 'lowpass', 500, 70, 0.4, 0.5, 0, 0.6, this.brown); }
  impact(k: number, pan: number) {
    if (!this.c) return; const t = this.c.currentTime; if (t - this.lastImpact < 0.045) return; this.lastImpact = t;
    this.burst(t, 'lowpass', 500 + Math.random() * 900, 90, 0.18 + Math.random() * 0.25, 0.16 + 0.2 * k, pan, 0.5, Math.random() < 0.5 ? this.brown : this.noise);
    if (Math.random() < 0.3) this.thump(t, 90 + Math.random() * 60, 34, 0.25, 0.25 * k, pan);
  }
  collapse(pan: number) {
    if (!this.c) return; const c = this.c, t = c.currentTime;
    const s = this.src(this.brown, true, 0.8), f = this.filt('lowpass', 160), g = c.createGain(), p = c.createStereoPanner(); p.pan.value = pan * 0.5;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9, t + 0.9); g.gain.setValueAtTime(0.9, t + 1.7); g.gain.exponentialRampToValueAtTime(0.0001, t + 4.6);
    f.frequency.linearRampToValueAtTime(950, t + 1.6); f.frequency.exponentialRampToValueAtTime(80, t + 4.4);
    s.connect(f).connect(g).connect(p); p.connect(this.master); p.connect(this.wet); s.start(t); s.stop(t + 4.8);
    // steel groaning before it lets go
    const o = c.createOscillator(), og = this.env(t, 0.25, 0.12, 1.5); o.type = 'sawtooth'; o.frequency.setValueAtTime(74, t); o.frequency.linearRampToValueAtTime(43, t + 1.6);
    o.connect(this.filt('bandpass', 420, 6)).connect(og).connect(this.wet); o.start(t); o.stop(t + 2);
  }
  roar() {
    if (!this.c) return; const c = this.c, t = c.currentTime, L = 2.0;
    const out = c.createGain(); out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.95, t + 0.09); out.gain.setValueAtTime(0.95, t + 1.1); out.gain.exponentialRampToValueAtTime(0.0001, t + L + 0.4);
    const sh = c.createWaveShaper(), curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = (i / 512 - 1) * 3.4; curve[i] = Math.tanh(x + 0.35 * Math.sin(x * 3)); } sh.curve = curve;
    const pitch = (p: AudioParam, m: number) => { p.setValueAtTime(58 * m, t); p.exponentialRampToValueAtTime(128 * m, t + 0.22); p.setValueAtTime(128 * m, t + 0.6); p.exponentialRampToValueAtTime(38 * m, t + L); };
    const flutter = c.createOscillator(), fg = c.createGain(); flutter.frequency.value = 27; fg.gain.value = 13; flutter.connect(fg); flutter.start(t); flutter.stop(t + L + 0.5);
    const mix = c.createGain(); mix.gain.value = 0.3;
    for (const [m, ty] of [[1, 'sawtooth'], [1.007, 'sawtooth'], [0.5, 'square'], [1.51, 'sawtooth'], [2.03, 'triangle']] as const) { const o = c.createOscillator(); o.type = ty; pitch(o.frequency, m); fg.connect(o.frequency); o.connect(mix); o.start(t); o.stop(t + L + 0.5); }
    const n = this.src(this.noise, true, 0.55), nf = this.filt('bandpass', 700, 0.8), ng = c.createGain(); ng.gain.value = 0.55; nf.frequency.exponentialRampToValueAtTime(1500, t + 0.3); nf.frequency.exponentialRampToValueAtTime(280, t + L);
    n.connect(nf).connect(ng).connect(mix); n.start(t); n.stop(t + L + 0.5);
    mix.connect(sh);
    for (const [f0, f1, q, g] of [[240, 170, 2.4, 1.2], [640, 420, 3.2, 0.9], [1450, 900, 4, 0.5], [90, 60, 1, 1.1]] as const) { const f = this.filt('bandpass', f0, q), v = c.createGain(); v.gain.value = g; f.frequency.linearRampToValueAtTime(f0 * 1.25, t + 0.4); f.frequency.linearRampToValueAtTime(f1, t + L); sh.connect(f).connect(v).connect(out); }
    out.connect(this.master); out.connect(this.wet);
  }
  /** Muffles everything while time is slowed. */
  slow(k: number) { if (this.c) this.tone.frequency.setTargetAtTime(20000 * Math.pow(0.045, k), this.c.currentTime, 0.07); }

  get micOn() { return !!this.mic; }
  async toggleMic(): Promise<boolean> {
    if (this.mic) { this.micStream?.getTracks().forEach((t) => t.stop()); this.mic = null; this.micStream = null; return false; }
    this.start();
    // Echo cancellation keeps the game's own roar from triggering the next one.
    this.micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } });
    const an = this.c!.createAnalyser(); an.fftSize = 1024;
    this.c!.createMediaStreamSource(this.micStream).connect(an);
    this.mic = { an, buf: new Float32Array(1024), floor: 0.01, hold: 0 };
    return true;
  }
  /** True once per shout: loud, well above the room, and held for a tenth of a second. */
  shout(dt: number, roaring: boolean): boolean {
    const m = this.mic; if (!m) return false;
    m.an.getFloatTimeDomainData(m.buf);
    let s = 0; for (const v of m.buf) s += v * v; const rms = Math.sqrt(s / m.buf.length);
    if (roaring) { m.hold = -0.4; return false; }
    const loud = rms > Math.max(0.09, m.floor * 5);
    if (!loud) m.floor += (rms - m.floor) * Math.min(1, dt * 0.8);
    m.hold = loud ? m.hold + dt : Math.min(0, m.hold + dt);
    if (m.hold > 0.1) { m.hold = -1.5; return true; }
    return false;
  }
}
