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

export const VEHICLES = [
  {
    id: 0, name: 'Coupe', tag: 'RWD · grippy', model: 'Coupe', color: '#e9eefc',
    // mass kg, power kW, grip as lateral m/s², top speed m/s
    mass: 1320, power: 210, topSpeed: 68, reverse: 9,
    gripFront: 12.6, gripRear: 12.0, brake: 24, drag: 0.16, roll: 1.1,
    steerLock: 0.60, wheelbase: 2.68, width: 1.94, length: 4.62, downforce: 0.0004
  },
  {
    id: 1, name: 'Saloon', tag: 'RWD · balanced', model: 'Saloon', color: '#ff4777',
    mass: 1470, power: 175, topSpeed: 63, reverse: 8,
    gripFront: 11.6, gripRear: 11.2, brake: 21.5, drag: 0.21, roll: 1.2,
    steerLock: 0.58, wheelbase: 2.78, width: 1.90, length: 4.56, downforce: 0.0003
  },
  {
    id: 2, name: 'Tourer', tag: 'AWD · drift', model: 'Tourer', color: '#3ad0ff',
    mass: 1540, power: 190, topSpeed: 61, reverse: 8,
    gripFront: 12.0, gripRear: 10.2, brake: 21, drag: 0.20, roll: 1.25,
    steerLock: 0.66, wheelbase: 2.64, width: 1.92, length: 4.22, downforce: 0.00045
  },
  {
    id: 3, name: 'Van', tag: 'AWD · heavy', model: 'Van', color: '#ffd166',
    mass: 2100, power: 160, topSpeed: 54, reverse: 7,
    gripFront: 10.4, gripRear: 10.8, brake: 19, drag: 0.32, roll: 1.5,
    steerLock: 0.55, wheelbase: 3.04, width: 2.02, length: 4.97, downforce: 0.00022
  }
];

// yaw is the heading of the car; travel direction is always the car's nose,
// with a drift component on top.
export class VehicleDynamics {
  constructor(spec = VEHICLES[0]) {
    this.spec = spec;
    this.onWallHit = null;
    this.reset();
  }

  setSpec(spec) {
    this.spec = spec;
    this.speed = Math.min(this.speed, spec.topSpeed);
  }

  reset(x = 0, z = 0, yaw = 0) {
    if (!Number.isFinite(x)) x = 0;
    if (!Number.isFinite(z)) z = 0;
    if (!Number.isFinite(yaw)) yaw = 0;
    this.x = x ?? 0;
    this.z = z ?? 0;
    this.yaw = yaw;
    this.speed = 0;
    this.accelForward = 0;
    this.accelLateral = 0;
    this.yawRate = 0;
    this.steer = 0;
    this.slip = 0;
    this.grip = 1;
    this.braking = 0;
    this.slipAngle = 0;
    this.tyreSqueal = 0;
    this.distance = 0;
  }

  get maxSpeed() { return this.spec.topSpeed; }
  get speedKmh() { return Math.abs(this.speed) * 3.6; }

