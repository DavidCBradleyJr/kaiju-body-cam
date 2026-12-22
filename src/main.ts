import { Color, NoToneMapping, LinearSRGBColorSpace, Scene, Timer, Vector3, WebGLRenderer } from 'three';
import { U } from './shaders/common';
import { CameraInput } from './input/camera';
import { ActionDetector, type ActionEvent, type Side } from './input/detector';
import { CameraRig } from './game/cameraRig';
import { City, CITY_END, FACADE_X } from './game/city';
import { Cars, SkyTraffic, makeGround, makeRain, makeSky } from './game/environment';
import { Fx } from './game/fx';
import { Hud } from './game/hud';
import { Kaiju } from './game/kaiju';
import { drawFeed, drawPuppet, type Highlight, type Puppet } from './game/pip';
import { Post } from './game/post';
import { makeSignAtlas } from './game/signs';
import { Sound } from './game/audio';

const params = new URLSearchParams(location.search);
const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const hud = new Hud();
const sound = new Sound();
const input = new CameraInput();
const det = new ActionDetector();

// ---------------------------------------------------------------- renderer
const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
renderer.toneMapping = NoToneMapping; // tone mapping and encoding happen in the final pass
renderer.outputColorSpace = LinearSRGBColorSpace;
renderer.setClearColor(new Color(0x020308));
const scene = new Scene();
const rig = new CameraRig();
const post = new Post(renderer, scene, rig.cam, 2, 2);

const fixedScale = Number(params.get('scale')) || 0;
let quality = 1;
let ground: ReturnType<typeof makeGround>;
/** Native resolution up to about 1440p; 4K panels render at that and upscale. */
function pixelRatio() {
  if (fixedScale) return fixedScale;
  const px = innerWidth * innerHeight * devicePixelRatio ** 2;
  return devicePixelRatio * Math.min(1, Math.sqrt(3.9e6 / px)) * quality;
}
function resize() {
  const r = pixelRatio(), w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(r);
  renderer.setSize(w, h, false);
  post.resize(w, h, r);
  rig.cam.aspect = w / h;
  rig.cam.updateProjectionMatrix();
  ground?.getRenderTarget().setSize(Math.round(w * r * 0.6), Math.round(h * r * 0.6));
  const dbg = hud.debugCanvas.getBoundingClientRect();
  if (dbg.width) { hud.debugCanvas.width = dbg.width * devicePixelRatio; hud.debugCanvas.height = dbg.height * devicePixelRatio; }
}

// ---------------------------------------------------------------- world
const fx = new Fx();
const pan = (x: number) => Math.max(-0.8, Math.min(0.8, x / 40));
const city = new City(makeSignAtlas(renderer.capabilities.getMaxAnisotropy()), {
  impact(p, e, shatter) { fx.impact(p, e, shatter); sound.impact(Math.min(1, e / 40), pan(p.x)); if (e > 26) rig.shake(shatter ? 0.03 : 0.012); },
  collapse(p) { fx.collapse(p); sound.collapse(pan(p.x)); rig.shake(0.3); towersFalling = 2.2; },
  toppleDust(p) { fx.toppleDust(p); },
});
const cars = new Cars();
const sky = new SkyTraffic();
ground = makeGround(640, 360);
scene.add(makeSky(), city.mesh, ground, cars.mesh, sky.group, fx.group, makeRain());

let towersFalling = 0;
let hitstop = 0, slowT = 0, slowK = 0, flashK = 0, nextBolt = 7;
let money = 0, combo = 0, comboT = 0;
const COMBO_TIME = 3.2;
const lastDir = new Vector3(0, 0, -1);
let lastScrape = -9;
const _v = new Vector3();

function screenHit(p: Vector3, k: number) { _v.copy(p).project(rig.cam); post.hit(_v.x * 0.5 + 0.5, _v.y * 0.5 + 0.5, k); }
function scored(chunks: number) {
  if (chunks <= 0) return;
  combo++; comboT = COMBO_TIME;
  hud.setCombo(combo, 1, true);
}

