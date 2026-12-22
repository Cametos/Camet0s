import * as THREE from 'three';
import { rng } from '../core/random';
import { normalized, type Pt } from '../core/shapes';
import type { Level, ShapeName } from '../core/types';
import { ROAD_WIDTH, TILT, type Layout } from './layout';
import type { Theme } from './theme';

const PX = 72, PAD = { top: 4, side: 3.2, bottom: 4 };
const ASPHALT = '#626b8a', LINE = '#f4f7fb', CURB = '#ffffff', PAVING = '#e4e7ee';
const EMBLEM: Record<ShapeName, string> = {
  circle: '#58bfe8', heart: '#ff7d99', diamond: '#ffc22e', camera: '#8c9ff5', car: '#ff9a5c', bus: '#ffcf3f', square: '#b69af0',
};

/** Вся разметка рисуется один раз в текстуру, поэтому в кадре это один прямоугольник */
export function paintGround(level: Level, l: Layout, theme: Theme, shadows: (c: CanvasRenderingContext2D) => void): THREE.Mesh {
  const { field: f, center, lot } = l;
  const x0 = f.x - f.w / 2 - PAD.side, z0 = f.z - f.h / 2 - PAD.top;
  const W = f.w + 2 * PAD.side, H = f.h + PAD.top + PAD.bottom, x1 = x0 + W, z1 = z0 + H;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * PX);
  canvas.height = Math.round(H * PX);
  const c = canvas.getContext('2d')!;
  c.fillStyle = theme.grass;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.scale(PX, PX);
  c.translate(-x0, -z0);
  c.lineJoin = c.lineCap = 'round';
  const rect = (x: number, z: number, w: number, h: number, color: string) => { c.fillStyle = color; c.fillRect(x, z, w, h); };
  const dot = (x: number, z: number, r: number, color: string) => { c.beginPath(); c.arc(x, z, r, 0, 7); c.fillStyle = color; c.fill(); };
  const trace = (pts: Pt[], close = true) => {
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    if (close) c.closePath();
  };
  const stroke = (color: string, width: number) => { c.strokeStyle = color; c.lineWidth = width; c.stroke(); };

  // Газон с пятнами и цветами
  const r = rng(level.id * 31);
  for (let i = 0; i < 70; i++) {
    c.beginPath(); c.ellipse(x0 + r() * W, z0 + r() * H, 0.3 + r() * 0.8, 0.15 + r() * 0.35, 0, 0, 7); c.fillStyle = theme.spot; c.fill();
  }
  for (let i = 0; i < 90; i++) {
    const x = x0 + r() * W, z = z0 + r() * H, color = theme.flowers[Math.floor(r() * theme.flowers.length)];
    for (let k = 0; k < 4; k++) dot(x + Math.cos(k * 1.57) * 0.05, z + Math.sin(k * 1.57) * 0.05, 0.04, color);
  }

  // Пучки травы
  c.lineCap = 'round';
  for (let i = 0; i < 260; i++) {
    const x = x0 + r() * W, z = z0 + r() * H * 0.45;
    c.beginPath();
    for (const d of [-0.07, 0, 0.07]) { c.moveTo(x + d * 0.5, z); c.lineTo(x + d, z - 0.12 - (d ? 0 : 0.04)); }
    stroke(i % 3 ? theme.edge : theme.flowers[0], 0.028);
  }
  /** Мелкое зерно, чтобы большие ровные поверхности не выглядели пластиком */
  const grain = (ax: number, az: number, w: number, h: number, n: number) => {
    for (let i = 0; i < n; i++) { c.fillStyle = i % 2 ? 'rgb(255 255 255 / .07)' : 'rgb(22 28 56 / .09)'; const s = 0.03 + r() * 0.05; c.fillRect(ax + r() * w, az + r() * h, s, s); }
  };
  /** Переход от тени к свету по вертикали */
  const fade = (ax: number, az: number, w: number, h: number, from: string, to: string) => {
    const g = c.createLinearGradient(0, az, 0, az + h);
    g.addColorStop(0, from); g.addColorStop(1, to);
    c.fillStyle = g; c.fillRect(ax, az, w, h);
  };

  // Проезд с остановками, перед ним тротуар
  const top = l.outZ - 0.55, bottom = l.laneZ + 0.58;
  rect(x0, top - 0.78, x1 - x0, 0.78, PAVING);
  for (let x = Math.ceil(x0); x < x1; x += 0.8) rect(x, top - 0.78, 0.025, 0.78, '#cfd4df');
  rect(x0, top - 0.1, x1 - x0, 0.1, CURB);
  rect(x0, top, x1 - x0, bottom - top, ASPHALT);

  grain(x0, top, W, bottom - top, 1500);
  // Бордюр отбрасывает на асфальт короткую тень
  fade(x0, top, W, 0.3, 'rgb(20 26 52 / .3)', 'rgb(20 26 52 / 0)');
  fade(x0, bottom - 0.5, W, 0.5, 'rgb(255 255 255 / 0)', 'rgb(255 255 255 / .1)');

  // Большая светлая стоянка из плит чуть разного оттенка
  rect(x0, bottom, W, z1 - bottom, theme.lot);
  for (let i = -5; i <= 4; i++) for (let k = -5; k <= 4; k++) {
    c.fillStyle = r() < 0.5 ? `rgb(255 255 255 / ${r() * 0.17})` : `rgb(40 50 90 / ${r() * 0.055})`;
    const z = Math.max(bottom, lot.z + k * 3.1);
    c.fillRect(lot.x + i * 3.1, z, 3.1, Math.max(0, lot.z + (k + 1) * 3.1 - z));
  }
  grain(x0, bottom, W, z1 - bottom, 1600);
  fade(x0, bottom, W, 0.35, 'rgb(20 26 52 / .16)', 'rgb(20 26 52 / 0)');
  for (let k = -4; k <= 4; k++) {
    const x = lot.x + k * 3.1, z = lot.z + k * 3.1;
    if (x > x0) rect(x, bottom, 0.03, z1 - bottom, theme.seam);
    if (z > bottom) rect(x0, z, W, 0.03, theme.seam);
  }
  rect(x0, bottom - 0.05, W, 0.1, CURB);

  // Фигура и дороги к ней: сначала бордюр у всех, потом покрытие, чтобы стыки были чистыми
  const path = l.figure.path.map((p) => ({ x: center.x + p.x, y: center.y + p.y }));
  const gate = path[Math.round(l.figure.gate * path.length) % path.length];
  for (const [color, extra] of [[theme.edge, 0.5], [CURB, 0.3], [ASPHALT, 0]] as const) {
    trace(path); stroke(color, ROAD_WIDTH + extra);
    for (const [i, road] of l.roads.entries()) { trace([path[Math.round(l.figure.entries[i] * path.length) % path.length], ...road], false); stroke(color, ROAD_WIDTH + extra); }
    c.lineCap = 'butt';
    trace([gate, { x: gate.x, y: top + 0.02 }], false); stroke(color, ROAD_WIDTH + extra);
    c.lineCap = 'round';
  }
  // Асфальт фигуры светлее посередине, где его разгладили шаги
  trace(path); stroke('rgb(255 255 255 / .045)', ROAD_WIDTH * 0.62); stroke('rgb(255 255 255 / .045)', ROAD_WIDTH * 0.32);
  // Островок повторяет форму фигуры
  trace(normalized(level.figure).map((p) => ({ x: center.x + p.x * 1.6, y: center.y + p.y * 0.66 })));
  stroke(theme.edge, 0.44); stroke(CURB, 0.28);
  c.fillStyle = EMBLEM[level.figure]; c.fill();
  // Свет сверху, тень снизу: островок кажется выпуклым
  c.save(); c.clip();
  fade(center.x - 3, center.y - 1, 6, 2, 'rgb(255 255 255 / .38)', 'rgb(40 20 80 / .16)');
  c.restore();
  decorate(c, level.figure, center);

  // Зебра через проезд ведёт от прохода к остановкам
  for (let k = -2; k <= 2; k++) rect(center.x + k * 0.42 - 0.12, top + 0.06, 0.24, 0.8, LINE);

  // Места остановки: рамка, жёлтый край и надпись
  // Место чайки не нарисовано: оно появляется, только когда чайка несёт машину
  l.stops.forEach((p, i) => { if (i !== level.stops) paintStop(c, p.x, p.y, i < level.stops ? 'usual' : 'closed'); });
  // Полосы движения
  const lineZ = (l.outZ + l.laneZ) / 2;
  c.setLineDash([0.45, 0.4]); c.lineCap = 'butt';
  for (const side of [-1, 1]) {
    const inner = center.x + side * (level.stops + (side < 0 ? 0.3 : 2.3)), outer = side < 0 ? x0 : x1;
    c.beginPath(); c.moveTo(inner, lineZ); c.lineTo(outer, lineZ); stroke(LINE, 0.07);
  }
  c.setLineDash([]);

  shadows(c);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x0 + W / 2, 0, z0 + H / 2);
  // За краями поля дорога и стоянка продолжаются теми же цветами
  const FAR = 60;
  const extend = (ax: number, az: number, bx: number, bz: number, color: string, y: number) => {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(bx - ax, bz - az), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    plane.position.set((ax + bx) / 2 - mesh.position.x, mesh.position.z - (az + bz) / 2, y);
    mesh.add(plane);
  };
  extend(-FAR, top - 0.78, FAR, top - 0.1, PAVING, -0.03);
  extend(-FAR, top - 0.1, FAR, bottom + 0.05, CURB, -0.025);
  extend(-FAR, top, FAR, bottom, ASPHALT, -0.02);
  extend(-FAR, bottom + 0.05, FAR, FAR, theme.lot, -0.015);
  return mesh;
}


