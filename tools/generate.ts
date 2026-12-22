import { writeFileSync } from 'node:fs';
import { tryLevel, winRate, type Recipe } from '../src/core/generator';
import { createGame } from '../src/core/rules';
import { rng } from '../src/core/random';
import type { Level, ShapeName } from '../src/core/types';

const road = (shape: ShapeName, capacity: number) => ({ shape, capacity });
const recipe = (
  vehicles: number, colors: number, diagonals: boolean, lot: ShapeName,
  roads: Recipe['roads'], group: number, target: number,
): Recipe => ({ vehicles, colors, diagonals, lot, roads, stops: 4, group, target });

const recipes: Recipe[] = [
  recipe(6, 3, false, 'square', [road('circle', 16)], 4, 1),
  recipe(9, 3, false, 'circle', [road('heart', 16)], 4, 1),
  recipe(12, 4, true, 'circle', [road('diamond', 16)], 4, 0.95),
  recipe(14, 4, true, 'diamond', [road('circle', 12), road('diamond', 12)], 4, 0.95),
  recipe(17, 5, true, 'square', [road('camera', 16)], 4, 0.85),
  recipe(20, 5, true, 'heart', [road('heart', 12), road('car', 12)], 3, 0.85),
  recipe(23, 6, true, 'circle', [road('bus', 12), road('circle', 12)], 3, 0.75),
  recipe(26, 6, true, 'diamond', [road('camera', 11), road('heart', 11)], 3, 0.6),
  recipe(30, 7, true, 'square', [road('circle', 8), road('heart', 8), road('diamond', 8)], 3, 0.6),
  recipe(34, 7, true, 'circle', [road('car', 8), road('camera', 8), road('bus', 8)], 3, 0.45),
];

const round = (n: number) => Math.round(n * 1000) / 1000;

const levels = recipes.map((rec, i) => {
  const r = rng(1000 + i);
  const until = Date.now() + 5000;
  let best: { level: Level; score: number } | null = null;
  let density = 0.56, misses = 0, found = 0;
  // Число вариантов фиксировано, чтобы результат повторялся; часы только защищают от зависания.
  for (let k = 0; k < 400 && found < 40; k++) {
    if (Date.now() > until && best) { console.warn(`уровень ${i + 1}: остановлен по времени`); break; }
    const level = tryLevel(r, i + 1, rec, density);
    if (!level) { if (++misses % 6 === 0) density -= 0.02; continue; }
    found++;
    level.winRate = winRate(level, r);
    const blocked = createGame(level).blockers.filter((b) => b.length).length / rec.vehicles;
    const score = Math.abs(level.winRate - rec.target) - blocked * 0.25;
    if (!best || score < best.score) best = { level, score };
  }
  if (!best) throw new Error(`уровень ${i + 1}: вариант не найден`);
  const { level } = best;
  level.lotSize = round(level.lotSize);
  for (const v of level.vehicles) { v.x = round(v.x); v.y = round(v.y); }
  const people = level.roads.reduce((n, x) => n + x.people.length, 0);
  console.log(`${level.id}: машин ${rec.vehicles}, людей ${people}, вариантов ${found}, плотность ${density.toFixed(2)}, победы ${Math.round(level.winRate * 100)}%`);
  return level;
});

writeFileSync(new URL('../src/levels.json', import.meta.url), '[\n' + levels.map((l) => JSON.stringify(l)).join(',\n') + '\n]\n');
