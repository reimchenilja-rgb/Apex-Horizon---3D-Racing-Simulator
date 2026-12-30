import * as THREE from 'three';
import { TimeOfDayMode } from './skyShader';

interface ParticleSlot {
  active: boolean;
  age: number;
  maxAge: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  rot: number;
  rotVel: number;
  sizeStart: number;
  sizeEnd: number;
  peakAlpha: number;
  emissive: number;
}

interface SparkSlot {
  active: boolean;
  age: number;
  maxAge: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  width: number;
  lenScale: number;
  peakAlpha: number;
}

const MAX_PARTICLES = 180;
const MAX_SPARKS = 80;
const MAX_SKID_QUADS = 360;
const SKID_FADE_SEC = 14.0;

/**
 * Generates a soft, organic 128x128 cloud/dust puff CanvasTexture with multi-layered
 * radial alpha gradients fading strictly to 0% well inside the quad edges.
 */
function createSoftSmokeTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const puffs: ReadonlyArray<[number, number, number, number]> = [
    [64, 64, 42, 0.56],
    [46, 56, 30, 0.38],
    [82, 58, 28, 0.36],
    [54, 78, 29, 0.35],
    [76, 76, 27, 0.33],
    [62, 46, 26, 0.32],
    [42, 70, 22, 0.26],
    [84, 70, 21, 0.24],
  ];

  for (const [cx, cy, r, a] of puffs) {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0.0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.45, `rgba(255,255,255,${(a * 0.52).toFixed(3)})`);
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createRadialGradient(64, 64, 18, 64, 64, 58);
  mask.addColorStop(0.0, 'rgba(255,255,255,1)');
  mask.addColorStop(0.68, 'rgba(255,255,255,0.65)');
  mask.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const BILLBOARD_VERT = /* glsl */ `
  attribute vec3 aOffset;
  attribute float aScale;
  attribute float aRotation;
  attribute float aAlpha;
  attribute vec3 aColor;
  attribute float aEmissive;

  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;
  varying float vEmissive;

  void main() {
    vUv = uv;
    vAlpha = aAlpha;
    vColor = aColor;
    vEmissive = aEmissive;

    vec4 mvPos = modelViewMatrix * vec4(aOffset, 1.0);
    float c = cos(aRotation);
    float s = sin(aRotation);
    vec2 rotPos = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
    mvPos.xy += rotPos * aScale;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BILLBOARD_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uDayTint;
  uniform float uDayOpacity;

  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;
  varying float vEmissive;

  void main() {
    if (vAlpha <= 0.004) discard;
    float texAlpha = texture2D(uMap, vUv).a;
    float smokeAlpha = texAlpha * vAlpha * uDayOpacity;
    float sparkAlpha = texAlpha * vAlpha;
    float outAlpha = mix(smokeAlpha, sparkAlpha, vEmissive);
    if (outAlpha <= 0.004) discard;

    vec3 outColor = mix(vColor * uDayTint, vColor * 2.4, vEmissive);
    gl_FragColor = vec4(outColor, outAlpha);
  }
`;

const SKID_RIBBON_VERT = /* glsl */ `
  attribute float aBirthTime;
  attribute float aBaseAlpha;

  varying vec2 vUv;
  varying float vBirthTime;
  varying float vBaseAlpha;

  void main() {
    vUv = uv;
    vBirthTime = aBirthTime;
    vBaseAlpha = aBaseAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKID_RIBBON_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFadeDuration;

  varying vec2 vUv;
  varying float vBirthTime;
  varying float vBaseAlpha;

  void main() {
    if (vBaseAlpha <= 0.004) discard;
    float age = uTime - vBirthTime;
    float lifeFade = smoothstep(uFadeDuration, uFadeDuration * 0.55, age);
    float edgeFade = smoothstep(0.0, 0.20, vUv.x) * smoothstep(1.0, 0.80, vUv.x);
    float alpha = vBaseAlpha * lifeFade * edgeFade;
    if (alpha <= 0.004) discard;
    vec3 rubber = vec3(0.007, 0.0075, 0.0085) * (0.84 + 0.16 * sin(vUv.x * 26.0));
    gl_FragColor = vec4(rubber, min(0.88, alpha * 1.25));
  }
`;

