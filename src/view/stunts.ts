import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLORS } from './models';

function tinted(g: THREE.BufferGeometry, color: string | ((x: number, y: number, z: number) => string)): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g, p = flat.attributes.position, out: number[] = [], c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    const mid = (get: (k: number) => number) => (get(i) + get(i + 1) + get(i + 2)) / 3;
    c.set(typeof color === 'string' ? color : color(mid((k) => p.getX(k)), mid((k) => p.getY(k)), mid((k) => p.getZ(k))));
    for (let k = 0; k < 3; k++) out.push(c.r, c.g, c.b);
  }
  flat.deleteAttribute('uv');
  flat.setAttribute('color', new THREE.Float32BufferAttribute(out, 3));
  return flat;
}

const disposeAll = (group: THREE.Group) => group.traverse((o) => {
  const m = o as THREE.Mesh;
  if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
});

/** Крыло из двух частей: плечо у тела и кончик, который машет с запозданием */
function wing(side: number, material: THREE.Material) {
  const panel = (length: number, w0: number, w1: number, color: string) => {
    const g = new THREE.BoxGeometry(length, 0.09, 1, 3, 1, 1).translate(length / 2, 0, 0), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * (w0 + (w1 - w0) * (p.getX(i) / length)) - 0.12 * (p.getX(i) / length));
    g.rotateY((-side * Math.PI) / 2);
    return tinted(g.toNonIndexed(), color);
  };
  const arm = new THREE.Mesh(panel(1.15, 0.85, 0.7, '#f2f5fa'), material), tip = new THREE.Group();
  const hand = new THREE.Mesh(mergeGeometries([panel(0.95, 0.7, 0.42, '#b9c4d6'), panel(0.4, 0.42, 0.12, '#3b4359').translate(0, 0, side * 0.95)]), material);
  hand.geometry.computeVertexNormals();
  arm.geometry.computeVertexNormals();
  tip.position.z = side * 1.15;
  tip.add(hand);
  const root = new THREE.Group();
  root.position.set(0.05, 0.12, side * 0.2);
  root.add(arm, tip);
  return { root, tip, side };
}

/** Чайка смотрит вдоль +x */
export class Gull {
  readonly group = new THREE.Group();
  private wings: ReturnType<typeof wing>[];

  constructor() {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const ball = (r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, color: string) =>
      tinted(new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz).translate(x, y, z), color);
    const body = new THREE.Mesh(mergeGeometries([
      ball(0.42, 1.75, 0.85, 0.9, 0, 0, 0, '#ffffff'),
      ball(0.31, 1.05, 1, 1, 0.78, 0.2, 0, '#ffffff'),
      ball(0.055, 1, 1, 1, 0.96, 0.32, 0.2, '#27304a'), ball(0.055, 1, 1, 1, 0.96, 0.32, -0.2, '#27304a'),
      tinted(new THREE.ConeGeometry(0.12, 0.42, 8).rotateZ(-Math.PI / 2 - 0.2).translate(1.22, 0.14, 0), '#ff9a1f'),
      tinted(new THREE.ConeGeometry(0.42, 0.8, 4).scale(1, 1, 0.9).rotateZ(-Math.PI / 2).scale(1, 0.18, 1).translate(-0.85, 0.02, 0), '#dfe5ef'),
      ...[-1, 1].map((s) => tinted(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 5).translate(0, -0.45, s * 0.17), '#ff9a1f')),
    ]), material);
    this.wings = [-1, 1].map((s) => wing(s, material));
    this.group.add(body, ...this.wings.map((w) => w.root));
    this.group.scale.setScalar(1.15);
  }

  /** `angle` на плоскости, `effort` от 0 до 1: насколько широко машет */
  pose(x: number, y: number, z: number, angle: number, time: number, effort: number) {
    const beat = Math.sin(time * 15);
    this.group.position.set(x, y + 0.45 - beat * 0.08, z);
    this.group.rotation.set(0, -angle, 0);
    for (const { root, tip, side } of this.wings) {
      root.rotation.x = -side * (0.12 + beat * 0.55 * effort);
      tip.rotation.x = -side * Math.sin(time * 15 - 0.9) * 0.6 * effort;
    }
  }

  dispose() { disposeAll(this.group); }
}

