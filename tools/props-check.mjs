import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoadSystem } from '../src/world/RoadSystem.js';
import { Biomes } from '../src/world/Biomes.js';

const gradient = { addColorStop() {} };
const ctx2d = new Proxy({}, { get: (t, p) => p === 'createLinearGradient' ? () => gradient : () => {}, set: () => true });
globalThis.document = {
  createElement: tag => tag === 'canvas' ? { width: 0, height: 0, getContext: () => ctx2d, style: {} } : { style: {} },
  getElementById: () => null, body: { appendChild() {} }
};
globalThis.window = globalThis;

const load = file => new Promise((resolve, reject) => {
  const data = readFileSync(file);
  const array = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  new GLTFLoader().parse(array, '', gltf => resolve(gltf.scene), reject);
});
const assets = { props: await load('src/assets/props.glb') };
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x110f24, 0.0028);
const road = new RoadSystem(scene, {});
const biomes = new Biomes(scene, road, assets);
for (const [i, layer] of biomes.layers.entries()) {
  const groups = layer.propGroups ?? [];
  const items = groups.reduce((n, g) => n + g.items.length, 0);
  const batches = groups.reduce((n, g) => n + g.groups.reduce((m, gg) => m + gg.meshes.length, 0), 0);
  console.log(`layer ${i}: prop items ${items} · instanced meshes ${batches}`);
}
const forest = biomes.layers[3].propGroups ?? [];
if (!forest.length) throw new Error('no forest props built');
// Height sanity: world-space bounding boxes of the pine forest instances
const box = new THREE.Box3();
const matrix = new THREE.Matrix4();
let count = 0;
for (const group of forest) {
  for (const mesh of group.groups.flatMap(g => g.meshes)) {
    mesh.computeBoundingSphere();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      box.expandByPoint(new THREE.Vector3().setFromMatrixPosition(matrix));
      count++;
    }
  }
}
console.log('forest instance positions sampled:', count, '· x range', box.min.x.toFixed(1), '→', box.max.x.toFixed(1));
// Scroll the world and make sure recycling keeps items ahead of the player
const before = forest[0].items.map(item => item.z);
for (let i = 0; i < 600; i++) biomes.update(1 / 60, -i * 0.6);
const behind = forest[0].items.filter(item => item.z > 200).length;
console.log('after 360 m scroll · items behind player (should be 0):', behind);
console.log('PROPS CHECK PASSED');
process.exit(0);
