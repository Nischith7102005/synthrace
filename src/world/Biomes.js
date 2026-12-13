import * as THREE from 'three';
import { createSky } from './Sky.js';
import { Instances, plane, unlit } from './Instances.js';
import { glow, halo } from '../render/assets.js';

const span = 672;
const sides = [-1, 1];
const definitions = [
  { id: 'neotokyo', name: 'Neo-Tokyo', fog: 0x3b467b, tint: [1.22, 0.89, 1.06] },
  { id: 'sakura', name: 'Sakura Night', fog: 0x614168, tint: [1.55, 0.66, 0.98] },
  { id: 'coastal', name: 'Coastal Breeze', fog: 0x1b4d73, tint: [0.6, 1.13, 1.16] },
  { id: 'aurora', name: 'Pine Aurora', fog: 0x244953, tint: [0.44, 0.87, 0.68] },
  { id: 'crystal', name: 'Crystal Canyon', fog: 0x462c70, tint: [1.61, 0.56, 1.25] }
];

// Restrict the plane to one rectangle of a texture atlas without cloning textures.
function atlas(mesh, u, width) {
  const uv = mesh.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, u + width * (0.003 + 0.994 * uv.getX(i)));
  return mesh;
}

export class Biomes {
  constructor(scene, roadSystem, assets = {}) {
    this.scene = scene;
    this.roadSystem = roadSystem;
    this.sky = createSky(assets);
    scene.add(this.sky);
    this.biomeList = definitions;
    this.autoCycleTime = 75;
    this.autoCycleTimer = 0;
    this.autoCycleEnabled = true;
    this.time = 0;
    this.temp = new THREE.Object3D();
    this.tint = new THREE.Color();
    this.fog = new THREE.Color();
    this.layers = definitions.map(() => {
      const group = new THREE.Group();
      scene.add(group);
      return { group, pools: [], materials: new Map() };
    });
    this.addCity(assets);
    this.addSakura(assets);
    this.addCoast(assets);
    this.addForest(assets);
    this.addCrystals();
    for (const layer of this.layers) {
      layer.group.traverse(node => {
        if (!node.material) return;
        const mat = node.material;
        mat.transparent = true;
        mat.forceSinglePass = true;
        layer.materials.set(mat, mat.opacity);
      });
    }
    this.applyBiomeInstant(0);
  }

  // Populate each batch once. While driving only the instances that passed the
  // rear cutoff change. Inactive biomes catch up in one hop when re-enabled.
  pool(index, templates, items) {
    const layer = this.layers[index];
    const batches = templates.filter(Boolean).map(mesh => new Instances(layer.group, mesh, items.length));
    const pool = { batches, items };
    layer.pools.push(pool);
    for (let i = 0; i < items.length; i++) this.place(pool, i);
  }

  place(pool, index) {
    if (pool.place) return pool.place(index);
    const item = pool.items[index];
    const { z, x, y = 0, yaw = 0, w = 1, h = 1, d = 1, color, scale } = item;
    const temp = this.temp;
    this.roadSystem.place(temp, z, x);
    temp.position.y += y;
    temp.rotation.y += yaw;
    if (scale !== undefined) temp.scale.setScalar(scale);
    else temp.scale.set(w, h, d);
    for (const batch of pool.batches) {
      batch.put(index, temp);
      if (color) {
        batch.setColorAt(index, color);
        batch.instanceColor.needsUpdate = true;
      }
    }
  }

