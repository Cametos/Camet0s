import type { DirectionalLight, WebGLRenderer } from 'three';

/** От чёткой картинки к лёгкой */
const TIERS = [{ ratio: 2, shadow: 2048 }, { ratio: 1.5, shadow: 1024 }, { ratio: 1.15, shadow: 1024 }, { ratio: 1, shadow: 0 }];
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

  constructor(private renderer: WebGLRenderer, private sun: DirectionalLight, private resized: () => void) { this.apply(); }

  /** Вызывается при открытии уровня: короткая пауза в рисовании там не видна */
  restart() { this.probe = []; this.frames = 0; this.slow = 0; this.wait = 2; }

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
      // Упрощение не помогло, значит предел задаёт устройство: возвращаем чёткость
      this.limit = this.fps; this.tier = 0; this.before = 0;
    } else return;
    this.apply();
  }

  private apply() {
    const { ratio, shadow } = TIERS[this.tier];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, ratio));
    this.sun.castShadow = shadow > 0;
    if (shadow && this.sun.shadow.mapSize.x !== shadow) {
      this.sun.shadow.mapSize.set(shadow, shadow);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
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
