// Version 2: the club mascot, the smiling die with gloved hands. It drops in,
// turned towards the headline, and waves, its other arm relaxed at its side.
// Its eyes follow the cursor and it blinks now and then.
import * as THREE from "three";
import {
  COLORS,
  FACE,
  TILE,
  addOutline,
  atlasTexture,
  createStage,
  edgeFor,
  frameCamera,
  reduceMotion,
  roundedBox,
  toonMaterial,
} from "./common.js";

const BODY_RADIUS = 0.16;
const BODY = 0.8; // body scale, so the arms read as chunky next to it
const ARM = 0.1; // arm thickness
const HAND = 1.25; // glove scale
const LINE = 0.028; // outline thickness for arms and gloves
const YAW = THREE.MathUtils.degToRad(-26); // turned left, towards the headline

// ---------- Body texture ----------
function dot(ctx, x, y, rx, ry = rx) {
  ctx.beginPath();
  ctx.ellipse(TILE * x, TILE * y, TILE * rx, TILE * ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

// The mouth is painted on; the eyes are separate shapes so they can move
function drawMouth(ctx) {
  const mouth = new Path2D();
  mouth.moveTo(TILE * 0.27, TILE * 0.57);
  mouth.quadraticCurveTo(TILE * 0.5, TILE * 0.64, TILE * 0.76, TILE * 0.53);
  mouth.bezierCurveTo(TILE * 0.72, TILE * 0.78, TILE * 0.36, TILE * 0.82, TILE * 0.27, TILE * 0.57);
  ctx.fillStyle = COLORS.ink;
  ctx.fill(mouth);
  ctx.save();
  ctx.clip(mouth);
  ctx.fillStyle = COLORS.pink;
  dot(ctx, 0.52, 0.79, 0.11, 0.07);
  ctx.restore();

  // Little lines at the corners of the smile
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = TILE * 0.014;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(TILE * 0.23, TILE * 0.555);
  ctx.lineTo(TILE * 0.3, TILE * 0.575);
  ctx.moveTo(TILE * 0.73, TILE * 0.54);
  ctx.lineTo(TILE * 0.8, TILE * 0.51);
  ctx.stroke();
}

function drawBodyTile(ctx, face) {
  ctx.fillStyle = COLORS.white;
  ctx.fillRect(0, 0, TILE, TILE);
  ctx.fillStyle = COLORS.ink;
  const pip = (x, y) => dot(ctx, x, y, 0.058, 0.075);
  if (face === FACE.front) drawMouth(ctx);
  // Two rows of three on the side that shows, as in the logo
  if (face === FACE.right) for (const y of [0.3, 0.7]) for (const x of [0.28, 0.5, 0.72]) pip(x, y);
  // Two on top, side by side as seen from the front
  if (face === FACE.top) for (const y of [0.32, 0.68]) dot(ctx, 0.5, y, 0.07, 0.058);
  // Hidden faces follow a real die: opposite faces add up to 7, with the
  // face standing in for the 3, so the back is a 4
  if (face === FACE.left) dot(ctx, 0.5, 0.5, 0.09, 0.11); // 1, opposite the 6
  if (face === FACE.back) for (const [x, y] of [[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]]) pip(x, y);
  if (face === FACE.bottom) for (const [x, y] of [[0.3, 0.3], [0.7, 0.3], [0.5, 0.5], [0.3, 0.7], [0.7, 0.7]]) pip(x, y); // 5, opposite the 2
}

// ---------- Eyes ----------
// Tall ink ovals with a small highlight, sitting just in front of the face.
// Positions are in the box's own units (the front face is at z = 1).
const EYES = [-0.26, 0.3];
const EYE_Y = 0.28;
function makeEye() {
  const eye = new THREE.Group();
  const flat = (color, offset) =>
    new THREE.MeshBasicMaterial({ color, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset });
  const oval = new THREE.Mesh(new THREE.CircleGeometry(1, 40), flat(COLORS.ink, -1));
  oval.scale.set(0.1, 0.19, 1);
  const shine = new THREE.Mesh(new THREE.CircleGeometry(1, 24), flat(COLORS.white, -2));
  shine.scale.set(0.038, 0.048, 1);
  shine.position.set(0.035, 0.085, 0.001);
  eye.add(oval, shine);
  return eye;
}

// ---------- Gloves and arms ----------
// Smooth shading (no toon bands) and one clean outline around each limb:
// the outlines are drawn first without writing depth, then the white parts
// cover them, so only the outer silhouette is left and no slivers show where
// fingers, palm and cuff overlap.
const white = new THREE.MeshLambertMaterial({ color: COLORS.white });
const limbOutline = new THREE.MeshBasicMaterial({ color: COLORS.ink, side: THREE.BackSide, depthWrite: false });

function part(geometry, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1]) {
  const mesh = new THREE.Mesh(geometry, white);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  mesh.scale.set(...scale);
  mesh.castShadow = true;
  mesh.renderOrder = 2;
  const outline = addOutline(mesh, LINE / Math.max(...scale));
  outline.material = limbOutline;
  outline.renderOrder = 1;
  return mesh;
}

const finger = (length) => new THREE.CapsuleGeometry(0.068, length, 6, 14);
const cuff = new THREE.LatheGeometry(
  [
    [0, -0.07],
    [0.08, -0.07],
    [0.115, -0.06],
    [0.125, -0.03],
    [0.14, 0.05],
    [0.15, 0.1],
    [0.1, 0.11],
    [0, 0.11],
  ].map(([r, y]) => new THREE.Vector2(r, y)),
  28,
);

// Cartoon glove with the wrist at the origin, fingers along +y, palm to +z.
// "open" spreads the fingers for waving; "fist" curls them.
function glove(shape) {
  const hand = new THREE.Group();
  hand.scale.setScalar(HAND);
  // Flared cuff, lathed from one closed profile so its vertices are shared
  // and the outline has no cracks at the rims (a cylinder's split rim
  // normals leave a gap the page shows through)
  hand.add(part(cuff));
  hand.add(part(new THREE.TorusGeometry(0.15, 0.045, 12, 28), [0, 0.1, 0], [Math.PI / 2, 0, 0]));
  hand.add(part(new THREE.SphereGeometry(0.2, 28, 18), [0, 0.3, 0], [0, 0, 0], [1, 1.05, 0.62]));
  if (shape === "open") {
    for (const i of [-1, 0, 1]) {
      hand.add(part(finger(0.17), [i * 0.13, 0.52 - Math.abs(i) * 0.03, 0], [0, 0, -i * 0.3]));
    }
  } else {
    for (const x of [0.12, 0, -0.12]) hand.add(part(finger(0.1), [x, 0.42, 0.1], [1.35, 0, 0]));
  }
  hand.add(part(finger(0.12), [0.2, 0.3, 0.08], [0.3, 0, -1.05]));
  return hand;
}

// Rubber-hose arm: one smooth bend from the shoulder (inside the body) to the
// wrist (inside the glove's cuff). Both ends are capped so the outline never
// shows a gap. The group pivots at the shoulder, so rotating it swings the
// whole arm. `palm` is the direction the palm should face, in body space.
const v3 = (p) => new THREE.Vector3(...p);
function arm(shoulder, bend, wrist, palm) {
  const group = new THREE.Group();
  group.position.copy(v3(shoulder));
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(),
    v3(bend).sub(group.position),
    v3(wrist).sub(group.position),
  );
  group.add(part(new THREE.TubeGeometry(curve, 48, ARM, 16, false)));
  const cap = new THREE.SphereGeometry(ARM, 16, 12);
  group.add(part(cap, curve.getPoint(0).toArray()), part(cap, curve.getPoint(1).toArray()));

  // Fingers along the end of the arm, palm facing `palm`
  const y = curve.getTangent(1);
  const z = v3(palm).addScaledVector(y, -v3(palm).dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const hand = new THREE.Group();
  hand.position.copy(curve.getPoint(1));
  hand.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  group.add(hand);
  return { group, hand };
}

// ---------- Scene ----------
export async function start(container) {
  const stage = createStage(container, { fov: 24 });
  const { scene, camera } = stage;

  const box = new THREE.Mesh(
    roundedBox(BODY_RADIUS),
    toonMaterial({ map: atlasTexture(drawBodyTile), edge: edgeFor(BODY_RADIUS, 0.05) }),
  );
  box.castShadow = true;
  addOutline(box, 0.05);
  box.scale.setScalar(BODY);
  box.position.y = BODY;

  const eyes = EYES.map((x) => {
    const eye = makeEye();
    eye.position.set(x, EYE_Y, 1.002);
    box.add(eye);
    return eye;
  });

  // Waving arm: out from the left side, curving up to a raised hand with the
  // palm to the front. On this (its right) hand the thumb points inwards.
  const waving = arm([-0.55, BODY + 0.05, 0.4], [-1.45, BODY + 0.08, 0.55], [-1.35, BODY + 0.78, 0.6], [0, 0, 1]);
  waving.hand.add(glove("open"));

  // Relaxed arm on the side that shows: out and down to a fist, palm towards
  // the body. Mirrored so the thumb (on its left hand) points forwards.
  const relaxed = arm([0.55, BODY + 0.2, 0.15], [1.5, BODY + 0.12, 0.2], [1.38, BODY - 0.28, 0.25], [-1, 0, 0]);
  const fist = glove("fist");
  fist.scale.x = -HAND;
  relaxed.hand.add(fist);

  // body pivots at its base so squash and stretch keeps it on the floor
  const body = new THREE.Group();
  body.add(box, waving.group, relaxed.group);
  const mascot = new THREE.Group();
  mascot.add(body);
  mascot.rotation.y = YAW;
  scene.add(mascot);

  const target = new THREE.Vector3(-0.1, 1.05, 0);
  const placeCamera = () =>
    frameCamera(camera, target, { width: 4.6, height: 4.3, elevation: THREE.MathUtils.degToRad(26) });
  stage.onResize(placeCamera);

  // ---------- Eyes follow the cursor ----------
  // Only a mouse moves the eyes; on touch screens they stay looking left at
  // the headline
  const cursor = { x: null, y: null };
  const look = new THREE.Vector2(-1, 0.25);
  const gaze = look.clone();
  const eyeWorld = new THREE.Vector3();
  function aimEyes(snap = false) {
    if (cursor.x !== null) {
      // Where the face is on screen, in page pixels
      const r = container.getBoundingClientRect();
      box.localToWorld(eyeWorld.set(0.02, EYE_Y, 1)).project(camera);
      const fx = r.left + ((eyeWorld.x + 1) / 2) * r.width;
      const fy = r.top + ((1 - eyeWorld.y) / 2) * r.height;
      const dx = cursor.x - fx;
      const dy = fy - cursor.y;
      const d = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, d / 220);
      look.set((dx / d) * reach, (dy / d) * reach);
    }
    if (snap) gaze.copy(look);
    else gaze.lerp(look, 0.18);
    eyes.forEach((eye, i) => eye.position.set(EYES[i] + gaze.x * 0.11, EYE_Y + gaze.y * 0.08, 1.002));
  }

  let clock = 0;
  let waveStart = 1.0; // seconds after the entrance
  let nextBlink = 2.5;
  let hopStart = -10;

  function pose(t) {
    // Entrance: drop in from above, land with a squash, settle
    const drop = 0.55;
    let y = 0;
    let squash = 0;
    if (t < drop) {
      const u = t / drop;
      y = 6 * (1 - u * u);
      squash = -0.08 * u; // stretch while falling
    } else {
      const s = t - drop;
      squash = 0.2 * Math.exp(-7 * s) * Math.cos(16 * s);
      y = Math.max(0, 0.35 * Math.sin(Math.min(s / 0.32, 1) * Math.PI)) * Math.exp(-2 * s);
    }
    // Hop when clicked
    const h = t - hopStart;
    if (h > 0 && h < 0.5) {
      y += 0.4 * Math.sin((h / 0.5) * Math.PI);
      squash = -0.06 * Math.sin((h / 0.5) * Math.PI);
    } else if (h >= 0.5 && h < 1.4) {
      squash = 0.12 * Math.exp(-7 * (h - 0.5)) * Math.cos(16 * (h - 0.5));
    }
    body.position.y = y;
    const breathe = t > drop ? 0.012 * Math.sin(t * 2.4) : 0;
    body.scale.set(1 + squash * 0.6, 1 - squash + breathe, 1 + squash * 0.6);

    // Wave for two seconds, then rest for a few
    const w = t - waveStart;
    const envelope = w > 0 && w < 2.2 ? Math.sin((w / 2.2) * Math.PI) : 0;
    const phase = w * Math.PI * 2 * 2.1;
    // The whole arm swings from the shoulder, outwards from upright and back,
    // so the hand never crosses over the body. The hand stays fixed to it.
    waving.group.rotation.z = envelope * (0.15 + 0.15 * Math.sin(phase));
    if (w > 5.6) waveStart = t + 0.2;
    body.rotation.z = -0.025 * envelope * Math.sin(phase); // lean into the wave
    relaxed.group.rotation.z = 0.03 * Math.sin(t * 2.4 + 1);

    // Blink every few seconds
    const b = t - nextBlink;
    const blink = b > 0 && b < 0.14 ? 0.1 : 1;
    eyes.forEach((eye) => (eye.scale.y = blink));
    if (b > 0.14) nextBlink = t + 2.5 + Math.random() * 3;

    aimEyes();
  }

  if (reduceMotion.matches) {
    pose(3);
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
    pose(time - clock);
    return true;
  });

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
  container.style.cursor = "default";
  container.addEventListener("pointermove", (event) => {
    container.style.cursor = overMascot(event) ? "pointer" : "default";
  });
  container.addEventListener("click", (event) => {
    if (!overMascot(event)) return;
    // Hop and wave again
    const t = stage.now() - clock;
    if (t > 1.5 && t - hopStart > 1.4) {
      hopStart = t;
      waveStart = t + 0.35;
    }
  });
  window.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    cursor.x = event.clientX;
    cursor.y = event.clientY;
  });
  document.documentElement.addEventListener("pointerleave", () => {
    cursor.x = cursor.y = null;
    look.set(-1, 0.25);
  });
}
