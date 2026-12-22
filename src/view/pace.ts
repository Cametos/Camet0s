import type { WebGLRenderer } from 'three';

/** От чёткой картинки к лёгкой */
const TIERS = [1, 0.8, 0.62];
const PROBE = 14;

/**
 * Следит за частотой кадров. Сначала несколько кадров ничего не рисует и узнаёт,
 * сколько кадров вообще даёт устройство: в режиме энергосбережения айфон отдаёт
 * только 30, и из игры это не изменить. Если же до предела не хватает скорости,
 * упрощает картинку.
 */
export class Pace {
  limit = 60;
  fps = 0;
  tier = 0;
  private probe: number[] = [];
  private frames = 0;
  private since = 0;
  private slow = 0;
  private wait = 0;
  private before = 0;
  private shown = 0;
  private step = 1 / 60;

  constructor(private renderer: WebGLRenderer, private detail: number, private resized: () => void) { this.apply(); }

  /** Вызывается при открытии уровня: короткая пауза в рисовании там не видна */
  restart() { this.probe = []; this.frames = 0; this.slow = 0; this.wait = 2; }

  get measured() { return this.probe.length === PROBE; }

  /** true, если этот кадр надо рисовать */
  tick(time: number): boolean {
    if (this.probe.length < PROBE) {
      this.probe.push(time);
      if (this.probe.length === PROBE) {
        const gaps = this.probe.slice(1).map((t, i) => t - this.probe[i]).sort((a, b) => a - b);
        this.limit = 1000 / gaps[gaps.length >> 1];
        this.since = time;
      }
      return this.probe.length === 1;
    }
    this.frames++;
    if (time - this.since >= 1000) {
      this.fps = (this.frames * 1000) / (time - this.since);
      this.limit = Math.max(this.limit, this.fps);
      this.frames = 0;
      this.since = time;
      if (!document.hidden) this.judge();
    }
    return true;
  }

  private judge() {
    if (this.wait > 0) { this.wait--; return; }
    // Достаточно 60 кадров, даже если экран умеет 120
    const goal = Math.min(60, this.limit) * 0.88;
    this.slow = this.fps < goal ? this.slow + 1 : 0;
    if (this.slow < 2) return;
    this.slow = 0;
    if (!this.before) this.before = this.fps;
    if (this.tier < TIERS.length - 1) { this.tier++; this.wait = 1; }
    else if (this.fps < this.before * 1.15) {
      // Упрощение не помогло, значит дело не в картинке: возвращаем чёткость
      this.tier = 0; this.before = 0; this.wait = Infinity;
    } else return;
    this.apply();
  }

  /** Чёткость под размер окна: не больше двух миллионов точек на компьютере */
  apply() {
    const cap = this.detail > 1 ? Math.sqrt(2e6 / (this.renderer.domElement.clientWidth * this.renderer.domElement.clientHeight)) : 2;
    this.renderer.setPixelRatio(Math.max(0.8, Math.min(devicePixelRatio * this.detail, 2, cap) * TIERS[this.tier]));
    this.resized();
  }

  /** Ровный шаг времени: дрожание таймера не превращается в рывки машин */
  smooth(dt: number): number {
    if (dt > 0.1) { this.shown = 0; return 0.1; }
    this.step += (dt - this.step) * 0.12;
    this.shown += dt;
    const out = Math.max(0, this.step + (this.shown - this.step) * 0.15);
    this.shown -= out;
    return out;
  }
}
