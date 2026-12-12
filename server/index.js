// Synthrace multiplayer room server.
//
// WebSocket relay + authoritative lobby/race state. Each room is hosted by a
// player's own browser client (creator = host) but the *room*, roster and race
// standings live here, so a disconnecting host does not destroy the room and a
// join code keeps working while anyone is connected.
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { RoomHub, CAR_COLORS, pickColor, sanitizeCode, sanitizeName, MAX_PLAYERS, TRACK_LENGTH } from './rooms.js';

const PORT = Number(process.env.PORT || 8787);
const TICK_MS = 50;          // relay cadence
const IDLE_TIMEOUT = 45_000; // drop completely silent sockets

const hub = new RoomHub();
const bySocket = new Map();  // ws -> { room, player }
let nextId = 1;

function send(ws, type, payload) {
  if (ws.readyState === 1) ws.send(JSON.stringify({ type, ...payload }));
}

function roomBroadcast(room, type, payload, exceptId) {
  for (const player of room.players.values()) {
    if (player.id === exceptId) continue;
    send(player.ws, type, payload);
  }
}

function pushSnapshot(room) {
  roomBroadcast(room, 'room', { room: room.snapshot() });
}

function closeWith(ws, message) {
  send(ws, 'error', { message });
  ws.close(4000, message.slice(0, 100));
}

function joinRoom(ws, message) {
  if (bySocket.has(ws)) closeWith(ws, 'Already in a room');
  const name = sanitizeName(message.name);
  let room;
  if (message.action === 'create') {
    try {
      room = hub.create({ hostId: null, settings: { laps: message.laps, maxPlayers: message.maxPlayers } });
    } catch (error) {
      return closeWith(ws, error.message);
    }
  } else {
    const code = sanitizeCode(message.code);
    room = hub.get(code);
    if (!room) return closeWith(ws, 'No room with that code — check the letters and try again.');
  }
  if (room.players.size >= room.maxPlayers) return closeWith(ws, 'That room is full.');
  if (room.state === 'countdown' || room.state === 'racing') return closeWith(ws, 'That race already started — ask the host for a new code.');

  const id = 'p' + (nextId++).toString(36);
  const player = {
    id, name, ws, car: [0, 1, 2, 3].includes(message.car) ? message.car : 0,
    color: pickColor(room, message.color), ready: false, lastSeen: Date.now(), pose: null
  };
  room.addPlayer(player);
  if (!room.hostId) room.hostId = id;
  bySocket.set(ws, { room, player });
  send(ws, 'joined', { selfId: id, hostId: room.hostId, room: room.snapshot() });
  roomBroadcast(room, 'room', { room: room.snapshot() });
  roomBroadcast(room, 'notice', { message: `${name} joined` }, id);
  ws.isAlive = true;
}

function leaveRoom(ws, reason = 'left') {
  const link = bySocket.get(ws);
  if (!link) return;
  bySocket.delete(ws);
  const { room, player } = link;
  room.removePlayer(player.id);
  if (room.players.size === 0) {
    room.players.clear();
    return;
  }
  roomBroadcast(room, 'room', { room: room.snapshot() });
  roomBroadcast(room, 'notice', { message: `${player.name} ${reason === 'kicked' ? 'was removed' : 'left'}` });
  if (room.state === 'racing' && room.laps > 0 &&
      [...room.race.entries.values()].every(e => e.finishTime !== null || !room.players.has(e.id))) {
    room.finishRace();
    roomBroadcast(room, 'results', { results: room.results(), state: room.state });
  }
}

