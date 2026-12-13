// Generates src/assets/props.glb — roadside nature, as real 3D geometry.
//
//   node tools/build-props.mjs
//
// The old scenery used camera-facing billboards cut out of a tree atlas. These
// are low-poly but fully modelled props: a layered deciduous tree, a pine with
// drooping tiers, a sakura tree, a coastal palm with eight fronds, and rocks.
// They are drawn with instancing in the game, so a forest of 400 trees costs a
// handful of draw calls.
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GLBBuilder, transformGeometry, cylinder } from './lib/glb.mjs';

const OUT = fileURLToPath(new URL('../src/assets/props.glb', import.meta.url));

let seed = 90210;
const rand = () => ((seed = seed * 16807 % 2147483647) - 1) / 2147483646;

// Faceted, organically jittered blob.
function blob(radius, detail, squash = 1) {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const p = g.attributes.position;
  const seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let offset = seen.get(key);
    if (!offset) {
      offset = [1 + (rand() - 0.5) * 0.34, 1 + (rand() - 0.5) * 0.34, 1 + (rand() - 0.5) * 0.34];
      seen.set(key, offset);
    }
    p.setXYZ(i, p.getX(i) * offset[0] * squash, p.getY(i) * offset[1] * squash, p.getZ(i) * offset[2] * squash);
  }
  g.computeVertexNormals();
  return g;
}

function branch(from, to, radius, taper = 0.55, radial = 6) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(radius * taper, radius, len, radial, 1);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  g.applyQuaternion(q);
  g.translate(from.x, from.y, from.z);
  return g;
}

function deciduous(leafMaterial, { height = 7, spread = 1, crown = 1 } = {}) {
  const parts = [];
  const trunkHeight = height * 0.56;
  const trunk = new THREE.CylinderGeometry(0.14 * spread, 0.3 * spread, trunkHeight, 7, 2);
  trunk.translate(0, trunkHeight / 2, 0);
  parts.push({ geometry: trunk, material: 'bark' });
  // Two low branches for a readable silhouette.
  for (const side of [-1, 1]) {
    const base = new THREE.Vector3(side * 0.1, trunkHeight * 0.62, 0);
    const tip = new THREE.Vector3(side * 1.1 * spread, trunkHeight * 0.95, (rand() - 0.5) * 0.6);
    parts.push({ geometry: branch(base, tip, 0.11 * spread, 0.5, 5), material: 'bark' });
  }
  const blobs = [
    [0, trunkHeight + 0.9 * crown, 0, 1.5 * crown],
    [0.95 * spread, trunkHeight + 0.45 * crown, 0.25, 1.05 * crown],
    [-0.85 * spread, trunkHeight + 0.55 * crown, -0.3, 1.0 * crown],
    [0.15, trunkHeight + 1.7 * crown, -0.2, 0.95 * crown],
    [-0.25, trunkHeight + 0.2 * crown, 0.85, 0.9 * crown]
  ];
  for (const [x, y, z, r] of blobs) {
    const g = blob(r, 1, 1.08);
    g.translate(x, y + r * 0.3, z);
    parts.push({ geometry: g, material: leafMaterial });
  }
  return parts;
}

function pine({ height = 9, spread = 1 } = {}) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.12 * spread, 0.26 * spread, height, 6, 1);
  trunk.translate(0, height / 2, 0);
  parts.push({ geometry: trunk, material: 'bark' });
  const tiers = 6;
  for (let i = 0; i < tiers; i++) {
    const k = i / (tiers - 1);
    const y = height * (0.32 + 0.62 * k);
    const r = (1.9 - 1.25 * k) * spread;
    const h = (2.4 - 0.6 * k) * spread;
    const cone = new THREE.ConeGeometry(r, h, 8, 1);
    cone.rotateY(rand() * 6);
    cone.translate(0, y, 0);
    parts.push({ geometry: cone, material: 'pine' });
  }
  return parts;
}

