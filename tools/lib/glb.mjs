// Minimal glTF 2.0 / GLB writer for the in-repo asset pipeline.
//
// Cars and scenery are authored as procedural three.js geometry in Node, merged
// per node and per material, then serialised as a binary GLB. Keeping the format
// tiny and explicit means no exporter dependency and no surprise transforms:
// vertex data is baked into node space, so the runtime can clone meshes and
// re-parent wheels without reapplying a matrix stack.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const align4 = n => (n + 3) & ~3;

function withUv(geometry) {
  if (!geometry.attributes.uv) {
    const count = geometry.attributes.position.count;
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return geometry;
}

// Ensure indexed, normals present, uvs present, and only the attributes every
// primitive shares — mergeGeometries requires identical attribute sets.
export function normaliseGeometry(geometry) {
  let g = geometry;
  if (!g.index) {
    const count = g.attributes.position.count;
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(count).map((_, i) => i), 1));
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  withUv(g);
  const keep = ['position', 'normal', 'uv'];
  for (const name of Object.keys(g.attributes)) {
    if (!keep.includes(name)) g.deleteAttribute(name);
  }
  if (g.attributes.position.count > 65000 && g.index && g.index.array instanceof Uint16Array) {
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(g.index.array), 1));
  }
  return g;
}

export class GLBBuilder {
  constructor(generator = 'synthrace asset pipeline') {
    this.generator = generator;
    this.groups = new Map(); // node name -> { translation, rotation, scale, parts: Map(mat -> geometries[]) }
    this.materials = [];
    this.materialIndex = new Map();
  }

  material(name, def) {
    if (this.materialIndex.has(name)) return name;
    this.materialIndex.set(name, this.materials.length);
    this.materials.push({ name, ...def });
    return name;
  }

  child(parent, name) {
    const group = this.node(parent);
    group.children = group.children ?? [];
    if (!group.children.includes(name)) group.children.push(name);
  }

  node(name, transform = {}) {
    if (!this.groups.has(name)) {
      this.groups.set(name, {
        translation: transform.translation ?? [0, 0, 0],
        rotation: transform.rotation ?? [0, 0, 0, 1],
        scale: transform.scale ?? [1, 1, 1],
        extras: transform.extras,
        parts: new Map()
      });
    }
    return this.groups.get(name);
  }