// Host commands are checked against the room's recorded host, never trusted from
// the payload.
function hostAction(ws, message) {
  const link = bySocket.get(ws);
  if (!link) return;
  const { room, player } = link;
  if (room.hostId !== player.id) return send(ws, 'error', { message: 'Only the host can do that.' });
  const target = room.players.get(message.id);

  switch (message.action) {
    case 'kick': {
      if (!target) return;
      if (target.id === player.id) return send(ws, 'error', { message: 'You are the host.' });
      send(target.ws, 'kicked', { message: 'The host removed you from the room.' });
      target.ws.close(4001, 'kicked');
      bySocket.delete(target.ws);
      room.removePlayer(target.id);
      roomBroadcast(room, 'room', { room: room.snapshot() });
      roomBroadcast(room, 'notice', { message: `${target.name} was removed by the host` });
      break;
    }
    case 'transfer': {
      if (!target || target.id === player.id) return;
      room.hostId = target.id;
      roomBroadcast(room, 'room', { room: room.snapshot() });
      roomBroadcast(room, 'notice', { message: `${target.name} is now the host` });
      break;
    }
    case 'settings': {
      if (Number.isFinite(message.laps)) room.laps = Math.min(5, Math.max(1, Math.round(message.laps)));
      if (Number.isFinite(message.maxPlayers)) room.maxPlayers = Math.min(MAX_PLAYERS, Math.max(2, Math.round(message.maxPlayers)));
      const currentHost = room.players.get(room.hostId);
      const hostCar = message.hostCar;
      if (currentHost && Number.isInteger(hostCar) && hostCar >= 0 && hostCar <= 3) currentHost.car = hostCar;
      pushSnapshot(room);
      break;
    }
    case 'start': {
      if (room.state !== 'lobby' && room.state !== 'results') return;
      if (room.players.size < 1) return send(ws, 'error', { message: 'Nobody else here yet — share the code first.' });
      room.startCountdown(() => {
        room.beginRace(); // beginRace() also flips state to 'racing'
        // Countdown lives on the server, so the host cannot start on a stale
        // clock; everyone including the host hears 'go' from here.
        // Snapshot first so every client's room state says 'racing', then the
        // green light. (The countdown snapshot was taken before the timer.)
        pushSnapshot(room);
        roomBroadcast(room, 'race', {
          phase: 'go', startedAt: room.race.startedAt, trackLength: TRACK_LENGTH, laps: room.laps
        });
      });
      const ms = room.countdownMs;
      roomBroadcast(room, 'countdown', { ms });
      pushSnapshot(room);
      break;
    }
    case 'cancel': {
      room.invalidateCountdown();
      pushSnapshot(room);
      break;
    }
    case 'reset': {
      room.backToLobby();
      pushSnapshot(room);
      roomBroadcast(room, 'lobby', {});
      break;
    }
    case 'finish': {
      if (room.state !== 'racing') return;
      // Everybody still in the race gets a generous timeout, then the ladder is
      // frozen so a finished host is not blocked by an idle visitor.
      room.finishRace();
      roomBroadcast(room, 'results', { results: room.results(), state: room.state });
      break;
    }
    case 'close': {
      room.dispose();
      roomBroadcast(room, 'closed', { message: 'The host closed the room.' });
      for (const p of room.players.values()) {
        if (p.ws !== ws) p.ws.close(4002, 'room closed');
      }
      room.players.clear();
      break;
    }
    default:
      send(ws, 'error', { message: 'Unknown command' });
  }
}

function playerAction(ws, message) {
  const link = bySocket.get(ws);
  if (!link) return;
  const { room, player } = link;
  if (message.action === 'ready') {
    player.ready = !!message.ready;
    roomBroadcast(room, 'room', { room: room.snapshot() });
  }
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    return res.end(JSON.stringify({ ok: true, ...hub.stats(), uptime: process.uptime() }));
  }
  res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify({ service: 'synthrace-rooms', ...hub.stats() }));
});

const wss = new WebSocketServer({ server, maxPayload: 8 * 1024 });
wss.on('connection', ws => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    if (!message || typeof message.type !== 'string') return;
    if (message.type === 'join') return joinRoom(ws, message);
    const link = bySocket.get(ws);
    if (!link) return send(ws, 'error', { message: 'Join a room first.' });
    link.player.lastSeen = Date.now();
    switch (message.type) {
      case 'car': {
        const car = Number(message.car);
        if (Number.isInteger(car) && car >= 0 && car <= 3) link.player.car = car;
        roomBroadcast(link.room, 'room', { room: link.room.snapshot() });
        break;
      }
      case 'profile': {
        link.player.name = sanitizeName(message.name, link.player.name);
        roomBroadcast(link.room, 'room', { room: link.room.snapshot() });
        break;
      }
      case 'telemetry': {
        link.room.applyTelemetry(link.player, message);
        const room = link.room;
        roomBroadcast(room, 'board', { board: room.results(), state: room.state });
        if (room.state === 'results') roomBroadcast(room, 'results', { results: room.results(), state: room.state });
        break;
      }
      case 'host': hostAction(ws, message); break;
      case 'action': playerAction(ws, message); break;
      case 'ping': send(ws, 'pong', { t: message.t }); break;
      default: break;
    }
  });
  ws.on('close', () => leaveRoom(ws));
  ws.on('error', () => leaveRoom(ws));
});

// Heartbeat + reaping
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch { /* closing */ }
  }
  const now = Date.now();
  for (const [ws, link] of bySocket) {
    if (now - link.player.lastSeen > IDLE_TIMEOUT) {
      send(ws, 'error', { message: 'Disconnected for inactivity.' });
      ws.close(4003, 'idle');
      leaveRoom(ws, 'timed out');
    }
  }
  hub.sweep();
}, 15_000).unref();

// Gameplay relay at a fixed cadence so clients can interpolate predictably.
setInterval(() => {
  for (const room of hub.rooms.values()) {
    if (room.state !== 'racing') continue;
    const poses = [];
    for (const player of room.players.values()) {
      if (player.pose) poses.push({ id: player.id, name: player.name, ...player.pose });
    }
    if (!poses.length) continue;
    for (const player of room.players.values()) {
      // Send everyone but the recipient; recipients already render their own car.
      // The payload is rebuilt (not the raw frame) so one malformed relay cannot
      // be echoed back to the whole room.
      const frame = JSON.stringify({ type: 'poses', poses: poses.filter(p => p.id !== player.id) });
      if (player.ws.readyState === 1) player.ws.send(frame);
    }
  }
}, TICK_MS).unref();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Synthrace room server listening on :${PORT}`);
});

export { server, hub, CAR_COLORS };
