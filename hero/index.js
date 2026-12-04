// Hero 3D scene: the club mascot (mascot.js). Loaded dynamically so that if
// three.js can't be fetched, the empty space is removed and the hero still works.
const container = document.querySelector(".hero-3d");

if (container) {
  import("./mascot.js")
    .then((scene) => scene.start(container))
    .then(() => container.classList.add("is-ready"))
    .catch((error) => {
      console.warn("Hero 3D scene could not load:", error);
      container.remove();
    });
}
