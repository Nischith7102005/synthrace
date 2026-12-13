// Multiplayer race session: swaps the meandering cruise highway for a straight,
// wide start-grid runway, spawns rivals from the room roster, and feeds the
// HUD/standing data the lobby UI renders.
import * as THREE from 'three';
import { VehicleDynamics, VEHICLES } from '../driving/VehicleDynamics.js';
import { createVehicle } from '../entities/vehicle-assembly.js';
import { halo } from '../render/assets.js';

const { clamp, damp } = THREE.MathUtils;

export const GRID_SLOTS = [
  { x: -4.6, z: 0 }, { x: -1.6, z: -9 }, { x: 1.6, z: -18 }, { x: 4.6, z: -27 },
  { x: -4.6, z: -36 }, { x: -1.6, z: -45 }, { x: 1.6, z: -54 }, { x: 4.6, z: -63 }
];

export class RaceMode {
  constructor(game) {
    this.game = game;
    this.client = null;
    this.active = false;
    this.phase = 'off'; // off | lobby | countdown | racing | results
    this.dynamics = new VehicleDynamics(VEHICLES[0]);
    this.vehicleIndex = 0;
    this.trackLength = 3200;
    this.laps = 2;
    this.standings = [];
    this.board = [];
    this.countdownMs = 0;
    this.startedAt = 0;
    this.telemetryClock = 0;
    this.finishTime = null;
    this.bestLap = null;
    this.lapStart = 0;
    this.pose = { x: 0, z: 0, speed: 0, yaw: 0, drift: 0, brake: 0 };
    this.wallHit = false;
    this.dynamics.onWallHit = () => { this.wallHit = true; this.game.soundManager?.playRespawnChime?.(); };
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.rivalGroup = new THREE.Group();
    game.scene.add(this.rivalGroup);
    this.rivalMeshes = new Map();
    this.lapTicks = new Set();
  }

  // --- setup -------------------------------------------------------------

  enter(client) {
    this.client = client;
    this.active = true;
    this.phase = 'lobby';
    this.group.visible = true;
    this.rivalGroup.visible = true;
    this.finishHold = 0;
    // Build the car first: the render loop and the mirror run every frame, and
    // they must never see a race session with no car mesh.
    this.buildPlayerCar();
    this.resetProgress();
    // A dead-straight runway: the cruise road's S-bends are lovely to look at
    // and impossible to race three-wide on.
    const road = this.game.roadSystem;
    // Remember the mapping so the cruise world can be restored exactly.
    this.savedRoad = {
      x: road.getRoadCenterX, y: road.getRoadCenterY,
      angle: road.getRoadAngle, pitch: road.getRoadPitch
    };
    road.getRoadCenterX = () => 0;
    road.getRoadCenterY = () => 0;
    road.getRoadAngle = () => 0;
    road.getRoadPitch = () => 0;
    // Rebuild the deck for the flat, straight start area but keep chunks where
    // they are; scroll() below owns the recycling from now on.
    for (const chunk of road.chunks) for (const part of chunk.surfaces) part.bend(road, chunk.z);
    for (const light of road.streetlights) road.placeLamp(light);
    for (const gantry of road.gantries) road.place(gantry, gantry.userData.baseZ);
    this.game.traffic.group.visible = false;
    this.game.car.group.visible = false;
    this.game.cameraController.initialized = false;
    // The runway sits inside a 375 m corridor; a slightly higher, longer lens
    // keeps the grid and the horizon in frame instead of filling it with wall.
    this.game.camera.far = 620;
    this.game.camera.updateProjectionMatrix();
    this.renderRivals();
  }

  buildPlayerCar() {
    const spec = VEHICLES[this.vehicleIndex];
    if (this.carMesh) this.group.remove(this.carMesh);
    const built = createVehicle(this.game.car.assets, spec.model, { paint: spec.color, accent: spec.accent });
    this.paint = built.body.paintMaterial;
    this.tailMat = built.body.tailMaterial;
    const tail = halo(0xff1230, 1.7);
    tail.position.set(0, spec.tailY ?? 0.82, spec.length / 2 - 0.05);
    built.chassis.add(tail);
    this.tailHalo = tail;
    this.group.add(built.root);
    // The race camera owns `carMesh`; it is the whole instance (body+wheels).
    this.carMesh = built.root;
    this.carChassis = built.chassis;
    this.wheels = built.wheels;
    this.placeCar();
  }

