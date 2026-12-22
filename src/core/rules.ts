import { blockersOf } from './geometry';
import { ROWS, type Level } from './types';

/**
 * Правила в чистом виде: чем закончится ход, когда все, кто может, сядут в машины.
 * По ним решатель проверяет уровни. Живая сцена (sim.ts) приходит к тому же итогу,
 * в каком бы темпе ни нажимал игрок: на место севших входят ближайшие по номеру ряды, а из двух
 * машин одного цвета первой заполняется та, которую отправили раньше.
 */
export interface Parked { vehicle: number; color: number; left: number }

export interface State {
  inLot: boolean[];
  /** Машины на остановках в порядке отправки */
  parked: Parked[];
  /** Сколько рядов каждого цвета сейчас на фигуре */
  onFigure: number[];
  /** Сколько рядов уже вошло на фигуру */
  entered: number;
}

export interface Game {
  level: Level;
  blockers: number[][];
  colors: number;
}

export type Status = 'play' | 'won' | 'stuck';

export function createGame(level: Level): Game {
  return {
    level,
    blockers: blockersOf(level.vehicles),
    colors: Math.max(...level.vehicles.map((v) => v.color)) + 1,
  };
}

export function start(g: Game): State {
  const { rows, vehicles, capacity } = g.level;
  const onFigure = Array(g.colors).fill(0);
  for (const c of rows.slice(0, capacity)) onFigure[c]++;
  return { inLot: vehicles.map(() => true), parked: [], onFigure, entered: Math.min(capacity, rows.length) };
}

export const activeBlockers = (g: Game, s: State, v: number) => g.blockers[v].filter((b) => s.inLot[b]);

export const canLeave = (g: Game, s: State, v: number) => s.inLot[v] && !g.blockers[v].some((b) => s.inLot[b]);

export function moves(g: Game, s: State): number[] {
  if (s.parked.length >= g.level.stops) return [];
  return s.inLot.flatMap((_, i) => (canLeave(g, s, i) ? [i] : []));
}

export const status = (g: Game, s: State): Status =>
  !s.parked.length && s.inLot.every((x) => !x) ? 'won' : moves(g, s).length ? 'play' : 'stuck';

/** Сколько рядов уже село в машины */
export const boarded = (s: State) => s.entered - s.onFigure.reduce((a, b) => a + b, 0);

/** Отправить машину на остановку и рассадить всех, кого можно */
export function send(g: Game, prev: State, vehicle: number): State {
  if (!canLeave(g, prev, vehicle) || prev.parked.length >= g.level.stops) throw new Error(`недопустимый ход: машина ${vehicle}`);
  const { vehicles, rows } = g.level;
  const s: State = {
    inLot: prev.inLot.slice(), parked: prev.parked.map((p) => ({ ...p })), onFigure: prev.onFigure.slice(), entered: prev.entered,
  };
  s.inLot[vehicle] = false;
  s.parked.push({ vehicle, color: vehicles[vehicle].color, left: ROWS[vehicles[vehicle].kind] });
  // Каждый раз поиск идёт с начала: из машин одного цвета первой заполняется отправленная раньше
  for (let p; (p = s.parked.find((q) => q.left > 0 && s.onFigure[q.color] > 0)); ) {
    const n = Math.min(p.left, s.onFigure[p.color]);
    s.onFigure[p.color] -= n;
    p.left -= n;
    for (let i = 0; i < n && s.entered < rows.length; i++) s.onFigure[rows[s.entered++]]++;
  }
  s.parked = s.parked.filter((q) => q.left > 0);
  return s;
}
