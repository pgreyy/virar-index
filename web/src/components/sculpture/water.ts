// Intro water: a large horizontal field of glowing points seen in perspective from slightly above, running to the
// horizon and fading into haze. Ring waves travel outward from impacts (the sculpture settling, each wordmark letter
// landing), computed in the vertex shader:
//   h = amplitude * sin(k * (r - c * t)) * exp(-decay * t), only inside the wavefront (r < c * t)
// so the surface lifts, and crests glow brighter (brand accent) while troughs stay dim.
import type { Three } from "./build";

export type Impact = { x: number; z: number; t0: number; amp: number }; // t0 in seconds from intro start
const MAX_IMPACTS = 8;

export const WATER_COLORS = {
  dark: { crest: 0xd2e0fa, trough: 0x5f7fb3, additive: true, size: 2.8, alpha: 0.8 },
  light: { crest: 0x5f6b7d, trough: 0xb4c0d0, additive: false, size: 2.2, alpha: 0.45 },
};

export function buildWater(THREE: Three, scene: InstanceType<Three["Scene"]>, opts: { count: number; theme: "dark" | "light"; pixelRatio: number }) {
  const cols = Math.round(Math.sqrt(opts.count * 2.5)), rows = Math.round(opts.count / cols);
  const pos = new Float32Array(cols * rows * 3);
  let k = 0;
  for (let j = 0; j < rows; j++) {
    // rows spaced so the far field does not crowd: denser near the camera, sparser toward the horizon
    const f = j / (rows - 1);
    const z = 96 - 676 * Math.pow(f, 1.8); // from just in front of the camera (z 100) to the haze
    const width = 90 + 900 * f;
    for (let i = 0; i < cols; i++) {
      const jitter = ((i * 9301 + j * 49297) % 233280) / 233280 - 0.5;
      pos[k++] = -width / 2 + (i / (cols - 1)) * width + jitter * (width / cols);
      pos[k++] = 0;
      pos[k++] = z + jitter * 1.5;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));

  const c = WATER_COLORS[opts.theme];
  const impacts = Array.from({ length: MAX_IMPACTS }, () => new THREE.Vector4(0, 0, 1e6, 0));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: c.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uImpacts: { value: impacts },
      uCrest: { value: new THREE.Color(c.crest) },
      uTrough: { value: new THREE.Color(c.trough) },
      uSize: { value: c.size * opts.pixelRatio },
      uBaseAlpha: { value: c.alpha },
      uHazeNear: { value: 60 },
      uHazeFar: { value: 520 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec4 uImpacts[${MAX_IMPACTS}];
      uniform float uSize;
      varying float vLift;
      varying float vDepth;
      const float SPEED = 22.0;
      const float K = 0.55;
      const float DECAY = 1.1;
      void main() {
        vec3 p = position;
        float h = 0.12 * sin(p.x * 0.045 + uTime * 0.8) * sin(p.z * 0.06 + uTime * 0.55);
        for (int i = 0; i < ${MAX_IMPACTS}; i++) {
          vec4 im = uImpacts[i];
          float t = uTime - im.z;
          if (t <= 0.0 || im.w == 0.0) continue;
          float r = distance(p.xz, im.xy);
          float front = SPEED * t;
          if (r > front) continue;
          float edge = smoothstep(front, front - 6.0, r);
          h += im.w * sin(K * (r - front)) * exp(-DECAY * t) * edge / (1.0 + r * 0.015);
        }
        p.y += h;
        vLift = h;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vDepth = -mv.z;
        gl_PointSize = min(uSize * 6.0, uSize * (110.0 / vDepth) * (1.0 + clamp(h, 0.0, 1.5) * 0.6));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCrest;
      uniform vec3 uTrough;
      uniform float uHazeNear;
      uniform float uHazeFar;
      uniform float uBaseAlpha;
      varying float vLift;
      varying float vDepth;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float soft = smoothstep(0.5, 0.0, d);
        float glow = clamp(0.35 + vLift * 0.7, 0.0, 1.0);
        vec3 col = mix(uTrough, uCrest, glow);
        float haze = 1.0 - smoothstep(uHazeNear, uHazeFar, vDepth);
        gl_FragColor = vec4(col, soft * haze * (uBaseAlpha + (1.0 - uBaseAlpha) * glow));
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);

  return {
    setLevel: (y: number) => { points.position.y = y; },
    setImpacts: (list: Impact[]) => {
      impacts.forEach((v, i) => {
        const im = list[i];
        v.set(im ? im.x : 0, im ? im.z : 0, im ? im.t0 : 1e6, im ? im.amp : 0);
      });
    },
    setTime: (t: number) => { mat.uniforms.uTime.value = t; },
    dispose: () => { geo.dispose(); mat.dispose(); scene.remove(points); },
  };
}
