// MasterBus — fixed signal chain, gain staged from day 1.
// preMaster → eqLow → eqMid → eqHigh → limiter → analyserTap → masterFader → destination
export class MasterBus {
  constructor(ctx, analyserEngine) {
    this.ctx = ctx;

    // Sum input — 0.7 headroom for up to 16 channels
    this.preMaster = ctx.createGain();
    this.preMaster.gain.value = 0.7;

    // 3-Band EQ (MK2 reference values — calibrated)
    this.eqLow = ctx.createBiquadFilter();
    this.eqLow.type = 'lowshelf';
    this.eqLow.frequency.value = 280;
    this.eqLow.gain.value = 5;

    this.eqMid = ctx.createBiquadFilter();
    this.eqMid.type = 'peaking';
    this.eqMid.frequency.value = 1200;
    this.eqMid.gain.value = 0;
    this.eqMid.Q.value = 1;

    this.eqHigh = ctx.createBiquadFilter();
    this.eqHigh.type = 'highshelf';
    this.eqHigh.frequency.value = 3500;
    this.eqHigh.gain.value = 12;

    // True peak limiter — hard knee, high ratio
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.0;
    this.limiter.knee.value     = 0.0;
    this.limiter.ratio.value    = 20.0;
    this.limiter.attack.value   = 0.001;
    this.limiter.release.value  = 0.1;

    // Measurement tap — analysers connect here
    this.analyserTap = ctx.createGain();
    this.analyserTap.gain.value = 1;

    // Master fader
    this.masterFader = ctx.createGain();
    this.masterFader.gain.value = 0.8;

    // Wire the fixed chain
    this.preMaster.connect(this.eqLow);
    this.eqLow.connect(this.eqMid);
    this.eqMid.connect(this.eqHigh);
    this.eqHigh.connect(this.limiter);
    this.limiter.connect(this.analyserTap);
    this.analyserTap.connect(this.masterFader);
    this.masterFader.connect(ctx.destination);

    // Connect analyser engine to measurement tap
    analyserEngine.connect(this.analyserTap);

    // Bypass state cache
    this._eqByp = false;
    this._limByp = false;
    this._savedEQ = { low: 5, mid: 0, high: 12 };
    this._savedLimThresh = -1.0;
  }

  // Connect an instrument/channel output to the master sum input.
  connect(sourceNode) {
    sourceNode.connect(this.preMaster);
  }

  setEQGain(band, db) {
    const t = this.ctx.currentTime;
    if (band === 'low')  { this._savedEQ.low  = db; if (!this._eqByp) this.eqLow.gain.setTargetAtTime(db, t, 0.005); }
    if (band === 'mid')  { this._savedEQ.mid  = db; if (!this._eqByp) this.eqMid.gain.setTargetAtTime(db, t, 0.005); }
    if (band === 'high') { this._savedEQ.high = db; if (!this._eqByp) this.eqHigh.gain.setTargetAtTime(db, t, 0.005); }
  }

  setEQFreq(band, hz) {
    const t = this.ctx.currentTime;
    if (band === 'low')  this.eqLow.frequency.setTargetAtTime(hz, t, 0.005);
    if (band === 'mid')  this.eqMid.frequency.setTargetAtTime(hz, t, 0.005);
    if (band === 'high') this.eqHigh.frequency.setTargetAtTime(hz, t, 0.005);
  }

  // "Bypass" EQ: gain=0 on all bands = flat (BiquadFilter, gain=0 → 0dB = pass-through)
  bypassEQ(bypass) {
    this._eqByp = bypass;
    const t = this.ctx.currentTime;
    if (bypass) {
      this.eqLow.gain.setTargetAtTime(0, t, 0.01);
      this.eqMid.gain.setTargetAtTime(0, t, 0.01);
      this.eqHigh.gain.setTargetAtTime(0, t, 0.01);
    } else {
      this.eqLow.gain.setTargetAtTime(this._savedEQ.low,  t, 0.01);
      this.eqMid.gain.setTargetAtTime(this._savedEQ.mid,  t, 0.01);
      this.eqHigh.gain.setTargetAtTime(this._savedEQ.high, t, 0.01);
    }
  }

  setLimiterThreshold(db) {
    this._savedLimThresh = db;
    if (!this._limByp) this.limiter.threshold.setTargetAtTime(db, this.ctx.currentTime, 0.005);
  }

  // "Bypass" limiter: ratio=1 + threshold=0 → transparent (minimal GR)
  bypassLimiter(bypass) {
    this._limByp = bypass;
    const t = this.ctx.currentTime;
    if (bypass) {
      this.limiter.threshold.setTargetAtTime(0,  t, 0.01);
      this.limiter.ratio.setTargetAtTime(1,       t, 0.01);
    } else {
      this.limiter.threshold.setTargetAtTime(this._savedLimThresh, t, 0.01);
      this.limiter.ratio.setTargetAtTime(20, t, 0.01);
    }
  }

  setMasterGain(v) {
    this.masterFader.gain.setTargetAtTime(Math.max(0, v), this.ctx.currentTime, 0.005);
  }

  // Gain reduction in dB (negative = limiting active)
  get gainReduction() {
    return this.limiter.reduction;
  }
}