/** Место остановки: обычное, золотое для чайки или ещё закрытое с плюсом */
function paintStop(c: CanvasRenderingContext2D, x: number, z: number, kind: 'usual' | 'closed') {
  const edge = LINE;
  c.save();
  c.translate(x, z); c.rotate(-TILT);
  if (kind === 'closed') c.globalAlpha = 0.75;
  c.beginPath(); c.roundRect(-0.76, -1.5, 1.52, 3, 0.2); c.fillStyle = '#565d75'; c.fill();
  if (kind === 'closed') c.setLineDash([0.26, 0.2]);
  c.strokeStyle = edge; c.lineWidth = 0.07; c.stroke();
  c.setLineDash([]);
  if (kind === 'closed') {
    c.fillStyle = '#5fd68a';
    c.beginPath(); c.roundRect(-0.36, -0.1, 0.72, 0.2, 0.08); c.roundRect(-0.1, -0.36, 0.2, 0.72, 0.08); c.fill();
  } else {
    c.beginPath(); c.moveTo(-0.56, -1.5); c.lineTo(0.56, -1.5); c.strokeStyle = '#ffc928'; c.lineWidth = 0.13; c.stroke();
    c.rotate(-Math.PI / 2);
    c.font = '800 0.62px Rubik, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#7d859e'; c.fillText('BUS', 0, 0.03);
  }
  c.restore();
}

