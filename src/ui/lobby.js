import { icon } from './icons.js';

// All the multiplayer markup lives here so the start screen stays a single
// self-contained section: landing → create/join → garage → lobby → race.
export function lobbyMarkup() {
  return `
    <section class="race-overlay" id="race-overlay" aria-label="Multiplayer racing" hidden>
      <div class="race-panel">
        <div class="race-head">
          <div>
            <p class="race-kicker">Multiplayer</p>
            <h2 class="race-title" id="race-title">Race room</h2>
          </div>
          <button class="icon-btn" id="race-close" title="Leave (Esc)" aria-label="Leave race room">${icon('close')}</button>
        </div>

        <div class="race-body" id="race-stage-connect">
          <div class="race-actions">
            <button class="race-card" id="race-create">
              <span class="race-card-icon">${icon('bolt')}</span>
              <b>Create room</b>
              <span>Get a code to share with friends.</span>
            </button>
            <button class="race-card" id="race-join">
              <span class="race-card-icon">${icon('link')}</span>
              <b>Join room</b>
              <span>Type the code someone shared.</span>
            </button>
          </div>
          <label class="race-field">Your name
            <input id="race-name" maxlength="16" autocomplete="nickname" placeholder="Racer">
          </label>
          <div class="race-join-row" id="race-join-row" hidden>
            <label class="race-field">Room code
              <input id="race-code" maxlength="6" inputmode="text" autocomplete="off" placeholder="ABC123">
            </label>
            <button class="race-primary" id="race-join-go">Join</button>
          </div>
          <p class="race-note" id="race-connect-note">Rooms use a shared code — no account needed.</p>
        </div>

        <div class="race-body" id="race-stage-garage" hidden>
          <p class="race-label">Pick your car</p>
          <div class="race-cars" id="race-cars"></div>
          <div class="race-code-block">
            <p class="race-label">Room code <button class="race-copy" id="race-copy" title="Copy code">Copy</button></p>
            <p class="race-code" id="race-code-view">------</p>
          </div>
          <div class="race-lobby-head">
            <p class="race-label">Racers <span id="race-count">0/8</span></p>
            <div class="race-host-actions" id="race-host-actions">
              <label class="race-laps">Laps
                <select id="race-laps"><option>1</option><option selected>2</option><option>3</option><option>4</option><option>5</option></select>
              </label>
              <button class="race-primary" id="race-start">Start race</button>
            </div>
          </div>
          <div class="race-results" id="race-results" hidden></div>
          <ul class="race-roster" id="race-roster"></ul>
          <p class="race-note" id="race-hint">Share the code so friends can join from their own screen.</p>
        </div>
      </div>
    </section>
    <div class="race-hud" id="race-hud" hidden>
      <div class="race-hud-top">
        <span class="race-hud-pill" id="race-hud-code">------</span>
        <span class="race-hud-pill" id="race-hud-lap">LAP 1/2</span>
        <span class="race-hud-pill" id="race-hud-ping">20 ms</span>
      </div>
      <ol class="race-board" id="race-board"></ol>
      <div class="race-countdown" id="race-countdown" hidden></div>
      <div class="race-toast" id="race-toast" hidden></div>
    </div>`;
}
