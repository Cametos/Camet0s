import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { KINDS, LENGTH, type Kind, type Vehicle } from '../core/types';
import { SHADOW, shadowMesh } from './shadows';

/** Красный, синий, жёлтый, зелёный, фиолетовый, оранжевый, розовый, бирюзовый, салатовый, бордовый */
export const COLORS = ['#ee2b35', '#2467ee', '#ffcb05', '#0f9a4a', '#8a35e0', '#ff7a12', '#ff7fc8', '#17c9c4', '#a6e01e', '#84143a'];

/** Профиль сбоку, выдавленный на ширину машины со скруглёнными рёбрами. `taper` сужает верх. */
function profile(points: [number, number][], width: number, bevel: number, taper = 0): THREE.BufferGeometry {
  const s = new THREE.Shape();
  // Углы профиля скругляются дугами
  points.forEach(([x, y], i) => {
    const [px, py] = points[(i + points.length - 1) % points.length], [nx, ny] = points[(i + 1) % points.length];
    const cut = (ax: number, ay: number) => {
      const d = Math.hypot(ax - x, ay - y), k = Math.min(0.2, d * 0.46) / d;
      return [x + (ax - x) * k, y + (ay - y) * k] as const;
    };
    const a = cut(px, py), b = cut(nx, ny);
    if (i) s.lineTo(...a); else s.moveTo(...a);
    s.quadraticCurveTo(x, y, ...b);
  });
  s.closePath();
  const soft = bevel * 1.5, depth = width - 2 * soft;
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: soft, bevelSize: soft * 0.7, bevelOffset: -soft * 0.7, bevelSegments: 2, curveSegments: 3 });
  g.translate(0, 0, -depth / 2);
  if (taper) {
    const p = g.attributes.position, ys = points.map((q) => q[1]), lo = Math.min(...ys), hi = Math.max(...ys);
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * (1 - (taper * (p.getY(i) - lo)) / (hi - lo)));
  }
  return toCreasedNormals(g.deleteAttribute('uv'), 0.95);
}

const wheel = (x: number, z: number, r: number) =>
  new THREE.CylinderGeometry(r, r, 0.17, 14).rotateX(Math.PI / 2).translate(x, r, z).toNonIndexed().deleteAttribute('uv');
const block = (x: number, y: number, z: number, l: number, h: number, w: number) =>
  new THREE.BoxGeometry(l, h, w).translate(x, y, z).toNonIndexed().deleteAttribute('uv');

function arrow(x: number, y: number, length: number): THREE.BufferGeometry {
  const s = new THREE.Shape(), a = length / 2, w = Math.min(0.085, length * 0.11), h = Math.min(0.25, length * 0.33), n = Math.min(0.29, length * 0.42);
  s.moveTo(-a, -w); s.lineTo(a - n, -w); s.lineTo(a - n, -h); s.lineTo(a, 0); s.lineTo(a - n, h); s.lineTo(a - n, w); s.lineTo(-a, w); s.closePath();
  return new THREE.ShapeGeometry(s).toNonIndexed().rotateX(-Math.PI / 2).translate(x, y, 0).deleteAttribute('uv');
}

