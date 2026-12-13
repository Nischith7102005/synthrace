// Road-aware bicycle-model dynamics, shared by the cruise and the race.
//
// The old cruise car moved in a "road space" where x was lateral offset in the
// lane and z was distance travelled, and steering was a lerp on lateral
// velocity. That reads as a slot car: no yaw, no weight, no slip. This model
// integrates the car in its own steering frame instead:
//
//   · steering angle is rate-limited and speed-sensitive (lock shrinks with v)
//   · engine force falls with speed; brakes, aero drag and rolling resistance
//     act along the direction of travel
//   · the front axle requests a yaw rate; tyre grip limits what the chassis can
//     actually deliver, so the car understeers when the nose runs out of grip
//   · the handbrake collapses rear grip: the tail steps out, slip angle grows,
//     and the car rotates past its travel direction
//   · a spring-damper reads the road's curvature under each axle so the body
//     rolls in bends and pitches under acceleration and braking
//   · sign-aware steering means reversing steers like a real car
//
// None of this is tied to a specific track: `frame(z)` supplies the road centre
// line, heading and grade, so the same physics drives the cruising highway, the
// flat multiplayer grid and any future circuit.
import * as THREE from 'three';

const { clamp, damp } = THREE.MathUtils;
const GRAVITY = 9.81;

// Acceleration is traction-limited before it is power-limited. These are the
// longitudinal g a launch can actually put down on the car's driven axle.
const LAUNCH_G = { FWD: 4.6, RWD: 5.6, AWD: 7.2, '6WD': 6.4 };
const launchGrip = spec => LAUNCH_G[spec.drivetrain] ?? 5.4;

export class RoadVehicle {
  constructor(spec, frame) {
    this.spec = spec;
    this.frame = frame;
    this.x = 0;            // world x
    this.z = 0;            // world z (the car always drives toward -z)
    this.y = 0;            // world y under the tyres
    this.yaw = 0;          // relative to the road heading
    this.speed = 0;        // signed m/s along the nose
    this.steer = 0;        // normalised steering input, −1..1
    this.steerAngle = 0;   // actual front wheel angle, radians
    this.yawRate = 0;
    this.slip = 0;         // sideways velocity, m/s (car frame)
    this.slipAngle = 0;    // atan2(slip, speed)
    this.accel = 0;        // longitudal acceleration, m/s²
    this.accelLateral = 0;
    this.grip = 1;         // remaining tyre grip, 0..1
    this.tyreSqueal = 0;
    this.braking = 0;      // 0..1, smoothed, drives brake lights
    this.throttle = 0;
    this.handbrake = 0;
    this.roll = 0;         // body roll, radians (positive = leaning right)
    this.pitch = 0;        // body pitch, radians (positive = nose up)
    this.rollRate = 0;
    this.pitchRate = 0;
    this.distance = 0;
    this.wheelSpin = 0;    // accumulated wheel rotation, radians
    this.heading = 0;      // absolute heading, radians
    this.onWallHit = null;
    this.offRoad = 0;
    this.lateralLimit = 8.1;
  }

  reset(x = 0, z = 0, yaw = 0) {
    this.x = Number.isFinite(x) ? x : 0;
    this.z = Number.isFinite(z) ? z : 0;
    this.yaw = Number.isFinite(yaw) ? yaw : 0;
    this.speed = 0;
    this.steer = this.steerAngle = this.yawRate = this.slip = this.slipAngle = 0;
    this.accel = this.accelLateral = this.roll = this.pitch = this.rollRate = this.pitchRate = 0;
    this.grip = 1;
    this.tyreSqueal = this.braking = this.throttle = this.handbrake = 0;
    this.distance = this.wheelSpin = 0;
    this.offRoad = 0;
    return this;
  }

  setSpec(spec) {
    this.spec = spec;
    this.speed = Math.sign(this.speed) * Math.min(Math.abs(this.speed), spec.topSpeed);
  }

  get speedKmh() { return Math.abs(this.speed) * 3.6; }
  get maxSpeed() { return this.spec.topSpeed; }
  /** Steering angle used by the front wheels' visual pose. */
  get wheelAngle() { return this.steerAngle; }
  /** Lateral position relative to the road centre line, in metres. */
  get lateralOffset() { return this.x; }

