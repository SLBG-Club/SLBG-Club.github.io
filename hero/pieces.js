// Painted wooden game pieces on the table around the mascot. They drop in after
// it lands, and hop when it does. The shapes are in pieces.glb.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const MODEL = new URL("./pieces.glb?v=3", import.meta.url).href;
// The four classic player colours
const PAINT = { red: "#d6402e", yellow: "#efb127", green: "#2f9247", blue: "#2a6cb8" };

// shape, paint, x and z on the table, turn in degrees
const LAYOUT = [
  ["Meeple", "red", -1.78, 0.5, 26],
  ["Cube", "yellow", -1.3, 1.5, 30],
  ["SmallDie", "green", 0.92, 1.72, 24],
  ["Meeple", "blue", 1.64, 1.1, -28],
];

const FALL = 0.32; // seconds to drop onto the table

// The shapes, fetched once and shared with meeples.js
let kit = null;
export const loadKit = () => (kit ??= new GLTFLoader().loadAsync(MODEL).then(({ scene }) => scene));

export function paintedPiece(kit, shape, paint) {
  const model = kit.getObjectByName(shape).clone();
  model.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = node.receiveShadow = true;
    if (node.material.name === "Paint") {
      node.material = node.material.clone();
      node.material.color.set(PAINT[paint]);
    }
  });
  return model;
}

export async function loadPieces() {
  const kit = await loadKit();
  const group = new THREE.Group();
  const pieces = LAYOUT.map(([shape, paint, x, z, turn], i) => {
    const piece = new THREE.Group();
    piece.add(paintedPiece(kit, shape, paint));
    piece.position.set(x, 0, z);
    piece.rotation.y = THREE.MathUtils.degToRad(turn);
    group.add(piece);
    return { piece, start: 0.12 + i * 0.08, lean: i % 2 ? 0.16 : -0.16 };
  });

  // t: seconds since the mascot landed. hop: how far up its own hop it is, 0 to 1
  function update(t, hop) {
    for (const { piece, start, lean } of pieces) {
      const fall = (t - start) / FALL;
      piece.visible = fall > 0;
      const settle = THREE.MathUtils.clamp((fall - 1) * 1.6, 0, 1);
      piece.position.y = 2.4 * Math.max(0, 1 - fall * fall) + 0.07 * Math.sin(settle * Math.PI) + 0.4 * hop;
      piece.rotation.z = lean * hop;
    }
  }
  return { group, update };
}
