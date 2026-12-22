import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { KINDS, LENGTH, type Kind, type Vehicle } from '../core/types';
import { glossy } from './light';
import { contactMesh, SHADOW, shadowMesh } from './shadows';

/** Красный, синий, жёлтый, зелёный, фиолетовый, оранжевый, розовый, бирюзовый, салатовый, бордовый */
export const COLORS = ['#ee2b35', '#2467ee', '#ffcb05', '#0f9a4a', '#8a35e0', '#ff7a12', '#ff7fc8', '#17c9c4', '#a6e01e', '#84143a'];

type Curve = [number, number][];
/** Плавная кривая через точки: наклон у каждой точки нулевой, поэтому изломов нет */
const along = (points: Curve, x: number) => {
  const i = Math.max(1, points.findIndex((p) => p[0] >= x)), last = points[points.length - 1];
  if (x >= last[0]) return last[1];
  const [x0, y0] = points[i - 1], [x1, y1] = points[i], t = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  return y0 + (y1 - y0) * t * t * (3 - 2 * t);
};

/**
 * Надутая оболочка вдоль машины: сечение круглое по углам, нос и корма закруглены.
 * `top` задаёт верх по длине, `soft` округлость сечения (2 овал, больше: ближе к коробке).
 */
function shell(from: number, to: number, bottom: number, top: Curve, half: number, { soft = 3.6, ends = 4, narrow = 0, steps = 11, ring = 14 } = {}) {
  const position: number[] = [], index: number[] = [], pow = (v: number, k: number) => Math.sign(v) * Math.abs(v) ** k;
  for (let i = 0; i <= steps; i++) {
    // К концам шаг мельче, чтобы скругление было гладким
    const t = Math.sin(((i / steps) * 2 - 1) * Math.PI / 2), x = from + ((to - from) * (t + 1)) / 2;
    const f = Math.max(0.02, (1 - Math.min(1, Math.abs(t)) ** ends) ** (1 / ends)), hi = along(top, x);
    const mid = (bottom + hi) / 2, h = ((hi - bottom) / 2) * (0.35 + 0.65 * f) * Math.min(1, f * 3);
    for (let k = 0; k < ring; k++) {
      const a = ((k + 0.5) / ring) * Math.PI * 2, y = pow(Math.sin(a), 2 / soft);
      position.push(x, mid + y * h, pow(Math.cos(a), 2 / soft) * half * f * (1 - narrow * (y + 1) / 2));
      if (i < steps) {
        const p = i * ring + k, q = i * ring + ((k + 1) % ring);
        index.push(p, p + ring, q, q, p + ring, q + ring);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Красит деталь целиком или по высоте: низ темнее верха, от этого кузов выглядит объёмнее */
function tone(g: THREE.BufferGeometry, color: string, shade: (y: number) => number = () => 1) {
  const p = g.attributes.position, c = new THREE.Color(color), out: number[] = [];
  for (let i = 0; i < p.count; i++) { const v = shade(p.getY(i)); out.push(c.r * v, c.g * v, c.b * v); }
  g.deleteAttribute('uv');
  g.setAttribute('color', new THREE.Float32BufferAttribute(out, 3));
  return g;
}

/** Круглая деталь: фара, фонарь, зеркало */
const bean = (x: number, y: number, z: number, l: number, h: number, w: number) => new THREE.SphereGeometry(0.5, 7, 5).scale(l, h, w).translate(x, y, z);

function arrow(x: number, y: number, length: number): THREE.BufferGeometry {
  const s = new THREE.Shape(), a = length / 2, w = Math.min(0.085, length * 0.11), h = Math.min(0.25, length * 0.33), n = Math.min(0.29, length * 0.42);
  s.moveTo(-a, -w); s.lineTo(a - n, -w); s.lineTo(a - n, -h); s.lineTo(a, 0); s.lineTo(a - n, h); s.lineTo(a - n, w); s.lineTo(-a, w); s.closePath();
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2).translate(x, y, 0);
}

const WHITE = '#ffffff', RED = '#ff2436', LAMP = '#fff6cf', GLASS = '#3c4568', TYRE = '#232840', RIM = '#c9d1e2', CHROME = '#e3e8f2';

/** Модель смотрит вдоль +x. Части: кузов цвета машины, стёкла и колёса, огни, стрелка. */
function model(kind: Kind) {
  const L = LENGTH[kind] / 2 - 0.04, H = 0.42;
  const paint: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [], light: THREE.BufferGeometry[] = [];
  let mark: THREE.BufferGeometry;
  const body = (g: THREE.BufferGeometry, lo = 0.1, hi = 0.75) => paint.push(tone(g, WHITE, (y) => 0.66 + 0.34 * Math.min(1, Math.max(0, (y - lo) / (hi - lo)))));
  const roof = (g: THREE.BufferGeometry) => paint.push(tone(g, WHITE));
  const glass = (g: THREE.BufferGeometry) => dark.push(tone(g, GLASS));
  const chrome = (x: number, y: number, z: number, l: number, h: number, w: number) => dark.push(tone(new THREE.BoxGeometry(l, h, w).translate(x, y, z), CHROME));
  const wheels = (axle: number, r: number, shift = 0) => {
    for (const x of [shift - axle, shift + axle]) for (const z of [-1, 1]) {
      dark.push(tone(new THREE.CylinderGeometry(r, r, 0.17, 11).rotateX(Math.PI / 2).translate(x, r, z * (H - 0.06)), TYRE));
      dark.push(tone(new THREE.CircleGeometry(r * 0.55, 9).rotateY(z > 0 ? 0 : Math.PI).translate(x, r, z * (H + 0.032)), RIM));
    }
  };
  /** Фары спереди, красные фонари сзади */
  const lamps = (front: number, rear: number, tall = 0.16) => {
    for (const z of [-1, 1]) {
      light.push(tone(bean(L - 0.02, front, z * 0.29, 0.1, 0.15, 0.17), LAMP));
      light.push(tone(new THREE.BoxGeometry(0.08, tall, 0.13).translate(-L + 0.01, rear, z * 0.32), RED));
    }
  };
  /** Стойки между окнами */
  const pillars = (at: number[], top: number, half: number, narrow: number) => {
    for (const x of at) body(shell(x - 0.04, x + 0.04, 0.66, [[-L, top], [L, top]], half, { soft: 7, ends: 9, steps: 2, ring: 10, narrow }));
  };
  if (kind === 0) {
    // Такси в духе старых седанов: длинный капот, отдельный багажник, угловатый салон, хром и шашечки
    wheels(L * 0.6, 0.2, -0.02);
    body(shell(-L, L, 0.15, [[-L, 0.58], [-L * 0.5, 0.62], [L * 0.4, 0.62], [L, 0.57]], H, { soft: 6, ends: 9 }));
    // Рёбра вдоль крыльев
    for (const z of [-1, 1]) roof(shell(-L * 0.99, L * 0.99, 0.52, [[-L, 0.66], [L, 0.65]], 0.05, { soft: 3, ends: 10, steps: 4, ring: 6 }).translate(0, 0, z * (H - 0.065)));
    glass(shell(-L * 0.62, L * 0.32, 0.5, [[-L * 0.62, 0.72], [-L * 0.42, 1], [L * 0.08, 1], [L * 0.32, 0.72]], H * 0.9, { soft: 6, narrow: 0.17, ends: 9, steps: 9, ring: 12 }));
    roof(shell(-L * 0.47, L * 0.13, 0.94, [[-L, 1.05], [L, 1.05]], H * 0.77, { soft: 4, ends: 7, steps: 8, ring: 12 }));
    pillars([-L * 0.17], 1, H * 0.905, 0.165);
    for (const z of [-1, 1]) {
      for (let i = 0; i < 9; i++) dark.push(tone(new THREE.BoxGeometry(0.1, 0.09, 0.02).translate(-0.4 + i * 0.1, 0.46, z * (H + 0.005)), i % 2 ? '#ffffff' : '#1d2136'));
      chrome(0, 0.34, z * (H + 0.002), L * 1.7, 0.03, 0.02);
    }
    // Бамперы и решётка
    for (const side of [-1, 1]) chrome(side * (L + 0.005), 0.27, 0, 0.09, 0.09, H * 2.02);
    chrome(L - 0.005, 0.44, 0, 0.05, 0.15, 0.36);
    for (const z of [-0.12, -0.04, 0.04, 0.12]) dark.push(tone(new THREE.BoxGeometry(0.02, 0.11, 0.03).translate(L + 0.025, 0.44, z), GLASS));
    lamps(0.45, 0.48, 0.2);
    // Табличка прячется вместе со стрелкой: на остановке на её месте лежит число
    mark = mergeGeometries([tone(shell(-L * 0.17 - 0.13, -L * 0.17 + 0.13, 1.03, [[-L, 1.24], [L, 1.24]], 0.3, { soft: 6, ends: 8, steps: 5, ring: 10 }), '#ffd21f'), tone(arrow(L * 0.65, 0.632, 0.54), WHITE)]);
  } else if (kind === 1) {
    // Минивэн: короткий капот, ровная длинная крыша с рейлингами
    wheels(L * 0.62, 0.21);
    body(shell(-L, L, 0.14, [[-L, 0.72], [L * 0.45, 0.72], [L, 0.6]], H * 1.02, { soft: 5.5, ends: 8 }));
    glass(shell(-L * 0.96, L * 0.74, 0.55, [[-L * 0.96, 1.14], [L * 0.36, 1.16], [L * 0.74, 0.76]], H * 0.97, { soft: 5.5, narrow: 0.12, ends: 9, steps: 9, ring: 12 }));
    roof(shell(-L * 0.93, L * 0.46, 1.02, [[-L, 1.25], [L, 1.25]], H * 0.88, { soft: 4.5, ends: 8, steps: 7, ring: 12 }));
    pillars([-L * 0.34, L * 0.14], 1.14, H * 0.99, 0.11);
    for (const z of [-1, 1]) chrome(-L * 0.24, 1.275, z * H * 0.68, L * 1.1, 0.035, 0.03);
    for (const side of [-1, 1]) chrome(side * (L + 0.002), 0.27, 0, 0.07, 0.08, H * 1.9);
    lamps(0.47, 0.72, 0.28);
    mark = arrow(-L * 0.24, 1.262, 0.95);
  } else if (kind === 2) {
    // Микроавтобус: высокий, со скошенным лобовым стеклом
    wheels(L * 0.62, 0.22);
    body(shell(-L, L, 0.14, [[-L, 0.82], [L * 0.6, 0.82], [L, 0.68]], H * 1.04, { soft: 6.5, ends: 10 }));
    glass(shell(-L * 0.98, L * 0.91, 0.58, [[-L * 0.98, 1.3], [L * 0.6, 1.32], [L * 0.91, 0.86]], H, { soft: 6.5, narrow: 0.08, ends: 11, steps: 9, ring: 12 }));
    roof(shell(-L * 0.965, L * 0.68, 1.18, [[-L, 1.43], [L, 1.43]], H * 0.94, { soft: 5, ends: 10, steps: 7, ring: 12 }));
    pillars([-L * 0.52, -L * 0.1, L * 0.32], 1.31, H * 1.015, 0.075);
    for (const side of [-1, 1]) chrome(side * (L + 0.002), 0.27, 0, 0.07, 0.09, H * 1.95);
    lamps(0.48, 0.8, 0.32);
    mark = arrow(-L * 0.14, 1.443, 1.25);
  } else {
    // Автобус: длинный, с поясом окон и двумя люками
    wheels(L * 0.64, 0.23);
    body(shell(-L, L, 0.14, [[-L, 0.86], [L, 0.86]], H * 1.06, { soft: 7, ends: 14 }));
    glass(shell(-L * 0.988, L * 0.99, 0.6, [[-L, 1.38], [L, 1.38]], H * 1.02, { soft: 7, narrow: 0.05, ends: 14, steps: 7, ring: 12 }));
    roof(shell(-L * 0.985, L * 0.96, 1.24, [[-L, 1.53], [L, 1.53]], H * 0.99, { soft: 5.5, ends: 13, steps: 7, ring: 12 }));
    pillars([-3, -2, -1, 0, 1, 2, 3].map((i) => i * L * 0.27), 1.37, H * 1.035, 0.045);
    for (const x of [-L * 0.7, L * 0.68]) light.push(tone(shell(x - 0.17, x + 0.17, 1.46, [[-L, 1.58], [L, 1.58]], 0.2, { soft: 6, ends: 8, steps: 5, ring: 8 }), '#eef2fa'));
    for (const side of [-1, 1]) chrome(side * (L + 0.002), 0.28, 0, 0.07, 0.1, H * 2);
    lamps(0.48, 0.84, 0.34);
    mark = arrow(0, 1.543, 1.35);
  }
  return [mergeGeometries(paint), mergeGeometries(dark), mergeGeometries(light), kind === 0 ? mark : tone(mark, WHITE)];
}

/** Надпись на табличке такси */
let sign: { geometry: THREE.BufferGeometry; material: THREE.MeshBasicMaterial } | null = null;
function taxiSign() {
  if (sign) return sign;
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = 192; c.height = 80;
  g.fillStyle = '#ffd21f'; g.fillRect(0, 0, 192, 80);
  g.fillStyle = '#1d2136'; g.font = '800 62px Rubik, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('TAXI', 96, 44, 176);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const L = LENGTH[0] / 2 - 0.04;
  // Читается, если смотреть вслед машине
  sign = { geometry: new THREE.PlaneGeometry(0.54, 0.215).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2).translate(-L * 0.17, 1.247, 0), material: new THREE.MeshBasicMaterial({ map, toneMapped: false }) };
  return sign;
}

const models = KINDS.map(model);
/** Номер стрелки среди частей модели. Насколько машина шире, когда стоит на остановке. */
const ARROW = 3, PARKED_WIDER = 0.3;
/** Из скольких следов складывается тень */
const TRACE = 6;
/** Высота крыши, от неё зависит длина тени */
export const HEIGHT = [1.05, 1.25, 1.43, 1.53];
/** Середина крыши: сюда ложится число */
export const ROOF = KINDS.map((k) => [-0.17, -0.24, -0.14, 0][k] * (LENGTH[k] / 2 - 0.04));

/** Все машины одного вида рисуются несколькими вызовами, сколько бы их ни было */
export class Fleet {
  readonly group = new THREE.Group();
  private shadow: THREE.InstancedMesh;
  /** Мягкое затемнение прямо под кузовом */
  private contact: THREE.InstancedMesh;
  private meshes = new Map<Kind, THREE.InstancedMesh[]>();
  private slot: { kind: Kind; n: number; color: THREE.Color }[];
  private m = new THREE.Matrix4();
  private t = new THREE.Matrix4();
  private shrink = new THREE.Matrix4();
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
        glossy(new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: '#5a5a5a' }), 0.3),
        glossy(new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: '#8d98c5' }), 0.6),
        new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
        new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      ];
      const parts = [...models[kind]];
      if (kind === 0) { parts.push(taxiSign().geometry); materials.push(taxiSign().material); }
      const list = parts.map((g, i) => {
        const mesh = new THREE.InstancedMesh(g, materials[i], count[kind]);
        mesh.frustumCulled = false;
        this.group.add(mesh);
        return mesh;
      });
      this.meshes.set(kind, list);
    }
    this.shadow = shadowMesh(vehicles.length * TRACE, 0.6);
    this.contact = contactMesh(vehicles.length);
    this.group.add(this.shadow, this.contact);
    vehicles.forEach((_, i) => this.paint(i, 0));
  }

  /** `parked` от 0 до 1: машина становится шире, стрелка прячется */
  place(i: number, x: number, z: number, angle: number, scale: number, squash = 1, y = 0, parked = 0) {
    const { kind, n } = this.slot[i];
    this.q.setFromAxisAngle(this.up, -angle);
    this.m.compose(this.p.set(x, y, z), this.q, this.s.set(scale * (1 + parked * 0.04), scale * squash, scale * (1 + parked * PARKED_WIDER)));
    this.meshes.get(kind)!.forEach((mesh, k) => {
      // На остановке вместо стрелки и таблички видно число, поэтому они прячутся
      if (k >= ARROW && parked) mesh.setMatrixAt(n, this.t.copy(this.m).multiply(this.shrink.makeScale(1 - parked, 1, 1 - parked)));
      else mesh.setMatrixAt(n, this.m);
      mesh.instanceMatrix.needsUpdate = true;
    });
    // Несколько следов от колёс до крыши складываются в одну вытянутую тень
    const long = LENGTH[kind] * 0.96 * scale, wide = 0.8 * scale * (1 + parked * PARKED_WIDER);
    for (let k = 0; k < TRACE; k++) {
      const h = y + (k / (TRACE - 1)) * HEIGHT[kind] * scale;
      this.m.compose(this.p.set(x + SHADOW.x * h, 0.03, z + SHADOW.z * h), this.q, this.s.set(long, 1, wide));
      this.shadow.setMatrixAt(i * TRACE + k, this.m);
    }
    const lifted = 1 + y * 0.25;
    this.contact.setMatrixAt(i, this.m.compose(this.p.set(x, 0.035, z), this.q, this.s.set(long * 1.22 * lifted, 1, wide * 1.5 * lifted)));
    this.shadow.instanceMatrix.needsUpdate = this.contact.instanceMatrix.needsUpdate = true;
  }

  hide(i: number) { this.place(i, 0, -500, 0, 0.0001); }

  recolor(i: number, color: number) { this.slot[i].color.set(COLORS[color]); this.paint(i, 0); }

  /** `flash` от 0 до 1 высветляет кузов */
  paint(i: number, flash: number) {
    const { kind, n, color } = this.slot[i], mesh = this.meshes.get(kind)![0];
    mesh.setColorAt(n, this.tint.copy(color).lerp(this.white, flash));
    mesh.instanceColor!.needsUpdate = true;
  }

  dispose() { for (const list of this.meshes.values()) for (const m of list) { if (m.material !== sign?.material) (m.material as THREE.Material).dispose(); m.dispose(); }
    this.contact.geometry.dispose(); (this.contact.material as THREE.MeshBasicMaterial).map!.dispose(); (this.contact.material as THREE.Material).dispose(); this.contact.dispose();
    this.shadow.geometry.dispose(); (this.shadow.material as THREE.Material).dispose(); this.shadow.dispose();
  }
}
