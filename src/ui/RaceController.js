// Multiplayer lobby + race HUD controller.
//
// Owns the connect → garage → lobby → race → results flow, the roster (with
// host-only kick/transfer), car selection and the live standings board.
import { RoomClient } from '../net/RoomClient.js';
import { VEHICLES } from '../driving/vehicles.js';
import { icon } from './icons.js';

const byId = id => document.getElementById(id);
const NAME_KEY = 'synthrace.name';

export class RaceController {
  constructor(game, ui) {
    this.game = game;
    this.ui = ui;
    this.client = new RoomClient();
    this.room = null;
    this.selfId = null;
    this.hostId = null;
    const storedCar = Number(localStorage.getItem('synthrace.raceCar'));
    this.selectedCar = Number.isInteger(storedCar) && storedCar >= 0 && storedCar < VEHICLES.length ? storedCar : 0;
    this.name = localStorage.getItem(NAME_KEY) || '';
    this.toastTimer = null;
    this.hudTick = 0;
    this.bind();
    this.wireClient();
  }

  get isOpen() { return !byId('race-overlay').hidden; }

  bind() {
    byId('race-close').onclick = () => this.close();
    byId('race-create').onclick = () => this.create();
    byId('race-join').onclick = () => {
      byId('race-join-row').hidden = false;
      byId('race-code').focus();
    };
    byId('race-join-go').onclick = () => this.join();
    byId('race-code').onkeydown = event => {
      if (event.key === 'Enter') this.join();
    };
    byId('race-code').oninput = event => {
      event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    };
    byId('race-name').oninput = event => {
      this.name = event.target.value.slice(0, 16);
      try { localStorage.setItem(NAME_KEY, this.name); } catch { /* private mode */ }
    };
    byId('race-copy').onclick = () => this.copyCode();
    byId('race-start').onclick = () => this.client.host('start');
    byId('race-laps').onchange = event => this.client.host('settings', { laps: Number(event.target.value) });
    window.addEventListener('keydown', event => {
      if (!this.isOpen) return;
      if (event.code === 'Escape' && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        this.close();
      }
    });
  }

  wireClient() {
    const c = this.client;
    c.on('joined', ({ selfId, hostId }) => {
      this.selfId = selfId;
      this.hostId = hostId;
      this.showStage('garage');
      this.game.race.enter(c);
    });
    c.on('room', room => {
      this.room = room;
      this.hostId = room.hostId;
      this.game.race.onRoom(room);
      this.renderRoster();
      this.renderCars();
    });
    c.on('kicked', ({ message }) => {
      this.leaveToMenu();
      this.ui.showToast(message || 'Removed from the room');
    });
    c.on('closed', ({ message }) => {
      this.leaveToMenu();
      this.ui.showToast(message || 'Room closed');
    });
    c.on('countdown', payload => {
      this.showStage('race');
      this.closeOverlay();
      this.game.race.onCountdown(payload);
      this.game.ui.startRace();
      this.renderCountdown();
    });
    c.on('race', payload => {
      this.resultsShown = false;
      this.game.race.onGo(payload);
      this.closeOverlay();
      this.showHud();
      // Results can leave the UI "paused"; going green always clears it.
      this.ui.isPaused = false;
      byId('race-start').textContent = 'Start race';
    });
    c.on('results', ({ results }) => {
      // Standings were already announced by our own finish; don't replay it.
      this.game.race.onResults({ results });
      if (this.resultsShown) return;
      this.resultsShown = true;
      this.showStage('garage');
      this.renderResults(results);
      this.renderRoster();
      // Keep driving inputs from leaking behind the results panel.
      this.game.clearInput();
      this.ui.isPaused = true;
      this.openOverlay();
      byId('race-start').textContent = 'Race again';
    });
    c.on('board', ({ board }) => this.renderBoard(board));
    c.on('lobby', () => {
      this.resultsShown = false;
      this.game.race.onLobby();
      this.showStage('garage');
      this.hideHud();
      this.openOverlay();
    });
    c.on('notice', ({ message }) => this.raceToast(message));
    c.on('error', ({ message }) => {
      if (!this.room) this.note(message, true);
      else this.raceToast(message);
    });
  }

  // --- connect / create / join -------------------------------------------

