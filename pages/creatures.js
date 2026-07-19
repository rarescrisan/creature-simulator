// pages/creatures.js
//
// The creature gallery page (served at http://localhost:3000/creatures).
// This is where you inspect the species up close on a rotating turntable;
// the world they inhabit is built separately in pages/world.js.
//
// The factory functions themselves (makeCreature, makePredator) now live in
// lib/creatures.js so this page AND the world page share one copy — design
// tweaks made there show up in both places.

import { useEffect, useRef } from "react";
import { makeCreature, makeGrazer, makePredator } from "../lib/creatures";

// The CDN build of Three.js. r128 is the classic UMD build that attaches a
// global `window.THREE` when loaded via a <script> tag. (Newer Three.js
// releases only ship ES modules, so we pin this version.)
const THREE_CDN_URL =
  "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";

export default function CreaturesPage() {
  // Stable handle to the <div> below, so we can attach the WebGL <canvas>
  // that Three.js creates.
  const mountRef = useRef(null);

  // useEffect with [] runs ONCE, in the browser only — Next.js also runs
  // this file on the server, where `window`/`document` don't exist, so all
  // DOM and WebGL work must live inside the effect.
  useEffect(() => {
    let renderer = null;
    let animationFrameId = null;
    let onWindowResize = null;

    const script = document.createElement("script");
    script.src = THREE_CDN_URL;

    script.onload = () => {
      if (!mountRef.current) return; // guard against dev-mode double mount

      const THREE = window.THREE;

      // =====================================================================
      // Scene setup (scene, camera, renderer, lights)
      // =====================================================================
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x111122);

      const camera = new THREE.PerspectiveCamera(
        75,
        window.innerWidth / window.innerHeight,
        0.1,
        1000
      );
      // Camera slightly above center and pulled back far enough to frame
      // all three creatures — including the grazer's head — as the
      // turntable swings them around.
      camera.position.set(0, 0.9, 6.2);
      camera.lookAt(0, 0.1, 0);

      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setPixelRatio(window.devicePixelRatio);
      mountRef.current.appendChild(renderer.domElement);

      // Directional light from the upper front-right: with flat shading,
      // an angled light is what makes each facet catch a different
      // brightness and gives the geometric look.
      const sun = new THREE.DirectionalLight(0xffffff, 1);
      sun.position.set(3, 4, 5);
      scene.add(sun);
      // Soft fill so shadowed facets aren't pure black.
      scene.add(new THREE.AmbientLight(0xffffff, 0.35));

      // =====================================================================
      // Build one of each species, side by side on a shared turntable
      // =====================================================================
      // The turntable is an empty group at the scene's center. All the
      // creatures are its CHILDREN, so spinning the turntable carries them
      // around together — like figurines on a rotating display stand.
      const turntable = new THREE.Group();

      // Same size (1) for every species so the silhouette comparison is
      // fair: round (friendly) vs long-and-low (predator) vs tall (grazer).
      const friendly = makeCreature(0x44aa88, 1); // teal = friendly
      const predator = makePredator(0x8b1e3f, 1); // dark red = dangerous
      const grazer = makeGrazer(0xd9a441, 1); //    golden = gentle giant

      // Stand them in a row across the axis. The y offsets differ because
      // each species has a different leg length (feet at 1.45 / 1.26 / 1.8
      // below their group origins); these values put every foot on the
      // same invisible floor at y = -1.10.
      friendly.position.set(-2.2, 0.35, 0);
      predator.position.set(2.2, 0.16, 0);
      grazer.position.set(0, 0.7, 0); // tallest in the middle

      turntable.add(friendly, predator, grazer);
      scene.add(turntable);

      // ---------------- Handle browser window resizing ----------------
      onWindowResize = () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
      };
      window.addEventListener("resize", onWindowResize);

      // ---------------- Animation loop ----------------
      // Rotate the turntable slowly around the vertical (y) axis — both
      // creatures ride it, so every side of each silhouette comes into view.
      const animate = () => {
        turntable.rotation.y += 0.005; // slow spin (radians per frame)

        renderer.render(scene, camera);
        animationFrameId = requestAnimationFrame(animate);
      };
      animate();
    };

    document.body.appendChild(script);

    // Cleanup on unmount: stop animating, remove listeners, tear down the
    // canvas so we don't leak WebGL contexts or duplicate scenes.
    return () => {
      if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
      if (onWindowResize) window.removeEventListener("resize", onWindowResize);
      if (renderer) {
        renderer.dispose();
        renderer.domElement.remove();
      }
      script.remove();
    };
  }, []);

  // Full-screen <div> that Three.js fills with its canvas.
  return (
    <div
      ref={mountRef}
      style={{
        width: "100vw",
        height: "100vh",
        margin: 0,
        overflow: "hidden",
      }}
    />
  );
}
