import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLORS } from './models';

/** Часть тела: цвет относительно цвета человечка и размах шага (0 для неподвижных частей) */
function part(g: THREE.BufferGeometry, shade: (y: number) => number, swing = 0, pivot = 0): THREE.BufferGeometry {
  const p = g.attributes.position, color: number[] = [], limb: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const v = shade(p.getY(i));
    color.push(v, v, v);
    limb.push(swing * Math.max(0, pivot - p.getY(i)));
  }
  g.deleteAttribute('uv');
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute('limb', new THREE.Float32BufferAttribute(limb, 1));
  return g;
}

/** Человечек смотрит вдоль +x: мягкое тело каплей, крупная голова с глазами, короткие руки и ноги */
function person(): THREE.BufferGeometry {
  const body = (y: number) => 0.68 + 0.32 * Math.min(1, Math.max(0, y / 0.42));
  const drop = [[0, 0.1], [0.1, 0.115], [0.145, 0.19], [0.142, 0.28], [0.105, 0.38], [0.06, 0.45]].map(([x, y]) => new THREE.Vector2(x, y));
  const parts = [
    part(new THREE.LatheGeometry(drop, 10), body),
    part(new THREE.SphereGeometry(0.155, 12, 8).translate(0.01, 0.56, 0), () => 1),
  ];
  for (const side of [-1, 1]) {
    parts.push(part(new THREE.CapsuleGeometry(0.05, 0.05, 2, 6).translate(0.01, 0.08, side * 0.068), body, side * 1.1, 0.22));
    parts.push(part(new THREE.CapsuleGeometry(0.038, 0.09, 2, 6).rotateX(-side * 0.45).translate(0.02, 0.29, side * 0.155), () => 0.9, -side * 0.6, 0.4));
    // Глаза чуть выше середины головы, чтобы их было видно сверху
    parts.push(part(new THREE.SphereGeometry(0.04, 6, 4).translate(0.128, 0.6, side * 0.06), () => 0.03));
  }
  return mergeGeometries(parts);
}

/** Вся толпа рисуется одним вызовом. Ноги и руки двигает видеокарта. */
export class Crowd {
  readonly mesh: THREE.InstancedMesh;
  /** Тень отбрасывает простая невидимая болванка: так видеокарте вдвое легче */
  readonly shadow: THREE.InstancedMesh;
  private array: Float32Array;
  private phase: THREE.InstancedBufferAttribute;
  private tint = COLORS.map((c) => new THREE.Color(c));
  private n = 0;

  constructor(private max: number) {
    const geometry = person();
    this.phase = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    geometry.setAttribute('phase', this.phase);
    const material = new THREE.MeshPhongMaterial({ shininess: 45, specular: '#333333', vertexColors: true });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float limb;\nattribute float phase;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.x += sin(phase) * limb;\ntransformed.y += abs(cos(phase)) * 0.035;');
    };
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.frustumCulled = false;
    this.shadow = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.12, 0.15, 0.66, 6).translate(0, 0.36, 0),
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), max,
    );
    this.shadow.instanceMatrix = this.mesh.instanceMatrix;
    this.shadow.frustumCulled = false;
    this.shadow.castShadow = true;
    this.mesh.setColorAt(0, this.tint[0]);
    this.array = this.mesh.instanceMatrix.array as Float32Array;
  }

  begin() { this.n = 0; }

  add(x: number, z: number, y: number, angle: number, phase: number, scale: number, color: number) {
    if (this.n >= this.max) return;
    const a = this.array, k = this.n * 16, c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
    a[k] = c; a[k + 1] = 0; a[k + 2] = s; a[k + 3] = 0;
    a[k + 4] = 0; a[k + 5] = scale; a[k + 6] = 0; a[k + 7] = 0;
    a[k + 8] = -s; a[k + 9] = 0; a[k + 10] = c; a[k + 11] = 0;
    a[k + 12] = x; a[k + 13] = y; a[k + 14] = z; a[k + 15] = 1;
    this.phase.setX(this.n, phase);
    this.mesh.setColorAt(this.n++, this.tint[color]);
  }

  end() {
    this.mesh.count = this.shadow.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.phase.needsUpdate = true;
  }

  dispose() {
    for (const m of [this.mesh, this.shadow]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }
  }
}
