import { describe, expect, it } from 'vitest';
import { FIGURE, figureOf } from '../src/core/figure';
import { boxOf, collision, overlaps } from '../src/core/geometry';
import { diagonalShare } from '../src/core/generator';
import { rng } from '../src/core/random';
import { boarded, createGame, moves, send, start, status } from '../src/core/rules';
import { Sim } from '../src/core/sim';
import { solve } from '../src/core/solver';
import { ROWS, type Level, type Vehicle } from '../src/core/types';
import data from '../src/levels.json';

const levels = data as unknown as Level[];
const car = (x: number, y: number, dir: number, color: number): Vehicle => ({ x, y, dir, kind: 0, color });
const tiny = (vehicles: Vehicle[], rows: number[], capacity: number, stops = 1): Level => ({
  id: 0, lot: 'square', lotSize: 5, stops, vehicles, figure: 'circle', roads: 1, capacity, rows, solution: [], winRate: 0, minutes: 0,
});

describe('готовые уровни', () => {
  it('начинаются с короткого и растут плавно, не больше чем на 12 машин', () => {
    expect(levels.map((l) => l.id)).toEqual(levels.map((_, i) => i + 1));
    const cars = levels.map((l) => l.vehicles.length);
    expect(cars[0]).toBeLessThanOrEqual(5);
    cars.forEach((n, i) => { if (i) expect(n - cars[i - 1]).toBeLessThanOrEqual(12); });
    expect(Math.max(...cars)).toBeLessThanOrEqual(55);
  });

  it.each(levels)('уровень $id проходится по сохранённому решению', (level) => {
    const g = createGame(level);
    let s = start(g);
    for (const v of level.solution) s = send(g, s, v);
    expect(status(g, s)).toBe('won');
  });

  it.each(levels)('в уровне $id мест ровно столько, сколько людей каждого цвета', (level) => {
    const balance: Record<number, number> = {};
    for (const v of level.vehicles) balance[v.color] = (balance[v.color] ?? 0) + ROWS[v.kind];
    for (const c of level.rows) balance[c]--;
    expect(Object.values(balance).every((n) => n === 0)).toBe(true);
  });

  it.each(levels)('уровень $id: машины не пересекаются, есть диагонали, внимательный игрок обычно выигрывает', (level) => {
    const b = level.vehicles.map((v) => boxOf(v));
    expect(b.some((x, i) => b.some((y, j) => j > i && overlaps(x, y)))).toBe(false);
    expect(diagonalShare(level)).toBeGreaterThanOrEqual(0.2);
    expect(level.winRate).toBeGreaterThanOrEqual(0.5);
    expect(level.capacity).toBe(figureOf(level.figure, level.roads).capacity);
  });

  // Главное обещание: темп нажатий и скорость устройства не меняют исход.
  it.each(levels)('уровень $id: живая партия приходит к тому же итогу, что и правила', (level) => {
    const g = createGame(level), r = rng(level.id);
    for (const dt of [1 / 60, 0.1]) {
      let s = start(g);
      const sim = new Sim(g, s, figureOf(level.figure, level.roads), () => 0.5 + r() * 2);
      for (let k = 0; k < 30 && status(g, s) === 'play'; k++) {
        for (let wait = r() * 6; wait > 0 || !sim.freeStops().length; wait -= dt) {
          sim.step(dt);
          if (sim.time > 3000) throw new Error('остановка не освободилась');
        }
        const m = moves(g, s), v = m[Math.floor(r() * m.length)];
        s = send(g, s, v);
        sim.send(v, sim.freeStops()[0]);
        if (s.parked.length >= level.stops) break;
      }
      // Большой автобус может ждать свой цвет много кругов
      for (let t = 0; t < 1200 && sim.boarded < boarded(s); t += dt) sim.step(dt);
      for (let t = 0; t < 150; t += dt) sim.step(dt);
      expect(sim.boarded).toBe(boarded(s));
      const count = Array(g.colors).fill(0);
      for (const slot of sim.slots) if (slot) count[slot.color]++;
      expect(count).toEqual(s.onFigure);
      expect(sim.buses.filter((b) => b.left > 0).map((b) => [b.vehicle, b.left])).toEqual(s.parked.map((p) => [p.vehicle, p.left]));
    }
  });
});

