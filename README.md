# Synthrace · Lo-Fi Highway Cruise 🚗✨

An aesthetic, zero-lag, online 3D highway riding experience designed for chilling, relaxing, and vibing to lo-fi beats with seamless crossfades, dynamic night scenery, and celestial sky animals.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FNischith7102005%2Fsynthrace)

---

## ⚡ 1-Click Deploy to Vercel

This repository is configured for instantaneous deployment on **Vercel** (`vercel.json` included with Vite presets, audio streaming byte-range headers, and asset caching).

### Method 1: Import via Vercel Dashboard (Recommended)
1. Go to [vercel.com/new](https://vercel.com/new).
2. Connect your GitHub account and select repository **`Nischith7102005/synthrace`**.
3. Vercel will automatically detect:
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
4. Click **Deploy**. In ~30 seconds, your game will be live on your custom `*.vercel.app` domain!

### Method 2: Deploy via Vercel CLI
From your local machine:
```bash
npm i -g vercel
vercel
```

---

## 🏁 Online Multiplayer Racing

Race against friends on the night expressway. No accounts — one player creates a
room, shares the six-character code, everyone else joins with it.

1. **Race online** on the start screen.
2. *Create room* → you become the host and get a code like `KX9PY8` (copy button).
3. Friends pick *Join room* and type that code.
4. Everyone picks a car in the garage; the host sets the lap count and hits
   **Start race**. A 5-second countdown, then the lights go out.
5. The host can also **remove** a racer from the roster (they get a notice) or hand
   the host crown to someone else. Standings update live; the results panel shows
   finishing order and lap times, and **Race again** restarts from a fresh grid.

The rooms server is a small Node WebSocket service (`server/`). Run it next to the
dev server:

```bash
npm install
npm run dev:all     # rooms server on :8787 + Vite on :3000
```

For a deployed build, point the client at your room server with
`VITE_ROOM_URL=wss://your-rooms-host/rooms`. The relay only carries position,
speed and steering telemetry; race standings are validated server-side.

## 🏎️ The Garage & Vehicle Dynamics

Twelve cars, one shared physics model. The cruise autopilot, the online race and
the traffic pool all run on `src/driving/RoadVehicle.js`, a road-aware bicycle
model rather than a lateral lerp:

- **Traction-limited launch** — engine power rises with speed but the driven
  tyres cap it (≈0.55 g RWD, ≈0.75 g AWD), so a 300 hp coupe is a ~5 s car, not
  a 2-second one.
- **Brake, drag and rolling resistance** act along travel; the hydraulic brakes
  are sized at a believable 1.1–1.5 g.
- **Steering is speed-sensitive and rate-limited** — full lock in town, a nudge
  at 300 km/h — and the grip budget trims the achieved yaw rate, so the car
  understeers when the nose runs out of grip.
- **Handbrake collapses rear grip**: the tail steps out, slip angle grows, the
  car rotates past its travel direction and lays tyre smoke.
- **Weight transfer is real**: roll comes from lateral acceleration, pitch from
  longitudinal acceleration, so the body leans into bends and squats on launch.
- **The road banks and grades**: the deck's curvature springs the body into each
  bend and the slope pre-loads the chassis.

| Car | Class | Layout | 0–100 | Top speed |
| :--- | :--- | :--- | :--- | :--- |
| Coupe | Grand Tourer | RWD · grippy | ≈5.1 s | 246 km/h |
| Saloon | Sports Sedan | RWD · balanced | ≈5.6 s | 227 km/h |
| Tourer | Shooting Brake | AWD · drift | ≈4.9 s | 220 km/h |
| Van | Cargo Van | AWD · heavy | ≈7.1 s | 195 km/h |
| Hatch | Hot Hatch | FWD · nimble | ≈6.2 s | 210 km/h |
| Muscle | American Muscle | RWD · lairy | ≈5.0 s | 239 km/h |
| Vanta | Supercar | AWD · precise | ≈3.9 s | 282 km/h |
| Apex | Hypercar | AWD · 1100 hp | ≈3.9 s | 311 km/h |
| Roadster | Open Roadster | RWD · slidey | ≈5.0 s | 224 km/h |
| Baja | Rally Raider | AWD · surefooted | ≈4.8 s | 210 km/h |
| Leviathan | 6×6 Expedition | 6×6 · immovable | ≈6.0 s | 174 km/h |
| Interceptor | Pursuit Unit | RWD · tuned | ≈5.0 s | 260 km/h |

### 3D asset pipeline

No image billboards: the trees, palms, pines, sakura trees and rocks are real
modelled props (`src/assets/props.glb`) drawn with instancing. Every car is a
lofted, clearcoated 3D body with wheel arches, lights, exhausts, spoilers and
per-model signatures, authored procedurally and exported to `cars.glb`:

```bash
npm run assets                # regenerate src/assets/{cars,props}.glb
node tools/preview.mjs cars   # render a headless contact sheet
npm run check                 # headless suite: boot, garage, race, traffic, props
```

`npm run check` boots the whole game graph in Node with a stub renderer and
drives every car, so physics, assembly and UI wiring regressions show up
without opening a browser.

The car designer lives in `tools/cars/designs.mjs`; change a number and the car
changes in the game, the garage turntable and on the multiplayer grid.

## ✨ Features

- **Vintage Lo-Fi Cassette Tape Player & Endless Radio**:
  - 7 curated royalty-free studio lo-fi tracks from artists like Mellow Fox, Red Tractor, Sellar, Robot Age, and Yellofish.
  - **Seamless 3.5s Equal-Power Crossfading** between songs (no pops, silence, or abrupt cuts).
  - **Endless Generative Lo-Fi FM Radio**: In-engine Web Audio jazz Rhodes electric piano chords (Maj7, Min9), warm basslines, and lo-fi drums.
  - Spinning cassette tape reels with real-time 16-band audio spectrum visualizer.
  - Ambient procedural sound generators: vinyl crackle & tape flutter, soothing rain on windshield, cozy inline-6 engine purr.
- **A twelve-car garage of procedural 3D vehicles**: Lofted clearcoat bodies with separate steerable wheels, brake lights, exhausts and spoilers, generated in-repo (`tools/build-cars.mjs` → `src/assets/cars.glb`). The garage in the pause menu is a live reflective turntable with real specs.
- **Cinematic Night Rendering**: Instanced city/sakura/torii/palm/aurora props, a wet single-pass asphalt shader with a low-resolution reflection pass, volumetric-style sky with moon, stars, aurora and cosmic rings, adaptive resolution and an on-screen quality switch.
- **Chill, Frustration-Free Cruising**:
  - **No Scoreboard, No Retries, No Game Over**: Built strictly for chilling when you are bored.
  - **Soft Bump & Respawn**: Collisions with guardrails or traffic trigger an ethereal holographic float mode, decelerating gently to 45 km/h before smoothly cruising forward without interrupting the road, scenery, or music!
  - **Autonomous Auto-Cruise Mode** (`Tab` / On-screen toggle): Sit back and let the AI steer and weave gently through traffic.
  - **Multiple Camera Views** (`C`): Third-Person Chase, Cockpit/Hood View, and Slow Cinematic Drone Orbit.
  - **Pause & Settings Modal** (`Esc` / `P`): Volume sliders for Master, Music, Ambience/Rain, and Engine sound, plus weather, scenery and a live 3D car garage.

---

## 🎮 Controls

| Action | Keyboard | Touch / Mobile |
| :--- | :--- | :--- |
| **Accelerate** | `W` or `↑` | On-Screen GAS Pedal |
| **Brake / Decelerate** | `S` or `↓` | On-Screen BRAKE Pedal |
| **Steer Left / Right** | `A` / `D` or `←` / `→` | On-Screen `◀` / `▶` Buttons |
| **Drift / Handbrake** | `Space` | Touch & hold |
| **Auto-Cruise (Hands-Free)** | `Tab` | Top-right `AUTO CRUISE` button |
| **Switch Camera View** | `C` | Top-right `VIEW` button |
| **Change Vehicle** | `V` | Settings → `Drive` → Vehicle (cruise only) |
| **Race online** | — | `Race online` on the start screen |
| **Next / Previous Track** | `N` / Cassette buttons | Tape Deck `⏮` / `⏭` |
| **Play / Pause Music** | `Space` (when on tape) | Tape Deck `▶` / `⏸` |
| **Pause & Settings** | `Esc` or `P` | Top-right `PAUSE` button |

---

## 🚀 Running Locally

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build production bundle
npm run build
```

---

## 📄 License

MIT License. Music tracks licensed for personal listening and web appreciation under MIT.
