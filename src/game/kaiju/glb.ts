import {
  AnimationMixer, Box3, DirectionalLight, Group, HemisphereLight, LoopOnce, LoopRepeat, Vector3, type AnimationAction, type AnimationClip,
  type Mesh, type MeshStandardMaterial, type Object3D,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { COMMON, U } from '../../shaders/common';
import type { Side } from '../../input/detector';
import { RIM } from './shader';
import type { Rig, RigInput } from './types';

const NEEDED = ['idle', 'punch_left', 'punch_right', 'stomp', 'roar'] as const;
const HEIGHT = 60;
/** Share of an attack clip that has played when the blow lands. */
const CONTACT = 0.4;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '');
const pick = (clips: AnimationClip[], want: string) => clips.find((c) => norm(c.name) === want) ?? clips.find((c) => norm(c.name).endsWith(want));

/** Returns null when the file has no usable set of clips, so the caller falls back to the built-in monster. */
export async function loadGlbRig(url: string): Promise<Rig | null> {
  const gltf = await new GLTFLoader().loadAsync(url);
  const missing = NEEDED.filter((n) => !pick(gltf.animations, n));
  if (missing.length) { console.info(`kaiju.glb has no clip named ${missing.join(', ')}; using the built-in kaiju.`); return null; }
  return new GlbRig(gltf.scene, gltf.animations);
}

class GlbRig implements Rig {
  readonly object = new Group();
  readonly punchTime = 0.13;
  readonly stompTime = 0.13;
  private mixer: AnimationMixer;
  private act: Record<string, AnimationAction> = {};
  private current = '';
  private last = { left: null as unknown, right: null as unknown, stomp: null as unknown, roar: -1 };
  private bones: Record<string, Object3D | null>;
  private lean = 0;
  private tilt = new Group();

