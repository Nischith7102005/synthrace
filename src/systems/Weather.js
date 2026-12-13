import * as THREE from 'three';
import { glow } from '../render/assets.js';

// Positions stay on the GPU. Falling streaks are wrapped in a volume around the
// car, but travel in world space instead of following the camera like a curtain.
export class Weather {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.time = 0;
    this.createRain();
    this.createFireflies();
    this.setMode('rain');
  }

  createRain() {
    const count = 1250;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const x = Math.random() * 48, y = Math.random() * 23, z = Math.random() * 68;
      positions.set([x, y, z, x, y, z], i * 6);
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.rainMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, offset: { value: new THREE.Vector3() }, speed: { value: 0 } },
      vertexShader: `
        uniform float time, speed;
        uniform vec3 offset;
        varying float alpha;
        void main() {
          float tail = float(gl_VertexID % 2);
          float rate = 22.0 + 9.0 * fract(position.y * 96.7);
          vec3 p = position - offset + time * vec3(-2.8, -rate, 0.0);
          p = mod(p, vec3(48.0, 23.0, 68.0)) - vec3(24.0, 0.0, 48.0);
          p += tail * vec3(-0.062, -0.016 * rate, 0.011 * speed);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          alpha = (0.035 + tail * 0.135) * smoothstep(1.8, 7.0, -mv.z) * (1.0 - smoothstep(15.0, 48.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying float alpha;
        void main() { gl_FragColor = vec4(0.66, 0.8, 1.0, alpha); }
      `
    });
    this.rainPoints = new THREE.LineSegments(geometry, this.rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.layers.set(1);
    this.group.add(this.rainPoints);
  }

  createFireflies() {
    const geometry = new THREE.BufferGeometry();
    const points = [];
    for (let i = 0; i < 225; i++) points.push(Math.random() * 45 - 22.5, Math.random() * 10, Math.random() * 110 - 94);
    this.homes = new Float32Array(points);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3).setUsage(THREE.DynamicDrawUsage));
    this.fireflyPoints = new THREE.Points(geometry, new THREE.PointsMaterial({
      size: 1.36, color: 0xf5f47c, map: glow, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
    }));
    this.group.add(this.fireflyPoints);
  }

  setMode(mode) {
    this.currentMode = mode;
    this.rainPoints.visible = mode === 'rain';
    this.fireflyPoints.visible = mode === 'fireflies';
  }

  update(dt, car) {
    this.time += dt;
    this.group.position.copy(car.group.position);
    if (this.rainPoints.visible) {
      const uniforms = this.rainMat.uniforms;
      uniforms.time.value = this.time;
      uniforms.offset.value.copy(this.group.position);
      uniforms.speed.value = Math.abs(car.speed);
    }
    if (this.fireflyPoints.visible) {
      const pos = this.fireflyPoints.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const t = this.time + i * 1.42;
        pos.setXYZ(i, this.homes[i * 3] + Math.sin(t * 0.7), this.homes[i * 3 + 1] + Math.cos(t * 0.81) * 0.65,
          (this.homes[i * 3 + 2] + 94 + (car.distanceTraveled ?? 0)) % 110 - 94);
      }
      pos.needsUpdate = true;
    }
  }
}
