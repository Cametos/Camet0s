import { writeFileSync } from 'node:fs';
import { crowdSize, depth, diagonalShare, playTime, tryLevel, winRate, type Pattern, type Recipe } from '../src/core/generator';
import { rng } from '../src/core/random';
import type { Level, ShapeName } from '../src/core/types';

/**
 * Первый уровень на несколько касаний, дальше плавный рост. После больших уровней
 * идёт передышка. С пятого уровня нажимать наугад уже не выйдет.
 */
const CARS = [
  4, 9, 15, 20, 25, 30, 27, 34, 36, 40,
  30, 38, 42, 36, 45, 34, 42, 45, 40, 46,
  38, 44, 46, 42, 48, 44, 46, 48, 45, 48,
];
/** Как часто выигрывает внимательный игрок с редкими ошибками: к концу игры примерно две партии из трёх */
const skill = (i: number) => Math.max(0.65, 1 - Math.max(0, i - 4) * 0.02);
/** Как часто должен побеждать тот, кто жмёт наугад: в начале почти всегда, дальше порядок важнее */
const luck = (i: number) => (i < 3 ? 1 : Math.max(0.02, 0.6 - (i - 3) * 0.1));

const LOTS: ShapeName[] = ['square', 'circle', 'diamond', 'square', 'circle', 'heart', 'square', 'circle'];
const PATTERNS: Pattern[] = ['tilted', 'halves', 'core', 'frame', 'tilted', 'corners', 'bands'];
const FIGURES: ShapeName[] = ['circle', 'heart', 'square', 'diamond', 'camera', 'car', 'bus'];

/** Ромб и сердце вмещают меньше, поэтому крупным уровням достаются квадрат и круг */
const lotOf = (i: number): ShapeName => {
  const lot = i < 2 ? 'square' : LOTS[i % LOTS.length];
  return (lot === 'diamond' && CARS[i] > 22) || (lot === 'heart' && CARS[i] > 28) || CARS[i] > 38 ? 'square' : lot;
};

const recipe = (i: number): Recipe => ({
  vehicles: CARS[i],
  colors: Math.min(10, i < 2 ? 3 : 3 + Math.floor(i * 0.7)),
  lot: lotOf(i),
  pattern: PATTERNS[i % PATTERNS.length],
  figure: FIGURES[i % FIGURES.length],
  roads: i < 2 ? 1 : i % 5 === 4 ? 3 : 2,
  stops: 4,
  open: i < 2 ? 2 : i < 4 ? 3 : 4,
  block: i < 4 ? 6 : 10,
});

const levels = CARS.map((_, i) => {
  const r = rng(3000 + i), rec = recipe(i);
  let best: { level: Level; score: number; random: number } | null = null;
  for (let k = 0, good = 0; good < 24 && k < 160; k++) {
    const level = tryLevel(r, i + 1, rec);
    if (!level || diagonalShare(level) < 0.2) continue;
    level.winRate = winRate(level, r, 40);
    if (level.winRate < skill(i) - 0.15) continue;
    good++;
    const random = winRate(level, r, 40, 1);
    const score = depth(level) * (i < 3 ? -1 : 0.5) - Math.abs(random - luck(i)) * 4 - Math.abs(level.winRate - skill(i)) * 2;
    if (!best || score > best.score) best = { level, score, random };
  }
  if (!best) throw new Error(`уровень ${i + 1}: подходящий вариант не найден`);
  const { level, random } = best;
  level.minutes = Math.round((playTime(level) / 60) * 10) / 10;
  console.log(`${level.id}: машин ${level.vehicles.length}, людей ${crowdSize(level)}, минут ${level.minutes}, заперто ${Math.round(depth(level) * 100)}%, `
    + `диагональных ${Math.round(diagonalShare(level) * 100)}%, победы ${Math.round(level.winRate * 100)}%, наугад ${Math.round(random * 100)}%, парковка ${level.lotSize}, ${level.figure}/${level.lot}`);
  return level;
});

writeFileSync(new URL('../src/levels.json', import.meta.url), '[\n' + levels.map((l) => JSON.stringify(l)).join(',\n') + '\n]\n');