  setVehicle(index) {
    this.vehicleIndex = index;
    this.dynamics.setSpec(VEHICLES[index]);
    this.buildPlayerCar();
    this.client?.setCar(index);
  }

  // --- lifecycle ---------------------------------------------------------

  resetProgress() {
    this.finishTime = null;
    this.bestLap = null;
    this.lap = 0;
    this.progress = 0;
    this.lastZ = 0;
    this.lapStart = 0;
    this.telemetryClock = 0;
    this.dynamics.reset(0, 0, 0);
    this.countdownMs = 0;
    this.placeCar();
  }

  onRoom(room) {
    this.room = room;
    if (room) {
      this.laps = room.laps;
      this.trackLength = room.trackLength;
      this.renderRivals();
      if ((room.state === 'lobby' || room.state === 'results') && this.phase !== 'lobby') {
        if (this.phase === 'results') return;
        this.phase = 'lobby';
      }
    }
  }

  onCountdown({ ms }) {
    this.phase = 'countdown';
    this.countdownMs = ms;
    this.resetProgress();
    const slot = this.gridSlot();
    this.dynamics.reset(slot.x, slot.z, 0);
    this.placeCar();
  }

  gridSlot() {
    const players = this.room?.players ?? [];
    const index = Math.max(0, players.findIndex(p => p.id === this.client?.selfId));
    return GRID_SLOTS[index] ?? GRID_SLOTS[0];
  }

  onGo({ startedAt, trackLength, laps }) {
    this.phase = 'racing';
    this.startedAt = startedAt;
    this.trackLength = trackLength ?? this.trackLength;
    this.laps = laps ?? this.laps;
    this.lapStart = startedAt;
    this.countdownMs = 0;
  }

  onResults(message) {
    this.phase = 'results';
    this.board = message.results ?? [];
    this.dynamics.speed = Math.min(this.dynamics.speed, 4);
  }

  onLobby() {
    this.phase = 'lobby';
    this.resetProgress();
  }

  exit() {
    this.active = false;
    this.phase = 'off';
    // Take the race meshes out of the scene outright; toggling visibility on
    // the groups is not enough once a rival was deep-linked into the mirror
    // pass, and the old car would keep rendering beside the cruise car.
    this.group.remove(this.carMesh);
    this.carMesh = null;
    this.wheels = [];
    this.group.visible = false;
    this.rivalGroup.visible = false;
    this.clearRivals();
    this.finishHold = 0;
    this.resultsShown = false;
    const road = this.game.roadSystem;
    if (this.savedRoad) {
      road.getRoadCenterX = this.savedRoad.x;
      road.getRoadCenterY = this.savedRoad.y;
      road.getRoadAngle = this.savedRoad.angle;
      road.getRoadPitch = this.savedRoad.pitch;
    }
    this.savedRoad = null;
    this.game.camera.far = 1120;
    this.game.camera.updateProjectionMatrix();
    // Restore the cruise world's geometry under the saved curves before the
    // next cruise frame reads it.
    for (const chunk of road.chunks) for (const part of chunk.surfaces) part.bend(road, chunk.z);
    for (const light of road.streetlights) road.placeLamp(light);
    for (const gantry of road.gantries) road.place(gantry, gantry.userData.baseZ);
    this.game.traffic.group.visible = true;
    this.game.car.group.visible = true;
    this.cameraControllerReset();
    this.clearRivals();
    this.room = null;
  }

  cameraControllerReset() {
    this.game.cameraController.initialized = false;
  }

  // --- simulation --------------------------------------------------------

  gridHolds() {
    return this.phase === 'lobby' || this.phase === 'countdown';
  }

