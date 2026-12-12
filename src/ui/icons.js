// All in-game controls use the same 24px line icons, including on devices without emoji fonts.
const paths = {
  speaker: '<path d="M11 4 5.5 9H2v6h3.5l5.5 5zM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/>',
  mute: '<path d="M11 4 5.5 9H2v6h3.5l5.5 5zM16 9l6 6m0-6-6 6"/>',
  fullscreen: '<path d="M3 9V4a1 1 0 0 1 1-1h5m6 0h5a1 1 0 0 1 1 1v5m0 6v5a1 1 0 0 1-1 1h-5m-6 0H4a1 1 0 0 1-1-1v-5"/>',
  shrink: '<path d="M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6"/>',
  settings: '<path d="M9.6 4.2 10.3 2h3.4l.7 2.2 2 .85 2.11-1.03 2.47 2.49-1.02 2.11.84 2.03 2.2.67v3.48l-2.2.7-.84 2 1.02 2.11-2.47 2.48-2.11-1.03-2 .85-.7 2.2h-3.4l-.7-2.2-2-.85-2.11 1.03L3 19.61l1.04-2.11-.85-2L1 14.8v-3.48l2.19-.67.85-2.03L3 6.51l2.49-2.49L7.6 5.05Z" transform="translate(1 0.1) scale(.915)"/><circle cx="12" cy="12" r="3.45"/>',
  gamepad: '<path d="M8 5h8q4 0 5 4l1.3 6c.82 3.8-2.22 5.3-4.42 2.76L15.8 15H8.2l-2.08 2.76C3.9 20.3.88 18.8 1.7 15L3 9q1-4 5-4Z"/><path d="M6 10h4m-2-2v4m6.5-1.2h.1m2.8-1.9h.1"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/>',
  rain: '<path d="M5 15a4.6 4.6 0 0 1 0-9 6.3 6.3 0 0 1 12-.05A4.6 4.6 0 0 1 19 15M9 14l-1 3m5-2-2 6m6-7-1.5 4.5M6.8 21h0"/>',
  clear: '<path d="M20.8 14.4A9.25 9.25 0 0 1 9.6 3.2a9.25 9.25 0 1 0 11.2 11.2ZM17 2v6m-3-3h6"/>',
  fireflies: '<path d="m10 5 2.6 6L19 14l-6.4 2.6L10 23l-2.6-6.4L1 14l6.4-3zM19 2v6m-3-3h6"/>',
  camera: '<path d="M5 7H4q-2 0-2 2v9q0 2 2 2h16q2 0 2-2V9q0-2-2-2h-3l-2-3H9L7 7z"/><circle cx="12" cy="13" r="3.8"/>',
  cruise: '<path d="M3 18a10 10 0 1 1 18 0H3ZM12 14l5-6M6 11l-1-1m7-5v1"/><circle cx="12" cy="14" r="1.1"/>',
  road: '<path d="m7 3-5 18M17 3l5 18M12 3v3m0 4v3m0 4v4"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  prev: '<path fill="currentColor" d="M5 5h1v14H5zM19 5 8 12l11 7z"/>',
  next: '<path fill="currentColor" d="M19 5h-1v14h1zM5 5l11 7-11 7z"/>',
  play: '<path fill="currentColor" d="M6 4.2c0-.7.6-.95 1.17-.62l13 7.8q.93.6 0 1.24l-13 7.8C6.6 20.76 6 20.5 6 19.8Z"/>',
  pause: '<path fill="currentColor" d="M6 5h3v14H6zm9 0h3v14h-3z"/>',
  left: '<path stroke-width="2.5" d="m15 5-7 7 7 7"/>',
  right: '<path stroke-width="2.5" d="m9 5 7 7-7 7"/>',
  bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/>',
  flag: '<path d="M5 21V3h2l8 3 4-1v10l-4 1-8-3"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5.2a3.2 3.2 0 0 1 0 6M17.5 14.2a6.5 6.5 0 0 1 4 5.8"/>',
  crown: '<path d="m3 8 4.5 3L12 4l4.5 7L21 8l-2 10H5z"/>',
  kick: '<path d="M4 12h12m-4-5 5 5-5 5M20 4v16"/>'
};

export function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${paths[name]}</svg>`;
}