const kaiju = new Kaiju(city, {
  swing(side) { sound.swing(side === 'left' ? -0.4 : 0.4); },
  punchHit(side, at, dir, strength, solid) {
    sound.punch(0.65 + strength * 0.35, side === 'left' ? -0.35 : 0.35, solid);
    if (!solid) { rig.shake(0.12); kaiju.walkTo ??= city.nextCrossing(kaiju.pos.z); return; }
    lastDir.copy(dir);
    const n = city.hitSphere(at, 10.5 + strength * 2.5, dir, 34 + strength * 16);
    fx.punch(at, dir, 0.75 + strength * 0.35);
    rig.shake(0.5 + strength * 0.15);
    screenHit(at, 0.55 + strength * 0.35);
    hitstop = 0.055;
    scored(n);
  },
  stomp(at, strength) {
    sound.stomp(0.7 + strength * 0.3);
    fx.stomp(at, 0.8 + strength * 0.3);
    lastDir.set(0, 0, -1);
    let n = cars.blast(at, 50, 0.7 + strength * 0.5);
    // the shock runs along the street and takes bites out of the ground floors
    for (const s of [-1, 1]) for (const o of [-22, -8]) n += city.hitSphere(_v.set(s * (FACADE_X + 2), 5, at.z + o).clone(), 9.5, new Vector3(-s * 0.35, 0.5, -0.2), 26, 0.34 + strength * 0.16);
    rig.shake(0.72 + strength * 0.2);
    screenHit(at, 0.6 + strength * 0.3);
    hitstop = 0.05;
    scored(n);
  },
  step(at) { fx.footfall(at); sound.step(); rig.shake(0.2); cars.blast(at, 13, 0.35);
    // shoulders and tail wreck whatever it squeezes past
    for (const s of [-1, 1]) city.hitSphere(new Vector3(s * (FACADE_X + 1), 8 + Math.random() * 34, at.z + 6), 9, new Vector3(-s * 0.2, 0, 0.3), 16, 0.45);
  },
  scrape(side, at, dir, first) {
    // The arm goes in through the side wall. Tear back towards the camera too, so the wound shows.
    const wall = city.nearWall(at.x, at.z), back = Math.min(wall - at.z, 24);
    const burst = at.clone(); burst.z += first ? back : back * Math.random();
    let n = city.hitSphere(at, first ? 9.5 : 7.5, dir, 26, first ? 1 : 0.7);
    if (back > 3) n += city.hitSphere(burst, first ? 10.5 : 8, new Vector3(dir.x * 0.4, 0.15, 0.7), 24, first ? 1 : 0.7);
    if (!n) return;
    lastDir.copy(dir);
    const face = at.clone(); face.x = Math.sign(at.x) * (FACADE_X + 0.5); face.z = burst.z;
    if (first) { fx.punch(face, dir, 0.7); sound.punch(0.7, side === 'left' ? -0.35 : 0.35, true); rig.shake(0.4); lastScrape = simT; screenHit(face, 0.4); scored(n); return; }
    fx.scrape(face, dir);
    sound.scrape(side === 'left' ? -0.35 : 0.35);
    rig.shake(0.1);
    if (simT - lastScrape > 0.7) { lastScrape = simT; screenHit(face, 0.25); scored(n); } else comboT = COMBO_TIME;
  },
  roarStart() {
    sound.roar();
    rig.shake(0.42);
    const d = new Vector3(), m = kaiju.rig.mouth(new Vector3(), d);
    setRoar = { t: 0.16, m, d };
  },
  roarBreath(at, dir) { fx.breath(at, dir); rig.shake(0.016); },
});
let setRoar: { t: number; m: Vector3; d: Vector3 } | null = null;

function newCity(quiet = false) {
  city.reset(); fx.reset(); kaiju.reset(); cars.reset(0);
  money = 0; combo = 0; hud.score(0, 0); hud.setCombo(0, 0, false);
  slowT = 0; rig.cut(0);
  if (!quiet) hud.flash(0.7);
}