/** Модель смотрит вдоль +x. Кузов, тёмные детали (стёкла, колёса) и белые (фары, стрелка) идут отдельно. */
function model(kind: Kind) {
  const L = LENGTH[kind] / 2 - 0.05, W = 0.88;
  const paint: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [], light: THREE.BufferGeometry[] = [];
  const axle = L * 0.6, r = kind >= 3 ? 0.2 : 0.18;
  for (const x of [-axle, axle]) for (const z of [-1, 1]) dark.push(wheel(x, z * (W / 2 - 0.05), r));
  let nose = 0.42;
  if (kind === 0) {
    // Малолитражка: покатый капот, круглая кабина
    paint.push(profile([[-L, 0.14], [L, 0.14], [L, 0.4], [L * 0.55, 0.54], [-L * 0.8, 0.56], [-L, 0.42]], W, 0.1));
    dark.push(profile([[-L * 0.82, 0.5], [L * 0.5, 0.5], [L * 0.16, 0.82], [-L * 0.55, 0.82]], W * 0.9, 0.08, 0.2));
    paint.push(profile([[-L * 0.62, 0.78], [L * 0.2, 0.78], [L * 0.12, 0.89], [-L * 0.52, 0.89]], W * 0.76, 0.05));
    light.push(arrow(-L * 0.2, 0.9, 0.52));
  } else if (kind === 1) {
    // Минивэн: короткий нос, длинная крыша
    paint.push(profile([[-L, 0.14], [L, 0.14], [L, 0.44], [L * 0.72, 0.6], [-L, 0.62]], W, 0.1));
    dark.push(profile([[-L * 0.97, 0.56], [L * 0.7, 0.56], [L * 0.36, 0.94], [-L * 0.88, 0.94]], W * 0.94, 0.08, 0.14));
    paint.push(profile([[-L * 0.92, 0.9], [L * 0.4, 0.9], [L * 0.32, 1.02], [-L * 0.85, 1.02]], W * 0.84, 0.05));
    light.push(arrow(-L * 0.27, 1.03, 0.9));
  } else if (kind === 2) {
    // Пикап: кабина впереди, открытый кузов сзади
    paint.push(profile([[-L, 0.16], [L, 0.16], [L, 0.46], [L * 0.62, 0.58], [-L, 0.58]], W, 0.09));
    dark.push(profile([[L * 0.02, 0.54], [L * 0.6, 0.54], [L * 0.38, 0.9], [L * 0.06, 0.9]], W * 0.92, 0.07, 0.16));
    paint.push(profile([[L * 0.02, 0.86], [L * 0.4, 0.86], [L * 0.35, 0.97], [L * 0.05, 0.97]], W * 0.8, 0.04));
    dark.push(block(-L * 0.48, 0.6, 0, L * 0.86, 0.02, W * 0.72));
    for (const z of [-1, 1]) paint.push(block(-L * 0.48, 0.64, z * W * 0.42, L * 0.98, 0.16, 0.08));
    paint.push(block(-L * 0.95, 0.64, 0, 0.08, 0.16, W * 0.9));
    light.push(arrow(-L * 0.46, 0.62, 0.86));
    nose = 0.4;
  } else if (kind === 3) {
    // Микроавтобус: высокий, со скошенным носом и багажником на крыше
    paint.push(profile([[-L, 0.16], [L, 0.16], [L, 0.52], [L * 0.86, 0.68], [-L, 0.68]], W, 0.1));
    dark.push(profile([[-L * 0.985, 0.62], [L * 0.86, 0.62], [L * 0.62, 1.04], [-L * 0.95, 1.04]], W * 0.95, 0.07, 0.1));
    paint.push(profile([[-L * 0.98, 1], [L * 0.66, 1], [L * 0.58, 1.14], [-L * 0.93, 1.14]], W * 0.88, 0.06));
    for (const z of [-1, 1]) light.push(block(-L * 0.2, 1.17, z * W * 0.33, L * 1.2, 0.05, 0.05));
    light.push(arrow(-L * 0.2, 1.15, 1.15));
    nose = 0.44;
  } else {
    // Автобус: плоский нос, пояс окон, люки на крыше
    paint.push(profile([[-L, 0.16], [L, 0.16], [L, 0.72], [-L, 0.72]], W * 1.02, 0.1));
    dark.push(profile([[-L * 0.99, 0.66], [L * 0.995, 0.66], [L * 0.95, 1.1], [-L * 0.97, 1.1]], W * 0.98, 0.06, 0.05));
    paint.push(profile([[-L * 0.99, 1.06], [L * 0.97, 1.06], [L * 0.92, 1.24], [-L * 0.96, 1.24]], W * 0.96, 0.07));
    for (let i = -3; i <= 3; i++) paint.push(block(i * L * 0.27, 0.88, 0, 0.07, 0.4, W * 0.985));
    for (const x of [-L * 0.68, L * 0.66]) light.push(block(x, 1.26, 0, 0.36, 0.05, 0.42));
    light.push(arrow(0, 1.25, 1.35));
    nose = 0.46;
  }
  for (const z of [-1, 1]) light.push(block(L - 0.01, nose - 0.04, z * W * 0.31, 0.07, 0.12, 0.2));
  // Кузов чуть уже и выше, колёса остаются круглыми
  const SLIM = 0.85, TALL = 1.34, BASE = 0.2;
  const wheels = new Set(dark.slice(0, 4));
  for (const g of [...paint, ...dark, ...light]) {
    if (wheels.has(g)) g.scale(1, 1, SLIM);
    else g.translate(0, -BASE, 0).scale(1, TALL, SLIM).translate(0, BASE, 0);
  }
  return [paint, dark, light].map((parts) => {
    for (const g of parts) for (const name of Object.keys(g.attributes)) if (!['position', 'normal'].includes(name)) g.deleteAttribute(name);
    return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  });
}