  requireName() {
    const input = byId('race-name');
    const name = (input.value || this.name || '').trim();
    if (!name) {
      this.note('Pick a name first so other racers know who you are.', true);
      input.focus();
      return null;
    }
    this.name = name;
    try { localStorage.setItem(NAME_KEY, name); } catch { /* private mode */ }
    return name;
  }

  async create() {
    const name = this.requireName();
    if (!name) return;
    await this.connectAndJoin({ action: 'create', name, car: this.selectedCar, laps: this.game.race.laps });
  }

  async join() {
    const name = this.requireName();
    if (!name) return;
    const code = byId('race-code').value.trim().toUpperCase();
    if (code.length !== 6) return this.note('Room codes are six characters — check the one you were sent.', true);
    await this.connectAndJoin({ action: 'join', code, name, car: this.selectedCar });
  }

  async connectAndJoin(options) {
    this.note('Connecting…');
    this.setBusy(true);
    try {
      await this.client.join(options);
      this.note('');
      this.clearBusy();
    } catch (error) {
      this.clearBusy();
      this.note(error.message, true);
    }
  }

  setBusy(busy) {
    for (const id of ['race-create', 'race-join-go']) byId(id).disabled = busy;
  }

  clearBusy() { this.setBusy(false); }

  copyCode() {
    const code = this.room?.code;
    if (!code) return;
    const done = () => this.raceToast(`Code ${code} copied — send it to a friend`);
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(done).catch(() => this.fallbackCopy(code, done));
    else this.fallbackCopy(code, done);
  }

  fallbackCopy(code, done) {
    // Clipboard API needs HTTPS/localhost; a temporary selection always works.
    const field = document.createElement('textarea');
    field.value = code;
    field.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(field);
    field.select();
    try { document.execCommand('copy'); done(); } catch { this.note(`Share this code: ${code}`); }
    field.remove();
  }

  // --- stages -------------------------------------------------------------

  open() {
    this.openOverlay();
    if (this.room) this.showStage('garage');
    else this.showStage('connect');
    byId('race-name').value = this.name;
    this.renderCars();
  }

  openOverlay() { byId('race-overlay').hidden = false; }

  closeOverlay() { byId('race-overlay').hidden = true; }

  close() {
    if (this.room) {
      this.client.leave();
      this.leaveToMenu(false);
    }
    this.closeOverlay();
  }

  leaveToMenu(closeOverlay = true) {
    this.client.leave();
    this.room = null;
    this.hostId = null;
    this.selfId = null;
    this.game.race.exit();
    this.hideHud();
    this.ui.endRace();
    if (closeOverlay) this.closeOverlay();
    this.showStage('connect');
  }

  showStage(stage) {
    if (stage !== 'garage') this.clearResults();
    for (const name of ['connect', 'garage']) byId(`race-stage-${name}`).hidden = name !== stage;
    byId('race-title').textContent = stage === 'connect' ? 'Race room' : 'Garage';
    byId('race-laps').closest('.race-host-actions').hidden = false;
    this.stage = stage;
  }

  note(text, error = false) {
    const note = byId('race-connect-note');
    note.textContent = text || 'Rooms use a shared code — no account needed.';
    note.classList.toggle('error', !!error);
  }

