import { LENGTH, WIDTH, type Vehicle } from './types';

export interface Box { x: number; y: number; angle: number; hl: number; hw: number }

export const angleOf = (dir: number) => (dir * Math.PI) / 4;

export const boxOf = (v: Vehicle, margin = 0): Box => ({
  x: v.x, y: v.y, angle: angleOf(v.dir), hl: LENGTH[v.kind] / 2 + margin, hw: WIDTH / 2 + margin,
});

/** Пересечение двух повёрнутых прямоугольников */
export function overlaps(a: Box, b: Box): boolean {
  for (const t of [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2]) {
    const c = Math.cos(t), s = Math.sin(t);
    const reach = (q: Box) => q.hl * Math.abs(Math.cos(q.angle - t)) + q.hw * Math.abs(Math.sin(q.angle - t));
    if (Math.abs((a.x - b.x) * c + (a.y - b.y) * s) >= reach(a) + reach(b) - 1e-9) return false;
  }
  return true;
}

/** Стоит ли `other` на полосе, по которой `v` выезжает с парковки */
export function blocks(v: Vehicle, other: Vehicle): boolean {
  const far = 60, a = angleOf(v.dir);
  const lane: Box = {
    x: v.x + (Math.cos(a) * far) / 2, y: v.y + (Math.sin(a) * far) / 2,
    // Полоса чуть уже машины: борт к борту она проезжает
    angle: a, hl: LENGTH[v.kind] / 2 + far / 2, hw: WIDTH / 2 - 0.03,
  };
  return overlaps(lane, boxOf(other));
}

export const blockersOf = (vehicles: Vehicle[]): number[][] =>
  vehicles.map((v, i) => vehicles.flatMap((o, j) => (j !== i && blocks(v, o) ? [j] : [])));

/** Сколько машина проедет вперёд до касания первой помехи и какая это помеха */
export function collision(vehicles: Vehicle[], i: number, blockers: number[]): { distance: number; other: number } {
  const v = vehicles[i], a = angleOf(v.dir);
  const boxes = blockers.map((j) => ({ j, box: boxOf(vehicles[j]) }));
  for (let d = 0; d < 60; d += 0.04) {
    const moved = { ...boxOf(v), hw: WIDTH / 2 - 0.03, x: v.x + Math.cos(a) * d, y: v.y + Math.sin(a) * d };
    const hit = boxes.find(({ box }) => overlaps(moved, box));
    if (hit) return { distance: Math.max(0, d - 0.04), other: hit.j };
  }
  throw new Error('помехи нет');
}
