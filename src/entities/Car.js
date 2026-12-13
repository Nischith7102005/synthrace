import * as THREE from 'three';
import { RoadVehicle } from '../driving/RoadVehicle.js';
import { VEHICLES } from '../driving/vehicles.js';
import { createVehicle } from './vehicle-assembly.js';
import { glow, halo } from '../render/assets.js';

const { clamp, damp } = THREE.MathUtils;

// Cruise profile: how much of the car's potential the autopilot uses, and the
// lane-weaving feel. The physics itself is the shared bicycle model, so a car
// that understeers in the race understeers here for the same reasons.
const cruiseSpeeds = [
  { speed: 33, weave: 1.0 },
  { speed: 31, weave: 0.95 },
  { speed: 32, weave: 1.0 },
  { speed: 26, weave: 0.8 },
  { speed: 3 * 9.6, weave: 1.05 },
  { speed: 34, weave: 0.9 },
  { speed: 38, weave: 0.95 },
  { speed: 41, weave: 1.0 },
  { speed: 31, weave: 1.1 },
  { speed: 28, weave: 0.85 },
  { speed: 24, weave: 0.6 },
  { speed: 36, weave: 0.95 }
];

/**
 * The player's cruising car.
 *
 * Physically it is the same RoadVehicle the race uses; this class adds the
 * cruise affordances: auto-pilot lane weaving, the soft ghost respawn, brake
 * lights, tyre smoke, a lane-aware engine sound, and the road-aware pose.
 */
export class Car {
  constructor(scene, roadSystem, soundManager, assets = {}) {
    this.roadSystem = roadSystem;
    this.soundManager = soundManager;
    this.assets = assets;
    this.group = new THREE.Group();
    this.group.name = 'cruise-car';
    scene.add(this.group);

    // Road-space physics: x is lateral offset (right = positive), z is world z.
    this.frame = z => {
      const road = roadSystem;
      return {
        x: road.getRoadCenterX(z),
        y: road.getRoadCenterY(z),
        angle: road.getRoadAngle(z),
        grade: 0.0144 * Math.cos(z * 0.003) - 0.0027 * Math.sin(z * 0.0009)
      };
    };

    this.vehicleIndex = 0;
    this.dynamics = new RoadVehicle(VEHICLES[0], this.frame);
    this.dynamics.z = 0;
    this.dynamics.speed = 18;
    this.dynamics.lateralLimit = roadSystem.roadWidth / 2 - 1.15;

    this.autoCruise = false;
    this.isGhostMode = false;
    this.ghostTimer = 0;
    this.ghostDuration = 2.5;
    this.recoverySpeed = 0;
    this.turnSignal = 0;
    this.brakeGlow = 0;
    this.cruiseTargetLane = roadSystem.lanes[2];
    this.laneCooldown = 0;
    this.weavePhase = Math.random() * Math.PI * 2;
    this.wheels = [];
    this.tailGlows = [];
    this.indicators = [];
    this.onSoftRespawn = null;
    this.onVehicleChange = null;
    this.speed = this.dynamics.speed;

    this.initCarModel();
    this.syncPose();
  }

  // ---- identity & geometry -------------------------------------------------

  get spec() { return this.dynamics.spec; }
  get maxSpeed() { return this.dynamics.maxSpeed; }
  get lateralOffset() { return this.dynamics.x; }
  get z() { return this.dynamics.z; }
  get distanceTraveled() { return this.dynamics.distance; }
  get steerAngle() { return this.dynamics.steerAngle; }
  get bodyRoll() { return this.dynamics.roll; }
  get bodyPitch() { return this.dynamics.pitch; }
  get driftAngle() { return this.dynamics.slipAngle; }
  get lateralVelocity() { return this.dynamics.slip; }

  buildPlayerVehicle(assets, model) {
    // No interior halo: everything below is added to the chassis group, which
    // keeps the lights leaning with the body while the wheels stay planted.
    return createVehicle(assets, model);
  }

