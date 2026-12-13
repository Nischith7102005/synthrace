import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VEHICLES } from '../../src/driving/vehicles.js';
import { createVehicle } from '../../src/entities/vehicle-assembly.js';
const data = readFileSync('src/assets/cars.glb');
const scene = await new Promise((res, rej) => new GLTFLoader().parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '', g => res(g.scene), rej));
const cam = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 60);
let bad = 0;
for (const spec of VEHICLES) {
  const v = createVehicle({ cars: scene }, spec.model, { paint: spec.color, accent: spec.accent });
  v.root.rotation.y = Math.PI * 0.82; v.root.updateMatrixWorld(true);
  // mirror Garage.frameCamera
  const box = new THREE.Box3().setFromObject(v.root);
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(size.x, size.z) * 0.5;
  const distance = radius * 2.32 + 1.5;
  const height = Math.max(1.55, size.y * 1.15);
  cam.position.set(distance * 0.64, height + 0.35, distance * 0.72);
  cam.lookAt(0, Math.min(0.9, size.y * 0.42), 0);
  cam.updateMatrixWorld(true);
  const b = { minX: 9, maxX: -9, minY: 9, maxY: -9 }; const p = new THREE.Vector3();
  v.root.traverse(o => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 5) {
      p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).project(cam);
      b.minX = Math.min(b.minX, p.x); b.maxX = Math.max(b.maxX, p.x);
      b.minY = Math.min(b.minY, p.y); b.maxY = Math.max(b.maxY, p.y);
    }
  });
  // NDC spans −1..1, so divide by 2 to get the fraction of the frame used.
  const fill = Math.max((b.maxX - b.minX) / 2, (b.maxY - b.minY) / 2 / 0.5625);
  const crop = b.minX < -0.95 || b.maxX > 0.95 || b.minY < -0.95 || b.maxY > 0.95;
  if (crop) bad++;
  console.log(spec.name.padEnd(12), 'frame fill', (fill * 100).toFixed(0) + '%', crop ? '⚠ CROPS' : 'ok');
}
if (bad) throw new Error(bad + ' crops');
console.log('GARAGE FIT PASSED');
process.exit(0);
