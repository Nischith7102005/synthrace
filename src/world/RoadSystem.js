import * as THREE from 'three';
import { asphaltMaterial } from '../render/Asphalt.js';
import { glow } from '../render/assets.js';
import { Instances, plane, unlit } from './Instances.js';

// The deck and retaining walls share the same cross-sections, including the exact
// end vertices of adjoining chunks. Only the recycled chunk needs a buffer update.
function ribbon(profile, length, material) {
  const rows = length / 4;
  const cols = profile.length;
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array((rows + 1) * cols * 3), 3);
  const uv = [];
  const indices = [];
  for (let row = 0; row <= rows; row++) {
    const d = row * length / rows;
    for (let col = 0; col < cols; col++) {
      const [x, , v] = profile[col];
      if (v === undefined) uv.push(x, d);
      else uv.push(d / 6, v);
      const i = row * cols + col;
      if (col + 1 < cols && row < rows) indices.push(i, i + 1, i + cols, i + cols, i + 1, i + cols + 1);
    }
  }
  geometry.setAttribute('position', position.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.layers.set(1); // road itself is excluded from the reflection camera
  return {
    mesh,
    bend(road, start) {
      for (let row = 0; row <= rows; row++) {
        const dz = -row * length / rows;
        const z = start + dz;
        const x = road.getRoadCenterX(z);
        const y = road.getRoadCenterY(z);
        const a = road.getRoadAngle(z);
        for (let col = 0; col < cols; col++) {
          const [offset, height] = profile[col];
          position.setXYZ(row * cols + col, x + offset * Math.cos(a), y + height, dz - offset * Math.sin(a));
        }
      }
      position.needsUpdate = true;
      geometry.computeBoundingSphere();
      // Vertices are chunk-local (dz from the chunk's start), so the mesh's own
      // z places the chunk in the world. Removing this offset detaches the deck
      // from the chunk that owns it.
      mesh.position.z = start;
    }
  };
}

export class RoadSystem {
  constructor(scene, assets = {}) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.roadWidth = 18.5;
    this.laneWidth = 4;
    this.lanes = [-1.5, -0.5, 0.5, 1.5].map(n => n * this.laneWidth);
    // A common multiple of the lane dash, lamp, wall and aggregate periods.
    this.chunkLength = 96;
    this.numChunks = 8;
    this.totalCoveredLength = this.chunkLength * this.numChunks;

