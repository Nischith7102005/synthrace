import { icon } from './icons.js';
import { vehicleNames } from '../entities/Car.js';
import { layout, weatherNames } from './layout.js';
import { RaceController } from './RaceController.js';
import cover from '../assets/coastal-road.webp';
import city from '../assets/city.webp';
import fuji from '../assets/fuji.webp';
import midnight from '../assets/midnight.webp';

const byId = id => document.getElementById(id);
const covers = { 'coastal-road': cover, nightvision: city, 'this-is-easy': midnight, 'peaceful-retreat': fuji,
  'new-beginnings': cover, 'bonsai-tree': fuji, 'the-extra-mile': midnight, 'generative-fm': city };

function setButton(id, glyph, label) {
  const button = byId(id);
  button.innerHTML = icon(glyph);
  button.title = label;
  button.setAttribute('aria-label', label);
}

export class UI {
  constructor(game) {
    this.game = game;
    this.car = game.car;
    this.sound = game.soundManager;
    this.biomes = game.biomes;
    this.hasStarted = this.isPaused = this.useMph = false;
    this.hudTick = 0;
    this.root = document.createElement('div');
    this.root.className = 'game-ui';
    this.root.innerHTML = layout(this.biomes.biomeList);
    document.body.appendChild(this.root);
    this.startScreen = this.root.querySelector('.start-screen');
    this.dialog = this.root.querySelector('dialog');
    this.toast = this.root.querySelector('.toast-container');
    this.revs = this.root.querySelector('.revs i');
    this.bars = [...byId('tape-viz').children];
    this.buildVehicles();
    const stored = Number(localStorage.getItem('synthrace.vehicle'));
    if (stored > 0 && stored < vehicleNames.length) this.car.setVehicle(stored);
    this.syncVehicle();
    this.bindControls();
    this.bindSettings();
    this.bindAudio();
    this.bindTouch();
    this.race = new RaceController(game, this);
  }

  // Multiplayer: the race session drives its own start so the cruise economy
  // (auto cruise, traffic, tape deck) is not left half-on.
  startRace() {
    this.game.clearInput();
    this.isPaused = false;
    if (this.game.race.active) this.race.closeOverlay();
    if (this.dialog.open) this.dialog.close();
    this.hasStarted = true;
    this.racing = true;
    this.root.classList.add('driving', 'racing');
    this.startScreen.inert = true;
    if (!this.sound.isPlaying) this.sound.play();
    this.sound.setDriving(true);
  }

  // The countdown runs inside the garage overlay, so the race HUD must already
  // exist behind it; the panel closes when the lights go out.
  startRaceHud() {
    this.game.ui.root.querySelector('#race-hud').hidden = false;
  }

  endRace() {
    this.racing = false;
    this.hasStarted = false;
    this.root.classList.remove('driving', 'racing');
    this.startScreen.inert = false;
    this.sound.setDriving(false);
    this.dialog.open && this.dialog.close();
    this.isPaused = false;
  }

  start() {
    if (this.hasStarted || this.isPaused) return;
    this.game.clearInput();
    this.hasStarted = true;
    this.root.classList.add('driving');
    this.startScreen.inert = true;
    this.sound.setDriving(true);
    if (!this.sound.isPlaying) this.sound.play();
    this.update(1);
  }

