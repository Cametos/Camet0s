import { blockersOf } from './geometry';
import { SEATS, type Level } from './types';

/**
 * Правила игры. Исход хода считается сразу и целиком: анимация только показывает
 * готовый результат, поэтому он не зависит от скорости устройства.
 */
export interface Parked { vehicle: number; color: number; left: number }

export interface State {
  inLot: boolean[];
  stops: (Parked | null)[];
  /** Сколько людей каждого цвета сейчас на фигуре: [дорога][цвет] */
  onRoad: number[][];
  /** Сколько людей уже вошло на каждую дорогу */
  entered: number[];
}

export type GameEvent =
  | { type: 'park'; vehicle: number; stop: number }
  | { type: 'board'; vehicle: number; road: number; color: number }
  | { type: 'enter'; road: number; person: number }
  | { type: 'leave'; vehicle: number; stop: number };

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
  const { roads, vehicles, stops } = g.level;
  return {
    inLot: vehicles.map(() => true),
    stops: Array(stops).fill(null),
    onRoad: roads.map((r) => {
      const count = Array(g.colors).fill(0);
      for (const c of r.people.slice(0, r.capacity)) count[c]++;
      return count;
    }),
    entered: roads.map((r) => Math.min(r.capacity, r.people.length)),
  };
}

export const activeBlockers = (g: Game, s: State, v: number) => g.blockers[v].filter((b) => s.inLot[b]);

export const freeStop = (s: State) => s.stops.indexOf(null);

export function moves(g: Game, s: State): number[] {
  if (freeStop(s) < 0) return [];
  return s.inLot.flatMap((here, i) => (here && !g.blockers[i].some((b) => s.inLot[b]) ? [i] : []));
}

export const status = (g: Game, s: State): Status =>
  s.inLot.every((x) => !x) && s.stops.every((p) => !p) ? 'won' : moves(g, s).length ? 'play' : 'stuck';

const copy = (s: State): State => ({
  inLot: s.inLot.slice(),
  stops: s.stops.map((p) => p && { ...p }),
  onRoad: s.onRoad.map((r) => r.slice()),
  entered: s.entered.slice(),
});

/** Отправить машину на остановку. Ход должен быть допустимым, `stop` должен быть свободен. */
export function send(g: Game, prev: State, vehicle: number, stop = freeStop(prev), events?: GameEvent[]): State {
  if (!prev.inLot[vehicle] || activeBlockers(g, prev, vehicle).length || stop < 0 || prev.stops[stop]) {
    throw new Error(`недопустимый ход: машина ${vehicle}, остановка ${stop}`);
  }
  const s = copy(prev);
  const v = g.level.vehicles[vehicle];
  s.inLot[vehicle] = false;
  s.stops[stop] = { vehicle, color: v.color, left: SEATS[v.kind] };
  events?.push({ type: 'park', vehicle, stop });

  for (let changed = true; changed; ) {
    changed = false;
    // Порядок посадки определяется порядком отправки, а не номером остановки.
    const parked = s.stops.flatMap((p, i) => (p ? [{ p, i }] : []));
    parked.sort((a, b) => (a.p.vehicle === vehicle ? 1 : 0) - (b.p.vehicle === vehicle ? 1 : 0));
    for (const { p, i } of parked) {
      for (let r = 0; r < s.onRoad.length && p.left > 0; r++) {
        if (!s.onRoad[r][p.color]) continue;
        s.onRoad[r][p.color]--;
        p.left--;
        changed = true;
        events?.push({ type: 'board', vehicle: p.vehicle, road: r, color: p.color });
        const { people } = g.level.roads[r];
        if (s.entered[r] < people.length) {
          s.onRoad[r][people[s.entered[r]]]++;
          events?.push({ type: 'enter', road: r, person: s.entered[r] });
          s.entered[r]++;
        }
      }
      if (p.left === 0) {
        s.stops[i] = null;
        events?.push({ type: 'leave', vehicle: p.vehicle, stop: i });
      }
    }
  }
  return s;
}
