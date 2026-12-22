import { writeFileSync } from 'node:fs';
import { crowdSize, depth, diagonalShare, playTime, tryLevel, winRate, type Pattern, type Recipe } from '../src/core/generator';
import { rng } from '../src/core/random';
import type { Level, ShapeName } from '../src/core/types';

/** Уровень без ошибок и с ходом раз в три секунды должен длиться не меньше */
const MINUTES = 10;

const recipe = (
  vehicles: number, colors: number, lot: ShapeName, pattern: Pattern,
  figure: ShapeName, roads: number, stops: number, open: number, block: number,
): Recipe => ({ vehicles, colors, lot, pattern, figure, roads, stops, open, block });

const recipes: Recipe[] = [
  recipe(110, 7, 'square', 'core', 'circle', 1, 5, 4, 4),
  recipe(114, 7, 'circle', 'tilted', 'heart', 2, 5, 4, 5),
  recipe(116, 7, 'diamond', 'halves', 'diamond', 2, 5, 3, 5),
  recipe(118, 7, 'square', 'frame', 'camera', 2, 5, 4, 5),
  recipe(120, 7, 'heart', 'tilted', 'car', 2, 5, 4, 4),
  recipe(118, 8, 'circle', 'bands', 'bus', 3, 5, 5, 4),
  recipe(122, 8, 'square', 'corners', 'heart', 2, 5, 5, 4),
  recipe(116, 9, 'diamond', 'core', 'circle', 3, 5, 6, 3),
  recipe(120, 9, 'circle', 'frame', 'camera', 3, 4, 4, 3),
  recipe(124, 10, 'square', 'tilted', 'bus', 3, 4, 5, 3),
];

const made = recipes.map((base, i) => {
  const r = rng(2000 + i);
  const rec = { ...base };
  let best: { level: Level; score: number } | null = null;
  for (let k = 0, good = 0; good < 3; k++) {
    if (k > 60) throw new Error(`уровень ${i + 1}: вариант не найден`);
    const level = tryLevel(r, i + 1, rec);
    if (!level) continue;
    level.minutes = playTime(level) / 60;
    if (level.minutes < MINUTES) { rec.vehicles += 4; continue; }
    good++;
    level.winRate = winRate(level, r);
    // Чем дальше уровень, тем охотнее берём запутанный вариант
    const score = depth(level) + (1 - level.winRate) * (i / 9);
    if (!best || score > best.score) best = { level, score };
  }
  const { level } = best!;
  level.minutes = Math.round(level.minutes * 10) / 10;
  return level;
});

// Первый уровень знакомит с одной дорогой, остальные идут от лёгких к трудным
const levels = [made[0], ...made.slice(1).sort((a, b) => b.winRate - a.winRate || a.minutes - b.minutes)];
levels.forEach((level, i) => {
  level.id = i + 1;
  console.log(`${level.id}: машин ${level.vehicles.length}, людей ${crowdSize(level)}, минут ${level.minutes}, заперто ${Math.round(depth(level) * 100)}%, `
    + `диагональных ${Math.round(diagonalShare(level) * 100)}%, победы ${Math.round(level.winRate * 100)}%, ${level.figure}/${level.lot}`);
});

writeFileSync(new URL('../src/levels.json', import.meta.url), '[\n' + levels.map((l) => JSON.stringify(l)).join(',\n') + '\n]\n');
