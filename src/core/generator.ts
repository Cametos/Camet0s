import { blocks, boxOf, overlaps } from './geometry';
import { figureOf } from './figure';
import { createGame, moves, send, start, status } from './rules';
import { int, shuffle, type Rng } from './random';
import { area, inside, outline } from './shapes';
import { opening, rank, solve } from './solver';
import { Sim } from './sim';
import { KINDS, ROWS, type Kind, type Level, type ShapeName, type Vehicle } from './types';

/** Как повёрнуты машины в разных частях парковки: true означает диагональ */
const PATTERNS = {
  tilted: () => true,
  core: (x: number, y: number) => Math.abs(x) + Math.abs(y) < 0.75,
  frame: (x: number, y: number) => Math.abs(x) + Math.abs(y) >= 0.75,
  halves: (x: number) => x > 0,
  bands: (_: number, y: number) => Math.floor((y + 1) * 2) % 2 === 0,
  corners: (x: number, y: number) => x * y > 0,
};
export type Pattern = keyof typeof PATTERNS;

export interface Recipe {
  vehicles: number;
  colors: number;
  lot: ShapeName;
  pattern: Pattern;
  figure: ShapeName;
  roads: number;
  stops: number;
  /** Сколько машин одновременно собирает людей в задуманном решении: чем больше, тем труднее */
  open: number;
  /** Наибольшая длина одноцветного куска толпы, рядов */
  block: number;
}

const GAP = 0.07;
/** Больше парковка не растёт, иначе машины станут мелкими */
const MAX_LOT = 8.2;
/** Координаты округляются до проверок, чтобы в файле уровня лежало ровно то, что проверено */
const round = (n: number) => Math.round(n * 1000) / 1000;

const pick = <T>(r: Rng, a: T[]): T => a[int(r, a.length)];

/**
 * Плотная расстановка от центра к краям. Каждая новая машина может выехать мимо уже
 * поставленных, поэтому взаимных блокировок по кругу не бывает.
 */
function fillLot(r: Rng, recipe: Recipe): { vehicles: Vehicle[]; size: number } | null {
  const shape = outline(recipe.lot), diagonal = PATTERNS[recipe.pattern];
  const base = Math.sqrt((recipe.vehicles * 2.5) / 0.66 / area(shape));
  for (let attempt = 0; attempt < 14; attempt++) {
    const size = round(base * 1.03 ** attempt);
    if (size > MAX_LOT) return null;
    const vehicles: Vehicle[] = [], boxes: ReturnType<typeof boxOf>[] = [];
    const fits = (v: Vehicle) => {
      const b = boxOf(v, GAP), c = Math.cos(b.angle), s = Math.sin(b.angle);
      for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const p = { x: (v.x + i * b.hl * c - j * b.hw * s) / size, y: (v.y + i * b.hl * s + j * b.hw * c) / size };
        if (!inside(p, shape)) return false;
      }
      return !boxes.some((o) => Math.hypot(o.x - b.x, o.y - b.y) < 4 && overlaps(b, o));
    };
    const spots: { x: number; y: number; d: number; diag: boolean }[] = [];
    const step = 0.5, reach = Math.ceil((size * 1.5) / step);
    for (const diag of [false, true]) {
      const c = diag ? Math.SQRT1_2 : 1, s = diag ? Math.SQRT1_2 : 0;
      for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
        const x = round((i * c - j * s) * step), y = round((i * s + j * c) * step);
        if (Math.abs(x) > size || Math.abs(y) > size || diagonal(x / size, y / size) !== diag) continue;
        spots.push({ x, y, diag, d: Math.hypot(x, y) + r() * 1.6 });
      }
    }
    spots.sort((a, b) => a.d - b.d);
    for (const spot of spots) {
      // Сначала пробуем крупную машину; маленькими заполняем не каждый остаток, иначе они займут всё
      const wish = pick(r, [0, 1, 1, 2, 2, 3, 3, 4, 4] as Kind[]);
      const kinds = KINDS.filter((k) => k <= wish).reverse().filter((k) => k === wish || r() < 0.3);
      search: for (const kind of kinds) {
        for (const axis of shuffle(r, [0, 2])) {
          const v: Vehicle = { x: spot.x, y: spot.y, dir: axis + (spot.diag ? 1 : 0), kind, color: 0 };
          if (!fits(v)) continue;
          for (const dir of shuffle(r, [v.dir, v.dir + 4])) {
            v.dir = dir;
            if (vehicles.some((o) => blocks(v, o))) continue;
            vehicles.push(v);
            boxes.push(boxOf(v, GAP));
            break search;
          }
        }
      }
      if (vehicles.length === recipe.vehicles) return { vehicles, size };
    }
  }
  return null;
}

