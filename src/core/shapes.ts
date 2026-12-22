import type { ShapeName } from './types';

export type Pt = { x: number; y: number };

const arc = (cx: number, cy: number, r: number, from: number, to: number, n = 10): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });

const raw: Record<ShapeName, () => Pt[]> = {
  circle: () => arc(0, 0, 1, -90, 270, 48).slice(0, -1),
  diamond: () => [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }],
  square: () => [
    { x: 0, y: -1 }, ...arc(0.7, -0.7, 0.3, -90, 0), ...arc(0.7, 0.7, 0.3, 0, 90),
    ...arc(-0.7, 0.7, 0.3, 90, 180), ...arc(-0.7, -0.7, 0.3, 180, 270),
  ],
  heart: () =>
    Array.from({ length: 48 }, (_, i) => {
      const t = (i / 48) * Math.PI * 2;
      return {
        x: Math.sin(t) ** 3,
        y: -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16,
      };
    }),
  camera: () => [
    { x: 0, y: -0.8 }, { x: 0.32, y: -0.8 }, { x: 0.46, y: -0.5 }, ...arc(0.85, -0.35, 0.15, -90, 0, 4),
    ...arc(0.85, 0.6, 0.15, 0, 90, 4), ...arc(-0.85, 0.6, 0.15, 90, 180, 4),
    ...arc(-0.85, -0.35, 0.15, 180, 270, 4), { x: -0.46, y: -0.5 }, { x: -0.32, y: -0.8 },
  ],
  car: () => [
    { x: 0, y: -0.7 }, { x: 0.36, y: -0.7 }, { x: 0.62, y: -0.15 }, ...arc(0.86, -0.01, 0.14, -90, 0, 4),
    { x: 1, y: 0.4 }, { x: 0.78, y: 0.4 }, ...arc(0.55, 0.4, 0.23, 0, 180, 8),
    { x: -0.32, y: 0.4 }, ...arc(-0.55, 0.4, 0.23, 0, 180, 8), { x: -1, y: 0.4 },
    ...arc(-0.86, -0.01, 0.14, 180, 270, 4), { x: -0.62, y: -0.15 }, { x: -0.4, y: -0.7 },
  ],
  bus: () => [
    { x: 0, y: -0.75 }, ...arc(0.8, -0.55, 0.2, -90, 0, 5), { x: 1, y: 0.5 }, { x: 0.8, y: 0.5 },
    ...arc(0.55, 0.5, 0.25, 0, 180, 8), ...arc(-0.55, 0.5, 0.25, 0, 180, 8),
    { x: -1, y: 0.5 }, ...arc(-0.8, -0.55, 0.2, 180, 270, 5),
  ],
};

/** Замкнутый контур фигуры, вписанный примерно в квадрат от -1 до 1. Первая точка: верх, там вход людей. */
export const outline = (name: ShapeName): Pt[] => raw[name]();

/** Равномерные точки вдоль замкнутого контура */
export function resample(points: Pt[], n: number): Pt[] {
  const len: number[] = [0];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    len.push(len[i] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = len[points.length];
  const out: Pt[] = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const d = (i / n) * total;
    while (len[k + 1] < d) k++;
    const a = points[k], b = points[(k + 1) % points.length];
    const f = (d - len[k]) / (len[k + 1] - len[k] || 1);
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  return out;
}

export function inside(p: Pt, poly: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

export function area(poly: Pt[]): number {
  return Math.abs(poly.reduce((s, a, i) => {
    const b = poly[(i + 1) % poly.length];
    return s + a.x * b.y - b.x * a.y;
  }, 0)) / 2;
}

/** Растянуть контур ровно до границ от -1 до 1 по обеим осям */
export function normalized(name: ShapeName): Pt[] {
  const p = outline(name);
  const xs = p.map((q) => q.x), ys = p.map((q) => q.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return p.map((q) => ({ x: ((q.x - x0) / (x1 - x0)) * 2 - 1, y: ((q.y - y0) / (y1 - y0)) * 2 - 1 }));
}
