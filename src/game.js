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

const drivingKeys = {
  KeyW: 'forward', ArrowUp: 'forward', KeyS: 'backward', ArrowDown: 'backward',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'drift'
};

export class Game {
  constructor(assets) {
    this.renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance', antialias: true });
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
    this.weather = new Weather(this.scene);
    this.cameraController = new CameraController(this.camera);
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
          event.target.matches('input, textarea, select, [contenteditable]')) return;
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
    // Bound physics steps, but integrate the entire frame including its remainder.
    // The renderer, camera, scenery, mixer and HUD are never run per substep.
    const steps = Math.ceil(dt * 90);
    const car = this.car;
    for (let i = 0; i < steps; i++) {
      car.advance(dt / steps, this.input, this.traffic.getVehicles());
      this.traffic.advance(dt / steps, car);
    }
    car.syncPose();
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

  render() {
    this.renderer.info.reset();
    this.mirror.render(this.renderer, this.scene, this.camera, this.car);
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
