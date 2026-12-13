// Generates src/assets/cars.glb — the whole Synthrace garage.
//
//   node tools/build-cars.mjs
//
// Each design in tools/cars/designs.mjs becomes a node group:
//   <Model>            painted body shell
//   <Model>_glass      greenhouse glass (clearcoat tinted)
//   <Model>_trim       black plastics, splitter, diffuser, mirrors
//   <Model>_metal      rims / chrome
//   <Model>_light      head- and tail-lamps (emissive-feeling whites)
//   <Model>_brake      tail lamp lenses (the runtime pulses these)
//   <Model>_accent     glow strip / stripes / police livery accents
// and four wheel nodes named <Model>_FrontLeft … so the runtime can steer and
// spin them independently.
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GLBBuilder, loft, transformGeometry, cylinder, smoothNormals } from './lib/glb.mjs';
import { DESIGNS, WHEEL, sectionsOf } from './cars/designs.mjs';

const OUT = fileURLToPath(new URL('../src/assets/cars.glb', import.meta.url));

const colors = {
  paint: [0.55, 0.64, 0.84],
  glass: [0.02, 0.025, 0.035],
  trim: [0.022, 0.026, 0.036],
  metal: [0.62, 0.66, 0.72],
  light: [1.35, 1.45, 1.6],
  brake: [0.62, 0.015, 0.03],
  accent: [0.35, 0.75, 1.0]
};

function buildWheelGeometry(radius, width, rimRadius, spokes = 5) {
  const parts = [];
  const tire = cylinder(radius, radius, width, 26, true);
  tire.rotateZ(Math.PI / 2);
  parts.push(tire);
  for (const side of [-1, 1]) {
    const wall = new THREE.RingGeometry(rimRadius + 0.008, radius * 0.992, 26, 1);
    wall.rotateY(side * Math.PI / 2);
    wall.translate(side * width * 0.5, 0, 0);
    parts.push(wall);
  }
  // Dish: barrel, then five V-spokes on both faces plus a hub cap.
  for (const side of [-1, 1]) {
    const barrel = cylinder(rimRadius, rimRadius, 0.045, 24, true);
    barrel.rotateZ(Math.PI / 2);
    barrel.translate(side * (width * 0.5 - 0.02), 0, 0);
    parts.push(barrel);
    const lip = cylinder(rimRadius + 0.012, rimRadius + 0.012, 0.02, 24, false);
    lip.rotateZ(Math.PI / 2);
    lip.translate(side * (width * 0.5 - 0.012), 0, 0);
    parts.push(lip);
    const face = new THREE.CircleGeometry(rimRadius - 0.02, 24);
    face.rotateY(side * Math.PI / 2);
    face.translate(side * (width * 0.5 - 0.05), 0, 0);
    parts.push(face);
    for (let i = 0; i < spokes; i++) {
      const angle = (i / spokes) * Math.PI * 2;
      const spoke = new THREE.BoxGeometry(0.028, rimRadius * 0.92, 0.05);
      spoke.translate(0, rimRadius * 0.46, 0);
      spoke.rotateX(angle);
      spoke.translate(side * (width * 0.5 - 0.015), 0, 0);
      parts.push(spoke);
    }
    const hub = cylinder(0.062, 0.062, 0.03, 14, false);
    hub.rotateZ(Math.PI / 2);
    hub.translate(side * (width * 0.5 + 0.004), 0, 0);
    parts.push(hub);
  }
  return parts;
}

function addWheels(builder, model, design) {
  const wheel = design.wheels;
  const [rearZ, midZ, frontZ] = design.axles ?? [design.wheelbase / 2, 0, -design.wheelbase / 2];
  const axles = design.axles ? [frontZ, midZ, rearZ] : [frontZ, rearZ];
  const names = axles.length === 3 ? ['Front', 'Mid', 'Rear'] : ['Front', 'Rear'];
  for (let axle = 0; axle < axles.length; axle++) {
    for (const side of [-1, 1]) {
      const name = `${model}_${names[axle]}${side < 0 ? 'Left' : 'Right'}`;
      const y = wheel.radius + (design.archLift ?? 0);
      const x = side * (design.track / 2 + wheel.width * 0.1);
      // Geometry stays centred on the axle; the runtime wheel assembly carries
      // the position so steering, camber and spin all pivot correctly.
      const meta = { userData: { x, y, z: axles[axle], side, spin: -side } };
      for (const part of buildWheelGeometry(wheel.radius, wheel.width, wheel.rim)) {
        builder.add(name, part, 'wheel', meta);
      }
      const ring = new THREE.TorusGeometry(wheel.rim * 0.86, 0.012, 6, 30);
      ring.rotateY(Math.PI / 2);
      ring.translate(side * (wheel.width * 0.215), 0, 0);
      builder.add(name, ring, 'accent', meta);
    }
  }
  return axles;
}

