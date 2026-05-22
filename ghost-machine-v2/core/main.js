import { audioEngine  } from './AudioEngine.js';
import { Scheduler    } from './Scheduler.js';
import { stateManager } from './StateManager.js';

// ─── DOM refs ────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

const btnPlay       = $('btnPlay');
const inputBpm      = $('inputBpm');
const masterVol     = $('masterVol');
const btnEqBypass   = $('btnEqBypass');
const btnLimBypass  = $('btnLimBypass');
const btnTestTone   = $('btnTestTone');
const statusBar     = $('statusBar');

const scopeCanvas    = $('scopeCanvas');
const spectrumCanvas = $('spectrumCanvas');
const levelBarL      = $('levelBarL');
const levelBarR      = $('levelBarR');
const levelValL      = $('levelValL');
const levelValR      = $('levelValR');
const grBar          = $('grBar');
const grVal          = $('grVal');
const corrNeedle     = $('corrNeedle');
const corrVal        = $('corrVal');

const scopeCtx2d = scopeCanvas.getContext('2d');
const specCtx2d  = spectrumCanvas.getContext('2d');

// Step indicator row
const stepDots = Array.from({ length: 16 }, (_, i) => $(`step-dot-${i}`)).filter(Boolean);

// ─── State ───────────────────────────────────────────────────────────────────
let scheduler    = null;
let isPlaying    = false;
let testToneOn   = false;
let _testOsc     = null;
let _testGain    = null;
let _animId      = null;

// ─── Audio init (lazy, on first user gesture) ─────────────────────────────
async function ensureAudio() {
  if (audioEngine.state === 'running') return;
  statusBar.textContent = 'INIT…';
  await audioEngine.init();
  scheduler = new Scheduler(audioEngine.ctx);
  scheduler.setBPM(parseInt(inputBpm.value));
  scheduler.onUIStep = step => {
    stepDots.forEach((d, i) => d.classList.toggle('active', i === step));
    document.title = `[${String(step + 1).padStart(2, '0')}] GHOST MACHINE v2`;
    stateManager.set('transport.step', step);
  };
  startRenderLoop();
  statusBar.textContent = `READY // SR:${audioEngine.sampleRate}`;
}

// ─── Transport ───────────────────────────────────────────────────────────────
btnPlay.addEventListener('click', async () => {
  await ensureAudio();
  isPlaying = !isPlaying;
  if (isPlaying) {
    scheduler.start();
    btnPlay.textContent = '[ STOP ]';
    btnPlay.classList.add('active');
    stateManager.set('transport.playing', true);
  } else {
    scheduler.stop();
    stepDots.forEach(d => d.classList.remove('active'));
    btnPlay.textContent = '[ EXECUTE ]';
    btnPlay.classList.remove('active');
    stateManager.set('transport.playing', false);
    document.title = 'GHOST MACHINE v2';
  }
});

inputBpm.addEventListener('input', () => {
  const bpm = Math.max(40, Math.min(300, parseInt(inputBpm.value) || 120));
  inputBpm.value = bpm;
  if (scheduler) scheduler.setBPM(bpm);
  stateManager.set('transport.bpm', bpm);
  $('bpmVal').textContent = bpm;
});

masterVol.addEventListener('input', async () => {
  await ensureAudio();
  const v = parseFloat(masterVol.value);
  audioEngine.masterBus.setMasterGain(v);
  stateManager.set('master.gain', v);
});

// ─── EQ controls ─────────────────────────────────────────────────────────────
[
  ['masterEqLow',  'low',  'masterEqLowVal'],
  ['masterEqMid',  'mid',  'masterEqMidVal'],
  ['masterEqHigh', 'high', 'masterEqHighVal'],
].forEach(([id, band, valId]) => {
  $(id).addEventListener('input', async () => {
    await ensureAudio();
    const v = parseFloat($(id).value);
    audioEngine.masterBus.setEQGain(band, v);
    $(valId).textContent = (v >= 0 ? '+' : '') + v.toFixed(1) + ' dB';
    stateManager.set(`master.eq.${band}`, v);
  });
});

$('limiterThresh').addEventListener('input', async () => {
  await ensureAudio();
  const v = parseFloat($('limiterThresh').value);
  audioEngine.masterBus.setLimiterThreshold(v);
  $('limiterThreshVal').textContent = v.toFixed(1) + ' dBFS';
  stateManager.set('master.limiter.threshold', v);
});

