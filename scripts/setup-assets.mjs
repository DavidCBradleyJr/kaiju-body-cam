// Copies the MediaPipe wasm runtime out of node_modules and makes sure the pose model
// is on disk, so the game never depends on a CDN while it is being filmed.
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmDst = join(root, 'public/mediapipe');
mkdirSync(wasmDst, { recursive: true });
mkdirSync(join(root, 'public/models'), { recursive: true });

for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) {
  const from = join(wasmSrc, f);
  const to = join(wasmDst, f);
  if (!existsSync(to) || statSync(to).size !== statSync(from).size) copyFileSync(from, to);
}

const model = join(wasmDst, 'pose_landmarker_full.task');
if (!existsSync(model)) {
  const url = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';
  console.log('Downloading pose model…');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Pose model download failed: ${res.status}`);
  writeFileSync(model, Buffer.from(await res.arrayBuffer()));
}
console.log('MediaPipe assets ready.');