function addDetails(builder, model, design) {
  const d = design.details ?? [];
  const half = design.width / 2;
  const L = design.length;
  const add = (name, geo, mat, transform) => builder.add(name, geo, mat, transform);
  if (d.includes('splitter')) {
    const g = new THREE.BoxGeometry(design.width * 0.92, 0.05, 0.32);
    add(`${model}_trim`, g, 'trim', { position: [0, 0.16 + (design.ride ?? 0), -L / 2 + 0.1], rotation: [0.06, 0, 0] });
  }
  if (d.includes('diffuser')) {
    const g = new THREE.BoxGeometry(design.width * 0.7, 0.09, 0.42);
    add(`${model}_trim`, g, 'trim', { position: [0, 0.19 + (design.ride ?? 0), L / 2 - 0.16], rotation: [-0.12, 0, 0] });
    for (let i = -2; i <= 2; i++) {
      const fin = new THREE.BoxGeometry(0.02, 0.13, 0.4);
      add(`${model}_trim`, fin, 'trim', { position: [i * 0.16, 0.22 + (design.ride ?? 0), L / 2 - 0.18] });
    }
  }
  if (d.includes('sideIntake')) {
    for (const side of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.03, 0.2, 0.72);
      add(`${model}_trim`, g, 'trim', { position: [side * (half - 0.01), 0.5, 0.15], rotation: [0, 0, 0] });
    }
  }
  if (d.includes('vent')) {
    for (let i = 0; i < 6; i++) {
      const g = new THREE.BoxGeometry(0.5, 0.02, 0.05);
      add(`${model}_trim`, g, 'trim', { position: [0, 0.265 + i * 0.005 - 0.76, -L / 2 + 0.62 + i * 0.09], rotation: [0.06, 0, 0] });
    }
  }
  if (d.includes('hoodScoop')) {
    const g = new THREE.BoxGeometry(0.52, 0.09, 0.5);
    add(`${model}_trim`, g, 'trim', { position: [0, 0.83, -L / 2 + 1.05] });
  }
  if (d.includes('splitter') || d.includes('raceIntake')) {
    const intake = new THREE.BoxGeometry(design.width * 0.5, 0.11, 0.06);
    add(`${model}_trim`, intake, 'trim', { position: [0, 0.3, -L / 2 + 0.14] });
  }
  if (d.includes('exposedIntake')) {
    const g = new THREE.BoxGeometry(design.width * 0.32, 0.1, 0.1);
    add(`${model}_trim`, g, 'trim', { position: [0, 0.98, L / 2 - 0.34] });
  }
  if (d.includes('mirrors')) {
    for (const side of [-1, 1]) {
      const stalk = new THREE.BoxGeometry(0.11, 0.03, 0.03);
      add(`${model}_trim`, stalk, 'trim', { position: [side * (half - 0.05), 0.84, design.stalkZ ?? 0.52], rotation: [0, side * 0.3, 0] });
      const pod = new THREE.BoxGeometry(0.07, 0.09, 0.19);
      add(`${model}_trim`, pod, 'trim', { position: [side * (half + 0.045), 0.855, design.stalkZ ?? 0.52], rotation: [0.04, side * 0.08, 0] });
      const face = new THREE.PlaneGeometry(0.13, 0.06);
      face.rotateY(side * -Math.PI / 2);
      add(`${model}_glass`, face, 'glass', { position: [side * (half + 0.082), 0.855, design.stalkZ ?? 0.52] });
    }
  }
  if (d.includes('exhausts')) {
    const count = design.quad ? 4 : 2;
    for (let i = 0; i < count; i++) {
      const x = design.quad ? (i < 2 ? -1 : 1) * (0.32 + (i % 2) * 0.14) : (i === 0 ? -1 : 1) * 0.34;
      const pipe = cylinder(0.05, 0.055, 0.09, 12, false);
      pipe.rotateX(Math.PI / 2);
      add(`${model}_metal`, pipe, 'metal', { position: [x, 0.25 + (design.ride ?? 0), L / 2 - 0.05] });
    }
  }
  if (d.includes('bullbar') || d.includes('pushbar')) {
    const rail = new THREE.BoxGeometry(design.width * 0.78, 0.09, 0.09);
    add(`${model}_metal`, rail, 'metal', { position: [0, 0.62 + (design.ride ?? 0), -L / 2 - 0.06] });
    const rail2 = new THREE.BoxGeometry(design.width * 0.7, 0.08, 0.08);
    add(`${model}_metal`, rail2, 'metal', { position: [0, 0.85 + (design.ride ?? 0), -L / 2 - 0.06] });
    for (let i = -2; i <= 2; i++) {
      const bar = new THREE.BoxGeometry(0.045, 0.5, 0.045);
      add(`${model}_metal`, bar, 'metal', { position: [i * (design.width * 0.17), 0.66 + (design.ride ?? 0), -L / 2 - 0.07] });
    }
  }
  if (d.includes('lightBar')) {
    const bar = new THREE.BoxGeometry(design.width * 0.56, 0.09, 0.06);
    add(`${model}_light`, bar, 'light', { position: [0, 1.06 + (design.ride ?? 0), -L / 2 + 0.02] });
  }
  if (d.includes('roofLights')) {
    // Sits on the roof crown, not floating above it.
    const bar = new THREE.BoxGeometry(design.width * 0.46, 0.1, 0.12);
    add(`${model}_light`, bar, 'light', { position: [0, design.roofLightsY ?? 1.6, -L / 2 + 0.62] });
    for (const side of [-1, 1]) {
      const pod = new THREE.BoxGeometry(0.09, 0.07, 0.09);
      add(`${model}_trim`, pod, 'trim', { position: [side * design.width * 0.2, (design.roofLightsY ?? 1.6) - 0.085, -L / 2 + 0.62] });
    }
  }
  if (d.includes('policeLights')) {
    const bar = new THREE.BoxGeometry(1.1, 0.09, 0.24);
    add(`${model}_accent`, bar, 'accent', { position: [0, 1.26, 0.05] });
  }
  if (d.includes('spareWheel')) {
    const spare = cylinder(WHEEL.radius + 0.13, WHEEL.radius + 0.13, 0.24, 20, false);
    spare.rotateX(Math.PI / 2);
    add(`${model}_trim`, spare, 'trim', { position: [0, 1.02, L / 2 - 0.02], rotation: [0.08, 0, 0] });
    const mount = new THREE.BoxGeometry(0.16, 0.5, 0.06);
    add(`${model}_metal`, mount, 'metal', { position: [0, 0.72, L / 2 - 0.04] });
  }
  if (d.includes('sideSteps')) {
    for (const side of [-1, 1]) {
      const step = new THREE.BoxGeometry(0.26, 0.06, 2.6);
      add(`${model}_metal`, step, 'metal', { position: [side * (half - 0.02), 0.4, 0.1] });
    }
  }
  if (d.includes('sideStripe')) {
    for (const side of [-1, 1]) {
      const stripe = new THREE.BoxGeometry(0.012, 0.07, L * 0.62);
      add(`${model}_accent`, stripe, 'accent', { position: [side * (half + 0.002), 0.62, 0.1] });
    }
  }
  if (d.includes('racingStripe')) {
    for (const x of [-0.22, 0.22]) {
      const stripe = new THREE.BoxGeometry(0.13, 0.012, L * 0.86);
      add(`${model}_accent`, stripe, 'accent', { position: [x, design.stripeY ?? 0.9, 0] });
    }
  }
  if (d.includes('roofRail')) {
    for (const side of [-1, 1]) {
      const rail = new THREE.BoxGeometry(0.05, 0.045, 2.1);
      add(`${model}_metal`, rail, 'metal', { position: [side * (half - 0.22), 1.3, 0.35] });
    }
  }
  if (d.includes('rollHoop')) {
    for (const side of [-1, 1]) {
      const hoop = new THREE.TorusGeometry(0.34, 0.035, 8, 18, Math.PI);
      hoop.rotateZ(0);
      add(`${model}_metal`, hoop, 'metal', { position: [side * 0.42, 0.82, 0.5], rotation: [0, 0, side * 0.03] });
    }
  }
  if (d.includes('wheelArch')) {
    // Dark arch surrounds break the body silhouette over each wheel.
    const axles = design.axles ?? [design.wheelbase / 2, -design.wheelbase / 2];
    for (const axle of axles) {
      for (const side of [-1, 1]) {
        const arch = new THREE.TorusGeometry(design.wheels.radius + 0.09, 0.035, 6, 18, Math.PI);
        arch.rotateY(side * -Math.PI / 2);
        arch.rotateZ(0);
        add(`${model}_trim`, arch, 'trim', {
          position: [side * (half - 0.005), design.wheels.radius + (design.archLift ?? 0), axle]
        });
      }
    }
  }
  if (d.includes('fenderFlare')) {
    for (const side of [-1, 1]) {
      const flare = new THREE.BoxGeometry(0.1, 0.1, design.length * 0.92);
      add(`${model}_trim`, flare, 'trim', { position: [side * (half + 0.02), 0.62 + (design.ride ?? 0), 0] });
    }
  }
}

