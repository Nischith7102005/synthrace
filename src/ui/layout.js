import logo from '../assets/synthrace.svg';
import mark from '../assets/mark.svg';
import japanese from '../assets/katakana.svg';
import art from '../assets/coastal-road.webp';
import { icon } from './icons.js';
import { lobbyMarkup } from './lobby.js';

export const weatherNames = { rain: 'Light rain', clear: 'Clear night', fireflies: 'Fireflies' };

function button(id, glyph, label, cls = 'icon-btn') {
  return `<button class="${cls}" id="${id}" title="${label}" aria-label="${label}">${icon(glyph)}</button>`;
}

function toggle(id, label, checked = false) {
  return `<label class="setting">${label}<input type="checkbox" id="toggle-${id}" ${checked ? 'checked' : ''}></label>`;
}

function volume(id, label, value) {
  return `<label class="setting slider">${label}<input type="range" id="vol-${id}" min="0" max="100" value="${value}"><output>${value}</output></label>`;
}

const shortcuts = [
  ['Accelerate', 'W', '↑'], ['Brake', 'S', '↓'], ['Steer left', 'A', '←'], ['Steer right', 'D', '→'],
  ['Handbrake / drift', 'Space'], ['Auto cruise', 'Tab'], ['Camera', 'C'], ['Change car', 'V'],
  ['Next track', 'N'], ['Pause / resume', 'P', 'Esc']
];

function settings(biomes) {
  return `
    <dialog class="pause-modal" aria-labelledby="pause-heading">
      <div class="dialog-heading">
        <h2 id="pause-heading">Settings</h2>
        ${button('btn-close', 'close', 'Close')}
      </div>
      <div class="section-nav">
        <button data-section="drive">Drive</button><button data-section="audio">Audio</button><button data-section="controls">Controls</button>
      </div>
      <div class="panel" id="panel-drive">
        <div class="garage">
          <canvas id="garage-canvas" aria-label="Selected car, rotating on a turntable"></canvas>
          <div class="garage-meta">
            <div class="garage-title"><b id="garage-name">Coupe</b><span id="garage-class">Grand Tourer</span></div>
            <p id="garage-tagline">The night-drive hero.</p>
            <div class="garage-stats">
              <label>Power <i id="stat-power"></i></label>
              <label>0–100 <i id="stat-accel"></i></label>
              <label>Top <i id="stat-top"></i></label>
              <label>Grip <i id="stat-grip"></i></label>
            </div>
          </div>
        </div>
        <div class="vehicle-picker" role="group" aria-label="Choose vehicle">
          <button class="picker-arrow" id="vehicle-prev" aria-label="Previous car">‹</button>
          <div class="vehicle-name"><b id="vehicle-current">Coupe</b><span id="vehicle-count">1 / 12</span></div>
          <button class="picker-arrow" id="vehicle-next" aria-label="Next car">›</button>
        </div>
        <label class="setting">Scenery
          <select id="biome">${biomes.map((b, i) => `<option value="${i}" data-biome="${i}">${b.name}</option>`).join('')}</select>
        </label>
        <label class="setting">Weather
          <select id="weather">${Object.entries(weatherNames).map(([id, name]) => `<option value="${id}" data-weather="${id}">${name}</option>`).join('')}</select>
        </label>
        <label class="setting">Graphics
          <select id="quality"><option value="auto">Adaptive</option><option value="high">High quality</option><option value="performance">Performance</option></select>
        </label>
        ${toggle('autocycle', 'Cycle scenery', true)}
        ${toggle('spirits', 'Sky spirits')}
        ${toggle('crt', 'Cinematic vignette', true)}
        ${toggle('mph', 'Use miles / mph')}
      </div>
      <div class="panel" id="panel-audio" hidden>
        <label class="setting">Music source
          <select id="source"><option value="playlist">Lo-fi playlist</option><option value="generative">Endless FM</option></select>
        </label>
        ${volume('master', 'Master', 80)}${volume('music', 'Music', 85)}${volume('ambience', 'Ambience', 50)}${volume('sfx', 'Car', 60)}
        ${toggle('mute', 'Mute all')}
      </div>
      <div class="panel" id="panel-controls" hidden>
        ${shortcuts.map(([label, ...keys]) => `<div class="binding">${label}<div>${keys.map(key => `<kbd>${key}</kbd>`).join('')}</div></div>`).join('')}
        <p class="touch-help">Hold the arrows to steer and the pedals to accelerate or brake. Use auto cruise for hands-free driving.</p>
      </div>
      <button id="btn-resume" class="dialog-action">Done</button>
    </dialog>`;
}