// ---------------------------------------------------------------- actions, whatever their source
const hl: Highlight = { arm: null, leg: null, k: 0 };
const puppet: Puppet = { punchL: 0, punchR: 0, stompL: 0, stompR: 0, roar: 0, lean: 0, walk: 0, t: 0 };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function doPunch(side: Side, k = 1) { kaiju.punch(side, k); hl.arm = side; hl.leg = null; hl.k = 1; puppet[side === 'left' ? 'punchL' : 'punchR'] = 1; hud.action(`${cap(side)} punch`); }
function doStomp(side: Side, k = 1, primed = false) { kaiju.stomp(side, k, primed); hl.leg = side; hl.arm = null; hl.k = 1; puppet[side === 'left' ? 'stompL' : 'stompR'] = 1; hud.action('Stomp'); }
function doRoar() { kaiju.roar(); hl.arm = 'both'; hl.leg = null; hl.k = 1; puppet.roar = 1; hud.action('Roar'); }

function armOut(side: Side) { hud.action(`${cap(side)} arm smash`); }

let playing = false;
let walkShown = false;
let calibrated = false;
let leanShown: Side | null = null;
const reachShown = { left: false, right: false };
let lastPunchAt = -1e9;
input.onPose = (f) => {
  const events: ActionEvent[] = det.feed(f, input.aspect);
  if (det.calib === 'done' && !calibrated) { calibrated = true; hud.action('Ready', false); hud.resetClock(); hud.toast('Hold an arm out to smash   Step closer to walk', 5); }
  if (det.calib !== 'done') calibrated = false;
  if (attract) return;
  for (const e of events) {
    if (e.type === 'punch') { doPunch(e.side, e.strength); lastPunchAt = f.t; }
    else if (e.type === 'stomp') doStomp(e.side, e.strength, true);
    else doRoar();
  }
  const l = det.body.leanState;
  if (calibrated) for (const s of ['left', 'right'] as Side[]) {
    // A punch passes through the same pose, so give it a moment before naming a held arm.
    const on = det.body.reach[s] && (reachShown[s] || f.t - lastPunchAt > 450);
    if (on && !reachShown[s]) armOut(s);
    if (on) { hl.arm = det.body.reach[s === 'left' ? 'right' : 'left'] ? 'both' : s; hl.leg = null; hl.k = 1; }
    reachShown[s] = on;
  }
  if (calibrated && det.body.walking !== walkShown) { walkShown = det.body.walking; if (walkShown) hud.action('Walk'); }
  if (calibrated && l !== leanShown) { leanShown = l; if (l) hud.action(`Lean ${l}`); }
};

function begin() { playing = true; hud.start.hidden = true; }
async function useCamera() {
  sound.start();
  hud.note('Allow the camera when the browser asks.', false);
  await input.start();
  if (input.status === 'error') { hud.start.hidden = false; hud.note(input.error, true); return; }
  begin();
}
document.querySelector('#go-cam')!.addEventListener('click', () => void useCamera());
document.querySelector('#go-keys')!.addEventListener('click', () => { sound.start(); begin(); hud.toast('J K punch   Q E arm out   W walk   Space stomp   A D lean   R roar   ? all keys', 5); (document.activeElement as HTMLElement)?.blur(); });
document.querySelector('#recal')!.addEventListener('click', () => det.recalibrate());
function setSens(v: number) {
  det.sensitivity = Math.min(2, Math.max(0.5, Math.round(v * 20) / 20));
  hud.sens.value = String(det.sensitivity);
  document.querySelector('#debug output')!.textContent = `${Math.round(det.sensitivity * 100)}%`;
  try { localStorage.setItem('kaiju-sens', String(det.sensitivity)); } catch { /* private mode */ }
}
let savedSens = 1;
try { savedSens = Number(localStorage.getItem('kaiju-sens')) || 1; } catch { /* private mode */ }
setSens(savedSens);
hud.sens.addEventListener('input', () => setSens(Number(hud.sens.value)));

