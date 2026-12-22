import { describe, expect, it } from 'vitest';
import { apply, canLift, harmless, opening, pulled, repaint, replay, type Position, type Step } from '../src/core/bonus';
import { figureOf } from '../src/core/figure';
import { rng } from '../src/core/random';
import { boarded, status } from '../src/core/rules';
import { Sim } from '../src/core/sim';
import { solve } from '../src/core/solver';
import { ROWS, type Level } from '../src/core/types';
import { buy, GEM_COINS, give, giftReady, newPlayer, open, Players, PRICE, takeGift, win } from '../src/player';
import data from '../src/levels.json';

const levels = data as unknown as Level[];
/** Середина партии по верному решению */
const middle = (level: Level, share = 0.4): Position => replay(level, level.solution.slice(0, Math.floor(level.solution.length * share))).at(-1)!;
const seats = ({ game, state }: Position) => {
  const n: Record<number, number> = {};
  game.level.vehicles.forEach((v, i) => { if (state.inLot[i]) n[v.color] = (n[v.color] ?? 0) + ROWS[v.kind]; });
  for (const p of state.parked) n[p.color] = (n[p.color] ?? 0) + p.left;
  state.onFigure.forEach((k, c) => { n[c] = (n[c] ?? 0) - k; });
  for (const c of game.level.rows.slice(state.entered)) n[c]--;
  return Object.values(n);
};

describe('бонусы', () => {
  it.each(levels)('уровень $id: мест и людей остаётся поровну, уровень проходится', (level) => {
    const r = rng(level.id * 7), at = middle(level);
    const locked = at.state.inLot.findIndex((x, i) => x && at.game.blockers[i].some((b) => at.state.inLot[b]));
    const colors = repaint(at, r), steps: Step[] = [{ bonus: 'stop' }, { bonus: 'sort' }];
    if (locked >= 0) steps.push({ bonus: 'gull', car: locked });
    if (colors) steps.push({ bonus: 'paint', colors });
    for (const step of steps) {
      const next = apply(at, step);
      expect(seats(next).every((n) => n === 0), JSON.stringify(step)).toBe(true);
      if (harmless(next)) expect(solve(next.game, next.state, 6000).result, JSON.stringify(step)).toBe('solved');
    }
    if (level.id > 3) expect(colors).not.toBeNull();
  });

  it('«По местам» заполняет все стоящие машины, а живая партия потом сходится с правилами', () => {
    for (const level of levels.slice(3)) {
      // Отправляем машины, которым не хватит людей, пока остановки не заполнятся
      let at = opening(level);
      const sim = new Sim(at.game, at.state, figureOf(level.figure, level.roads), () => 0.8);
      const wait = (done: () => boolean) => { for (let k = 0; !done(); k++) { if (k > 60000) throw new Error('не дождались'); sim.step(1 / 30); } };
      for (let i = 0; i < level.vehicles.length && at.state.parked.length < 3; i++) {
        if (!at.state.inLot[i] || at.game.blockers[i].some((b) => at.state.inLot[b])) continue;
        wait(() => sim.freeStops().length > 0);
        at = apply(at, i);
        sim.send(i, sim.freeStops()[0]);
      }
      const taken = pulled(at);
      if (!taken.length) continue;
      wait(() => sim.boarded === boarded(at.state) && sim.next.every((n) => n >= at.state.entered) && sim.buses.every((b) => b.arriveAt <= sim.clock));
      at = apply(at, { bonus: 'sort' });
      expect(at.state.parked).toEqual([]);
      for (const b of sim.buses) if (b.left) { b.left = 0; b.fullAt = sim.time + 1; }
      sim.requeue(at.game, at.state);
      const plan = solve(at.game, at.state, 6000);
      if (plan.result !== 'solved') continue;
      for (const v of plan.path) {
        wait(() => sim.freeStops().length > 0);
        at = apply(at, v);
        sim.send(v, sim.freeStops()[0]);
      }
      wait(() => sim.empty);
      expect(status(at.game, at.state)).toBe('won');
      expect(sim.boarded).toBe(level.rows.length);
    }
  });

  it('чайка не занимает остановку и берёт одну машину за раз', () => {
    const at = opening(levels[9]), locked = at.state.inLot.findIndex((_, i) => at.game.blockers[i].length > 0 && !at.state.onFigure[at.game.level.vehicles[i].color]);
    const car = locked >= 0 ? locked : 0, next = apply(at, { bonus: 'gull', car });
    if (next.state.parked.length) expect(canLift(next, next.state.inLot.indexOf(true))).toBe(false);
    expect(next.state.inLot[car]).toBe(false);
  });

  it('вторую остановку открыть нельзя', () => {
    const at = apply(opening(levels[5]), { bonus: 'stop' });
    expect(() => apply(at, { bonus: 'stop' })).toThrow();
  });
});

describe('монеты и подарки', () => {
  it('10 монет за новый уровень, 2 за повтор, алмаз за каждый пятый', () => {
    const p = newPlayer('Аня');
    expect(win(p, 1)).toEqual({ coins: 10, gems: 0 });
    win(p, 1); win(p, 5);
    expect([p.coins, p.gems, p.done]).toEqual([22, 1, [1, 5]]);
  });

  it('бонус дарится один раз, когда игрок до него дошёл', () => {
    const p = newPlayer('Аня');
    expect(open(p)).toEqual([]);
    p.level = 4;
    expect(open(p)).toEqual(['hint', 'stop', 'gull']);
    expect(open(p)).toEqual([]);
    expect(p.bag).toEqual({ hint: 1, stop: 1, gull: 1, sort: 0, paint: 0 });
  });

  it('подарок один раз в день, пропуск ничего не сбрасывает', () => {
    const p = newPlayer('Аня');
    expect(takeGift(p, '2026-12-22')).toEqual({ coins: 10 });
    expect(takeGift(p, '2026-12-22')).toBeNull();
    expect(giftReady(p, '2026-12-25')).toBe(true);
    takeGift(p, '2026-12-25');
    expect([p.gifts, p.coins, p.bag.hint]).toEqual([2, 10, 1]);
  });

  it('без денег ничего не купить', () => {
    const p = newPlayer('Аня');
    expect([buy(p, 'gull'), buy(p, 'coins'), buy(p, 'kit')]).toEqual([false, false, false]);
    give(p, { coins: PRICE.gull, gems: 1 });
    expect(buy(p, 'gull')).toBe(true);
    expect(buy(p, 'coins')).toBe(true);
    expect([p.coins, p.gems, p.bag.gull]).toEqual([GEM_COINS, 0, 1]);
  });

  it('у каждого имени свои монеты; первый игрок забирает прежний прогресс', () => {
    const box = new Map([['bus-game-3', JSON.stringify({ level: 3, done: [1, 2], taps: [], sound: false })]]);
    const store = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
    const a = new Players(store);
    expect(a.current).toBeNull();
    expect(a.sound).toBe(false);
    expect(a.enter('Аня').coins).toBe(20);
    expect(a.enter('__proto__').coins).toBe(0);
    const again = new Players(store);
    expect(again.current?.name).toBe('__proto__');
    expect(again.enter('Аня')).toMatchObject({ level: 3, coins: 20 });
  });
});
