// Multiplayer plumbing: WebSocket room client + interpolation of remote cars.
//
// The server relays poses at 20 Hz; renderers interpolate between the last two
// samples so 20 Hz network updates still look like continuous 60–144 fps motion.
import * as THREE from 'three';
import { VEHICLES } from '../driving/vehicles.js';

const { damp } = THREE.MathUtils;

export class RoomClient {
  constructor(url = defaultUrl()) {
    this.url = url;
    this.ws = null;
    this.selfId = null;
    this.hostId = null;
    this.code = null;
    this.room = null;
    this.connected = false;
    this.latency = 0;
    this.lastPing = 0;
    this.rivals = new Map(); // id -> RemoteCar
    this.handlers = {
      room: [], joined: [], kicked: [], closed: [], countdown: [], race: [],
      results: [], poses: [], board: [], notice: [], error: [], status: []
    };
    this.reconnectAttempts = 0;
  }

  on(type, fn) {
    (this.handlers[type] ??= []).push(fn);
    return () => {
      const list = this.handlers[type];
      const index = list.indexOf(fn);
      if (index >= 0) list.splice(index, 1);
    };
  }

  emit(type, payload) {
    for (const fn of this.handlers[type] ?? []) fn(payload);
  }

  get isHost() { return !!this.selfId && this.selfId === this.hostId; }

  connect() {
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.url);
      this.ws = ws;
      ws.onopen = () => {
        this.connected = true;
        this.reconnectAttempts = 0;
        this.emit('status', { state: 'connected' });
        settled = true;
        resolve(this);
      };
      ws.onerror = () => {
        if (!settled) {
          settled = true;
          reject(new Error(`Can't reach the race server at ${this.url}. Run "npm run server" or deploy it.`));
        }
      };
      ws.onclose = () => {
        this.connected = false;
        this.selfId = null;
        this.emit('status', { state: 'closed' });
      };
      ws.onmessage = event => this.receive(event.data);
    });
    return this.ready;
  }

  send(type, payload = {}) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ type, ...payload }));
  }

  async join({ action, code, name, car, color, laps }) {
    await this.connect();
    this.send('join', { action, code, name, car, color, laps });
    return new Promise((resolve, reject) => {
      const off = this.on('joined', payload => { off(); offErr(); resolve(payload); });
      const offErr = this.on('error', payload => { off(); offErr(); reject(new Error(payload.message)); });
      setTimeout(() => { off(); offErr(); reject(new Error('The server did not answer — try again.')); }, 8000);
    });
  }

  leave() {
    this.rivals.clear();
    this.selfId = this.hostId = this.code = this.room = null;
    this.ws?.close();
    this.ws = null;
    this.connected = false;
  }

  receive(raw) {
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    switch (message.type) {
      case 'joined':
        this.selfId = message.selfId;
        this.hostId = message.hostId;
        this.applyRoom(message.room);
        this.emit('joined', message);
        break;
      case 'room':
        this.applyRoom(message.room);
        this.emit('room', message.room);
        break;
      case 'poses':
        this.ingestPoses(message.poses);
        break;
      case 'pong':
        this.latency = Math.round(performance.now() - this.lastPing);
        break;
      case 'kicked':
        this.emit('kicked', message);
        this.leave();
        break;
      case 'closed':
        this.emit('closed', message);
        this.leave();
        break;
      case 'board':
        this.emit('board', message);
        break;
      case 'ping':
        break;
      default:
        this.emit(message.type, message);
    }
  }

  applyRoom(room) {
    if (!room) return;
    this.room = room;
    this.code = room.code;
    this.hostId = room.hostId;
    // Rivals that left stop rendering immediately.
    const live = new Set(room.players.map(p => p.id));
    for (const id of [...this.rivals.keys()]) if (!live.has(id) || id === this.selfId) this.rivals.delete(id);
    for (const player of room.players) {
      if (player.id === this.selfId) continue;
      if (!this.rivals.has(player.id)) this.rivals.set(player.id, new RemoteCar(player));
      const rival = this.rivals.get(player.id);
      rival.name = player.name;
      rival.car = player.car;
      rival.color = player.color;
      rival.lapInfo = room.players.length;
    }
  }

  ingestPoses(poses = []) {
    const now = performance.now();
    for (const pose of poses) {
      const rival = this.rivals.get(pose.id);
      if (!rival) continue;
      rival.push(pose, now);
    }
  }

  ping() {
    this.lastPing = performance.now();
    this.send('ping', { t: this.lastPing });
  }

  setCar(car) { this.send('car', { car }); }

  setPose(x, z, speed, yaw, drift, brake) {
    this.send('telemetry', { x, z, speed, yaw, drift, brake });
  }

  host(action, payload = {}) { this.send('host', { action, ...payload }); }
}

