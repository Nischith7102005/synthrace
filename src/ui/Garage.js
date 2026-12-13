import * as THREE from 'three';
import { VEHICLES } from '../driving/vehicles.js';
import { createVehicle } from '../entities/vehicle-assembly.js';

// A private, tiny three.js studio: reflective turntable, neon key lights and
// one of the generated car models. It runs inside the pause menu's Garage
// panel, so the player can see the car they are about to drive — the old
// picker was a row of text buttons.
export class Garage {
  constructor(assets, { renderer } = {}) {
    this.assets = assets;
    this.rendererFactory = renderer;
    this.canvas = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.vehicle = null;
    this.index = 0;
    this.angle = 0.6;
    this.running = false;
    this.visible = false;
    this.clock = new THREE.Clock();
    this.spin = 0;
  }

  mount(canvas) {
    if (this.renderer) {
      // The renderer keeps drawing into the canvas it was built with, so the
      // panel can be torn down and reopened without losing the WebGL context.
      if (canvas !== this.renderer.domElement) {
        canvas.replaceWith(this.renderer.domElement);
        this.renderer.domElement.id = 'garage-canvas';
      }
      this.canvas = this.renderer.domElement;
      this.resize();
      return;
    }
    this.canvas = canvas;
    this.renderer = this.rendererFactory
      ? this.rendererFactory({ canvas })
      : new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.canvas = this.renderer.domElement;
    this.scene = new THREE.Scene();
    // Studio environment: a dark gradient dome in which the paint can find a
    // sky-coloured reflection high up and a neon strip at the sides.
    this.scene.environment = this.buildEnvironment();
    this.scene.environmentIntensity = 1.1;
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
    this.camera.position.set(4.4, 1.7, 4.9);
    this.camera.lookAt(0, 0.62, 0);
    const key = new THREE.DirectionalLight(0xfff1dd, 2.6);
    key.position.set(3.4, 5.4, 2.6);
    const rim = new THREE.DirectionalLight(0x54c6ff, 2.4);
    rim.position.set(-4.4, 2.4, -3.2);
    const pink = new THREE.PointLight(0xff2a68, 18, 14, 2);
    pink.position.set(-2.6, 1.1, 3.3);
    const fill = new THREE.HemisphereLight(0x8fb4ff, 0x0b0f1c, 0.9);
    this.scene.add(key, rim, pink, fill);
    // Turntable: a glossy dark disc that catches the lights.
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(3.05, 3.2, 0.09, 64),
      new THREE.MeshStandardMaterial({ color: 0x0a0e19, roughness: 0.18, metalness: 0.75 })
    );
    disc.position.y = -0.05;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.06, 0.015, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0xff2a68, toneMapped: false })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.012;
    this.scene.add(disc, ring);
    this.disc = disc;
    this.resize();
    window.addEventListener('resize', () => this.visible && this.resize());
  }

  buildEnvironment() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, size);
    gradient.addColorStop(0, '#9fb8ff');
    gradient.addColorStop(0.42, '#20315c');
    gradient.addColorStop(0.5, '#0a1020');
    gradient.addColorStop(1, '#02040a');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    // Soft studio bars, the classic automotive light strips for paint.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(0, size * 0.14, size, 8);
    ctx.fillStyle = 'rgba(120,200,255,0.55)';
    ctx.fillRect(size * 0.1, size * 0.3, size * 0.12, size * 0.34);
    ctx.fillStyle = 'rgba(255,90,140,0.5)';
    ctx.fillRect(size * 0.78, size * 0.3, size * 0.12, size * 0.34);
    const texture = new THREE.CanvasTexture(canvas);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  setVehicle(index) {
    this.index = ((index % VEHICLES.length) + VEHICLES.length) % VEHICLES.length;
    const spec = VEHICLES[this.index];
    if (this.vehicle) {
      this.scene.remove(this.vehicle.root);
      this.vehicle = null;
    }
    this.vehicle = createVehicle(this.assets, spec.model, { paint: spec.color, accent: spec.accent });
    // Cars are modelled with the nose toward -z; turn them so the front three
    // quarter faces the camera at rest.
    this.vehicle.root.rotation.y = Math.PI * 0.82;
    this.scene.add(this.vehicle.root);
    this.frameCamera();
    this.spin = 0;
  }

  // Pull the camera back for bigger cars so the 6x6 never clips the frame,
  // and keep the horizon of the turntable at a constant height.
  frameCamera() {
    if (!this.vehicle || !this.camera) return;
    const box = new THREE.Box3().setFromObject(this.vehicle.root);
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.z) * 0.5;
    const distance = radius * 2.32 + 1.5;
    const height = Math.max(1.55, size.y * 1.15);
    this.camera.position.set(distance * 0.64, height + 0.35, distance * 0.72);
    this.camera.lookAt(0, Math.min(0.9, size.y * 0.42), 0);
    this.camera.updateProjectionMatrix();
    // Keep the disc proportional to the car footprint.
    if (this.disc) this.disc.scale.setScalar(Math.max(1, radius / 1.85));
  }

  resize() {
    if (!this.renderer) return;
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  show(index) {
    this.visible = true;
    if (!this.canvas) return;
    if (this.index !== index || !this.vehicle) this.setVehicle(index);
    requestAnimationFrame(() => {
      this.resize();
      this.renderFrame(0);
    });
    if (!this.running) {
      this.running = true;
      this.loop = () => {
        if (!this.visible) { this.running = false; return; }
        this.renderFrame(this.clock.getDelta());
        requestAnimationFrame(this.loop);
      };
      requestAnimationFrame(this.loop);
    }
  }

  hide() {
    this.visible = false;
    this.running = false;
  }

  renderFrame(dt) {
    if (!this.renderer || !this.vehicle) return;
    this.spin += dt;
    // A slow turntable plus a hint of wheel roll, so the car never looks fossilised.
    this.vehicle.root.rotation.y = Math.PI * 0.82 + Math.sin(this.spin * 0.28) * 0.32;
    for (const wheel of this.vehicle.wheels) {
      const inner = wheel.userData.inner;
      if (inner) inner.rotation.x = this.spin * 0.25 * (wheel.userData.spin ?? 1);
    }
    const bob = Math.sin(this.spin * 0.7) * 0.008;
    this.vehicle.chassis.position.y = bob;
    const pulse = 0.96 + 0.04 * Math.sin(this.spin * 1.4);
    this.scene.environmentIntensity = 1.1 * pulse;
    this.renderer.render(this.scene, this.camera);
  }
}