  // The start screen is where multiplayer entry lives, so the button opens the
  // lobby instead of starting a solo drive.
  bindControls() {
    byId('start-btn').onclick = () => this.start();
    byId('btn-race').onclick = () => this.race.open();
    byId('btn-controls').onclick = () => this.togglePause('controls');
    byId('btn-settings').onclick = byId('btn-location').onclick = byId('btn-pause').onclick = () => this.togglePause();
    byId('btn-cruise').onclick = () => this.toggleAutoCruise();
    byId('btn-camera').onclick = () => this.switchCamera();
    byId('btn-full').hidden = !document.fullscreenEnabled;
    byId('btn-full').onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        this.showToast('Fullscreen is not available in this window');
      }
    };
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement) setButton('btn-full', 'shrink', 'Exit fullscreen');
      else setButton('btn-full', 'fullscreen', 'Fullscreen');
    });
    window.addEventListener('keydown', e => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      if (this.isPaused) {
        if (e.code === 'KeyP' || e.code === 'Escape') {
          e.preventDefault();
          this.togglePause();
        }
        return;
      }
      if (e.code === 'KeyN') this.sound.nextTrack();
      if (!this.hasStarted) {
        if ((e.code === 'Space' || e.code === 'Enter') && !e.target.closest('button')) {
          e.preventDefault();
          this.start();
        }
        return;
      }
      if (this.racing) {
        if (e.code === 'KeyC') this.switchCamera();
        return;
      }
      if (e.code === 'KeyP' || e.code === 'Escape') this.togglePause();
      if (e.code === 'Tab') {
        e.preventDefault();
        this.toggleAutoCruise();
      }
      if (e.code === 'KeyC') this.switchCamera();
      if (e.code === 'KeyV') this.chooseVehicle((this.car.vehicleIndex + 1) % vehicleNames.length);
    });
    this.car.onSoftRespawn = () => this.showToast('Returning to lane');
  }

  buildVehicles() {
    const list = byId('vehicle-options');
    this.vehicleButtons = vehicleNames.map((name, index) => {
      const button = document.createElement('button');
      button.textContent = name;
      button.onclick = () => this.chooseVehicle(index);
      list.appendChild(button);
      return button;
    });
    this.syncVehicle();
  }

  syncVehicle() {
    if (!this.vehicleButtons) return;
    const current = this.car.vehicleIndex;
    this.vehicleButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(index === current)));
  }

  chooseVehicle(index) {
    if (index === this.car.vehicleIndex) return;
    this.car.setVehicle(index);
    try { localStorage.setItem('synthrace.vehicle', String(index)); } catch { /* private mode */ }
    this.syncVehicle();
    this.showToast(vehicleNames[index]);
  }

  toggleAutoCruise() {
    if (this.racing) return;
    this.car.setCruise(!this.car.autoCruise);
    const active = this.car.autoCruise;
    byId('cruise-status').textContent = active ? 'On' : 'Off';
    byId('btn-cruise').setAttribute('aria-pressed', String(active));
    this.showToast(active ? 'Auto cruise on' : 'Manual driving');
  }

  switchCamera() {
    const mode = this.game.cameraController.toggleMode();
    this.showToast({ chase: 'Chase camera', hood: 'Hood camera', drone: 'Drone camera' }[mode]);
  }

  selectSection(name) {
    for (const button of this.dialog.querySelectorAll('[data-section]')) {
      const active = button.dataset.section === name;
      button.setAttribute('aria-pressed', String(active));
      byId('panel-' + button.dataset.section).hidden = !active;
    }
    byId('pause-heading').textContent = this.hasStarted ? 'Drive paused' : name === 'controls' ? 'Controls' : 'Settings';
  }

  togglePause(section = 'drive') {
    this.game.clearInput();
    this.isPaused = !this.isPaused;
    this.sound.setDriving(this.hasStarted && !this.isPaused);
    if (this.isPaused) {
      this.selectSection(section);
      byId('btn-resume').textContent = this.hasStarted ? 'Resume drive' : 'Done';
      byId('biome').value = String(this.biomes.targetBiomeIndex);
      this.dialog.showModal();
      byId('btn-resume').focus({ preventScroll: true });
    } else {
      this.dialog.close();
    }
  }

  bindSettings() {
    byId('btn-close').onclick = byId('btn-resume').onclick = () => this.togglePause();
    this.dialog.addEventListener('cancel', e => { e.preventDefault(); this.togglePause(); });
    this.dialog.addEventListener('click', event => {
      if (event.target !== this.dialog) return;
      const bounds = this.dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) this.togglePause();
    });
    for (const btn of this.dialog.querySelectorAll('[data-section]')) {
      btn.onclick = () => this.selectSection(btn.dataset.section);
    }
    byId('biome').onchange = event => {
      const index = Number(event.target.value);
      if (this.hasStarted) this.biomes.setBiome(index);
      else this.biomes.applyBiomeInstant(index);
      this.updateLocation();
    };
    byId('weather').onchange = event => {
      const mode = event.target.value;
      this.game.weather.setMode(mode);
      this.sound.setRain(mode === 'rain');
      byId('conditions').innerHTML = icon(mode) + weatherNames[mode];
    };
    byId('quality').onchange = event => this.game.resolution.setMode(event.target.value);
    byId('toggle-autocycle').onchange = event => this.biomes.autoCycleEnabled = event.target.checked;
    byId('toggle-spirits').onchange = event => this.game.flyingCreatures.group.visible = event.target.checked;
    byId('toggle-crt').onchange = event => this.root.querySelector('.crt-overlay').hidden = !event.target.checked;
    byId('toggle-mph').onchange = event => {
      this.useMph = event.target.checked;
      byId('hud-unit').textContent = this.useMph ? 'mph' : 'km/h';
    };
  }

  bindAudio() {
    const sound = this.sound;
    byId('btn-play').onclick = () => sound.togglePlay();
    byId('btn-next').onclick = () => sound.nextTrack();
    byId('btn-prev').onclick = () => sound.prevTrack();
    byId('btn-mode').onclick = () => sound.setMode(sound.mode === 'playlist' ? 'generative' : 'playlist');
    byId('source').onchange = event => sound.setMode(event.target.value);
    byId('btn-sound').onclick = byId('toggle-mute').onchange = () => {
      const muted = sound.toggleMute();
      byId('toggle-mute').checked = muted;
      setButton('btn-sound', muted ? 'mute' : 'speaker', muted ? 'Unmute' : 'Mute all');
    };
    for (const id of ['master', 'music', 'ambience', 'sfx']) {
      const setter = 'set' + id[0].toUpperCase() + id.slice(1) + 'Volume';
      byId('vol-' + id).oninput = event => {
        event.target.nextElementSibling.value = event.target.value;
        sound[setter](event.target.value / 100);
      };
    }
    sound.onTrackChange = track => {
      byId('tape-title').textContent = track.title;
      byId('tape-artist').textContent = track.artist;
      const album = byId('btn-mode');
      album.querySelector('img').src = covers[track.id] || cover;
      album.title = sound.mode === 'playlist' ? 'Switch to Endless FM' : 'Switch to playlist';
      album.setAttribute('aria-label', album.title);
      byId('source').value = sound.mode;
    };
    sound.onPlayStateChange = playing => {
      setButton('btn-play', playing ? 'pause' : 'play', playing ? 'Pause music' : 'Play music');
      this.root.classList.toggle('playing', playing);
    };
  }

  bindTouch() {
    const bindings = { 'm-gas': 'forward', 'm-brake': 'backward', 'm-left': 'left', 'm-right': 'right' };
    for (const [id, prop] of Object.entries(bindings)) {
      const btn = byId(id);
      const release = () => {
        this.game.input[prop] = false;
        btn.classList.remove('pressed');
      };
      btn.onpointerdown = event => {
        event.preventDefault();
        btn.setPointerCapture(event.pointerId);
        if (this.car.autoCruise) this.toggleAutoCruise();
        this.game.input[prop] = true;
        btn.classList.add('pressed');
      };
      btn.onpointercancel = btn.onlostpointercapture = btn.onpointerup = release;
      window.addEventListener('blur', release);
    }
  }

  showToast(text) {
    clearTimeout(this.toastTimer);
    this.toast.textContent = text;
    this.toast.classList.add('show');
    this.toastTimer = setTimeout(() => this.toast.classList.remove('show'), 1500);
  }

  updateLocation() {
    const name = this.biomes.biomeList[this.biomes.targetBiomeIndex].name;
    if (this.location !== name) byId('hud-biome-text').textContent = this.location = name;
  }

  update(dt) {
    this.hudTick += dt;
    if (this.hudTick < 1 / 15) return;
    this.hudTick %= 1 / 15;
    if (this.racing) {
      const race = this.game.race;
      const kmh = Math.round(Math.abs(race.dynamics.speed) * 3.6);
      byId('hud-speed').textContent = String(kmh).padStart(3, '0');
      this.revs.style.transform = `scaleX(${Math.min(1, Math.abs(race.dynamics.speed) / race.dynamics.maxSpeed)})`;
      byId('hud-dist').textContent = `${(race.progress / 1000).toFixed(1)} km`;
      this.race.update();
      this.updateLocation();
    } else if (this.hasStarted) {
      const speed = this.useMph ? this.car.getSpeedMph() : this.car.getSpeedKmH();
      if (speed !== this.speed) {
        byId('hud-speed').textContent = String(speed).padStart(3, '0');
        this.revs.style.transform = `scaleX(${this.car.speed / this.car.maxSpeed})`;
        this.speed = speed;
      }
      const distance = (this.car.distanceTraveled / (this.useMph ? 1609.344 : 1000)).toFixed(1) + (this.useMph ? ' mi' : ' km');
      if (this.distance !== distance) byId('hud-dist').textContent = this.distance = distance;
      this.updateLocation();
    }
    const data = this.sound.getVisualizerData();
    if (data) {
      for (let i = 0; i < this.bars.length; i++) {
        this.bars[i].style.transform = `scaleY(${0.15 + 0.85 * data[i] / 255})`;
      }
    }
  }
}
