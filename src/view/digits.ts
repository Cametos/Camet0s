import * as THREE from 'three';

const SIZE = 128;
const cache = new Map<number, THREE.CanvasTexture>();
/** Шрифт приходит из сети: числа, нарисованные раньше него, перерисуются */
document.fonts?.load('800 80px Rubik').then(() => { for (const [n, t] of cache) { paint(n, t.image as HTMLCanvasElement); t.needsUpdate = true; } }).catch(() => {});

function paint(n: number, c: HTMLCanvasElement) {
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, SIZE, SIZE);
  g.font = '800 80px Rubik, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  g.lineWidth = 11;
  g.strokeStyle = '#14182a';
  g.fillStyle = '#ffffff';
  g.strokeText(String(n), SIZE / 2, 92);
  g.fillText(String(n), SIZE / 2, 92);
}

function textureOf(n: number) {
  let t = cache.get(n);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    paint(n, c);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    cache.set(n, t);
  }
  return t;
}

/** Число, которое лежит на крыше машины и повёрнуто вместе с ней */
export class RoofNumber {
  readonly mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
  private shown = -1;
  private pulse = 0;

  constructor() { this.mesh.renderOrder = 4; this.mesh.visible = false; }

  show(n: number, x: number, y: number, z: number, turn: number, size: number, dt: number) {
    if (n !== this.shown) {
      if (this.shown > n && n > 0) this.pulse = 1;
      this.shown = n;
      if (n > 0) { this.mesh.material.map = textureOf(n); this.mesh.material.needsUpdate = !this.mesh.visible; }
    }
    this.pulse = Math.max(0, this.pulse - dt * 7);
    this.mesh.visible = n > 0;
    this.mesh.position.set(x, y, z);
    this.mesh.rotation.y = turn;
    this.mesh.scale.setScalar(size * (1 + 0.16 * this.pulse));
  }

  hide() { this.shown = -1; this.mesh.visible = false; }

  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
