// Exercise the garage studio against the real car GLB with a stub renderer.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const gradient = { addColorStop() {} };
const ctx2d = new Proxy({}, { get: (t, p) => p === 'createLinearGradient' ? () => gradient : () => {}, set: () => true });
const el = () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d, replaceWith() {}, id: '',
  getBoundingClientRect: () => ({ width: 640, height: 360 }) });
globalThis.document = { createElement: el, getElementById: () => el(), body: el() };
globalThis.window = globalThis;
globalThis.window.devicePixelRatio = 1;
globalThis.window.addEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;

class StubRenderer {
  constructor({ canvas }) { this.domElement = canvas; this.shadowMap = {}; this.toneMapping = 0; }
  setPixelRatio() {} setSize() {} render() {} setClearColor() {}
  get outputColorSpace() { return this._o; } set outputColorSpace(v) { this._o = v; }
}
const originalWarn = console.warn;
const assets = { cars: await new Promise((resolve, reject) => {
  const data = readFileSync('src/assets/cars.glb');
  new GLTFLoader().parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '', g => resolve(g.scene), reject);
}) };
const { Garage } = await import('../src/ui/Garage.js');
const g = new Garage(assets, { renderer: opts => new StubRenderer(opts) });
g.mount(el());
let rendered = 0;
for (let i = 0; i < 12; i++) {
  g.setVehicle(i);
  if (!g.vehicle?.root) throw new Error('no vehicle built for index ' + i);
  const wheels = g.vehicle.wheels.length;
  if (wheels < 4) throw new Error('wheels ' + wheels + ' on index ' + i);

  for (let f = 0; f < 3; f++) { g.renderFrame(0.016); rendered++; }
}
console.log('garage cycles 12 cars · frames', rendered);
console.log('GARAGE CHECK PASSED');
process.exit(0);