// ─── Bypass toggles ──────────────────────────────────────────────────────────
btnEqBypass.addEventListener('click', async () => {
  await ensureAudio();
  const bypassing = btnEqBypass.dataset.state !== 'bypassed';
  audioEngine.masterBus.bypassEQ(bypassing);
  btnEqBypass.dataset.state  = bypassing ? 'bypassed' : '';
  btnEqBypass.textContent    = bypassing ? 'EQ OFF' : 'EQ ON';
  btnEqBypass.classList.toggle('bypassed', bypassing);
});

btnLimBypass.addEventListener('click', async () => {
  await ensureAudio();
  const bypassing = btnLimBypass.dataset.state !== 'bypassed';
  audioEngine.masterBus.bypassLimiter(bypassing);
  btnLimBypass.dataset.state = bypassing ? 'bypassed' : '';
  btnLimBypass.textContent   = bypassing ? 'LIM OFF' : 'LIM ON';
  btnLimBypass.classList.toggle('bypassed', bypassing);
});

// ─── Test tone ────────────────────────────────────────────────────────────────
btnTestTone.addEventListener('click', async () => {
  await ensureAudio();
  testToneOn = !testToneOn;
  if (testToneOn) {
    _testOsc  = audioEngine.ctx.createOscillator();
    _testGain = audioEngine.ctx.createGain();
    _testGain.gain.value  = 0.15;
    _testOsc.type         = 'sawtooth';
    _testOsc.frequency.value = 440;
    _testOsc.connect(_testGain);
    _testGain.connect(audioEngine.masterBus.preMaster);
    _testOsc.start();
    btnTestTone.classList.add('active');
    btnTestTone.textContent = 'TONE OFF';
  } else {
    _testOsc?.stop(); _testOsc?.disconnect();  _testOsc  = null;
    _testGain?.disconnect();                   _testGain = null;
    btnTestTone.classList.remove('active');
    btnTestTone.textContent = 'TEST TONE';
  }
});

// ─── Render loop ─────────────────────────────────────────────────────────────
function startRenderLoop() {
  if (_animId) return;
  const tick = () => {
    _animId = requestAnimationFrame(tick);
    if (audioEngine.analyserEngine) {
      drawScope();
      drawSpectrum();
      drawMeters();
    }
  };
  tick();
}

// Oscilloscope with rising-edge trigger
function drawScope() {
  const w = scopeCanvas.width, h = scopeCanvas.height;
  const data = audioEngine.analyserEngine.getScopeData();

  scopeCtx2d.fillStyle = 'rgba(10,10,12,0.88)';
  scopeCtx2d.fillRect(0, 0, w, h);

  // Grid
  scopeCtx2d.strokeStyle = '#1a1a1e';
  scopeCtx2d.lineWidth = 1;
  for (let x = 0; x < w; x += w / 5) { scopeCtx2d.beginPath(); scopeCtx2d.moveTo(x, 0); scopeCtx2d.lineTo(x, h); scopeCtx2d.stroke(); }
  for (let y = 0; y < h; y += h / 4) { scopeCtx2d.beginPath(); scopeCtx2d.moveTo(0, y); scopeCtx2d.lineTo(w, y); scopeCtx2d.stroke(); }

  // Center line (brighter)
  scopeCtx2d.strokeStyle = '#252528';
  scopeCtx2d.lineWidth = 1;
  scopeCtx2d.beginPath(); scopeCtx2d.moveTo(0, h / 2); scopeCtx2d.lineTo(w, h / 2); scopeCtx2d.stroke();

  // Rising-edge trigger for stable display
  const thr = 0.02;
  let startIdx = 0;
  const maxSearch = Math.min(data.length - w, 512);
  for (let i = 1; i < maxSearch; i++) {
    if (data[i - 1] < thr && data[i] >= thr) { startIdx = i; break; }
  }

  // Waveform
  scopeCtx2d.strokeStyle = '#3aff7a';
  scopeCtx2d.lineWidth = 1.5;
  scopeCtx2d.beginPath();
  const pxPerSample = (data.length - startIdx) / w;
  for (let x = 0; x < w; x++) {
    const idx = Math.min(Math.round(startIdx + x * pxPerSample), data.length - 1);
    const y = h / 2 - data[idx] * (h / 2) * 0.87;
    x === 0 ? scopeCtx2d.moveTo(x, y) : scopeCtx2d.lineTo(x, y);
  }
  scopeCtx2d.stroke();
}

