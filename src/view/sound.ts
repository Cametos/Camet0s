export type SoundName = 'start' | 'stop' | 'pop' | 'full' | 'bump' | 'busy' | 'win';

/** Все звуки собираются на лету, поэтому в игре нет ни одной записи */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: AudioNode;
  private noise!: AudioBuffer;
  private nextPop = 0;
  /** Звук, который попросили, пока браузер ещё включал аудио */
  private pending: [SoundName, number, number] | null = null;
  constructor(public on: boolean) {}

  /** Браузер разрешает звук только после касания, поэтому вызывается из обработчика нажатия */
  unlock() {
    if (!this.on) return;
    if (!this.ctx) {
      // Без этого айфон глушит звук игры вместе со звонком
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      try { if (session) session.type = 'playback'; } catch { /* старый Safari */ }
      try { this.ctx = new AudioContext(); } catch { return; }
      const { ctx } = this, master = ctx.createGain(), soft = ctx.createDynamicsCompressor();
      master.gain.value = 0.75;
      master.connect(soft).connect(ctx.destination);
      this.out = master;
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'running') return;
    // Safari просыпается, только если прямо в касании что-то проиграть
    const wake = this.ctx.createBufferSource();
    wake.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
    wake.connect(this.ctx.destination);
    wake.start();
    void this.ctx.resume().then(() => {
      const p = this.pending;
      this.pending = null;
      if (p && performance.now() - p[2] < 400) this.play(p[0], p[1]);
    });
  }

  /** Что сейчас со звуком, словами для меню */
  get state() {
    if (!this.on) return 'выключен кнопкой';
    return !this.ctx ? 'включится после первого нажатия' : this.ctx.state === 'running' ? 'работает' : 'заблокирован браузером';
  }

  pause(hidden: boolean) {
    if (this.ctx) void (hidden ? this.ctx.suspend() : this.on && this.ctx.resume());
  }

  /** `value` от 0 до 1: заполненность для хлопка, размер машины для мотора */
  play(name: SoundName, value = 0) {
    if (!this.on || !this.ctx) return;
    if (this.ctx.state !== 'running') { this.pending = [name, value, performance.now()]; return; }
    const t = this.ctx.currentTime;
    if (name === 'pop') {
      // Хлопки идут ровной дробью, а не слипаются
      const at = Math.max(t, this.nextPop);
      if (at > t + 0.3) return;
      this.nextPop = at + 0.055;
      const f = 560 + value * 260;
      this.tone(at, 'sine', f, f * 1.65, 0.075, 0.3, 0.004);
      this.hiss(at, 2600, 0.014, 0.07);
    } else if (name === 'start') {
      // Не ниже 110 Гц: иначе динамик телефона мотор не воспроизведёт
      const f = 165 - value * 50;
      this.tone(t, 'sawtooth', f, f * 2.1, 0.34, 0.4, 0.05, 900);
      this.tone(t + 0.24, 'sawtooth', f * 1.6, f * 2.3, 0.46, 0.26, 0.08, 800);
      this.hiss(t, 700, 0.35, 0.12);
    } else if (name === 'stop') {
      this.tone(t, 'sine', 270, 130, 0.2, 0.36, 0.006);
      this.hiss(t + 0.05, 3200, 0.32, 0.16);
    } else if (name === 'full') {
      [784, 1047, 1319].forEach((f, i) => this.tone(t + i * 0.075, 'triangle', f, f, 0.34, 0.22, 0.006));
    } else if (name === 'bump') {
      this.tone(t, 'sine', 290, 85, 0.28, 0.75, 0.004);
      this.hiss(t, 900, 0.14, 0.5);
    } else if (name === 'busy') {
      [330, 262].forEach((f, i) => this.tone(t + i * 0.13, 'triangle', f, f, 0.2, 0.26, 0.01));
    } else {
      [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(t + i * 0.11, 'triangle', f, f, i === 4 ? 0.7 : 0.3, 0.17, 0.006));
    }
  }

  private envelope(at: number, length: number, gain: number, attack: number) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    g.connect(this.out);
    return g;
  }

  private tone(at: number, type: OscillatorType, from: number, to: number, length: number, gain: number, attack: number, lowpass = 0) {
    const o = this.ctx!.createOscillator(), g = this.envelope(at, length, gain, attack);
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + length);
    if (lowpass) {
      const f = this.ctx!.createBiquadFilter();
      f.frequency.value = lowpass;
      o.connect(f).connect(g);
    } else o.connect(g);
    o.start(at);
    o.stop(at + length + 0.02);
  }

  private hiss(at: number, frequency: number, length: number, gain: number) {
    const s = this.ctx!.createBufferSource(), f = this.ctx!.createBiquadFilter();
    s.buffer = this.noise;
    f.type = 'bandpass';
    f.frequency.value = frequency;
    s.connect(f).connect(this.envelope(at, length, gain, 0.004));
    s.start(at);
    s.stop(at + length + 0.02);
  }
}
