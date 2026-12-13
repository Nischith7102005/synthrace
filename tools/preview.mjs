// Renders preview sheets of the generated GLBs without a GPU.
//
//   node tools/preview.mjs cars      → tools/previews/cars.png  (each model, two views)
//   node tools/preview.mjs props     → tools/previews/props.png
//
// It is a tiny z-buffer rasteriser: world-space triangles, a directional key
// light, a cool rim light and a per-material albedo. It exists so the asset
// pipeline can be checked visually in a headless environment.
import * as THREE from 'three';
import { readFileSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const isMain = !/probe=/.test(process.argv[1] ?? '') && import.meta.url.endsWith((process.argv[1] ?? '').split('/').pop());

const W = 620;
const H = 400;

export function loadGLB(path) {
  const buf = readFileSync(path);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString());
  const binStart = 20 + jsonLen + 8;
  // Some GLBs (meshopt-compressed ones) declare extensions this preview does
  // not decode; the generated assets are plain, so read the BIN chunk directly.
  const bin = buf.subarray(binStart);
  const readAccessor = index => {
    const accessor = json.accessors[index];
    const view = json.bufferViews[accessor.bufferView];
    const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type];
    const Type = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[accessor.componentType];
    const length = accessor.count * comps;
    return new Type(bin.buffer, bin.byteOffset + offset, length);
  };
  const nodes = [];
  const scene = { roots: json.scenes[json.scene].nodes, nodes: [] };
  const build = (index, parentMatrix, groupName) => {
    const node = json.nodes[index];
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(...(node.translation ?? [0, 0, 0])),
      new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
      new THREE.Vector3(...(node.scale ?? [1, 1, 1]))
    );
    const world = parentMatrix.clone().multiply(local);
    const name = node.name ?? '';
    if (node.mesh !== undefined) {
      const mesh = json.meshes[node.mesh];
      for (const primitive of mesh.primitives) {
        const position = readAccessor(primitive.attributes.POSITION);
        const normal = readAccessor(primitive.attributes.NORMAL);
        const indices = readAccessor(primitive.indices);
        const material = json.materials[primitive.material];
        const base = material.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
        nodes.push({
          name, group: groupName ?? name, world,
          position, normal, indices,
          color: base.slice(0, 3),
          materialName: material.name,
          metalness: material.pbrMetallicRoughness?.metallicFactor ?? 0,
          roughness: material.pbrMetallicRoughness?.roughnessFactor ?? 1,
          emissive: material.emissiveFactor,
          alpha: base[3]
        });
      }
    }
    for (const child of node.children ?? []) build(child, world, node.mesh === undefined ? groupName : node.name);
  };
  for (const root of scene.roots) build(root, new THREE.Matrix4());
  return { json, nodes };
}

