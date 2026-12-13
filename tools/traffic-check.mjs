import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoadSystem } from '../src/world/RoadSystem.js';
import { Traffic } from '../src/entities/Traffic.js';

const gradient = { addColorStop() {} };
const ctx2d = new Proxy({}, { get: (t, p) => p === 'createLinearGradient' ? () => gradient : () => {}, set: () => true });
globalThis.document = {
  createElement: tag => tag === 'canvas' ? { width: 0, height: 0, getContext: () => ctx2d, style: {} } : { style: {} },
  getElementById: () => null, body: { appendChild() {} }
};
globalThis.window = globalThis;

const loader = new GLTFLoader();
const data = readFileSync('src/assets/cars.glb');
const array = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
const gltf = await new Promise((res, rej) => loader.parse(array, '', res, rej));
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x110f24, 0.0028);
const road = new RoadSystem(scene, {});
const traffic = new Traffic(scene, road, { cars: gltf.scene });
console.log('fleet models with meshes:', traffic.fleet.length);
console.log('pool size:', traffic.poolSize, 'vehicles:', traffic.vehicles.length);
let totalInstances = 0;
for (const parts of traffic.fleet) for (const part of parts) totalInstances++;
console.log('instance batches:', totalInstances);
// Simulate 2 s and check the visible model counts
const player = { z: 0, speed: 25, lateralOffset: -6, isGhostMode: false, triggerSoftRespawn() {} };
for (let i = 0; i < 120; i++) traffic.update(1 / 60, player);
const counts = traffic.fleet.map(parts => parts[0]?.count ?? 0);
console.log('visible per model:', counts.join(', '), '· shadows', traffic.shadows.count, '· tails', traffic.tails.count);
const drawn = counts.reduce((a, b) => a + b, 0);
if (drawn < 5) throw new Error('too few traffic meshes drawn');
console.log('TRAFFIC CHECK PASSED');
process.exit(0);
