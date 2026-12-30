// The club mascot: a white die with a face, dark arms and white gloves. It
// drops in, turned towards the headline, and keeps waving with both hands,
// rocking from side to side and chatting away. Its eyes follow the cursor, it
// blinks now and then, and clicking it makes it hop and pull a cute face.
// The model is mascot.glb, exported from Blender; all the movement is here.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createStage, frameCamera, reduceMotion } from "./common.js?v=9";
import { loadPieces } from "./pieces.js?v=10";

const MODEL = new URL("./mascot.glb?v=1", import.meta.url).href;
const rad = THREE.MathUtils.degToRad;
const YAW = rad(-24); // turned left, towards the headline
const EDGE = 0.25; // the die's edge rounding; its half width is 1
const FACE = new THREE.Vector3(0, 0.1, 1);

// Eyelid angles, open and shut
const LIDS = { LidUpper: [rad(-60), rad(30)], LidLower: [rad(72), rad(33)] };

// How an elbow bend is shared along the arm's bones, so it curves like a hose
const BEND = [0, 0.17, 0.22, 0.23, 0.21, 0.17];

const DROP = 0.55; // seconds to fall in
const HOP = 0.5; // seconds in the air when clicked
const CUTE = 2.4; // seconds the cute face lasts
const WAVES_PER_SECOND = 1.4;

// What the mouth does, on a loop: time in seconds, then how much of each
// shape in the model to use (Wide, Round, Smile). All zero is a plain open
// smile. It says "hello!", laughs along, and closes to a smile for a moment.
const CHAT = [
  [0, 0, 0, 1],
  [0.2, 0.7, 0, 0],
  [0.42, 0, 0, 0.35],
  [0.68, 0, 1, 0],
  [1.1, 1, 0, 0],
  [1.45, 0.1, 0, 0],
  [1.8, 1, 0, 0],
  [2.15, 0.1, 0, 0],
  [2.5, 0.9, 0, 0],
  [3, 0, 0, 0.5],
  [3.4, 0, 0, 1],
  [4.2, 0, 0, 1],
  [4.5, 0.6, 0, 0],
  [4.8, 0, 0.7, 0],
  [5.15, 0.9, 0, 0],
  [5.7, 0.2, 0, 0],
  [6.2, 0, 0, 1],
];
function chat(t) {
  const time = t % CHAT.at(-1)[0];
  const i = CHAT.findIndex((key) => key[0] > time);
  const [a, b] = [CHAT[i - 1], CHAT[i]];
  const k = THREE.MathUtils.smoothstep(time, a[0], b[0]);
  return [1, 2, 3].map((n) => a[n] + (b[n] - a[n]) * k);
}

// ---------- Rig ----------
// Bones are turned about the die's own axes, so left and right mirror cleanly:
// x points to its left, y up, z out of its face
const euler = new THREE.Euler();
const turned = new THREE.Quaternion();
function rigBone(bone, root) {
  const local = bone.quaternion.clone();
  const rest = new THREE.Quaternion();
  for (let node = bone; node !== root; node = node.parent) rest.premultiply(node.quaternion);
  const inverse = rest.clone().invert();
  return (x, y, z) => {
    turned.setFromEuler(euler.set(x, y, z)).premultiply(inverse).multiply(rest);
    bone.quaternion.copy(local).multiply(turned);
  };
}

function makeArm(dice, side, name) {
  const get = (bone) => rigBone(dice.getObjectByName(`${bone}_${name}`), dice);
  const chain = BEND.map((_, i) => get(`arm${i + 1}`));
  const hand = get("hand");
  const fingers = [1, 2, 3].map((i) => get(`finger${i}`));
  const thumb = get("thumb");

  // Angles are in degrees; each part follows a little behind the one before
  return (phase) => {
    const swing = (lag) => Math.sin(phase - lag);
    const lift = rad(14 + 5 * swing(0));
    const bend = rad(36 + 19 * swing(0.35));
    chain.forEach((turn, i) => turn(0, i ? 0 : rad(-10 * side), side * (i ? bend * BEND[i] : lift)));
    hand(0, 0, side * rad(2 + 14 * swing(0.9)));
    fingers.forEach((turn, i) => turn(0, -side * rad(8 + 5 * swing(1.8 + 0.2 * i)), side * rad(6 * swing(1.4))));
    thumb(0, 0, -side * rad(6 * swing(1.2)));
  };
}

