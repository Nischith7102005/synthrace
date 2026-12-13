// Race-mode regression: boot the game in a headless stub and drive the grid.
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const gradient = { addColorStop() {} };
const ctx2d = new Proxy({}, {
  get(t, prop) {
    if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return () => gradient;
    if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
    return () => {};
  },
  set() { return true; }
});
const elements = new Map();
const element = id => {
  if (!elements.has(id)) {
    elements.set(id, {
      id, style: {}, children: [], classList: { add() {}, remove() {}, toggle() {} },
      setAttribute() {}, addEventListener() {}, appendChild(child) { this.children.push(child); },
      querySelector() { return element('nested'); }, querySelectorAll() { return []; },
      getContext: () => ctx2d, width: 0, height: 0, hidden: false, open: false,
      closest() { return null; }, focus() {}, set innerHTML(v) { this._html = v; }, get innerHTML() { return this._html ?? ''; },
      set textContent(v) { this._text = v; }, get textContent() { return this._text ?? ''; }
    });
  }
  return elements.get(id);
};
globalThis.document = {
  createElement: tag => tag === 'canvas' ? element('canvas-' + Math.random()) : element('el-' + Math.random()),
  getElementById: id => element(id),
  querySelector: () => element('q'),
  body: { appendChild() {} },
  addEventListener() {}
};
globalThis.window = globalThis;
globalThis.localStorage = { getItem: () => null, setItem() {} };

const { RoadSystem } = await import('../src/world/RoadSystem.js');
const { Biomes } = await import('../src/world/Biomes.js');
const { Traffic } = await import('../src/entities/Traffic.js');
const { Car } = await import('../src/entities/Car.js');
const { VEHICLES } = await import('../src/driving/vehicles.js');

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x110f24, 0.0028);

// Real assets, so the assembly path (wheels, extras, tints) is exercised.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const load = async (file, base) => new Promise((resolve, reject) => {
  const data = readFileSync(file);
  // The loader wants a standalone ArrayBuffer slice, not a Buffer view.
  const array = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  loader.parse(array, base, gltf => resolve(gltf.scene), reject);
});
const assets = {
  cars: await load('src/assets/cars.glb', ''),
  props: await load('src/assets/props.glb', '')
};
const road = new RoadSystem(scene, assets);
const biomes = new Biomes(scene, road, assets);
const sound = { updateEngineSound() {}, playRespawnChime() {} };
const car = new Car(scene, road, sound, assets);
const traffic = new Traffic(scene, road, assets);

// Every car in the garage should drive, brake and steer without exploding.
for (const spec of VEHICLES) {
  car.setVehicle(spec.id);
  car.dynamics.reset(0, 0, 0);
  car.dynamics.speed = 20;
  for (let i = 0; i < 240; i++) {
    car.update(1 / 60, { forward: true, right: i > 60 && i < 120, backward: i > 180 }, traffic.getVehicles());
    traffic.update(1 / 60, car);
    road.update(car.z, car);
    biomes.update(1 / 60, car.z);
  }
  if (!Number.isFinite(car.dynamics.x) || !Number.isFinite(car.dynamics.z)) {
    throw new Error(`${spec.name} produced a non-finite pose`);
  }
  if (car.dynamics.distance < 10) throw new Error(`${spec.name} did not move`);
  const wheels = car.wheels.length;
  console.log(spec.name.padEnd(12), 'distance', car.dynamics.distance.toFixed(0), 'lateral', car.dynamics.x.toFixed(2), 'wheels', wheels, 'body meshes', car.carBodyGroup.children.filter(c => c.isGroup || c.isMesh).length);
  if (wheels < 4) throw new Error(`${spec.name} is missing wheel assemblies`);
}
console.log('GARAGE DRIVE TEST PASSED');
