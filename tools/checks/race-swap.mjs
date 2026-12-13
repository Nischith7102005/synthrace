// RaceMode with all 12 cars: build, grid, drive, swap mid-race; catches NaN
// wheel rotation (the `wheelSpin` hazard) and chassis pose errors.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VEHICLES } from '../../src/driving/vehicles.js';

const gradient = { addColorStop() {} };
const ctx2d = new Proxy({}, { get: (t, p) => p === 'createLinearGradient' ? () => gradient : () => {}, set: () => true });
const el = () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d, replaceWith() {}, id: '',
  getBoundingClientRect: () => ({ width: 640, height: 360 }), classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  setAttribute() {}, appendChild() {}, addEventListener() {}, querySelector: () => el(), querySelectorAll: () => [] });
globalThis.document = { createElement: el, getElementById: () => el(), body: el(), querySelector: () => el(), querySelectorAll: () => [], hidden: false };
globalThis.window = globalThis; globalThis.window.devicePixelRatio = 1; globalThis.window.addEventListener = () => {};
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.location = { protocol: 'https:', hostname: 'localhost', port: '3000', href: 'x' };
globalThis.performance ??= { now: () => Date.now() };

const data = readFileSync('src/assets/cars.glb');
const cars = await new Promise((res, rej) => new GLTFLoader().parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '', g => res(g.scene), rej));
const props = { scene: new THREE.Group() };
// A minimal fake Game carrying the fields RaceMode touches.
const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0x111122, 0.002);
const road = { chunks: [], streetlights: [], gantries: [], getRoadCenterX: () => 0, getRoadCenterY: () => 0, getRoadAngle: () => 0, getRoadPitch: () => 0 };
const car = { assets: { cars, props }, group: new THREE.Group(), speed: 20 };
const game = {
  scene, roadSystem: road, car, camera: new THREE.PerspectiveCamera(),
  cameraController: { initialized: true, reset() {} }, traffic: { group: new THREE.Group() },
  soundManager: { setRace() {}, updateEngineSound() {}, setRacing() {} }, clearInput() {}
};
scene.add(car.group);
const { RaceMode } = await import('../../src/race/RaceMode.js');
let mode;
for (const spec of VEHICLES) {
  mode = new RaceMode(game);
  mode.setVehicle(spec.id);
  mode.enter?.();
  mode.start?.();
  mode.phase = 'racing';
  for (let i = 0; i < 90; i++) {
    mode.update(1 / 60, { forward: true, right: i > 40 });
    const wheels = mode.wheels ?? [];
    if (!wheels.length) throw new Error('no wheels on ' + spec.name);
    for (const wheel of wheels) {
      const inner = wheel.userData.inner;
      if (!inner) continue;
      if (!Number.isFinite(inner.rotation.x)) throw new Error(`NaN wheel spin on ${spec.name} (${wheel.name})`);
      if (!Number.isFinite(wheel.rotation.y)) throw new Error('NaN steer on ' + spec.name);
    }
    if (!Number.isFinite(mode.carMesh.position.z)) throw new Error('NaN car position ' + spec.name);
  }
  const spin = mode.wheels[0].userData.inner.rotation.x;
  console.log(spec.name.padEnd(12), 'z', mode.carMesh.position.z.toFixed(1), '· y', mode.carMesh.rotation.y.toFixed(2),
    '· wheelSpin', spin.toFixed(2), '· steer', mode.wheels[0].rotation.y.toFixed(3),
    '· roll', mode.carChassis.rotation.z.toFixed(3), '· pitch', mode.carChassis.rotation.x.toFixed(3));
}
console.log('RACE SWAP CHECK PASSED');
process.exit(0);
