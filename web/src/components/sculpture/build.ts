// The Virar mark as an extruded studio sculpture, shared by the footer art and the intro. The 4 icon paths of
// virar-lockup.svg go through three's SVGLoader and ExtrudeGeometry (depth 4 on the 44-unit icon, small bevel),
// lit by a warm key light from the upper left, a faint cool rim from behind right and a low ambient.
import { LOGO_PATHS } from "@/components/Logo";

export type Three = typeof import("three");
export type Loader = typeof import("three/examples/jsm/loaders/SVGLoader.js").SVGLoader;

export const rad = (d: number) => (d * Math.PI) / 180;
export const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

/** Per-part colors (pennant, left sail, right sail, hull) and lighting for each theme. */
export type SculptureTheme = {
  parts: [number, number, number, number];
  ambient: { color: number; intensity: number };
  key: number; // base key intensity
  flash: number; // extra key intensity while turning
  rim: number;
  contactShadow: number; // opacity of the soft shadow under the mark (0 = none)
};
// dark: the studio look on #0B0F14
export const DARK_MATERIALS: SculptureTheme = {
  parts: [0xc9ced6, 0xc9ced6, 0x5b8def, 0xc9ced6], ambient: { color: 0xffffff, intensity: 0.08 }, key: 2.4, flash: 1.4, rim: 0.9, contactShadow: 0,
};
// light "gallery": dark graphite on #EEF0F3, softer key, low warm ambient, soft contact shadow
export const LIGHT_MATERIALS: SculptureTheme = {
  parts: [0x5f6b7d, 0x3a4150, 0x0052ff, 0x5f6b7d], ambient: { color: 0xfff1e2, intensity: 0.35 }, key: 1.5, flash: 0.7, rim: 0.4, contactShadow: 0.22,
};
export const materialsFor = (theme: string | undefined) => (theme === "light" ? LIGHT_MATERIALS : DARK_MATERIALS);

export type Sculpture = {
  THREE: Three;
  renderer: InstanceType<Three["WebGLRenderer"]>;
  scene: InstanceType<Three["Scene"]>;
  camera: InstanceType<Three["PerspectiveCamera"]>;
  pivot: InstanceType<Three["Group"]>;
  key: InstanceType<Three["DirectionalLight"]>;
  iconH: number;
  visH: number; // visible world height at the sculpture's depth
  visW: number;
  resize: () => void; // re-measures the host; call layout after
  render: () => void;
  applyTheme: (t: SculptureTheme) => void; // recolors in place, no reload
  theme: SculptureTheme;
  dispose: () => void;
};

/** Loads three.js and the SVG loader (lazy). */
export const loadThree = () =>
  Promise.all([import("three"), import("three/examples/jsm/loaders/SVGLoader.js")]).then(([THREE, m]) => ({ THREE, SVGLoader: m.SVGLoader }));

/** Builds the sculpture in `host` (full-size canvas). Throws when WebGL is unavailable. */
export function buildSculpture(THREE: Three, SVGLoader: Loader, host: HTMLElement, mat: SculptureTheme): Sculpture {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  const canvas = renderer.domElement;
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const FOV = 30, DIST = 100;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1000);
  camera.position.set(0, 0, DIST);

  // the 4 icon paths, in svg order: pennant, left sail, right sail, hull
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44">${[LOGO_PATHS.pennant, LOGO_PATHS.leftSail, LOGO_PATHS.rightSail, LOGO_PATHS.hull]
    .map((d) => `<path d="${d}"/>`).join("")}</svg>`;
  const data = new SVGLoader().parse(svg);
  // the right sail (part 2) is brand blue with a slightly glossier finish; the other parts keep the matte finish
  const mats = mat.parts.map((c, i) => new THREE.MeshStandardMaterial({ color: c, roughness: i === 2 ? 0.35 : 0.55, metalness: i === 2 ? 0.15 : 0.1 }));
  const mark = new THREE.Group();
  const geos: InstanceType<Three["ExtrudeGeometry"]>[] = [];
  data.paths.forEach((p, i) => {
    const geo = new THREE.ExtrudeGeometry(SVGLoader.createShapes(p), {
      depth: 4, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.25, bevelSegments: 4, curveSegments: 32,
    });
    geos.push(geo);
    mark.add(new THREE.Mesh(geo, mats[i]));
  });
  mark.scale.set(1, -1, 1); // svg y points down
  const bb = new THREE.Box3().setFromObject(mark);
  mark.position.sub(bb.getCenter(new THREE.Vector3()));
  const iconH = bb.max.y - bb.min.y;
  const pivot = new THREE.Group();
  pivot.add(mark);
  scene.add(pivot);

  // soft contact shadow: a blurred ellipse just under the hull, facing the camera (moves with the mark, does not turn)
  const sc = document.createElement("canvas");
  sc.width = sc.height = 128;
  const g = sc.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(13,17,23,1)");
  grad.addColorStop(1, "rgba(13,17,23,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const shadowTex = new THREE.CanvasTexture(sc);
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: mat.contactShadow });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(iconH * 0.95, iconH * 0.16), shadowMat);
  shadow.position.set(0, -iconH * 0.52, -3);
  shadow.visible = mat.contactShadow > 0;
  pivot.add(shadow);

  const ambient = new THREE.AmbientLight(mat.ambient.color, mat.ambient.intensity);
  scene.add(ambient);
  const key = new THREE.DirectionalLight(0xfff1e0, mat.key); // warm white, upper left
  key.position.set(-40, 50, 60);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xb8cdf0, mat.rim); // faint cool rim, behind right
  rim.position.set(50, 15, -60);
  scene.add(rim);

  const s: Sculpture = {
    THREE, renderer, scene, camera, pivot, key, iconH, visH: 1, visW: 1, theme: mat,
    applyTheme: (t) => {
      s.theme = t;
      mats.forEach((m, i) => m.color.setHex(t.parts[i]));
      ambient.color.setHex(t.ambient.color);
      ambient.intensity = t.ambient.intensity;
      key.intensity = t.key;
      rim.intensity = t.rim;
      shadowMat.opacity = t.contactShadow;
      shadow.visible = t.contactShadow > 0;
    },
    resize: () => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      s.visH = 2 * DIST * Math.tan(rad(FOV / 2));
      s.visW = s.visH * camera.aspect;
    },
    render: () => renderer.render(scene, camera),
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      shadowMat.dispose(); shadowTex.dispose(); shadow.geometry.dispose(); renderer.dispose();
      canvas.remove();
    },
  };
  s.resize();
  return s;
}

/** Key light that follows a turn a little and brightens while turning, so the bevels flash. a = angle / max, speed 0..1. */
export function sweepLight(s: Sculpture, a: number, speed: number) {
  s.key.position.set(-40 + 22 * a, 50 - 6 * a, 60 - 12 * Math.abs(a));
  s.key.intensity = s.theme.key + s.theme.flash * speed;
}
