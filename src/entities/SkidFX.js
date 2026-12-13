import * as THREE from 'three';

// Tyre smoke and road contact FX for the cruising car.
//
// A pool of billboards is spawned behind the rear axle whenever the tyres are
// past their grip budget (hard cornering, a handbrake slide, or a panicked
// brake at speed). Additive puffs read as mist on the wet night road; the pool
// recycles so a long drift never allocates.
const COUNT = 90;

export class SkidFX {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'skid-fx';
    scene.add(this.group);
    const geometry = new THREE.PlaneGeometry(1, 1);
    this.material = new THREE.MeshBasicMaterial({
      color: 0xbfd7ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.NormalBlending,
      toneMapped: false
    });
    this.mesh = new THREE.InstancedMesh(geometry, this.material, COUNT);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    this.particles = Array.from({ length: COUNT }, () => ({
      life: 0, maxLife: 1, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, size: 1, spin: 0
    }));
    this.cursor = 0;
    this.emitClock = 0;
    this.matrix = new THREE.Matrix4();
    this.quaternion = new THREE.Quaternion();
    this.scale = new THREE.Vector3();
    this.position = new THREE.Vector3();
    this.euler = new THREE.Euler();
    this.colors = new THREE.Color();
    this.tint = 0.55;
    // Spawn order is round-robin; hide everything at first.
    this.particles.forEach((particle, i) => {
      this.mesh.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
      this.mesh.setColorAt(i, this.colors.setScalar(0.6));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  emit(x, y, z, heading, intensity) {
    const particle = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % COUNT;
    // Spawn just behind the driven wheels, fanning away from the car.
    const side = Math.random() < 0.5 ? -1 : 1;
    const back = 1.15 + Math.random() * 0.7;
    const spread = 0.75;
    particle.x = x + Math.cos(heading) * side * spread * 1.1 - Math.sin(heading) * back;
    particle.z = z - Math.cos(heading) * back - Math.sin(heading) * side * spread * 1.1;
    particle.y = y + 0.16;
    particle.vx = Math.sin(heading) * -1.1 + (Math.random() - 0.5) * 1.2;
    particle.vz = Math.cos(heading) * -1.1 + (Math.random() - 0.5) * 1.2;
    particle.vy = 0.25 + Math.random() * 0.4;
    particle.life = 0.55 + Math.random() * 0.8;
    particle.maxLife = particle.life;
    particle.size = (0.55 + Math.random() * 0.55) * (0.7 + intensity);
    particle.spin = (Math.random() - 0.5) * 1.6;
  }

  update(dt, car) {
    const dyn = car?.dynamics;
    if (!dyn) return this.render(dt);
    const spinning = dyn.tyreSqueal > 0.28 || (dyn.handbrake > 0.3 && Math.abs(dyn.speed) > 5);
    this.emitClock -= dt;
    if (spinning && this.emitClock <= 0) {
      const pose = car.group.position;
      this.emit(pose.x, pose.y, pose.z, car.roadAngle ?? 0, Math.min(1.5, 0.6 + dyn.tyreSqueal * 2));
      this.emitClock = 0.028;
    }
    return this.render(dt);
  }

  render(dt) {
    const particles = this.particles;
    for (let i = 0; i < COUNT; i++) {
      const p = particles[i];
      if (p.life <= 0) {
        if (p.y > -50) {
          p.y = -100;
          this.mesh.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
        }
        continue;
      }
      p.life -= dt;
      const age = 1 - p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 1 - 1.6 * dt;
      p.vz *= 1 - 1.6 * dt;
      const size = p.size * (0.5 + age * 1.7);
      this.position.set(p.x, p.y + age * 0.5, p.z);
      this.quaternion.setFromEuler(this.euler.set(-Math.PI / 2 + 0.25, 0, p.spin * age));
      this.scale.set(size, size, size);
      this.matrix.compose(this.position, this.quaternion, this.scale);
      this.mesh.setMatrixAt(i, this.matrix);
      this.mesh.setColorAt(i, this.colors.setScalar(Math.max(0.1, 1 - age * 0.75) * this.tint));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