const SPARK_VERT = /* glsl */ `
  attribute vec3 aOffset;
  attribute vec3 aVel;
  attribute vec2 aSize;
  attribute float aAlpha;
  attribute vec3 aColor;

  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    vUv = uv;
    vAlpha = aAlpha;
    vColor = aColor;

    vec4 mvPos = modelViewMatrix * vec4(aOffset, 1.0);
    vec2 mvVel = (modelViewMatrix * vec4(aVel, 0.0)).xy;
    float spd = length(mvVel);
    vec2 dir = spd > 0.001 ? mvVel / spd : vec2(0.0, 1.0);
    vec2 perp = vec2(-dir.y, dir.x);
    float streakLen = clamp(spd * aSize.y, aSize.x * 1.6, 0.95);
    mvPos.xy += dir * (position.x * streakLen) + perp * (position.y * aSize.x);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SPARK_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;

  void main() {
    if (vAlpha <= 0.004) discard;
    float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
    float along = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.32, vUv.x);
    float core = pow(max(0.0, across), 2.2) * along;
    if (core <= 0.01) discard;
    vec3 hdrColor = mix(vColor * 2.2, vec3(4.2, 1.9, 0.4), smoothstep(0.35, 0.95, core));
    gl_FragColor = vec4(hdrColor, core * vAlpha);
  }
`;

/**
 * Zero-GC pooled particle, additive HDR spark streak & continuous fading ribbon skidmark manager.
 * - Single-draw-call instanced billboard ShaderMaterial for soft smoke & heat shimmer.
 * - Single-draw-call AdditiveBlending velocity-stretched spark ShaderMaterial.
 * - Single-draw-call ring-buffer ribbon BufferGeometry for seamless dark rubber skidmarks.
 */
export class RacingEffectsPool {
  readonly group = new THREE.Group();
  private readonly smokeMesh: THREE.Mesh;
  private readonly smokeGeo: THREE.InstancedBufferGeometry;
  private readonly smokeMat: THREE.ShaderMaterial;
  private readonly smokeTexture: THREE.CanvasTexture;

  private readonly offsetAttr: THREE.InstancedBufferAttribute;
  private readonly scaleAttr: THREE.InstancedBufferAttribute;
  private readonly rotAttr: THREE.InstancedBufferAttribute;
  private readonly alphaAttr: THREE.InstancedBufferAttribute;
  private readonly colorAttr: THREE.InstancedBufferAttribute;
  private readonly emissiveAttr: THREE.InstancedBufferAttribute;

  private readonly sparkMesh: THREE.Mesh;
  private readonly sparkGeo: THREE.InstancedBufferGeometry;
  private readonly sparkMat: THREE.ShaderMaterial;
  private readonly sparkOffsetAttr: THREE.InstancedBufferAttribute;
  private readonly sparkVelAttr: THREE.InstancedBufferAttribute;
  private readonly sparkSizeAttr: THREE.InstancedBufferAttribute;
  private readonly sparkAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly sparkColorAttr: THREE.InstancedBufferAttribute;
  private readonly sparks: SparkSlot[] = [];
  private sparkCursor = 0;

  private readonly skidMesh: THREE.Mesh;
  private readonly skidGeo: THREE.BufferGeometry;
  private readonly skidMat: THREE.ShaderMaterial;
  private readonly skidPosAttr: THREE.BufferAttribute;
  private readonly skidUvAttr: THREE.BufferAttribute;
  private readonly skidBirthAttr: THREE.BufferAttribute;
  private readonly skidAlphaAttr: THREE.BufferAttribute;