function addSpoiler(builder, model, design) {
  const s = design.spoiler;
  if (!s) return;
  const L = design.length;
  const y = s.lift + (design.spoilerY ?? 0.86);
  if (s.style === 'lip' || s.style === 'ducktail') {
    const g = new THREE.BoxGeometry(s.width, 0.045, s.style === 'lip' ? 0.2 : 0.3);
    builder.add(`${model}_trim`, g, 'trim', {
      position: [0, y, L / 2 - 0.12], rotation: [s.style === 'ducktail' ? -0.16 : -0.08, 0, 0]
    });
    return;
  }
  if (s.style === 'roof') {
    const g = new THREE.BoxGeometry(s.width, 0.14, 0.2);
    builder.add(`${model}_trim`, g, 'trim', { position: [0, y + 0.1, L / 2 - 0.34] });
    return;
  }
  // wing / swan neck
  const g = new THREE.BoxGeometry(s.width, 0.045, 0.42);
  builder.add(`${model}_trim`, g, 'trim', { position: [0, y, L / 2 - 0.28], rotation: [-0.1, 0, 0] });
  for (const side of [-1, 1]) {
    const mount = new THREE.BoxGeometry(0.05, s.style === 'swan' ? 0.26 : 0.16, 0.12);
    builder.add(`${model}_metal`, mount, 'metal', {
      position: [side * (s.width / 2 - 0.1), y - (s.style === 'swan' ? 0.12 : 0.08), L / 2 - 0.3]
    });
  }
  if (s.style === 'wing') {
    for (const side of [-1, 1]) {
      const endplate = new THREE.BoxGeometry(0.02, 0.14, 0.44);
      builder.add(`${model}_trim`, endplate, 'trim', { position: [side * s.width / 2, y + 0.01, L / 2 - 0.28] });
    }
  }
}

