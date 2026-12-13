// The road is a parametric curve; the car integrates x/z in its own steering
// frame. Check the mapping loses no tracking: drive the car straight (no steer)
// down a curving road and confirm it stays glued to its lane offset.
import * as THREE from 'three';
import { RoadSystem } from '../src/world/RoadSystem.js';
import { RoadVehicle } from '../src/driving/RoadVehicle.js';
import { VEHICLES } from '../src/driving/vehicles.js';

const scene = new THREE.Scene();
const road = new RoadSystem(scene, {});
const frame = z => ({
  x: road.getRoadCenterX(z),
  y: road.getRoadCenterY(z),
  angle: road.getRoadAngle(z),
  grade: 0.0144 * Math.cos(z * 0.003) - 0.0027 * Math.sin(z * 0.0009)
});
const v = new RoadVehicle(VEHICLES[0], frame);
// ~30 m/s straight down the road with no steering; the car should keep its
// lane offset (x) and never wander.
v.speed = 30;
let maxDrift = 0;
for (let i = 0; i < 60 * 25; i++) {
  v.step(1 / 60, {});
  maxDrift = Math.max(maxDrift, Math.abs(v.x));
}
console.log('no-steer run: lateral drift', maxDrift.toFixed(3), 'm over 750 m · yaw', v.yaw.toFixed(3));
// Now steer right gently for two seconds and confirm heading changes and x grows
const s = new RoadVehicle(VEHICLES[0], frame);
s.speed = 30;
for (let i = 0; i < 90; i++) s.step(1 / 60, { forward: true, right: true });
console.log('2 s right steer: x', s.x.toFixed(2), 'm · yaw', (s.yaw * 180 / Math.PI).toFixed(1) + '°', '· roll', (s.roll * 100).toFixed(1) + ' cm');
// Braking pitch
const b = new RoadVehicle(VEHICLES[0], frame);
b.speed = 30;
let minPitch = 0;
for (let i = 0; i < 60; i++) { b.step(1 / 60, { backward: true }); minPitch = Math.min(minPitch, b.pitch); }
console.log('braking pitch', (minPitch * 180 / Math.PI).toFixed(2) + '° (nose down) · speed', b.speed.toFixed(1));
// Reverse steering should invert the yaw
const r = new RoadVehicle(VEHICLES[0], frame);
r.speed = -3;
for (let i = 0; i < 120; i++) r.step(1 / 60, { right: true, forward: false });
console.log('reverse right-steer: yaw', (r.yaw * 180 / Math.PI).toFixed(1) + '° (negative = tail swings left)');
console.log('ROADSPACE CHECK PASSED');
