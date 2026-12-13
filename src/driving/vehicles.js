// The Synthrace garage.
//
// One catalogue feeds the cruise car, the racing physics, the multiplayer
// lobby, the traffic pool and the server's car validation. It deliberately has
// no imports so Node can read it from the rooms server as well as the browser.
//
// Handling numbers are SI: mass in kg, power in kW, speeds in m/s, grip as
// lateral acceleration in m/s², brake as deceleration in m/s². `model` names a
// node inside the generated cars.glb.

export const VEHICLES = [
  {
    id: 0, name: 'Coupe', class: 'Grand Tourer', tag: 'RWD · grippy', model: 'Coupe', tailY: 0.80, 
    color: '#e9eefc', accent: '#7cc4ff', drivetrain: 'RWD',
    mass: 1320, power: 210, topSpeed: 68, reverse: 9,
    gripFront: 12.6, gripRear: 12.0, brake: 15.0, drag: 0.16, roll: 1.1,
    steerLock: 0.60, wheelbase: 2.68, width: 1.94, length: 4.62, downforce: 0.0004,
    tagline: 'The night-drive hero. Balanced, planted, endlessly rewindable.'
  },
  {
    id: 1, name: 'Saloon', class: 'Sports Sedan', tag: 'RWD · balanced', model: 'Saloon', tailY: 0.82, 
    color: '#ff4777', accent: '#ffd0dd', drivetrain: 'RWD',
    mass: 1470, power: 175, topSpeed: 63, reverse: 8,
    gripFront: 11.6, gripRear: 11.2, brake: 13.6, drag: 0.21, roll: 1.2,
    steerLock: 0.58, wheelbase: 2.78, width: 1.90, length: 4.56, downforce: 0.0003,
    tagline: 'Four doors, zero compromise. The every-racer.'
  },
  {
    id: 2, name: 'Tourer', class: 'Shooting Brake', tag: 'AWD · drift', model: 'Tourer', tailY: 0.84, 
    color: '#3ad0ff', accent: '#d6f6ff', drivetrain: 'AWD',
    mass: 1540, power: 190, topSpeed: 61, reverse: 8,
    gripFront: 12.0, gripRear: 10.2, brake: 13.4, drag: 0.20, roll: 1.25,
    steerLock: 0.66, wheelbase: 2.64, width: 1.92, length: 4.72, downforce: 0.00045,
    tagline: 'Long roof, loose tail. Slides on request.'
  },
  {
    id: 3, name: 'Van', class: 'Cargo Van', tag: 'AWD · heavy', model: 'Van', tailY: 1.02, 
    color: '#ffd166', accent: '#fff1c9', drivetrain: 'AWD',
    mass: 2100, power: 160, topSpeed: 54, reverse: 7,
    gripFront: 10.4, gripRear: 10.8, brake: 11.4, drag: 0.32, roll: 1.5,
    steerLock: 0.55, wheelbase: 3.04, width: 2.02, length: 4.97, downforce: 0.00022,
    tagline: 'Slow in, slower out. Still somehow always in your mirrors.'
  },
  {
    id: 4, name: 'Hatch', class: 'Hot Hatch', tag: 'FWD · nimble', model: 'Hatch', tailY: 0.78, 
    color: '#7cff6b', accent: '#173a1f', drivetrain: 'FWD',
    mass: 1080, power: 140, topSpeed: 58, reverse: 8,
    gripFront: 12.2, gripRear: 11.4, brake: 14.2, drag: 0.18, roll: 1.0,
    steerLock: 0.62, wheelbase: 2.42, width: 1.78, length: 4.02, downforce: 0.00035,
    tagline: 'Featherweight. Late brakes, tight lines, huge grins.'
  },
  {
    id: 5, name: 'Muscle', class: 'American Muscle', tag: 'RWD · lairy', model: 'Muscle', tailY: 0.84, 
    color: '#ff6a1f', accent: '#101319', drivetrain: 'RWD',
    mass: 1640, power: 320, topSpeed: 66, reverse: 9,
    gripFront: 11.0, gripRear: 10.4, brake: 14.4, drag: 0.19, roll: 1.3,
    steerLock: 0.52, wheelbase: 2.84, width: 1.98, length: 4.88, downforce: 0.0003,
    tagline: 'Big block, small patience. Results may include smoke.'
  },
  {
    id: 6, name: 'Vanta', class: 'Supercar', tag: 'AWD · precise', model: 'Supercar', tailY: 0.86, 
    color: '#ffcf24', accent: '#141420', drivetrain: 'AWD',
    mass: 1450, power: 420, topSpeed: 78, reverse: 8,
    gripFront: 14.2, gripRear: 13.4, brake: 16.4, drag: 0.17, roll: 1.15,
    steerLock: 0.54, wheelbase: 2.65, width: 2.02, length: 4.58, downforce: 0.0008,
    tagline: 'Mid-engine scalpel. Downforce does the believing.'
  },
  {
    id: 7, name: 'Apex', class: 'Hypercar', tag: 'AWD · 1100 hp', model: 'Hyper', tailY: 0.84, 
    color: '#b63bff', accent: '#2b0f3d', drivetrain: 'AWD',
    mass: 1520, power: 560, topSpeed: 86, reverse: 8,
    gripFront: 14.8, gripRear: 13.8, brake: 17.0, drag: 0.18, roll: 1.1,
    steerLock: 0.52, wheelbase: 2.72, width: 2.06, length: 4.66, downforce: 0.0011,
    tagline: 'The top of the mountain. 310 km/h of quiet violence.'
  },
  {
    id: 8, name: 'Roadster', class: 'Open Roadster', tag: 'RWD · slidey', model: 'Roadster', tailY: 0.74, 
    color: '#ff5533', accent: '#ffe2d9', drivetrain: 'RWD',
    mass: 1080, power: 200, topSpeed: 62, reverse: 8,
    gripFront: 11.8, gripRear: 10.6, brake: 14.2, drag: 0.19, roll: 1.05,
    steerLock: 0.64, wheelbase: 2.45, width: 1.82, length: 4.00, downforce: 0.0003,
    tagline: 'No roof, no filter. The steering wheel is the whole interface.'
  },
  {
    id: 9, name: 'Baja', class: 'Rally Raider', tag: 'AWD · surefooted', model: 'Baja', tailY: 1.02, 
    color: '#d7b06a', accent: '#10161b', drivetrain: 'AWD',
    mass: 2050, power: 260, topSpeed: 58, reverse: 9,
    gripFront: 12.8, gripRear: 12.2, brake: 12.4, drag: 0.30, roll: 1.7,
    steerLock: 0.50, wheelbase: 2.90, width: 2.06, length: 4.70, downforce: 0.0003,
    tagline: 'Built for the shoulder. Treats kerbs as suggestions.'
  },
  {
    id: 10, name: 'Leviathan', class: '6×6 Expedition', tag: '6×6 · immovable', model: 'Leviathan', tailY: 1.42, 
    color: '#8a939c', accent: '#ff8a2a', drivetrain: '6WD',
    mass: 3350, power: 320, topSpeed: 48, reverse: 7,
    gripFront: 10.0, gripRear: 10.6, brake: 10.4, drag: 0.38, roll: 1.9,
    steerLock: 0.48, wheelbase: 3.60, width: 2.18, length: 5.90, downforce: 0.0002,
    tagline: 'Three axles, one lane. Please merge politely.'
  },
  {
    id: 11, name: 'Interceptor', class: 'Pursuit Unit', tag: 'RWD · tuned', model: 'Interceptor', tailY: 0.82, 
    color: '#f2f6ff', accent: '#2d6bff', drivetrain: 'RWD',
    mass: 1580, power: 300, topSpeed: 72, reverse: 9,
    gripFront: 12.8, gripRear: 11.6, brake: 15.4, drag: 0.18, roll: 1.2,
    steerLock: 0.58, wheelbase: 2.80, width: 1.96, length: 4.74, downforce: 0.0005,
    tagline: 'You are not in trouble. Probably. Show me what it can do.'
  }
];

export const VEHICLE_COUNT = VEHICLES.length;

export const VEHICLE_BY_MODEL = Object.fromEntries(VEHICLES.map(v => [v.model, v]));

// Cruising swaps the menu list with the game; keeping the order stable keeps
// stored selections valid between sessions.
export const vehicleNames = VEHICLES.map(v => v.name);

export function vehicleIndexForCar(car) {
  const value = Number(car);
  return Number.isInteger(value) && value >= 0 && value < VEHICLE_COUNT ? value : 0;
}
