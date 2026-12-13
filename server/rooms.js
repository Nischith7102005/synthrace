// Room state for Synthrace multiplayer. Kept transport-free so it can be tested
// with plain objects instead of sockets: the server wires listeners to send().

export const MAX_PLAYERS = 8;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I/O/0/1 confusions
const CODE_LENGTH = 6;

export const TRACK_LENGTH = 3200;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
// Keep in step with src/driving/vehicles.js. The server only needs the count.
export const CAR_COUNT = 12;
const sanitizeCar = raw => {
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 && value < CAR_COUNT ? value : 0;
};

export function randomCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return code;
}

export function sanitizeCode(raw) {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}

export function sanitizeName(raw, fallback = 'Racer') {
  const name = String(raw ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
  return name || fallback;
}

export class Room {
  constructor(code, hostId, settings = {}) {
    this.code = code;
    this.hostId = hostId;
    this.createdAt = Date.now();
    this.players = new Map();
    this.state = 'lobby'; // lobby | countdown | racing | results
    this.race = null;
    this.countdownMs = 5000;
    this.countdownTimer = null;
    this.laps = clamp(settings.laps ?? 2, 1, 5);
    this.maxPlayers = clamp(settings.maxPlayers ?? MAX_PLAYERS, 2, MAX_PLAYERS);
    this.countdownAutoStart = false;
  }

  addPlayer(player) {
    this.players.set(player.id, player);
    return player;
  }

  removePlayer(id) {
    const player = this.players.get(id);
    this.players.delete(id);
    this.race?.entries.delete(id);
    if (this.hostId === id) this.hostId = this.players.keys().next().value ?? null;
    return player;
  }

  snapshot() {
    return {
      code: this.code,
      hostId: this.hostId,
      state: this.state,
      laps: this.laps,
      maxPlayers: this.maxPlayers,
      trackLength: TRACK_LENGTH,
      countdownMs: this.countdownMs,
      players: [...this.players.values()].map(p => ({
        id: p.id, name: p.name, car: p.car, color: p.color, ready: p.ready,
        host: p.id === this.hostId, connected: true
      })),
      results: this.state === 'results' ? this.results() : null
    };
  }

  results() {
    if (!this.race) return [];
    return [...this.race.entries.values()]
      .map(e => ({
        id: e.id, name: this.players.get(e.id)?.name ?? e.name,
        place: 0, laps: e.laps, finishTime: e.finishTime, progress: e.progress,
        // A finisher is, by definition, on the final lap: prefer that over the
        // last packet's lap counter, which is a tenth of a second stale.
        completed: e.finishTime !== null ? this.laps : e.laps,
        bestLap: e.bestLap
      }))
      .sort((a, b) => {
        if (a.finishTime && b.finishTime) return a.finishTime - b.finishTime;
        if (a.finishTime) return -1;
        if (b.finishTime) return 1;
        return b.progress - a.progress;
      })
      .map((entry, i) => ({ ...entry, place: i + 1 }));
  }

  startCountdown(onDone) {
    if (this.state !== 'lobby' && this.state !== 'results') return false;
    if (this.players.size === 0) return false;
    this.state = 'countdown';
    this.countdownMs = 5000;
    clearInterval(this.countdownTimer);
    this.countdownTimer = setInterval(() => {
      this.countdownMs = 0;
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
      onDone?.();
    }, 5000);
    return true;
  }

  beginRace() {
    clearInterval(this.countdownTimer);
    this.countdownTimer = null;
    this.countdownTicking = null;
    this.state = 'racing';
    const now = Date.now();
    this.race = {
      startedAt: now,
      entries: new Map([...this.players.values()].map(p => [p.id, {
        id: p.id, name: p.name, laps: 0, progress: 0, lastZ: 0, finishTime: null,
        lapStart: now, bestLap: null
      }]))
    };
  }

  invalidateCountdown() {
    if (this.state !== 'countdown') return;
    clearInterval(this.countdownTimer);
    this.countdownTimer = null;
    this.state = 'lobby';
  }

  // Telemetry arrives as absolute encoded coordinates; validate hard so one bad
  // client cannot poison the race state for everyone else.
  applyTelemetry(player, msg) {
    if (typeof msg.x !== 'number' || typeof msg.z !== 'number') return;
    player.lastSeen = Date.now();
    player.pose = {
      x: clamp(msg.x, -20000, 20000), z: clamp(msg.z, -40000, 5000),
      speed: clamp(msg.speed, 0, 120), yaw: clamp(msg.yaw, -7, 7),
      drift: clamp(msg.drift ?? 0, -1, 1), brake: clamp(msg.brake ?? 0, 0, 1)
    };
    if (this.state !== 'racing' || !this.race) return;
    const entry = this.race.entries.get(player.id);
    if (!entry) return;
    // Progress is forward travel measured from the grid. A solo race is a
    // distance run (no laps to gain), so progress counts distance directly.
    // Walk forward each frame. Telemetry can jump between long pauses, so allow
    // a generous per-packet window and ignore backwards jumps (a respawn).
    const delta = entry.lastZ - msg.z;
    entry.lastZ = msg.z;
    if (delta > 0) entry.progress += Math.min(delta, 60);

    if (this.laps > 0) {
      const lap = Math.floor(entry.progress / TRACK_LENGTH);
      if (lap > entry.laps && entry.finishTime === null) {
        const now = Date.now();
        const lapTime = (now - (entry.lapStart || now)) / 1000;
        if (lapTime > 0 && (!entry.bestLap || lapTime < entry.bestLap)) entry.bestLap = lapTime;
        entry.lapStart = now;
        entry.laps = lap;
        if (entry.laps >= this.laps) {
          entry.finishTime = Math.max(0, (now - this.race.startedAt) / 1000);
        }
      }
    }
  }

  finishRace() {
    this.state = 'results';
    clearInterval(this.countdownTimer);
    this.countdownTimer = null;
  }

  backToLobby() {
    this.finishRace();
    this.state = 'lobby';
    this.race = null;
    for (const player of this.players.values()) player.ready = false;
  }

  dispose() {
    clearInterval(this.countdownTimer);
    this.countdownTimer = null;
  }
}

export class RoomHub {
  constructor({ maxRooms = 250, emptyTtlMs = 60_000, now = Date.now } = {}) {
    this.rooms = new Map();
    this.maxRooms = maxRooms;
    this.emptyTtlMs = emptyTtlMs;
    this.now = now;
  }

  create({ hostId, name, settings }) {
    if (this.rooms.size >= this.maxRooms) throw new Error('Server is full — try again in a moment.');
    let code;
    for (let i = 0; i < 40 && (!code || this.rooms.has(code)); i++) code = randomCode();
    const room = new Room(code, hostId, settings);
    room.emptySince = null;
    this.rooms.set(code, room);
    return room;
  }

  get(code) {
    return this.rooms.get(sanitizeCode(code));
  }

  // Reclaim rooms whose last player has left, but keep them briefly so a refresh
  // (or a laggy reconnect) does not destroy a lobby mid-race.
  sweep() {
    const now = this.now();
    for (const [code, room] of this.rooms) {
      if (room.players.size === 0) {
        room.emptySince ??= now;
        if (now - room.emptySince > this.emptyTtlMs) {
          room.dispose();
          this.rooms.delete(code);
        }
      } else {
        room.emptySince = null;
      }
    }
  }

  // A stable, short code per nickname keeps reconnects idempotent without accounts.
  findPlayer(room, name) {
    for (const player of room.players.values()) if (player.name === name) return player;
    return null;
  }

  stats() {
    let players = 0;
    for (const room of this.rooms.values()) players += room.players.size;
    return { rooms: this.rooms.size, players };
  }
}

export const CAR_COLORS = [
  '#e9eefc', '#ff4777', '#3ad0ff', '#ffd166', '#8affc1', '#c58bff', '#ff8a3d', '#6f7dff'
];

export function pickColor(room, requested) {
  const used = new Set([...room.players.values()].map(p => p.color));
  const wanted = typeof requested === 'string' && /^#[0-9a-f]{6}$/i.test(requested) ? requested.toLowerCase() : null;
  if (wanted && !used.has(wanted)) return wanted;
  for (const color of CAR_COLORS) if (!used.has(color)) return color;
  return CAR_COLORS[room.players.size % CAR_COLORS.length];
}