describe('вход на фигуру', () => {
  it.each(levels)('уровень $id: место заполняет одна очередь за раз, и заход не замирает дольше круга', (level) => {
    const g = createGame(level), figure = figureOf(level.figure, level.roads);
    const sim = new Sim(g, start(g), figure, () => 0.8), lap = figure.length / FIGURE.speed;
    let worst = 0, idle = 0, last = sim.entered - 1;
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 30) {
        idle = sim.entered < level.rows.length && sim.slots.includes(null) ? idle + 1 / 30 : 0;
        for (const e of sim.step(1 / 30)) if (e.type === 'join') {
          expect([e.row, e.road]).toEqual([last + 1, g.road[e.row]]);
          last = e.row;
          idle = 0;
        }
        worst = Math.max(worst, idle);
      }
    };
    for (const v of level.solution) {
      for (let k = 0; !sim.freeStops().length; k++) { run(0.2); if (k > 9000) throw new Error('остановка не освободилась'); }
      sim.send(v, sim.freeStops()[0]);
      run(1);
    }
    expect(worst).toBeLessThan(lap + 0.1);
    // Очереди сменяют друг друга только на границе цвета и не чаще, чем через шесть рядов
    let run6 = 0;
    g.road.forEach((r, i) => { if (i && r !== g.road[i - 1]) { expect(run6).toBeGreaterThanOrEqual(6); expect(level.rows[i]).not.toBe(level.rows[i - 1]); run6 = 0; } run6++; });
  });
});

it('ускорение людей не меняет скорость машин', () => {
  // Пока машина едет, быстрые люди могут успеть пройти мимо и сделать лишний круг, поэтому сравниваем сумму по уровням
  const total = [1, 4].map((speed) => levels.slice(3, 14).reduce((sum, level) => {
    const g = createGame(level), sim = new Sim(g, start(g), figureOf(level.figure, level.roads), () => 0.6), bus = sim.send(level.solution[0], 0);
    let real = 0, arrived = 0;
    while (bus.leaveAt === Infinity && real < 300) {
      sim.step(speed / 120, 1 / 120);
      real += 1 / 120;
      if (!arrived && sim.clock >= bus.arriveAt) arrived = real;
    }
    expect(arrived).toBeCloseTo(0.6, 1);
    return sum + real;
  }, 0));
  expect(total[1]).toBeLessThan(total[0] / 2);
});

describe('правила', () => {
  it('машину запирает та, что стоит впереди по диагонали; она доезжает до неё и упирается', () => {
    const g = createGame(tiny([car(-2, -2, 1, 0), car(1, 1, 0, 1)], [], 4));
    expect(moves(g, start(g))).toEqual([1]);
    expect(() => send(g, start(g), 0)).toThrow();
    const hit = collision(g.level.vehicles, 0, g.blockers[0]);
    expect(hit.other).toBe(1);
    expect(hit.distance).toBeGreaterThan(2);
    expect(hit.distance).toBeLessThan(4);
  });

  it('полная машина уезжает, на освободившееся место входит следующий ряд', () => {
    const g = createGame(tiny([car(0, 0, 0, 0)], [0, 0, 0], 2));
    expect(start(g).entered).toBe(2);
    expect(status(g, send(g, start(g), 0))).toBe('won');
  });

  it('тупик: остановка занята, а нужный цвет не может войти', () => {
    const g = createGame(tiny([car(0, -2, 0, 0), car(0, 2, 0, 1)], [1, 1, 1, 0, 0, 0], 2));
    const s = send(g, start(g), 0);
    expect(status(g, s)).toBe('stuck');
    expect(solve(g, s).result).toBe('impossible');
    expect(solve(g, start(g))).toEqual({ result: 'solved', path: [1, 0] });
  });
});
