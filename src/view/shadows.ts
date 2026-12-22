import * as THREE from 'three';

/** Куда и насколько тянется тень от предмета высотой 1 */
export const SHADOW = { x: 0.35, z: 0.23, color: '#1c2440', opacity: 0.26 };

/**
 * Тени лежат на земле плоскими фигурами. Настоящая карта теней вдвое увеличивала
 * работу видеокарты, и встроенная графика не успевала за 60 кадров.
 * Трафарет не даёт наложенным теням темнеть дважды.
 */
export function shadowMesh(max: number, round: number): THREE.InstancedMesh {
  const s = new THREE.Shape(), r = round / 2;
  s.moveTo(-0.5 + r, -0.5);
  for (const [x, y, a] of [[0.5, -0.5, -90], [0.5, 0.5, 0], [-0.5, 0.5, 90], [-0.5, -0.5, 180]]) {
    s.absarc(x - Math.sign(x) * r, y - Math.sign(y) * r, r, (a * Math.PI) / 180, ((a + 90) * Math.PI) / 180, false);
  }
  const mesh = new THREE.InstancedMesh(new THREE.ShapeGeometry(s, 3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    color: SHADOW.color, opacity: SHADOW.opacity, transparent: true, depthWrite: false,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  }), max);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}