  private readonly ribbonHeads = new Map<string, { x: number; y: number; z: number }>();
  private readonly particles: ParticleSlot[] = [];
  private particleCursor = 0;
  private skidQuadCursor = 0;
  private elapsedSec = 0;

  private readonly _color = new THREE.Color();

  constructor() {
    this.smokeTexture = createSoftSmokeTexture();

    const basePlane = new THREE.PlaneGeometry(1, 1);
    this.smokeGeo = new THREE.InstancedBufferGeometry();
    this.smokeGeo.index = basePlane.index;
    this.smokeGeo.setAttribute('position', basePlane.getAttribute('position'));
    this.smokeGeo.setAttribute('uv', basePlane.getAttribute('uv'));
    this.smokeGeo.instanceCount = MAX_PARTICLES;

    const offsets = new Float32Array(MAX_PARTICLES * 3);
    const scales = new Float32Array(MAX_PARTICLES);
    const rots = new Float32Array(MAX_PARTICLES);
    const alphas = new Float32Array(MAX_PARTICLES);
    const colors = new Float32Array(MAX_PARTICLES * 3);
    const emissives = new Float32Array(MAX_PARTICLES);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      offsets[i * 3 + 1] = -100;
      this.particles.push({
        active: false,
        age: 0,
        maxAge: 0.7,
        px: 0,
        py: -100,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rot: 0,
        rotVel: 0,
        sizeStart: 0.5,
        sizeEnd: 1.7,
        peakAlpha: 0.32,
        emissive: 0,
      });
    }

    this.offsetAttr = new THREE.InstancedBufferAttribute(offsets, 3);
    this.offsetAttr.setUsage(THREE.DynamicDrawUsage);
    this.scaleAttr = new THREE.InstancedBufferAttribute(scales, 1);
    this.scaleAttr.setUsage(THREE.DynamicDrawUsage);
    this.rotAttr = new THREE.InstancedBufferAttribute(rots, 1);
    this.rotAttr.setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.InstancedBufferAttribute(alphas, 1);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.colorAttr = new THREE.InstancedBufferAttribute(colors, 3);
    this.colorAttr.setUsage(THREE.DynamicDrawUsage);
    this.emissiveAttr = new THREE.InstancedBufferAttribute(emissives, 1);
    this.emissiveAttr.setUsage(THREE.DynamicDrawUsage);

    this.smokeGeo.setAttribute('aOffset', this.offsetAttr);
    this.smokeGeo.setAttribute('aScale', this.scaleAttr);
    this.smokeGeo.setAttribute('aRotation', this.rotAttr);
    this.smokeGeo.setAttribute('aAlpha', this.alphaAttr);
    this.smokeGeo.setAttribute('aColor', this.colorAttr);
    this.smokeGeo.setAttribute('aEmissive', this.emissiveAttr);

