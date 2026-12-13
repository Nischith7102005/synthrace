import * as THREE from 'three';
import { VEHICLES } from '../driving/vehicles.js';
import { glow } from '../render/assets.js';
import { Instances, plane, unlit } from '../world/Instances.js';

// The traffic pool now draws from the whole garage: a supercar, a rally truck
// and a limousine-free six-wheeler share the road with the vans, so a night
// drive never looks like the same three boxes on a loop.
const TRAFFIC_SPECS = VEHICLES.map((spec, index) => ({ spec, index }));
const PAINTS = [0x83a1d4, 0xa52541, 0xf4f8ff, 0xd8a974, 0x384469, 0xeaf4ff, 0x64818b, 0xb0b7c4, 0x2f3a4f]
  .map(color => new THREE.Color(color));
const SHADOW_SIZE = [7.4, 13.5];

export class Traffic {
  constructor(scene, roadSystem, assets = {}) {
    this.roadSystem = roadSystem;
    this.lanes = roadSystem.lanes;
    this.vehicles = [];
    this.poolSize = 18;
    this.group = new THREE.Group();
    this.group.name = 'traffic';
    scene.add(this.group);

    // One InstancedMesh per (car model, mesh) in the generated garage. The
    // fleet asset is a hierarchy of full models; wheels are baked in, which is
    // right for traffic that only ever moves in a straight line.
    const cars = assets.cars;
    this.fleet = [];
    if (cars) {
      for (let i = 0; i < VEHICLES.length; i++) {
        const model = cars.getObjectByName(VEHICLES[i].model);
        if (!model) continue;
        const parts = [];
        // Wheels are re-parented at runtime in player cars; for traffic they
        // stay where authored, but their node matrix still has to be baked in.
        model.updateMatrixWorld(true);
        model.traverse(mesh => {
          if (!mesh.isMesh) return;
          const template = new THREE.Mesh(mesh.geometry, mesh.material);
          template.matrixAutoUpdate = false;
          template.matrix.copy(mesh.matrixWorld);
          template.matrix.decompose(template.position, template.quaternion, template.scale);
          const instance = new Instances(this.group, template, this.poolSize);
          instance.userData.material = mesh.material.name;
          parts.push(instance);
        });
        this.fleet.push(parts);
      }
    }

    this.transform = new THREE.Object3D();
    const tail = unlit(0xff1932, glow);
    Object.assign(tail, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.tails = new Instances(this.group, plane(1, 1, tail, 0, 0, 0), this.poolSize * 2);
    const shadow = unlit(0x000000, glow);
    Object.assign(shadow, { transparent: true, depthWrite: false });
    const contact = plane(SHADOW_SIZE[0], SHADOW_SIZE[1], shadow, 0, 0.034, 0);
    contact.rotation.x = -Math.PI / 2;
    this.shadows = new Instances(this.group, contact, this.poolSize);
    this.shadows.layers.set(1);

    for (let i = 0; i < this.poolSize; i++) {
      const specIndex = i % this.fleet.length;
      const spec = VEHICLES[specIndex] ?? VEHICLES[0];
      const vehicle = new THREE.Object3D();
      const lane = this.lanes[[1, 3, 0, 2][i % 4]];
      const speed = 13.5 + Math.random() * 8;
      vehicle.userData = {
        specIndex,
        spec,
        length: spec.length,
        color: PAINTS[(i * 5 + 2) % PAINTS.length],
        lateralOffset: lane,
        targetOffset: lane,
        z: -(26 + i * 21 + Math.random() * 9),
        speed,
        desiredSpeed: speed,
        laneTimer: 5 + 14 * Math.random(),
        yaw: 0
      };
      this.vehicles.push(vehicle);
    }
    this.vehicleData = this.vehicles.map(vehicle => vehicle.userData);
    this.syncPose(0);
  }

  laneClear(self, lane, z, clearance) {
    for (const other of this.vehicleData) {
      if (other === self || Math.abs(other.z - z) > clearance) continue;
      if (Math.abs(other.lateralOffset - lane) < 2.4 || other.targetOffset === lane) return false;
    }
    return true;
  }

  recycle(vehicle, player, behind) {
    // Bound both ends of the pool. Even a stopped player sees passing traffic.
    const start = Math.floor(Math.random() * 4);
    for (let i = 0; i < 4; i++) {
      const lane = this.lanes[(start + i) % 4];
      if (!behind && Math.abs(player.lateralOffset - lane) < 2.6) continue;
      const z = player.z + (behind ? -390 - Math.random() * 45 : 48);
      if (!this.laneClear(vehicle, lane, z, 25)) continue;
      vehicle.z = z;
      vehicle.lateralOffset = vehicle.targetOffset = lane;
      vehicle.speed = vehicle.desiredSpeed = 14 + Math.random() * 11;
      vehicle.laneTimer = 8 + Math.random() * 10;
      break;
    }
  }

  advance(dt, player) {
    const cars = this.vehicleData;
    for (const car of cars) {
      const dz = car.z - player.z;
      if (dz > 59 || dz < -405) this.recycle(car, player, dz > 59);
      car.laneTimer -= dt;
      if (car.laneTimer <= 0) {
        car.laneTimer = 10 + Math.random() * 14;
        const next = this.lanes.indexOf(car.targetOffset) + (Math.random() < 0.5 ? -1 : 1);
        const lane = this.lanes[next];
        if (lane !== undefined && Math.abs(dz) > 35 && this.laneClear(car, lane, car.z, 26)) {
          car.targetOffset = lane;
        }
      }
      // Match the vehicle in front rather than letting two models pass through each other.
      let target = car.desiredSpeed;
      for (const lead of cars) {
        const gap = car.z - lead.z;
        if (gap <= 0 || gap > 30) continue;
        if (lead.targetOffset === car.targetOffset || Math.abs(lead.lateralOffset - car.lateralOffset) < 2.2) {
          target = Math.min(target, lead.speed + (gap - 14) * 0.79);
        }
      }
      if (dz > 4.8 && dz < 32 && Math.abs(player.lateralOffset - car.lateralOffset) < 2.2) {
        target = Math.min(target, player.speed + (dz - 10) * 0.9);
      }
      const before = car.speed;
      car.speed += THREE.MathUtils.clamp(Math.max(0, target) - car.speed, -15 * dt, 5 * dt);
      car.z -= car.speed * dt;
      car.lateralOffset = THREE.MathUtils.damp(car.lateralOffset, car.targetOffset, 1.35, dt);
      // A little body yaw when changing lanes; traffic gets the same visual
      // weight transfer the player's car does.
      car.yaw = THREE.MathUtils.damp(car.yaw, (car.targetOffset - car.lateralOffset) * 0.09, 4, dt);
      car.accel = (car.speed - before) / Math.max(dt, 1e-4);
      if (!player.isGhostMode && Math.abs(car.z - player.z) < (car.length + 4.55) * 0.48 &&
          Math.abs(car.lateralOffset - player.lateralOffset) < 1.84) {
        player.triggerSoftRespawn(car.lateralOffset);
      }
    }
  }

  syncPose(playerZ) {
    // Pack only nearby vehicles into the instance buffers. Far cars need just a pair of lights.
    for (const parts of this.fleet) for (const part of parts) part.count = 0;
    this.shadows.count = this.tails.count = 0;
    for (const v of this.vehicles) {
      const car = v.userData;
      const distance = Math.abs(playerZ - car.z);
      this.roadSystem.place(v, car.z, car.lateralOffset, true);
      v.rotation.y += car.yaw ?? 0;
      if (distance < 175 && this.fleet[car.specIndex]) {
        for (const part of this.fleet[car.specIndex]) {
          if (part.count >= part.instanceMatrix.count) continue;
          part.put(part.count, v);
          if (part.instanceColor) {
            part.setColorAt(part.count, car.color);
            part.instanceColor.needsUpdate = true;
          }
          part.count++;
        }
        this.shadows.put(this.shadows.count++, v);
      }
      const t = this.transform;
      t.rotation.copy(v.rotation);
      t.scale.setScalar(1.65 + Math.min(10, distance * 0.064));
      for (let side = -1; side <= 1; side += 2) {
        t.position.set(side * 0.65, 0.75, car.length * 0.5 + 0.15).applyQuaternion(v.quaternion).add(v.position);
        this.tails.put(this.tails.count++, t);
      }
    }
  }

  update(dt, player) {
    this.advance(dt, player);
    this.syncPose(player.z);
  }

  getVehicles() { return this.vehicleData; }
}