  addCity(assets) {
    // Seeded placement keeps the skyline stable across reloads and biome swaps.
    let seed = 721;
    const random = () => ((seed = seed * 16807 % 2147483647) - 1) / 2147483646;
    const blocks = [], tops = [];
    const signs = Array.from({ length: 8 }, () => []);
    const facade = new THREE.BoxGeometry(1, 1, 1);
    const uv = facade.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 1.55);
    const tower = new THREE.Mesh(facade, unlit(0xffffff, assets.glass));
    for (const side of sides) {
      for (let row = 0; row < 2; row++) {
        const count = row === 0 ? 20 : 13;
        for (let i = 0; i < count; i++) {
          const z = (3 - i) * span / count + (side < 0 ? 0 : -14) + random() * 6;
          const w = 13 + random() * 9 + 6 * row;
          const d = 17 + random() * 14;
          const h = 20 + random() * 13 + row * 19;
          const x = side * (20 + random() * 16 + w / 2 + row * 37);
          const color = new THREE.Color().setRGB(0.46 + random() * 0.52, 0.46 + random() * 0.42, 0.73 + random() * 0.42);
          blocks.push({ x, z, w, d, h, y: h / 2 - 16, color });
          tops.push({ x, z, w: w * 0.6, d: d * 0.68, h: 2.25, y: h - 15.05 });
          if (!row && i % 3 !== 2) {
            const num = (i + (side === 1 ? 5 : 0)) % signs.length;
            const scale = 1.75 + random() * 1.36;
            signs[num].push({ x: x - side * (w / 2 - 0.26), z: z + d * 0.5 + 0.25,
              y: Math.max(3.5, h - 20), w: scale, h: scale * 4, yaw: -side * 0.16 });
          }
        }
      }
    }
    this.pool(0, [tower], blocks);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(), unlit(0x131931));
    this.pool(0, [roof], tops);
    const neon = unlit(0xffffff, assets.neon);
    for (let i = 0; i < signs.length; i++) {
      const panel = atlas(plane(1, 1, neon, 0, 0, 0), i / signs.length, 1 / signs.length);
      this.pool(0, [panel], signs[i]);
    }
  }

  // Real 3D scenery instead of camera-facing cutouts. Each item keeps a kind
  // (which props.glb node it uses), a road-relative position and a scale; each
  // (kind, material) pair owns one InstancedMesh. Scrolling rewrites an item's
  // z when it passes the rear cutoff, then rebuilds that kind's matrices — a
  // handful of buffer uploads per second, not per frame.
  trees(assets, index, kinds, count, spread) {
    const layer = this.layers[index];
    const source = assets.props;
    if (!source) return;

    const items = [];
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      items.push({
        kind: kinds[i % kinds.length],
        x: side * (13.5 + Math.random() * spread),
        z: 126 - span * i / count + (Math.random() - 0.5) * (span / count) * 0.7,
        y: -2.1 - Math.random() * 0.5,
        yaw: Math.random() * Math.PI * 2,
        scale: 0.85 + Math.random() * 0.55,
        tint: 0.62 + Math.random() * 0.55
      });
    }
    const kindsUsed = [...new Set(items.map(item => item.kind))];
    const groups = [];
    for (const kind of kindsUsed) {
      const node = source.getObjectByName(kind);
      if (!node) continue;
      const entries = items.filter(item => item.kind === kind);
      const meshes = [];
      node.traverse(mesh => {
        if (!mesh.isMesh) return;
        mesh.updateWorldMatrix(true, false);
        const template = new THREE.Mesh(mesh.geometry, mesh.material.clone());
        template.matrixAutoUpdate = false;
        template.matrix.copy(mesh.matrixWorld);
        template.matrix.decompose(template.position, template.quaternion, template.scale);
        const batch = new Instances(layer.group, template, entries.length);
        meshes.push(batch);
      });
      const group = { entries, meshes };
      const place = () => {
        const temp = this.temp;
        for (let i = 0; i < entries.length; i++) {
          const item = entries[i];
          this.roadSystem.place(temp, item.z, item.x);
          temp.position.y += item.y;
          temp.rotation.y += item.yaw;
          temp.scale.multiplyScalar(item.scale);
          for (const mesh of meshes) {
            mesh.put(i, temp);
            mesh.setColorAt(i, this.tint.setScalar(item.tint));
          }
        }
        for (const mesh of meshes) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      };
      group.place = place;
      place();
      groups.push(group);
    }
    layer.propGroups = layer.propGroups ?? [];
    layer.propGroups.push({ items, groups });
  }

  fixture(assets, name) {
    const source = assets.fixtures?.getObjectByName(name);
    if (!source) return null;
    const mesh = source.clone();
    mesh.material = source.material.clone();
    return mesh;
  }

  addSakura(assets) {
    this.trees(assets, 1, ['TreeSakura', 'TreeSakuraWide', 'TreeRoundTall'], 44, 13);
    const gates = Array.from({ length: 4 }, (_, i) => ({ x: 0, z: -48 - i * span / 4 }));
    this.pool(1, [this.fixture(assets, 'Torii')], gates);
    const points = new Float32Array(220 * 3);
    for (let i = 0; i < points.length; i += 3) {
      points[i] = (Math.random() - 0.5) * 34;
      points[i + 1] = Math.random() * 19;
      points[i + 2] = 12 - Math.random() * 100;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(points, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({ color: 0xff90cc, size: 0.44, map: glow, depthWrite: false, toneMapped: false });
    this.petals = new THREE.Points(geo, mat);
    this.petals.layers.set(1);
    this.layers[1].group.add(this.petals);
  }

  addCoast(assets) {
    this.trees(assets, 2, ['Palm', 'PalmTall'], 40, 7);
    const group = this.layers[2].group;
    const ocean = new THREE.PlaneGeometry(1150, 1250);
    ocean.rotateX(-Math.PI / 2);
    this.ocean = new THREE.Mesh(ocean, new THREE.MeshStandardMaterial({
      color: 0x183661, roughness: 0.29, metalness: 0.57,
      bumpMap: assets.aggregate ?? null, bumpScale: 0.05
    }));
    const uv = ocean.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8, uv.getY(i) * 69);
    this.ocean.layers.set(1);
    group.add(this.ocean);
    const tower = this.fixture(assets, 'Beacon');
    const beam = new THREE.Mesh(new THREE.ConeGeometry(14, 178, 10, 1, true), unlit(0xffda92));
    beam.geometry.rotateX(Math.PI / 2).translate(0, 0, -89);
    beam.material.blending = THREE.AdditiveBlending;
    beam.material.opacity = 0.084;
    beam.material.depthWrite = false;
    beam.position.y = 33.56;
    const flare = halo(0xffcc78, 32);
    flare.position.y = 33.56;
    // Keep palms clear of the lighthouse terrace.
    for (const pool of this.layers[2].pools) {
      for (const item of pool.items) {
        const d = Math.hypot(item.x - 73, item.z + 202);
        if (d >= 34) continue;
        item.scale = 0.001;
        if (pool.place) for (let i = 0; i < pool.items.length; i++) pool.place(i);
      }
    }
    // A rock shelf under the lighthouse so it doesn't float on the water plane.
    const rock = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 7.2, 5.2, 9), unlit(0x1b2438));
    rock.geometry.rotateY(0.4);
    const shore = new THREE.Mesh(new THREE.CylinderGeometry(7.6, 9.4, 1.2, 9), unlit(0x2a3349));
    shore.position.y = 2.9;
    this.pool(2, [tower, beam, flareProxy(flare)], [{ z: -202, x: 73, y: -6 }]);
    this.pool(2, [rock, shore], [{ z: -202, x: 73, y: -7.55 }]);
    // Index from the end and register an updater so the rotating cone keeps
    // its animating local transform instead of flickering into the camera.
    this.towerBatches = this.layers[2].pools.at(-1).batches;
    this.beam = this.towerBatches.at(-2);
  }

  addForest(assets) {
    this.trees(assets, 3, ['TreePine', 'TreePineTall', 'TreeRound', 'TreeRoundTall', 'Rock', 'RockBig'], 210, 30);
    // Reuse the imported lamp model, but with a soft aurora-green cone.
    const group = this.layers[3].group;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.35, 7.4, 16, 1, true), unlit(0x93ffe2));
    Object.assign(cone.material, { transparent: true, opacity: 0.055, blending: THREE.AdditiveBlending, depthWrite: false });
    cone.geometry.rotateX(Math.PI).translate(0, -3.7, 0);
    const items = [];
    for (let i = 0; i < 7; i++) {
      items.push({ z: 126 - span * i / 7, x: i % 2 ? 9.63 : -9.63, y: 8.69, h: 1, w: i % 2 ? -1 : 1, d: 1 });
    }
    this.pool(3, [cone], items);
  }

  addCrystals() {
    const spike = new THREE.CylinderGeometry(0.81, 1, 1, 6);
    const position = spike.attributes.position;
    const colors = [];
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), z = position.getZ(i), top = position.getY(i) > 0;
      if (top && x === 0 && z === 0) position.setY(i, 0.79);
      const k = top ? 0.44 + 0.25 * Math.sin(i * 3.2) : 0.025;
      colors.push(k * (0.84 + x), k * 0.33, 1.72 * k);
    }
    spike.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const material = unlit(0xffffff);
    material.vertexColors = true;
    const mesh = new THREE.Mesh(spike, material);
    mesh.position.y = 0.37;
    mesh.rotation.z = 0.13;
    const items = [];
    for (let i = 0; i < 105; i++) {
      const width = 1.1 + Math.random() * 2.8;
      items.push({ x: (i % 2 ? -1 : 1) * (20 + Math.random() * 27), z: 132 - span * i / 105,
        w: width, h: 7 + Math.random() * 31, d: width, yaw: Math.random() * 6 });
    }
    this.pool(4, [mesh], items);
  }

  setBiome(index) {
    this.autoCycleTimer = 0;
    this.targetBiomeIndex = THREE.MathUtils.euclideanModulo(index, definitions.length);
    this.transitionProgress = 0;
  }

  nextBiome() { this.setBiome(this.currentBiomeIndex + 1); }
  getCurrentBiome() { return definitions[this.currentBiomeIndex]; }

  applyBiomeInstant(index) {
    this.currentBiomeIndex = this.targetBiomeIndex = index;
    this.transitionProgress = 1;
    this.blend(1);
  }

  blend(t) {
    const from = definitions[this.currentBiomeIndex];
    const to = definitions[this.targetBiomeIndex];
    const sky = this.sky.material.uniforms;
    this.scene.fog.color.setHex(from.fog).lerp(this.fog.setHex(to.fog), t);
    sky.tint.value.fromArray(from.tint).lerp(this.tint.fromArray(to.tint), t);
    for (let i = 0; i < this.layers.length; i++) {
      const layer = this.layers[i];
      const opacity = (i === this.currentBiomeIndex ? 1 - t : 0) + (i === this.targetBiomeIndex ? t : 0);
      layer.group.visible = opacity > 0;
      if (i === 0) sky.rural.value = 1 - opacity;
      if (i === 3) sky.aurora.value = opacity;
      if (i === 4) sky.cosmic.value = opacity;
      for (const [mat, base] of layer.materials) mat.opacity = base * opacity;
      // Spans with their own luminaires must not carry the city's streetlights.
      if (this.roadSystem.setLampsActive) this.roadSystem.setLampsActive(i, opacity > 0.001);
    }
  }

  update(dt, playerZ) {
    const dz = (this.lastZ ?? playerZ) - playerZ;
    this.lastZ = playerZ;
    this.time += dt;
    this.sky.material.uniforms.time.value = this.time;
    if (this.autoCycleEnabled && (this.autoCycleTimer += dt) >= this.autoCycleTime) this.nextBiome();
    if (this.transitionProgress < 1) {
      this.transitionProgress = Math.min(1, this.transitionProgress + dt / 2.4);
      this.blend(THREE.MathUtils.smoothstep(this.transitionProgress, 0, 1));
      if (this.transitionProgress === 1) this.currentBiomeIndex = this.targetBiomeIndex;
    }
    for (const layer of this.layers) {
      if (!layer.group.visible) continue;
      for (const pool of layer.pools) {
        for (let i = 0; i < pool.items.length; i++) {
          const item = pool.items[i];
          const passed = item.z - playerZ - 145;
          if (passed <= 0) continue;
          item.z -= Math.ceil(passed / span) * span;
          this.place(pool, i);
        }
      }
      // 3D props: move passed items once per frame, then rebuild only the
      // affected kinds' matrices.
      for (const { items, groups: propGroups } of layer.propGroups ?? []) {
        const dirty = new Set();
        for (const item of items) {
          const passed = item.z - playerZ - 150;
          if (passed <= 0) continue;
          item.z -= Math.ceil(passed / span) * span;
          dirty.add(item);
        }
        if (!dirty.size) continue;
        for (const group of propGroups) {
          if (!group.entries.some(item => dirty.has(item))) continue;
          group.place();
        }
      }
    }
    const x = this.roadSystem.getRoadCenterX(playerZ);
    const y = this.roadSystem.getRoadCenterY(playerZ);
    if (this.layers[2].group.visible) {
      this.ocean.position.set(0, y - 7.5, Math.round(playerZ / 625) * 625);
      this.place(this.layers[2].pools.at(-1), 0);
    }
    if (this.layers[1].group.visible) {
      this.petals.position.set(x, y, playerZ);
      const pos = this.petals.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        pos.setXYZ(i, pos.getX(i) + Math.sin(this.time * 1.8 + i) * dt * 2.5,
          (pos.getY(i) - dt * 2.2 + 19) % 19, (pos.getZ(i) + 88 + dz) % 100 - 88);
      }
      pos.needsUpdate = true;
    }
  }
}

function flareProxy(sprite) {
  const mesh = plane(sprite.scale.x, sprite.scale.y, unlit(sprite.material.color, glow), 0, sprite.position.y, 0);
  mesh.material.blending = THREE.AdditiveBlending;
  mesh.material.depthWrite = false;
  return mesh;
}