  initCarModel(assets = this.assets, index = this.vehicleIndex) {
    // Detach the previous car wholesale; shared geometry and materials are
    // owned by the GLB template, so nothing here needs disposing.
    this.group.clear();
    this.wheels = [];
    this.tailGlows = [];
    this.indicators = [];
    const spec = VEHICLES[index];
    const built = this.buildPlayerVehicle(assets, spec.model);
    this.carBodyGroup = built.chassis;
    this.group.add(built.root);
    this.root = built.root;
    this.wheels = built.wheels;
    this.paintMat = built.body.paintMaterial;
    this.taillightMat = built.body.tailMaterial;
    this.specMeta = spec;

    // Tail glow: a soft additive halo behind the rear lamps, brighter under
    // braking. Position scales with the car so it works on every model.
    const haloY = spec.tailY ?? 0.82;
    const haloZ = spec.length / 2 - 0.1;
    for (const side of [-1, 1]) {
      const red = halo(0xff0926, 1.15 + spec.length * 0.12);
      red.position.set(side * (spec.width * 0.33), haloY, haloZ + 0.06);
      this.carBodyGroup.add(red);
      this.tailGlows.push(red);
    }
    const head = halo(0xbadcff, 2.1, 0.6);
    head.position.set(0, haloY - 0.16, -spec.length / 2 - 0.08);
    this.carBodyGroup.add(head);
    for (const side of [-1, 1]) {
      const amber = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xff7414, toneMapped: false }));
      amber.position.set(side * spec.width * 0.42, haloY - 0.4, haloZ);
      this.carBodyGroup.add(amber);
      this.indicators.push(amber);
    }
    this.emitTimer = 0;
  }

  setVehicle(index) {
    index = ((index % VEHICLES.length) + VEHICLES.length) % VEHICLES.length;
    this.vehicleIndex = index;
    this.dynamics.setSpec(VEHICLES[index]);
    this.initCarModel(this.assets, index);
    this.syncPose();
    this.onVehicleChange?.(index);
  }

  // ---- cruise behaviours ---------------------------------------------------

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
    this.recoverySpeed = Math.min(this.dynamics.speed, Math.max(12, this.dynamics.speed * 0.54));
    let lane = this.nearestLane();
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
    const cruise = cruiseSpeeds[this.vehicleIndex];
    for (const other of traffic) {
      const dz = this.z - other.z;
      if (dz <= 0 || dz >= gap || dz > 52) continue;
      if (Math.abs(other.lateralOffset - this.lateralOffset) < 2.4 ||
          Math.abs(other.targetOffset - this.cruiseTargetLane) < 2) {
        gap = dz;
        lead = other;
      }
    }
    const base = Math.min(cruise.speed, this.spec.topSpeed * 0.72);
    if (!lead) return base;
    if (gap < 40 && lead.speed < base && this.laneCooldown <= 0 &&
        Math.abs(this.lateralOffset - this.cruiseTargetLane) < 0.5) {
      for (const lane of this.roadSystem.lanes) {
        if (Math.abs(lane - this.cruiseTargetLane) !== this.roadSystem.laneWidth) continue;
        let clear = true;
        for (const other of traffic) {
          if (Math.abs(other.lateralOffset - lane) > 2.5 && other.targetOffset !== lane) continue;
          const dz = this.z - other.z;
          const closing = this.dynamics.speed - other.speed;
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
    return clamp(lead.speed + (gap - 18) * 0.8, 0, base);
  }

  // ---- simulation ----------------------------------------------------------

  // Called in bounded substeps. Pose, audio and GPU work happen once per frame.
  advance(dt, input, traffic = []) {
    this.laneCooldown -= dt;
    this.ghostTimer = Math.max(0, this.ghostTimer - dt);
    this.isGhostMode = this.ghostTimer > 0;
    const recovering = this.ghostTimer > this.ghostDuration - 0.95;
    const guided = this.autoCruise || recovering;
    const dyn = this.dynamics;

    let steering;
    if (guided) {
      const target = recovering ? this.recoverySpeed : this.cruiseTarget(traffic);
      this.weavePhase += dt * (0.5 + cruiseSpeeds[this.vehicleIndex].weave * 0.4);
      // Pure-pursuit on the target lane with a slow sinusoid so the autopilot
      // uses the same steering the player does, instead of teleporting across.
      const laneDrift = Math.sin(this.weavePhase) * 0.35;
      const laneError = this.cruiseTargetLane + laneDrift - dyn.x;
      const lookahead = Math.max(9, Math.abs(dyn.speed) * 0.55);
      const heading = clamp(Math.atan2(laneError * 2.4, lookahead) * 2.4, -0.65, 0.65);
      steering = clamp(heading / Math.max(0.18, this.spec.steerLock), -1, 1);
      // Modulate the throttle with a proportional speed controller.
      const error = target - dyn.speed;
      dyn.step(dt, {
        forward: error > 0.4,
        backward: error < -2.2,
        drift: false
      }, { steerDemand: steering, capSpeed: Math.max(6, target + 3), handbrakeAllow: false });
    } else {
      dyn.step(dt, input, { handbrakeAllow: true });
    }

    // The deck has barriers: a glancing scrape bleeds speed and straightens
    // the car instead of pinning it to the wall.
    const limit = this.roadSystem.roadWidth / 2 - 1.15;
    if (Math.abs(dyn.x) > limit) {
      dyn.x = Math.sign(dyn.x) * limit;
      dyn.speed *= 0.94;
      dyn.slip *= 0.35;
      dyn.yaw = damp(dyn.yaw, dyn.yaw * 0.5, 6, dt);
      if (Math.abs(dyn.speed) > 6) this.triggerSoftRespawn();
    }
    this.speed = dyn.speed;
    this.brakeGlow = dyn.braking;
    this.turnSignal = damp(this.turnSignal, Math.abs(dyn.slip) + Math.abs(dyn.steer) > 0.4 ? Math.sign(dyn.steerAngle || dyn.slip) : 0, 7, dt);
  }

  syncPose() {
    const dyn = this.dynamics;
    const pose = dyn.pose();
    const road = pose.road;
    // Position + grade: the chassis follows the road's pitch and banks into
    // the curvature through its roll, not by tilting the road frame.
    this.group.position.set(pose.x, pose.y, pose.z);
    this.roadAngle = pose.heading;
    this.group.rotation.set(road.grade, pose.heading, 0, 'YXZ');
    const body = this.carBodyGroup;
    // Suspension: roll from lateral acceleration, pitch from braking/launch.
    body.rotation.z = -dyn.roll;
    body.rotation.x = dyn.pitch;
    body.position.y = Math.sin(dyn.distance * 0.77) * 0.0022;
    for (const wheel of this.wheels) {
      const inner = wheel.userData.inner;
      if (!inner) continue;
      const direction = wheel.userData.spin ?? 1;
      inner.rotation.x = dyn.wheelSpin * direction;
      wheel.rotation.y = wheel.userData.steer ? dyn.steerAngle : 0;
    }
    for (const flare of this.tailGlows) flare.material.opacity = 0.55 + 0.75 * dyn.braking;
    const blink = Math.abs(this.turnSignal) > 0.35 && Math.floor(dyn.distance / 0.9) % 2 === 0;
    for (const lamp of this.indicators) lamp.material.color.setRGB(blink ? 1.5 : 0.16, blink ? 0.5 : 0.08, 0.02);
    this.taillightMat?.color.setScalar(1 + dyn.braking * 2.2);
    const pulse = this.isGhostMode ? this.ghostTimer * (0.22 + 0.15 * Math.sin(this.ghostTimer * 12)) : 0;
    this.paintMat?.emissive.setRGB(pulse * 0.19, pulse * 0.42, pulse);
    this.soundManager?.updateEngineSound(this.getSpeedKmH());
  }

  update(dt, input, traffic) {
    this.advance(dt, input, traffic);
    this.syncPose();
  }

  getSpeedKmH() { return Math.round(Math.abs(this.dynamics.speed) * 3.6); }
  getSpeedMph() { return Math.round(Math.abs(this.dynamics.speed) * 2.237); }
}

// The traffic pool still needs a stand-in car if the fleet asset is missing.
export function fallbackVehicle() {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0xb6c2d2, metalness: 0.48, roughness: 0.25 });
  paint.name = 'paint';
  const trim = new THREE.MeshStandardMaterial({ color: 0x101525 });
  trim.name = 'trim';
  const shell = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.75, 4.58), paint);
  shell.position.y = 0.56;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.62, 2.2), trim);
  roof.position.set(0, 1.2, 0.2);
  group.add(shell, roof);
  return group;
}

void glow;
