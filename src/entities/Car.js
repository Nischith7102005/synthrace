import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

import { halo } from '../render/assets.js';

const { clamp, damp } = THREE.MathUtils;
const { Mesh, MeshBasicMaterial, SphereGeometry } = THREE;
const wheelNames = ['FrontLeft', 'FrontRight', 'RearLeft', 'RearRight'];
// Traffic-style hulls are merged lattices whose node transforms are baked into
// the GLB's scale/offset. A plain clone() skips that bake, so reapply it here.
// Shared with the racing mode, which builds the same bodies with a paint tint.
export function buildVehicleModel(assets, model) {
  const source = model === 'Coupe' ? assets.coupe : assets.fleet;
  if (!source) return fallbackVehicle();
  const template = source.getObjectByName(model);
  if (!template) return fallbackVehicle();
  if (model === 'Coupe') return template.clone();
  const body = new THREE.Group();
  body.name = model;
  for (const mesh of template.children) {
    const mesh2 = mesh.clone();
    mesh2.geometry = mesh.geometry.clone();
    mesh2.geometry.userData.playerGeometry = true;
    mesh2.position.copy(mesh.position);
    mesh2.quaternion.copy(mesh.quaternion);
    mesh2.scale.copy(mesh.scale);
    body.add(mesh2);
  }
  return body;
}


// Player cars: the hero coupe plus the three imported traffic models, each with its
// own handling profile. Switching reuses the loaded GLBs without a hitch.
export const vehicleNames = ['Coupe', 'Saloon', 'Tourer', 'Van'];
const profiles = [
  { model: 'Coupe', name: 'Coupe', acceleration: 11, maxSpeed: 44, cruiseSpeed: 26, grip: 8 },
  { model: 'Saloon', name: 'Saloon', acceleration: 9.6, maxSpeed: 40, cruiseSpeed: 25, grip: 7.6 },
  { model: 'Tourer', name: 'Tourer', acceleration: 8.8, maxSpeed: 38, cruiseSpeed: 24, grip: 6.9 },
  { model: 'Van', name: 'Van', acceleration: 7.2, maxSpeed: 33, cruiseSpeed: 22, grip: 6.2 }
];

// Also used for traffic if a download fails or the browser cannot decode meshopt.
export function fallbackVehicle() {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0xb6c2d2, metalness: 0.48, roughness: 0.25 });
  paint.name = 'paint';
  const trim = new THREE.MeshStandardMaterial({ color: 0x101525 });
  const shell = new THREE.Mesh(new RoundedBoxGeometry(1.98, 0.69, 4.58, 1, 0.14), paint);
  shell.position.y = 0.53;
  const glass = new THREE.Mesh(new RoundedBoxGeometry(1.68, 0.65, 2.45, 1, 0.24), trim);
  glass.position.y = 0.98;
  group.add(shell, glass);
  const lights = new THREE.MeshBasicMaterial({ color: 0xff2233 });
  for (const side of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.51, 0.12, 0.07), lights);
    lamp.position.set(side * 0.62, 0.69, 2.29);
    group.add(lamp);
    for (const axle of [-1, 1]) {
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 16), trim);
      tire.rotation.z = Math.PI / 2;
      tire.position.set(0.91 * side, 0.34, axle * 1.4);
      group.add(tire);
    }
  }
  return group;
}

