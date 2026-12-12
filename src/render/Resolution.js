// A pixel budget, not a fixed devicePixelRatio: high-DPI phones and 4K monitors
// shouldn't silently multiply the cost of every fragment shader. Hysteresis keeps
// a single expensive frame or a tab switch from forcing a resolution change.
export class Resolution {
  constructor(renderer, mirror) {
    this.renderer = renderer;
    this.mirror = mirror;
    this.mode = 'auto';
    this.scale = 1;
    this.reset();
  }

  reset() {
    this.frames = this.elapsed = this.fastSeconds = 0;
  }

  resize() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    const economy = this.mode === 'performance';
    const maxPixels = economy ? 960000 : this.mode === 'high' ? 3600000 : 2100000;
    // High-DPI phones would otherwise shade four times the pixels for a picture
    // that is already sharp at 2x. Cap the initial drawing buffer, not just FPS.
    const ratio = Math.min(window.devicePixelRatio || 1, economy ? 1 : 2, Math.sqrt(maxPixels / (w * h)), 2) * this.scale;
    this.renderer.setDrawingBufferSize(w, h, ratio);
    this.mirror.resize(w * ratio, h * ratio, economy || this.scale < 0.85);
    this.reset();
  }

  setMode(mode) {
    this.mode = mode;
    this.scale = 1;
    this.resize();
  }

  // A long frame is measured, not discarded: hidden tabs are reset before they
  // reach here, so a slow GPU must still back off. Cap the sample instead of
  // ignoring the frame entirely, or sub-2 FPS devices would never adapt.
  sample(seconds) {
    if (this.mode !== 'auto' || seconds <= 0) return;
    this.elapsed += Math.min(seconds, 0.25);
    this.frames++;
    if (this.elapsed < 1.4) return;
    const fps = this.frames / this.elapsed;
    this.fastSeconds = fps > 57 ? this.fastSeconds + this.elapsed : 0;
    this.frames = this.elapsed = 0;
    const next = fps < 46 ? Math.max(0.72, this.scale - 0.14)
      : this.fastSeconds >= 6 ? Math.min(1, this.scale + 0.07) : this.scale;
    if (next !== this.scale) {
      this.scale = next;
      this.resize();
    }
  }
}
