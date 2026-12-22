import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Outfit } from '../pass';
import { COLORS } from './models';
import { rim } from './light';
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

/** Во сколько раз человечек шире и выше исходной модели */
const SIZE = 1.46, TALL = 2.75;
/** Голова вытягивается меньше тела, иначе она станет яйцом */
const HEAD = 0.66, HEAD_Y = 0.55;

/** Человечек смотрит вдоль +x: круглая голова плавно садится на тело каплей, руки и ноги короткие и пухлые */
function person(): THREE.BufferGeometry {
  const body = (y: number) => 0.8 + 0.2 * Math.min(1, Math.max(0, y / 0.42));
  const drop = [[0, 0.1], [0.085, 0.108], [0.155, 0.17], [0.165, 0.28], [0.125, 0.39], [0.08, 0.46]].map(([x, y]) => new THREE.Vector2(x, y));
  const parts = [part(new THREE.LatheGeometry(drop, 8), body), part(new THREE.SphereGeometry(0.182, 10, 7).scale(1, HEAD, 1).translate(0.008, HEAD_Y, 0), () => 1)];
  for (const side of [-1, 1]) {
    parts.push(part(new THREE.CapsuleGeometry(0.06, 0.05, 1, 6).translate(0.012, 0.085, side * 0.075), body, side * 0.7, 0.24));
    parts.push(part(new THREE.CapsuleGeometry(0.046, 0.075, 1, 5).rotateX(-side * 0.38).translate(0.015, 0.29, side * 0.168), () => 0.93, -side * 0.45, 0.4));
  }
  return mergeGeometries(parts).scale(SIZE, TALL, SIZE);
}

/** Наряды из пропуска. Они маленькие, чтобы цвет человечка был хорошо виден. */
function outfit(kind: Outfit): THREE.BufferGeometry {
  const y = HEAD_Y * TALL, tint = (g: THREE.BufferGeometry, color: string) => {
    const c = new THREE.Color(color), n = g.attributes.position.count;
    g.deleteAttribute('uv');
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    g.setAttribute('limb', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
    return g;
  };
  const parts = kind === 'cap'
    ? [
      tint(new THREE.CylinderGeometry(0.15, 0.165, 0.07, 8, 1).translate(0, y + 0.17, 0), '#ffffff'),
      tint(new THREE.ConeGeometry(0.14, 0.24, 8, 1).translate(0, y + 0.31, 0), '#e3202c'),
      tint(new THREE.IcosahedronGeometry(0.06, 0).translate(0, y + 0.45, 0), '#ffffff'),
    ]
    : [
      tint(new THREE.CylinderGeometry(0.17, 0.145, 0.12, 8, 1, true).translate(0, y + 0.23, 0), '#ffc400'),
      ...[0, 1, 2, 3].map((k) => tint(new THREE.ConeGeometry(0.05, 0.13, 4).translate(Math.cos(k * 1.571 + 0.785) * 0.155, y + 0.33, Math.sin(k * 1.571 + 0.785) * 0.155), '#ffdf5a')),
    ];
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

/** Вся толпа рисуется одним вызовом. Ноги и руки двигает видеокарта. */
export class Crowd {
  readonly mesh: THREE.InstancedMesh;
  readonly shadow: THREE.InstancedMesh;
  private hats = new Map<Outfit, THREE.InstancedMesh>();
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
    const material = this.material();

    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, this.tint[0]);
    this.array = this.mesh.instanceMatrix.array as Float32Array;
    this.shadow = shadowMesh(max, 1);
    this.shade = this.shadow.instanceMatrix.array as Float32Array;
    for (let i = 0; i < max; i++) this.shade.set([0.46 * SIZE, 0, 0.18 * SIZE, 0, 0, 1, 0, 0, -0.08 * SIZE, 0, 0.31 * SIZE, 0, 0, 0.03, 0, 1], i * 16);
  }

  private material() {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    material.onBeforeCompile = (shader) => {
      rim(shader, 0.32);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float limb;\nattribute vec2 motion;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.x += motion.x * limb;\ntransformed.y *= 1.0 + motion.y;');
    };
    return material;
  }

  /** Надеть наряд на всех. Шапки стоят там же, где головы, поэтому берут их же положение и движение. */
  wear(kind?: Outfit) {
    for (const m of this.hats.values()) m.visible = false;
    if (!kind) return;
    let hats = this.hats.get(kind);
    if (!hats) {
      const geometry = outfit(kind);
      geometry.setAttribute('motion', this.motion);
      hats = new THREE.InstancedMesh(geometry, this.material(), this.max);
      hats.instanceMatrix = this.mesh.instanceMatrix;
      hats.frustumCulled = false;
      hats.count = this.n;
      this.hats.set(kind, hats);
      this.mesh.add(hats);
    }
    hats.visible = true;
  }
  private drop(m: THREE.InstancedMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }

  begin() { this.n = 0; }

  /** `stride`: 1 шагает, 0 стоит и дышит */
  add(x: number, z: number, y: number, angle: number, phase: number, stride: number, breath: number, scale: number, color: number) {
    if (this.n >= this.max) return;
    const a = this.array, k = this.n * 16, c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
    a[k] = c; a[k + 1] = 0; a[k + 2] = s; a[k + 3] = 0;
    a[k + 4] = 0; a[k + 5] = scale; a[k + 6] = 0; a[k + 7] = 0;
    a[k + 8] = -s; a[k + 9] = 0; a[k + 10] = c; a[k + 11] = 0;
    a[k + 12] = x; a[k + 13] = y; a[k + 14] = z; a[k + 15] = 1;
    this.shade[k + 12] = x + SHADOW.x * 0.36 * TALL;
    this.shade[k + 14] = z + SHADOW.z * 0.36 * TALL;
    this.motion.setXY(this.n, Math.sin(phase) * stride * SIZE, stride * Math.abs(Math.cos(phase)) * 0.04 + (1 - stride) * Math.sin(breath) * 0.035);
    this.mesh.setColorAt(this.n++, this.tint[color]);
  }

  end() {
    this.mesh.count = this.shadow.count = this.n;
    for (const m of this.hats.values()) m.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = this.shadow.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.motion.needsUpdate = true;
  }

  dispose() {
    for (const m of [this.mesh, this.shadow, ...this.hats.values()]) this.drop(m);
  }
}