export class Car {
  constructor(scene, roadSystem, soundManager, assets = {}) {
    this.roadSystem = roadSystem;
    this.soundManager = soundManager;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.speed = 18; // m/s
    this.cruiseSpeed = 26;
    this.maxSpeed = 44;
    this.acceleration = 11;
    this.braking = 21;
    this.lateralOffset = roadSystem.lanes[2];
    this.lateralVelocity = 0;
    this.steerAngle = 0;
    this.distanceTraveled = 0;
    this.z = 0;
    this.bodyRoll = 0;
    this.bodyPitch = 0;
    this.driftAngle = 0;
    this.isDrifting = false;
    this.brakeGlow = 0;
    this.autoCruise = false;
    this.cruiseTargetLane = this.lateralOffset;
    this.laneCooldown = 0;
    this.isGhostMode = false;
    this.ghostTimer = 0;
    this.ghostDuration = 2.5;
    this.vehicleIndex = 0;
    this.profileIndex = 0;
    this.assets = assets;
    this.onSoftRespawn = null;
    this.onVehicleChange = null;
    this.turnSignal = 0;

    this.initCarModel(assets);
    this.syncPose();
  }

  buildPlayerVehicle(assets, model) {
    return buildVehicleModel(assets, model);
  }

  initCarModel(assets, model = 'Coupe') {
    const body = this.buildPlayerVehicle(assets, model);
    this.carBodyGroup = body;
    this.group.add(body);
    // Keep the rolling wheels on the deck, independent of chassis suspension.
    this.wheels = [];
    for (const name of wheelNames) {
      const wheel = body.getObjectByName(name);
      if (!wheel) continue;
      this.group.add(wheel);
      this.wheels.push(wheel);
    }
    body.traverse(node => {
      if (!node.material) return;
      if (['paint', 'metal'].includes(node.material.name)) {
        node.material = node.material.clone();
        if (node.material.name === 'paint') this.paintMat = node.material;
      }
      if (node.material.name === 'brake') this.taillightMat = node.material = node.material.clone();
    });
    // The shared wheel group in the coupe model is split into four steering
    // modules; the saloon, tourer and van bake their wheels into the shell.
    this.indicators = [];
    this.tailGlows = [];
    // Fleet lamps are modelled as bright unlit meshes already; extra halos only
    // suit the coupe's four round clusters.
    if (model === 'Coupe') {
      for (const side of [-1, 1]) {
        const red = halo(0xff0926, 1.53);
        red.position.set(0.645 * side, 0.764, 2.416);
        this.tailGlows.push(red);
        const head = halo(0xbadcff, 2.12, 0.75);
        head.position.set(0.652 * side, 0.59, -2.43);
        const amber = new Mesh(new SphereGeometry(0.045, 8, 6),
          new MeshBasicMaterial({ color: 0xff7414, toneMapped: false }));
        amber.position.set(0.79 * side, 0.41, 2.3);
        this.indicators.push(amber);
        body.add(red, head, amber);
      }
    }
    if (model === 'Coupe' && assets.plate) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.382, 0.19),
        new THREE.MeshBasicMaterial({ color: 0xddd7e6, map: assets.plate, toneMapped: false }));
      plate.position.set(0, 0.364, 2.427);
      body.add(plate);
    }
  }

  setVehicle(index) {
    index = ((index % profiles.length) + profiles.length) % profiles.length;
    const profile = profiles[index];
    this.vehicleIndex = index;
    this.group.remove(this.carBodyGroup, ...this.wheels);
    for (const halo of this.tailGlows) halo.parent?.remove(halo);
    for (const lamp of this.indicators) lamp.parent?.remove(lamp);
    this.tailGlows = [];
    this.profileIndex = index;
    Object.assign(this, {
      acceleration: profile.acceleration, maxSpeed: profile.maxSpeed,
      cruiseSpeed: profile.cruiseSpeed
    });
    this.speed = Math.min(this.speed, this.maxSpeed);
    this.initCarModel(this.assets, profile.model);
    this.assets.coupe?.updateMatrixWorld(true);
    this.syncPose();
    this.onVehicleChange?.(index);
  }

  nearestLane() {
    const lanes = this.roadSystem.lanes;
    let nearest = lanes[0];
    for (const lane of lanes) {
      if (Math.abs(lane - this.lateralOffset) < Math.abs(nearest - this.lateralOffset)) nearest = lane;
    }
    return nearest;
  }

  setCruise(enabled) {
    this.autoCruise = enabled;
    this.cruiseTargetLane = this.nearestLane();
    this.laneCooldown = 0;
  }

  triggerSoftRespawn(obstacleLane) {
    if (this.isGhostMode) return;
    this.isGhostMode = true;
    this.ghostTimer = this.ghostDuration;
    this.recoverySpeed = Math.min(this.speed, Math.max(12, this.speed * 0.54));
    let lane = this.nearestLane();
    // Ease away from a collision. Never move the player or camera discontinuously.
    if (obstacleLane !== undefined && Math.abs(lane - obstacleLane) < 2) {
      lane -= Math.sign(lane) * this.roadSystem.laneWidth;
    }
    this.cruiseTargetLane = lane;
    this.soundManager?.playRespawnChime();
    this.onSoftRespawn?.();
  }

  cruiseTarget(traffic) {
    let gap = Infinity;
    let lead;
    for (const other of traffic) {
      const dz = this.z - other.z;
      if (dz <= 0 || dz >= gap || dz > 52) continue;
      if (Math.abs(other.lateralOffset - this.lateralOffset) < 2.4 ||
          Math.abs(other.targetOffset - this.cruiseTargetLane) < 2) {
        gap = dz;
        lead = other;
      }
    }
    if (!lead) return this.cruiseSpeed;
    // Pass one lane at a time, testing the destination and approaching traffic.
    if (gap < 40 && lead.speed < this.cruiseSpeed && this.laneCooldown <= 0 &&
        Math.abs(this.lateralOffset - this.cruiseTargetLane) < 0.35) {
      for (const lane of this.roadSystem.lanes) {
        if (Math.abs(lane - this.cruiseTargetLane) !== this.roadSystem.laneWidth) continue;
        let clear = true;
        for (const other of traffic) {
          if (Math.abs(other.lateralOffset - lane) > 2.5 && other.targetOffset !== lane) continue;
          const dz = this.z - other.z;
          const closing = this.speed - other.speed;
          if (dz < 36 + Math.max(0, closing * 2) && dz > -17 + Math.min(0, closing * 2)) {
            clear = false;
            break;
          }
        }
        if (clear) {
          this.cruiseTargetLane = lane;
          this.laneCooldown = 3;
          break;
        }
      }
    }
    return clamp(lead.speed + (gap - 18) * 0.8, 0, this.cruiseSpeed);
  }

  // Called in bounded substeps. Pose, audio and GPU work happen just once per frame.
  advance(dt, input, traffic = []) {
    this.laneCooldown -= dt;
    this.ghostTimer = Math.max(0, this.ghostTimer - dt);
    this.isGhostMode = this.ghostTimer > 0;
    const recovering = this.ghostTimer > this.ghostDuration - 0.95;
    const guided = this.autoCruise || recovering;
    const steer = Number(input.right) - Number(input.left);
    this.isDrifting = !guided && input.drift && this.speed > 7;
    const before = this.speed;
    if (guided) {
      const target = recovering ? this.recoverySpeed : this.cruiseTarget(traffic);
      const limit = recovering ? 29 : 12;
      this.speed += clamp(target - this.speed, -limit * dt, this.acceleration * 0.63 * dt);
    } else if (input.backward) {
      this.speed = Math.max(0, this.speed - this.braking * dt);
    } else if (this.isDrifting) {
      this.speed -= (input.forward ? 3 : 9) * dt;
    } else if (input.forward) {
      this.speed = Math.min(this.maxSpeed, this.speed + this.acceleration * dt);
    } else if (this.speed > 18) {
      // Let go to coast, without coming to a halt during a hands-off night drive.
      this.speed = Math.max(18, this.speed - 2.8 * dt);
    }
    const deceleration = dt > 0 ? (before - this.speed) / dt : 0;
    const braking = deceleration > 3.5 || (!guided && input.backward);
    this.brakeGlow = damp(this.brakeGlow, braking ? 1 : 0, 16, dt);

    const turnSpeed = Math.min(7.2, this.speed * 0.35);
    const lateralTarget = guided
      ? clamp((this.cruiseTargetLane - this.lateralOffset) * 2.7, -5.3, 5.3)
      : steer * turnSpeed;
    const grip = profiles[this.vehicleIndex].grip;
    const response = this.isDrifting ? 3.6 : (lateralTarget === 0 ? grip + 5 : grip);
    this.lateralVelocity = damp(this.lateralVelocity, lateralTarget, response, dt);
    this.lateralOffset += this.lateralVelocity * dt;
    const limit = this.roadSystem.roadWidth / 2 - 1.17;
    if (Math.abs(this.lateralOffset) > limit) {
      this.lateralOffset = damp(this.lateralOffset, Math.sign(this.lateralOffset) * limit, 16, dt);
      this.lateralVelocity = 0;
      this.triggerSoftRespawn();
    }

    this.distanceTraveled += (before + this.speed) * 0.5 * dt;
    this.z = -this.distanceTraveled;
    this.steerAngle = Math.atan2(this.lateralVelocity, Math.max(13, this.speed)) * 0.78;
    this.driftAngle = damp(this.driftAngle, this.isDrifting ? steer * 0.32 : 0, 5.6, dt);
    this.bodyRoll = damp(this.bodyRoll, (lateralTarget - this.lateralVelocity) * 0.007 + this.steerAngle * 0.065, 7, dt);
    this.turnSignal = damp(this.turnSignal, Math.abs(this.lateralVelocity) > 0.9 ? Math.sign(this.lateralVelocity) : 0, 7, dt);
    this.bodyPitch = damp(this.bodyPitch, clamp(-deceleration * 0.001, -0.021, 0.015), 7, dt);
  }

  syncPose() {
    this.roadSystem.place(this.group, this.z, this.lateralOffset, true);
    this.roadAngle = this.group.rotation.y;
    this.group.rotation.y -= this.steerAngle + this.driftAngle;
    const body = this.carBodyGroup;
    body.rotation.z = this.bodyRoll;
    body.rotation.x = this.bodyPitch;
    body.position.y = Math.sin(this.distanceTraveled * 0.77) * 0.003;
    for (const wheel of this.wheels) {
      const left = wheel.position.x < 0;
      const steer = wheel.position.z < 0 ? this.driftAngle - 0.66 * this.steerAngle : 0;
      const spin = (this.distanceTraveled / 0.341) % (2 * Math.PI);
      wheel.rotation.set(left ? spin : -spin, (left ? Math.PI : 0) + steer, 0, 'YXZ');
    }
    for (const flare of this.tailGlows) flare.material.opacity = 0.72 + 0.64 * this.brakeGlow;
    // Amber indicators blink only while changing lanes under cruise or steering.
    const blink = Math.abs(this.turnSignal) > 0.35 && Math.floor(this.distanceTraveled / 0.9) % 2 === 0;
    for (const lamp of this.indicators) lamp.material.color.setRGB(blink ? 1.5 : 0.16, blink ? 0.5 : 0.08, 0.02);
    this.taillightMat?.color.setScalar(1 + this.brakeGlow * 2.2);
    // Pulse the clearcoat instead of toggling transparent shader variants on impact.
    const pulse = this.isGhostMode ? this.ghostTimer * (0.22 + 0.15 * Math.sin(this.ghostTimer * 12)) : 0;
    this.paintMat?.emissive.setRGB(pulse * 0.19, pulse * 0.42, pulse);
    this.soundManager?.updateEngineSound(this.getSpeedKmH());
  }

  update(dt, input, traffic) {
    this.advance(dt, input, traffic);
    this.syncPose();
  }

  getSpeedKmH() { return Math.round(this.speed * 3.6); }
  getSpeedMph() { return Math.round(this.speed * 2.237); }
}