    const half = this.roadWidth / 2;
    this.asphaltMat = asphaltMaterial(assets.aggregate, this.laneWidth, half);
    const rail = unlit(0xffffff, assets.barrier);
    const wall = [
      [half, 0, 0], [half, 0.14, 0.09], [half + 0.19, 0.53, 0.45],
      [half + 0.19, 0.71, 0.62], [half + 0.14, 0.75, 0.63],
      [half + 0.14, 1.03, 0.89], [half + 0.18, 1.08, 0.96], [half + 0.51, 1.08, 1]
    ];
    const otherWall = wall.map(([x, y, v]) => [-x, y, v]).reverse();
    this.chunks = [];
    for (let i = 0; i < this.numChunks; i++) {
      const surfaces = [
        ribbon([[-half, 0], [half, 0]], this.chunkLength, this.asphaltMat),
        ribbon(wall, this.chunkLength, rail), ribbon(otherWall, this.chunkLength, rail)
      ];
      const z = (2 - i) * this.chunkLength;
      for (const part of surfaces) {
        part.bend(this, z);
        this.group.add(part.mesh);
      }
      this.chunks.push({ z, surfaces });
    }
    this.initStreetlights(assets.fixtures);
    this.initGantries(assets);
  }

  getRoadCenterX(z) {
    return 31 * Math.sin(z * 0.004 + 1.1) + 9 * Math.sin(z * 0.01 - 1) + 64 * Math.sin(z * 0.0012);
  }

  getRoadCenterY(z) {
    return 4.8 * Math.sin(z * 0.003) + 3 * Math.cos(z * 0.0009);
  }

  getRoadAngle(z) {
    return Math.atan(0.124 * Math.cos(z * 0.004 + 1.1) + 0.09 * Math.cos(z * 0.01 - 1) + 0.0768 * Math.cos(z * 0.0012));
  }

  getRoadPitch(z, yaw) {
    const slope = 0.0144 * Math.cos(z * 0.003) - 0.0027 * Math.sin(z * 0.0009);
    return -Math.atan(slope * Math.cos(yaw));
  }

  // Sideways tilt of the deck through a bend, in radians. Real expressways are
  // superelevated slightly; the body then needs far less roll to look planted.
  getRoadBank(z) {
    const curvature = -0.000496 * Math.sin(z * 0.004 + 1.1) - 0.0009 * Math.sin(z * 0.01 - 1);
    return Math.atan(curvature * 210);
  }

  // A single road-space transform for the player, traffic and all the scenery.
  place(object, z, offset = 0, followGrade = false) {
    const a = this.getRoadAngle(z);
    object.position.set(
      this.getRoadCenterX(z) + offset * Math.cos(a), this.getRoadCenterY(z), z - offset * Math.sin(a)
    );
    if (followGrade) {
      // Pitch with the grade and bank with the bend, before heading.
      object.rotation.set(this.getRoadPitch(z, a), a, 0, 'YXZ');
      object.rotateZ(this.getRoadBank(z) * 0.6);
    } else {
      object.rotation.set(0, a, 0, 'YXZ');
    }
  }

  initStreetlights(fixtures) {
    const count = this.totalCoveredLength / 32 * 2;
    const lamp = fixtures?.getObjectByName('Lamp');
    const material = unlit(0xffbc84, glow);
    material.transparent = true;
    material.blending = THREE.AdditiveBlending;
    material.depthWrite = false;
    material.side = THREE.DoubleSide;
    material.forceSinglePass = true;
    const flare = plane(8.2, 7.5, material, 2.81, 8.69, 0.24);
    const streak = plane(8.9, 0.36, material, 2.81, 8.69, 0.24);
    this.lampBatches = [lamp, flare, streak].filter(Boolean).map(mesh => new Instances(this.group, mesh, count));
    // A soft additive pool under each lamp sells the light falloff on wet ground.
    const poolMaterial = unlit(0xffe3b0, glow);
    Object.assign(poolMaterial, { transparent: true, opacity: 0.15, blending: THREE.AdditiveBlending, depthWrite: false });
    const pool = plane(7.6, 7.6, poolMaterial, 0, 0.06, 0);
    pool.rotation.x = -Math.PI / 2;
    this.lampCones = [pool].map(mesh => new Instances(this.group, mesh, count));
    this.streetlights = [];
    for (let i = 0; i < count; i++) {
      const light = new THREE.Object3D();
      light.userData = { index: i, side: i % 2 ? 1 : -1, baseZ: 154 - Math.floor(i / 2) * 32 };
      this.placeLamp(light);
      this.streetlights.push(light);
    }
  }

  placeLamp(light) {
    const { baseZ, side, index } = light.userData;
    this.place(light, baseZ, side * 9.73);
    if (side === 1) light.rotation.y += Math.PI;
    for (const batch of this.lampBatches) batch.put(index, light);
    for (const batch of this.lampCones) batch.put(index, light);
  }

  initGantries(assets) {
    const signMaterial = unlit(0xffffff, assets.directions);
    const portal = assets.fixtures?.getObjectByName('Portal');
    this.gantries = [];
    for (let i = 0; i < 4; i++) {
      const gantry = new THREE.Group();
      if (portal) gantry.add(portal.clone());
      else {
        const steel = unlit(0x424f6c);
        const beam = new THREE.Mesh(new THREE.BoxGeometry(21, 0.54, 0.51), steel);
        beam.position.y = 8;
        gantry.add(beam);
        for (const side of [-1, 1]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.41, 8, 0.41), steel);
          post.position.set(10.25 * side, 4, 0);
          gantry.add(post);
        }
      }
      for (let j = 0; j < 2; j++) {
        const sign = plane(5.62, 2.23, signMaterial, (j * 2 - 1) * 3.594, 7.417, 0.751);
        const uv = sign.geometry.attributes.uv;
        for (let k = 0; k < uv.count; k++) uv.setXY(k, (uv.getX(k) + j) / 2, (uv.getY(k) + 3 - i) / 4);
        gantry.add(sign);
      }
      gantry.userData.baseZ = -87 - 224 * i;
      this.place(gantry, gantry.userData.baseZ);
      this.group.add(gantry);
      this.gantries.push(gantry);
    }
  }

  update(playerZ, car) {
    for (const chunk of this.chunks) {
      if (chunk.z - this.chunkLength - playerZ <= 150) continue;
      chunk.z -= this.totalCoveredLength;
      for (const part of chunk.surfaces) part.bend(this, chunk.z);
    }
    for (const light of this.streetlights) {
      if (light.userData.baseZ - playerZ <= 180) continue;
      light.userData.baseZ -= this.totalCoveredLength;
      this.placeLamp(light);
    }
    for (const gantry of this.gantries) {
      if (gantry.userData.baseZ - playerZ <= 175) continue;
      gantry.userData.baseZ -= 224 * this.gantries.length;
      this.place(gantry, gantry.userData.baseZ);
    }
    if (car) {
      const uniforms = this.asphaltMat.uniforms;
      car.group.updateMatrix();
      uniforms.toCar.value.copy(car.group.matrix).invert();
      uniforms.brake.value = car.brakeGlow;
    }
  }
}