    this.smokeMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: this.smokeTexture },
        uDayTint: { value: new THREE.Vector3(1.0, 0.99, 0.97) },
        uDayOpacity: { value: 1.0 },
      },
      vertexShader: BILLBOARD_VERT,
      fragmentShader: BILLBOARD_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
    });

    this.smokeMesh = new THREE.Mesh(this.smokeGeo, this.smokeMat);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.renderOrder = 2;

    // Dedicated single-draw-call AdditiveBlending velocity-stretched HDR spark pool
    this.sparkGeo = new THREE.InstancedBufferGeometry();
    this.sparkGeo.index = basePlane.index;
    this.sparkGeo.setAttribute('position', basePlane.getAttribute('position'));
    this.sparkGeo.setAttribute('uv', basePlane.getAttribute('uv'));
    this.sparkGeo.instanceCount = MAX_SPARKS;

    const sOffsets = new Float32Array(MAX_SPARKS * 3);
    const sVels = new Float32Array(MAX_SPARKS * 3);
    const sSizes = new Float32Array(MAX_SPARKS * 2);
    const sAlphas = new Float32Array(MAX_SPARKS);
    const sColors = new Float32Array(MAX_SPARKS * 3);
    for (let i = 0; i < MAX_SPARKS; i++) {
      sOffsets[i * 3 + 1] = -100;
      this.sparks.push({
        active: false,
        age: 0,
        maxAge: 0.22,
        px: 0,
        py: -100,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        width: 0.04,
        lenScale: 0.025,
        peakAlpha: 0.95,
      });
    }
    this.sparkOffsetAttr = new THREE.InstancedBufferAttribute(sOffsets, 3);
    this.sparkOffsetAttr.setUsage(THREE.DynamicDrawUsage);
    this.sparkVelAttr = new THREE.InstancedBufferAttribute(sVels, 3);
    this.sparkVelAttr.setUsage(THREE.DynamicDrawUsage);
    this.sparkSizeAttr = new THREE.InstancedBufferAttribute(sSizes, 2);
    this.sparkSizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.sparkAlphaAttr = new THREE.InstancedBufferAttribute(sAlphas, 1);
    this.sparkAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.sparkColorAttr = new THREE.InstancedBufferAttribute(sColors, 3);
    this.sparkColorAttr.setUsage(THREE.DynamicDrawUsage);

    this.sparkGeo.setAttribute('aOffset', this.sparkOffsetAttr);
    this.sparkGeo.setAttribute('aVel', this.sparkVelAttr);
    this.sparkGeo.setAttribute('aSize', this.sparkSizeAttr);
    this.sparkGeo.setAttribute('aAlpha', this.sparkAlphaAttr);
    this.sparkGeo.setAttribute('aColor', this.sparkColorAttr);

    this.sparkMat = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    this.sparkMesh = new THREE.Mesh(this.sparkGeo, this.sparkMat);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.renderOrder = 3;

    // Single-draw-call ring-buffer ribbon mesh for continuous fading tire skidmarks
    const vertCount = MAX_SKID_QUADS * 4;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const births = new Float32Array(vertCount);
    const skidAlphas = new Float32Array(vertCount);
    const indices = new Uint16Array(MAX_SKID_QUADS * 6);

    for (let i = 0; i < MAX_SKID_QUADS; i++) {
      const v0 = i * 4;
      const vi = i * 6;
      indices[vi] = v0;
      indices[vi + 1] = v0 + 1;
      indices[vi + 2] = v0 + 2;
      indices[vi + 3] = v0 + 1;
      indices[vi + 4] = v0 + 3;
      indices[vi + 5] = v0 + 2;

      uvs[v0 * 2] = 0;
      uvs[v0 * 2 + 1] = 0;
      uvs[(v0 + 1) * 2] = 1;
      uvs[(v0 + 1) * 2 + 1] = 0;
      uvs[(v0 + 2) * 2] = 0;
      uvs[(v0 + 2) * 2 + 1] = 1;
      uvs[(v0 + 3) * 2] = 1;
      uvs[(v0 + 3) * 2 + 1] = 1;

      positions[v0 * 3 + 1] = -100;
      positions[(v0 + 1) * 3 + 1] = -100;
      positions[(v0 + 2) * 3 + 1] = -100;
      positions[(v0 + 3) * 3 + 1] = -100;
    }

    this.skidGeo = new THREE.BufferGeometry();
    this.skidPosAttr = new THREE.BufferAttribute(positions, 3);
    this.skidPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.skidUvAttr = new THREE.BufferAttribute(uvs, 2);
    this.skidBirthAttr = new THREE.BufferAttribute(births, 1);
    this.skidBirthAttr.setUsage(THREE.DynamicDrawUsage);
    this.skidAlphaAttr = new THREE.BufferAttribute(skidAlphas, 1);
    this.skidAlphaAttr.setUsage(THREE.DynamicDrawUsage);

    this.skidGeo.setAttribute('position', this.skidPosAttr);
    this.skidGeo.setAttribute('uv', this.skidUvAttr);
    this.skidGeo.setAttribute('aBirthTime', this.skidBirthAttr);
    this.skidGeo.setAttribute('aBaseAlpha', this.skidAlphaAttr);
    this.skidGeo.setIndex(new THREE.BufferAttribute(indices, 1));

    this.skidMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uFadeDuration: { value: SKID_FADE_SEC },
      },
      vertexShader: SKID_RIBBON_VERT,
      fragmentShader: SKID_RIBBON_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    this.skidMesh = new THREE.Mesh(this.skidGeo, this.skidMat);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.renderOrder = 1;

    this.group.add(this.smokeMesh, this.sparkMesh, this.skidMesh);
  }

  setTimeOfDay(mode: TimeOfDayMode): void {
    const tint = this.smokeMat.uniforms.uDayTint.value as THREE.Vector3;
    if (mode === 'afternoon') {
      tint.set(1.0, 0.99, 0.97);
      this.smokeMat.uniforms.uDayOpacity.value = 1.0;
    } else if (mode === 'golden') {
      tint.set(0.94, 0.78, 0.64);
      this.smokeMat.uniforms.uDayOpacity.value = 0.88;
    } else if (mode === 'overcast') {
      tint.set(0.84, 0.87, 0.91);
      this.smokeMat.uniforms.uDayOpacity.value = 0.92;
    } else {
      tint.set(0.22, 0.26, 0.34);
      this.smokeMat.uniforms.uDayOpacity.value = 0.58;
    }
  }

  emitSmoke(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    hexColor: number,
    intensity = 0.72,
  ): void {
    const idx = this.particleCursor;
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    const slot = this.particles[idx];
    const k = Math.max(0.25, Math.min(1.0, intensity));

    slot.active = true;
    slot.age = 0;
    slot.maxAge = (0.54 + Math.random() * 0.34) * (0.82 + 0.32 * k);
    slot.px = x;
    slot.py = y;
    slot.pz = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.rot = Math.random() * Math.PI * 2;
    slot.rotVel = (Math.random() - 0.5) * 1.5;
    slot.sizeStart = (0.38 + Math.random() * 0.14) * (0.78 + 0.38 * k);
    slot.sizeEnd = (1.30 + Math.random() * 0.56) * (0.76 + 0.44 * k);
    slot.peakAlpha = (0.20 + Math.random() * 0.10) * (0.62 + 0.78 * k);
    slot.emissive = 0.0;

    this._color.setHex(hexColor);
    this.colorAttr.setXYZ(idx, this._color.r, this._color.g, this._color.b);
    this.emissiveAttr.setX(idx, 0.0);
    this.colorAttr.needsUpdate = true;
    this.emissiveAttr.needsUpdate = true;
  }

  /**
   * Subtle gray engine-bay smoke emitted when player vehicle damage exceeds 60%.
   * Reuses the zero-GC instanced billboard pool for rock-steady FPS.
   */
  emitEngineSmoke(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
  ): void {
    const idx = this.particleCursor;
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    const slot = this.particles[idx];

    slot.active = true;
    slot.age = 0;
    slot.maxAge = 0.64 + Math.random() * 0.24;
    slot.px = x + (Math.random() - 0.5) * 0.26;
    slot.py = y;
    slot.pz = z + (Math.random() - 0.5) * 0.26;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.rot = Math.random() * Math.PI * 2;
    slot.rotVel = (Math.random() - 0.5) * 1.1;
    slot.sizeStart = 0.28 + Math.random() * 0.08;
    slot.sizeEnd = 1.05 + Math.random() * 0.28;
    slot.peakAlpha = 0.20 + Math.random() * 0.08;
    slot.emissive = 0.0;

    this._color.setHex(0x585f6a);
    this.colorAttr.setXYZ(idx, this._color.r, this._color.g, this._color.b);
    this.emissiveAttr.setX(idx, 0.0);
    this.colorAttr.needsUpdate = true;
    this.emissiveAttr.needsUpdate = true;
  }

  emitHeatShimmer(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
  ): void {
    const idx = this.particleCursor;
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    const slot = this.particles[idx];

    slot.active = true;
    slot.age = 0;
    slot.maxAge = 0.24 + Math.random() * 0.12;
    slot.px = x + (Math.random() - 0.5) * 0.08;
    slot.py = y + (Math.random() - 0.5) * 0.04;
    slot.pz = z + (Math.random() - 0.5) * 0.08;
    slot.vx = vx;
    slot.vy = vy + 0.55 + Math.random() * 0.35;
    slot.vz = vz;
    slot.rot = Math.random() * Math.PI * 2;
    slot.rotVel = (Math.random() - 0.5) * 3.0;
    slot.sizeStart = 0.18;
    slot.sizeEnd = 0.44;
    slot.peakAlpha = 0.065;
    slot.emissive = 0.0;

    this._color.setHex(0xd8ccb8);
    this.colorAttr.setXYZ(idx, this._color.r, this._color.g, this._color.b);
    this.emissiveAttr.setX(idx, 0.0);
    this.colorAttr.needsUpdate = true;
    this.emissiveAttr.needsUpdate = true;
  }

  emitImpactSparks(x: number, y: number, z: number, count = 14): void {
    for (let i = 0; i < count; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const slot = this.sparks[idx];

      const angle = (i / count) * Math.PI * 2 + (idx % 3) * 0.2;
      const spd = 4.2 + (i % 4) * 2.6;
      slot.active = true;
      slot.age = 0;
      slot.maxAge = 0.22 + (i % 3) * 0.07;
      slot.px = x;
      slot.py = y + 0.45;
      slot.pz = z;
      slot.vx = Math.cos(angle) * spd;
      slot.vy = 2.8 + (i % 4) * 1.1;
      slot.vz = Math.sin(angle) * spd;
      slot.width = 0.048;
      slot.lenScale = 0.032;
      slot.peakAlpha = 0.96;

      this._color.setHex(i % 2 === 0 ? 0xff9e24 : 0xffe49c);
      this.sparkColorAttr.setXYZ(idx, this._color.r, this._color.g, this._color.b);
      this.sparkSizeAttr.setXY(idx, slot.width, slot.lenScale);
    }
    this.sparkColorAttr.needsUpdate = true;
    this.sparkSizeAttr.needsUpdate = true;
  }

  /**
   * Velocity-stretched bright titanium-plank sparks trailing behind the rear diffuser
   * on heavy curb impacts or high-speed suspension compression.
   */
  emitDiffuserSparks(
    x: number,
    y: number,
    z: number,
    carVx: number,
    carVz: number,
    count = 8,
  ): void {
    for (let i = 0; i < count; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const slot = this.sparks[idx];

      slot.active = true;
      slot.age = 0;
      slot.maxAge = 0.16 + Math.random() * 0.14;
      slot.px = x + (Math.random() - 0.5) * 0.36;
      slot.py = y + Math.random() * 0.04;
      slot.pz = z + (Math.random() - 0.5) * 0.20;
      slot.vx = -carVx * 0.28 + (Math.random() - 0.5) * 2.8;
      slot.vy = 1.6 + Math.random() * 2.4;
      slot.vz = -carVz * 0.28 + (Math.random() - 0.5) * 2.8;
      slot.width = 0.038;
      slot.lenScale = 0.038;
      slot.peakAlpha = 0.98;

      this._color.setHex(i % 2 === 0 ? 0xffa828 : 0xfff0aa);
      this.sparkColorAttr.setXYZ(idx, this._color.r, this._color.g, this._color.b);
      this.sparkSizeAttr.setXY(idx, slot.width, slot.lenScale);
    }
    this.sparkColorAttr.needsUpdate = true;
    this.sparkSizeAttr.needsUpdate = true;
  }

  private writeSkidQuad(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    px: number,
    pz: number,
    halfWidth: number,
    alpha: number,
  ): void {
    const v0 = this.skidQuadCursor * 4;
    this.skidQuadCursor = (this.skidQuadCursor + 1) % MAX_SKID_QUADS;

    const oy0 = y0 + 0.026;
    const oy1 = y1 + 0.026;
    const ox = px * halfWidth;
    const oz = pz * halfWidth;

    this.skidPosAttr.setXYZ(v0, x0 - ox, oy0, z0 - oz);
    this.skidPosAttr.setXYZ(v0 + 1, x0 + ox, oy0, z0 + oz);
    this.skidPosAttr.setXYZ(v0 + 2, x1 - ox, oy1, z1 - oz);
    this.skidPosAttr.setXYZ(v0 + 3, x1 + ox, oy1, z1 + oz);

    this.skidBirthAttr.setX(v0, this.elapsedSec);
    this.skidBirthAttr.setX(v0 + 1, this.elapsedSec);
    this.skidBirthAttr.setX(v0 + 2, this.elapsedSec);
    this.skidBirthAttr.setX(v0 + 3, this.elapsedSec);

    this.skidAlphaAttr.setX(v0, alpha);
    this.skidAlphaAttr.setX(v0 + 1, alpha);
    this.skidAlphaAttr.setX(v0 + 2, alpha);
    this.skidAlphaAttr.setX(v0 + 3, alpha);

    this.skidPosAttr.needsUpdate = true;
    this.skidBirthAttr.needsUpdate = true;
    this.skidAlphaAttr.needsUpdate = true;
  }

  stampSkidRibbon(
    key: string,
    x: number,
    y: number,
    z: number,
    _headingRad: number,
    width: number,
    intensity: number,
    active: boolean,
  ): void {
    if (!active) {
      this.ribbonHeads.delete(key);
      return;
    }

    const prev = this.ribbonHeads.get(key);
    if (!prev) {
      this.ribbonHeads.set(key, { x, y, z });
      return;
    }

    const dx = x - prev.x;
    const dz = z - prev.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.16) return;
    if (dist > 4.0) {
      this.ribbonHeads.set(key, { x, y, z });
      return;
    }

    const px = -dz / dist;
    const pz = dx / dist;
    const alpha = Math.max(0.12, Math.min(0.62, intensity * 0.62));
    this.writeSkidQuad(prev.x, prev.y, prev.z, x, y, z, px, pz, width * 0.5, alpha);
    this.ribbonHeads.set(key, { x, y, z });
  }

  stampSkidmark(x: number, y: number, z: number, headingRad: number): void {
    const fx = Math.sin(headingRad) * 0.42;
    const fz = Math.cos(headingRad) * 0.42;
    const px = Math.cos(headingRad);
    const pz = -Math.sin(headingRad);
    this.writeSkidQuad(x - fx, y, z - fz, x + fx, y, z + fz, px, pz, 0.15, 0.46);
  }

  clear(): void {
    this.ribbonHeads.clear();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i].active = false;
      this.offsetAttr.setXYZ(i, 0, -100, 0);
      this.scaleAttr.setX(i, 0);
      this.alphaAttr.setX(i, 0);
    }
    this.offsetAttr.needsUpdate = true;
    this.scaleAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;

    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks[i].active = false;
      this.sparkOffsetAttr.setXYZ(i, 0, -100, 0);
      this.sparkVelAttr.setXYZ(i, 0, 0, 0);
      this.sparkAlphaAttr.setX(i, 0);
    }
    this.sparkOffsetAttr.needsUpdate = true;
    this.sparkVelAttr.needsUpdate = true;
    this.sparkAlphaAttr.needsUpdate = true;

    for (let i = 0; i < MAX_SKID_QUADS * 4; i++) {
      this.skidPosAttr.setY(i, -100);
      this.skidAlphaAttr.setX(i, 0);
    }
    this.skidPosAttr.needsUpdate = true;
    this.skidAlphaAttr.needsUpdate = true;
  }

  /** Shifts all active smoke/dust particles, sparks and skidmark ribbons during a Floating Origin rebase. */
  shiftOrigin(dx: number, dz: number): void {
    let pDirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.px += dx;
      p.pz += dz;
      this.offsetAttr.setXYZ(i, p.px, p.py, p.pz);
      pDirty = true;
    }
    if (pDirty) {
      this.offsetAttr.needsUpdate = true;
    }

    let spDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      sp.px += dx;
      sp.pz += dz;
      this.sparkOffsetAttr.setXYZ(i, sp.px, sp.py, sp.pz);
      spDirty = true;
    }
    if (spDirty) {
      this.sparkOffsetAttr.needsUpdate = true;
    }

    let sDirty = false;
    for (let i = 0; i < MAX_SKID_QUADS * 4; i++) {
      if (this.skidAlphaAttr.getX(i) <= 0.004) continue;
      this.skidPosAttr.setX(i, this.skidPosAttr.getX(i) + dx);
      this.skidPosAttr.setZ(i, this.skidPosAttr.getZ(i) + dz);
      sDirty = true;
    }
    if (sDirty) {
      this.skidPosAttr.needsUpdate = true;
    }
    this.ribbonHeads.forEach((pt) => {
      pt.x += dx;
      pt.z += dz;
    });
  }

  update(dt: number): void {
    this.elapsedSec += dt;
    this.skidMat.uniforms.uTime.value = this.elapsedSec;

    let anyDirty = false;
    const drag = Math.exp(-2.8 * dt);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyDirty = true;

      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.offsetAttr.setXYZ(i, 0, -100, 0);
        this.scaleAttr.setX(i, 0);
        this.alphaAttr.setX(i, 0);
        continue;
      }

      const t = p.age / p.maxAge;
      if (p.emissive > 0.5) {
        p.vy -= 14.0 * dt;
      }
      p.px += p.vx * dt;
      p.py += p.vy * dt;
      p.pz += p.vz * dt;
      p.vx *= drag;
      p.vz *= drag;
      p.rot += p.rotVel * dt;

      const size = p.sizeStart + (p.sizeEnd - p.sizeStart) * t;
      const fadeIn = p.emissive > 0.5 ? 1.0 : Math.min(1.0, t / 0.10);
      const fadeOut = Math.pow(1 - t, 1.65);

      this.offsetAttr.setXYZ(i, p.px, p.py, p.pz);
      this.scaleAttr.setX(i, size);
      this.rotAttr.setX(i, p.rot);
      this.alphaAttr.setX(i, p.peakAlpha * fadeIn * fadeOut);
    }

    if (anyDirty) {
      this.offsetAttr.needsUpdate = true;
      this.scaleAttr.needsUpdate = true;
      this.rotAttr.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
    }

    let sparksDirty = false;
    const sparkDrag = Math.exp(-1.4 * dt);
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      sparksDirty = true;

      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        sp.active = false;
        this.sparkOffsetAttr.setXYZ(i, 0, -100, 0);
        this.sparkAlphaAttr.setX(i, 0);
        continue;
      }

      const t = sp.age / sp.maxAge;
      sp.vy -= 15.5 * dt;
      sp.px += sp.vx * dt;
      sp.py += sp.vy * dt;
      sp.pz += sp.vz * dt;
      sp.vx *= sparkDrag;
      sp.vz *= sparkDrag;

      this.sparkOffsetAttr.setXYZ(i, sp.px, sp.py, sp.pz);
      this.sparkVelAttr.setXYZ(i, sp.vx, sp.vy, sp.vz);
      this.sparkAlphaAttr.setX(i, sp.peakAlpha * Math.pow(1 - t, 1.35));
    }
    if (sparksDirty) {
      this.sparkOffsetAttr.needsUpdate = true;
      this.sparkVelAttr.needsUpdate = true;
      this.sparkAlphaAttr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.smokeTexture.dispose();
    this.smokeGeo.dispose();
    this.smokeMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.skidGeo.dispose();
    this.skidMat.dispose();
  }
}