  // geometry is in node-local space (matches the original three.js export
  // convention where the node only carries its placement).
  add(nodeName, geometry, materialName, transform = {}) {
    const node = this.node(nodeName, transform.node ?? {});
    if (transform.userData) node.extras = transform.userData;
    let g = geometry.clone();
    if (transform.position || transform.rotation || transform.scale) {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(...(transform.position ?? [0, 0, 0])),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...(transform.rotation ?? [0, 0, 0]))),
        new THREE.Vector3(...(transform.scale ?? [1, 1, 1]))
      );
      g.applyMatrix4(m);
    }
    g = normaliseGeometry(g);
    if (!node.parts.has(materialName)) node.parts.set(materialName, []);
    node.parts.get(materialName).push(g);
  }

  serialize() {
    const json = {
      asset: { generator: this.generator, version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [],
      meshes: [],
      materials: [],
      accessors: [],
      bufferViews: [],
      buffers: [],
      extensionsUsed: []
    };
    const chunks = [];
    let byteLength = 0;
    this.nodeIndices = new Map();
    const root = { name: 'Scene', children: [] };
    json.nodes.push(root);

    const pushView = (array, target) => {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      const pad = align4(byteLength) - byteLength;
      if (pad) chunks.push(new Uint8Array(pad));
      byteLength += pad;
      const view = { buffer: 0, byteOffset: byteLength, byteLength: bytes.byteLength };
      if (target) view.target = target;
      json.bufferViews.push(view);
      chunks.push(bytes.slice());
      byteLength += bytes.byteLength;
      return json.bufferViews.length - 1;
    };

    const pushAccessor = (array, type, componentType, count, target, minMax = false) => {
      const view = pushView(array, target);
      const accessor = {
        bufferView: view, componentType, count, type,
        ...(type === 'VEC3' && minMax ? {} : {})
      };
      if (minMax) {
        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < count; i++) {
          for (let k = 0; k < 3; k++) {
            const value = array[i * 3 + k];
            if (value < min[k]) min[k] = value;
            if (value > max[k]) max[k] = value;
          }
        }
        accessor.min = min;
        accessor.max = max;
      }
      json.accessors.push(accessor);
      return json.accessors.length - 1;
    };

    for (const material of this.materials) {
      const out = { name: material.name };
      if (material.baseColor) out.pbrMetallicRoughness = { baseColorFactor: [...material.baseColor, 1] };
      else out.pbrMetallicRoughness = { baseColorFactor: [1, 1, 1, 1] };
      if (material.metalness !== undefined) out.pbrMetallicRoughness.metallicFactor = material.metalness;
      if (material.roughness !== undefined) out.pbrMetallicRoughness.roughnessFactor = material.roughness;
      if (material.emissive) out.emissiveFactor = material.emissive;
      if (material.doubleSided) out.doubleSided = true;
      if (material.alphaMode) out.alphaMode = material.alphaMode;
      if (material.alpha !== undefined) out.pbrMetallicRoughness.baseColorFactor[3] = material.alpha;
      if (material.clearcoat) {
        out.extensions = { ...(out.extensions ?? {}), KHR_materials_clearcoat: {
          clearcoatFactor: material.clearcoat,
          clearcoatRoughnessFactor: material.clearcoatRoughness ?? 0.08
        } };
        if (!json.extensionsUsed.includes('KHR_materials_clearcoat')) json.extensionsUsed.push('KHR_materials_clearcoat');
      }
      if (material.unlit) {
        out.extensions = { ...(out.extensions ?? {}), KHR_materials_unlit: {} };
        if (!json.extensionsUsed.includes('KHR_materials_unlit')) json.extensionsUsed.push('KHR_materials_unlit');
      }
      json.materials.push(out);
    }

    // Pass 1: every named node becomes one node plus one child per material
    // part. Pass 2 links declared children by name, after all indices exist.
    for (const [nodeName, node] of this.groups) {
      const parts = [];
      let geometryIndex = 0;
      for (const [materialName, list] of node.parts) {
        if (!list.length) continue;
        const geometry = list.length === 1 ? list[0] : mergeGeometries(list, false);
        if (!geometry) throw new Error(`Could not merge ${nodeName}/${materialName}`);
        const position = geometry.attributes.position.array;
        const normal = geometry.attributes.normal.array;
        const uv = geometry.attributes.uv.array;
        let index = geometry.index.array;
        const maxIndex = geometry.attributes.position.count;
        if (maxIndex > 65535 && index instanceof Uint16Array) index = new Uint32Array(index);
        const p = pushAccessor(position, 'VEC3', 5126, geometry.attributes.position.count, 34962, true);
        const n = pushAccessor(normal, 'VEC3', 5126, geometry.attributes.normal.count, 34962);
        const t = pushAccessor(uv, 'VEC2', 5126, geometry.attributes.uv.count, 34962);
        const indices = index instanceof Uint32Array ? index : new Uint32Array(index);
        const i = pushAccessor(indices, 'SCALAR', 5125, indices.length, 34963);
        json.meshes.push({
          name: `${nodeName}_part${geometryIndex++}`,
          primitives: [{
            attributes: { POSITION: p, NORMAL: n, TEXCOORD_0: t },
            indices: i,
            material: this.materialIndex.get(materialName)
          }]
        });
        json.nodes.push({ name: `${nodeName}_part${json.meshes.length - 1}`, mesh: json.meshes.length - 1 });
        parts.push(json.nodes.length - 1);
      }
      const nodeDef = {
        name: nodeName,
        translation: node.translation,
        rotation: node.rotation,
        scale: node.scale,
        children: parts
      };
      if (node.extras) nodeDef.extras = node.extras;
      json.nodes.push(nodeDef);
      this.nodeIndices.set(nodeName, json.nodes.length - 1);
    }
    // Pass 2: group and scene nodes. Anything not claimed as a child by someone else
    // hangs off the scene root.
    const assigned = new Set();
    for (const node of this.groups.values()) {
      for (const child of node.children ?? []) assigned.add(child);
    }
    for (const [nodeName, node] of this.groups) {
      if (nodeName === 'Root') continue;
      const index = this.nodeIndices.get(nodeName);
      if (!node.children?.length) continue;
      json.nodes[index].children = [
        ...(json.nodes[index].children ?? []),
        ...node.children.filter(name => this.nodeIndices.has(name)).map(name => this.nodeIndices.get(name))
      ];
    }
    for (const [nodeName] of this.groups) {
      if (nodeName === 'Root') continue;
      if (!assigned.has(nodeName)) root.children.push(this.nodeIndices.get(nodeName));
    }
    // Descend the "Root" group first so everything it names stays high in the
    // hierarchy and the scene exposes friendly top-level nodes.
    if (this.groups.has('Root')) {
      const declared = (this.groups.get('Root').children ?? [])
        .filter(name => this.nodeIndices.has(name))
        .map(name => this.nodeIndices.get(name));
      root.children = [...declared, ...root.children.filter(index => !declared.includes(index))];
    }
    json.buffers.push({ byteLength });

    const jsonText = JSON.stringify(json);
    const jsonBytes = new TextEncoder().encode(jsonText);
    const jsonPad = align4(jsonBytes.length) - jsonBytes.length;
    const totalJson = jsonBytes.length + jsonPad;
    const binLength = align4(byteLength);
    const total = 12 + 8 + totalJson + 8 + binLength;

    const out = new ArrayBuffer(total);
    const view = new DataView(out);
    const bytes = new Uint8Array(out);
    view.setUint32(0, 0x46546c67, true); // glTF
    view.setUint32(4, 2, true);
    view.setUint32(8, total, true);
    view.setUint32(12, totalJson, true);
    view.setUint32(16, 0x4e4f534a, true); // JSON
    bytes.set(jsonBytes, 20);
    for (let i = jsonBytes.length; i < totalJson; i++) bytes[20 + i] = 0x20; // pad with spaces
    const binStart = 20 + totalJson;
    view.setUint32(binStart, binLength, true);
    view.setUint32(binStart + 4, 0x004e4942, true); // BIN
    let offset = binStart + 8;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return Buffer.from(out);
  }
}

