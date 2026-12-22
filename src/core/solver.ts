import { SEATS } from './types';
import { moves, send, status, type Game, type State } from './rules';

export type Verdict = { result: 'solved'; path: number[] } | { result: 'impossible' } | { result: 'unknown' };

const key = (s: State) =>
  s.inLot.map((x) => (x ? 1 : 0)).join('') + '|' +
  s.stops.map((p) => (p ? `${p.vehicle}:${p.left}` : '')).sort().join() + '|' + s.onRoad.join(';');

/** Сколько мест в машине заполнится сразу, от 0 до 1 */
export function fill(g: Game, s: State, v: number): number {
  const { color, kind } = g.level.vehicles[v];
  const seen = s.onRoad.reduce((n, r) => n + r[color], 0);
  return Math.min(seen, SEATS[kind]) / SEATS[kind];
}

/** Поиск в глубину: сначала машины, которые заполнятся сразу. `budget` ограничивает число позиций. */
export function solve(g: Game, from: State, budget = 20000): Verdict {
  const seen = new Set<string>();
  const stack: { s: State; path: number[] }[] = [{ s: from, path: [] }];
  while (stack.length) {
    const { s, path } = stack.pop()!;
    if (status(g, s) === 'won') return { result: 'solved', path };
    const k = key(s);
    if (seen.has(k)) continue;
    seen.add(k);
    if (seen.size > budget) return { result: 'unknown' };
    const next = moves(g, s).map((v) => ({ v, f: fill(g, s, v) })).sort((a, b) => a.f - b.f);
    for (const { v } of next) stack.push({ s: send(g, s, v), path: [...path, v] });
  }
  return { result: 'impossible' };
}