function sakura({ height = 6, spread = 1 } = {}) {
  const parts = [];
  const trunkHeight = height * 0.44;
  const trunk = new THREE.CylinderGeometry(0.15 * spread, 0.3 * spread, trunkHeight, 6, 2);
  // A little lean gives it character.
  trunk.rotateZ(0.08);
  trunk.translate(0, trunkHeight / 2, 0);
  parts.push({ geometry: trunk, material: 'bark' });
  for (const side of [-1, 1]) {
    const base = new THREE.Vector3(side * 0.2, trunkHeight * 0.7, 0);
    const tip = new THREE.Vector3(side * 1.4 * spread, trunkHeight + 0.7, (rand() - 0.5) * 0.9);
    parts.push({ geometry: branch(base, tip, 0.09 * spread, 0.45, 5), material: 'bark' });
  }
  const blobs = [
    [0, trunkHeight + 1.35, 0, 1.35],
    [1.15 * spread, trunkHeight + 1.0, 0.1, 0.95],
    [-1.05 * spread, trunkHeight + 1.1, -0.2, 0.9],
    [0.35, trunkHeight + 0.6, 1.0, 0.8],
    [-0.2, trunkHeight + 1.9, 0.25, 0.8]
  ];
  for (const [x, y, z, r] of blobs) {
    const g = blob(r * spread, 1, 1);
    g.translate(x, y, z);
    parts.push({ geometry: g, material: 'blossom' });
  }
  return parts;
}

function palm({ height = 8, spread = 1 } = {}) {
  const parts = [];
  const segments = 5;
  let prev = new THREE.Vector3(0, 0, 0);
  for (let i = 1; i <= segments; i++) {
    const k = i / segments;
    const next = new THREE.Vector3(Math.sin(k * 1.1) * 0.75 * spread, height * k, Math.cos(k * 0.8) * 0.12);
    const radius = 0.24 * spread * (1 - k * 0.35);
    parts.push({ geometry: branch(prev, next, radius, 0.85, 6), material: 'bark' });
    prev = next;
  }
  const crown = prev.clone();
  const nut = blob(0.34 * spread, 0, 1);
  nut.translate(crown.x, crown.y, crown.z);
  parts.push({ geometry: nut, material: 'bark' });
  const fronds = 9;
  for (let i = 0; i < fronds; i++) {
    const angle = (i / fronds) * Math.PI * 2 + rand() * 0.2;
    const droop = 0.6 + rand() * 0.5;
    const len = (2.7 + rand() * 0.7) * spread;
    const frond = new THREE.ConeGeometry(0.42 * spread, len, 4, 1);
    // Lay the cone on its side, then bend it down around the crown.
    frond.rotateX(Math.PI / 2);
    frond.translate(0, 0, len / 2);
    frond.rotateX(droop);
    frond.rotateY(angle);
    frond.scale(1, 0.3, 1);
    frond.translate(crown.x, crown.y + 0.12, crown.z);
    parts.push({ geometry: frond, material: 'palmLeaf' });
  }
  return parts;
}

function rock({ radius = 1.2 } = {}) {
  const g = blob(radius, 1, 0.72);
  g.translate(0, radius * 0.4, 0);
  return [{ geometry: g, material: 'stone' }];
}

const BUILDS = {
  TreeRound: () => deciduous('leafRound'),
  TreeRoundTall: () => deciduous('leafRound', { height: 10.5, spread: 1.1, crown: 1.15 }),
  TreePine: () => pine({ height: 9.5 }),
  TreePineTall: () => pine({ height: 13, spread: 1.06 }),
  TreeSakura: () => sakura({ height: 6.4 }),
  TreeSakuraWide: () => sakura({ height: 5.2, spread: 1.35 }),
  Palm: () => palm({ height: 8.4 }),
  PalmTall: () => palm({ height: 10.2, spread: 1.1 }),
  Rock: () => rock({ radius: 1.3 }),
  RockBig: () => rock({ radius: 2.4 })
};

const builder = new GLBBuilder('synthrace props');
builder.material('bark', { baseColor: [0.23, 0.17, 0.13], metalness: 0, roughness: 0.92 });
builder.material('leafRound', { baseColor: [0.16, 0.45, 0.24], metalness: 0, roughness: 0.88 });
builder.material('pine', { baseColor: [0.09, 0.31, 0.26], metalness: 0, roughness: 0.9 });
builder.material('blossom', { baseColor: [0.92, 0.44, 0.62], metalness: 0, roughness: 0.85 });
builder.material('palmLeaf', { baseColor: [0.13, 0.42, 0.2], metalness: 0, roughness: 0.85 });
builder.material('stone', { baseColor: [0.3, 0.33, 0.4], metalness: 0, roughness: 0.95 });

for (const [name, build] of Object.entries(BUILDS)) {
  for (const { geometry, material } of build()) {
    builder.add(name, transformGeometry(geometry, {}), material);
  }
}

const glb = builder.serialize();
mkdirSync(new URL('../src/assets/', import.meta.url), { recursive: true });
writeFileSync(OUT, glb);
console.log(`props.glb written: ${(glb.length / 1024).toFixed(1)} KB · ${Object.keys(BUILDS).length} props`);
void cylinder;