  // Mirrors the old Car API so the HUD, audio and weather code keep reading
  // familiar properties.
  get distanceTraveled() { return this.distance; }
  get steerAngleVisual() { return this.steerAngle; }

  /**
   * One fixed substep. `input` is { forward, backward, left, right, drift }.
   * `tuning` can cap speed (auto cruise), disable the handbrake on the grid, or
   * add a guidance steer demand for the cruise autopilot.
   */
  step(dt, input = {}, tuning = {}) {
    if (!(dt > 0)) return this;
    dt = Math.min(dt, 1 / 45);
    const spec = this.spec;

    // ---- steering --------------------------------------------------------
    const want = tuning.steerDemand !== undefined
      ? clamp(tuning.steerDemand, -1, 1)
      : (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const ease = want === 0 ? 9.5 : (Math.abs(want) > Math.abs(this.steer) ? 6.5 : 9);
    this.steer = damp(this.steer, want, ease, dt);
    // Steering authority collapses with speed: full lock in town, a nudge at
    // the top end. Reverse keeps lock (you need it to park). This is the outer
    // cap; the grip budget below can still reduce the *achieved* yaw.
    const v = Math.abs(this.speed);
    const authority = clamp(1.15 - v / 32, 0.16, 1);
    this.steerAngle = this.steer * spec.steerLock * authority;

    // ---- longitudinal ----------------------------------------------------
    const throttle = input.forward ? 1 : 0;

    const brake = input.backward ? 1 : 0;
    const handbrake = tuning.handbrakeAllow !== false && input.drift && v > 3;
    let force = 0;
    if (throttle && (!tuning.capSpeed || this.speed < tuning.capSpeed)) {
      // Power at the wheels over speed, with a drivetrain loss, but never more
      // than the driven tyres can put down. A rear-drive launch is limited to
      // roughly 0.55 g, an all-wheel-drive one to about 0.75 g — the reason a
      // 300 hp coupe is not a 2-second car.
      const engine = (spec.power * 1000 * 0.8) / Math.max(7, v);
      const traction = spec.mass * launchGrip(spec);
      force += Math.min(engine, traction);
    }
    if (brake) {
      force += this.speed > 0.4 ? -spec.brake * spec.mass : -spec.mass * 2.2;
    }
    if (!throttle && !brake) {
      // Coasting: engine braking plus rolling resistance. Stop cleanly.
      force -= Math.sign(this.speed) * spec.roll * spec.mass * 0.11;
      if (v < 0.25) this.speed = 0;
    }
    // Aero drag always opposes travel. The drag coefficient is shaped so the
    // engine's power curve can just reach the stated top speed.
    force -= Math.sign(this.speed) * spec.drag * v * v;
    if (handbrake) force -= Math.sign(this.speed) * spec.brake * spec.mass * 0.22;
    // Grade: the road's slope pulls the car back downhill.
    const grade = this.frame(this.z)?.grade ?? 0;
    force -= spec.mass * GRAVITY * grade;
    // Off the tarmac: gravel/shoulder scrubs speed hard.
    if (this.offRoad) force -= Math.sign(this.speed) * this.offRoad * spec.mass * 4.2;

    this.accel = force / spec.mass;
    this.speed += this.accel * dt;
    const limit = tuning.capSpeed ?? spec.topSpeed;
    if (this.speed > limit) this.speed = damp(this.speed, limit, 6, dt);
    if (this.speed < -spec.reverse) this.speed = -spec.reverse;
    this.throttle = damp(this.throttle, throttle, 8, dt);
    this.handbrake = damp(this.handbrake, handbrake ? 1 : 0, 10, dt);

    // ---- grip budgets ----------------------------------------------------
    // Tyres lose grip at speed (heat, load sensitivity) and the handbrake
    // removes most of the rear axle's ability to hold the line.
    const speedFall = clamp(1.14 - v / 92, 0.56, 1.14);
    const gripFront = spec.gripFront * speedFall;
    const gripRear = spec.gripRear * speedFall * (handbrake ? 0.46 : 1);

    // ---- yaw -------------------------------------------------------------
    // The front axle requests yaw = v·tan(δ)/L. Rear grip decides how much of
    // that request the car gets: too much demand and the tail lets go.
    const yawDemand = (Math.tan(this.steerAngle) * this.speed) / spec.wheelbase;
    // NOTE: with δ ~ 0.1 rad at 28 m/s this is ~1 rad/s — a real lane change,
    // not a slot-car swerve. The grip cap below trims it at the limit.
    const lateralDemand = Math.abs(yawDemand * this.speed); // v²/r
    const rearExcess = Math.max(0, lateralDemand - gripRear) / Math.max(2.5, gripRear);
    // In a drift the car rotates faster than the tyres would normally allow.
    const rotationBoost = handbrake && v > 6 ? Math.sign(this.steer) * this.steer * 1.7 : 0;
    const gripYawCap = (gripFront * (1 + rearExcess * 0.85)) / Math.max(4, v);
    const yawTarget = clamp(yawDemand, -gripYawCap, gripYawCap) + rotationBoost;
    this.yawRate = damp(this.yawRate, yawTarget, 9.5, dt);
    this.yaw += this.yawRate * dt;

    // ---- slip ------------------------------------------------------------
    // Slip is the sideways velocity the rear axle cannot convert into turning.
    const slipRequest = rearExcess * 5.6 * Math.sign(yawDemand || this.steer || 1) * Math.sign(this.speed || 1)
      + (handbrake ? this.steer * v * 0.16 * Math.sign(this.speed || 1) : 0);
    this.slip = damp(this.slip, clamp(slipRequest, -9, 9), 5.2, dt);
    this.slipAngle = Math.atan2(this.slip, Math.max(2, v));
    this.grip = clamp(1 - Math.abs(slipRequest) / 9 - rearExcess * 0.35, 0.25, 1);
    this.accelLateral = (this.yawRate * this.speed);
    this.tyreSqueal = damp(this.tyreSqueal, clamp(Math.abs(this.slip) * 0.6 + lateralDemand / 95 + (handbrake ? 0.5 : 0), 0, 1), 7, dt);

    // ---- integrate -------------------------------------------------------
    // Travel is the nose direction, plus whatever sideways slide the tyres
    // could not stop — that is what makes a drift read as a drift.
    this.heading = this.yaw;
    const slideMax = gripRear * 6.2 * dt;
    const slide = clamp(this.slip, -slideMax, slideMax);
    const vx = Math.sin(this.heading) * this.speed + Math.cos(this.heading) * slide;
    const vz = -Math.cos(this.heading) * this.speed + Math.sin(this.heading) * slide;
    this.x += vx * dt;
    this.z += vz * dt;
    this.distance += Math.abs(this.speed) * dt;
    // Wheels roll with the distance actually travelled.
    this.wheelSpin = (this.wheelSpin + (this.speed / 0.34) * dt) % (Math.PI * 2);

    // ---- body attitude ---------------------------------------------------
    // Roll and pitch are driven by real accelerations, then spring back, so
    // the weight of the car shows when it brakes, launches or leans in a bend.
    const rollTarget = clamp(this.accelLateral * 0.0075, -0.075, 0.075);
    const pitchTarget = clamp(-this.accel * 0.0035, -0.05, 0.03);
    this.rollRate = damp(this.rollRate, (rollTarget - this.roll) * 56, 13, dt);
    this.pitchRate = damp(this.pitchRate, (pitchTarget - this.pitch) * 52, 13, dt);
    this.roll += this.rollRate * dt;
    this.pitch += this.pitchRate * dt;

    this.braking = damp(this.braking, brake || handbrake ? 1 : 0, 14, dt);
    return this;
  }

  /**
   * Convert the car's steering-frame position into a world pose on the road.
   * Returns the road-relative pose so the renderer can grade, bank and place
   * the body while the physics stays in flat car space.
   */
  pose() {
    const road = this.frame(this.z);
    const angle = road.angle;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // x is lateral in flat car space; rotate it onto the road's local frame.
    const worldX = road.x + this.x * cos;
    const worldZ = this.z - this.x * sin;
    const worldY = road.y + (road.grade ?? 0) * 0;
    return { x: worldX, y: worldY, z: worldZ, road, heading: angle + this.yaw };
  }
}
