/**
 * Ultra-lightweight 65mm Cinema Optical Finishing ShaderPass (< 0.15ms on Intel Arc):
 * - Subtle corner-only radial chromatic aberration (center remains 100% razor-sharp)
 * - Soft dark-velvet optical vignette cradling the hero silhouette
 * - Micro cinema split-tone polish + organic fine film grain eliminating digital banding
 */
export const CinemaFinishShader = {
  name: 'CinemaFinishShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0.0 },
    uAberration: { value: 0.0012 },
    uVignette: { value: 0.38 },
    uGrain: { value: 0.0085 },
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
    uniform float uTime;
    uniform float uAberration;
    uniform float uVignette;
    uniform float uGrain;

    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);

      // Zero chromatic dispersion at optical center; ultra-delicate lens prism at outer edges only
      vec2 caOffset = centered * (r2 * uAberration * 3.2);
      float r = texture2D(tDiffuse, vUv + caOffset).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - caOffset).b;
      vec3 col = vec3(r, g, b);

      // Subtle luxury cinema split-tone: whisper cool indigo in deep shadows, creamy pearl in highlights
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float shadowMask = smoothstep(0.25, 0.0, luma);
      float highMask = smoothstep(0.55, 1.0, luma);
      col += vec3(-0.0015, -0.0005, 0.0040) * shadowMask * luma;
      col += vec3(0.010, 0.004, -0.004) * highMask * 0.35;

      // Soft optical cinema vignette preserving velvety pure obsidian periphery
      float vig = 1.0 - smoothstep(0.22, 0.92, r2 * 2.15) * uVignette;
      col *= vig;

      // Organic fine 65mm film micro-grain (strongest in mid-dark gradients, restrained in pure black)
      float grainSeed = fract(uTime * 0.67);
      float grain = (hash12(gl_FragCoord.xy + grainSeed * 197.0) - 0.5) * uGrain * (0.45 + 0.55 * smoothstep(0.0, 0.18, luma));
      col += vec3(grain);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};
