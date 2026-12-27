import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/**
 * Central tuning config for the speed-dependent peripheral Radial Motion Blur pass.
 * Adjust thresholds, strengths, or sample count here without touching shader code.
 */
export const RADIAL_BLUR_CONFIG = {
  enabledByDefault: true,
  startSpeedKmh: 165, // Ultra-minimal onset only at high racing speed
  maxSpeedKmh: 310, // Full (still very subtle) peripheral intensity near top speed
  maxStrengthChase: 0.008, // Ultra-minimal peripheral streak in chase cam
  maxStrengthCockpit: 0.011, // Ultra-minimal peripheral streak in cockpit/hood cam
  innerSharpRadius: 0.38, // Wide razor-sharp center around car & horizon
  outerBlurRadius: 0.96, // Soft peripheral ramp only at extreme screen edges
  smoothingRate: 7.0, // Framerate-independent exponential damping (1/s)
  camBlurMouseDeadzone: 1.85, // rad/s (~106°/s): gentle & normal mouse drags stay 100% razor sharp
  camBlurMouseFullSpeed: 6.2, // rad/s: strong sudden whip where AAA 180° shutter flick reaches cap
  camBlurMouseJerkThreshold: 7.5, // rad/s²: sudden acceleration threshold boosting crisp flick onset
  camBlurMouseMax: 0.0115, // Tasteful AAA 180° shutter cap (~1.15% screen width, never overdone)
  camBlurAttackRate: 34.0, // Instant onset on a sudden whip
  camBlurDecayRate: 26.0, // Snaps back sharp in <70ms once flick stops
  samples: 7, // Fixed GPU tap count (6–8 samples for fluid FPS)
} as const;