// ---------------------------------------------------------------- keyboard
let skeleton = true, nextFoot: Side = 'right', slowOn = false;
const held = new Set<string>();
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target as HTMLElement;
  if (t.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return;
  if (t.tagName === 'INPUT' && e.code.startsWith('Arrow')) return;
  sound.start();
  const k = e.code;
  if (['KeyJ', 'KeyK', 'Space', 'KeyA', 'KeyD', 'KeyR', 'KeyW', 'KeyQ', 'KeyE'].includes(k)) {
    e.preventDefault();
    if (attract) stopAttract();
    if (!playing) begin();
  }
  if (!held.has(k) || !e.repeat) {
    if (!e.repeat) switch (k) {
      case 'KeyJ': doPunch('left'); break;
      case 'KeyK': doPunch('right'); break;
      case 'Space': doStomp(nextFoot); nextFoot = nextFoot === 'left' ? 'right' : 'left'; break;
      case 'KeyA': hud.action('Lean left'); break;
      case 'KeyD': hud.action('Lean right'); break;
      case 'KeyR': doRoar(); break;
      case 'KeyQ': armOut('left'); break;
      case 'KeyE': armOut('right'); break;
      case 'KeyT': newCity(); break;
      case 'KeyX': slowOn = !slowOn; slowT = slowOn ? 3.2 : 0; break;
      case 'KeyV': if (attract) stopAttract(); else startAttract(); break;
      case 'KeyC': rig.setCinematic(!rig.cinematic); break;
      case 'KeyH': document.body.classList.toggle('nohud'); break;
      case 'KeyP': skeleton = !skeleton; break;
      case 'KeyI': hud.pip.hidden = !hud.pip.hidden; break;
      case 'KeyG': hud.debug.hidden = !hud.debug.hidden; resize(); break;
      case 'KeyN': det.recalibrate(); break;
      case 'BracketLeft': case 'BracketRight': setSens(det.sensitivity + (k === 'BracketLeft' ? -0.1 : 0.1)); hud.toast(`Sensitivity ${Math.round(det.sensitivity * 100)}%`); break;
      case 'KeyM': void sound.toggleMic().then((on) => hud.toast(on ? 'Shout to roar: on' : 'Shout to roar: off'), () => hud.toast('Microphone access is blocked')); break;
      case 'KeyF': if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen().catch(() => {}); break;
      case 'Slash': hud.toggleHelp(); break;
    }
  }
  held.add(k);
});
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());
addEventListener('pointerdown', () => sound.start());

// ---------------------------------------------------------------- attract shot
type Beat = [number, () => void];
let attract: { t: number; i: number; beats: Beat[]; end: number } | null = null;
let attractLean = 0;
function startAttract() {
  newCity(true);
  hud.start.hidden = true;
  rig.setCinematic(false);
  post.barsTarget = 1;
  attractLean = 0;
  attract = {
    t: 0, i: 0, end: 15.5,
    beats: [
      [0.7, () => doPunch('right')], [1.35, () => doPunch('left')], [1.8, () => doPunch('right')],
      [3.0, () => { rig.setCinematic(true); rig.cut(1); }], [3.3, () => doStomp('left')], [4.3, () => doPunch('left')], [4.75, () => doPunch('left')],
      [5.9, () => rig.cut(0)], [6.1, () => doRoar()],
      [8.4, () => rig.cut(4)], [8.5, () => { attractLean = -1; hud.action('Lean right'); }], [9.1, () => doPunch('right')], [9.55, () => { attractLean = 0; doPunch('right'); }], [10, () => { slowT = 2.0; }],
      [11.6, () => { rig.setCinematic(false); rig.cut(0); }], [11.8, () => doStomp('right')], [12.7, () => doPunch('left')], [13.2, () => doPunch('right')], [14.1, () => doRoar()],
    ],
  };
}
function stopAttract() { attract = null; attractLean = 0; post.barsTarget = 0; rig.setCinematic(false); if (!playing) hud.start.hidden = false; }

// ---------------------------------------------------------------- frame
const timer = new Timer();
timer.connect(document);
let simT = 20; // start mid-loop so signs, beams and rain are already in motion
let lookT = 0, stuckT = 0;
let frames = 0, fpsT = 0, fps = 0, slowFrames = 0;
const frameMs: number[] = [];