export function writeFile(file, buffer) {
  const fs = require('node:fs');
  fs.mkdirSync(new URL('.', file), { recursive: true });
  fs.writeFileSync(file, buffer);
}

// ---- geometry helpers -------------------------------------------------------

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function transformGeometry(geometry, { position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1] }) {
  const m = new THREE.Matrix4().compose(
    V3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    V3(...scale)
  );
  return geometry.applyMatrix4(m);
}

// Loft a series of cross-sections into a closed hull.
// sections: [{ z, ring: [[x, y], ...] }] with identical ring lengths.
//
// Rings are built starting at the bottom centre and looping up the LEFT side
// to the roof and down the RIGHT side, i.e. clockwise when looking down the
// +z axis. A clockwise ring paired with sections advancing along +z makes the
// naive (a, b, c / b, d, c) winding face outward on every panel; do not
// "fix" it per quad or the smoothed normals tear into teeth.
export function loft(sections, { capStart = true, capEnd = true, uvScale = 1 } = {}) {
  const count = sections[0].ring.length;
  const positions = [];
  const uvs = [];
  const indices = [];
  sections.forEach((section, row) => {
    section.ring.forEach(([x, y], col) => {
      positions.push(x, y, section.z);
      uvs.push(col / (count - 1), (row / (sections.length - 1)) * uvScale);
    });
  });
  for (let row = 0; row < sections.length - 1; row++) {
    for (let col = 0; col < count; col++) {
      const next = (col + 1) % count;
      const a = row * count + col;
      const b = row * count + next;
      const c = (row + 1) * count + col;
      const d = (row + 1) * count + next;
      indices.push(a, b, c, b, d, c);
    }
  }
  const addCap = (section, front, row) => {
    const cx = section.ring.reduce((sum, p) => sum + p[0], 0) / count;
    const cy = section.ring.reduce((sum, p) => sum + p[1], 0) / count;
    const center = positions.length / 3;
    positions.push(cx, cy, section.z);
    uvs.push(0.5, front ? 0 : 1);
    for (let col = 0; col < count; col++) {
      const a = row * count + col;
      const b = row * count + (col + 1) % count;
      if (front) indices.push(center, b, a);
      else indices.push(center, a, b);
    }
  };
  if (capStart) addCap(sections[0], true, 0);
  if (capEnd) addCap(sections[sections.length - 1], false, sections.length - 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Assign normals analytically instead of averaging triangles.
//
// For every vertex, blend three planes — the ring tangent along the car (du),
// the ring tangent around the section (dv) and the vertical face normal — and
// average the *unit* normals. Folding in the face plane keeps hard creases
// (sills, shoulders) shaded as creases instead of collapsing to a 45° normal,
// while long smooth panels stay perfectly smooth.
export function smoothNormals(geometry, count) {
  const pos = geometry.attributes.position;
  const normal = new Float32Array(pos.count * 3);
  const index = geometry.index.array;
  const rows = Math.floor(pos.count / count);
  const p = (i) => [pos.getX(i), pos.getY(i), pos.getZ(i)];
  const unit = (n) => {
    const length = Math.hypot(n[0], n[1], n[2]) || 1;
    return [n[0] / length, n[1] / length, n[2] / length];
  };
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (i, n) => {
    normal[i * 3] += n[0];
    normal[i * 3 + 1] += n[1];
    normal[i * 3 + 2] += n[2];
  };
  // Area-weighted face plane per vertex (used for caps and band ends).
  const faceSum = new Float32Array(pos.count * 3);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    const pa = p(a), pb = p(b), pc = p(c);
    const n = cross(sub(pb, pa), sub(pc, pa));
    for (const i of [a, b, c]) {
      faceSum[i * 3] += n[0];
      faceSum[i * 3 + 1] += n[1];
      faceSum[i * 3 + 2] += n[2];
    }
  }
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < count; col++) {
      const i = row * count + col;
      const ringNext = row * count + (col + 1) % count;
      const ringPrev = row * count + (col - 1 + count) % count;
      const n = [];
      const face = faceSum[i * 3 + 0] === 0 ? null : unit([faceSum[i * 3], faceSum[i * 3 + 1], faceSum[i * 3 + 2]]);
      if (face) n.push(face);
      if (row > 0 && row < rows - 1) {
        const du = sub(p((row + 1) * count + col), p((row - 1) * count + col));
        const dv = sub(p(ringNext), p(ringPrev));
        const ring = unit(cross(du, dv));
        if (ring[0] || ring[1] || ring[2]) n.push(ring);
      }
      // combine; face plane counts double so creases stay crisp
      const sum = [0, 0, 0];
      for (const v of n) {
        const weight = v === n[0] ? 2 : 1;
        if (face && Math.abs(v[0] * face[0] + v[1] * face[1] + v[2] * face[2]) < 0.2) continue;
        sum[0] += v[0] * weight;
        sum[1] += v[1] * weight;
        sum[2] += v[2] * weight;
      }
      add(i, unit(sum));
    }
  }
  for (let i = 0; i < pos.count; i++) {
    const length = Math.hypot(normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]);
    if (!length) continue;
    normal[i * 3] /= length;
    normal[i * 3 + 1] /= length;
    normal[i * 3 + 2] /= length;
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  return geometry;
}

