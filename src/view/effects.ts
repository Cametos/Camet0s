import * as THREE from 'three';
import { COLORS } from './models';

interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; color: THREE.Color; fall: number }

const DUST = new THREE.Color('#fffaf1'), SPARK = new THREE.Color('#ffd21f'), MAX = 320;

/** Пыль, искры и конфетти: один вызов отрисовки на все частицы */
export class Effects {
  readonly mesh: THREE.InstancedMesh;
  private live: Particle[] = [];
  private m = new THREE.Matrix4();
  private confetti = COLORS.map((c) => new THREE.Color(c));
  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial(), MAX);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, DUST);
    this.mesh.count = 0;
  }
  private add(p: Omit<Particle, 'age'>) { if (this.live.length < MAX) this.live.push({ ...p, age: 0 }); }

  puff(x: number, z: number, size = 0.15) {
    this.add({ x: x + (Math.random() - 0.5) * 0.15, y: 0.12, z: z + (Math.random() - 0.5) * 0.15, vx: 0, vy: 0.35, vz: 0, life: 0.6, size, color: DUST, fall: 0 });
  }
  /** Удар: веер искр и облачко пыли в точке касания, `angle` смотрит вперёд по ходу */
  crash(x: number, z: number, angle: number) {
    for (let i = 0; i < 6; i++) {
      const a = angle + Math.PI + (Math.random() - 0.5) * 3.6, v = 1.2 + Math.random() * 1.6;
      this.add({ x, y: 0.45, z, vx: Math.cos(a) * v, vy: 1.8 + Math.random() * 1.5, vz: Math.sin(a) * v, life: 0.6, size: 0.055, color: SPARK, fall: 7 });
    }
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      this.add({ x, y: 0.4, z, vx: Math.cos(a) * 1.1, vy: 0.4, vz: Math.sin(a) * 1.1, life: 0.5, size: 0.075, color: DUST, fall: 0 });
    }
  }
  /** Цветные капли от краски */
  splash(x: number, z: number, color: number) {
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2, v = 0.8 + Math.random();
      this.add({ x, y: 1, z, vx: Math.cos(a) * v, vy: 2 + Math.random() * 1.5, vz: Math.sin(a) * v, life: 0.55, size: 0.09, color: this.confetti[color], fall: 7 });
    }
  }
  cheer(x: number, z: number) {
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2, v = 0.6 + Math.random() * 1.8;
      this.add({ x, y: 0.9, z, vx: Math.cos(a) * v, vy: 3.5 + Math.random() * 2.5, vz: Math.sin(a) * v, life: 0.9, size: 0.065, color: this.confetti[i % 10], fall: 9 });
    }
  }
  update(dt: number) {
    this.live = this.live.filter((p) => (p.age += dt) < p.life);
    this.live.forEach((p, i) => {
      p.vy -= p.fall * dt;
      p.x += p.vx * dt; p.y = Math.max(0.04, p.y + p.vy * dt); p.z += p.vz * dt;
      const f = p.age / p.life, s = p.size * (p.fall ? 1 - f * f : Math.sin(Math.PI * (0.25 + f * 0.75)) * 1.3);
      this.mesh.setMatrixAt(i, this.m.makeScale(s, s, s).setPosition(p.x, p.y, p.z));
      this.mesh.setColorAt(i, p.color);
    });
    this.mesh.count = this.live.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}