export function rasterise(nodes, view, background) {
  for (const part of nodes) part.paint = view.paint ?? null;
  const width = W, height = H;
  const color = new Float32Array(width * height * 3);
  const depth = new Float32Array(width * height).fill(Infinity);
  for (let i = 0; i < width * height; i++) {
    color[i * 3] = background[0];
    color[i * 3 + 1] = background[1];
    color[i * 3 + 2] = background[2];
  }
  const eye = view.eye, target = view.target;
  const viewMatrix = new THREE.Matrix4().lookAt(eye, target, new THREE.Vector3(0, 1, 0));
  viewMatrix.setPosition(eye);
  const inv = viewMatrix.clone().invert();
  const project = p => {
    const v = p.clone().applyMatrix4(inv); // camera space
    const f = view.focal;
    return { x: width / 2 + (v.x / -v.z) * f, y: height / 2 - (v.y / -v.z) * f, z: -v.z };
  };
  const light = (view.light ?? new THREE.Vector3(0.55, 0.8, 0.35)).clone().normalize();
  const rim = new THREE.Vector3(-0.7, 0.25, -0.6).normalize();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (const part of nodes) {
    const matrix = part.world;
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
    const count = part.indices.length;
    for (let i = 0; i < count; i += 3) {
      const ia = part.indices[i], ib = part.indices[i + 1], ic = part.indices[i + 2];
      const pa = new THREE.Vector3(part.position[ia * 3], part.position[ia * 3 + 1], part.position[ia * 3 + 2]).applyMatrix4(matrix);
      const pb = new THREE.Vector3(part.position[ib * 3], part.position[ib * 3 + 1], part.position[ib * 3 + 2]).applyMatrix4(matrix);
      const pc = new THREE.Vector3(part.position[ic * 3], part.position[ic * 3 + 1], part.position[ic * 3 + 2]).applyMatrix4(matrix);
      const a = project(pa), b = project(pb), c = project(pc);
      if (a.z <= 0.05 || b.z <= 0.05 || c.z <= 0.05) continue;
      const minX = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
      const maxX = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
      const minY = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
      const maxY = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
      if (minX > maxX || minY > maxY) continue;
      const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if (Math.abs(area) < 1e-6) continue;
      // Per-vertex world normals: interpolate per pixel for smooth shading.
      const na = new THREE.Vector3(part.normal[ia * 3], part.normal[ia * 3 + 1], part.normal[ia * 3 + 2]).applyMatrix3(normalMatrix).normalize();
      const nb = new THREE.Vector3(part.normal[ib * 3], part.normal[ib * 3 + 1], part.normal[ib * 3 + 2]).applyMatrix3(normalMatrix).normalize();
      const nc = new THREE.Vector3(part.normal[ic * 3], part.normal[ic * 3 + 1], part.normal[ic * 3 + 2]).applyMatrix3(normalMatrix).normalize();
      const face = new THREE.Vector3().subVectors(pb, pa).cross(new THREE.Vector3().subVectors(pc, pa)).normalize();
      const center = new THREE.Vector3().addVectors(pa, pb).add(pc).multiplyScalar(1 / 3);
      const towardCam = new THREE.Vector3().subVectors(eye, center).normalize();
      if (face.dot(towardCam) < 0 && part.materialName !== 'glass' && process.env.NO_CULL !== '1') {
        // single-sided material: skip back faces
        continue;
      }
      const facing = Math.abs(face.dot(towardCam));
      let r = part.color[0], g = part.color[1], bl = part.color[2];
      if (part.paint) { r = part.paint[0]; g = part.paint[1]; bl = part.paint[2]; }
      if (part.emissive) {
        r = Math.max(r, part.emissive[0]) * 1.3;
        g = Math.max(g, part.emissive[1]) * 1.3;
        bl = Math.max(bl, part.emissive[2]) * 1.3;
      }
      const glassLike = part.materialName === 'glass';
      const gloss = part.roughness < 0.35 ? 1 : 0.3;
      const specRim = Math.pow(1 - facing, 4) * 0.16 * gloss;
      const d0 = 1 / a.z, d1 = 1 / b.z, d2 = 1 / c.z;
      const pxNormal = new THREE.Vector3();
      const half = new THREE.Vector3();
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const px = x + 0.5, py = y + 0.5;
          let w0 = ((b.x - px) * (c.y - py) - (c.x - px) * (b.y - py)) / area;
          let w1 = ((c.x - px) * (a.y - py) - (a.x - px) * (c.y - py)) / area;
          let w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const z = 1 / (w0 * d0 + w1 * d1 + w2 * d2);
          const index = y * width + x;
          if (z >= depth[index]) continue;
          depth[index] = z;
          pxNormal.set(
            na.x * w0 + nb.x * w1 + nc.x * w2,
            na.y * w0 + nb.y * w1 + nc.y * w2,
            na.z * w0 + nb.z * w1 + nc.z * w2
          ).normalize();
          const ambient = 0.16 + 0.1 * (pxNormal.y * 0.5 + 0.5);
          const key = Math.max(0, pxNormal.dot(light));
          const back = Math.max(0, pxNormal.dot(rim));
          const shade = ambient + key * (glassLike ? 0.5 : 0.86) + back * 0.26;
          half.copy(light).add(towardCam).normalize();
          const spec = Math.pow(Math.max(0, pxNormal.dot(half)), 34) * 0.5 * gloss;
          const sky = Math.pow(1 - Math.abs(pxNormal.y), 2) * 0.06;
          color[index * 3] = Math.min(1, r * shade + spec + specRim + sky * 0.5);
          color[index * 3 + 1] = Math.min(1, g * shade + spec + specRim * 1.2 + sky * 0.8);
          color[index * 3 + 2] = Math.min(1, bl * shade + spec + specRim * 1.6 + sky);
        }
      }
    }
  }
  return color;
}

