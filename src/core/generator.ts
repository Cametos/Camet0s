import { blocks, boxOf, overlaps } from './geometry';
import { createGame, moves, send, start, status } from './rules';
import { int, shuffle, type Rng } from './random';
import { area, inside, outline } from './shapes';
import { fill, solve } from './solver';
import { LENGTH, SEATS, type Kind, type Level, type ShapeName, type Vehicle } from './types';

export interface Recipe {
  vehicles: number;
  colors: number;
  diagonals: boolean;
  lot: ShapeName;
  roads: { shape: ShapeName; capacity: number }[];
  stops: number;
  /** Люди идут группами одного цвета до этого размера: чем меньше, тем труднее */
  group: number;
  /** Желаемая доля побед осторожного игрока */
  target: number;
}

const MEAN_LENGTH = (LENGTH[0] + LENGTH[1] + LENGTH[2]) / 3;

function fillLot(r: Rng, recipe: Recipe, density: number): { vehicles: Vehicle[]; size: number } | null {
  const shape = outline(recipe.lot);
  const size = Math.sqrt((recipe.vehicles * MEAN_LENGTH) / density / area(shape));
  const vehicles: Vehicle[] = [];
  for (let tries = 0; vehicles.length < recipe.vehicles; tries++) {
    if (tries > 12000) return null;
    const v: Vehicle = {
      x: (r() * 2 - 1) * size, y: (r() * 2 - 1) * size,
      dir: recipe.diagonals ? int(r, 8) : int(r, 4) * 2, kind: int(r, 3) as Kind, color: 0,
    };
    const b = boxOf(v, 0.06), c = Math.cos(b.angle), s = Math.sin(b.angle);
    const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 1], [0, -1]].map(([i, j]) => ({
      x: (v.x + i * b.hl * c - j * b.hw * s) / size, y: (v.y + i * b.hl * s + j * b.hw * c) / size,
    }));
    if (!corners.every((p) => inside(p, shape))) continue;
    if (vehicles.some((o) => overlaps(b, boxOf(o, 0.06)))) continue;
    // Новая машина всегда может выехать первой, поэтому взаимных блокировок по кругу не бывает.
    if (vehicles.some((o) => blocks(v, o))) continue;
    vehicles.push(v);
  }
  return { vehicles, size };
}

function invitePeople(r: Rng, recipe: Recipe, vehicles: Vehicle[]): number[][] {
  const groups: number[][] = [];
  for (const v of vehicles) {
    for (let left = SEATS[v.kind]; left > 0; ) {
      const n = Math.min(left, 1 + int(r, recipe.group));
      groups.push(Array(n).fill(v.color));
      left -= n;
    }
  }
  const roads: number[][] = recipe.roads.map(() => []);
  for (const g of shuffle(r, groups)) roads.reduce((a, b) => (b.length < a.length ? b : a)).push(...g);
  return roads;
}

/** Доля побед игрока, который берёт самую полезную машину, но в каждом десятом ходе ошибается */
export function winRate(level: Level, r: Rng, games = 60): number {
  const g = createGame(level);
  let wins = 0;
  for (let i = 0; i < games; i++) {
    let s = start(g);
    while (status(g, s) === 'play') {
      const m = moves(g, s);
      const score = (v: number) => fill(g, s, v) * 100 + SEATS[level.vehicles[v].kind];
      s = send(g, s, r() < 0.1 ? m[int(r, m.length)] : m.reduce((a, b) => (score(b) > score(a) ? b : a)));
    }
    if (status(g, s) === 'won') wins++;
  }
  return wins / games;
}

/** Один вариант уровня. null, если машины не поместились или решение не найдено. */
export function tryLevel(r: Rng, id: number, recipe: Recipe, density: number): Level | null {
  const lot = fillLot(r, recipe, density);
  if (!lot) return null;
  const palette = shuffle(r, lot.vehicles.map((_, i) => i % recipe.colors));
  lot.vehicles.forEach((v, i) => (v.color = palette[i]));
  const people = invitePeople(r, recipe, lot.vehicles);
  const level: Level = {
    id, lot: recipe.lot, lotSize: lot.size, stops: recipe.stops, vehicles: lot.vehicles,
    roads: recipe.roads.map((road, i) => ({ ...road, people: people[i] })), solution: [], winRate: 0,
  };
  const g = createGame(level);
  const verdict = solve(g, start(g));
  if (verdict.result !== 'solved') return null;
  level.solution = verdict.path;
  return level;
}
