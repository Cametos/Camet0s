import { outline, resample, type Pt } from '../core/shapes';
import type { Level } from '../core/types';
import { angleOf } from '../core/geometry';

/** Координаты сцены: x вправо, z вниз по экрану. Ширина поля 12. */
export const FIELD = { width: 12, height: 22.4 };
export const STOP_Z = 9.3;
export const STOP_SCALE = 0.78;
const LANE_Z = 11.1, OUT_Z = 7.45, LOT_HALF = 4.45, ROAD_Z = 4.45;
export const QUEUE_STEP = 0.6;
const PATH_POINTS = 360;

export interface RoadLayout { x: number; z: number; r: number; path: Pt[]; queue: Pt[] }
export interface Layout {
  roads: RoadLayout[];
  stops: Pt[];
  lot: { x: number; z: number; scale: number; ring: number };
}

export function layoutOf(level: Level): Layout {
  const n = level.roads.length;
  const r = n === 3 ? 1.5 : 2.05, gap = n === 3 ? 4 : 5.8;
  const roads = level.roads.map((road, i): RoadLayout => {
    const x = (i - (n - 1) / 2) * gap;
    const path = resample(outline(road.shape).map((p) => ({ x: x + p.x * r, y: ROAD_Z + p.y * r })), PATH_POINTS);
    const queue: Pt[] = [];
    for (let z = path[0].y - 0.62; z > 0.95 && queue.length < 5; z -= QUEUE_STEP) queue.push({ x, y: z });
    return { x, z: ROAD_Z, r, path, queue };
  });
  const scale = Math.min(1.1, LOT_HALF / level.lotSize), ring = level.lotSize * scale + 0.75;
  return {
    roads,
    stops: Array.from({ length: level.stops }, (_, i) => ({ x: (i - (level.stops - 1) / 2) * 2.6, y: STOP_Z })),
    lot: { x: 0, z: LANE_Z + ring, scale, ring },
  };
}

export const roadPoint = (road: RoadLayout, u: number): Pt => {
  const f = (((u % 1) + 1) % 1) * PATH_POINTS, i = Math.floor(f), t = f - i;
  const a = road.path[i % PATH_POINTS], b = road.path[(i + 1) % PATH_POINTS];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
};

/** Путь: по стрелке до объездной дороги, по ней вокруг парковки, затем на остановку */
export function driveIn(l: Layout, from: Pt, dir: number, stop: number): Pt[] {
  const R = l.lot.ring, target = l.stops[stop];
  const x0 = -R, x1 = R, z0 = LANE_Z, z1 = l.lot.z + R, W = x1 - x0, H = z1 - z0;
  const c = Math.cos(angleOf(dir)), s = Math.sin(angleOf(dir));
  const tx = Math.abs(c) < 1e-6 ? Infinity : ((c > 0 ? x1 : x0) - from.x) / c;
  const tz = Math.abs(s) < 1e-6 ? Infinity : ((s > 0 ? z1 : z0) - from.y) / s;
  const t = Math.min(tx, tz), e = { x: from.x + c * t, y: from.y + s * t };
  const total = 2 * (W + H);
  const at = tz <= tx ? (s < 0 ? e.x - x0 : W + H + (x1 - e.x)) : c > 0 ? W + (e.y - z0) : 2 * W + H + (z1 - e.y);
  const goal = Math.min(Math.max(target.x, x0), x1) - x0;
  const forward = (goal - at + total) % total;
  const corners = [
    { t: 0, p: { x: x0, y: z0 } }, { t: W, p: { x: x1, y: z0 } },
    { t: W + H, p: { x: x1, y: z1 } }, { t: 2 * W + H, p: { x: x0, y: z1 } },
  ];
  const clockwise = forward <= total / 2;
  const span = clockwise ? forward : total - forward;
  const passed = corners
    .map(({ t: q, p }) => ({ d: ((clockwise ? q - at : at - q) + total) % total, p }))
    .filter(({ d }) => d > 0.01 && d < span - 0.01)
    .sort((a, b) => a.d - b.d);
  return [from, e, ...passed.map((q) => q.p), { x: target.x, y: z0 }, target];
}

export const driveOut = (l: Layout, stop: number): Pt[] => {
  const p = l.stops[stop];
  return [p, { x: p.x, y: OUT_Z }, { x: p.x >= 0 ? 32 : -32, y: OUT_Z }];
};

/** Точка на ломаной с плавными поворотами */
export class Track {
  private at: number[] = [0];
  readonly length: number;
  constructor(private p: Pt[]) {
    for (let i = 1; i < p.length; i++) this.at.push(this.at[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y));
    this.length = this.at[this.at.length - 1];
  }
  private point(d: number): Pt {
    let i = 1;
    while (i < this.at.length - 1 && this.at[i] < d) i++;
    const a = this.p[i - 1], b = this.p[i], len = this.at[i] - this.at[i - 1] || 1e-6;
    const t = (d - this.at[i - 1]) / len;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  pose(d: number): { x: number; y: number; angle: number } {
    const a = this.point(d - 0.45), b = this.point(d + 0.45);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  }
}
