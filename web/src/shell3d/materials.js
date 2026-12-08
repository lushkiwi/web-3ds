// Surface finishes and lighting for the console.
import * as THREE from 'three';

// Metallic paint. A physically based material whose base layer is broken up
// into tiny flakes, each tilted a little differently, so highlights break into
// fine sparkle the way metallic paint does. Any clearcoat on top stays smooth,
// because three.js shades the clearcoat with the unperturbed normal.
export function paint(params, { scale = 5, strength = 0.15 } = {}) {
  const material = new THREE.MeshPhysicalMaterial(params);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.flakeScale = { value: scale }; // flakes per millimetre
    shader.uniforms.flakeStrength = { value: strength };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFlakePos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlakePos = position;');

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec3 vFlakePos;
        uniform float flakeScale;
        uniform float flakeStrength;
        vec3 flakeHash( vec3 p ) {
          p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) );
          p += dot( p, p.yxz + 33.33 );
          return fract( ( p.xxy + p.yxx ) * p.zyx );
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        {
          // Two overlapping grids of flakes in object space, so they stay put
          // on the shell as it moves.
          vec3 fp = vFlakePos * flakeScale;
          vec3 tilt = flakeHash( floor( fp ) ) + 0.6 * flakeHash( floor( fp * 2.37 + 11.0 ) ) - 0.8;
          // Flakes much smaller than a pixel would only alias, so fade them out.
          float perPixel = max( fwidth( fp.x ), max( fwidth( fp.y ), fwidth( fp.z ) ) );
          float visible = 1.0 - smoothstep( 0.7, 2.6, perPixel );
          normal = normalize( normal + tilt * flakeStrength * visible );
        }`,
      );
  };
  return material;
}

// A small photo studio to reflect in the console: dark room, a softbox
// overhead, a bright strip to the front left, a warm rim light behind, and a
// broad dim card behind the camera so camera-facing surfaces never go black.
function falloffTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(46, 58, 4, 46, 58, 84);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, '#8c8c8c');
  g.addColorStop(1, '#161616');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

export function studioEnvironment(renderer) {
  const scene = new THREE.Scene();
  const emitter = (intensity, tint = 0xffffff) =>
    new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(intensity), side: THREE.DoubleSide });
  const panel = (w, h, position, material) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    mesh.position.set(...position);
    mesh.lookAt(0, 0, 0);
    scene.add(mesh);
  };

  scene.add(
    new THREE.Mesh(new THREE.BoxGeometry(44, 44, 44), new THREE.MeshBasicMaterial({ color: 0x09090c, side: THREE.BackSide })),
  );
  // Overhead softbox with a hot spot that falls off toward its edges, so a
  // glossy surface under it shows a gradient instead of a flat sheet of light.
  const softbox = emitter(2.8);
  softbox.map = falloffTexture();
  panel(20, 13, [-1, 13, 3], softbox);
  panel(3.2, 17, [-14, 4, 7], emitter(10));
  panel(3, 15, [14, 3, -7], emitter(5.5, 0xffe0d2));
  panel(20, 11, [0, 1, 17], emitter(0.85));
  panel(34, 34, [0, -13, 0], emitter(0.16));

  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.035).texture;
  pmrem.dispose();
  return texture;
}
