import { AnalyserEngine } from './AnalyserEngine.js';
import { MasterBus }      from './MasterBus.js';

class AudioEngine {
  constructor() {
    this.ctx             = null;
    this.state           = 'suspended';
    this.masterBus       = null;
    this.analyserEngine  = null;
  }

  async init() {
    if (this.state === 'running') return this;

    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (this.ctx.state === 'suspended') await this.ctx.resume();

    // Measurement FIRST — so we can see every node from the start
    this.analyserEngine = new AnalyserEngine(this.ctx);

    // Master bus
    this.masterBus = new MasterBus(this.ctx, this.analyserEngine);

    this.state = 'running';
    console.log(`[AudioEngine] SR:${this.ctx.sampleRate} state:${this.ctx.state}`);
    return this;
  }

  get sampleRate()   { return this.ctx?.sampleRate ?? 0; }
  get currentTime()  { return this.ctx?.currentTime ?? 0; }
  get destination()  { return this.ctx?.destination ?? null; }

  suspend() { return this.ctx?.suspend(); }
  resume()  { return this.ctx?.resume();  }
}

export const audioEngine = new AudioEngine();