function addLights(builder, model, design) {
  const L = design.length;
  const lights = design.lights;
  const front = lights.front;
  const rear = lights.rear;
  const addPair = (spec, frontSide) => {
    const [sx, sy, sz] = spec.size;
    const y = spec.y;
    const z = frontSide ? -Math.abs(spec.z) : Math.abs(spec.z);
    for (const side of [-1, 1]) {
      const x = (spec.x ?? 0.55) * side;
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      if (spec.shape === 'round') {
        const lens = new THREE.CylinderGeometry(sx / 2, sx / 2, sz, 18);
        lens.rotateX(Math.PI / 2);
        builder.add(frontSide ? `${model}_light` : `${model}_brake`, lens, frontSide ? 'light' : 'brake', { position: [x, y, z] });
      } else if (spec.shape === 'blade') {
        const blade = new THREE.BoxGeometry(sx, sy, sz);
        blade.rotateZ(side * -0.06);
        builder.add(`${model}_light`, blade, 'light', { position: [x, y, z], rotation: [0, 0, 0] });
      } else if (spec.shape === 'bar') {
        // single continuous bar across the nose/tail
        const bar = new THREE.BoxGeometry(sx, sy, sz);
        builder.add(frontSide ? `${model}_light` : `${model}_brake`, bar, frontSide ? 'light' : 'brake', { position: [0, y, z] });
        return;
      } else {
        builder.add(frontSide ? `${model}_light` : `${model}_brake`, geo, frontSide ? 'light' : 'brake', { position: [x, y, z] });
      }
      if (frontSide) {
        const inner = new THREE.BoxGeometry(sx * 0.7, sy * 0.7, sz * 0.6);
        builder.add(`${model}_light`, inner, 'light', { position: [x, y, z + sz * 0.2] });
      }
    }
  };
  addPair(front, true);
  addPair(rear, false);
  if (rear.halo) {
    // A soft glow plane behind the lens reads as a lit lamp at distance.
    const glowMat = 'glow';
    builder.material(glowMat, { baseColor: [1, 0.15, 0.25], unlit: true, doubleSided: true });
    const w = rear.shape === 'bar' ? rear.size[0] : rear.size[0] * 2;
    const glow = new THREE.PlaneGeometry(w * 1.12, (rear.size[1] ?? 0.1) * 5.5);
    builder.add(`${model}_brake`, glow, glowMat, { position: [0, rear.y, Math.abs(rear.z) + 0.012] });
  }
  const plate = new THREE.PlaneGeometry(0.4, 0.1);
  builder.add(`${model}_light`, plate, 'plate', { position: [0, lights.front.y - 0.1, -L / 2 - 0.002], rotation: [0, Math.PI, 0] });
}