// Puts a node inside a group so it can turn about its parent's centre,
// whatever offset the exporter gave the node itself
function pivot(node) {
  const group = new THREE.Group();
  node.parent.add(group);
  group.add(node);
  return group;
}

// ---------- Cute face ----------
// Happy arched eyes and rosy cheeks, laid over the face while it lasts
function makeCuteFace(dice) {
  const ink = new THREE.MeshStandardMaterial({ color: "#1f1f1d", roughness: 0.35 });
  const points = Array.from({ length: 25 }, (_, i) => {
    const a = (Math.PI * i) / 24;
    return new THREE.Vector3(0.15 * Math.cos(a), 0.16 * Math.sin(a) - 0.07, 0);
  });
  const line = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 40, 0.036, 12);
  const end = new THREE.SphereGeometry(0.036, 16, 12);

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, "rgba(255, 120, 130, 0.85)");
  glow.addColorStop(0.45, "rgba(255, 120, 130, 0.55)");
  glow.addColorStop(1, "rgba(255, 120, 130, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const rosy = new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0, depthWrite: false });

  const arches = [-1, 1].map((side) => {
    const arch = new THREE.Group();
    arch.add(new THREE.Mesh(line, ink));
    for (const p of [points[0], points.at(-1)]) {
      const cap = new THREE.Mesh(end, ink);
      cap.position.copy(p);
      arch.add(cap);
    }
    arch.position.set(side * 0.36, 0.2, 1.012);
    arch.visible = false;
    const cheek = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.25), rosy);
    cheek.position.set(side * 0.56, -0.1, 1.004);
    dice.add(arch, cheek);
    return arch;
  });
  const eyes = ["L", "R"].map((n) => dice.getObjectByName(`Eye_${n}`));

  // The real eyes squeeze shut over the first half, then the arches pop in
  return (amount) => {
    const pop = THREE.MathUtils.clamp((amount - 0.5) * 2, 0, 1);
    rosy.opacity = amount;
    for (const eye of eyes) eye.visible = pop === 0;
    for (const arch of arches) {
      arch.visible = pop > 0;
      arch.scale.setScalar(0.6 + pop * 0.4 + 0.25 * Math.sin(pop * Math.PI));
    }
    return Math.min(1, amount * 2); // how far shut the eyelids are
  };
}

