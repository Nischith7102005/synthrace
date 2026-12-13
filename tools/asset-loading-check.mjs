import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadAssets } from '../src/render/assets.js';

const scene = new THREE.Group();
const gltf = { loadAsync: async () => ({ scene }) };
const loader = { loadAsync: async () => new THREE.Texture() };
const assets = await loadAssets({ gltf, loader });
assert.equal(assets.cars, scene);
assert.equal(assets.probe.mapping, THREE.EquirectangularReflectionMapping);
await assert.rejects(loadAssets({ gltf: { loadAsync: async () => { throw new Error('offline'); } }, loader }), /Could not load .* model/);
await assert.rejects(loadAssets({ gltf, loader: { loadAsync: async () => { throw new Error('offline'); } } }), /Could not load .* texture/);
console.log('ASSET LOADING CHECK PASSED');
