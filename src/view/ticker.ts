/**
 * Вызывает `frame` на каждый кадр экрана.
 * Safari внутри чужого окна (например, в приложении) может придерживать requestAnimationFrame
 * до 30 вызовов, хотя сама страница рисуется чаще. Наблюдатель за размером срабатывает на каждую
 * отрисовку страницы, поэтому невидимый элемент меняет ширину и отмечает настоящие кадры.
 */
export class Ticker {
  private last = -Infinity;
  private started = false;

  constructor(private frame: (time: number) => void) {
    const loop = () => { requestAnimationFrame(loop); this.tick(); };
    requestAnimationFrame(loop);
  }

  private tick() {
    const now = performance.now();
    // Оба источника могут сработать в одном кадре
    if (now - this.last < 6) return;
    this.last = now;
    this.frame(now);
  }

  /** Включить второй источник кадров. Если экран и правда даёт только 30, ничего не изменится. */
  boost(): boolean {
    if (this.started || typeof ResizeObserver === 'undefined') return false;
    this.started = true;
    const probe = document.createElement('i'), { port1, port2 } = new MessageChannel();
    probe.style.cssText = 'position:fixed;left:0;top:0;height:1px;width:1px;visibility:hidden;pointer-events:none;contain:strict';
    document.body.append(probe);
    let wide = false;
    // Размер меняется уже после обработки кадра, чтобы сработать в следующем
    port1.onmessage = () => { wide = !wide; probe.style.width = wide ? '2px' : '1px'; };
    new ResizeObserver(() => { port2.postMessage(0); this.tick(); }).observe(probe);
    return true;
  }
}
