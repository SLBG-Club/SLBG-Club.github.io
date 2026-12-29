// Building blocks for the mascot (mascot.js) and the meeples (meeples.js): a stage (renderer, camera,
// soft studio lighting, shadow-catching floor) and camera framing.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

export const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// Soft room light for the reflections, plus one warm light, which is returned
export function roomLight(renderer, scene) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();
  const sun = new THREE.DirectionalLight("#fff1dc", 2.1);
  scene.add(sun);
  return sun;
}

// ---------- Stage ----------
export function createStage(container, { fov = 26 } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.domElement.setAttribute("aria-hidden", "true");
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.5, 200);

  const sun = roomLight(renderer, scene);
  sun.position.set(-4, 12, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 7, bottom: -5, near: 4, far: 26 });
  sun.shadow.radius = 9;
  sun.shadow.blurSamples = 20;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;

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
