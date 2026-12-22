import { normalized, resample, type Pt } from './shapes';
import type { ShapeName } from './types';

/** Размеры фигуры в единицах сцены. Они задают вместимость, поэтому живут рядом с правилами. */
export const FIGURE = { rx: 3.1, rz: 2.1, pitch: 0.74, speed: 2.05 };
const POINTS = 480;

export interface Figure {
  /** Плотный контур средней линии, центр в нуле */
  path: Pt[];
  length: number;
  capacity: number;
  /** Доля пути, где ряд выходит к остановкам (низ фигуры) */
  gate: number;
  /** Доли пути, где на фигуру входит каждая дорога */
  entries: number[];
}

function smooth(p: Pt[], radius: number, closed: boolean): Pt[] {
  let cur = p;
  for (let pass = 0; pass < 2; pass++) {
    cur = cur.map((_, i) => {
      let x = 0, y = 0, n = 0;
      for (let k = -radius; k <= radius; k++) {
        const j = closed ? (i + k + cur.length) % cur.length : Math.min(cur.length - 1, Math.max(0, i + k));
        x += cur[j].x; y += cur[j].y; n++;
      }
      return { x: x / n, y: y / n };
    });
  }
  return cur;
}

export const smoothLine = (p: Pt[], radius: number) => smooth(p, radius, false);

const cache = new Map<string, Figure>();

export function figureOf(shape: ShapeName, roads: number): Figure {
  const key = `${shape}${roads}`;
  const known = cache.get(key);
  if (known) return known;
  const rough = resample(normalized(shape).map((p) => ({ x: p.x * FIGURE.rx, y: p.y * FIGURE.rz })), POINTS);
  // Четверо в ряд не пройдут острый угол, поэтому контур слегка скруглён.
  const path = resample(smooth(rough, 9, true), POINTS);
  const length = path.reduce((s, a, i) => {
    const b = path[(i + 1) % POINTS];
    return s + Math.hypot(b.x - a.x, b.y - a.y);
  }, 0);
  const nearest = (x: number, y: number) => {
    let best = 0;
    path.forEach((p, i) => { if (Math.hypot(p.x - x, p.y - y) < Math.hypot(path[best].x - x, path[best].y - y)) best = i; });
    return best / POINTS;
  };
  const right = nearest(FIGURE.rx, -FIGURE.rz * 0.7), left = nearest(-FIGURE.rx, -FIGURE.rz * 0.7), top = nearest(0, -FIGURE.rz);
  const figure: Figure = {
    path, length, capacity: Math.floor(length / FIGURE.pitch),
    gate: nearest(0, FIGURE.rz * 1.2), entries: [[right], [right, left], [right, left, top]][roads - 1],
  };
  cache.set(key, figure);
  return figure;
}