const models = KINDS.map(model);
/** Из скольких следов складывается тень */
const TRACE = 6;
/** Высота крыши, от неё зависит длина тени */
export const HEIGHT = [1.12, 1.3, 1.23, 1.46, 1.6];

/** Тёмный текст читается на светлых цветах, белый на остальных */
export const darkText = (color: number) => ['#ffcb05', '#ff7fc8', '#17c9c4', '#a6e01e', '#ff7a12'].includes(COLORS[color]);

/** Все машины одного вида рисуются тремя вызовами, сколько бы их ни было */
export class Fleet {
  readonly group = new THREE.Group();
  private shadow: THREE.InstancedMesh;
  private meshes = new Map<Kind, THREE.InstancedMesh[]>();
  private slot: { kind: Kind; n: number; color: THREE.Color }[];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private tint = new THREE.Color();
  private white = new THREE.Color('#ffffff');
  private up = new THREE.Vector3(0, 1, 0);

  constructor(vehicles: Vehicle[]) {
    const count = KINDS.map(() => 0);
    this.slot = vehicles.map((v) => ({ kind: v.kind, n: count[v.kind]++, color: new THREE.Color(COLORS[v.color]) }));
    for (const kind of KINDS) {
      if (!count[kind]) continue;
      const materials = [
        new THREE.MeshPhongMaterial({ shininess: 28, specular: '#3a3a3a' }),
        new THREE.MeshPhongMaterial({ color: '#363d5e', shininess: 50, specular: '#59618a' }),
        new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      ];
      const list = models[kind].map((g, i) => {
        const mesh = new THREE.InstancedMesh(g, materials[i], count[kind]);
        mesh.frustumCulled = false;
        this.group.add(mesh);
        return mesh;
      });
      this.meshes.set(kind, list);
    }
    this.shadow = shadowMesh(vehicles.length * TRACE, 0.6);
    this.group.add(this.shadow);
    vehicles.forEach((_, i) => this.paint(i, 0));
  }

  place(i: number, x: number, z: number, angle: number, scale: number, squash = 1, y = 0) {
    const { kind, n } = this.slot[i];
    this.q.setFromAxisAngle(this.up, -angle);
    this.m.compose(this.p.set(x, y, z), this.q, this.s.set(scale, scale * squash, scale));
    for (const mesh of this.meshes.get(kind)!) { mesh.setMatrixAt(n, this.m); mesh.instanceMatrix.needsUpdate = true; }
    // Несколько следов от колёс до крыши складываются в одну вытянутую тень
    const long = LENGTH[kind] * 0.96 * scale, wide = 0.75 * scale;
    for (let k = 0; k < TRACE; k++) {
      const h = y + (k / (TRACE - 1)) * HEIGHT[kind] * scale;
      this.m.compose(this.p.set(x + SHADOW.x * h, 0.03, z + SHADOW.z * h), this.q, this.s.set(long, 1, wide));
      this.shadow.setMatrixAt(i * TRACE + k, this.m);
    }
    this.shadow.instanceMatrix.needsUpdate = true;
  }

  hide(i: number) { this.place(i, 0, -500, 0, 0.0001); }

  recolor(i: number, color: number) { this.slot[i].color.set(COLORS[color]); this.paint(i, 0); }

  /** `flash` от 0 до 1 высветляет кузов */
  paint(i: number, flash: number) {
    const { kind, n, color } = this.slot[i], mesh = this.meshes.get(kind)![0];
    mesh.setColorAt(n, this.tint.copy(color).lerp(this.white, flash));
    mesh.instanceColor!.needsUpdate = true;
  }

  dispose() { for (const list of this.meshes.values()) for (const m of list) { (m.material as THREE.Material).dispose(); m.dispose(); }
    this.shadow.geometry.dispose(); (this.shadow.material as THREE.Material).dispose(); this.shadow.dispose();
  }
}
