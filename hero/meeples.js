// The painted meeples on top of the section pictures. They hop, flip and
// cartwheel along the edge, with a rest between bursts. One small hidden
// renderer draws each piece in turn and the result is copied to that meeple's
// own canvas, so it costs very little. Until this loads, or when the visitor
// prefers reduced motion, the still images stay where they are.
import * as THREE from "three";
import { reduceMotion, roomLight } from "./common.js?v=9";
import { loadKit, paintedPiece } from "./pieces.js?v=10";

// Sizes are in model units, where a meeple is 0.9 tall
const MIDDLE = 0.45;
const VIEW = 1.55; // the square drawn around a meeple, with room to spin
const STILL = 1.12; // the same for the still images
const GRAVITY = 12;
const CROUCH = 0.13; // seconds
const LAND = 0.26;
const TURN = 2 * Math.PI;

const MOVES = {
  hop: { height: 0.4, travel: 0.75 },
  flip: { height: 1.05, travel: 0.5, spin: "x" },
  cartwheel: { height: 0.75, travel: 1.4, spin: "z" },
  twirl: { height: 0.6, travel: 0.25, spin: "y" },
};
const pick = (...options) => options[Math.floor(Math.random() * options.length)];
const newBurst = () => [pick("hop", "twirl"), pick("flip", "cartwheel"), pick("hop", "cartwheel", "flip")];

function createMeeple(still, kit) {
  const host = still.parentElement;
  const canvas = document.createElement("canvas");
  canvas.className = "meeple-live";
  canvas.setAttribute("aria-hidden", "true");
  host.append(canvas);

  // body (squash, from the feet) > spin (around the middle) > facing
  const body = new THREE.Group();
  const spin = new THREE.Group();
  const facing = new THREE.Group();
  const model = paintedPiece(kit, "Meeple", still.dataset.paint);
  spin.position.y = MIDDLE;
  facing.position.y = -MIDDLE;
  body.add(spin);
  spin.add(facing);
  facing.add(model);

  let unit = 1; // pixels per model unit
  let width = 0;
  let ceiling = Infinity; // how high it may jump
  let x = null;
  let from = 0;
  let to = 0;
  let direction = 1;
  let queue = ["flip", "hop", "cartwheel"];
  let move = null;
  let time = 0;
  let rest = 0.35;

  function resize() {
    const scale = host.clientWidth / (width || host.clientWidth);
    width = host.clientWidth;
    unit = still.offsetWidth / STILL;
    if (x === null) {
      x = still.offsetLeft + still.offsetWidth / 2;
      direction = x < width / 2 ? 1 : -1;
      facing.rotation.y = direction * 0.42;
    } else {
      [x, from, to] = [x * scale, from * scale, to * scale];
    }
    // When the copy sits above the picture, as on phones, stay clear of it
    const room = host.getBoundingClientRect().top - host.previousElementSibling.getBoundingClientRect().bottom;
    ceiling = room > 0 ? Math.max(0.2, room / unit - 1.1) : Infinity;
    canvas.style.width = canvas.style.height = `${VIEW * unit}px`;
  }

  function begin(name) {
    move = { ...MOVES[name], height: Math.min(MOVES[name].height, ceiling) };
    time = 0;
    const edge = 0.6 * unit;
    const travel = move.travel * unit;
    if (x + direction * travel > width - edge || x + direction * travel < edge) direction *= -1;
    from = x;
    to = x + direction * travel;
  }

  function update(dt) {
    time += dt;
    let height = 0;
    let squash = 0;
    let turned = 0;
    if (!move) {
      if (time > rest) begin(queue.shift());
    } else {
      const airTime = 2 * Math.sqrt((2 * move.height) / GRAVITY);
      const air = THREE.MathUtils.clamp((time - CROUCH) / airTime, 0, 1);
      const landed = (time - CROUCH - airTime) / LAND;
      height = 4 * move.height * air * (1 - air);
      turned = air < 1 ? THREE.MathUtils.lerp(air, THREE.MathUtils.smoothstep(air, 0, 1), 0.6) * TURN : 0;
      x = from + (to - from) * air;
      if (air === 0) squash = 0.17 * Math.sin((time / CROUCH) * (Math.PI / 2));
      else if (air < 1) squash = -0.07 * Math.abs(1 - 2 * air);
      else squash = 0.2 * (1 - landed) * Math.cos(landed * 5);
      if (landed >= 1) {
        squash = 0;
        if (queue.length) {
          begin(queue.shift());
        } else {
          move = null;
          time = 0;
          rest = 1 + Math.random() * 1.6;
          queue = newBurst();
        }
      }
    }
    body.scale.set(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6);
    spin.rotation.set(0, 0, 0);
    if (move?.spin) spin.rotation[move.spin] = turned * (move.spin === "x" ? 1 : move.spin === "z" ? -direction : direction);
    facing.rotation.y += (direction * 0.42 - facing.rotation.y) * (1 - Math.exp(-dt * 10));
    const half = (VIEW * unit) / 2;
    canvas.style.transform = `translate3d(${x - half}px, ${-(MIDDLE + height) * unit - half}px, 0)`;
  }

  return { host, still, canvas, body, resize, update, visible: false };
}