/** Шлагбаум перед очередью. Поднят, когда эта очередь заходит на фигуру. */
export class Barrier {
  readonly group = new THREE.Group();
  private boom = new THREE.Group();
  private lamp: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private lift = 0;

  constructor(at: { x: number; y: number; angle: number }) {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true }), L = 2.4;
    const stripes = tinted(new THREE.BoxGeometry(0.15, 0.15, L, 1, 1, 8).translate(0, 0, L / 2), (_x, _y, z) => (Math.floor((z / L) * 8) % 2 ? '#ffffff' : '#ee2b35'));
    this.boom.add(new THREE.Mesh(stripes, material));
    this.boom.position.set(0, 0.85, -L / 2 - 0.05);
    const post = new THREE.Mesh(tinted(new THREE.BoxGeometry(0.26, 1.05, 0.26).translate(0, 0.52, -L / 2 - 0.1), '#3d4460'), material);
    this.lamp = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), new THREE.MeshBasicMaterial());
    this.lamp.position.set(0, 1.2, -L / 2 - 0.1);
    this.group.add(post, this.boom, this.lamp);
    // Чуть впереди первого ряда, поперёк дороги
    this.group.position.set(at.x + Math.cos(at.angle) * 0.5, 0, at.y + Math.sin(at.angle) * 0.5);
    this.group.rotation.y = -at.angle;
  }

  open(yes: boolean, dt: number) {
    this.lift += ((yes ? 1 : 0) - this.lift) * Math.min(1, dt * 5);
    this.boom.rotation.x = -this.lift * 1.35;
    this.lamp.material.color.set(this.lift > 0.5 ? '#2ee07f' : '#ff3b46');
  }

  dispose() { disposeAll(this.group); }
}

/** Малярный валик во всю парковку с полосами всех цветов */
export class Roller {
  readonly group = new THREE.Group();
  private drum: THREE.Mesh;

  constructor() {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const L = 12.6, light = new THREE.Color(), n = COLORS.length;
    const paint = (_x: number, y: number, z: number, x = _x) => {
      const turn = (Math.atan2(z, y) / (2 * Math.PI) + 0.5) * 2, stripe = Math.floor((x / L + 0.5) * n + turn);
      return `#${light.set(COLORS[((stripe % n) + n) % n]).lerp(new THREE.Color('#ffffff'), 0.12).getHexString()}`;
    };
    this.drum = new THREE.Mesh(tinted(new THREE.CylinderGeometry(0.85, 0.85, L, 30, 40).rotateZ(Math.PI / 2), paint), material);
    const frame = new THREE.Mesh(mergeGeometries([
      tinted(new THREE.CylinderGeometry(0.1, 0.1, L + 0.9, 8).rotateZ(Math.PI / 2), '#e9edf5'),
      ...[-1, 1].map((s) => tinted(new THREE.CylinderGeometry(0.1, 0.1, 1.9, 8).rotateX(Math.PI / 2).translate(s * (L / 2 + 0.4), 0, -0.9), '#e9edf5')),
      tinted(new THREE.CylinderGeometry(0.1, 0.1, L + 0.9, 8).rotateZ(Math.PI / 2).translate(0, 0, -1.85), '#e9edf5'),
      tinted(new THREE.CylinderGeometry(0.26, 0.3, 2, 12).rotateX(Math.PI / 2).translate(0, 0, -2.8), '#2467ee'),
    ]), material);
    this.group.add(this.drum, frame);
  }

  pose(x: number, z: number) {
    this.group.position.set(x, 2.3, z);
    this.drum.rotation.x = z / 0.85;
  }

  dispose() { disposeAll(this.group); }
}
