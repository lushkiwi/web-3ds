// The two screens of the 3D model: one texture holding the emulator's frame,
// and a material per screen that shows its own rectangle of it.
//
// Colour: the frame is sRGB already and the page is sRGB, so the texture is
// uploaded with no colour space (no decode, no browser conversion) and the
// shader writes what it samples straight out, with no tone mapping and no
// output conversion. A pixel of #808080 in the frame is #808080 on the page.
//
// Sharpness: emulator pixels are magnified by a non-integer amount here (and
// seen at a slight angle), so plain nearest sampling makes pixels uneven and
// shimmer, and plain linear sampling blurs them. The shader does "sharp
// bilinear": inside a texel it samples the texel centre, and only within about
// one screen pixel of a texel edge does it blend into the neighbour. When the
// frame is drawn smaller than its own resolution (a 3x render on a small
// window) it falls back to ordinary filtering, with mipmaps if it is much
// smaller (see SourceTexture.wantMips).
import * as THREE from 'three';

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D map;
  uniform vec4 rect;      // x0, y0, x1, y1 in texels, y down (texture rows top first)
  uniform vec2 texSize;   // texture size in texels
  uniform float level;    // 0 = screen off, 1 = on
  uniform float hasMap;
  varying vec2 vUv;
  void main() {
    vec2 px = mix( rect.xy, rect.zw, vec2( vUv.x, 1.0 - vUv.y ) );
    vec2 uv = px / texSize;
    vec2 gx = dFdx( uv );
    vec2 gy = dFdy( uv );
    // texels per screen pixel, capped at 1 so minification stays plain linear
    vec2 fw = min( fwidth( px ), vec2( 1.0 ) );
    vec2 edge = floor( px + 0.5 );
    px = edge + clamp( ( px - edge ) / max( fw, vec2( 1e-5 ) ), -0.5, 0.5 );
    // never bleed in pixels from outside this screen's rectangle
    px = clamp( px, rect.xy + 0.5, rect.zw - 0.5 );
    vec3 c = textureGrad( map, px / texSize, gx, gy ).rgb * hasMap;
    // an unlit panel is the dark glass of a switched-off LCD
    gl_FragColor = vec4( mix( vec3( 0.012, 0.012, 0.016 ), c, level ), 1.0 );
  }
`;

export function screenMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: null },
      rect: { value: new THREE.Vector4(0, 0, 1, 1) },
      texSize: { value: new THREE.Vector2(1, 1) },
      level: { value: 0 },
      hasMap: { value: 0 },
    },
    vertexShader,
    fragmentShader,
    toneMapped: false,
  });
}

// The size of anything a frame can come in.
export function sourceSize(src) {
  if (!src) return [0, 0];
  if (typeof HTMLVideoElement !== 'undefined' && src instanceof HTMLVideoElement) return [src.videoWidth, src.videoHeight];
  return [src.width | 0, src.height | 0];
}

// One GPU texture following whatever the source currently is. A texture's
// storage is fixed once allocated, so a source of a new size (or a switch to
// or from mipmaps) gets a fresh texture.
export class SourceTexture {
  constructor(renderer) {
    this.renderer = renderer;
    this.texture = null;
    this.mips = false;
    this.key = '';
  }

  set(src, mips = this.mips) {
    const [w, h] = sourceSize(src);
    const key = `${w}x${h}:${mips}`;
    if (!src || !w || !h) {
      this.drop();
      return null;
    }
    if (this.texture && key === this.key) {
      if (this.texture.image !== src) this.texture.image = src;
      return this.texture;
    }
    this.drop();
    const t = new THREE.Texture(src);
    t.colorSpace = THREE.NoColorSpace;
    t.flipY = false; // ImageBitmaps can't be flipped on upload; the shader reads rows top first
    t.premultiplyAlpha = false;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = mips;
    t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.anisotropy = mips ? Math.min(8, this.renderer.capabilities.getMaxAnisotropy()) : 1;
    t.needsUpdate = true;
    this.texture = t;
    this.key = key;
    this.mips = mips;
    return t;
  }

  update() {
    if (this.texture) this.texture.needsUpdate = true;
  }

  drop() {
    this.texture?.dispose();
    this.texture = null;
    this.key = '';
  }
}
