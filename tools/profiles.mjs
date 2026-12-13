// Orthographic-ish side / front / top previews of one car for design review.
globalThis.__PREVIEW_MODE__ = 'none';
import * as THREE from 'three';
import { writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { rasterise, loadGLB } from './preview.mjs';

const model = process.argv[2] ?? 'Coupe';
const { nodes } = loadGLB(new URL('../src/assets/cars.glb', import.meta.url).pathname);
const parts = nodes.filter(n => n.group.startsWith(model));
const palette = { Coupe: [0.62,0.72,0.9], Saloon: [0.9,0.1,0.24], Tourer: [0.06,0.62,0.9], Van: [0.95,0.72,0.2],
  Hatch: [0.42,0.95,0.36], Muscle: [0.95,0.32,0.04], Supercar: [0.98,0.74,0.06], Hyper: [0.6,0.06,0.95],
  Roadster: [0.95,0.22,0.12], Baja: [0.82,0.66,0.38], Leviathan: [0.45,0.51,0.56], Interceptor: [0.92,0.95,1.0] };
const W = 620, H = 400;
const views = [
  { eye: new THREE.Vector3(14, 0.9, 0), target: new THREE.Vector3(0, 0.7, 0), focal: 1500, light: new THREE.Vector3(-0.8, 0.45, 0.5) },
  { eye: new THREE.Vector3(0, 0.9, -14), target: new THREE.Vector3(0, 0.7, 0), focal: 1500, light: new THREE.Vector3(0.3, 0.5, 0.8) },
  { eye: new THREE.Vector3(2.6, 3.4, 3.6), target: new THREE.Vector3(0, 0.6, 0), focal: 700, light: new THREE.Vector3(0.45, 0.8, 0.4) }
];
const tiles = [];
for (const view of views) {
  tiles.push(rasterise(parts, { ...view, paint: palette[model] }, [0.06, 0.08, 0.14]));
}
const gap = 4;
const totalW = W * 3 + gap * 4, totalH = H + gap * 2;
const canvas = new Float32Array(totalW * totalH * 3).fill(0.02);
tiles.forEach((tile, n) => {
  const ox = gap + n * (W + gap);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const src = (y * W + x) * 3, dst = ((y + gap) * totalW + ox + x) * 3;
    canvas[dst] = tile[src]; canvas[dst + 1] = tile[src + 1]; canvas[dst + 2] = tile[src + 2];
  }
});
const body = Buffer.alloc(totalW * totalH * 3);
for (let i = 0; i < body.length; i++) body[i] = Math.round(Math.min(1, Math.pow(Math.max(0, canvas[i]), 1 / 2.2)) * 255);
writeFileSync('/tmp/p.ppm', Buffer.concat([Buffer.from(`P6\n${totalW} ${totalH}\n255\n`), body]));
execFileSync('convert', ['/tmp/p.ppm', `/tmp/profile-${model}.png`]);
unlinkSync('/tmp/p.ppm');
console.log('wrote', `/tmp/profile-${model}.png`);
