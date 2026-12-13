// A browser-grade boot probe: stub enough DOM/WebGL to construct Game itself.
import * as THREE from 'three';
const listeners = {};
const gradient = { addColorStop() {} };
const ctx2d = new Proxy({}, { get: (t, p) => p === 'createLinearGradient' || p === 'createRadialGradient' ? () => gradient : (p === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => {}), set: () => true });
const makeEl = (tag = 'div') => ({
  tagName: tag, style: {}, dataset: {}, children: [], hidden: false, open: false, value: '', checked: false,
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  setAttribute() {}, removeAttribute() {}, appendChild(c) { this.children.push(c); }, remove() {},
  addEventListener() {}, removeEventListener() {}, getContext: () => ctx2d,
  querySelector: () => makeEl(), querySelectorAll: () => [], closest: () => null, focus() {},
  getBoundingClientRect: () => ({ width: 800, height: 450, left: 0, top: 0 }),
  getContextAttributes: () => ({}), width: 0, height: 0, innerHTML: '', textContent: '',
  setPointerCapture() {}, requestFullscreen: async () => {}, matches: () => false
});
globalThis.document = {
  createElement: tag => makeEl(tag), createElementNS: () => makeEl(),
  getElementById: () => makeEl(), querySelector: () => makeEl(), querySelectorAll: () => [],
  body: makeEl(), head: makeEl(), documentElement: makeEl(), fullscreenEnabled: false,
  addEventListener(type, fn) { (listeners[type] ??= []).push(fn); }, visibilityState: 'visible', hidden: false
};
globalThis.window = globalThis;
globalThis.location = { protocol: 'https:', hostname: 'localhost', port: '3000', href: 'https://localhost:3000/' };
Object.assign(globalThis, {
  innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
  addEventListener(type, fn) { (listeners[type] ??= []).push(fn); }, removeEventListener() {},
  requestAnimationFrame: cb => setTimeout(() => cb(performance.now()), 16),
  localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false, addEventListener() {} }),
  performance: globalThis.performance, setTimeout, clearTimeout, setInterval, clearInterval
});
const canvasProto = globalThis.HTMLCanvasElement?.prototype;
void canvasProto;

// A renderer stub: Game takes one injected, which is also how the probe
// exercises the render graph without a GPU.
const renderer = {
  domElement: makeEl('canvas'),
  info: { autoReset: true, reset() {}, render: {} },
  shadowMap: { enabled: false },
  capabilities: { isWebGL2: true, getMaxAnisotropy: () => 4 },
  toneMapping: 0, toneMappingExposure: 1, outputColorSpace: '',
  setPixelRatio() {}, setSize() {}, setDrawingBufferSize() {}, setClearColor() {},
  getPixelRatio() { return 1; }, render() {}, setRenderTarget() {}, getRenderTarget() { return null; },
  getSize(target = { x: 0, y: 0 }) { target.x = 1280; target.y = 720; return target; }
};
globalThis.__RENDERER__ = renderer;

// Assets, straight off disk, exactly like loadAssets() does in the browser.
import { readFileSync } from 'node:fs';
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const load = file => new Promise((resolve, reject) => {
  const data = readFileSync(file);
  const array = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  loader.parse(array, '', gltf => resolve(gltf.scene), reject);
});
const assets = {
  cars: await load('src/assets/cars.glb'),
  props: await load('src/assets/props.glb'),
  fixtures: await load('src/assets/fixtures.glb'),
  probe: new THREE.DataTexture(new Uint8Array([60, 70, 90, 255]), 1, 1)
};
assets.probe.mapping = THREE.EquirectangularReflectionMapping;
assets.probe.needsUpdate = true;

const { Game } = await import('../src/game.js');
const game = new Game(assets, { renderer });
console.log('Game constructed · scene children', game.scene.children.length);
console.log('cruise car wheels', game.car.wheels.length, '· traffic pool', game.traffic.vehicles.length);
console.log('biome props', game.biomes.layers.map(l => (l.propGroups ?? []).length));

// Drive for a few simulated seconds: input, HUD, physics and scenery.
game.ui.hasStarted = true;
game.ui.root.classList.add('driving');
game.clearInput();
game.input.forward = true;
for (let i = 0; i < 420; i++) {
  game.update(1 / 60);
  game.traffic.update(1 / 60, game.car);
  game.roadSystem.update(game.car.z, game.car);
  game.biomes.update(1 / 60, game.car.z);
  if (i === 200) game.input.right = true;
  if (i === 300) game.input.right = false;
}
console.log('after 7 s: speed', game.car.getSpeedKmH(), 'km/h · z', game.car.z.toFixed(1), 'lateral', game.car.lateralOffset.toFixed(2));
// Autopilot
game.ui.toggleAutoCruise();
for (let i = 0; i < 600; i++) {
  game.update(1 / 60);
  game.traffic.update(1 / 60, game.car);
  game.roadSystem.update(game.car.z, game.car);
  game.biomes.update(1 / 60, game.car.z);
}
console.log('autopilot: speed', game.car.getSpeedKmH(), 'km/h · lateral', game.car.lateralOffset.toFixed(2), '· ghost', game.car.isGhostMode);
// Swap through the whole garage in the running game
for (let i = 0; i < 12; i++) {
  game.car.setVehicle(i);
  for (let f = 0; f < 30; f++) game.update(1 / 60);
}
console.log('garage swap ok · current', game.car.specMeta.name);
console.log('BOOT PROBE PASSED');
// The audio manager and HUD keep real timers alive; end the probe explicitly.
process.exit(0);