// Interpolate a keyframe curve: [[t, value], ...] with smoothstep easing.
export function keyCurve(keys) {
  const points = keys.slice().sort((a, b) => a[0] - b[0]);
  return t => {
    if (t <= points[0][0]) return points[0][1];
    if (t >= points[points.length - 1][0]) return points[points.length - 1][1];
    for (let i = 0; i < points.length - 1; i++) {
      const [t0, v0] = points[i];
      const [t1, v1] = points[i + 1];
      if (t >= t0 && t <= t1) {
        const k = (t - t0) / (t1 - t0);
        return v0 + (v1 - v0) * (k * k * (3 - 2 * k));
      }
    }
    return points[points.length - 1][1];
  };
}

export function roundedBox(w, h, d, radius = 0.02, segments = 1) {
  return new THREE.BoxGeometry(w, h, d, segments, segments, segments);
}

export function cylinder(rTop, rBottom, height, segments = 16, open = false) {
  return new THREE.CylinderGeometry(rTop, rBottom, height, segments, 1, open);
}

export function wedge(w, h, d) {
  // A box whose top face is narrower/shorter at one end, for spoilers/splitters.
  const g = new THREE.BoxGeometry(w, h, d, 1, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) {
      p.setX(i, p.getX(i) * 0.72);
      p.setZ(i, p.getZ(i) * 0.88);
    }
  }
  g.computeVertexNormals();
  return g;
}
