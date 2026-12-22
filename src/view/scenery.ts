import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../core/random';
import type { Level } from '../core/types';
import type { Layout } from './layout';
import { glossy } from './light';
import { SHADOW } from './shadows';
import type { Theme } from './theme';

const box = (x: number, y: number, z: number, l: number, h: number, w: number) => new THREE.BoxGeometry(l, h, w).translate(x, y, z);

/** Павильон остановки: крыша, задняя стенка, скамейка. Открыт в сторону проезда. */
const SHELTER = {
  frame: mergeGeometries([
    ...[-0.8, 0.8].flatMap((x) => [box(x, 0.45, -0.28, 0.06, 0.9, 0.06), box(x, 0.45, 0.3, 0.06, 0.9, 0.06)]),
    box(0, 0.93, 0, 1.86, 0.07, 0.86),
  ]),
  glass: mergeGeometries([box(0, 0.98, 0, 1.7, 0.05, 0.7), box(0, 0.5, -0.3, 1.5, 0.62, 0.03)]),
  wood: mergeGeometries([box(0, 0.27, -0.06, 1.25, 0.06, 0.26), box(-0.45, 0.13, -0.06, 0.07, 0.26, 0.2), box(0.45, 0.13, -0.06, 0.07, 0.26, 0.2)]),
};

/** Табличка с автобусом */
function signTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2467ee'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#ffffff';
  g.beginPath(); g.roundRect(26, 20, 76, 78, 14); g.fill();
  g.fillRect(34, 92, 16, 18); g.fillRect(78, 92, 16, 18);
  g.fillStyle = '#2467ee';
  g.beginPath(); g.roundRect(35, 34, 58, 32, 6); g.fill();
  g.beginPath(); g.arc(42, 82, 6, 0, 7); g.arc(86, 82, 6, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Scenery {
  readonly group = new THREE.Group();
  private spots: { x: number; z: number; rx: number; rz: number; box?: boolean }[] = [];
  private owned: { dispose(): void }[] = [];

  constructor(level: Level, l: Layout, theme: Theme) {
    const paint = (color: string) => {
      const m = new THREE.MeshLambertMaterial({ color });
      this.owned.push(m);
      return m;
    };
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, z: number) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, 0, z);
      this.group.add(mesh);
      return mesh;
    };

    // Павильоны по обе стороны от прохода
    const frame = paint('#f7f9fc'), glass = paint('#4f9ff5'), wood = paint('#c98a52');
    const shelters = [-1, 1].map((side) => ({ x: l.center.x + side * 4.85, z: 6.9 }));
    for (const s of shelters) { add(SHELTER.frame, frame, s.x, s.z); add(SHELTER.glass, glass, s.x, s.z); add(SHELTER.wood, wood, s.x, s.z); }

    for (const s of shelters) this.spots.push({ x: s.x + 0.3, z: s.z + 0.22, rx: 0.95, rz: 0.45, box: true });

    // Знаки остановки у прохода
    const texture = signTexture(), face = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
    const pole = new THREE.CylinderGeometry(0.035, 0.035, 1.1, 6).translate(0, 0.55, 0);
    const plate = new THREE.PlaneGeometry(0.56, 0.56).rotateX(-0.9).translate(0, 1.25, 0.02);
    this.owned.push(texture, face, pole, plate);
    for (const side of [-1, 1]) { add(pole, frame, l.center.x + side * 1.62, 7.5); add(plate, face, l.center.x + side * 1.62, 7.5); }

    // Деревья и кусты там, где нет дорог
    const busy = [...l.roads.flat(), ...l.figure.path.filter((_, i) => i % 8 === 0).map((p) => ({ x: p.x + l.center.x, y: p.y + l.center.y }))];
    const r = rng(level.id * 77), trees: { x: number; z: number; s: number }[] = [];
    const free = (x: number, z: number, gap: number) =>
      busy.every((p) => Math.hypot(p.x - x, p.y - z) > gap && Math.hypot(p.x - x, p.y - z + 0.6) > gap)
      && shelters.every((s) => Math.abs(s.x - x) > 1.35 || Math.abs(s.z - z) > 1.1)
      && !(Math.abs(x - l.center.x) < 3.4 && Math.abs(z - l.center.y) < 2.1)
      && trees.every((t) => Math.hypot(t.x - x, t.z - z) > 0.85);
    for (let i = 0; i < 1600 && trees.length < 30; i++) {
      const x = l.center.x - 9 + r() * 18;
      const z = -4 + r() * 11;
      if (free(x, z, 1.62)) trees.push({ x, z, s: 0.75 + r() * 0.45 });
    }
    const trunk = new THREE.CylinderGeometry(0.07, 0.1, 0.5, 6).translate(0, 0.25, 0);
    const crown = mergeGeometries([
      new THREE.IcosahedronGeometry(0.46, 1).translate(0, 0.8, 0), new THREE.IcosahedronGeometry(0.32, 1).translate(0.27, 0.62, 0.14),
      new THREE.IcosahedronGeometry(0.31, 1).translate(-0.28, 0.65, 0.1), new THREE.IcosahedronGeometry(0.27, 1).translate(0.04, 1.14, -0.04),
    ]);
    // Снизу крона темнее, сверху светлее
    const at = crown.attributes.position, shade: number[] = [];
    for (let i = 0; i < at.count; i++) { const v = 0.74 + 0.34 * Math.min(1, Math.max(0, (at.getY(i) - 0.35) / 0.95)); shade.push(v, v, v * 0.98); }
    crown.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
    const leaves = glossy(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.28);
    this.owned.push(leaves);
    const m = new THREE.Matrix4(), tint = new THREE.Color();
    this.owned.push(trunk, crown);
    const trunks = new THREE.InstancedMesh(trunk, wood, trees.length), crowns = new THREE.InstancedMesh(crown, leaves, trees.length);
    trees.forEach((t, i) => {
      // Каждое третье растение без ствола: это куст
      const bush = i % 3 === 0;
      m.makeRotationY(r() * 6).scale(new THREE.Vector3(t.s, bush ? t.s * 0.7 : t.s, t.s)).setPosition(t.x, bush ? -0.3 : 0, t.z);
      trunks.setMatrixAt(i, m);
      crowns.setMatrixAt(i, m);
      this.spots.push({ x: t.x + SHADOW.x * t.s * 0.8, z: t.z + SHADOW.z * t.s * 0.8, rx: 0.52 * t.s, rz: 0.4 * t.s });
      crowns.setColorAt(i, tint.set(theme.leaves[Math.floor(r() * theme.leaves.length)]));
    });
    for (const mesh of [trunks, crowns]) { mesh.frustumCulled = false; this.group.add(mesh); this.owned.push(mesh); }
  }

  /** Неподвижные тени рисуются прямо на земле и в кадре ничего не стоят */
  paintShadows = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    for (const s of this.spots) {
      if (s.box) c.rect(s.x - s.rx, s.z - s.rz, s.rx * 2, s.rz * 2);
      else { c.moveTo(s.x + s.rx, s.z); c.ellipse(s.x, s.z, s.rx, s.rz, 0.35, 0, Math.PI * 2); }
    }
    c.globalAlpha = SHADOW.opacity;
    c.fillStyle = SHADOW.color;
    c.fill();
    c.globalAlpha = 1;
  };

  dispose() { for (const o of this.owned) o.dispose(); }
}
