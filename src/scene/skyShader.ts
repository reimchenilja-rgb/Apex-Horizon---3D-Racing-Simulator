import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

export type TimeOfDayMode = 'afternoon' | 'golden' | 'overcast' | 'night';

export interface TimeOfDayPreset {
  mode: TimeOfDayMode;
  label: string;
  shortLabel: string;
  sunDir: THREE.Vector3;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  backgroundColor: number;
  fogColor: number;
  fogDensity: number;
  exposure: number;
  envIntensity: number;
  bloomStrength: number;
  bloomThreshold: number;
  headlightIntensity: number;
  goldenFactor: number;
  overcastFactor: number;
  nightFactor: number;
}

/**
 * Sculptural motorsport sunlight (~30.9° elevation) angled across the track
 * for deep GT7 / Assetto Corsa EVO relief across bodywork, curbs, and guardrails.
 */
export const SUN_DIRECTION = new THREE.Vector3(78, 52, 38).normalize();

export const TIME_OF_DAY_PRESETS: Record<TimeOfDayMode, TimeOfDayPreset> = {
  afternoon: {
    mode: 'afternoon',
    label: 'Nachmittag',
    shortLabel: 'DAY',
    sunDir: SUN_DIRECTION.clone(),
    sunColor: 0xfff0d6,
    sunIntensity: 2.12,
    hemiSky: 0x8fb8f0,
    hemiGround: 0x302d28,
    hemiIntensity: 0.42,
    rimColor: 0xa2c8ff,
    rimIntensity: 0.12,
    backgroundColor: 0x8fb8e6,
    fogColor: 0xa6c4e2,
    fogDensity: 0.00058,
    exposure: 0.99,
    envIntensity: 0.54,
    bloomStrength: 0.055,
    bloomThreshold: 1.68,
    headlightIntensity: 0.04,
    goldenFactor: 0.0,
    overcastFactor: 0.0,
    nightFactor: 0.0,
  },
  golden: {
    mode: 'golden',
    label: 'Golden Hour',
    shortLabel: 'GOLDEN HOUR',
    sunDir: new THREE.Vector3(92, 22, 48).normalize(),
    sunColor: 0xffb46e,
    sunIntensity: 2.00,
    hemiSky: 0xe2a07c,
    hemiGround: 0x362820,
    hemiIntensity: 0.46,
    rimColor: 0x6f90c6,
    rimIntensity: 0.15,
    backgroundColor: 0xc97f58,
    fogColor: 0xc98a68,
    fogDensity: 0.00070,
    exposure: 0.99,
    envIntensity: 0.68,
    bloomStrength: 0.085,
    bloomThreshold: 1.62,
    headlightIntensity: 1.55,
    goldenFactor: 1.0,
    overcastFactor: 0.0,
    nightFactor: 0.0,
  },
  overcast: {
    mode: 'overcast',
    label: 'Bewölkt',
    shortLabel: 'OVERCAST',
    sunDir: new THREE.Vector3(64, 58, 36).normalize(),
    sunColor: 0xdde6f2,
    sunIntensity: 1.30,
    hemiSky: 0xc8d6e6,
    hemiGround: 0x44484e,
    hemiIntensity: 1.12,
    rimColor: 0xc2d0e0,
    rimIntensity: 0.24,
    backgroundColor: 0x9aa8b8,
    fogColor: 0x9aa8b8,
    fogDensity: 0.00075,
    exposure: 1.06,
    envIntensity: 1.38,
    bloomStrength: 0.075,
    bloomThreshold: 1.60,
    headlightIntensity: 1.4,
    goldenFactor: 0.0,
    overcastFactor: 1.0,
    nightFactor: 0.0,
  },
  night: {
    mode: 'night',
    label: 'Nacht',
    shortLabel: 'NIGHT',
    sunDir: new THREE.Vector3(-68, 42, 54).normalize(),
    sunColor: 0x8bb0e8,
    sunIntensity: 0.26,
    hemiSky: 0x1d3154,
    hemiGround: 0x080c14,
    hemiIntensity: 0.26,
    rimColor: 0x6f95d4,
    rimIntensity: 0.52,
    backgroundColor: 0x050a14,
    fogColor: 0x101c30,
    fogDensity: 0.00066,
    exposure: 0.96,
    envIntensity: 0.36,
    bloomStrength: 0.18,
    bloomThreshold: 2.05,
    headlightIntensity: 1.95,
    goldenFactor: 0.0,
    overcastFactor: 0.0,
    nightFactor: 1.0,
  },
};

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uGoldenFactor;
  uniform float uOvercastFactor;
  uniform float uNightFactor;
  uniform float uEnvBake;
  varying vec3 vDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += amp * valueNoise(p);
      p = rot * p * 2.06 + vec2(17.1, 31.7);
      amp *= 0.5;
    }
    return v;
  }

  vec3 starLayer(vec2 uv, float scale, float density, float minRadius, float maxRadius) {
    vec2 p = uv * scale;
    vec2 cell = floor(p);
    vec2 f = fract(p) - 0.5;
    float spawn = hash21(cell);
    if (spawn < density) return vec3(0.0);

    vec2 jitter = (vec2(hash21(cell + 17.3), hash21(cell + 43.9)) - 0.5) * 0.62;
    float d = length(f - jitter);

    // Steep brightness distribution: many very faint stars, only a few brighter pinpoints
    float mag = pow(hash21(cell + 91.7), 3.6);
    float r = mix(minRadius, maxRadius, mag);
    float disc = smoothstep(r, r * 0.14, d);
    float lum = mix(0.14, 1.0, mag);

    float temp = hash21(cell + 13.7);
    vec3 tint = mix(vec3(0.76, 0.87, 1.0), vec3(1.0, 0.92, 0.80), temp);
    return tint * (disc * lum);
  }

  void main() {
    vec3 dir = normalize(vDir);
    vec3 sunDir = normalize(uSunDir);
    float sunDot = max(dot(dir, sunDir), 0.0);
    float h = clamp(dir.y, 0.0, 1.0);

    // Base Rayleigh afternoon palette
    vec3 zenithDay = vec3(0.07, 0.23, 0.54);
    vec3 midDay = vec3(0.26, 0.52, 0.82);
    vec3 horizCoolDay = vec3(0.76, 0.82, 0.88);
    vec3 horizWarmDay = vec3(1.02, 0.80, 0.56);

    // Golden Hour coral-gold sunset palette
    vec3 zenithGold = vec3(0.11, 0.14, 0.34);
    vec3 midGold = vec3(0.58, 0.33, 0.30);
    vec3 horizCoolGold = vec3(0.72, 0.43, 0.36);
    vec3 horizWarmGold = vec3(0.96, 0.48, 0.22);

    // Deep midnight-blue GT7 night sky gradient (#050a14 zenith → #14223a clear horizon)
    vec3 zenithNight = vec3(0.003, 0.007, 0.018);
    vec3 midNight = vec3(0.008, 0.018, 0.042);
    vec3 horizNight = vec3(0.018, 0.036, 0.072);

    // Eifel / Spa overcast diffuse stratocumulus palette
    vec3 zenithOvercast = vec3(0.46, 0.52, 0.58);
    vec3 midOvercast = vec3(0.56, 0.62, 0.68);
    vec3 horizOvercast = vec3(0.66, 0.70, 0.74);

    vec3 zenithCol = mix(zenithDay, zenithGold, uGoldenFactor);
    zenithCol = mix(zenithCol, zenithOvercast, uOvercastFactor);
    zenithCol = mix(zenithCol, zenithNight, uNightFactor);

    vec3 midSkyCol = mix(midDay, midGold, uGoldenFactor);
    midSkyCol = mix(midSkyCol, midOvercast, uOvercastFactor);
    midSkyCol = mix(midSkyCol, midNight, uNightFactor);

    vec3 horizCool = mix(horizCoolDay, horizCoolGold, uGoldenFactor);
    vec3 horizWarm = mix(horizWarmDay, horizWarmGold, uGoldenFactor);
    float sunAzimuthGlow = pow(max(dot(normalize(vec3(dir.x, 0.0, dir.z) + vec3(0.0001, 0.0, 0.0)), normalize(vec3(sunDir.x, 0.0, sunDir.z) + vec3(0.0001, 0.0, 0.0))), 0.0), mix(3.0, 2.0, uGoldenFactor));
    vec3 horizonCol = mix(horizCool, horizWarm, sunAzimuthGlow * mix(0.68, 0.92, uGoldenFactor));
    horizonCol = mix(horizonCol, horizOvercast, uOvercastFactor);
    horizonCol = mix(horizonCol, horizNight, uNightFactor);

    vec3 upperSky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.28, h));
    upperSky = mix(upperSky, zenithCol, smoothstep(0.22, 0.86, h));

    // Mie forward scattering corona + crisp solar/lunar disc
    float mieScale = mix(1.0, 0.85, uGoldenFactor);
    float mieHalo = (pow(sunDot, 18.0) * 0.35 + pow(sunDot, 140.0) * 1.15) * mieScale;
    vec3 mieDay = vec3(1.0, 0.83, 0.56);
    vec3 mieGold = vec3(1.15, 0.55, 0.20);
    vec3 mieNight = vec3(0.35, 0.48, 0.72);
    vec3 mieTint = mix(mix(mieDay, mieGold, uGoldenFactor), mieNight, uNightFactor);
    vec3 mieCol = mieTint * mieHalo * mix(1.0, 0.22, uNightFactor);

    float discEdge = mix(0.9991, 0.9988, uNightFactor);
    float discSoft = mix(0.99965, 0.99935, uNightFactor);
    float celestialDisc = smoothstep(discEdge, discSoft, sunDot);
    vec3 sunColDay = mix(vec3(12.0, 9.5, 6.2), vec3(2.1, 1.75, 1.32), uEnvBake);
    vec3 sunColGold = mix(vec3(4.2, 2.15, 0.88), vec3(1.95, 1.05, 0.48), uEnvBake);
    vec3 moonCol = vec3(2.8, 3.2, 4.1);
    vec3 discCol = mix(mix(sunColDay, sunColGold, uGoldenFactor), moonCol, uNightFactor) * celestialDisc;

    vec3 col = upperSky + mieCol;

    // Subtle crisp procedural pinpoint starfield at night (stays below night bloom threshold)
    if (uNightFactor > 0.01 && dir.y > 0.04) {
      vec2 starUv = dir.xz / (dir.y + 0.36);
      vec3 stars =
        starLayer(starUv, 260.0, 0.85, 0.05, 0.10) * 0.65 +
        starLayer(starUv + vec2(3.7, 1.9), 145.0, 0.955, 0.045, 0.092) * 0.95;
      stars = min(stars, vec3(1.15));
      float horizonFade = smoothstep(0.06, 0.44, dir.y);
      col += stars * horizonFade * uNightFactor;
    }

    // 4-octave FBM cumulus clouds + subtle high-altitude cirrus veil
    if (dir.y > 0.015) {
      vec2 cloudUv = dir.xz / (dir.y + 0.18) * 1.35 + vec2(2.4, -1.7);
      float cBase = fbm(cloudUv);
      float cDetail = fbm(cloudUv * 2.1 + vec2(5.2, 1.3));
      float cloudDensity = smoothstep(0.42, 0.72, cBase * 0.76 + cDetail * 0.24);

      vec2 sunOffset = normalize(sunDir.xz + vec2(0.0001)) * 0.09;
      float cSunSample = fbm(cloudUv + sunOffset);
      float cloudLit = clamp(0.44 + (cBase - cSunSample) * 2.6 + pow(sunDot, 4.0) * 0.48, 0.0, 1.0);

      vec3 cShadowDay = vec3(0.48, 0.58, 0.72);
      vec3 cBrightDay = mix(vec3(1.12, 1.04, 0.92), vec3(1.22, 0.98, 0.74), pow(sunDot, 3.0) * 0.48);
      vec3 cShadowGold = vec3(0.32, 0.22, 0.30);
      vec3 cBrightGold = mix(vec3(0.95, 0.56, 0.32), vec3(1.08, 0.62, 0.28), pow(sunDot, 2.5) * 0.55);
      vec3 cShadowNight = vec3(0.014, 0.020, 0.036);
      vec3 cBrightNight = vec3(0.055, 0.075, 0.125);

      vec3 cloudShadowCol = mix(mix(cShadowDay, cShadowGold, uGoldenFactor), cShadowNight, uNightFactor);
      vec3 cloudBrightCol = mix(mix(cBrightDay, cBrightGold, uGoldenFactor), cBrightNight, uNightFactor);
      cloudShadowCol = mix(cloudShadowCol, vec3(0.36, 0.40, 0.45), uOvercastFactor);
      cloudBrightCol = mix(cloudBrightCol, vec3(0.76, 0.80, 0.84), uOvercastFactor);
      vec3 cloudCol = mix(cloudShadowCol, cloudBrightCol, cloudLit);

      float overcastCover = mix(cloudDensity, smoothstep(0.18, 0.62, cBase * 0.72 + cDetail * 0.28 + 0.18), uOvercastFactor);
      float horizonFade = smoothstep(0.02, 0.14, dir.y);
      col = mix(col, cloudCol, overcastCover * horizonFade * mix(0.88, 0.48, uNightFactor));

      // Delicate high-altitude cirrus streaks in daytime / golden hour
      float cirrus = smoothstep(0.56, 0.84, fbm(cloudUv * 1.85 + vec2(-3.2, 4.1)));
      col = mix(col, mix(vec3(1.06, 1.02, 0.96), vec3(1.18, 0.86, 0.62), uGoldenFactor), cirrus * 0.28 * horizonFade * (1.0 - uNightFactor) * (1.0 - uOvercastFactor));
    }

    // Add celestial disc above haze (veiled softly during overcast conditions)
    col += discCol * smoothstep(0.0, 0.06, dir.y) * (1.0 - uOvercastFactor * 0.86);

    // Lower hemisphere grounded alpine valley bounce for realistic car reflections
    if (dir.y < 0.0) {
      vec3 gDay = vec3(0.10, 0.13, 0.09);
      vec3 gGold = vec3(0.12, 0.08, 0.06);
      vec3 gNight = vec3(0.012, 0.015, 0.022);
      vec3 groundDark = mix(mix(gDay, gGold, uGoldenFactor), gNight, uNightFactor);
      float gFade = smoothstep(0.0, -0.32, dir.y);
      col = mix(horizonCol * mix(0.85, 0.45, uNightFactor), groundDark, gFade);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createSkyMaterial(
  sunDir: THREE.Vector3 = SUN_DIRECTION,
  mode: TimeOfDayMode = 'afternoon',
): THREE.ShaderMaterial {
  const preset = TIME_OF_DAY_PRESETS[mode];
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uGoldenFactor: { value: preset.goldenFactor },
      uOvercastFactor: { value: preset.overcastFactor },
      uNightFactor: { value: preset.nightFactor },
      uEnvBake: { value: 0.0 },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}

export function updateSkyMode(skyMat: THREE.ShaderMaterial, mode: TimeOfDayMode): void {
  const preset = TIME_OF_DAY_PRESETS[mode];
  if (skyMat.uniforms.uSunDir) {
    skyMat.uniforms.uSunDir.value.copy(preset.sunDir);
  }
  if (skyMat.uniforms.uGoldenFactor) {
    skyMat.uniforms.uGoldenFactor.value = preset.goldenFactor;
  }
  if (skyMat.uniforms.uOvercastFactor) {
    skyMat.uniforms.uOvercastFactor.value = preset.overcastFactor;
  }
  if (skyMat.uniforms.uNightFactor) {
    skyMat.uniforms.uNightFactor.value = preset.nightFactor;
  }
}

export function createSkyDome(
  sunDir: THREE.Vector3 = SUN_DIRECTION,
  mode: TimeOfDayMode = 'afternoon',
): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  dispose: () => void;
} {
  const geo = new THREE.SphereGeometry(640, 32, 20);
  const material = createSkyMaterial(sunDir, mode);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return {
    mesh,
    material,
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

/**
 * Bakes the procedural sky shader directly into a PMREM cubemap render target
 * with subtle bounce cards (warm horizon in Golden Hour; overhead floodlight strips at Night)
 * so every clearcoat car body, glass canopy, rim, and wet-like racing line reflects the mood realistically.
 */
export function bakeSkyEnvironment(
  renderer: THREE.WebGLRenderer,
  mode: TimeOfDayMode = 'afternoon',
): THREE.WebGLRenderTarget {
  const preset = TIME_OF_DAY_PRESETS[mode];
  const envScene = new THREE.Scene();
  const envGeo = new THREE.SphereGeometry(20, 32, 16);
  const envMat = createSkyMaterial(preset.sunDir, mode);
  envMat.uniforms.uEnvBake.value = 1.0;
  const envSphere = new THREE.Mesh(envGeo, envMat);
  envScene.add(envSphere);

  const extraDisposables: Array<{ dispose: () => void }> = [];

  if (mode === 'afternoon') {
    // Crisp solar highlight ribbon + subtle overhead cloud-deck strip for sculpted GT7 clearcoat lines
    const sunBandGeo = new THREE.PlaneGeometry(10, 2.2);
    const sunBandMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.75, 1.58, 1.32),
      side: THREE.DoubleSide,
    });
    const sunBand = new THREE.Mesh(sunBandGeo, sunBandMat);
    sunBand.position.copy(preset.sunDir).multiplyScalar(14.5);
    sunBand.lookAt(0, 0, 0);
    envScene.add(sunBand);

    // Overhead bright sky-cloud strip for flowing specular lines across roof, fenders & rear deck
    const skyRibbonGeo = new THREE.PlaneGeometry(22, 3.8);
    const skyRibbonMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.20, 1.32, 1.48),
      side: THREE.DoubleSide,
    });
    const skyRibbon = new THREE.Mesh(skyRibbonGeo, skyRibbonMat);
    skyRibbon.position.set(-preset.sunDir.x * 4.5, 13.5, -preset.sunDir.z * 4.5);
    skyRibbon.lookAt(0, 0, 0);
    envScene.add(skyRibbon);

    // Dark horizon collar (circuit grandstands/tree-line silhouette) for crisp automotive side-panel reflection split
    const collarGeo = new THREE.CylinderGeometry(17.5, 17.5, 3.8, 32, 1, true);
    const collarMat = new THREE.MeshBasicMaterial({
      color: 0x1d232b,
      side: THREE.BackSide,
    });
    const collar = new THREE.Mesh(collarGeo, collarMat);
    collar.position.set(0, -1.5, 0);
    envScene.add(collar);

    // Dark asphalt/ground bounce below horizon so curved lower bodywork reflects realistic road contrast instead of pale sky
    const groundGeo = new THREE.CircleGeometry(18, 24);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshBasicMaterial({
      color: 0x151920,
      side: THREE.DoubleSide,
    });
    const groundDisc = new THREE.Mesh(groundGeo, groundMat);
    groundDisc.position.set(0, -4.2, 0);
    envScene.add(groundDisc);
    extraDisposables.push(
      sunBandGeo,
      sunBandMat,
      skyRibbonGeo,
      skyRibbonMat,
      collarGeo,
      collarMat,
      groundGeo,
      groundMat,
    );
  } else if (mode === 'golden') {
    // Warm sunset solar-horizon ribbon
    const bounceGeo = new THREE.PlaneGeometry(14, 2.6);
    const bounceMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.80, 0.94, 0.45),
      side: THREE.DoubleSide,
    });
    const card = new THREE.Mesh(bounceGeo, bounceMat);
    card.position.copy(preset.sunDir).multiplyScalar(14);
    card.lookAt(0, 0, 0);
    envScene.add(card);

    // Cool twilight counter-horizon band on the opposite side for classic GT7 warm/cool bodywork contrast
    const coolBandGeo = new THREE.PlaneGeometry(15, 2.4);
    const coolBandMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.68, 0.88, 1.28),
      side: THREE.DoubleSide,
    });
    const coolCard = new THREE.Mesh(coolBandGeo, coolBandMat);
    coolCard.position.set(-preset.sunDir.x * 14, 3.6, -preset.sunDir.z * 14);
    coolCard.lookAt(0, 0, 0);
    envScene.add(coolCard);

    // Dark trackside horizon collar for clearcoat contrast along lower doors & fenders
    const collarGeo = new THREE.CylinderGeometry(17.5, 17.5, 3.6, 32, 1, true);
    const collarMat = new THREE.MeshBasicMaterial({
      color: 0x1b1716,
      side: THREE.BackSide,
    });
    const collar = new THREE.Mesh(collarGeo, collarMat);
    collar.position.set(0, -1.5, 0);
    envScene.add(collar);

    // Dark warm-asphalt ground bounce below horizon so lower bodywork reflects realistic road contrast
    const groundGeo = new THREE.CircleGeometry(18, 24);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshBasicMaterial({
      color: 0x161210,
      side: THREE.DoubleSide,
    });
    const groundDisc = new THREE.Mesh(groundGeo, groundMat);
    groundDisc.position.set(0, -4.2, 0);
    envScene.add(groundDisc);
    extraDisposables.push(
      bounceGeo,
      bounceMat,
      coolBandGeo,
      coolBandMat,
      collarGeo,
      collarMat,
      groundGeo,
      groundMat,
    );
  } else if (mode === 'overcast') {
    // Broad soft overhead skybox bounce + dark ground reflection split for liquid-silver GT7 overcast clearcoat
    const softGeo = new THREE.PlaneGeometry(24, 16);
    const softMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.52, 1.58, 1.66),
      side: THREE.DoubleSide,
    });
    const topCard = new THREE.Mesh(softGeo, softMat);
    topCard.position.set(0, 12, 0);
    topCard.lookAt(0, 0, 0);
    envScene.add(topCard);

    const groundGeo = new THREE.CircleGeometry(18, 24);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshBasicMaterial({
      color: 0x1b1f25,
      side: THREE.DoubleSide,
    });
    const groundDisc = new THREE.Mesh(groundGeo, groundMat);
    groundDisc.position.set(0, -4.2, 0);
    envScene.add(groundDisc);
    extraDisposables.push(softGeo, softMat, groundGeo, groundMat);
  } else if (mode === 'night') {
    // Deep dark tarmac ground disc below horizon for high-contrast night clearcoat reflections
    const groundGeo = new THREE.CircleGeometry(18, 24);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshBasicMaterial({
      color: 0x06090f,
      side: THREE.DoubleSide,
    });
    const groundDisc = new THREE.Mesh(groundGeo, groundMat);
    groundDisc.position.set(0, -6, 0);
    envScene.add(groundDisc);

    // Crisp overhead trackside floodlight strips for balanced GT7 night bodywork & glass glints (no hood blowout)
    const stripGeo = new THREE.PlaneGeometry(9.0, 0.55);
    const warmStripMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.05, 0.92, 0.74),
      side: THREE.DoubleSide,
    });
    const coolStripMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.72, 0.90, 1.22),
      side: THREE.DoubleSide,
    });
    const placements: Array<{ pos: [number, number, number]; mat: THREE.MeshBasicMaterial }> = [
      { pos: [6, 9, 8], mat: warmStripMat },
      { pos: [-6, 9, -8], mat: coolStripMat },
      { pos: [-9, 7, 7], mat: warmStripMat },
      { pos: [9, 6, -7], mat: coolStripMat },
    ];
    for (const p of placements) {
      const m = new THREE.Mesh(stripGeo, p.mat);
      m.position.set(p.pos[0], p.pos[1], p.pos[2]);
      m.lookAt(0, 0, 0);
      envScene.add(m);
    }
    extraDisposables.push(groundGeo, groundMat, stripGeo, warmStripMat, coolStripMat);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const sigma = mode === 'afternoon' || mode === 'golden' ? 0.010 : 0.0;
  const target = pmrem.fromScene(envScene, sigma);

  pmrem.dispose();
  envGeo.dispose();
  envMat.dispose();
  extraDisposables.forEach((d) => d.dispose());
  return target;
}