function addGreenhouse(builder, model, design) {
  const [start, end] = design.greenhouse;
  // 1:1 with the body sections so glass and paint share the exact same rails.
  const samples = design.samples;
  const all = sectionsOf(design, 'glass');
  const glass = [];
  for (let i = Math.round(start * samples); i <= Math.round(end * samples); i++) {
    glass.push({ z: all[i].z, ring: all[i].ring });
  }
  const mesh = smoothNormals(fixCaps(loft(glass, { capStart: false, capEnd: false })), glass[0].ring.length);
  builder.add(`${model}_glass`, mesh, 'glass');
}

// Flip any triangle whose winding disagrees with the vertex normals (cap fans
// of lofts and cylinder ends), then re-smooth so panels stay clean.
function fixCaps(geometry) {
  const pos = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const index = geometry.index.array;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    const ax = pos.getX(a), ay = pos.getY(a), az = pos.getZ(a);
    const ux = pos.getX(b) - ax, uy = pos.getY(b) - ay, uz = pos.getZ(b) - az;
    const vx = pos.getX(c) - ax, vy = pos.getY(c) - ay, vz = pos.getZ(c) - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const stored = normal.getX(a) + normal.getX(b) + normal.getX(c);
    const storedY = normal.getY(a) + normal.getY(b) + normal.getY(c);
    const storedZ = normal.getZ(a) + normal.getZ(b) + normal.getZ(c);
    if (nx * stored + ny * storedY + nz * storedZ < 0) {
      index[t + 1] = c;
      index[t + 2] = b;
    }
  }
  geometry.index.needsUpdate = true;
  return geometry;
}

function buildCar(builder, name) {
  const design = DESIGNS[name];
  if (!design) throw new Error(`No design for ${name}`);
  // Body shell
  const sections = sectionsOf(design, 'shell');
  const shell = smoothNormals(fixCaps(loft(sections, { capStart: true, capEnd: true })), sections[0].ring.length);
  builder.add(`${model(name)}_paint`, shell, 'paint');
  // Greenhouse (skip open-top roadster's low windscreen band)
  addGreenhouse(builder, name, design);
  addSpoiler(builder, name, design);
  addDetails(builder, name, design);
  addLights(builder, name, design);
  addWheels(builder, name, design);
}

const model = m => m;

const builder = new GLBBuilder('synthrace car designer');
builder.node('Cars');
builder.material('paint', {
  baseColor: colors.paint, metalness: 0.55, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.05
});
builder.material('glass', {
  baseColor: colors.glass, metalness: 0.15, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02
});
builder.material('trim', { baseColor: colors.trim, metalness: 0.3, roughness: 0.55 });
builder.material('metal', { baseColor: colors.metal, metalness: 0.95, roughness: 0.24 });
builder.material('wheel', { baseColor: [0.028, 0.03, 0.036], metalness: 0.25, roughness: 0.72 });
builder.material('light', { baseColor: colors.light, emissive: colors.light.map(v => v * 0.5), unlit: true });
builder.material('brake', { baseColor: colors.brake, emissive: colors.brake, unlit: true });
builder.material('accent', { baseColor: colors.accent, emissive: colors.accent.map(v => v * 0.7), unlit: true });
builder.material('plate', { baseColor: [0.85, 0.86, 0.9], metalness: 0, roughness: 0.5 });

// Each model is also grouped under an empty assembly node so the runtime can
// fetch a whole vehicle (body + wheels) with one getObjectByName(model).
const partsOf = new Map();
for (const name of Object.keys(DESIGNS)) {
  buildCar(builder, name);
  partsOf.set(name, [
    `${name}_paint`, `${name}_glass`, `${name}_trim`, `${name}_metal`,
    `${name}_light`, `${name}_brake`, `${name}_accent`,
    `${name}_FrontLeft`, `${name}_FrontRight`, `${name}_MidLeft`, `${name}_MidRight`,
    `${name}_RearLeft`, `${name}_RearRight`
  ].filter(part => builder.groups.has(part)));
}
const root = builder.node('Root');
root.children = [];
for (const [name, parts] of partsOf) {
  const assembly = builder.node(name);
  assembly.children = parts;
  root.children.push(name);
}

const glb = builder.serialize();
mkdirSync(new URL('../src/assets/', import.meta.url), { recursive: true });
writeFileSync(OUT, glb);
console.log(`cars.glb written: ${(glb.length / 1024).toFixed(1)} KB · ${Object.keys(DESIGNS).length} vehicles`);
void transformGeometry;
