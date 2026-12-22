import { describe, expect, it } from 'vitest';
import { boxOf, overlaps } from '../src/core/geometry';
import { createGame, moves, send, start, status, type GameEvent } from '../src/core/rules';
import { solve } from '../src/core/solver';
import { SEATS, type Level, type Vehicle } from '../src/core/types';
import data from '../src/levels.json';

const levels = data as unknown as Level[];

const tiny = (vehicles: Vehicle[], people: number[], capacity = 16, stops = 1): Level => ({
  id: 0, lot: 'square', lotSize: 5, stops, vehicles, roads: [{ shape: 'circle', capacity, people }], solution: [], winRate: 0,
});
const car = (x: number, y: number, dir: number, color: number): Vehicle => ({ x, y, dir, kind: 0, color });

describe('готовые уровни', () => {
  it('их десять, номера идут подряд', () => expect(levels.map((l) => l.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));

  it.each(levels)('уровень $id проходится по сохранённому решению', (level) => {
    const g = createGame(level);
    let s = start(g);
    for (const v of level.solution) s = send(g, s, v);
    expect(status(g, s)).toBe('won');
    expect(new Set(level.solution).size).toBe(level.vehicles.length);
  });

  it.each(levels)('в уровне $id мест ровно столько, сколько людей каждого цвета', (level) => {
    const balance: Record<number, number> = {};
    for (const v of level.vehicles) balance[v.color] = (balance[v.color] ?? 0) + SEATS[v.kind];
    for (const c of level.roads.flatMap((r) => r.people)) balance[c]--;
    expect(Object.values(balance).every((n) => n === 0)).toBe(true);
  });

  it.each(levels)('в уровне $id машины не стоят друг на друге', (level) => {
    const b = level.vehicles.map((v) => boxOf(v));
    expect(b.some((x, i) => b.some((y, j) => j > i && overlaps(x, y)))).toBe(false);
  });
});

describe('правила', () => {
  it('машину запирает та, что стоит впереди, в том числе по диагонали', () => {
    const g = createGame(tiny([car(-2, -2, 1, 0), car(1, 1, 0, 1)], []));
    expect(moves(g, start(g))).toEqual([1]);
    expect(() => send(g, start(g), 0)).toThrow();
  });

  it('полная машина уезжает и освобождает остановку, на дорогу входит очередь', () => {
    const g = createGame(tiny([car(0, 0, 0, 0)], [0, 0, 0, 0], 2));
    const events: GameEvent[] = [];
    const s = send(g, start(g), 0, 0, events);
    expect(status(g, s)).toBe('won');
    expect(events.map((e) => e.type)).toEqual(['park', 'board', 'enter', 'board', 'enter', 'board', 'board', 'leave']);
  });

  it('тупик: остановка занята, а нужный цвет не может войти', () => {
    const g = createGame(tiny([car(0, -2, 0, 0), car(0, 2, 0, 1)], [1, 1, 1, 1, 0, 0, 0, 0], 2));
    const s = send(g, start(g), 0);
    expect(status(g, s)).toBe('stuck');
    expect(solve(g, s).result).toBe('impossible');
    expect(solve(g, start(g))).toEqual({ result: 'solved', path: [1, 0] });
  });
});
