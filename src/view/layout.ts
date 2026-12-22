import { angleOf, boxOf } from '../core/geometry';
import { FIGURE, figureOf, smoothLine, type Figure } from '../core/figure';
import { resample, type Pt } from '../core/shapes';
import type { Level } from '../core/types';

/** Координаты сцены: x вправо, z (в точках это y) вниз по экрану */
export const ROAD_WIDTH = 1.62;
const FIGURE_Z = 4.45, STOP_Z = 10.2, OUT_Z = 8.12, LANE_Z = 12.42, LOT_HALF = 5.6, RING = 6.3;

export interface Pose { x: number; y: number; angle: number }
export interface Layout {
  wide: boolean;
  /** Видимая область */
  field: { x: number; z: number; w: number; h: number };
  figure: Figure;
  center: Pt;
  /** Дороги, по которым приходит толпа: точки от фигуры наружу с шагом в один ряд */
  roads: Pose[][];
  stops: Pt[];
  outZ: number;
  laneZ: number;
  /** Машины одного размера на парковке, в пути и на остановке */
  lot: { x: number; z: number; scale: number; ring: number; left: number };
}

function entryRoad(from: Pt, center: Pt): Pose[] {
  const side = Math.abs(from.x - center.x) < 1 ? 0 : Math.sign(from.x - center.x);
  const line = side
    ? [from, { x: center.x + side * 4.75, y: from.y - 1.3 }, { x: center.x + side * 5.1, y: from.y - 2.6 }, { x: center.x + side * 5.1, y: -5 }]
    : [from, { x: center.x, y: -5 }];
  // Замкнутый resample проходит путь туда и обратно, берём первую половину
  const dense = smoothLine(resample([...line, ...line.slice(1, -1).reverse()], 400).slice(0, 200), side ? 9 : 0);
  const out: Pose[] = [];
  let walked = 0;
  for (let i = 1; i < dense.length; i++) {
    const a = dense[i - 1], b = dense[i];
    walked += Math.hypot(b.x - a.x, b.y - a.y);
    if (walked >= FIGURE.pitch) { out.push({ ...b, angle: Math.atan2(a.y - b.y, a.x - b.x) }); walked = 0; }
  }
  return out;
}

export function layoutOf(level: Level, wide: boolean): Layout {
  const figure = figureOf(level.figure, level.roads);
  const center = { x: wide ? -6.95 : 0, y: FIGURE_Z };
  const scale = Math.min(0.95, LOT_HALF / level.lotSize);
  // Объезд проходит вплотную к машинам: чем меньше уровень, тем короче путь
  const reach = Math.max(...level.vehicles.map((v) => {
    const b = boxOf(v), c = Math.abs(Math.cos(b.angle)), s = Math.abs(Math.sin(b.angle));
    return Math.max(Math.abs(v.x) + b.hl * c + b.hw * s, Math.abs(v.y) + b.hl * s + b.hw * c);
  }));
  const lot = wide ? { x: 7, z: 6.85 } : { x: 0, z: LANE_Z + RING };
  return {
    wide, figure, center,
    field: wide ? { x: 0, z: 6.8, w: 27.8, h: 13.7 } : { x: 0, z: 12.55, w: 13.3, h: 25.3 },
    roads: figure.entries.map((e) => entryRoad(figurePoint(figure, center, e), center)),
    stops: Array.from({ length: level.stops }, (_, i) => ({ x: center.x + (i - (level.stops - 1) / 2) * 2.1, y: STOP_Z })),
    outZ: OUT_Z, laneZ: LANE_Z,
    lot: { ...lot, scale, ring: Math.min(RING, reach * scale + 0.55), left: lot.x - RING },
  };
}

export function figurePoint(f: Figure, center: Pt, u: number): Pose {
  const n = f.path.length, t = (((u % 1) + 1) % 1) * n, i = Math.floor(t), k = t - i;
  const at = (j: number) => f.path[(j + n) % n];
  const a = at(i), b = at(i + 1), p = at(i - 6), q = at(i + 7);
  return { x: center.x + a.x + (b.x - a.x) * k, y: center.y + a.y + (b.y - a.y) * k, angle: Math.atan2(q.y - p.y, q.x - p.x) };
}

/** Путь: по стрелке до объездной дороги, по ней до поворота к остановкам, затем на своё место */
export function driveIn(l: Layout, from: Pt, dir: number, stop: number): Pt[] {
  const target = l.stops[stop], { ring: R } = l.lot;
  const x0 = l.lot.x - R, x1 = l.lot.x + R, z0 = l.lot.z - R, z1 = l.lot.z + R, W = 2 * R, total = 8 * R;
  const c = Math.cos(angleOf(dir)), s = Math.sin(angleOf(dir));
  const tx = Math.abs(c) < 1e-6 ? Infinity : ((c > 0 ? x1 : x0) - from.x) / c;
  const tz = Math.abs(s) < 1e-6 ? Infinity : ((s > 0 ? z1 : z0) - from.y) / s;
  const t = Math.min(tx, tz), e = { x: from.x + c * t, y: from.y + s * t };
  const at = tz <= tx ? (s < 0 ? e.x - x0 : 2 * W + (x1 - e.x)) : c > 0 ? W + (e.y - z0) : 3 * W + (z1 - e.y);
  // Широкий экран: съезд с левой стороны объезда. Узкий: с верхней, прямо под остановкой.
  const exitX = Math.min(x1, Math.max(x0, target.x)), exitZ = Math.min(z1, l.laneZ);
  const goal = l.wide ? 3 * W + (z1 - exitZ) : exitX - x0;
  const forward = (((goal - at) % total) + total) % total, clockwise = forward <= total / 2, span = clockwise ? forward : total - forward;
  const passed = [
    { t: 0, p: { x: x0, y: z0 } }, { t: W, p: { x: x1, y: z0 } }, { t: 2 * W, p: { x: x1, y: z1 } }, { t: 3 * W, p: { x: x0, y: z1 } },
  ]
    .map(({ t: q, p }) => ({ d: (((clockwise ? q - at : at - q) % total) + total) % total, p }))
    .filter(({ d }) => d > 0.01 && d < span - 0.01)
    .sort((a, b) => a.d - b.d)
    .map((q) => q.p);
  return [
    from, e, ...passed,
    ...(l.wide ? [{ x: x0, y: exitZ }, { x: l.lot.left, y: l.laneZ }] : [{ x: exitX, y: z0 }]),
    { x: target.x, y: l.laneZ }, target,
  ];
}

export const driveOut = (l: Layout, stop: number): Pt[] => {
  const p = l.stops[stop], left = l.wide || p.x < 0;
  return [p, { x: p.x, y: l.outZ }, { x: p.x + (left ? -34 : 34), y: l.outZ }];
};

/** Движение по ломаной с плавными поворотами */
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
    const a = this.p[i - 1], b = this.p[i], t = (d - this.at[i - 1]) / (this.at[i] - this.at[i - 1] || 1e-6);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  pose(d: number): Pose {
    const a = this.point(d - 0.8), b = this.point(d + 0.8);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  }
}
