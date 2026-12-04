// Building blocks for the hero mascot (mascot.js): a stage (renderer, camera,
// lights, shadow-catching floor), a flat "illustrated" material with ink edge
// lines, an ink outline around a mesh's silhouette, and a rounded box with a
// texture atlas.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export const COLORS = {
  ink: "#1f1f1d",
  white: "#ffffff",
  pink: "#e8798a",
};

export const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// Three soft tones so the shapes read as 3D but still look flat and drawn
let gradient;
function toonGradient() {
  if (!gradient) {
    gradient = new THREE.DataTexture(new Uint8Array([150, 205, 255]), 3, 1, THREE.RedFormat);
    gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
    gradient.needsUpdate = true;
  }
  return gradient;
}

// Flat toon material. With `edge`, it also draws ink lines along a rounded
// box's edges: wherever the two largest components of the object-space
// normal are nearly equal, which is the middle of each rounded edge.
export function toonMaterial({ color = COLORS.white, map = null, edge = 0 } = {}) {
  const material = new THREE.MeshToonMaterial({ color, map, gradientMap: toonGradient() });
  if (!edge) return material;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uEdge = { value: edge };
    shader.uniforms.uInk = { value: new THREE.Color(COLORS.ink) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vObjNormal;")
      .replace(
        "#include <beginnormal_vertex>",
        "#include <beginnormal_vertex>\nvObjNormal = objectNormal;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vObjNormal;\nuniform float uEdge;\nuniform vec3 uInk;",
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec3 an = abs(normalize(vObjNormal));
        float m1 = max(an.x, max(an.y, an.z));
        float m3 = min(an.x, min(an.y, an.z));
        float m2 = an.x + an.y + an.z - m1 - m3;
        float d = m1 - m2;
        float aa = fwidth(d);
        diffuseColor.rgb = mix(diffuseColor.rgb, uInk, 1.0 - smoothstep(uEdge - aa, uEdge + aa, d));`,
      );
  };
  return material;
}

// Ink line width for toonMaterial's edge option, for a box edge radius
export const edgeFor = (radius, halfWidth = 0.05) => (Math.SQRT2 * halfWidth) / radius;

// Inverted hull: a copy pushed out along the normals, drawn back faces only
const outlineMaterial = new THREE.MeshBasicMaterial({ color: COLORS.ink, side: THREE.BackSide });
export function addOutline(mesh, thickness) {
  const geometry = mesh.geometry.clone();
  const pos = geometry.attributes.position;
  const nor = geometry.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(
      i,
      pos.getX(i) + nor.getX(i) * thickness,
      pos.getY(i) + nor.getY(i) * thickness,
      pos.getZ(i) + nor.getZ(i) * thickness,
    );
  }
  const outline = new THREE.Mesh(geometry, outlineMaterial);
  mesh.add(outline);
  return outline;
}

// ---------- Rounded box with a 3 x 2 texture atlas ----------
// Faces, and which local directions are "right" (u) and "up" (v) on each
// tile, so whatever is drawn on a tile appears upright on that face.
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
export const FACE = { top: 0, left: 1, front: 2, right: 3, back: 4, bottom: 5 };
const FACES = [
  { n: Y, u: Z, v: X }, // top (+y)
  { n: X.clone().negate(), u: Z, v: Y }, // left (-x)
  { n: Z, u: X, v: Y }, // front (+z)
  { n: X, u: Z.clone().negate(), v: Y }, // right (+x)
  { n: Z.clone().negate(), u: X.clone().negate(), v: Y }, // back (-z)
  { n: Y.clone().negate(), u: X, v: Z }, // bottom (-y)
];
export const TILE = 512;

// Box geometry of half size 1 with the given edge radius. Each triangle is
// projected onto the tile of the face it points at.
export function roundedBox(radius) {
  const geometry = new RoundedBoxGeometry(2, 2, 2, 8, radius);
  const pos = geometry.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const centre = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    centre.set(0, 0, 0);
    for (let k = 0; k < 3; k++) centre.add(p.fromBufferAttribute(pos, i + k));
    let tile = 0;
    let best = -Infinity;
    FACES.forEach((f, index) => {
      const d = centre.dot(f.n);
      if (d > best) {
        best = d;
        tile = index;
      }
    });
    const face = FACES[tile];
    const col = tile % 3;
    const row = Math.floor(tile / 3);
    for (let k = 0; k < 3; k++) {
      p.fromBufferAttribute(pos, i + k);
      const u = THREE.MathUtils.clamp(0.5 + 0.5 * p.dot(face.u), 0, 1);
      const v = THREE.MathUtils.clamp(0.5 + 0.5 * p.dot(face.v), 0, 1);
      uv[(i + k) * 2] = (col + u) / 3;
      uv[(i + k) * 2 + 1] = 1 - (row + 1 - v) / 2;
    }
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geometry;
}

// Canvas atlas: draw(ctx, faceIndex) paints one TILE x TILE tile
export function atlasTexture(draw) {
  const canvas = document.createElement("canvas");
  canvas.width = TILE * 3;
  canvas.height = TILE * 2;
  const ctx = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.redraw = () => {
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate((i % 3) * TILE, Math.floor(i / 3) * TILE);
      draw(ctx, i);
      ctx.restore();
    }
    texture.needsUpdate = true;
  };
  texture.redraw();
  return texture;
}

// ---------- Stage ----------
export function createStage(container, { fov = 26 } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.setAttribute("aria-hidden", "true");
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.5, 200);

  scene.add(new THREE.HemisphereLight("#ffffff", "#f3ead8", 2.1));
  const sun = new THREE.DirectionalLight("#ffffff", 1.5);
  sun.position.set(-5, 12, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12 });
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.ShadowMaterial({ color: "#3a2e14", opacity: 0.16 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // The scene supplies update(time) and returns true while it needs frames
  let update = () => false;
  let frame = null;
  let visible = true;
  const start = performance.now();

  const render = () => renderer.render(scene, camera);
  const tick = (now) => {
    frame = null;
    const more = update((now - start) / 1000);
    render();
    if (more && visible) frame = requestAnimationFrame(tick);
  };
  const wake = () => {
    if (frame === null && visible) frame = requestAnimationFrame(tick);
  };

  const onResize = [];
  new ResizeObserver(() => {
    renderer.setSize(container.clientWidth, container.clientHeight, false);
    camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
    onResize.forEach((fn) => fn());
    camera.updateProjectionMatrix();
    render();
  }).observe(container);

  // Only animate while the hero is on screen
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) wake();
  }).observe(container);

  return {
    scene,
    camera,
    renderer,
    sun,
    render,
    wake,
    now: () => (performance.now() - start) / 1000,
    onResize: (fn) => onResize.push(fn),
    setUpdate: (fn) => {
      update = fn;
      wake();
    },
  };
}

// Point the camera at target from a given elevation and azimuth, far enough
// back that a width x height area around the target fits the view
export function frameCamera(camera, target, { width, height, elevation, azimuth = 0 }) {
  const fov = THREE.MathUtils.degToRad(camera.fov);
  const fitHeight = height / (2 * Math.tan(fov / 2));
  const fitWidth = width / (2 * Math.tan(fov / 2) * camera.aspect);
  const distance = Math.max(fitHeight, fitWidth);
  camera.position.set(
    target.x + distance * Math.cos(elevation) * Math.sin(azimuth),
    target.y + distance * Math.sin(elevation),
    target.z + distance * Math.cos(elevation) * Math.cos(azimuth),
  );
  camera.lookAt(target);
  camera.updateProjectionMatrix();
}
