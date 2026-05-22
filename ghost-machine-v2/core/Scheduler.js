// Lookahead scheduler — the correct way to sequence Web Audio.
// Audio events are scheduled ahead using ctx.currentTime + lookahead.
// UI updates are dispatched via setTimeout at approximate display time.
export class Scheduler {
  constructor(ctx) {
    this.ctx              = ctx;
    this.tempo            = 120;
    this.lookahead        = 0.1;   // seconds to look ahead
    this.scheduleInterval = 25;    // ms between schedule calls
    this.currentStep      = 0;
    this.nextStepTime     = 0;
    this._timer           = null;
    this._running         = false;

    // Callbacks: assign before calling start()
    this.onStep   = null;   // (step, audioTime) — use for audio scheduling
    this.onUIStep = null;   // (step) — use for visual updates
  }

  get stepDuration() {
    return (60 / this.tempo) / 4; // 16th-note duration in seconds
  }

  start() {
    if (this._running) return;
    this._running    = true;
    this.currentStep = 0;
    this.nextStepTime = this.ctx.currentTime + 0.05;
    this._schedule();
    this._timer = setInterval(() => this._schedule(), this.scheduleInterval);
  }

  stop() {
    this._running = false;
    clearInterval(this._timer);
    this._timer = null;
  }

  setBPM(bpm) {
    this.tempo = Math.max(40, Math.min(300, +bpm || 120));
  }

  _schedule() {
    if (!this._running) return;
    const horizon = this.ctx.currentTime + this.lookahead;
    while (this.nextStepTime < horizon) {
      this._triggerStep(this.currentStep, this.nextStepTime);
      this.currentStep  = (this.currentStep + 1) % 16;
      this.nextStepTime += this.stepDuration;
    }
  }

  _triggerStep(step, time) {
    // Audio-thread: schedule instruments precisely
    if (this.onStep) this.onStep(step, time);

    // UI: fire at approximate real time (don't block audio thread)
    const msDelay = Math.max(0, (time - this.ctx.currentTime) * 1000 - 8);
    if (this.onUIStep) setTimeout(() => this.onUIStep(step), msDelay);
  }
}