function step(real: number) {
  // ---- time
  if (slowT > 0) { slowT -= real; if (slowT <= 0) slowOn = false; }
  slowK += ((slowT > 0 ? 1 : 0) - slowK) * (1 - Math.exp(-real * 10));
  sound.slow(slowK);
  let dt = real * (1 - 0.8 * slowK);
  if (hitstop > 0) { hitstop -= real; dt *= 0.06; }
  simT += dt;
  U.uTime.value = simT;

  // ---- attract script
  if (attract) {
    attract.t += real;
    while (attract && attract.i < attract.beats.length && attract.t >= attract.beats[attract.i][0]) attract.beats[attract.i++][1]();
    if (attract && attract.t > attract.end) stopAttract();
  }
  if (sound.shout(real, kaiju.roaring)) doRoar();

  // ---- kaiju
  const live = input.status === 'on' && !attract;
  const keyLean = attract ? attractLean : (held.has('KeyA') ? 1 : 0) - (held.has('KeyD') ? 1 : 0);
  kaiju.keyLean = keyLean;
  kaiju.heldWalk = held.has('KeyW');
  kaiju.keyReach.left = held.has('KeyQ'); kaiju.keyReach.right = held.has('KeyE');
  if (kaiju.keyReach.left) puppet.punchL = 1;
  if (kaiju.keyReach.right) puppet.punchR = 1;
  if (kaiju.keyReach.left || kaiju.keyReach.right) { hl.arm = kaiju.keyReach.left && kaiju.keyReach.right ? 'both' : kaiju.keyReach.left ? 'left' : 'right'; hl.leg = null; hl.k = 1; }
  // Surrounded by rubble: stride on to the next block so there is always something to hit.
  lookT -= dt;
  if (lookT <= 0) {
    lookT = 0.35;
    if (kaiju.walkTo === null && city.standing(kaiju.pos.z) < 0.4) { stuckT += 0.35; if (stuckT > 0.6) { stuckT = 0; kaiju.walkTo = city.nextCrossing(kaiju.pos.z); } } else stuckT = 0;
  }
  if (kaiju.pos.z < CITY_END + 190) { const m = money, c = combo; newCity(); money = m; combo = c; }
  kaiju.update(dt, simT, live ? det.body : null);
  if (setRoar && (setRoar.t -= dt) <= 0) {
    const d = setRoar.d, m = kaiju.rig.mouth(setRoar.m, d);
    fx.roar(m, d); screenHit(m, 0.7); rig.shake(0.45);
    lastDir.set(0, 0, -1);
    scored(city.roar(kaiju.pos, 170));
    setRoar = null;
  }

  // ---- world
  city.update(Math.min(dt, 1 / 30), lastDir, { x: kaiju.pos.x, z: kaiju.pos.z, r: 13, h: 54 });
  cars.update(dt, kaiju.pos.z);
  sky.update(simT, kaiju.pos);
  fx.update(dt);
  towersFalling = Math.max(0, towersFalling - dt);
  if (city.activeCount > 90) rig.shake(Math.min(0.9, city.activeCount / 500) * dt * 1.2);

  // lightning, rare
  nextBolt -= dt;
  if (nextBolt <= 0) { nextBolt = 9 + Math.random() * 16; flashK = 1; }
  flashK *= Math.exp(-dt * 5);
  U.uFlash.value = flashK > 0.02 ? flashK * (0.55 + 0.45 * Math.sin(simT * 70)) : 0;

  // ---- score
  const v = city.releasedTotal * 41e6;
  if (v !== money) { money = v; hud.score(money, city.destroyedCount); }
  if (combo > 0) { if (towersFalling <= 0) comboT -= dt; hud.setCombo(combo, Math.max(0, comboT / COMBO_TIME), false); if (comboT <= 0) combo = 0; }

  rig.update(real * (1 - 0.45 * slowK), kaiju.pos, kaiju.roaring, live ? det.body.lean : keyLean * 0.35);
  U.uCam.value.copy(rig.cam.position);

  // ---- overlay
  const p = puppet, ease = (cur: number, rate: number) => Math.max(0, cur - real * rate);
  p.punchL = ease(p.punchL, 3); p.punchR = ease(p.punchR, 3); p.stompL = ease(p.stompL, 3.2); p.stompR = ease(p.stompR, 3.2); p.roar = kaiju.roaring ? 1 : ease(p.roar, 4);
  p.lean += (keyLean - p.lean) * (1 - Math.exp(-real * 10)); p.walk = kaiju.walking ? 1 : 0; p.t += real;
  hl.k = Math.max(0, hl.k - real * 1.6);
}

