import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLORS } from './models';
import { SHADOW, shadowMesh } from './shadows';

/** Часть тела: оттенок общего цвета и размах шага (0 для неподвижных частей) */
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

/** Человечек смотрит вдоль +x: тело каплей, крупная голова, короткие руки и ноги. Их сотни, поэтому граней мало. */
function person(): THREE.BufferGeometry {
  const body = (y: number) => 0.66 + 0.34 * Math.min(1, Math.max(0, y / 0.42));
  const drop = [[0.1, 0.11], [0.148, 0.2], [0.135, 0.31], [0.055, 0.45]].map(([x, y]) => new THREE.Vector2(x, y));
  const parts = [part(new THREE.LatheGeometry(drop, 7), body), part(new THREE.SphereGeometry(0.158, 9, 6).translate(0.01, 0.56, 0), () => 1)];
  for (const side of [-1, 1]) {
    parts.push(part(new THREE.CylinderGeometry(0.045, 0.055, 0.18, 5, 1, true).translate(0.01, 0.09, side * 0.068), body, side * 0.85, 0.24));
    parts.push(part(new THREE.CylinderGeometry(0.034, 0.042, 0.17, 5, 1, true).rotateX(-side * 0.42).translate(0.01, 0.29, side * 0.155), () => 0.88, -side * 0.6, 0.4));
  }
  return mergeGeometries(parts);
}

/** Вся толпа рисуется одним вызовом. Ноги и руки двигает видеокарта. */
export class Crowd {
  readonly mesh: THREE.InstancedMesh;
  readonly shadow: THREE.InstancedMesh;
  private array: Float32Array;
  private shade: Float32Array;
  private motion: THREE.InstancedBufferAttribute;
  private tint = COLORS.map((c) => new THREE.Color(c));
  private n = 0;

  constructor(private max: number) {
    const geometry = person();
    // x: взмах ноги, y: вытягивание тела
    this.motion = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);
    geometry.setAttribute('motion', this.motion);
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float limb;\nattribute vec2 motion;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.x += motion.x * limb;\ntransformed.y *= 1.0 + motion.y;');
    };
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, this.tint[0]);
    this.array = this.mesh.instanceMatrix.array as Float32Array;
    this.shadow = shadowMesh(max, 1);
    this.shade = this.shadow.instanceMatrix.array as Float32Array;
    for (let i = 0; i < max; i++) this.shade.set([0.42, 0, 0.18, 0, 0, 1, 0, 0, -0.08, 0, 0.26, 0, 0, 0.03, 0, 1], i * 16);
  }

  begin() { this.n = 0; }

  /** `stride`: 1 шагает, 0 стоит и дышит */
  add(x: number, z: number, y: number, angle: number, phase: number, stride: number, breath: number, scale: number, color: number) {
    if (this.n >= this.max) return;
    const a = this.array, k = this.n * 16, c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
    a[k] = c; a[k + 1] = 0; a[k + 2] = s; a[k + 3] = 0;
    a[k + 4] = 0; a[k + 5] = scale; a[k + 6] = 0; a[k + 7] = 0;
    a[k + 8] = -s; a[k + 9] = 0; a[k + 10] = c; a[k + 11] = 0;
    a[k + 12] = x; a[k + 13] = y; a[k + 14] = z; a[k + 15] = 1;
    this.shade[k + 12] = x + SHADOW.x * 0.36;
    this.shade[k + 14] = z + SHADOW.z * 0.36;
    this.motion.setXY(this.n, Math.sin(phase) * stride, stride * Math.abs(Math.cos(phase)) * 0.06 + (1 - stride) * Math.sin(breath) * 0.035);
    this.mesh.setColorAt(this.n++, this.tint[color]);
  }

  end() {
    this.mesh.count = this.shadow.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = this.shadow.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.motion.needsUpdate = true;
  }

  dispose() {
    for (const m of [this.mesh, this.shadow]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }
  }
}