  // One fixed substep. Steering is stateful (it eases), everything else is a
  // function of the current state.
  step(dt, input = {}, options = {}) {
    const handbrakeAllow = options.handbrakeAllow !== false;
    dt = Math.min(dt, 1 / 45);
    if (!(dt > 0)) return this;
    const spec = this.spec;
    const throttle = input.forward ? 1 : 0;
    const brake = input.backward ? 1 : 0;
    const handbrake = handbrakeAllow && input.drift && Math.abs(this.speed) > 3;

    // Steering: rate-limited and speed-sensitive. At 68 m/s the wheels still
    // turn, they just no longer reach full lock.
    // Missing keys are normal (keyboard partial state), so coerce with !!.
    const want = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const ease = want === 0 ? 10 : 7.5;
    this.steer = damp(this.steer, want, ease, dt);
    // Steering authority collapses with speed: about 0.30 rad at 70 km/h down
    // to 0.10 rad at 220 km/h, so corrections stay gentle at the top end.
    const speedLimit = clamp(1.18 - Math.abs(this.speed) / 46, 0.16, 1);
    // Arcade-forgiving wall rule: the deck is 18.5 m wide but the racing width
    // is the countdown grid, not the shoulder barrier.
    this.lateralLimit = 8.1;
    const steerAngle = this.steer * spec.steerLock * speedLimit;

    // Longitudinal: power-limited engine force, then brakes, aero drag and
    // rolling resistance. Engine force falls with speed, which gives the usual
    // strong launch and a long, lazy pull toward the top speed.
    const v = Math.abs(this.speed);
    // Stated top speed is a hard limiter, so the aero term only shapes the
    // approach to it; it never exceeds what the engine can push through.
    // 'drag' is a coefficient in force units, not a Cd*A term: at the stated top
    // speed it must exactly cancel engine force or the car never gets there.
    const dragForce = spec.drag * v * v;
    let force = 0;
    if (throttle) {
      // kW at the wheels / speed, but never more than the tyres can put down.
      const engine = (spec.power * 1000) / Math.max(6, v);
      force += Math.min(engine, spec.mass * 9.4) * clamp(1 - (v / spec.topSpeed) ** 2.2, 0, 1);
    }
    if (brake) force += this.speed > 0.3 ? -spec.brake * spec.mass : -spec.mass * 2.1;
    force -= dragForce * Math.sign(this.speed || 1);
    if (!throttle && !brake) force -= spec.roll * spec.mass * 0.09 * Math.sign(this.speed);
    if (handbrake) force -= spec.brake * 0.5 * spec.mass * 0.35 * Math.sign(this.speed);

    this.accelForward = force / spec.mass;
    this.speed += this.accelForward * dt;
    // Clamp: reverse is limited to a walking pace, forward to the gear's top.
    if (this.speed > spec.topSpeed) this.speed = spec.topSpeed;
    if (this.speed < -spec.reverse) this.speed = -spec.reverse;
    if (!throttle && !brake && Math.abs(this.speed) < 0.18) this.speed = 0;

    // Lateral: the tyres can supply gripFront m/s² toward the nose's new
    // heading. Steering asks for a yaw rate; if that rate would require more
    // lateral acceleration than grip allows, the car understeers (front) or
    // oversteers (rear) instead of turning on rails.
    const yawTarget = (steerAngle * v) / spec.wheelbase;
    const lateralDemand = yawTarget * v; // v²/r
    const gripBudget = spec.gripFront * clamp(1.12 - v / 95, 0.55, 1.12);
    const rearBudget = spec.gripRear * (handbrake ? 0.42 : 1) * clamp(1.08 - v / 88, 0.5, 1.08);

    // Slip angle: how far past the rear grip budget the car is being pushed.
    // Only *demanded* cornering counts — coasting straight must produce no
    // slip at all, or every car slowly drifts into the barrier.
    const demand = Math.abs(lateralDemand);
    const excess = Math.max(0, demand - rearBudget) / rearBudget;
    const slipSign = Math.sign(this.steer);
    const slipTarget = clamp(excess * 0.55 * slipSign + (handbrake ? this.steer * 0.35 : 0), -0.65, 0.65);
    this.slip = damp(this.slip, slipTarget, 6.5, dt);
    this.grip = clamp(1 - Math.abs(this.slip) * 0.7, 0.3, 1);

    // Kinematic steering says nothing about grip: at 200 km/h the wheels cannot
    // pull 4 g however far they are turned. Cap the yaw rate at what the tyres
    // can actually deliver (a = v·ω), so the car runs wide at speed and still
    // turns tightly in town.
    const gripYawCap = gripBudget / Math.max(4, v);
    const yawLimited = clamp(yawTarget, -gripYawCap, gripYawCap);
    this.yawRate = damp(this.yawRate, yawLimited * this.grip, 9, dt);
    this.yaw += this.yawRate * dt;

    // The nose cannot out-run the tyres: cap how fast the car's lateral
    // velocity may change. Above this the car simply runs wide, which is the
    // difference between "arcade rotate" and a car that carries its weight.
    const maxLateralAccel = rearBudget * this.grip;

    // Handbrake rotation: a locked rear axle lets the car rotate past its
    // travel direction even at full grip, which is what reads as a drift.
    const rotationBoost = handbrake && v > 6 ? this.steer * 1.1 * dt : 0;
    this.yaw += rotationBoost;

    this.braking = damp(this.braking, brake || handbrake ? 1 : 0, 16, dt);
    this.tyreSqueal = damp(this.tyreSqueal, clamp(Math.abs(this.slip) * 1.6 + lateralDemand / 60, 0, 1), 7, dt);

    // Integrate. Drift adds sideways travel in the car's own frame.
    const heading = this.yaw;
    // Scrub velocity follows the nose's lateral slide, so a drift throws the
    // tail out in the direction the car is rotating.
    const drift = Math.max(-5, Math.min(5, this.slip * v * 0.16)) * Math.sign(this.speed || 1);
    const lateralLimit = maxLateralAccel * dt;
    const lateral = clamp(drift, -lateralLimit, lateralLimit);
    const vx = Math.sin(heading) * this.speed + Math.cos(heading) * lateral;
    const vz = -Math.cos(heading) * this.speed + Math.sin(heading) * lateral;
    this.x += vx * dt;
    this.z += vz * dt;
    this.distance += Math.hypot(vx, vz) * dt;
    this.slipAngle = Math.atan2(drift, Math.max(2, v));

    // Sane bounce off the shoulder: a glancing scrape costs speed and straightens
    // the car. Steering hard for a full second must not pin the car to the wall.
    const limit = 8.1 - spec.width * 0.5;
    if (Math.abs(this.x) > limit) {
      this.x = Math.sign(this.x) * limit;
      this.speed = Math.max(6, this.speed * 0.92);
      this.slip *= 0.4;
      this.yawRate = -this.yawRate * 0.35;
      this.yaw = damp(this.yaw, 0, 3.5, dt);
      this.onWallHit?.();
    }
    return this;
  }
}