  constructor(scene: Object3D, clips: AnimationClip[]) {
    scene.updateMatrixWorld(true);
    const box = new Box3().setFromObject(scene, true), size = box.getSize(new Vector3());
    const k = HEIGHT / size.y;
    scene.scale.multiplyScalar(k);
    scene.position.set(-((box.min.x + box.max.x) / 2) * k, -box.min.y * k, -((box.min.z + box.max.z) / 2) * k);
    const turn = new Group();
    turn.rotation.y = Math.PI; // glTF models face +Z, the avenue runs towards -Z
    turn.add(scene);
    this.tilt.add(turn);
    const sun = new DirectionalLight(0x9fc4ff, 1.1); sun.position.set(20, 90, 80);
    const l = new DirectionalLight(0x22c8ff, 1.6); l.position.set(-80, 40, -30);
    const r = new DirectionalLight(0xff2a86, 1.6); r.position.set(80, 40, -30);
    this.object.add(this.tilt, sun, l, r, new HemisphereLight(0x33405c, 0x40162c, 1.4));
    scene.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.frustumCulled = false;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) this.patch(mat as MeshStandardMaterial);
    });
    this.mixer = new AnimationMixer(scene);
    for (const n of [...NEEDED, 'walk']) { const c = pick(clips, n); if (c) this.act[n] = this.mixer.clipAction(c); }
    for (const n of ['punch_left', 'punch_right', 'stomp', 'roar']) { this.act[n].setLoop(LoopOnce, 1); this.act[n].clampWhenFinished = true; }
    for (const n of ['idle', 'walk']) this.act[n]?.setLoop(LoopRepeat, Infinity);
    const find = (...res: RegExp[]) => { let hit: Object3D | null = null; for (const re of res) { scene.traverse((o) => { if (!hit && re.test(o.name)) hit = o; }); if (hit) break; } return hit; };
    this.bones = {
      handL: find(/(left.*hand|hand.*(left|_l$|\.l$)|l_hand)$/i, /left.*(hand|wrist)/i), handR: find(/(right.*hand|hand.*(right|_r$|\.r$)|r_hand)$/i, /right.*(hand|wrist)/i),
      footL: find(/(left.*foot|foot.*(left|_l$|\.l$)|l_foot)$/i), footR: find(/(right.*foot|foot.*(right|_r$|\.r$)|r_foot)$/i), head: find(/^.*head$/i, /head/i),
    };
    this.play('idle', 0);
  }
  /** Gives the imported material the same rim light and haze as the rest of the scene. */
  private patch(mat: MeshStandardMaterial) {
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vKW; varying vec3 vKN;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvKW=(modelMatrix*vec4(transformed,1.)).xyz;\nvKN=mat3(modelMatrix)*objectNormal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vKW; varying vec3 vKN;\n${COMMON}\n${RIM}`)
        .replace('#include <opaque_fragment>', `outgoingLight += diffuseColor.rgb*pointLights(vKW,normalize(vKN))*1.4 + cityRim(normalize(vKN),normalize(uCam-vKW))*.9;
outgoingLight = applyFog(outgoingLight,vKW);\n#include <opaque_fragment>`);
    };
  }
  private play(name: string, fade: number, contact = 0) {
    const a = this.act[name] ?? this.act.idle, prev = this.act[this.current];
    a.reset();
    a.timeScale = contact ? Math.max(0.6, (a.getClip().duration * CONTACT) / contact) : 1;
    a.setEffectiveWeight(1).play();
    if (prev && prev !== a) prev.crossFadeTo(a, fade, false);
    this.current = name;
  }
  reset() { this.play('idle', 0.1); }
  update(i: RigInput) {
    if (i.dt <= 0) return;
    // One-shots snap in; everything else eases.
    let busy = false;
    for (const side of ['left', 'right'] as Side[]) {
      const p = i.punch[side];
      if (p && p !== this.last[side]) this.play(`punch_${side}`, 0.04, this.punchTime);
      this.last[side] = p; busy ||= !!p;
    }
    if (i.stomp && i.stomp !== this.last.stomp) this.play('stomp', 0.05, i.stomp.raise + this.stompTime);
    this.last.stomp = i.stomp; busy ||= !!i.stomp;
    if (i.roar >= 0 && this.last.roar < 0) { this.play('roar', 0.08); this.act.roar.timeScale = this.act.roar.getClip().duration / 1.9; }
    this.last.roar = i.roar; busy ||= i.roar >= 0;
    // After contact the follow-through runs at natural speed.
    const cur = this.act[this.current];
    if (busy && this.current !== 'roar' && cur.time > cur.getClip().duration * CONTACT) cur.timeScale = Math.min(cur.timeScale, Math.max(1, (cur.getClip().duration * (1 - CONTACT)) / 0.45));
    if (!busy) { const want = i.walking && this.act.walk ? 'walk' : 'idle'; if (this.current !== want) this.play(want, 0.22); }
    this.lean += (i.lean - this.lean) * (1 - Math.exp(-i.dt * 12));
    this.tilt.rotation.z = this.lean * 0.7;
    this.mixer.update(i.dt);
    this.object.updateMatrixWorld(true);
  }
  private at(b: Object3D | null, x: number, y: number, z: number, out: Vector3) { return b ? b.getWorldPosition(out) : this.object.localToWorld(out.set(x, y, z)); }
  fist(side: Side, out: Vector3) { const g = side === 'left' ? -1 : 1; return this.at(this.bones[g < 0 ? 'handL' : 'handR'], g * 19, 36, -18, out); }
  foot(side: Side, out: Vector3) { const g = side === 'left' ? -1 : 1; this.at(this.bones[g < 0 ? 'footL' : 'footR'], g * 9, 0, -4, out); out.y = 0; return out; }
  mouth(out: Vector3, dir: Vector3) { dir.set(0, 0.25, -1).normalize(); this.at(this.bones.head, 0, 54, -8, out); return out.addScaledVector(dir, 5); }
}
