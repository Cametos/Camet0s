import { ROWS } from './types';
import { moves, send, status, type Game, type State } from './rules';

export type Verdict = { result: 'solved'; path: number[] } | { result: 'impossible' } | { result: 'unknown' };

const key = (s: State) => s.inLot.map((x) => (x ? 1 : 0)).join('') + s.parked.map((p) => `${p.color}:${p.left}${p.lifted ? '^' : ''}`).sort().join();

/** Какая часть машины заполнится сразу, от 0 до 1 */
export function fill(g: Game, s: State, v: number): number {
  const { color, kind } = g.level.vehicles[v];
  const taken = s.parked.reduce((n, p) => n + (p.color === color ? p.left : 0), 0);
  return Math.min(Math.max(0, s.onFigure[color] - taken), ROWS[kind]) / ROWS[kind];
}

/** Насколько ход полезен: сначала машины, которые заполнятся, затем те, что открывают путь другим */
export function rank(g: Game, s: State, v: number, opens: number[]): number {
  return fill(g, s, v) * 10 + Math.min(opens[v], 5) * 0.4 - ROWS[g.level.vehicles[v].kind] * 0.05;
}

/** Сколько оставшихся машин стоит за каждой */
export function opening(g: Game, s: State): number[] {
  const n = Array(s.inLot.length).fill(0);
  g.blockers.forEach((list, i) => { if (s.inLot[i]) for (const b of list) n[b]++; });
  return n;
}

/** Поиск в глубину от самых полезных ходов. `budget` ограничивает число позиций. */
export function solve(g: Game, from: State, budget = 4000): Verdict {
  const seen = new Set<string>();
  const stack: { s: State; path: number[] }[] = [{ s: from, path: [] }];
  while (stack.length) {
    const { s, path } = stack.pop()!;
    const now = status(g, s);
    if (now === 'won') return { result: 'solved', path };
    if (now === 'stuck') continue;
    const k = key(s);
    if (seen.has(k)) continue;
    seen.add(k);
    if (seen.size > budget) return { result: 'unknown' };
    const opens = opening(g, s);
    const next = moves(g, s).map((v) => ({ v, r: rank(g, s, v, opens) })).sort((a, b) => a.r - b.r);
    for (const { v } of next) stack.push({ s: send(g, s, v), path: [...path, v] });
  }
  return { result: 'impossible' };
}
