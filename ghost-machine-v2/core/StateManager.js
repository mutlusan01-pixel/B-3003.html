// Immutable-style state store with undo/redo and path-based subscriptions.
class StateManager {
  constructor() {
    this._state      = this._defaults();
    this._history    = [];
    this._maxHistory = 50;
    this._subs       = new Map(); // path → [callbacks]
  }

  _defaults() {
    return {
      transport: { bpm: 120, playing: false, step: 0 },
      master: {
        gain: 0.8,
        eq:      { low: 5, mid: 0, high: 12, lowFreq: 280, midFreq: 1200, highFreq: 3500, enabled: true },
        limiter: { threshold: -1, enabled: true },
      },
      channels:      {},
      patterns:      [],
      activePattern: 0,
    };
  }

  get(path) {
    return path.split('.').reduce((o, k) => o?.[k], this._state);
  }

  set(path, value) {
    this._history.push(JSON.parse(JSON.stringify(this._state)));
    if (this._history.length > this._maxHistory) this._history.shift();
    const keys = path.split('.');
    let obj = this._state;
    for (let i = 0; i < keys.length - 1; i++) obj = obj[keys[i]];
    obj[keys[keys.length - 1]] = value;
    this._notify(path, value);
  }

  undo() {
    if (!this._history.length) return;
    this._state = this._history.pop();
    this._notify('*', this._state);
  }

  // Returns unsubscribe fn
  subscribe(path, cb) {
    if (!this._subs.has(path)) this._subs.set(path, []);
    this._subs.get(path).push(cb);
    return () => {
      const arr = this._subs.get(path);
      const i = arr.indexOf(cb);
      if (i !== -1) arr.splice(i, 1);
    };
  }

  _notify(path, value) {
    (this._subs.get(path) ?? []).forEach(cb => cb(value));
    (this._subs.get('*')  ?? []).forEach(cb => cb(this._state));
  }

  serialize()    { return JSON.stringify(this._state, null, 2); }
  restore(json)  {
    try   { this._state = JSON.parse(json); this._notify('*', this._state); }
    catch { console.error('[StateManager] restore failed'); }
  }
}

export const stateManager = new StateManager();
