// Vehicle dynamics for the racing mode.
//
// A right-handed simplification of a bicycle model: a lateral tyre force with a
// friction circle, longitudinal mass, speed-squared drag and a handbrake that
// collapses rear grip. Yaw is integrated from the steering angle, so the car
// visibly rotates into a slide rather than sliding sideways without rotating.
//
// Axes follow the game: x across the road (positive to the right), z forward is
// negative, yaw = 0 points straight ahead down the deck.
//
// All internal work happens in SI: metres and m/s. The numbers below are tuned
// so a Coupe reaches ~100 km/h in about 5 s and tops out near 245 km/h.
import * as THREE from 'three';

const { clamp, damp } = THREE.MathUtils;

export { VEHICLES } from './vehicles.js';

// yaw is the heading of the car; travel direction is always the car's nose,
// with a drift component on top.
import { RoadVehicle } from './RoadVehicle.js';

/**
 * Race-flavoured wrapper around the shared RoadVehicle.
 *
 * The multiplayer grid runs on a flat, straight runway, so the frame is a
 * constant. The wall rule is the racing shoulder: a hard limit that bleeds
 * speed, straightens the car and calls onWallHit — the race HUD uses that for
 * the respawn chime.
 */
export class VehicleDynamics extends RoadVehicle {
  constructor(spec) {
    super(spec, () => ({ x: 0, y: 0, angle: 0, grade: 0 }));
    this.lateralLimit = 8.1;
  }

  // Kept for the race code that reads these names.
  get kmh() { return this.speedKmh; }
  get drift() { return this.slipAngle; }

  step(dt, input = {}, options = {}) {
    super.step(dt, input, options);
    // Wall: glancing scrapes cost speed and straighten; never teleport.
    const limit = this.lateralLimit - this.spec.width * 0.5;
    if (Math.abs(this.x) > limit) {
      this.x = Math.sign(this.x) * limit;
      this.speed = Math.max(4, this.speed * 0.9);
      this.slip *= 0.35;
      this.yawRate *= -0.3;
      this.yaw *= 0.6;
      this.onWallHit?.();
    }
    return this;
  }
}
