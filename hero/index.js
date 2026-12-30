// The 3D parts of the page: the club mascot in the hero (mascot.js) and the
// meeples on the pictures (meeples.js). Loaded dynamically so that if three.js
// can't be fetched, the hero closes its empty space and the meeples stay still.
const container = document.querySelector(".hero-3d");

if (container) {
  import("./mascot.js?v=10")
    .then((scene) => scene.start(container))
    .then(() => container.classList.add("is-ready"))
    .catch((error) => {
      console.warn("Hero 3D scene could not load:", error);
      container.remove();
    });
}

import("./meeples.js?v=11")
  .then((meeples) => meeples.start())
  .catch((error) => console.warn("The meeples will stay still:", error));
