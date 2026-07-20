// pages/creatures.js
//
// The creature gallery page (served at http://localhost:3000/creatures).
// This is where you inspect the species up close on a rotating turntable;
// the world they inhabit is built separately in pages/world.js.
//
// The factory functions themselves (makeCreature, makePredator) now live in
// lib/creatures.js so this page AND the world page share one copy — design
// tweaks made there show up in both places.
//
// Inspecting: the turntable slowly rotates on its own, and you can DRAG
// with the mouse at any time — horizontal drag adds your own spin on top
// of the automatic one, vertical drag orbits the camera up and down.

import Link from "next/link";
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
    // Drag-to-inspect listeners, tracked so cleanup can remove them.
    let onPointerDown = null;
    let onPointerMove = null;
    let onPointerUp = null;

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
      // The camera rides an orbit arc around the turntable's center —
      // its exact spot is computed every frame in the animate loop from
      // the drag-controlled elevation angle. These numbers define the arc:
      const ORBIT_RADIUS = 6.3; // distance from the stand's center
      const LOOK_AT_Y = 0.1; //   aim point (roughly the creatures' middles)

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

      // ---------------- Drag to inspect ----------------
      // Two angles, both driven by dragging, both stacked on top of the
      // automatic motion rather than replacing it:
      //   dragYaw  — extra turntable spin from horizontal dragging. The
      //              auto-rotation keeps ticking underneath, so releasing
      //              the mouse never freezes the display.
      //   orbitPhi — the camera's elevation on its orbit arc, from
      //              vertical dragging. Clamped between just below level
      //              and nearly overhead.
      let dragging = false;
      let lastPointerX = 0;
      let lastPointerY = 0;
      let dragYaw = 0;
      let orbitPhi = 0.13; // matches the page's original camera height

      // Pointer events cover mouse, trackpad, and touch with one API.
      onPointerDown = (event) => {
        dragging = true;
        lastPointerX = event.clientX;
        lastPointerY = event.clientY;
        renderer.domElement.style.cursor = "grabbing";
      };
      // Move/up listen on the WINDOW, not the canvas: a drag that wanders
      // (or releases) outside the window edge still ends cleanly instead
      // of leaving the turntable stuck to the cursor.
      onPointerMove = (event) => {
        if (!dragging) return;
        // Pixels moved since the last event, scaled into radians.
        dragYaw += (event.clientX - lastPointerX) * 0.005;
        orbitPhi -= (event.clientY - lastPointerY) * 0.004;
        orbitPhi = Math.max(-0.2, Math.min(1.2, orbitPhi));
        lastPointerX = event.clientX;
        lastPointerY = event.clientY;
      };
      onPointerUp = () => {
        dragging = false;
        renderer.domElement.style.cursor = "grab";
      };
      renderer.domElement.style.cursor = "grab"; // advertise draggability
      renderer.domElement.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);

      // ---------------- Handle browser window resizing ----------------
      onWindowResize = () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
      };
      window.addEventListener("resize", onWindowResize);

      // ---------------- Animation loop ----------------
      let autoAngle = 0; // the ever-advancing automatic spin

      const animate = () => {
        // The turntable's final rotation is automatic spin + drag offset.
        // Because autoAngle keeps advancing even mid-drag, the subtle
        // rotation never stops — dragging just shifts your viewing angle.
        autoAngle += 0.005; // slow spin (radians per frame)
        turntable.rotation.y = autoAngle + dragYaw;

        // Place the camera on its orbit arc at the drag-controlled
        // elevation: sin lifts it, cos pulls it back, and it always aims
        // at the same point so the creatures stay centered.
        camera.position.set(
          0,
          LOOK_AT_Y + Math.sin(orbitPhi) * ORBIT_RADIUS,
          Math.cos(orbitPhi) * ORBIT_RADIUS
        );
        camera.lookAt(0, LOOK_AT_Y, 0);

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
      if (onPointerMove) window.removeEventListener("pointermove", onPointerMove);
      if (onPointerUp) window.removeEventListener("pointerup", onPointerUp);
      if (renderer) {
        if (onPointerDown)
          renderer.domElement.removeEventListener("pointerdown", onPointerDown);
        renderer.dispose();
        renderer.domElement.remove();
      }
      script.remove();
    };
  }, []);

  return (
    <>
      {/* Full-screen <div> that Three.js fills with its canvas. */}
      <div
        ref={mountRef}
        style={{
          width: "100vw",
          height: "100vh",
          margin: 0,
          overflow: "hidden",
        }}
      />

      {/* Menu button: back to the landing page at "/" — identical to the
          world page's. Next's <Link> swaps pages client-side. */}
      <Link
        href="/"
        style={{
          position: "fixed",
          top: 16,
          left: 16,
          color: "rgba(255, 255, 255, 0.9)",
          background: "rgba(0, 0, 0, 0.45)",
          padding: "6px 14px",
          borderRadius: 8,
          fontFamily: "system-ui, sans-serif",
          fontSize: 13,
          textDecoration: "none",
          cursor: "pointer",
        }}
      >
        Menu
      </Link>
    </>
  );
}