/** Толпа строится от задуманного порядка выезда: столько машин, сколько в `open`, собирает людей вперемешку */
function buildCrowd(r: Rng, recipe: Recipe, vehicles: Vehicle[], order: number[]): number[] {
  const rows: number[] = [], waiting = order.slice(), open: { color: number; left: number }[] = [];
  let last = -1;
  while (waiting.length || open.length) {
    while (open.length < recipe.open && waiting.length) {
      const v = vehicles[waiting.shift()!];
      open.push({ color: v.color, left: ROWS[v.kind] });
    }
    const other = open.filter((o) => o.color !== last);
    const o = pick(r, other.length ? other : open);
    const n = Math.min(o.left, 1 + int(r, recipe.block));
    for (let i = 0; i < n; i++) rows.push(o.color);
    last = o.color;
    o.left -= n;
    if (!o.left) open.splice(open.indexOf(o), 1);
  }
  return rows;
}

/** Доля побед игрока, который берёт полезную машину, но в каждом восьмом ходе ошибается. `slip` = 1: жмёт наугад. */
export function winRate(level: Level, r: Rng, games = 30, slip = 0.125): number {
  const g = createGame(level);
  let wins = 0;
  for (let i = 0; i < games; i++) {
    let s = start(g);
    while (status(g, s) === 'play') {
      const m = moves(g, s), opens = opening(g, s);
      s = send(g, s, r() < slip ? m[int(r, m.length)] : m.reduce((a, b) => (rank(g, s, b, opens) > rank(g, s, a, opens) ? b : a)));
    }
    if (status(g, s) === 'won') wins++;
  }
  return wins / games;
}

/** Сколько секунд длится прохождение по решению, если на каждый ход уходит не меньше `think` секунд */
export function playTime(level: Level, think = 2): number {
  const g = createGame(level), sim = new Sim(g, start(g), figureOf(level.figure, level.roads), () => 1.3);
  let ready = think;
  for (const v of level.solution) {
    while (sim.time < ready || !sim.freeStops().length) {
      sim.step(0.05);
      if (sim.time > 7200) throw new Error(`уровень ${level.id}: решение не доигрывается`);
    }
    sim.send(v, sim.freeStops()[0]);
    ready = sim.time + think;
  }
  while (!sim.empty) sim.step(0.05);
  return sim.time;
}

/** Один вариант уровня. null, если машины не поместились или решение не найдено. */
export function tryLevel(r: Rng, id: number, recipe: Recipe): Level | null {
  const lot = fillLot(r, recipe);
  if (!lot) return null;
  const { vehicles, size } = lot;
  const palette = shuffle(r, vehicles.map((_, i) => i % recipe.colors));
  vehicles.forEach((v, i) => (v.color = palette[i]));
  const level: Level = {
    id, lot: recipe.lot, lotSize: size, stops: recipe.stops, vehicles, figure: recipe.figure, roads: recipe.roads,
    capacity: figureOf(recipe.figure, recipe.roads).capacity, rows: [], solution: [], winRate: 0, minutes: 0,
  };
  // Случайный порядок выезда, при котором каждая машина в свой ход свободна
  const g = createGame(level), left = new Set(vehicles.keys()), order: number[] = [];
  while (left.size) {
    const free = [...left].filter((v) => !g.blockers[v].some((b) => left.has(b)));
    const v = free[int(r, free.length)];
    left.delete(v);
    order.push(v);
  }
  level.rows = buildCrowd(r, recipe, vehicles, order);
  const verdict = solve(g, start(g), 1500);
  if (verdict.result !== 'solved') return null;
  level.solution = verdict.path;
  return level;
}

export const depth = (level: Level) => createGame(level).blockers.filter((b) => b.length).length / level.vehicles.length;
export const diagonalShare = (level: Level) => level.vehicles.filter((v) => v.dir % 2 === 1).length / level.vehicles.length;
export const crowdSize = (level: Level) => level.vehicles.reduce((n, v) => n + ROWS[v.kind], 0) * 4;