function defaultUrl() {
  if (import.meta.env?.VITE_ROOM_URL) return import.meta.env.VITE_ROOM_URL;
  const { protocol, hostname, port } = location;
  // Dev server on :3000 proxies /rooms to the relay on :8787; a production build
  // can be pointed at wss://host by setting VITE_ROOM_URL.
  if (port === '3000' || port === '4173' || port === '') return `${protocol === 'https:' ? 'wss' : 'ws'}://${hostname}:8787`;
  return `${protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/rooms`;
}

// A remote racer's visual + smoothed transform.
export class RemoteCar {
  constructor(player) {
    this.id = player.id;
    this.name = player.name;
    this.car = player.car;
    this.color = player.color;
    this.samples = [];
    this.render = { x: 0, z: 0, speed: 0, yaw: 0, drift: 0, brake: 0, t: 0, spin: 0, steer: 0 };
    this.hasSample = false;
    this.mesh = null;
    this.wheels = [];
    this.history = [];
  }

  push(pose, now) {
    const prev = this.samples.at(-1);
    this.samples.push({ ...pose, at: now });
    if (this.samples.length > 8) this.samples.shift();
    if (prev) {
      const dt = Math.max(0.001, (now - prev.at) / 1000);
      this.vx = (pose.x - prev.x) / dt;
      this.vz = (pose.z - prev.z) / dt;
    }
    if (!this.hasSample) {
      Object.assign(this.render, pose);
      this.render.yaw ??= 0;
      this.hasSample = true;
    }
    this.latest = { ...pose, at: now };
  }

  update(dt, now) {
    if (!this.latest) return;
    // Ease toward the newest packet; clamp so a pause cannot teleport a rival.
    const k = 1 - Math.exp(-dt * 11);
    const dx = this.latest.x - this.render.x;
    const dz = this.latest.z - this.render.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 40) {
      this.render.x = this.latest.x;
      this.render.z = this.latest.z;
    } else {
      this.render.x += dx * k;
      this.render.z += dz * k;
    }
    this.render.speed = damp(this.render.speed, this.latest.speed, 8, dt);
    this.render.brake = damp(this.render.brake, this.latest.brake ?? 0, 10, dt);
    this.render.drift = damp(this.render.drift, this.latest.drift ?? 0, 8, dt);
    // Shortest-arc yaw smoothing, so a rival never spins through 350°.
    const target = this.latest.yaw ?? 0;
    this.render.yaw += Math.atan2(Math.sin(target - this.render.yaw), Math.cos(target - this.render.yaw)) * k;
    // Wheel spin follows the interpolated speed, so rivals visibly roll.
    this.render.spin = (this.render.spin + (this.render.speed / 0.34) * dt) % (Math.PI * 2);
    // Steering is inferred from the yaw rate: race telemetry has no wheel angle.
    const yawRate = Math.atan2(Math.sin(target - this.render.yaw), Math.cos(target - this.render.yaw)) / Math.max(dt, 1e-3);
    this.render.steer = damp(this.render.steer ?? 0, Math.max(-1, Math.min(1, yawRate * 0.55)), 8, dt);
    this.render.t += dt;
  }

  get spec() { return VEHICLES[this.car] ?? VEHICLES[0]; }
}

// Tag showing the racer's name above the car.
export function nameTag(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(7,12,26,0.82)';
  ctx.beginPath();
  ctx.roundRect(8, 22, 496, 84, 42);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#f4f7ff';
  ctx.font = '600 52px Saira, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 12).toUpperCase(), 256, 66);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false, toneMapped: false }));
  sprite.scale.set(3.4, 0.85, 1);
  sprite.position.y = 2.35;
  return sprite;
}
