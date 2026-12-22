import * as THREE from 'three';
import { outline, type Pt } from '../core/shapes';
import type { Level, ShapeName } from '../core/types';
import { FIELD, STOP_Z, type Layout } from './layout';

export const GROUND = '#f6d9b4';
const PX = 90, W = FIELD.width + 1, H = FIELD.height + 1;
const FILL: Record<ShapeName, string> = {
  circle: '#7fd0c4', heart: '#ff9db0', diamond: '#ffc95c', camera: '#a9b6f5', car: '#ffab7a', bus: '#8fd694', square: '#c9b3f2',
};

/** Вся разметка рисуется один раз в текстуру, поэтому в кадре это один прямоугольник */
export function paintGround(level: Level, l: Layout): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = W * PX;
  canvas.height = H * PX;
  const c = canvas.getContext('2d')!;
  c.fillStyle = GROUND;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.scale(PX, PX);
  c.translate(W / 2, 0.5);
  c.lineJoin = c.lineCap = 'round';

  const trace = (pts: Pt[]) => {
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.closePath();
  };
  const stroke = (color: string, width: number) => { c.strokeStyle = color; c.lineWidth = width; c.stroke(); };

  // Объездная дорога и проезд перед остановками
  const R = l.lot.ring, top = 11.1, bottom = l.lot.z + R;
  const ring = () => { c.beginPath(); c.roundRect(-R, top, 2 * R, bottom - top, 0.8); };
  const lane = (z: number) => { c.beginPath(); c.moveTo(-7, z); c.lineTo(7, z); };
  ring(); stroke('#e2b98a', 1.25); lane(7.45); stroke('#e2b98a', 1.25);
  ring(); stroke('#8d7f95', 1.05); lane(7.45); stroke('#8d7f95', 1.05);
  c.setLineDash([0.3, 0.35]);
  ring(); stroke('#f3e6d6', 0.06); lane(7.45); stroke('#f3e6d6', 0.06);
  c.setLineDash([]);

  // Остановки
  const half = 1.12, z0 = STOP_Z - 1.42, z1 = 11.1 - 0.5;
  for (const p of l.stops) {
    c.beginPath(); c.roundRect(p.x - half, z0, half * 2, z1 - z0, 0.28); c.fillStyle = '#5c5070'; c.fill();
    c.beginPath(); c.roundRect(p.x - half + 0.13, z0 + 0.13, half * 2 - 0.26, z1 - z0 - 0.26, 0.2); stroke('#ffe9a8', 0.07);
  }

  // Парковка
  const size = level.lotSize * l.lot.scale;
  trace(outline(level.lot).map((p) => ({ x: l.lot.x + p.x * size, y: l.lot.z + p.y * size })));
  stroke('#fffaf1', 0.62); stroke('#4b4160', 0.4);
  c.fillStyle = '#4b4160'; c.fill();

  // Дороги-фигуры
  l.roads.forEach((road, i) => {
    trace(road.path);
    c.fillStyle = FILL[level.roads[i].shape]; c.fill();
    stroke('#d9a873', 0.82); stroke('#fffaf1', 0.66);
    const q = road.queue;
    c.beginPath(); c.moveTo(q[0].x, road.path[0].y); c.lineTo(q[q.length - 1].x, q[q.length - 1].y);
    stroke('#fffaf1', 0.5);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0, H / 2 - 0.5);

  // Проезд продолжается за края поля: на широком экране видно, куда уезжают машины
  for (const [color, width, y] of [['#e2b98a', 1.29, -0.02], ['#8d7f95', 1.05, -0.01]] as const) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(90, width), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    strip.position.set(0, H / 2 - 0.5 - 7.45, y);
    mesh.add(strip);
  }
  return mesh;
}