// Spectrum with log-frequency scale
function drawSpectrum() {
  const w = spectrumCanvas.width, h = spectrumCanvas.height;
  const data  = audioEngine.analyserEngine.getSpectrumData();
  const sr    = audioEngine.sampleRate;
  const fSize = audioEngine.analyserEngine.spectrumAnalyser.fftSize;
  const fMin  = 20, fMax = 22050;

  specCtx2d.fillStyle = 'rgba(10,10,12,0.88)';
  specCtx2d.fillRect(0, 0, w, h);

  // Frequency grid labels
  const gridFreqs = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  specCtx2d.strokeStyle = '#1a1a1e';
  specCtx2d.lineWidth = 1;
  specCtx2d.fillStyle = '#2a2a2e';
  specCtx2d.font = '8px Courier New';
  gridFreqs.forEach(f => {
    const x = Math.log10(f / fMin) / Math.log10(fMax / fMin) * w;
    specCtx2d.beginPath(); specCtx2d.moveTo(x, 0); specCtx2d.lineTo(x, h); specCtx2d.stroke();
    specCtx2d.fillStyle = '#333';
    specCtx2d.fillText(f >= 1000 ? (f / 1000) + 'k' : String(f), x + 2, h - 3);
    specCtx2d.fillStyle = '#1a1a1e'; // reset for next stroke
  });

  // Spectrum curve (log x-axis)
  specCtx2d.beginPath();
  for (let x = 0; x < w; x++) {
    const freq = fMin * Math.pow(fMax / fMin, x / w);
    const bin  = Math.round(freq * fSize / sr);
    const clampedBin = Math.max(0, Math.min(data.length - 1, bin));
    const db   = data[clampedBin]; // -100 to 0
    const yNorm = Math.max(0, Math.min(1, (db + 100) / 100));
    const y = h - yNorm * h * 0.93 - 1;
    x === 0 ? specCtx2d.moveTo(x, y) : specCtx2d.lineTo(x, y);
  }
  specCtx2d.strokeStyle = '#00e5ff';
  specCtx2d.lineWidth = 1.5;
  specCtx2d.stroke();

  // Fill under curve
  specCtx2d.lineTo(w, h); specCtx2d.lineTo(0, h); specCtx2d.closePath();
  specCtx2d.fillStyle = 'rgba(0,229,255,0.04)';
  specCtx2d.fill();
}

// Level, GR, and correlation meters
function drawMeters() {
  const { L, R } = audioEngine.analyserEngine.getLevelDB();
  const gr   = audioEngine.masterBus.gainReduction;
  const corr = audioEngine.analyserEngine.getCorrelation();

  const levelToNorm = db => Math.max(0, Math.min(1, (db + 60) / 60));
  const levelColor  = n => n > 0.9 ? '#ff3030' : n > 0.75 ? '#ffcc00' : '#3aff7a';

  const normL = levelToNorm(L);
  levelBarL.style.height = (normL * 100).toFixed(1) + '%';
  levelBarL.style.background = levelColor(normL);
  levelValL.textContent = isFinite(L) ? L.toFixed(1) : '-inf';

  const normR = levelToNorm(R);
  levelBarR.style.height = (normR * 100).toFixed(1) + '%';
  levelBarR.style.background = levelColor(normR);
  levelValR.textContent = isFinite(R) ? R.toFixed(1) : '-inf';

  // GR — grows downward (positive height = more GR)
  const grNorm = Math.max(0, Math.min(1, Math.abs(gr) / 20));
  grBar.style.height = (grNorm * 100).toFixed(1) + '%';
  grVal.textContent  = gr.toFixed(1);

  // Correlation needle: -1→left, 0→center, +1→right
  const corrNorm = (corr + 1) / 2;
  corrNeedle.style.left = (corrNorm * 100).toFixed(1) + '%';
  corrVal.textContent   = corr.toFixed(2);
  corrNeedle.style.background = corr < -0.1 ? '#ff3030' : corr < 0.3 ? '#ffcc00' : '#00e5ff';
}

// ─── Genesis state restore ────────────────────────────────────────────────────
const ghostStateEl = $('ghost-state');
if (ghostStateEl?.textContent.trim() !== '{}') {
  stateManager.restore(ghostStateEl.textContent);
  const s = stateManager.get('transport');
  if (s?.bpm) {
    inputBpm.value = s.bpm;
    $('bpmVal').textContent = s.bpm;
  }
}