/** Открытая дополнительная остановка ложится поверх закрытой */
export function openedStop(at: Pt): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const canvas = document.createElement('canvas'), W = 1.7, H = 3.2;
  canvas.width = W * PX; canvas.height = H * PX;
  const c = canvas.getContext('2d')!;
  c.scale(PX, PX);
  // Наклон задаёт сама плоскость, поэтому здесь место рисуется прямо
  c.translate(W / 2, H / 2); c.rotate(TILT);
  paintStop(c, 0, 0, 'usual');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false }));
  mesh.rotation.set(-Math.PI / 2, 0, TILT);
  mesh.position.set(at.x, 0.01, at.y);
  return mesh;
}

/** Пара деталей на островке, чтобы фигура узнавалась */
function decorate(c: CanvasRenderingContext2D, shape: ShapeName, { x, y }: Pt) {
  const dot = (dx: number, dy: number, r: number, color: string) => { c.beginPath(); c.arc(x + dx, y + dy, r, 0, 7); c.fillStyle = color; c.fill(); };
  const box = (dx: number, dy: number, w: number, h: number, color: string) => { c.beginPath(); c.roundRect(x + dx, y + dy, w, h, 0.12); c.fillStyle = color; c.fill(); };
  const DARK = '#3d4460';
  if (shape === 'camera') { dot(0, 0.15, 0.68, CURB); dot(0, 0.15, 0.5, DARK); dot(-0.15, 0, 0.14, CURB); box(1.5, -0.3, 0.45, 0.3, CURB); }
  if (shape === 'bus') for (const dx of [-1.75, -0.85, 0.05, 0.95]) box(dx, -0.75, 0.7, 0.62, CURB);
  if (shape === 'car') { box(-0.95, -0.85, 0.8, 0.55, CURB); box(0.05, -0.85, 0.8, 0.55, CURB); }
  if (shape === 'circle') { dot(0, 0, 0.8, CURB); dot(0, 0, 0.64, '#2f9fd6'); dot(0, 0, 0.24, CURB); }
  if (shape === 'square') { dot(0, 0, 0.75, CURB); for (let k = 0; k < 6; k++) dot(Math.cos(k * 1.047) * 0.38, Math.sin(k * 1.047) * 0.38, 0.23, '#ff9fc0'); dot(0, 0, 0.22, '#ffd447'); }
  if (shape === 'heart') { dot(-1.1, -0.45, 0.24, CURB); dot(-0.72, -0.68, 0.12, CURB); }
  if (shape === 'diamond') { c.beginPath(); c.moveTo(x - 1.1, y); c.lineTo(x, y - 0.53); c.lineTo(x + 1.1, y); c.lineTo(x, y + 0.53); c.closePath(); c.fillStyle = CURB; c.fill(); }
}
