import type * as THREE from 'three';

/**
 * Светлая кромка по краям формы и отблеск неба сверху. Считается одной строкой в уже
 * готовом шейдере, поэтому почти ничего не стоит даже встроенной графике.
 */
export function rim(shader: THREE.WebGLProgramParametersWithUniforms, power: number) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
    float edge = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
    outgoingLight += (vec3(0.72, 0.86, 1.0) * edge * edge * edge + diffuseColor.rgb * edge * 0.35) * ${power.toFixed(2)};
    #include <opaque_fragment>`);
}

export function glossy<T extends THREE.Material>(material: T, power: number): T {
  material.onBeforeCompile = (shader) => rim(shader, power);
  material.customProgramCacheKey = () => `rim${power}`;
  return material;
}
