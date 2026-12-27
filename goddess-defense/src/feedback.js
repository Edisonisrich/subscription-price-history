// feedback.js — tiered game-feel system for the Goddess Defense prototype.
// Implements the installed `game-feel` skill's patterns, adapted to Three.js/JS:
//   - trauma-based screen shake: summed sines under a decaying trauma value
//     (never per-frame random offsets, which buzz like static)
//   - single-owner hit-stop: one shared deadline, restores the speed that was
//     active before the FIRST hit; overlapping hits never restore early and a
//     hit during slow motion never speeds the game up
//   - all decay/timers run on REAL time, so shake and hit-stop end correctly
//     even while the simulation is frozen
//   - every effect snaps back to its rest value; accessibility multipliers for
//     shake / flash can be set to 0 without breaking readability of the outcome
//
// Integration (main.js, when wiring): replace the naive random-offset shake
// (G.shake assignments + camera jitter block) with:
//   import { Feedback } from './feedback.js';
//   const FB = new Feedback();
//   on enemy death (medium): FB.feedback('medium', camera);
//   on goddess hit  (large):  FB.feedback('large', camera);
//   per frame: const simDt = FB.update(realDt); camera offset via FB.applyTo(camera, basePos)
//   use simDt (already scaled by hit-stop) for simulation updates instead of raw dt.

export const TIERS = {
  small:  { trauma: 0.15, hitStop: 0,     particles: 2 },
  medium: { trauma: 0.40, hitStop: 0.05,  particles: 9 },
  large:  { trauma: 0.85, hitStop: 0.125, particles: 30 },
};

export class Feedback {
  constructor({ decay = 1.2, maxOffset = 0.55, strength = 1.0 } = {}) {
    this.decay = decay;           // trauma units per real second
    this.maxOffset = maxOffset;   // world units at trauma = 1
    this.strength = strength;     // accessibility: shake strength 0..1
    this.flashScale = 1.0;        // accessibility: reduce-flash multiplier
    this.trauma = 0;
    this._t = 0;                  // shake phase, advances on real time
    this._stopUntil = 0;          // real-time deadline (seconds, clock-based)
    this._prevScale = 1.0;        // sim speed before the first hit-stop
    this.timeScale = 1.0;         // current simulation speed multiplier
    this._now = 0;                // accumulated real time
  }

  addTrauma(amount) {
    this.trauma = Math.min(1, Math.max(0, this.trauma + Math.max(0, amount)));
  }

  hitStop(duration, slow = 0.05) {
    if (duration <= 0) return;
    if (this._stopUntil <= this._now) this._prevScale = this.timeScale;
    this._stopUntil = Math.max(this._stopUntil, this._now + duration);
    this.timeScale = Math.min(this.timeScale, Math.max(0, slow));
  }

  // Fire one tier's bundle from a single call so the whole game stays proportional.
  feedback(tier) {
    const t = TIERS[tier];
    if (!t) throw new Error(`unknown feedback tier: ${tier}`);
    this.addTrauma(t.trauma * this.strength);
    if (t.hitStop > 0) this.hitStop(t.hitStop);
    return { particles: t.particles, flash: this.flashScale };
  }

  // Advance by real dt; returns the dt the simulation should use this frame.
  update(realDt) {
    this._now += realDt;
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - this.decay * realDt);
      this._t += realDt * 30;
    }
    if (this._stopUntil > 0 && this._now >= this._stopUntil) {
      this.timeScale = this._prevScale;
      this._stopUntil = 0;
    }
    return realDt * this.timeScale;
  }

  // Camera offset for the current frame (summed sines, trauma^2 falloff).
  shakeOffset() {
    if (this.trauma <= 0) return { x: 0, y: 0 };
    const s = this.trauma * this.trauma;
    return {
      x: this.maxOffset * Math.sin(this._t * 1.7) * s,
      y: this.maxOffset * Math.sin(this._t * 2.3) * s * 0.6,
    };
  }
}