  update(dt, input) {
    if (!this.active) return;
    const dyn = this.dynamics;
    if (this.finishHold > 0) {
      this.finishHold -= dt;
      if (this.finishHold <= 0 && this.phase === 'finished') {
        // Hosts close the race for the room; everyone else waits for results.
        if (this.client?.isHost) this.client.host('finish');
        this.finishedAt = performance.now();
      }
    }
    if (this.phase === 'countdown') this.countdownMs = Math.max(0, this.countdownMs - dt * 1000);
    const frozen = this.phase === 'results';

    if (frozen) {
      dyn.speed = damp(dyn.speed, 0, 2.2, dt);
      dyn.step(dt, {}, {});
    } else {
      const steps = Math.max(1, Math.ceil(dt * 90));
      const sub = dt / steps;
      for (let i = 0; i < steps; i++) {
        if (this.gridHolds()) {
          // Grid cars sit until the lights go out, but steering still reads so
          // the player can feel the wheel.
          dyn.step(sub, { ...input, forward: false, backward: false, drift: false }, {});
        } else {
          dyn.step(sub, input, {});
        }
      }
    }
    this.placeCar();
    this.updateRivals(dt);
    this.updateProgress(dt);
    this.sendTelemetry(dt);
    this.syncAudio(dt);
  }

  placeCar() {
    const dyn = this.dynamics;
    if (!this.carMesh) return;
    this.carMesh.position.set(dyn.x, 0, dyn.z);
    // The nose follows the heading; the body then adds its slip angle so a
    // drift reads as the car rotating past its travel direction.
    this.carMesh.rotation.set(0, dyn.yaw + (this.phase === 'racing' ? dyn.slipAngle * 0.35 : 0), 0, 'YXZ');
    if (this.carChassis) {
      this.carChassis.rotation.z = dyn.roll * 0.9;
      this.carChassis.rotation.x = dyn.pitch;
    }
    if (this.tailHalo) {
      this.tailHalo.material.opacity = 0.5 + dyn.braking * 0.5;
      this.tailHalo.scale.setScalar(1.4 + dyn.braking * 0.7);
    }
    if (this.tailMat) this.tailMat.color.setScalar(1 + dyn.braking * 2.4);
    for (const wheel of this.wheels) {
      const inner = wheel.userData.inner;
      if (!inner) continue;
      inner.rotation.x = dyn.wheelSpin * (wheel.userData.spin ?? 1);
      // Front wheels turn with the steering lock — the clearest visual cue of
      // steering response from the chase camera.
      if (wheel.userData.steer) wheel.rotation.y = dyn.steerAngle;
    }
    this.game.cameraTarget = this.carMesh;
  }

  updateRivals(dt) {
    const now = performance.now();
    for (const [id, rival] of this.client?.rivals ?? []) {
      rival.update(dt, now);
      const mesh = this.rivalMeshes.get(id) ?? this.spawnRivalMesh(rival);
      mesh.position.set(rival.render.x, 0, rival.render.z);
      mesh.rotation.set(0, rival.render.yaw + (rival.render.drift ?? 0) * 0.6, 0, 'YXZ');
      const chassis = mesh.userData.chassis;
      if (chassis) {
        chassis.rotation.z = (rival.render.drift ?? 0) * -0.12;
        chassis.rotation.x = Math.max(-0.03, Math.min(0.03, -(rival.render.accel ?? 0) * 0.002));
      }
      for (const wheel of mesh.userData.wheels ?? []) {
        const inner = wheel.userData.inner;
        if (!inner) continue;
        inner.rotation.x = (rival.render.spin ?? 0) * (wheel.userData.spin ?? 1);
        if (wheel.userData.steer) wheel.rotation.y = (rival.render.steer ?? 0) * 0.5;
      }
    }
    // Remove meshes for racers who left.
    for (const [id, mesh] of this.rivalMeshes) {
      if (this.client?.rivals.has(id)) continue;
      this.rivalGroup.remove(mesh);
      this.rivalMeshes.delete(id);
    }
  }

