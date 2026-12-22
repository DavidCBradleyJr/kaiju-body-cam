import type { Meters } from '../input/detector';

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const METERS: [keyof Meters, string][] = [['punchL', 'Left punch'], ['punchR', 'Right punch'], ['stompL', 'Left stomp'], ['stompR', 'Right stomp'], ['lean', 'Lean'], ['roar', 'Roar']];

export const KEYS: [string, string][] = [
  ['J / K', 'Left / right punch'], ['Space', 'Stomp'], ['A / D', 'Lean'], ['R', 'Roar'], ['Q / E', 'Hold left / right arm out'], ['W', 'Walk'], ['T', 'New city'], ['X', 'Slow motion'],
  ['V', 'Attract shot'], ['C', 'Cinematic camera'], ['H', 'Hide HUD'], ['P', 'Skeleton on picture'], ['I', 'Hide picture'], ['G', 'Control check'], ['N', 'Recalibrate'],
  ['[ / ]', 'Sensitivity'], ['M', 'Shout to roar'], ['F', 'Full screen'], ['?', 'This list'],
];

function yen(v: number) {
  if (v >= 1e12) return `¥${(v / 1e12).toFixed(2)}T`;
  if (v >= 1e9) return `¥${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `¥${Math.round(v / 1e6)}M`;
  return `¥${Math.round(v)}`;
}

export class Hud {
  readonly pip = $<HTMLElement>('#pip');
  readonly pipCanvas = $<HTMLCanvasElement>('#pip canvas');
  readonly debug = $('#debug');
  readonly debugCanvas = $<HTMLCanvasElement>('#debug canvas');
  readonly start = $('#start');
  readonly sens = $<HTMLInputElement>('#sens');
  private cap = $('#pip figcaption');
  private money = $('#money'); private towers = $('#towers'); private combo = $('#combo'); private comboN = $('#combo b'); private bar = $('#combo span i');
  private toastEl = $('#toast'); private flashEl = $('#flash'); private clock = $('#clock');
  private calib = $('#calib'); private ring = document.querySelector('#ring') as SVGCircleElement;
  private meters = METERS.map(([k, name]) => { const s = document.createElement('span'), d = document.createElement('div'), i = document.createElement('i'); s.textContent = name; d.append(i); $('#meters').append(s, d); return { k, d, i }; });
  private shown = 0; private target = 0; private actT = 0; private toastT = 0; private flashK = 0; private last = '';
  private t0 = performance.now();

  constructor() {
    this.pipCanvas.width = 768; this.pipCanvas.height = 432;
    const dl = document.createElement('dl');
    for (const [k, v] of KEYS) { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; dl.append(a, b); }
    $('#help').append(dl);
  }
  toggleHelp() { $('#help').hidden = !$('#help').hidden; }
  action(label: string, log = true) {
    this.cap.textContent = label;
    this.pip.classList.add('act');
    this.actT = 0.75;
    if (log) { const li = document.createElement('li'); li.textContent = label; const l = $('#log'); l.prepend(li); while (l.children.length > 9) l.lastChild!.remove(); }
  }
  toast(s: string, secs = 1.8) { this.toastEl.textContent = s; this.toastEl.classList.add('on'); this.toastT = secs; }
  flash(k: number) { this.flashK = Math.max(this.flashK, k); }
  score(v: number, towers: number) {
    if (v > this.target) this.money.animate([{ transform: 'scale(1.12)' }, { transform: 'none' }], { duration: 220 });
    this.target = v; if (v === 0) this.shown = 0;
    this.towers.textContent = towers ? `${towers} tower${towers > 1 ? 's' : ''} down` : '';
  }
  setCombo(n: number, left: number, bump: boolean) {
    this.combo.classList.toggle('on', n > 1);
    if (n > 1) this.comboN.textContent = `×${n}`;
    if (bump && n > 1) this.comboN.animate([{ transform: 'scale(1.6)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1)' });
    this.bar.style.transform = `scaleX(${left})`;
  }
  calibration(show: boolean, title = '', note = '', k = 0) {
    this.calib.hidden = !show;
    if (!show) return;
    this.calib.querySelector('h2')!.textContent = title; this.calib.querySelector('p')!.textContent = note;
    this.ring.style.strokeDashoffset = String(100 - k * 100);
  }
  debugMeters(m: Meters) {
    for (const { k, d, i } of this.meters) { const v = Math.abs(m[k]); i.style.transform = `scaleX(${Math.min(1, v / 1.5)})`; d.classList.toggle('hit', v >= 1); }
  }
  stats(s: string) { $('#stats').textContent = s; }
  note(s: string, bad: boolean) { const n = $('#start-note'); n.textContent = s; n.classList.toggle('bad', bad); }
  resetClock() { this.t0 = performance.now(); }
  update(dt: number) {
    this.shown += (this.target - this.shown) * (1 - Math.exp(-dt * 9));
    const s = yen(this.target - this.shown < 1e6 ? this.target : this.shown);
    if (s !== this.last) { this.money.textContent = s; this.last = s; }
    if (this.actT > 0 && (this.actT -= dt) <= 0) this.pip.classList.remove('act');
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) this.toastEl.classList.remove('on');
    if (this.flashK > 0) { this.flashK = Math.max(0, this.flashK - dt * 3.4); this.flashEl.style.opacity = String(this.flashK * 0.85); }
    const e = Math.floor((performance.now() - this.t0) / 1000), c = `${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`;
    if (this.clock.textContent !== c) this.clock.textContent = c;
  }
}
