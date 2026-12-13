// Procedural car design library.
//
// Every vehicle in Synthrace is described as a set of lofted surfaces and
// trims. The generator turns that description into real geometry in
// `tools/build-cars.mjs`; the browser uses the same description for the
// reflective garage turntable. Changing a number here changes the car in the
// game, the garage, and on the multiplayer grid.
//
// Conventions, shared with the rest of the game:
//   x across the car (+ right), y up, z back (+ toward the rear of the car)
//   the nose is -z, the rear is +z.
//   Wheels are separate nodes so the runtime can spin and steer them.
import { WHEEL_RADIUS, WHEEL_WIDTH } from '../../src/entities/car-dims.js';

export const WHEEL = { radius: WHEEL_RADIUS, width: WHEEL_WIDTH };

// Side profile keyframes: [t from nose(0) to tail(1), value].
// b = half width of the lower body, yB = body bottom, yM = belt/shoulder,
// yT = top centre (bonnet → windscreen → roof → boot), sh = shoulder tumblehome
// inset, tuck = underbody tuck (0 flat sides, 1 chamfered).
const base = () => ({ b: 0.9, yB: 0.22, yM: 0.8, yT: 0.86, sh: 0.1, tuck: 0.3, wb: 1.0 });

function profile(def) {
  const k = (keys, fallback) => t => {
    if (!keys) return fallback;
    let best = keys[0];
    let bestD = Infinity;
    for (const key of keys) {
      const d = Math.abs(key[0] - t);
      if (d < bestD) { bestD = d; best = key; }
    }
    void best;
    // piecewise smoothstep interpolation
    const pts = keys.slice().sort((a, b) => a[0] - b[0]);
    if (t <= pts[0][0]) return pts[0][1];
    if (t >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
    for (let i = 0; i < pts.length - 1; i++) {
      const [t0, v0] = pts[i];
      const [t1, v1] = pts[i + 1];
      if (t >= t0 && t <= t1) {
        const u = (t - t0) / (t1 - t0);
        return v0 + (v1 - v0) * (u * u * (3 - 2 * u));
      }
    }
    return pts[pts.length - 1][1];
  };
  const B = k(def.b, base().b);
  const YB = k(def.yB, base().yB);
  const YM = k(def.yM, base().yM);
  const YT = k(def.yT, base().yT);
  const SH = k(def.sh, base().sh);
  const TK = k(def.tuck, base().tuck);
  const result = [];
  for (let i = 0; i <= def.samples; i++) {
    const t = i / def.samples;
    const b = B(t);
    const yb = YB(t);
    const ym = YM(t);
    const yt = Math.max(ym, YT(t));
    const sh = SH(t) * Math.max(0.2, yt - ym);
    const k = Math.max(0, Math.min(1, TK(t)));
    result.push({ t, b, yb, ym, yt, sh, k, wm: b });
  }
  return result;
}

// One side of a tumblehome cross-section: foot (yB) → skirt → mid-body →
// belt (yM) → shoulder → roof centre (yT).
function halfRing(sec) {
  const half = [];
  half.push([0, sec.yb]);
  half.push([sec.b * (1 - 0.07 * sec.k), sec.yb + 0.012]);
  half.push([sec.b * (1 + 0.012 * (1 - sec.k)), sec.yb + (sec.ym - sec.yb) * 0.5]);
  half.push([sec.b, sec.ym]);
  half.push([sec.b - sec.sh * 0.45, sec.ym + (sec.yt - sec.ym) * 0.55]);
  half.push([sec.b - sec.sh, sec.yt - 0.004]);
  half.push([(sec.b - sec.sh * 1.25) * 0.82, sec.yt]);
  half.push([0, sec.yt + 0.004]);
  return half;
}

// Clockwise loop seen from the nose: bottom centre → LEFT side → roof → RIGHT
// side. See the winding note in tools/lib/glb.mjs.
function fullRing(sec) {
  const half = halfRing(sec);
  const ring = [];
  ring.push([0, half[0][1]]);
  for (let i = 1; i < half.length; i++) ring.push([-half[i][0], half[i][1]]);
  for (let i = half.length - 1; i >= 1; i--) ring.push([half[i][0], half[i][1]]);
  return ring;
}

export function sectionsOf(def, geometry) {
  const samples = profile(def);
  const length = def.length;
  const frontZ = def.wheelbase / 2;
  const rearZ = -def.wheelbase / 2;
  const half = def.length / 2;
  const bump = def.archBump ?? 0.035;
  return samples.map(sec => {
    const plan = 1 - 0.22 * Math.max(0, 0.06 - sec.t) / 0.06 - 0.2 * Math.max(0, sec.t - 0.94) / 0.06;
    const z = (sec.t - 0.5) * length;
    // A gentle flare over each axle: real cars are wider at the wheels.
    const dFront = (z + frontZ) / 0.85;
    const dRear = (z - rearZ) / 0.95;
    const flare = bump * (Math.exp(-dFront * dFront) + Math.exp(-dRear * dRear));
    const shaped = { ...sec, b: sec.b * Math.max(0.78, plan) + flare };
    return {
      t: sec.t,
      z: (sec.t - 0.5) * length,
      sec: shaped,
      ring: geometry === 'glass' ? glassRing(shaped) : fullRing(shaped)
    };
  });
}

// The greenhouse is a thin canopy shell that hugs the body from the beltline
// up over the roof. Every point is nudged 14 mm outward/up from the paint so
// the two surfaces never fight for the same depth, which keeps the cabin
// readable as dark glass from every angle.
function glassRing(sec) {
  const half = halfRing(sec);
  const band = [];
  for (let i = 3; i < half.length; i++) {
    band.push([-half[i][0] * 1.016 - 0.006, half[i][1] + 0.016]);
  }
  for (let i = half.length - 1; i >= 3; i--) {
    band.push([half[i][0] * 1.016 + 0.006, half[i][1] + 0.016]);
  }
  band.push([half[3][0] * 0.94, half[3][1] - 0.12]);
  band.push([-half[3][0] * 0.94, half[3][1] - 0.12]);
  return band;
}

// ---- accessory geometry descriptions --------------------------------------
// Each returns { position, rotation, scale, geometry, material } descriptors.

export const DESIGNS = {
  Coupe: {
    length: 4.62, width: 1.94, wheelbase: 2.68, track: 1.62, ride: 0.0,
    samples: 34,
    b: [[0, 0.72], [0.06, 0.8], [0.22, 0.86], [0.5, 0.86], [0.86, 0.88], [0.96, 0.84], [1, 0.62]],
    yB: [[0, 0.27], [0.15, 0.22], [0.5, 0.21], [0.9, 0.23], [1, 0.3]],
    yM: [[0, 0.56], [0.1, 0.68], [0.3, 0.72], [0.55, 0.74], [0.78, 0.8], [0.98, 0.82], [1, 0.8]],
    yT: [[0, 0.6], [0.1, 0.67], [0.28, 0.71], [0.42, 0.76], [0.5, 0.88], [0.56, 1.19], [0.66, 1.22],
      [0.8, 1.12], [0.88, 0.97], [0.94, 0.87], [1, 0.83]],
    sh: [[0, 0.16], [0.5, 0.17], [1, 0.16]],
    tuck: [[0, 0.55], [0.5, 0.35], [1, 0.5]],
    greenhouse: [0.44, 0.9],
    lights: {
      front: { shape: 'blade', x: 0.55, y: 0.635, z: -2.183, size: [0.36, 0.05, 0.05], warm: false },
      rear: { shape: 'bar', y: 0.80, z: 2.275, size: [1.52, 0.055, 0.03], halo: 0.52 }
    },
    wheels: { radius: WHEEL_RADIUS, width: WHEEL_WIDTH, rim: 0.225, ring: '#7cc4ff' },
    spoiler: { style: 'ducktail', lift: 0.03, width: 1.42 },
    details: ['wheelArch', 'splitter', 'sideIntake', 'diffuser', 'mirrors', 'exhausts', 'headlightGlow']
  },

  Saloon: {
    length: 4.56, width: 1.90, wheelbase: 2.78, track: 1.60, ride: 0.0,
    samples: 36,
    b: [[0, 0.7], [0.06, 0.79], [0.24, 0.85], [0.6, 0.86], [0.9, 0.85], [1, 0.7]],
    yB: [[0, 0.27], [0.1, 0.22], [0.5, 0.21], [0.92, 0.23], [1, 0.28]],
    yM: [[0, 0.6], [0.1, 0.7], [0.4, 0.73], [0.7, 0.75], [0.95, 0.78], [1, 0.76]],
    yT: [[0, 0.62], [0.1, 0.69], [0.3, 0.74], [0.44, 0.79], [0.52, 0.96], [0.57, 1.26], [0.68, 1.29],
      [0.78, 1.28], [0.84, 1.08], [0.9, 0.92], [0.97, 0.84], [1, 0.8]],
    sh: [[0, 0.16], [0.5, 0.18], [1, 0.16]],
    tuck: [[0, 0.55], [0.5, 0.35], [1, 0.5]],
    greenhouse: [0.5, 0.9],
    lights: {
      front: { shape: 'block', x: 0.56, y: 0.64, z: -2.152, size: [0.4, 0.11, 0.05] },
      rear: { shape: 'bar', y: 0.80, z: 2.245, size: [1.62, 0.06, 0.03], halo: 0.56, brakeEffect: true }
    },
    wheels: { radius: WHEEL_RADIUS, width: WHEEL_WIDTH, rim: 0.23, ring: '#ffd0dd' },
    spoiler: { style: 'lip', lift: 0.02, width: 1.46 },
    details: ['wheelArch', 'splitter', 'diffuser', 'mirrors', 'exhausts', 'brakeEffect']
  },

  Tourer: {
    length: 4.72, width: 1.92, wheelbase: 2.64, track: 1.62, ride: 0.0,
    samples: 36,
    b: [[0, 0.7], [0.06, 0.8], [0.26, 0.86], [0.66, 0.87], [0.92, 0.86], [1, 0.72]],
    yB: [[0, 0.27], [0.12, 0.22], [0.5, 0.21], [0.92, 0.23], [1, 0.28]],
    yM: [[0, 0.6], [0.1, 0.7], [0.35, 0.73], [0.62, 0.76], [0.95, 0.8], [1, 0.78]],
    yT: [[0, 0.63], [0.1, 0.7], [0.28, 0.75], [0.38, 0.8], [0.47, 1.0], [0.56, 1.25], [0.78, 1.25],
      [0.9, 1.16], [0.95, 0.98], [1, 0.86]],
    sh: [[0, 0.15], [0.5, 0.16], [1, 0.14]],
    tuck: [[0, 0.55], [0.5, 0.36], [1, 0.52]],
    greenhouse: [0.44, 0.94],
    lights: {
      front: { shape: 'slim', x: 0.56, y: 0.64, z: -2.23, size: [0.42, 0.04, 0.05] },
      rear: { shape: 'bar', y: 0.82, z: 2.32, size: [1.58, 0.045, 0.03], halo: 0.5 }
    },
    wheels: { radius: WHEEL_RADIUS, width: WHEEL_WIDTH, rim: 0.23, ring: '#3ad0ff' },
    spoiler: { style: 'roof', lift: 0.05, width: 1.4 },
    details: ['wheelArch', 'splitter', 'diffuser', 'mirrors', 'exhausts', 'roofRail']
  },

  Van: {
    length: 4.97, width: 2.02, wheelbase: 3.04, track: 1.7, ride: 0.02,
    samples: 34,
    b: [[0, 0.78], [0.05, 0.9], [0.2, 0.97], [0.7, 0.97], [1, 0.86]],
    yB: [[0, 0.3], [0.1, 0.26], [0.5, 0.25], [0.92, 0.27], [1, 0.33]],
    yM: [[0, 0.7], [0.1, 0.84], [0.3, 0.9], [0.6, 0.92], [0.95, 0.95], [1, 0.92]],
    yT: [[0, 0.76], [0.08, 0.86], [0.2, 0.92], [0.32, 1.02], [0.4, 1.62], [0.76, 1.66], [0.86, 1.6],
      [0.92, 1.12], [0.97, 1.0], [1, 0.96]],
    sh: [[0, 0.2], [0.5, 0.1], [1, 0.14]],
    tuck: [[0, 0.6], [0.5, 0.3], [1, 0.55]],
    greenhouse: [0.34, 0.84],
    lights: {
      front: { shape: 'block', x: 0.68, y: 0.76, z: -2.48, size: [0.34, 0.13, 0.05] },
      rear: { shape: 'twin', x: 0.72, y: 1.0, z: 2.47, size: [0.2, 0.34, 0.04], halo: 0.5 }
    },
    wheels: { radius: WHEEL_RADIUS + 0.01, width: WHEEL_WIDTH + 0.02, rim: 0.24, ring: '#ffd166' },
    spoiler: null,
    details: ['wheelArch', 'splitter', 'mirrors', 'exhausts', 'sideStripe']
  },

  Hatch: {
    length: 4.02, width: 1.78, wheelbase: 2.42, track: 1.48, ride: 0.0,
    samples: 32,
    b: [[0, 0.68], [0.06, 0.76], [0.24, 0.82], [0.66, 0.82], [0.94, 0.8], [1, 0.68]],
    yB: [[0, 0.24], [0.1, 0.2], [0.5, 0.19], [0.9, 0.21], [1, 0.26]],
    yM: [[0, 0.54], [0.1, 0.62], [0.35, 0.66], [0.7, 0.7], [0.95, 0.72], [1, 0.7]],
    yT: [[0, 0.57], [0.1, 0.62], [0.3, 0.68], [0.42, 0.74], [0.5, 0.95], [0.56, 1.2], [0.72, 1.22],
      [0.86, 1.18], [0.94, 1.0], [1, 0.78]],
    sh: [[0, 0.14], [0.5, 0.16], [1, 0.14]],
    tuck: [[0, 0.5], [0.5, 0.32], [1, 0.5]],
    greenhouse: [0.4, 0.93],
    lights: {
      front: { shape: 'blade', x: 0.52, y: 0.58, z: -1.9, size: [0.32, 0.05, 0.05] },
      rear: { shape: 'twin', x: 0.56, y: 0.76, z: 2.0, size: [0.16, 0.2, 0.04], halo: 0.45 }
    },
    wheels: { radius: WHEEL_RADIUS - 0.01, width: WHEEL_WIDTH - 0.01, rim: 0.21, ring: '#7cff6b' },
    spoiler: { style: 'wing', lift: 0.07, width: 1.3 },
    details: ['wheelArch', 'splitter', 'diffuser', 'mirrors', 'exhausts', 'brakeEffect']
  },

  Muscle: {
    length: 4.88, width: 1.98, wheelbase: 2.84, track: 1.66, ride: 0.0,
    samples: 34,
    b: [[0, 0.78], [0.05, 0.88], [0.22, 0.94], [0.6, 0.95], [0.88, 0.95], [0.97, 0.9], [1, 0.8]],
    yB: [[0, 0.3], [0.1, 0.24], [0.5, 0.23], [0.92, 0.25], [1, 0.3]],
    yM: [[0, 0.64], [0.1, 0.76], [0.4, 0.78], [0.72, 0.78], [0.95, 0.8], [1, 0.78]],
    yT: [[0, 0.68], [0.1, 0.75], [0.32, 0.79], [0.44, 0.82], [0.5, 0.9], [0.55, 1.12], [0.64, 1.14],
      [0.78, 1.1], [0.84, 0.96], [0.92, 0.84], [1, 0.8]],
    sh: [[0, 0.14], [0.5, 0.15], [1, 0.13]],
    tuck: [[0, 0.45], [0.5, 0.28], [1, 0.45]],
    greenhouse: [0.41, 0.89],
    lights: {
      front: { shape: 'round', x: 0.6, y: 0.66, z: -2.32, size: [0.13, 0.13, 0.05] },
      rear: { shape: 'twin', x: 0.6, y: 0.82, z: 2.39, size: [0.24, 0.16, 0.03], halo: 0.58, brakeEffect: true }
    },
    wheels: { radius: WHEEL_RADIUS + 0.008, width: WHEEL_WIDTH + 0.035, rim: 0.235, ring: '#ff6a1f' },
    spoiler: { style: 'ducktail', lift: 0.05, width: 1.5 },
    details: ['wheelArch', 'splitter', 'hoodScoop', 'diffuser', 'mirrors', 'exhausts', 'racingStripe', 'brakeEffect']
  },

  Supercar: {
    length: 4.58, width: 2.02, wheelbase: 2.65, track: 1.68, ride: -0.02,
    samples: 38,
    b: [[0, 0.72], [0.05, 0.86], [0.2, 0.95], [0.5, 1.01], [0.72, 0.99], [0.9, 0.96], [1, 0.82]],
    yB: [[0, 0.24], [0.1, 0.19], [0.5, 0.18], [0.92, 0.2], [1, 0.26]],
    yM: [[0, 0.5], [0.08, 0.6], [0.26, 0.64], [0.55, 0.68], [0.75, 0.78], [0.95, 0.84], [1, 0.82]],
    yT: [[0, 0.52], [0.1, 0.56], [0.26, 0.6], [0.38, 0.64], [0.46, 0.72], [0.52, 0.9], [0.56, 1.1],
      [0.64, 1.12], [0.72, 1.02], [0.8, 0.88], [0.86, 0.84], [0.93, 0.86], [1, 0.84]],
    sh: [[0, 0.2], [0.5, 0.2], [1, 0.2]],
    tuck: [[0, 0.7], [0.5, 0.5], [1, 0.65]],
    greenhouse: [0.45, 0.79],
    lights: {
      front: { shape: 'blade', x: 0.66, y: 0.56, z: -2.16, size: [0.42, 0.035, 0.05] },
      rear: { shape: 'bar', y: 0.84, z: 2.25, size: [1.64, 0.04, 0.03], halo: 0.6, brakeEffect: true }
    },
    wheels: { radius: WHEEL_RADIUS + 0.01, width: WHEEL_WIDTH + 0.03, rim: 0.24, ring: '#ffcf24' },
    spoiler: { style: 'wing', lift: 0.1, width: 1.6 },
    details: ['wheelArch', 'splitter', 'sideIntake', 'vent', 'diffuser', 'mirrors', 'raceIntake', 'brakeEffect']
  },

  Hyper: {
    length: 4.66, width: 2.06, wheelbase: 2.72, track: 1.7, ride: -0.03,
    samples: 40,
    b: [[0, 0.68], [0.05, 0.82], [0.18, 0.96], [0.45, 1.03], [0.66, 1.01], [0.86, 0.99], [1, 0.88]],
    yB: [[0, 0.2], [0.1, 0.16], [0.5, 0.15], [0.92, 0.18], [1, 0.24]],
    yM: [[0, 0.44], [0.08, 0.54], [0.28, 0.58], [0.55, 0.62], [0.75, 0.74], [0.95, 0.82], [1, 0.8]],
    yT: [[0, 0.46], [0.1, 0.5], [0.26, 0.53], [0.4, 0.57], [0.47, 0.64], [0.53, 0.82], [0.57, 1.02],
      [0.63, 1.04], [0.7, 0.94], [0.78, 0.8], [0.84, 0.74], [0.92, 0.76], [1, 0.78]],
    sh: [[0, 0.24], [0.5, 0.22], [1, 0.22]],
    tuck: [[0, 0.75], [0.5, 0.55], [1, 0.7]],
    greenhouse: [0.45, 0.75],
    lights: {
      front: { shape: 'slim', x: 0.7, y: 0.5, z: -2.2, size: [0.46, 0.03, 0.05] },
      rear: { shape: 'bar', y: 0.82, z: 2.29, size: [1.7, 0.035, 0.03], halo: 0.62, brakeEffect: true }
    },
    wheels: { radius: WHEEL_RADIUS + 0.015, width: WHEEL_WIDTH + 0.045, rim: 0.25, ring: '#b63bff' },
    spoiler: { style: 'swan', lift: 0.18, width: 1.72 },
    details: ['wheelArch', 'splitter', 'sideIntake', 'vent', 'diffuser', 'mirrors', 'raceIntake', 'exposedIntake', 'brakeEffect']
  },

  Roadster: {
    length: 4.0, width: 1.82, wheelbase: 2.45, track: 1.52, ride: 0.0,
    samples: 32,
    b: [[0, 0.66], [0.06, 0.75], [0.22, 0.82], [0.55, 0.83], [0.85, 0.85], [0.97, 0.8], [1, 0.7]],
    yB: [[0, 0.22], [0.1, 0.18], [0.5, 0.17], [0.9, 0.19], [1, 0.24]],
    yM: [[0, 0.5], [0.1, 0.6], [0.35, 0.66], [0.7, 0.7], [0.95, 0.74], [1, 0.72]],
    yT: [[0, 0.53], [0.1, 0.58], [0.3, 0.66], [0.42, 0.72], [0.48, 0.9], [0.52, 0.92], [0.6, 0.8],
      [0.7, 0.76], [0.85, 0.8], [0.94, 0.84], [1, 0.82]],
    sh: [[0, 0.08], [0.5, 0.08], [1, 0.07]],
    tuck: [[0, 0.55], [0.5, 0.36], [1, 0.5]],
    greenhouse: [0.445, 0.55],
    open: true,
    lights: {
      front: { shape: 'round', x: 0.56, y: 0.58, z: -1.89, size: [0.11, 0.11, 0.05] },
      rear: { shape: 'round', x: 0.62, y: 0.72, z: 2.0, size: [0.1, 0.1, 0.03], halo: 0.4 }
    },
    wheels: { radius: WHEEL_RADIUS - 0.015, width: WHEEL_WIDTH, rim: 0.2, ring: '#ffb4a3' },
    spoiler: { style: 'lip', lift: 0.04, width: 1.4 },
    details: ['wheelArch', 'splitter', 'diffuser', 'mirrors', 'exhausts', 'rollHoop']
  },

  Baja: {
    length: 4.7, width: 2.06, wheelbase: 2.9, track: 1.74, ride: 0.14,
    samples: 34,
    b: [[0, 0.78], [0.06, 0.9], [0.24, 0.97], [0.62, 0.99], [0.9, 0.98], [1, 0.9]],
    yB: [[0, 0.42], [0.1, 0.38], [0.5, 0.38], [0.92, 0.4], [1, 0.44]],
    yM: [[0, 0.78], [0.1, 0.9], [0.35, 0.95], [0.7, 0.98], [0.95, 1.0], [1, 0.98]],
    yT: [[0, 0.82], [0.1, 0.92], [0.3, 0.98], [0.42, 1.04], [0.5, 1.5], [0.64, 1.54], [0.8, 1.5],
      [0.9, 1.42], [1, 1.3]],
    sh: [[0, 0.2], [0.5, 0.18], [1, 0.22]],
    tuck: [[0, 0.6], [0.5, 0.4], [1, 0.55]],
    greenhouse: [0.44, 0.92],
    lights: {
      front: { shape: 'twin', x: 0.62, y: 0.88, z: -2.17, size: [0.18, 0.2, 0.05] },
      rear: { shape: 'twin', x: 0.7, y: 1.0, z: 2.24, size: [0.16, 0.26, 0.04], halo: 0.48 }
    },
    wheels: { radius: WHEEL_RADIUS + 0.07, width: WHEEL_WIDTH + 0.09, rim: 0.26, ring: '#ffcf6e' },
    spoiler: { style: 'roof', lift: 0.06, width: 1.7 },
    roofLightsY: 1.6,
    details: ['wheelArch', 'bullbar', 'splitter', 'diffuser', 'mirrors', 'lightBar', 'fenderFlare', 'roofLights']
  },

  Leviathan: {
    length: 5.9, width: 2.18, wheelbase: 3.6, track: 1.84, ride: 0.2,
    samples: 36,
    b: [[0, 0.82], [0.05, 0.96], [0.2, 1.06], [0.62, 1.08], [0.92, 1.06], [1, 1.02]],
    yB: [[0, 0.5], [0.1, 0.46], [0.5, 0.46], [0.92, 0.48], [1, 0.52]],
    yM: [[0, 0.9], [0.1, 1.02], [0.35, 1.08], [0.7, 1.1], [0.95, 1.12], [1, 1.1]],
    yT: [[0, 0.96], [0.08, 1.06], [0.24, 1.14], [0.36, 1.3], [0.42, 1.86], [0.7, 1.9], [0.84, 1.82],
      [1, 1.7]],
    sh: [[0, 0.18], [0.5, 0.1], [1, 0.16]],
    tuck: [[0, 0.55], [0.5, 0.35], [1, 0.5]],
    greenhouse: [0.34, 0.8],
    lights: {
      front: { shape: 'twin', x: 0.72, y: 0.98, z: -2.94, size: [0.26, 0.22, 0.05] },
      rear: { shape: 'twin', x: 0.78, y: 1.4, z: 2.94, size: [0.2, 0.5, 0.04], halo: 0.52 }
    },
    wheels: { radius: WHEEL_RADIUS + 0.18, width: WHEEL_WIDTH + 0.2, rim: 0.3, ring: '#ff8a2a' },
    axles: [1.25, -0.65, -1.85],
    spoiler: { style: 'roof', lift: 0.07, width: 1.9 },
    details: ['wheelArch', 'bullbar', 'sideSteps', 'diffuser', 'mirrors', 'lightBar', 'roofLights', 'exhausts', 'spareWheel', 'fenderFlare']
  },

  Interceptor: {
    length: 4.74, width: 1.96, wheelbase: 2.8, track: 1.64, ride: 0.0,
    samples: 34,
    b: [[0, 0.74], [0.06, 0.83], [0.24, 0.9], [0.6, 0.92], [0.88, 0.91], [1, 0.8]],
    yB: [[0, 0.27], [0.1, 0.22], [0.5, 0.21], [0.92, 0.23], [1, 0.28]],
    yM: [[0, 0.58], [0.1, 0.68], [0.4, 0.72], [0.7, 0.76], [0.95, 0.8], [1, 0.78]],
    yT: [[0, 0.62], [0.1, 0.68], [0.3, 0.73], [0.44, 0.78], [0.52, 0.92], [0.57, 1.2], [0.68, 1.23],
      [0.8, 1.12], [0.86, 0.95], [0.93, 0.85], [1, 0.82]],
    sh: [[0, 0.16], [0.5, 0.17], [1, 0.15]],
    tuck: [[0, 0.55], [0.5, 0.35], [1, 0.5]],
    greenhouse: [0.46, 0.92],
    lights: {
      front: { shape: 'slim', x: 0.58, y: 0.62, z: -2.22, size: [0.4, 0.04, 0.05] },
      rear: { shape: 'bar', y: 0.8, z: 2.34, size: [1.58, 0.045, 0.03], halo: 0.5 }
    },
    wheels: { radius: WHEEL_RADIUS, width: WHEEL_WIDTH + 0.01, rim: 0.23, ring: '#4d8bff' },
    spoiler: { style: 'lip', lift: 0.03, width: 1.44 },
    details: ['wheelArch', 'splitter', 'diffuser', 'mirrors', 'exhausts', 'pushbar', 'policeLights', 'sideStripe', 'brakeEffect']
  }
};


