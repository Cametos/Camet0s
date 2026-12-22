import * as THREE from 'three';
import { normalized, outline, type Pt } from '../core/shapes';
import type { Level, ShapeName } from '../core/types';
import { ROAD_WIDTH, type Layout } from './layout';

export const GROUND = '#f6d9b4';
const PX = 72, PAD = { top: 4, side: 1, bottom: 0.6 };
const ASPHALT = '#8d7f95', DARK = '#4b4160', CURB = '#fffaf1';
const ISLAND: Record<ShapeName, string> = {
  circle: '#7fd0c4', heart: '#ff9db0', diamond: '#ffc95c', camera: '#a9b6f5', car: '#ffab7a', bus: '#8fd694', square: '#c9b3f2',
};

/** Вся разметка рисуется один раз в текстуру, поэтому в кадре это один прямоугольник */
export function paintGround(level: Level, l: Layout): THREE.Mesh {
  const { field: f, center, lot } = l;
  const x0 = f.x - f.w / 2 - PAD.side, z0 = f.z - f.h / 2 - PAD.top;
  const W = f.w + 2 * PAD.side, H = f.h + PAD.top + PAD.bottom;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * PX);
  canvas.height = Math.round(H * PX);
  const c = canvas.getContext('2d')!;
  c.fillStyle = GROUND;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.scale(PX, PX);
  c.translate(-x0, -z0);
  c.lineJoin = c.lineCap = 'round';

  const trace = (pts: Pt[], close = true) => {
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    if (close) c.closePath();
  };
  const stroke = (color: string, width: number) => { c.strokeStyle = color; c.lineWidth = width; c.stroke(); };
  const R = lot.ring;
  const ring = () => { c.beginPath(); c.roundRect(lot.x - R, lot.z - R, 2 * R, 2 * R, 0.9); };
  const line = (z: number, a: number, b: number) => { c.beginPath(); c.moveTo(a, z); c.lineTo(b, z); };
  const far = x0 - 1, farRight = l.wide ? center.x + 5.6 : -far;

  // Объезд, подъезд и выезд
  ring(); stroke(CURB, 1.16);
  if (l.wide) { line(l.laneZ, center.x - 4.6, lot.x - R); stroke(CURB, 1.16); }
  line(l.outZ, far, farRight); stroke(CURB, 1.16);
  ring(); stroke(ASPHALT, 0.98);
  if (l.wide) { line(l.laneZ, center.x - 4.6, lot.x - R); stroke(ASPHALT, 0.98); }
  line(l.outZ, far, farRight); stroke(ASPHALT, 0.98);

  // Площадь с остановками
  const half = l.stops.length * 1.05 + 0.15, top = l.outZ + 0.45;
  c.beginPath(); c.roundRect(center.x - half, top - 0.4, half * 2, l.laneZ - top + 0.4, 0.3); c.fillStyle = ASPHALT; c.fill();
  c.setLineDash([0.3, 0.35]);
  ring(); stroke('#f3e6d6', 0.05); line(l.outZ, far, farRight); stroke('#f3e6d6', 0.05);
  c.setLineDash([]);
  for (const p of l.stops) {
    c.beginPath(); c.roundRect(p.x - 0.82, p.y - 1.3, 1.64, 2.6, 0.22); c.fillStyle = DARK; c.fill();
    c.beginPath(); c.roundRect(p.x - 0.72, p.y - 1.2, 1.44, 2.4, 0.16); stroke('#ffe9a8', 0.06);
  }

  // Парковка
  const size = level.lotSize * lot.scale;
  trace(outline(level.lot).map((p) => ({ x: lot.x + p.x * size, y: lot.z + p.y * size })));
  stroke(CURB, 0.5); stroke(DARK, 0.34);
  c.fillStyle = DARK; c.fill();

  // Фигура и дороги к ней: сначала бордюр у всех, потом покрытие, чтобы стыки были чистыми
  const path = l.figure.path.map((p) => ({ x: center.x + p.x, y: center.y + p.y }));
  const gate = path[Math.round(l.figure.gate * path.length) % path.length];
  const all = () => [
    () => trace(path), ...l.roads.map((road) => () => trace([path[0], ...road].slice(1), false)),
  ];
  for (const [color, extra] of [['#d9a873', 0.42], [CURB, 0.24], [ASPHALT, 0]] as const) {
    for (const draw of all()) { draw(); stroke(color, ROAD_WIDTH + extra); }
    // Проход к остановкам заканчивается ровно у проезда
    c.lineCap = 'butt';
    trace([gate, { x: gate.x, y: l.outZ - 0.45 }], false); stroke(color, ROAD_WIDTH + extra);
    c.lineCap = 'round';
  }
  // Островок повторяет форму фигуры
  const inner = normalized(level.figure).map((p) => ({ x: center.x + p.x * 2.45, y: center.y + p.y * 1.18 }));
  trace(inner); stroke('#d9a873', 0.42); stroke(CURB, 0.24);
  c.fillStyle = ISLAND[level.figure]; c.fill();
  decorate(c, level.figure, center);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x0 + W / 2, 0, z0 + H / 2);
  // Выезд продолжается за края поля, чтобы было видно, куда уезжают машины
  for (const [color, width, y] of [[CURB, 1.16, -0.02], [ASPHALT, 0.98, -0.01]] as const) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(60, width), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    strip.position.set(l.wide ? x0 - 28 - mesh.position.x : -mesh.position.x, mesh.position.z - l.outZ, y);
    mesh.add(strip);
  }
  return mesh;
}

/** Пара деталей на островке, чтобы фигура узнавалась */
function decorate(c: CanvasRenderingContext2D, shape: ShapeName, { x, y }: Pt) {
  const dot = (dx: number, dy: number, r: number, color: string) => { c.beginPath(); c.arc(x + dx, y + dy, r, 0, 7); c.fillStyle = color; c.fill(); };
  const box = (dx: number, dy: number, w: number, h: number, color: string) => { c.beginPath(); c.roundRect(x + dx, y + dy, w, h, 0.12); c.fillStyle = color; c.fill(); };
  if (shape === 'camera') { dot(0, 0.15, 0.68, CURB); dot(0, 0.15, 0.5, DARK); dot(-0.15, 0, 0.14, CURB); box(1.5, -0.3, 0.45, 0.3, CURB); }
  if (shape === 'bus') for (const dx of [-1.75, -0.85, 0.05, 0.95]) box(dx, -0.75, 0.7, 0.62, CURB);
  if (shape === 'car') { box(-0.95, -0.85, 0.8, 0.55, CURB); box(0.05, -0.85, 0.8, 0.55, CURB); }
  if (shape === 'circle') { dot(0, 0, 0.8, CURB); dot(0, 0, 0.64, '#4fb6e0'); dot(0, 0, 0.24, CURB); }
  if (shape === 'heart') { dot(-1.1, -0.45, 0.24, CURB); dot(-0.72, -0.68, 0.12, CURB); }
  if (shape === 'diamond') { c.beginPath(); c.moveTo(x - 1.1, y); c.lineTo(x, y - 0.53); c.lineTo(x + 1.1, y); c.lineTo(x, y + 0.53); c.closePath(); c.fillStyle = CURB; c.fill(); }
}