  spawnRivalMesh(rival) {
    const spec = VEHICLES[rival.car] ?? VEHICLES[0];
    const built = createVehicle(this.game.car.assets, spec.model, {
      paint: rival.color || spec.color, accent: spec.accent
    });
    const tail = halo(0xff1230, 1.4);
    tail.position.set(0, spec.tailY ?? 0.78, spec.length / 2 - 0.05);
    const tag = tagFor(rival.name, rival.color || spec.color);
    built.root.add(built.chassis, tail, tag);
    built.root.userData.rival = rival;
    built.root.userData.wheels = built.wheels;
    built.root.userData.chassis = built.chassis;
    this.rivalGroup.add(built.root);
    this.rivalMeshes.set(rival.id, built.root);
    return built.root;
  }

  clearRivals() {
    for (const mesh of this.rivalMeshes.values()) this.rivalGroup.remove(mesh);
    this.rivalMeshes.clear();
  }

  renderRivals() { /* meshes are created lazily as poses arrive */ }

  updateProgress() {
    // Keep measuring once finished, so the final distance is stable, but do not
    // let the crossing frame double-count.
    if (this.phase !== 'racing' && this.phase !== 'finished') return;
    const dz = this.lastZ - this.dynamics.z;
    if (dz > 0 && dz < 30) this.progress += dz;
    this.lastZ = this.dynamics.z;
    if (this.phase === 'finished') return;
    const lap = Math.floor(this.progress / this.trackLength);
    if (lap > this.lap) {
      const now = performance.now();
      const lapTime = (now - this.lapStart) / 1000;
      if (!this.bestLap || lapTime < this.bestLap) this.bestLap = lapTime;
      this.lapStart = now;
      this.lap = lap;
      if (this.lap >= this.laps && this.finishTime === null) {
        this.finishTime = Math.max(0, (now - this.startedAt) / 1000);
        this.phase = 'finished';
        // The finish line stays lit for a beat so the crossing reads on screen.
        this.finishHold = 1.4;
      }
    }
  }

  sendTelemetry(dt) {
    if (!this.client || this.phase === 'off' || !this.client.room) return;
    this.telemetryClock += dt;
    if (this.telemetryClock < 0.1) return;
    this.telemetryClock = 0;
    const dyn = this.dynamics;
    this.client.setPose(dyn.x, dyn.z, Math.abs(dyn.speed), dyn.yaw, dyn.slipAngle, dyn.braking);
  }

  syncAudio(dt) {
    const dyn = this.dynamics;
    const sound = this.game.soundManager;
    sound?.updateEngineSound(Math.abs(dyn.speedKmh));
    // Tyre scrub on the limit, so a slide is audible as well as visible.
    this.tyreClock = (this.tyreClock ?? 0) - dt;
    if (dyn.tyreSqueal > 0.55 && this.tyreClock <= 0) {
      sound?.playTyreScrub?.(dyn.tyreSqueal);
      this.tyreClock = 0.45;
    }
  }

  // Race camera target: same chase rig as the cruise car, but fed by the race mesh.
  get cameraGroup() {
    return {
      group: this.carMesh,
      speed: Math.abs(this.dynamics.speed),
      maxSpeed: this.dynamics.maxSpeed,
      steerAngle: this.dynamics.steer * 0.25,
      driftAngle: this.dynamics.slipAngle * 0.4,
      lateralVelocity: 0,
      roadAngle: this.carMesh.rotation.y - this.dynamics.slipAngle * 0.5,
      bodyPitch: 0
    };
  }
}

function tagFor(name, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(7,12,26,0.8)';
  ctx.beginPath();
  ctx.roundRect(10, 26, 492, 76, 38);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#f4f7ff';
  ctx.font = '600 46px Saira, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(name).slice(0, 12).toUpperCase(), 256, 66);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false, depthTest: false, toneMapped: false }));
  sprite.scale.set(3.1, 0.78, 1);
  sprite.position.y = 2.5;
  return sprite;
}
