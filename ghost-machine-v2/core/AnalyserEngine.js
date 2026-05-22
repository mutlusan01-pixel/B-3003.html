// AnalyserEngine — measurement first, always
// All analysers connected to _sink so pull model works correctly.
export class AnalyserEngine {
  constructor(ctx) {
    this.ctx = ctx;

    // Silent sink — forces pull model to include all analysers
    this._sink = ctx.createGain();
    this._sink.gain.value = 0;
    this._sink.connect(ctx.destination);

    // Scope: zero smoothing for accurate time-domain display
    this.scopeAnalyser = ctx.createAnalyser();
    this.scopeAnalyser.fftSize = 2048;
    this.scopeAnalyser.smoothingTimeConstant = 0.0;
    this.scopeAnalyser.connect(this._sink);

    // Spectrum: smoothed, high resolution
    this.spectrumAnalyser = ctx.createAnalyser();
    this.spectrumAnalyser.fftSize = 8192;
    this.spectrumAnalyser.smoothingTimeConstant = 0.78;
    this.spectrumAnalyser.minDecibels = -100;
    this.spectrumAnalyser.maxDecibels = 0;
    this.spectrumAnalyser.connect(this._sink);

    // Level: fast envelope follower
    this.levelAnalyser = ctx.createAnalyser();
    this.levelAnalyser.fftSize = 512;
    this.levelAnalyser.smoothingTimeConstant = 0.12;
    this.levelAnalyser.connect(this._sink);

    // Pre-allocated buffers
    this._scopeBuf   = new Float32Array(this.scopeAnalyser.fftSize);
    this._specBuf    = new Float32Array(this.spectrumAnalyser.frequencyBinCount);
    this._levelBuf   = new Float32Array(this.levelAnalyser.fftSize);

    // Correlation meter via ScriptProcessor
    // ScriptProcessor requires a path to destination for onaudioprocess to fire.
    this._corrValue = 1.0;
    this._corrProc  = ctx.createScriptProcessor(4096, 2, 2);
    this._corrProc.onaudioprocess = (e) => {
      const L = e.inputBuffer.getChannelData(0);
      const R = e.inputBuffer.getChannelData(1);
      let sumLR = 0, sumL2 = 0, sumR2 = 0;
      for (let i = 0; i < L.length; i++) {
        sumLR += L[i] * R[i];
        sumL2 += L[i] * L[i];
        sumR2 += R[i] * R[i];
      }
      const denom = Math.sqrt(sumL2 * sumR2);
      this._corrValue = denom > 1e-9 ? Math.max(-1, Math.min(1, sumLR / denom)) : 1.0;
    };
    const corrSilent = ctx.createGain();
    corrSilent.gain.value = 0;
    this._corrProc.connect(corrSilent);
    corrSilent.connect(ctx.destination);
  }

  // Connect a source (analyserTap or any node) to all measurement points.
  connect(sourceNode) {
    sourceNode.connect(this.scopeAnalyser);
    sourceNode.connect(this.spectrumAnalyser);
    sourceNode.connect(this.levelAnalyser);
    sourceNode.connect(this._corrProc);
  }

  getScopeData() {
    this.scopeAnalyser.getFloatTimeDomainData(this._scopeBuf);
    return this._scopeBuf;
  }

  getSpectrumData() {
    this.spectrumAnalyser.getFloatFrequencyData(this._specBuf);
    return this._specBuf;
  }

  // Returns { L, R } peak dBFS (Phase 1: same value, no splitter)
  getLevelDB() {
    this.levelAnalyser.getFloatTimeDomainData(this._levelBuf);
    let peak = 0;
    for (let i = 0; i < this._levelBuf.length; i++) {
      const abs = Math.abs(this._levelBuf[i]);
      if (abs > peak) peak = abs;
    }
    const db = peak > 1e-9 ? 20 * Math.log10(peak) : -Infinity;
    return { L: db, R: db };
  }

  getCorrelation() {
    return this._corrValue;
  }
}