export interface DayHdriBundle {
  envTarget: THREE.WebGLRenderTarget;
  skyTexture: THREE.DataTexture;
  dispose: () => void;
}

/**
 * Optionally loads an equirectangular HDR environment map (e.g. `public/env/day.hdr`).
 * Returns null silently when the file is absent (or when Vite serves index.html for 404).
 */
export async function loadOptionalDayHdri(
  renderer: THREE.WebGLRenderer,
  url = '/env/day.hdr',
): Promise<DayHdriBundle | null> {
  if (typeof fetch === 'undefined') return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength < 128) return null;

    const parsed = new RGBELoader().parse(arr);
    const skyTexture = new THREE.DataTexture(
      parsed.data,
      parsed.width,
      parsed.height,
      THREE.RGBAFormat,
      parsed.type,
    );
    skyTexture.mapping = THREE.EquirectangularReflectionMapping;
    skyTexture.colorSpace = THREE.LinearSRGBColorSpace;
    skyTexture.needsUpdate = true;

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envTarget = pmrem.fromEquirectangular(skyTexture);
    pmrem.dispose();

    return {
      envTarget,
      skyTexture,
      dispose: () => {
        envTarget.dispose();
        skyTexture.dispose();
      },
    };
  } catch {
    return null;
  }
}