// ---------- Scene ----------
export async function start(container) {
  // The game pieces are a bonus: without them the mascot still appears
  const [{ scene: model }, pieces] = await Promise.all([
    new GLTFLoader().loadAsync(MODEL),
    loadPieces().catch(() => null),
  ]);
  const stage = createStage(container, { fov: 24 });
  const { scene, camera } = stage;

  model.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = node.receiveShadow = true;
    if (node.material.name === "Eye shine") {
      node.material = new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false });
      node.castShadow = node.receiveShadow = false;
    }
    // Eyes sit too close to their lids for shadows to stay clean
    if (/^(EyeBall|Lid)/.test(node.name)) node.castShadow = node.receiveShadow = false;
    if (node.isSkinnedMesh) {
      // The arms move a long way from their rest pose, so give them generous
      // bounds for clicks and never cull them
      node.frustumCulled = false;
      node.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4);
    }
  });

  const dice = model.getObjectByName("Dice"); // its origin is the die's centre
  const arms = [makeArm(dice, 1, "L"), makeArm(dice, -1, "R")];
  const eyes = ["L", "R"].map((n) => ({
    ball: pivot(dice.getObjectByName(`EyeBall_${n}`)),
    lids: Object.entries(LIDS).map(([lid, angles]) => [pivot(dice.getObjectByName(`${lid}_${n}`)), angles]),
  }));

  const cuteFace = makeCuteFace(dice);
  const tongue = pivot(dice.getObjectByName("Tongue"));
  const lips = [];
  dice.getObjectByName("Mouth").traverse((node) => node.morphTargetInfluences && lips.push(node));
  const mouth = [0, 0, 0];
  function setMouth([wide, round, smile], ease = 1) {
    [wide, round, smile].forEach((value, i) => (mouth[i] += (value - mouth[i]) * ease));
    for (const { morphTargetInfluences, morphTargetDictionary } of lips) {
      ["Wide", "Round", "Smile"].forEach((name, i) => (morphTargetInfluences[morphTargetDictionary[name]] = mouth[i]));
    }
    tongue.position.set(0, -0.065 * mouth[0] + 0.02 * mouth[1], -0.05 * mouth[1] - 0.15 * mouth[2]);
  }

  // body scales from the floor, so squash and stretch keeps it grounded
  const body = new THREE.Group();
  body.add(model);
  const mascot = new THREE.Group();
  mascot.add(body);
  mascot.rotation.y = YAW;
  scene.add(mascot);
  if (pieces) scene.add(pieces.group);

  const target = new THREE.Vector3(0, 0.95, 0);
  const placeCamera = () => frameCamera(camera, target, { width: 5.2, height: 3.4, elevation: rad(16) });
  stage.onResize(placeCamera);

  // ---------- Eyes follow the cursor ----------
  // Only a mouse moves the eyes; on touch screens they stay looking left at
  // the headline
  const cursor = { x: null, y: null };
  const AHEAD = new THREE.Vector2(-0.35, 0.1);
  const look = AHEAD.clone();
  const gaze = look.clone();
  const faceOnScreen = new THREE.Vector3();
  function aimEyes(snap = false) {
    if (cursor.x !== null) {
      // Where the face is on screen, in page pixels
      const r = container.getBoundingClientRect();
      dice.localToWorld(faceOnScreen.copy(FACE)).project(camera);
      const fx = r.left + ((faceOnScreen.x + 1) / 2) * r.width;
      const fy = r.top + ((1 - faceOnScreen.y) / 2) * r.height;
      const dx = cursor.x - fx;
      const dy = fy - cursor.y;
      const d = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, d / 260);
      look.set((dx / d) * reach, (dy / d) * reach);
    }
    if (snap) gaze.copy(look);
    else gaze.lerp(look, 0.18);
    for (const { ball } of eyes) ball.rotation.set(-gaze.y * 0.3, gaze.x * 0.42, 0);
  }

  function setBlink(shut) {
    for (const { lids } of eyes) {
      for (const [lid, [open, closed]] of lids) lid.rotation.x = open + (closed - open) * shut;
    }
  }

  // Tilts the die onto a bottom edge, rolling over the rounding, so it always
  // touches the floor
  function rock(angle) {
    const flat = 1 - EDGE;
    const side = angle >= 0 ? 1 : -1;
    dice.rotation.z = -angle;
    dice.position.x = side * flat * (1 - Math.cos(angle)) + flat * Math.sin(angle) + EDGE * angle;
    dice.position.y = EDGE + flat * (Math.abs(Math.sin(angle)) + Math.cos(angle));
  }

  let last = 0;
  let phase = 0; // of the wave
  let cute = 0; // eases to 1 while pulling the face
  let cuteUntil = -10;
  let nextBlink = 2.5;
  let hopStart = -10;

  function pose(t) {
    // Entrance: drop in from above, land with a squash, settle
    let y = 0;
    let squash = 0;
    if (t < DROP) {
      const u = t / DROP;
      y = 6 * (1 - u * u);
      squash = -0.06 * u; // stretch while falling
    } else {
      const s = t - DROP;
      squash = 0.13 * Math.exp(-7 * s) * Math.cos(16 * s);
      y = Math.max(0, 0.3 * Math.sin(Math.min(s / 0.32, 1) * Math.PI)) * Math.exp(-2 * s);
    }
    // Hop when clicked, and the pieces hop with it
    const h = t - hopStart;
    const hop = h > 0 && h < HOP ? Math.sin((h / HOP) * Math.PI) : 0;
    if (hop) {
      y += 0.45 * hop;
      squash = -0.05 * hop;
    } else if (h >= HOP && h < 1.4) {
      squash = 0.09 * Math.exp(-7 * (h - HOP)) * Math.cos(16 * (h - HOP));
    }
    body.position.y = y;
    body.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5);

    const dt = Math.min(0.1, Math.max(0, t - last));
    last = t;
    cute += ((t < cuteUntil ? 1 : 0) - cute) * (1 - Math.exp(-16 * dt));
    if (cute < 0.002) cute = 0;
    if (cute > 0.998) cute = 1;

    // Wave all the time, faster when it is excited
    phase += dt * Math.PI * 2 * WAVES_PER_SECOND * (1 + 0.7 * cute);
    arms[0](phase);
    arms[1](phase - 0.5); // slightly late, so it is not a perfect mirror
    const settled = THREE.MathUtils.smoothstep(t, DROP, DROP + 0.8);
    const giggle = Math.sin(t * 26);
    rock(rad(4.5 * Math.sin(phase / 2) * (1 - cute) + (6 + 1.1 * giggle) * cute) * settled);

    if (t < DROP) setMouth([0, 1, 0]);
    else setMouth(cute > 0.3 ? [0.55 + 0.3 * giggle, 0, 0] : chat(t - DROP), 1 - Math.exp(-22 * dt));

    // Blink every few seconds
    const b = (t - nextBlink) / 0.2;
    const blink = b > 0 && b < 1 ? Math.min(1, 1.5 * Math.sin(b * Math.PI)) : 0;
    if (b >= 1) nextBlink = t + 2.5 + Math.random() * 3;
    setBlink(Math.max(blink, cuteFace(cute)));

    pieces?.update(t - DROP, hop);
    aimEyes();
  }

  // Hit-test the model itself, so the whole mascot (arms and gloves too)
  // is clickable and the space around it is not
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function overMascot(event) {
    const r = container.getBoundingClientRect();
    ndc.set(((event.clientX - r.left) / r.width) * 2 - 1, -((event.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return raycaster.intersectObject(mascot, true).length > 0;
  }

  if (reduceMotion.matches) {
    pose(3);
    rock(0);
    setMouth([0.4, 0, 0]);
    setBlink(0);
    // A click still gets the cute face, just without the hop
    let timer;
    container.addEventListener("click", (event) => {
      if (!overMascot(event)) return;
      setBlink(cuteFace(1));
      stage.render();
      clearTimeout(timer);
      timer = setTimeout(() => {
        setBlink(cuteFace(0));
        stage.render();
      }, CUTE * 1000);
    });
    // Still let the eyes follow the cursor, which is not big motion
    window.addEventListener("pointermove", (event) => {
      if (event.pointerType !== "mouse") return;
      cursor.x = event.clientX;
      cursor.y = event.clientY;
      aimEyes(true);
      stage.render();
    });
    stage.setUpdate(() => false);
    return;
  }

  stage.setUpdate((time) => {
    pose(time);
    return true;
  });

  container.style.cursor = "default";
  container.addEventListener("pointermove", (event) => {
    container.style.cursor = overMascot(event) ? "pointer" : "default";
  });
  container.addEventListener("click", (event) => {
    if (!overMascot(event)) return;
    // Hop and pull the cute face
    const t = stage.now();
    if (t > 1.2 && t - hopStart > 0.9) {
      hopStart = t;
      cuteUntil = t + CUTE;
    }
  });
  window.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    cursor.x = event.clientX;
    cursor.y = event.clientY;
  });
  document.documentElement.addEventListener("pointerleave", () => {
    cursor.x = cursor.y = null;
    look.copy(AHEAD);
  });
}
