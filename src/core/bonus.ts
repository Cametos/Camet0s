import { createGame, moves, park, send, start, type Game, type State } from './rules';
import { fill, solve } from './solver';
import type { Level } from './types';

/**
 * Бонусы: hint показывает верный ход, stop открывает ещё одну остановку, gull переносит любую машину
 * на особое место, sort рассаживает людей из очереди по стоящим машинам, paint меняет цвета машин.
 */
export type BonusId = 'hint' | 'stop' | 'gull' | 'sort' | 'paint';
export const BONUSES: BonusId[] = ['hint', 'stop', 'gull', 'sort', 'paint'];

/** Ход партии: номер машины или применённый бонус. Из ходов восстанавливается любая позиция. */
export type Step = number | { bonus: 'stop' } | { bonus: 'gull'; car: number } | { bonus: 'sort' } | { bonus: 'paint'; colors: number[] };
export interface Position { game: Game; state: State }

export const opening = (level: Level): Position => { const game = createGame(level); return { game, state: start(game) }; };

/** Какие ряды из очереди сядут в стоящие машины */
export function pulled({ game, state }: Position): { row: number; vehicle: number }[] {
  const used = new Set<number>(), { rows } = game.level;
  return state.parked.flatMap(({ vehicle, color, left }) => {
    const out: { row: number; vehicle: number }[] = [];
    for (let i = state.entered; i < rows.length && out.length < left; i++) {
      if (rows[i] === color && !used.has(i)) { used.add(i); out.push({ row: i, vehicle }); }
    }
    return out;
  });
}

export const canLift = ({ state }: Position, car: number) => state.inLot[car] && !state.parked.some((p) => p.lifted);

export function apply(at: Position, step: Step): Position {
  const { game, state } = at, { level } = game;
  if (typeof step === 'number') return { game, state: send(game, state, step) };
  if (step.bonus === 'stop') {
    if (state.extra) throw new Error('дополнительная остановка уже открыта');
    return { game, state: { ...state, extra: 1 } };
  }
  if (step.bonus === 'gull') {
    if (!canLift(at, step.car)) throw new Error(`чайка не может взять машину ${step.car}`);
    return { game, state: park(game, state, step.car, true) };
  }
  if (step.bonus === 'sort') {
    // Севшие ряды становятся в начало оставшейся очереди и сразу считаются прошедшими
    const taken = pulled(at), gone = new Set(taken.map((t) => t.row));
    const reorder = (list: number[]) => [
      ...list.slice(0, state.entered), ...taken.map((t) => list[t.row]),
      ...list.filter((_, i) => i >= state.entered && !gone.has(i)),
    ];
    return { game: { ...game, road: reorder(game.road), level: { ...level, rows: reorder(level.rows) } }, state: { ...state, parked: [], entered: state.entered + taken.length } };
  }
  const vehicles = level.vehicles.map((v, i) => ({ ...v, color: step.colors[i] }));
  return { game: { ...game, level: { ...level, vehicles } }, state };
}

/** Все позиции партии, от начала до последнего хода */
export function replay(level: Level, steps: Step[]): Position[] {
  const line = [opening(level)];
  for (const step of steps) line.push(apply(line[line.length - 1], step));
  return line;
}

/**
 * Новые цвета машин на парковке. Цветами меняются только машины одного размера, поэтому мест каждого
 * цвета остаётся столько же. Берётся расклад, где больше машин готовы уехать полными, и только проходимый.
 */
export function repaint(at: Position, random: () => number): number[] | null {
  const { game, state } = at, { vehicles } = game.level, base = vehicles.map((v) => v.color);
  const groups = [0, 1, 2, 3, 4].map((kind) => vehicles.flatMap((v, i) => (v.kind === kind && state.inLot[i] ? [i] : [])));
  const options = Array.from({ length: 60 }, () => {
    const colors = base.slice();
    for (const group of groups) for (let i = group.length - 1; i > 0; i--) {
      const a = group[i], b = group[Math.floor(random() * (i + 1))];
      [colors[a], colors[b]] = [colors[b], colors[a]];
    }
    const next = apply(at, { bonus: 'paint', colors }), changed = colors.filter((c, i) => c !== base[i]).length;
    const ready = moves(next.game, next.state).reduce((n, v) => n + fill(next.game, next.state, v), 0);
    return { colors, next, changed, value: ready + changed * 0.02 };
  }).filter((o) => o.changed).sort((a, b) => b.value - a.value);
  return options.slice(0, 12).find(({ next }) => solve(next.game, next.state, 600).result === 'solved')?.colors ?? null;
}

/** Бонус не должен запирать уровень: после него выигрыш остаётся возможным */
export const harmless = (at: Position) => solve(at.game, at.state, 1500).result !== 'impossible';

