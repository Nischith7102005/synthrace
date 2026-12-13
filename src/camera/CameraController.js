import * as THREE from 'three';

export class CameraController {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'chase';
    this.offset = new THREE.Vector3();
    this.rotation = new THREE.Quaternion();
    this.basis = new THREE.Euler(0, 0, 0, 'YXZ');
    this.turn = new THREE.Euler(0, 0, 0, 'YXZ');
    this.droneAngle = 0;
    this.orbit = this.height = this.distance = this.pitch = this.pan = this.sway = 0;
    this.initialized = false;
  }

  setMode(mode) {
    if (mode === 'drone' && this.mode !== 'drone') this.droneAngle = 0;
    this.mode = mode;
  }

  toggleMode() {
    this.setMode(this.mode === 'chase' ? 'hood' : this.mode === 'hood' ? 'drone' : 'chase');
    return this.mode;
  }

  update(dt, car) {
    const camera = this.camera;
    const speed = Math.abs(car.speed) / car.maxSpeed;
    const portrait = THREE.MathUtils.clamp(1.25 - camera.aspect, 0, 1);
    let fov = 50 + 4 * speed + 13 * portrait;
    let distance = Math.max(7.1 + 1.12 * speed, 2.3 + 1.78 / (camera.aspect * Math.tan(fov * Math.PI / 360)));
    let height = 2.02 + 0.51 * speed + portrait * 0.25;
    let pitch = -0.083;
    // Camera reacts to the same inputs the car does: a little steer lead, a
    // little slide lag. Drifts swing the chase camera wide of the nose.
    let pan = -car.steerAngle * 0.34;
    let sway = -(car.lateralVelocity ?? 0) * 0.13;
    let orbit = 0;

    if (this.mode === 'hood') {
      distance = -0.44;
      height = 1.465;
      pitch = -0.075 + car.bodyPitch * 0.33;
      pan = -car.steerAngle - car.driftAngle;
      sway = Math.sin(pan) * distance;
      fov = 59 + 4 * speed + 12 * portrait;
    } else if (this.mode === 'drone') {
      this.droneAngle += dt * 0.24;
      orbit = this.droneAngle;
      distance = 8.6 + 2.5 * portrait;
      height = 3.4 + Math.sin(orbit * 1.5) * 1.2;
      pitch = -Math.atan2(height - 0.72, distance);
      pan = sway = 0;
      fov = 44 + 16 * portrait;
    }

    // Spring only the *relative* rig. Smoothing world Z made the car change size
    // at different frame rates, and put the hood camera back inside the cabin.
    const blend = this.initialized ? 1 - Math.exp(-dt * 6.2) : 1;
    this.initialized = true;
    this.orbit += Math.atan2(Math.sin(orbit - this.orbit), Math.cos(orbit - this.orbit)) * blend;
    // Speed shake: a few millimetres of road buzz, proportional to v² so the
    // top end feels fast without ever making the HUD hard to read.
    this.shakeTime = (this.shakeTime ?? 0) + dt;
    const shakeAmount = this.mode === 'hood' ? 0.0016 : 0.0026;
    const shake = speed * speed * shakeAmount;
    this.shakeX = Math.sin(this.shakeTime * 37.7) * shake;
    this.shakeY = Math.cos(this.shakeTime * 52.3) * shake * 0.7;
    this.sway += (sway - this.sway) * blend;
    this.pan += (pan - this.pan) * blend;
    this.pitch += (pitch - this.pitch) * blend;
    this.distance += (distance - this.distance) * blend;
    this.height += (height - this.height) * blend;
    this.basis.set((car.group?.rotation.x ?? 0) * 0.6, car.roadAngle ?? car.group.rotation.y, 0);
    this.offset.set(this.sway + this.distance * Math.sin(this.orbit), this.height,
      this.distance * Math.cos(this.orbit)).applyEuler(this.basis);
    camera.position.copy(car.group.position).add(this.offset);
    camera.position.x += this.shakeX ?? 0;
    camera.position.y += this.shakeY ?? 0;
    this.turn.set(this.pitch + (this.shakeY ?? 0) * 0.4, this.orbit + this.pan + (this.shakeX ?? 0) * 0.25, 0);
    camera.quaternion.setFromEuler(this.basis).multiply(this.rotation.setFromEuler(this.turn));
    if (Math.abs(fov - camera.fov) > 0.001) {
      camera.fov += (fov - camera.fov) * blend;
      camera.updateProjectionMatrix();
    }
  }
}