const RADIAL_BLUR_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 0.0 },
    uCamBlurVel: { value: new THREE.Vector2(0.0, 0.0) },
    uCenter: { value: new THREE.Vector2(0.5, 0.55) },
    uSafeYRange: { value: new THREE.Vector2(0.32, 0.56) },
    uAspect: { value: 16 / 9 },
    uInnerRadius: { value: RADIAL_BLUR_CONFIG.innerSharpRadius },
    uOuterRadius: { value: RADIAL_BLUR_CONFIG.outerBlurRadius },
    // GT7 Filmic Color Grading, Vignette & Subtle Sun Lens Flare (single-pass, zero extra RT cost)
    uGradeEnabled: { value: 0.0 },
    uGoldenTint: { value: 0.0 },
    uVignetteStrength: { value: 0.20 },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.5) },
    uSunFlareIntensity: { value: 0.0 },
    uSunFlareColor: { value: new THREE.Color(1.0, 0.88, 0.68) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform vec2 uCamBlurVel;
    uniform vec2 uCenter;
    uniform vec2 uSafeYRange;
    uniform float uAspect;
    uniform float uInnerRadius;
    uniform float uOuterRadius;
    uniform float uGradeEnabled;
    uniform float uGoldenTint;
    uniform float uVignetteStrength;
    uniform vec2 uSunScreenPos;
    uniform float uSunFlareIntensity;
    uniform vec3 uSunFlareColor;

    varying vec2 vUv;

    const int SAMPLES = ${RADIAL_BLUR_CONFIG.samples};

    // Deterministic spatial interleaved gradient noise (no time uniform => zero flicker)
    float interleavedGradientNoise(vec2 pixelPos) {
      return fract(52.9829189 * fract(dot(pixelPos, vec2(0.06711056, 0.00583715))));
    }

    vec3 applyGt7Grading(vec3 col) {
      // Subtle cool shadow lift / clean warm-neutral highlights / motorsport saturation
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float shadowMask = clamp(1.0 - smoothstep(0.04, 0.52, luma), 0.0, 1.0);
      float highMask = smoothstep(0.40, 0.95, luma);
      vec3 coolShadow = mix(vec3(0.955, 0.985, 1.035), vec3(0.93, 0.95, 1.05), uGoldenTint);
      col *= mix(vec3(1.0), coolShadow, shadowMask * 0.48);
      // Warm amber sunset kiss on sunlit highlights when in Golden Hour
      col *= mix(vec3(1.0), vec3(1.06, 0.985, 0.90), highMask * uGoldenTint * 0.55);
      // Rich motorsport saturation without neon clipping
      col = mix(vec3(luma), col, mix(1.06, 1.10, uGoldenTint));
      // Filmic S-curve micro-contrast around mid-grey for crisp daylight & sunset punch
      col = col * (1.0 + 0.045 * smoothstep(0.22, 0.88, luma)) - vec3(0.014 * (1.0 - smoothstep(0.0, 0.36, luma)));
      return max(col, vec3(0.0));
    }

    vec3 computeSunLensFlare(vec2 uv) {
      if (uSunFlareIntensity <= 0.001) return vec3(0.0);
      vec2 asp = vec2(uAspect, 1.0);
      vec2 toSun = (uv - uSunScreenPos) * asp;
      float dSun = length(toSun);

      // Soft warm backlit atmospheric veil + solar bloom corona + anamorphic horizontal streak
      float veil = exp(-dSun * 2.85) * mix(0.055, 0.095, uGoldenTint);
      float corona = exp(-dSun * dSun * 10.5) * 0.28 + exp(-dSun * 3.2) * 0.15;
      float streak =
        exp(-abs(toSun.y) * 26.0) * exp(-abs(toSun.x) * 1.55) * mix(0.18, 0.34, uGoldenTint) +
        exp(-abs(toSun.y) * 65.0) * exp(-abs(toSun.x) * 2.8) * 0.18;

      // Delicate optical aperture ghosts along the screen-center axis
      vec2 axis = vec2(0.5, 0.5) - uSunScreenPos;
      vec2 g1Pos = uSunScreenPos + axis * 0.58;
      vec2 g2Pos = uSunScreenPos + axis * 1.12;
      vec2 g3Pos = uSunScreenPos + axis * 1.48;
      float d1 = length((uv - g1Pos) * asp);
      float d2 = length((uv - g2Pos) * asp);
      float d3 = length((uv - g3Pos) * asp);
      float ghost1 = smoothstep(0.095, 0.015, d1) * 0.085;
      float ghost2 = smoothstep(0.145, 0.028, d2) * 0.055;
      float ring = exp(-pow((d3 - 0.11) / 0.018, 2.0)) * 0.045;

      vec3 tint = uSunFlareColor;
      return (veil + corona + streak) * tint
        + ghost1 * mix(tint, vec3(0.76, 0.88, 1.0), 0.35)
        + ghost2 * vec3(1.0, 0.84, 0.66)
        + ring * tint;
    }

    void main() {
      float segY = clamp(vUv.y, uSafeYRange.x, uSafeYRange.y);
      vec2 safeDelta = (vUv - vec2(uCenter.x, segY)) * vec2(uAspect, 1.0);
      float safeDist = length(safeDelta);
      float edgeMask = smoothstep(uInnerRadius, uOuterRadius, safeDist);
      edgeMask = pow(edgeMask, 1.25);

      vec2 dir = uCenter - vUv;
      float dirLen = max(length(dir), 0.0001);
      vec2 radialStep = (dir / dirLen) * (uStrength * edgeMask);
      // Keep the player car in the center crisp while background streaks softly during sudden camera whips
      float carClearMask = mix(0.32, 1.0, smoothstep(0.18, 0.54, safeDist));
      vec2 camStep = uCamBlurVel * carClearMask;

      vec4 color;
      if (length(radialStep) <= 0.0004 && length(camStep) <= 0.0004) {
        color = texture2D(tDiffuse, vUv);
      } else {
        float dither = (interleavedGradientNoise(gl_FragCoord.xy) - 0.5) * (0.42 / float(SAMPLES));
        vec4 accum = vec4(0.0);
        float weightSum = 0.0;
        for (int i = 0; i < SAMPLES; i++) {
          float frac = float(i) / float(SAMPLES - 1);
          float sampleFrac = i == 0 ? 0.0 : clamp(frac + dither, 0.0, 1.0);
          float camWeight = 1.0 - abs(frac - 0.5) * 0.9;
          float w = mix(1.0 - 0.62 * frac, camWeight, smoothstep(0.0004, 0.006, length(camStep)));
          vec2 sampleOffset = radialStep * sampleFrac + camStep * (sampleFrac - 0.5);
          vec2 sampleUv = clamp(vUv + sampleOffset, 0.001, 0.999);
          accum += texture2D(tDiffuse, sampleUv) * w;
          weightSum += w;
        }
        color = accum / weightSum;
      }

      if (uGradeEnabled > 0.5) {
        vec3 graded = applyGt7Grading(color.rgb);
        graded += computeSunLensFlare(vUv) * uSunFlareIntensity;
        // Subtle broadcast lens vignette (~0.20 edge falloff)
        vec2 vd = (vUv - vec2(0.5)) * vec2(1.15, 1.05);
        float vig = 1.0 - smoothstep(0.42, 0.98, length(vd)) * uVignetteStrength;
        color.rgb = graded * vig;
      }

      gl_FragColor = color;
    }
  `,
};

export function createRadialBlurPass(aspect: number): ShaderPass {
  const pass = new ShaderPass(RADIAL_BLUR_SHADER);
  pass.uniforms.uAspect.value = aspect;
  pass.enabled = false;
  return pass;
}

/**
 * Computes target UV-space peripheral streak length harmonized with dynamic FOV progress.
 */
export function computeRadialBlurStrength(
  speedKmh: number,
  cameraMode: 'chase' | 'cockpit' | 'dash' | 'hood' | 'bumper',
  fovProgress: number,
): number {
  const start = RADIAL_BLUR_CONFIG.startSpeedKmh;
  const max = RADIAL_BLUR_CONFIG.maxSpeedKmh;
  if (speedKmh <= start) return 0;

  const t = Math.min(1, Math.max(0, (speedKmh - start) / (max - start)));
  const eased = t * t * (3 - 2 * t);
  const maxStrength =
    cameraMode === 'chase'
      ? RADIAL_BLUR_CONFIG.maxStrengthChase
      : RADIAL_BLUR_CONFIG.maxStrengthCockpit;
  const fovHarmony = 0.88 + 0.12 * Math.min(1, Math.max(0, fovProgress));

  return eased * maxStrength * fovHarmony;
}

/**
 * Pure AAA-style (Forza / Gran Turismo 180° shutter) mouse-drag flick blur calculator.
 * Returns exact zero during slow/normal panning and triggers a restrained, capped directional
 * streak strictly on strong, sudden camera whips.
 */
export function computeMouseFlickBlurVector(
  velX: number,
  velY: number,
  prevAngSpeed: number,
  dt: number,
  intensitySetting: number,
): { x: number; y: number; angSpeed: number } {
  if (intensitySetting <= 0.001) {
    return { x: 0, y: 0, angSpeed: 0 };
  }

  const angSpeed = Math.hypot(velX, velY);
  const deadzone = RADIAL_BLUR_CONFIG.camBlurMouseDeadzone;
  if (angSpeed <= deadzone) {
    return { x: 0, y: 0, angSpeed };
  }

  const fullSpeed = RADIAL_BLUR_CONFIG.camBlurMouseFullSpeed;
  const t = Math.min(1, Math.max(0, (angSpeed - deadzone) / (fullSpeed - deadzone)));
  const eased = t * t * (3 - 2 * t);
  const speedCurve = Math.pow(eased, 1.35);

  const angAccel = Math.max(0, (angSpeed - prevAngSpeed) / Math.max(0.001, dt));
  const suddenness = Math.min(
    1,
    Math.max(0, (angAccel - RADIAL_BLUR_CONFIG.camBlurMouseJerkThreshold) / 18),
  );
  const flickGate = Math.min(
    1,
    0.35 + 0.65 * suddenness + Math.max(0, (angSpeed - 3.6) / 3.0) * 0.45,
  );

  const settingGain = 0.48 + 0.52 * Math.min(1, Math.max(0, intensitySetting));
  const maxMag = RADIAL_BLUR_CONFIG.camBlurMouseMax * settingGain;
  const mag = Math.min(maxMag, maxMag * speedCurve * flickGate);

  return {
    x: (velX / angSpeed) * mag,
    y: (velY / angSpeed) * mag,
    angSpeed,
  };
}