  raceToast(text) {
    const toast = byId('race-toast');
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { toast.hidden = true; }, 2600);
  }

  showHud() {
    byId('race-hud').hidden = false;
    byId('race-countdown').hidden = true;
  }

  hideHud() {
    byId('race-hud').hidden = true;
    byId('race-countdown').hidden = true;
  }

  // --- rosters, cars, results ---------------------------------------------

  renderRoster() {
    if (!this.room) return;
    const list = byId('race-roster');
    const host = this.hostId;
    byId('race-count').textContent = `${this.room.players.length}/${this.room.players.length >= 8 ? 8 : this.room.maxPlayers}`;
    byId('race-code-view').textContent = this.room.code;
    byId('race-hud-code').textContent = this.room.code;
    byId('race-laps').value = String(this.room.laps);
    const hostControls = byId('race-host-actions');
    hostControls.hidden = host !== this.selfId;
    byId('race-hint').textContent = host === this.selfId
      ? 'You are the host. Start when everyone has picked a car, or remove racers who are not ready.'
      : 'Waiting for the host to start the race…';
    list.innerHTML = this.room.players.map(player => {
      const me = player.id === this.selfId;
      const isHost = player.id === host;
      return `
      <li class="race-row${me ? ' me' : ''}">
        <span class="race-dot" style="--c:${player.color}"></span>
        <span class="race-row-name">${escapeHtml(player.name)}${me ? ' <i>(you)</i>' : ''}</span>
        <span class="race-row-car">${VEHICLES[player.car]?.name ?? 'Coupe'}</span>
        ${isHost ? `<span class="race-badge">${icon('crown')}Host</span>` : ''}
        ${host === this.selfId && !me ? `
          <span class="race-row-actions">
            <button data-kick="${player.id}" class="race-mini danger" title="Remove ${escapeHtml(player.name)}">${icon('kick')}Remove</button>
            <button data-transfer="${player.id}" class="race-mini" title="Make ${escapeHtml(player.name)} the host">${icon('crown')}</button>
          </span>` : ''}
      </li>`;
    }).join('');
    for (const button of list.querySelectorAll('[data-kick]')) {
      button.onclick = () => this.client.host('kick', { id: button.dataset.kick });
    }
    for (const button of list.querySelectorAll('[data-transfer]')) {
      button.onclick = () => this.client.host('transfer', { id: button.dataset.transfer });
    }
  }

  renderCars() {
    const container = byId('race-cars');
    if (!container) return;
    container.innerHTML = VEHICLES.map(spec => `
      <button class="race-car${spec.id === this.selectedCar ? ' selected' : ''}" data-car="${spec.id}">
        <span class="swatch" style="--c:${spec.color}"></span>
        <b>${spec.name}</b>
        <span>${spec.class ?? spec.tag}</span>
        <em>${Math.round(spec.topSpeed * 3.6)} km/h</em>
      </button>`).join('');
    for (const button of container.querySelectorAll('[data-car]')) {
      button.onclick = () => this.chooseCar(Number(button.dataset.car));
    }
  }

  chooseCar(index) {
    this.selectedCar = index;
    try { localStorage.setItem('synthrace.raceCar', String(index)); } catch { /* private mode */ }
    if (this.room) {
      this.client.setCar(index);
      this.game.race.setVehicle(index);
    }
    this.renderCars();
  }

  renderResults(results) {
    if (!results?.length) return;
    this.raceToast(`${results[0].name} won the race`);
    this.renderBoard(results);
    const el = byId('race-results');
    if (!el) return;
    el.hidden = false;
    el.innerHTML = `
      <p class="race-label">${icon('flag')}Race results</p>
      <ol class="race-places">${results.map(row => `
        <li class="${row.id === this.selfId ? 'me' : ''}">
          <b>${row.place}</b><span>${escapeHtml(row.name)}</span>
          <em>${row.finishTime ? formatTime(row.finishTime) : `${Math.min(row.completed ?? row.laps, this.game.race.laps)}/${this.game.race.laps} laps`}</em>
        </li>`).join('')}</ol>`;
  }

  clearResults() {
    const el = byId('race-results');
    if (el) { el.hidden = true; el.innerHTML = ''; }
  }

  renderCountdown() {
    const el = byId('race-countdown');
    el.hidden = false;
    let shown = 6;
    clearInterval(this.countdownTimer);
    this.countdownTimer = setInterval(() => {
      const left = Math.ceil(this.game.race.countdownMs / 1000);
      el.textContent = left > 0 ? String(left) : 'GO';
      if (left <= 0 || shown-- < 0) {
        clearInterval(this.countdownTimer);
        setTimeout(() => { el.hidden = true; }, 650);
      }
    }, 120);
  }

  renderBoard(board = this.game.race.board) {
    if (!board?.length) return;
    const el = byId('race-board');
    el.innerHTML = board.slice(0, 8).map(entry => `
      <li class="${entry.id === this.selfId ? 'me' : ''}">
        <b>${entry.place}</b><span>${escapeHtml(entry.name)}</span><em>${Math.min(entry.completed ?? entry.laps ?? 0, this.game.race.laps)}/${this.game.race.laps}</em>
      </li>`).join('');
  }

  // Called at 15 Hz from the HUD updater.
  update() {
    if (!this.room) return;
    const race = this.game.race;
    byId('race-hud-lap').textContent = race.phase === 'racing' || race.phase === 'finished'
      ? `LAP ${Math.min(race.laps, race.lap + 1)}/${race.laps}`
      : 'GRID';
    if (this.hudTick++ % 20 === 0) this.client.ping();
    byId('race-hud-ping').textContent = `${this.client.latency} ms`;
  }
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