/**
 * Bakes a dramatic pure-black studio softbox environment for the live 3D car showroom menu,
 * creating crisp overhead and side rim reflections emerging out of deep shadow.
 */
export function bakeStudioEnvironment(
  renderer: THREE.WebGLRenderer,
): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  const sphereGeo = new THREE.SphereGeometry(20, 24, 16);
  const sphereMat = new THREE.MeshBasicMaterial({
    color: 0x020305,
    side: THREE.BackSide,
  });
  envScene.add(new THREE.Mesh(sphereGeo, sphereMat));

  const disposables: Array<{ dispose: () => void }> = [sphereGeo, sphereMat];

  const addPanel = (
    w: number,
    h: number,
    pos: [number, number, number],
    r: number,
    g: number,
    b: number,
  ) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(r, g, b),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
    disposables.push(geo, mat);
  };

  // High-contrast GT7 studio softbox panels + front horizon strip (bloom is disabled in title menu)
  addPanel(12, 4.4, [0, 9.8, 1.4], 2.55, 2.50, 2.42);
  addPanel(9.5, 2.0, [-9.0, 4.4, -3.5], 1.65, 1.82, 2.12);
  addPanel(9.5, 2.0, [9.0, 4.0, 3.6], 1.95, 1.74, 1.54);
  addPanel(14.0, 1.15, [0, 2.2, 11.5], 1.35, 1.40, 1.48);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const target = pmrem.fromScene(envScene, 0.012);
  pmrem.dispose();
  disposables.forEach((d) => d.dispose());
  return target;
}
