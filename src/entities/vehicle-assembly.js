// Builds a drivable instance of a generated car: the painted body, glass, trims
// and lamps as one group, plus one wheel assembly per axle corner so steering
// and spin are independent of the chassis. Wheels are authored centred on the
// axle in the GLB and carry their position in node extras, which this module
// applies with the right pivot (the old models baked position into the mesh,
// so a spin rotated the wheel around the car's centre line).
import * as THREE from 'three';

const WHEEL_NODES = ['FrontLeft', 'FrontRight', 'MidLeft', 'MidRight', 'RearLeft', 'RearRight'];
const isWheel = name => WHEEL_NODES.some(suffix => String(name).endsWith(`_${suffix}`));

export function hasCarModels(assets) {
  return Boolean(assets?.cars);
}

function meshesOf(node) {
  // A named group in the GLB holds one mesh node per material.
  const list = [];
  node.traverse(child => { if (child.isMesh) list.push(child); });
  return list;
}

// Instances share geometry and materials; clone only what a caller will tint.
export function buildCarBody(assets, model, { paint, accent } = {}) {
  const group = new THREE.Group();
  group.name = `${model}_body`;
  const source = assets?.cars?.getObjectByName(model);
  let paintMaterial = null;
  let accentMaterial = null;
  let tailMaterial = null;
  if (source) {
    for (const child of source.children) {
      if (isWheel(child.name)) continue;
      for (const mesh of meshesOf(child)) {
        const part = new THREE.Mesh(mesh.geometry, mesh.material);
        part.name = child.name;
        part.position.copy(mesh.position);
        part.quaternion.copy(mesh.quaternion);
        part.scale.copy(mesh.scale);
        const material = mesh.material;
        if (material?.name === 'paint') {
          part.material = paintMaterial ??= material.clone();
          if (paint) part.material.color.set(paint);
        } else if (material?.name === 'accent') {
          part.material = accentMaterial ??= material.clone();
          if (accent) part.material.color.set(accent).multiplyScalar(1.35);
        } else if (material?.name === 'brake') {
          part.material = tailMaterial ??= material.clone();
        }
        group.add(part);
      }
    }
  }
  return { group, paintMaterial, accentMaterial, tailMaterial };
}

export function buildWheelAssemblies(assets, model, { radius = 0.343 } = {}) {
  const wheels = [];
  const source = assets?.cars?.getObjectByName(model);
  if (!source) return wheels;
  for (const child of source.children) {
    if (!isWheel(child.name)) continue;
    const meta = child.userData ?? {};
    const base = child.name.slice(child.name.lastIndexOf('_') + 1);
    const steer = base.startsWith('Front');
    const spin = meta.spin ?? (base.endsWith('Left') ? 1 : -1);
    const outer = new THREE.Group();
    outer.name = `${child.name}_steer`;
    outer.position.set(meta.x ?? 0, meta.y ?? radius, meta.z ?? 0);
    outer.userData = { steer, spin, radius, wheelName: base };
    const inner = new THREE.Group();
    inner.name = `${child.name}_spin`;
    for (const mesh of meshesOf(child)) {
      const part = new THREE.Mesh(mesh.geometry, mesh.material.name === 'accent' ? mesh.material.clone() : mesh.material);
      part.name = mesh.name;
      inner.add(part);
    }
    outer.add(inner);
    outer.userData.inner = inner;
    wheels.push(outer);
  }
  return wheels;
}

export function applyWheelPose(wheel, { spin, steer = 0 }) {
  const inner = wheel.userData.inner;
  if (!inner) return;
  const direction = wheel.userData.spin ?? 1;
  inner.rotation.x = spin * direction;
  wheel.rotation.y = steer;
}

// A single car instance: body + wheels + lamps, ready to be dropped in a scene.
// The painted body lives under a chassis group so suspension roll and pitch
// tilt the car around its centre of mass, while the wheels stay planted.
export function createVehicle(assets, model, options = {}) {
  const root = new THREE.Group();
  root.name = `${model}_instance`;
  const body = buildCarBody(assets, model, options);
  const chassis = new THREE.Group();
  chassis.name = 'chassis';
  chassis.add(body.group);
  root.add(chassis);
  const wheels = buildWheelAssemblies(assets, model, options);
  for (const wheel of wheels) root.add(wheel);
  return { root, chassis, wheels, body };
}