function writePPM(path, width, height, color, gamma = 1 / 2.2) {
  const header = Buffer.from(`P6\n${width} ${height}\n255\n`);
  const body = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height * 3; i++) {
    body[i] = Math.round(Math.min(1, Math.max(0, Math.pow(color[i], gamma))) * 255);
  }
  writeFileSync(path, Buffer.concat([header, body]));
}

function sheet(tiles, cols, path) {
  // tiles: array of { color, label }
  const gap = 6;
  const width = cols * W + (cols + 1) * gap;
  const rows = Math.ceil(tiles.length / cols);
  const height = rows * H + (rows + 1) * gap;
  const canvas = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    canvas[i * 3] = 0.035; canvas[i * 3 + 1] = 0.05; canvas[i * 3 + 2] = 0.09;
  }
  tiles.forEach((tile, n) => {
    const tx = gap + (n % cols) * (W + gap);
    const ty = gap + Math.floor(n / cols) * (H + gap);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const src = (y * W + x) * 3;
        const dst = ((ty + y) * width + tx + x) * 3;
        canvas[dst] = tile.color[src];
        canvas[dst + 1] = tile.color[src + 1];
        canvas[dst + 2] = tile.color[src + 2];
      }
    }
  });
  const ppm = path.replace(/\.png$/, '.ppm');
  writePPM(ppm, width, height, canvas);
  execFileSync('convert', [ppm, path]);
  unlinkSync(ppm);
  console.log('wrote', path);
}

const mode = globalThis.__PREVIEW_MODE__ ?? process.argv[2] ?? 'cars';

if (mode === 'cars') {
  const { json, nodes } = loadGLB(fileURLToPath(new URL('../src/assets/cars.glb', import.meta.url)));
  const models = [...new Set(nodes.map(n => n.group))].filter(name => !name.endsWith('Left') && !name.endsWith('Right') && !name.endsWith('Mid') && name !== 'Root');
  const names = [...new Set(models.map(m => m.split('_')[0]))];
  const palette = {
    Coupe: [0.62, 0.72, 0.9], Saloon: [0.9, 0.1, 0.24], Tourer: [0.06, 0.62, 0.9], Van: [0.95, 0.72, 0.2],
    Hatch: [0.42, 0.95, 0.36], Muscle: [0.95, 0.32, 0.04], Supercar: [0.98, 0.74, 0.06], Hyper: [0.6, 0.06, 0.95],
    Roadster: [0.95, 0.22, 0.12], Baja: [0.82, 0.66, 0.38], Leviathan: [0.45, 0.51, 0.56], Interceptor: [0.92, 0.95, 1.0]
  };
  const tiles = [];
  for (const model of names) {
    const parts = nodes.filter(n => n.group.startsWith(model) && (!process.env.ONLY || n.name.includes(process.env.ONLY)));
    for (const view of ['front34', 'rear34']) {
      const eye = view === 'front34' ? new THREE.Vector3(4.3, 2.1, -5.2) : new THREE.Vector3(-4.1, 2.2, 5.1);
      const color = rasterise(parts, { eye, target: new THREE.Vector3(0, 0.62, 0), focal: 520, paint: palette[model] }, [0.05, 0.07, 0.13]);
      tiles.push({ color, label: `${model} ${view}` });
    }
  }
  sheet(tiles, 2, fileURLToPath(new URL('./previews/cars.png', import.meta.url)));
  void json;
}

if (mode === 'props') {
  const { nodes } = loadGLB(fileURLToPath(new URL('../src/assets/props.glb', import.meta.url)));
  const names = [...new Set(nodes.map(n => n.group))];
  const tiles = [];
  for (const name of names) {
    const parts = nodes.filter(n => n.group === name);
    const color = rasterise(parts, { eye: new THREE.Vector3(7.5, 6.5, 9.5), target: new THREE.Vector3(0, 4.4, 0), focal: 440 }, [0.05, 0.08, 0.09]);
    tiles.push({ color, label: name });
  }
  sheet(tiles, 2, fileURLToPath(new URL('./previews/props.png', import.meta.url)));
}