function overlay(real = 1 / 60) {
  hud.update(real);
  const cam = input.status === 'on' || input.status === 'loading';
  if (!hud.pip.hidden) { if (cam && !attract) drawFeed(hud.pipCanvas, input.video, det, skeleton, hl); else drawPuppet(hud.pipCanvas, puppet, hl); }
  if (!hud.debug.hidden) {
    if (cam) drawFeed(hud.debugCanvas, input.video, det, true, hl, true); else drawPuppet(hud.debugCanvas, puppet, hl);
    hud.debugMeters(det.meters);
    const s = [...frameMs].sort((a, b) => a - b), p99 = s[Math.floor(s.length * 0.99)] ?? 0;
    hud.stats([
      `render   ${fps.toFixed(0)} fps, 1% low ${p99 ? (1000 / p99).toFixed(0) : '-'}`,
      `size     ${renderer.domElement.width}×${renderer.domElement.height}`,
      `debris   ${city.activeCount} moving of ${city.count}`,
      cam ? `pose     ${input.poseFps} per second, ${input.inferMs.toFixed(0)} ms, ${input.delegate} ${input.where}` : 'pose     camera off',
      cam ? `delay    ${input.latency.toFixed(0)} ms from capture` : '',
      `kaiju    ${kaiju.source === 'glb' ? 'kaiju.glb' : 'built in'}`,
    ].join('\n'));
  }
  if (input.status === 'loading') hud.calibration(true, 'Waking the kaiju', 'Loading body tracking', 0.05);
  else if (input.status === 'on' && det.calib !== 'done' && !attract) {
    if (!det.body.tracked) hud.calibration(true, 'Step into frame', 'Head to knees should be visible', 0);
    else hud.calibration(true, 'Stand still, arms down', det.body.legsVisible ? 'Two seconds to learn your stance' : 'Step back until your knees are in frame, or stomping will not work', det.calibProgress);
  } else hud.calibration(false);
}

function measure(real: number) {
  frames++; fpsT += real;
  frameMs.push(real * 1000); if (frameMs.length > 600) frameMs.shift();
  if (fpsT < 1) return;
  fps = frames / fpsT; frames = 0; fpsT = 0;
  // Two slow seconds in a row: trade some resolution for smoothness.
  slowFrames = fps < 54 ? slowFrames + 1 : 0;
  if (!fixedScale && slowFrames >= 2 && quality > 0.6) { quality *= 0.88; slowFrames = 0; resize(); }
}

function draw(real: number) { post.render(real, simT); }

async function boot() {
  await kaiju.load();
  scene.add(kaiju.rig.object);
  resize();
  addEventListener('resize', resize);
  // Settle the pose, then compile everything before the first visible frame.
  for (let i = 0; i < 40; i++) step(1 / 60);
  await renderer.compileAsync(scene, rig.cam);
  if (params.has('test')) { Object.assign(window, { game: { step, draw, overlay, doPunch, doStomp, doRoar, newCity, startAttract, rig, city, kaiju, hud, det, input, post, begin, renderer, U, held, get fps() { return fps; } } }); }
  if (!params.has('manual')) renderer.setAnimationLoop((t) => {
    timer.update(t);
    const raw = timer.getDelta();
    if (raw <= 0) return;
    measure(raw);
    step(Math.min(raw, 0.05));
    if (hud.debug.hidden && !params.has('nodraw')) draw(raw);
    overlay(raw);
  });
  document.body.classList.add('ready');
  // Go straight to the camera when the player has already allowed it.
  try { if ((await navigator.permissions.query({ name: 'camera' as PermissionName })).state === 'granted' && !playing && !params.has('manual')) void useCamera(); } catch { /* not supported */ }
}
void boot();
