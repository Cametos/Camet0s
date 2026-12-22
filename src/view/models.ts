import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LENGTH, type Kind } from '../core/types';

export const COLORS = ['#ea3943', '#2a78f0', '#ffc400', '#17a558', '#9440e0', '#ff86c8', '#29c5e6'];

function slab(length: number, width: number, height: number, y: number, radius: number, x = 0, z = 0): THREE.BufferGeometry {
  const s = new THREE.Shape(), a = length / 2, b = width / 2, r = Math.min(radius, a, b);
  s.moveTo(-a + r, -b);
  s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r);
  s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b);
  s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r);
  s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b);
  const g = new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: false, curveSegments: 4 });
  g.rotateX(-Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

function arrow(length: number, y: number): THREE.BufferGeometry {
  const s = new THREE.Shape(), a = length / 2, w = 0.09, h = 0.27, n = 0.32;
  s.moveTo(-a, -w); s.lineTo(a - n, -w); s.lineTo(a - n, -h); s.lineTo(a, 0);
  s.lineTo(a - n, h); s.lineTo(a - n, w); s.lineTo(-a, w); s.closePath();
  const g = new THREE.ShapeGeometry(s).toNonIndexed();
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

/** Машина смотрит вдоль +x, как направление 0 */
function vehicle(kind: Kind) {
  const L = LENGTH[kind] - 0.06, W = 0.94;
  const base = 0.12, body = [0.34, 0.42, 0.5][kind], glass = [0.22, 0.26, 0.3][kind], roof = 0.09;
  const cabin = [L * 0.6, L * 0.8, L * 0.95][kind], cx = [-L * 0.07, -L * 0.07, 0][kind];
  const y1 = base + body, y2 = y1 + glass;
  const wheels = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => slab(0.34, 0.14, 0.26, 0, 0.08, sx * L * 0.3, sz * (W / 2 - 0.03))));
  const lamps = [-1, 1].map((sz) => slab(0.06, 0.2, 0.12, base + body * 0.45, 0.02, L / 2, sz * W * 0.3));
  return {
    paint: mergeGeometries([slab(L, W, body, base, 0.2), slab(cabin, W * 0.86, roof, y2, 0.16, cx)]),
    dark: mergeGeometries([slab(cabin * 0.98, W * 0.83, glass, y1, 0.15, cx), ...wheels]),
    light: mergeGeometries([...lamps, arrow(Math.min(cabin * 0.82, 1.5), y2 + roof + 0.012).translate(cx, 0, 0)]),
  };
}

const kinds = ([0, 1, 2] as Kind[]).map(vehicle);
const dark = new THREE.MeshLambertMaterial({ color: '#2c2f45' });
const light = new THREE.MeshBasicMaterial({ color: '#ffffff' });

export function buildVehicle(kind: Kind, color: number) {
  const paint = new THREE.MeshLambertMaterial({ color: COLORS[color] });
  const group = new THREE.Group();
  const body = new THREE.Mesh(kinds[kind].paint, paint);
  body.castShadow = true;
  group.add(body, new THREE.Mesh(kinds[kind].dark, dark), new THREE.Mesh(kinds[kind].light, light));
  return { group, paint };
}

/** Все человечки рисуются двумя вызовами: туловища и головы */
export class Crowd {
  readonly group = new THREE.Group();
  private body: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private tint = COLORS.map((c) => new THREE.Color(c));
  private skin = ['#ffd9b8', '#e8b088', '#a86b43', '#ffcfa3'].map((c) => new THREE.Color(c));
  private n = 0;
  constructor(max: number) {
    const torso = new THREE.CapsuleGeometry(0.17, 0.24, 3, 10).translate(0, 0.3, 0);
    const skull = new THREE.SphereGeometry(0.135, 12, 8).translate(0, 0.67, 0);
    this.body = new THREE.InstancedMesh(torso, new THREE.MeshLambertMaterial(), max);
    this.head = new THREE.InstancedMesh(skull, new THREE.MeshLambertMaterial(), max);
    this.body.castShadow = true;
    for (const mesh of [this.body, this.head]) {
      mesh.frustumCulled = false;
      mesh.setColorAt(0, this.tint[0]);
      this.group.add(mesh);
    }
  }
  begin() { this.n = 0; }
  add(x: number, y: number, z: number, scale: number, color: number, id: number) {
    this.m.makeScale(scale, scale, scale).setPosition(x, y, z);
    this.body.setMatrixAt(this.n, this.m);
    this.head.setMatrixAt(this.n, this.m);
    this.body.setColorAt(this.n, this.tint[color]);
    this.head.setColorAt(this.n, this.skin[id % 4]);
    this.n++;
  }
  end() {
    for (const mesh of [this.body, this.head]) {
      mesh.count = this.n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }
  dispose() {
    for (const mesh of [this.body, this.head]) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); mesh.dispose(); }
  }
}