export function layout(biomes) {
  return `
    <div class="crt-overlay"></div>
    <section class="start-screen" aria-label="Start menu">
      <div class="key-art"></div>
      <div class="brand"><img src="${mark}" alt=""><img src="${japanese}" alt="シンセレース"></div>
      <div class="start-content">
        <h1 id="start-heading"><img class="title-logo" src="${logo}" alt="Synthrace"></h1>
        <p class="tagline">Lo-fi highway cruise</p>
        <div class="start-actions">
          <button class="action primary" id="start-btn" title="Start drive (Enter)"><span>${icon('play')}Start drive</span></button>
          <button class="action race-action" id="btn-race" title="Race online with friends"><span>${icon('flag')}Race online</span></button>
          <button class="action" id="btn-controls"><span>${icon('gamepad')}Controls</span></button>
        </div>
      </div>
    </section>
    <div class="quick-controls">
      ${button('btn-sound', 'speaker', 'Mute all', 'icon-btn menu-only')}
      ${button('btn-settings', 'settings', 'Settings', 'icon-btn menu-only')}
      ${button('btn-full', 'fullscreen', 'Fullscreen', 'icon-btn menu-only')}
      <button class="icon-btn in-drive" id="btn-cruise" title="Toggle auto cruise (Tab)" aria-pressed="false">
        ${icon('cruise')}<span class="cruise-label">Auto cruise</span><span id="cruise-status">Off</span>
      </button>
      ${button('btn-camera', 'camera', 'Switch camera (C)', 'icon-btn in-drive')}
      ${button('btn-pause', 'pause', 'Pause / settings (Esc)', 'icon-btn in-drive')}
    </div>
    <button class="location" id="btn-location" aria-label="Change scenery and weather">
      <span>${icon('pin')}<span id="hud-biome-text">Neo-Tokyo</span></span>
      <span class="conditions" id="conditions">${icon('rain')}Light rain</span>
    </button>
    <div class="tape-deck" aria-label="Music player">
      <button class="album" id="btn-mode" title="Switch to Endless FM" aria-label="Switch to Endless FM"><img src="${art}" alt=""></button>
      <div class="tape-info" aria-live="polite">
        <div class="track-line"><span id="tape-title">Coastal Road</span><div id="tape-viz" aria-hidden="true">${'<i></i>'.repeat(8)}</div></div>
        <span id="tape-artist">Mellow Fox</span>
      </div>
      <div class="tape-controls">
        ${button('btn-prev', 'prev', 'Previous track', 'tape-btn')}
        ${button('btn-play', 'play', 'Play music', 'tape-btn')}
        ${button('btn-next', 'next', 'Next track (N)', 'tape-btn')}
      </div>
    </div>
    <div class="speed-meter in-drive">
      <div class="readout"><b id="hud-speed">65</b><span id="hud-unit">km/h</span></div>
      <div class="revs"><i></i></div>
      <span class="distance">${icon('road')}<span id="hud-dist">0.0 km</span></span>
    </div>
    <div class="mobile-controls in-drive">
      <div>${button('m-left', 'left', 'Steer left', 'pedal')}${button('m-right', 'right', 'Steer right', 'pedal')}</div>
      <div><button class="pedal" id="m-brake">Brake</button><button class="pedal" id="m-gas">Gas</button></div>
    </div>
    <div class="toast-container" role="status"></div>
    ${lobbyMarkup()}
    ${settings(biomes)}`;
}