export async function start() {
  const stills = [...document.querySelectorAll(".meeple[data-paint]")];
  if (!stills.length) return;
  const kit = await loadKit();

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const sun = roomLight(renderer, scene);
  sun.intensity = 1.7;
  sun.position.set(-4, 7, 9);
  const camera = new THREE.OrthographicCamera(-VIEW / 2, VIEW / 2, VIEW / 2, -VIEW / 2, 0.1, 20);
  // Level with the meeple: seen from above, a turned one has its feet at two
  // different heights and looks as if it is sliding off the picture
  camera.position.set(0, MIDDLE, 6);

  const meeples = stills.map((still) => createMeeple(still, kit));

  function draw(meeple) {
    scene.add(meeple.body);
    renderer.render(scene, camera);
    scene.remove(meeple.body);
    const context = meeple.canvas.getContext("2d");
    context.clearRect(0, 0, meeple.canvas.width, meeple.canvas.height);
    context.drawImage(renderer.domElement, 0, 0);
  }

  function resize() {
    meeples.forEach((meeple) => meeple.resize());
    const ratio = Math.min(window.devicePixelRatio, 2);
    const pixels = Math.round(parseFloat(meeples[0].canvas.style.width) * ratio);
    renderer.setSize(pixels, pixels, false);
    for (const meeple of meeples) {
      meeple.canvas.width = meeple.canvas.height = pixels;
      meeple.update(0);
      draw(meeple);
    }
  }

  // Only the meeples on screen move, and nothing runs when there are none
  let frame = null;
  let last = 0;
  const tick = (now) => {
    frame = null;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    for (const meeple of meeples) {
      if (!meeple.visible) continue;
      meeple.update(dt);
      draw(meeple);
    }
    wake();
  };
  function wake() {
    if (frame !== null || reduceMotion.matches || !meeples.some((meeple) => meeple.visible)) return;
    frame = requestAnimationFrame(tick);
  }

  const showLive = () => {
    for (const { still, canvas } of meeples) {
      still.style.visibility = reduceMotion.matches ? "" : "hidden";
      canvas.hidden = reduceMotion.matches;
    }
    wake();
  };

  new ResizeObserver(resize).observe(meeples[0].host);
  const watcher = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) meeples.find(({ host }) => host === entry.target).visible = entry.isIntersecting;
      wake();
    },
    { rootMargin: "80px 0px 0px" },
  );
  meeples.forEach(({ host }) => watcher.observe(host));
  resize();
  showLive();
  reduceMotion.addEventListener("change", showLive);
}
