import * as THREE from 'three';
import { SoundManager } from './audio/SoundManager.js';
import { RoadSystem } from './world/RoadSystem.js';
import { Biomes } from './world/Biomes.js';
import { FlyingCreatures } from './world/FlyingCreatures.js';
import { Car } from './entities/Car.js';
import { Traffic } from './entities/Traffic.js';
import { Weather } from './systems/Weather.js';
import { CameraController } from './camera/CameraController.js';
import { UI } from './ui/UI.js';
import { Resolution } from './render/Resolution.js';
import { RoadMirror } from './render/RoadMirror.js';
import { RaceMode } from './race/RaceMode.js';
import { SkidFX } from './entities/SkidFX.js';

const drivingKeys = {
  KeyW: 'forward', ArrowUp: 'forward', KeyS: 'backward', ArrowDown: 'backward',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'drift'
};

export class Game {
  constructor(assets, { renderer } = {}) {
    this.renderer = renderer ?? new THREE.WebGLRenderer({ powerPreference: 'high-performance', antialias: true });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.info.autoReset = false;
    document.getElementById('canvas-container').appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x354172, 0.0058);
    this.scene.environment = assets.probe;
    this.scene.environmentIntensity = 1.5;
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.095, 1120);
    this.camera.layers.enable(1);
    this.input = { forward: false, backward: false, left: false, right: false, drift: false };
    this.soundManager = new SoundManager();
    this.roadSystem = new RoadSystem(this.scene, assets);
    this.roadSystem.keyLight = null;
    this.biomes = new Biomes(this.scene, this.roadSystem, assets);
    this.flyingCreatures = new FlyingCreatures(this.scene);
    this.flyingCreatures.group.visible = false;
    this.car = new Car(this.scene, this.roadSystem, this.soundManager, assets);
    this.traffic = new Traffic(this.scene, this.roadSystem, assets);
    this.skidFX = new SkidFX(this.scene);
    this.weather = new Weather(this.scene);
    this.cameraController = new CameraController(this.camera);
    this.race = new RaceMode(this);
    this.mirror = new RoadMirror(this.roadSystem);
    this.resolution = new Resolution(this.renderer, this.mirror);
    this.setupLighting();
    this.ui = new UI(this);
    this.bindInputs();
    this.resize();
    window.addEventListener('resize', () => this.resize());

    // Warm the GPU once behind the title, not continuously while waiting for input.
    this.update(0);
    this.render();
    this.lastTime = null;
    this.animate = this.animate.bind(this);
    requestAnimationFrame(this.animate);
  }

  setupLighting() {
    const moon = new THREE.DirectionalLight(0x9bc4ff, 1.14);
    moon.position.set(3, 6, -4);
    const rim = new THREE.DirectionalLight(0xff619b, 0.88);
    rim.position.set(-5, 2, 3);
    const fill = new THREE.HemisphereLight(0x9ebaff, 0x221832, 0.78);
    // Only the nearest lamp needs a moving highlight on the clearcoat. Its
    // range ends before it wraps; more distant illumination is baked into the deck.
    this.keyLight = new THREE.PointLight(0xffdec0, 135, 17.5, 2);
    this.scene.add(moon, rim, fill, this.keyLight);
    this.roadSystem.keyLight = this.keyLight;
    // The city owns its lit streetlights; country biomes use their own fixtures.
    this.roadSystem.setLampsActive = (biome, active) => {
      this.lampZones ??= {};
      this.lampZones[biome] = active;
      const show = !!this.lampZones[0];
      this.roadSystem.lampBatches.forEach(batch => batch.visible = show);
      this.roadSystem.lampCones.forEach(batch => batch.visible = show);
      this.keyLight.intensity = show ? 135 : 24;
    };
  }

  resize() {
    this.camera.aspect = window.innerWidth / Math.max(window.innerHeight, 1);
    this.camera.updateProjectionMatrix();
    this.resolution.resize();
  }

  clearInput() {
    for (const key in this.input) this.input[key] = false;
    this.lastTime = null;
    this.resolution.reset();
  }

  bindInputs() {
    window.addEventListener('keydown', event => {
      const key = drivingKeys[event.code];
      if (!key || event.defaultPrevented || !this.ui.hasStarted || this.ui.isPaused ||
          event.target.matches('input, textarea, select, [contenteditable]') ||
          (this.ui.race?.isOpen && !this.race.active)) return;
      event.preventDefault();
      if (this.car.autoCruise) this.ui.toggleAutoCruise();
      this.input[key] = true;
    });
    window.addEventListener('keyup', event => {
      const key = drivingKeys[event.code];
      if (key) this.input[key] = false;
    });
    window.addEventListener('blur', () => this.clearInput());
    document.addEventListener('visibilitychange', () => this.clearInput());
  }

  update(dt) {
    if (this.race.active) return this.updateRace(dt);
    // Bound physics steps, but integrate the entire frame including its remainder.
    // The renderer, camera, scenery, mixer and HUD are never run per substep.
    const steps = Math.ceil(dt * 90);
    const car = this.car;
    for (let i = 0; i < steps; i++) {
      car.advance(dt / steps, this.input, this.traffic.getVehicles());
      this.traffic.advance(dt / steps, car);
    }
    car.syncPose();
    this.skidFX.update(dt, car);
    this.traffic.syncPose(car.z);
    this.roadSystem.update(car.z, car);
    this.biomes.update(dt, car.z);
    this.weather.update(dt, car);
    if (this.flyingCreatures.group.visible) this.flyingCreatures.update(dt, car.z);
    this.cameraController.update(dt, car);
    const wet = this.roadSystem.asphaltMat.uniforms.wet;
    wet.value = THREE.MathUtils.damp(wet.value, this.weather.currentMode === 'rain' ? 1 : 0.22, 1.4, dt);
    const lampZ = Math.round((car.z + 6) / 32) * 32 - 6;
    this.roadSystem.place(this.keyLight, lampZ, car.lateralOffset > 0 ? 6.9 : -6.9);
    this.keyLight.position.y += 8.68;
    this.scene.environmentRotation.y = Math.sin(car.z * 0.042) * 0.38;
  }

  // Multiplayer: the cruise traffic is paused and the race owns the camera.
  updateRace(dt) {
    const race = this.race;
    race.update(dt, this.input);
    this.scrollRaceWorld(race.dynamics.z);
    this.biomes.update(dt, race.dynamics.z);
    this.weather.update(dt, { group: race.carMesh, z: race.dynamics.z });
    if (this.flyingCreatures.group.visible) this.flyingCreatures.update(dt, race.dynamics.z);
    this.cameraController.update(dt, race.cameraGroup);
    const wet = this.roadSystem.asphaltMat.uniforms.wet;
    wet.value = THREE.MathUtils.damp(wet.value, this.weather.currentMode === 'rain' ? 1 : 0.22, 1.4, dt);
    const lampZ = Math.round((race.dynamics.z + 6) / 32) * 32 - 6;
    this.roadSystem.place(this.keyLight, lampZ, race.dynamics.x > 0 ? 6.9 : -6.9);
    this.keyLight.position.y += 8.68;
  }

  // The road chunks, lamps and gantries are laid out in continuous laps in the
  // main game. A race is a finite course, so instead of wrapping geometry past
  // its cover it recycles a chunk only when the player has left it behind —
  // staying flat and straight under the race's zeroed road curves.
  scrollRaceWorld(z) {
    const road = this.roadSystem;
    const covered = road.chunkLength * road.numChunks;
    let moved = false;
    for (const chunk of road.chunks) {
      // Skip while the chunk is still near the player; wrap only once its far
      // end is more than 150 m behind (same rule as the cruise loop).
      if (chunk.z - road.chunkLength - z <= 150) continue;
      chunk.z -= covered;
      for (const part of chunk.surfaces) part.bend(road, chunk.z);
      // Chunk-local walls move with the chunk; the deck's world-space vertices
      // are rewritten above, so the old offset is harmless for it and required
      // for the walls.
      moved = true;
    }
    for (const light of road.streetlights) {
      if (light.userData.baseZ - z <= 180) continue;
      light.userData.baseZ -= covered;
      road.placeLamp(light);
      moved = true;
    }
    for (const gantry of road.gantries) {
      if (gantry.userData.baseZ - z <= 175) continue;
      gantry.userData.baseZ -= 224 * road.gantries.length;
      road.place(gantry, gantry.userData.baseZ);
      moved = true;
    }
    const uniforms = road.asphaltMat.uniforms;
    if (this.race.carMesh) {
      this.race.carMesh.updateMatrix();
      uniforms.toCar.value.copy(this.race.carMesh.matrix).invert();
    }
    uniforms.brake.value = this.race.dynamics.braking;
    return moved;
  }

  render() {
    this.renderer.info.reset();
    this.mirror.render(this.renderer, this.scene, this.camera, this.race.active ? this.race.carMesh : this.car);
    this.renderer.render(this.scene, this.camera);
  }

  animate(now) {
    requestAnimationFrame(this.animate);
    if (document.hidden || this.ui.isPaused) {
      this.lastTime = null;
      return;
    }
    const elapsed = this.lastTime === null ? 0 : Math.max(0, now - this.lastTime) / 1000;
    this.lastTime = now;
    if (!this.ui.hasStarted) {
      if (this.soundManager.isPlaying) this.ui.update(0.05);
      return;
    }
    this.resolution.sample(elapsed);
    const dt = Math.min(0.1, elapsed);
    this.update(dt);
    this.ui.update(dt);
    this.render();
  }
}
