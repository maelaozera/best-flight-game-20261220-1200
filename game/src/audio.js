// Procedural WebAudio: a puttering engine, ring chimes, wind and a crash.
// No audio files are loaded; every sound is synthesised on the fly, and the
// context is only created after the player's first click or key press.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.windGain = null;
  }

  ensureStarted() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    this.ctx = new AudioCtor();

    // Engine: two detuned saws through a low-pass, pitch follows throttle.
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 72;
    const sub = this.ctx.createOscillator();
    sub.type = 'square';
    sub.frequency.value = 36;
    const subGain = this.ctx.createGain();
    subGain.gain.value = 0.5;
    this.engineOsc.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);
    this.engineOsc.start();
    sub.start();
    this.subOsc = sub;

    // Wind: looped filtered noise whose level follows airspeed.
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 700;
    band.Q.value = 0.6;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(band);
    band.connect(this.windGain);
    this.windGain.connect(this.ctx.destination);
    noise.start();
  }

  setFlight(throttle, speed, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const engineLevel = flying && !this.muted ? 0.028 + throttle * 0.05 : 0;
    const windLevel = flying && !this.muted ? Math.min(0.09, speed / 1400) : 0;
    this.engineGain.gain.setTargetAtTime(engineLevel, t, 0.12);
    this.windGain.gain.setTargetAtTime(windLevel, t, 0.2);
    const pitch = 58 + throttle * 74;
    this.engineOsc.frequency.setTargetAtTime(pitch, t, 0.1);
    if (this.subOsc) this.subOsc.frequency.setTargetAtTime(pitch / 2, t, 0.1);
  }

  blip(freq, seconds, type, level, slideTo) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + seconds);
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + seconds + 0.02);
  }

  ringChime(combo) {
    const base = 660 + Math.min(combo, 8) * 45;
    this.blip(base, 0.22, 'sine', 0.16);
    window.setTimeout(() => this.blip(base * 1.335, 0.3, 'sine', 0.14), 90);
    window.setTimeout(() => this.blip(base * 2, 0.42, 'triangle', 0.1), 190);
  }

  click() {
    this.blip(880, 0.07, 'triangle', 0.08);
  }

  stallWarning() {
    this.blip(1180, 0.12, 'square', 0.035);
  }

  touchdown() {
    this.blip(180, 0.25, 'sine', 0.18, 70);
    window.setTimeout(() => this.ringChime(6), 160);
  }

  crash() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.7, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const low = this.ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.setValueAtTime(900, t);
    low.frequency.exponentialRampToValueAtTime(90, t + 0.65);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.4, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    source.connect(low);
    low.connect(gain);
    gain.connect(this.ctx.destination);
    source.start(t);
    this.blip(64, 0.6, 'sine', 0.3, 30);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx && this.muted) this.setFlight(0, 0, false);
    return this.muted;
  }
}
