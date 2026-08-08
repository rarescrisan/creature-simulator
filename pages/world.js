// pages/world.js
//
// The world page (served at http://localhost:3000/world).
//
// The environment the creatures inhabit, explored in first person:
//   1. A low-poly terrain — a big plane whose vertices are pushed up and
//      down to form gentle hills, flat-shaded so every triangle is visible.
//   2. Sky-blue background + matching fog so hills dissolve at the horizon.
//   3. A bright directional "sun" plus soft ambient fill light.
//   4. A playable character — a dark stick figure driven in THIRD person:
//      click to lock the pointer, mouse to steer, WASD to walk, Space to
//      jump one creature-hop high (with WASD steering mid-air). The
//      character otherwise stays glued to the terrain, and the camera
//      follows from behind and slightly above. Two abilities: E conjures a
//      food pellet hovering in front of you that drops, bounces to rest,
//      and becomes regular food creatures can eat (a green sparkle marks
//      the meal); F strikes the nearest predator (-10 energy), scaring it
//      into fleeing directly away for several hops — with an arm swing to
//      sell the hit.
//   5. A small white crosshair fixed at screen center.
//   6. 40 friendly creatures scattered across the hills, each one snapped
//      down so its feet rest exactly on the ground surface.
//   7. Hop physics: every creature has a velocity vector, gravity pulls it
//      down each frame, and it travels by hopping in parabolic arcs —
//      launch up-and-forward, arc through the air, land on the terrain.
//   8. Scenery: 30 low-poly trees (cylinder trunk + cone top) and 15 gray
//      squashed-sphere rocks, each planted ON the ground surface. Trees
//      GROW over time toward a size cap, and once big enough they host
//      mushrooms around their base that regrow after being grazed.
//   9. Biomes: the terrain is vertex-colored by altitude — gray-green in
//      the low valleys, fading to rocky gray-brown on the high hills.
//  10. Survival: every creature has 0-100 energy that drains over time
//      (faster while hopping). Food grows as low-poly MUSHROOMS, sprouting
//      every second in same-species patches of 2-4. Cap color marks the
//      variety — white (+30), red (+15), yellow (+45); red and yellow
//      only occur in the wild, never from the player. A hungry creature
//      (energy < 60) hops toward the nearest food and
//      eats it. Each creature shows its energy as
//      a tiny floating bar; below 10 energy it flashes, and at 0 it dies —
//      fading out and leaving the world.
//  11. Herding: creatures spawn in herds of 10, and at every hop each one
//      steers toward the average position of neighbors within a medium
//      radius (cohesion) while pushing away from anyone inside its small
//      personal space (separation) — so herds clump but never pile up.
//      Hunger overrides herding: a hungry creature breaks away for food,
//      and the pull of the herd brings it back once it has eaten.
//  12. Reproduction happens through EATING: a creature that eats food has
//      a 10% chance to duplicate; a predator that eats a creature has a
//      30% chance. Chances DOUBLE while a species is struggling (under 20
//      creatures / 3 predators) and are 0% at its cap (50 / 6). Hard
//      floors guarantee neither species dies out: below 10 creatures or
//      2 predators, newcomers wander in from the wilds. Each refresh
//      starts the world with a random 40-50 creatures and 4-5 predators.
//  13. Predators: makePredator hunters with an appetite model. Above 60
//      energy they're sated — they wander and take no prey. Below 60 they
//      hunt: every hop homes in on the nearest living creature, and a
//      pounce that lands EATS it. Below 30 they're desperate: ground food
//      is on the menu too, whenever it's closer than the nearest
//      creature. Energy drains a bit slower than the creatures'. Their
//      bars are violet (creatures' are green-to-red), and a dashboard in
//      the corner counts the populations.
//  14. Birth: a second, ambient path to a growing population (separate
//      from the eat-and-duplicate chance above). A well-fed creature —
//      above a tunable energy threshold, with company nearby and no
//      predator around, and off its own cooldown — gives birth: its
//      energy drops to 50, and a smaller baby appears beside it and grows
//      to full size as it eats. Well-fed predators give birth the same
//      way, minus the company/safety checks. Both species' energy
//      threshold and cooldown are live-tunable from dashboard sliders,
//      and a running total of each species' births shows in the corner.

import Link from "next/link";
import { useEffect, useRef } from "react";
import { makeCreature, makePredator } from "../lib/creatures";

// Same CDN build of Three.js used by the creatures page (r128, the classic
// UMD build that attaches a global `window.THREE`).
const THREE_CDN_URL =
  "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";

// ---------------------------------------------------------------------------
// Tuning constants for the first-person controller
// ---------------------------------------------------------------------------
const PLAYER_WALK_SPEED = 10; //  world units per second
const CAMERA_DISTANCE = 7; //     how far the third-person camera trails behind
const MOUSE_SENSITIVITY = 0.0022; // radians of turn per pixel of mouse motion
const WALK_CYCLE_SPEED = 9; //     radians per second the gait phase advances
const WALK_SWING_AMPLITUDE = 0.55; // radians each leg/arm swings off center
const WALK_BLEND_RATE = 8; //      how fast the swing fades in/out (per second)

// ---------------------------------------------------------------------------
// Player abilities
// ---------------------------------------------------------------------------
const ARM_REACH = 3.0; //    max distance for attacking
const ATTACK_DAMAGE = 10; // energy the F ability takes from a predator
// E conjures a food pellet instead of feeding a creature directly. The
// pellet hovers briefly, then falls and bounces to rest:
const FOOD_HOVER_TIME = 0.5; //  seconds it hangs in the air before dropping
const FOOD_TOSS_SPEED = 1.5; //  gentle forward drift while it falls
const FOOD_BOUNCE = 0.45; //     restitution: vertical speed kept per bounce
const FOOD_FRICTION = 0.65; //   horizontal speed kept per bounce
const FOOD_SETTLE_SPEED = 1.2; // impacts slower than this stop bouncing
const FLEE_HOPS = 5; //      panic hops a struck predator makes before hunting again
const SWING_TIME = 0.35; //  seconds the attack arm-swing lasts
const SPARKLE_TIME = 0.8; // seconds the feed sparkle lives
// The starting population is re-rolled on every page refresh: 40 to 50
// creatures (floor of a random 0..10, added to 40).
const CREATURE_COUNT = 40 + Math.floor(Math.random() * 11);
const CREATURE_MAX = 50; // reproduction stops at this population
const TREE_COUNT = 30;
const ROCK_COUNT = 15;

// ---------------------------------------------------------------------------
// Tree growth
// ---------------------------------------------------------------------------
// Trees start small and grow continuously. Because a tree group's origin
// is at the base of its trunk, growing is just scaling the whole group —
// it rises out of the ground with no geometry rebuilding.
const TREE_GROW_RATE = 0.012; //   size per second: sapling to full in ~2 min
const TREE_MAX_SIZE = 2.0; //      the growth limit — a reasonably big tree
// Big trees host food: once a tree reaches MUSHROOM_SIZE, mushrooms sprout
// around its base and REGROW over time after creatures graze them away.
const TREE_MUSHROOM_SIZE = 1.4; //  minimum size to host mushrooms
const TREE_MUSHROOM_MAX = 3; //     mushrooms per tree at once
const TREE_MUSHROOM_REGROW = 12; // seconds between regrowth attempts

// ---------------------------------------------------------------------------
// Reproduction — tied to eating
// ---------------------------------------------------------------------------
// Duplication isn't an ambient timer; it happens at the moment of a meal,
// when an animal can "afford" a copy. Every roll checks the population cap
// first — at the cap, the chance is effectively 0%.
const CREATURE_EAT_DUPLICATE_CHANCE = 0.1; //  10% per food a creature eats
const PREDATOR_EAT_DUPLICATE_CHANCE = 0.3; // 30% per creature a predator eats

// Population safety rails, so the simulation can never fizzle out:
//   MIN         — a hard floor. If deaths drag a species below this,
//                 newcomers immediately wander in from the wilds.
//   BOOST_BELOW — a soft floor. While the population is under it, the
//                 duplication chance above is DOUBLED, so a struggling
//                 species recovers faster from every meal.
const CREATURE_MIN = 10;
const CREATURE_BOOST_BELOW = 20;
const PREDATOR_MIN = 2;
const PREDATOR_BOOST_BELOW = 3;

// ---------------------------------------------------------------------------
// Birth — a second, independent path to a growing population
// ---------------------------------------------------------------------------
// Unlike the eat-and-duplicate chance above (a dice roll at the moment of a
// meal), birth is a CONDITION checked every frame: whenever an animal meets
// it, it gives birth right then. A parent pays a flat energy cost and can't
// give birth again until its own cooldown timer runs out.
//
// The *_DEFAULT constants below only seed the dashboard sliders — once the
// page has mounted, the simulation always reads the sliders' live value
// (the creatureBirthEnergyRef/creatureBirthCooldownRef/etc. refs in
// WorldPage), so players can retune both numbers, per species, without a
// reload.
const CREATURE_BIRTH_ENERGY_DEFAULT = 80; //   min energy required to give birth
const CREATURE_BIRTH_COOLDOWN_DEFAULT = 30; // seconds before the same parent can again
const PREDATOR_BIRTH_ENERGY_DEFAULT = 80;
const PREDATOR_BIRTH_COOLDOWN_DEFAULT = 60;
const BIRTH_PARENT_ENERGY_AFTER = 50; //  energy cost of giving birth, both species
const BABY_ENERGY = 40; //                energy a newborn starts with
// A baby is spawned at a fraction of adult size and grows toward full size
// (1) a little at a time each time it eats — see BABY_GROWTH_PER_MEAL where
// creatures and predators gain energy from food/prey below.
const BABY_GROWTH_START = 0.5;
const BABY_GROWTH_PER_MEAL = 0.15;
// Creatures additionally need company and safety to give birth: at least 2
// other creatures within PROTECTION_RADIUS (so it's herds, not loners, that
// grow) and no predator within SAFE_RADIUS (a hunted creature won't stop to
// have a baby). Predators are solitary hunters, so neither check applies to
// their own birth condition below.
const CREATURE_BIRTH_PROTECTION_RADIUS = 10;
const CREATURE_BIRTH_PREDATOR_SAFE_RADIUS = 15;

// Terrain dimensions — used both to build the mesh and to look up heights.
const TERRAIN_SIZE = 240; //    world units on each side
const TERRAIN_SEGMENTS = 64; // grid squares along each side

// Water: one flat translucent plane at this height covers the whole map.
// Wherever the terrain dips below it reads as water — the deep valleys
// become LAKES, and a channel carved through the heightfield becomes the
// RIVER. Land above the plane simply hides it.
const WATER_LEVEL = -1.4;
const RIVER_WIDTH = 9; // how far the river's carving reaches from its centerline

// ---------------------------------------------------------------------------
// Physics tuning for the creatures' hops
// ---------------------------------------------------------------------------
// GRAVITY is downward acceleration in units/second². Earth is 9.8, but game
// gravity usually runs 2-3x stronger — realistic gravity feels floaty and
// slow at this scale. 25 gives quick, bouncy little hops.
//
// These three numbers fully determine the hop's shape:
//   time in the air     = 2 * HOP_UP_SPEED / GRAVITY          ≈ 0.52s
//   peak height         = HOP_UP_SPEED² / (2 * GRAVITY)       ≈ 0.85 units
//   distance per hop    = HOP_FORWARD_SPEED * time in the air ≈ 1.8 units
const GRAVITY = 25;
const HOP_UP_SPEED = 6.5; //      upward launch speed (units/sec)
const HOP_FORWARD_SPEED = 3.5; // forward launch speed (units/sec)
// The player's Space-bar jump borrows the creatures' launch speed (and
// shares GRAVITY), so its arc peaks at exactly one creature-hop height.
const PLAYER_JUMP_SPEED = HOP_UP_SPEED;

// How long a creature stands still between hops (randomized in this range).
const REST_TIME_MIN = 0.5;
const REST_TIME_MAX = 2.5;

// A creature group's origin is its body center; its feet end 1.45 units
// below that (makeCreature's proportions at size 1). Planting at 1.42 sinks
// the feet ~3cm, so on sloped triangles the uphill feet bite into the
// ground instead of the downhill feet floating.
const FOOT_OFFSET = 1.42;

// ---------------------------------------------------------------------------
// Survival tuning — energy, food, death
// ---------------------------------------------------------------------------
const ENERGY_IDLE_DRAIN = 0.4; //  energy/sec just for being alive
const ENERGY_MOVE_DRAIN = 1.5; //  EXTRA energy/sec while airborne — moving costs
const HUNGRY_THRESHOLD = 60; //    below this, seek food instead of wandering
const CRITICAL_THRESHOLD = 10; //  below this, flash as a warning
const FOOD_ENERGY = 30; //         energy in a regular WHITE food (cap still 100)
// The wild-only varieties, derived from the white value so retuning one
// number retunes all three: red is 50% less, yellow is 50% more.
const FOOD_ENERGY_RED = FOOD_ENERGY * 0.5; //    15 — poor pickings
const FOOD_ENERGY_YELLOW = FOOD_ENERGY * 1.5; // 45 — a lucky find
const FOOD_SPAWN_INTERVAL = 1.0; // seconds between mushroom CLUMPS sprouting
const FOOD_MAX = 70; //            mushrooms on the ground never exceed this
const EAT_DISTANCE = 1.2; //       how close counts as "touching" a food
const DEATH_FADE_TIME = 1.5; //    seconds to fade out after a meter hits 0

// ---------------------------------------------------------------------------
// Thirst — the second survival meter
// ---------------------------------------------------------------------------
// Mirrors hunger but drains a bit faster (~35%), so between meals animals
// are regularly pulled to the lakes and river. Wading into the shallows
// refills thirst completely. Hitting 0 is as fatal as starving.
const THIRSTY_THRESHOLD = 60; //     below this, go find water
const THIRST_IDLE_DRAIN = 0.55; //   creatures: thirst/sec standing
const THIRST_MOVE_DRAIN = 2.0; //    creatures: EXTRA thirst/sec while airborne
const PREDATOR_THIRST_IDLE_DRAIN = 0.35; // predators sweat less, like energy
const PREDATOR_THIRST_MOVE_DRAIN = 1.35;

// ---------------------------------------------------------------------------
// Herding tuning
// ---------------------------------------------------------------------------
const HERD_COUNT = 4; //        CREATURE_COUNT / HERD_COUNT = 10 per herd
const HERD_SPAWN_RADIUS = 8; // how spread out a herd starts around its center
const HERD_RADIUS = 18; //      "my herd" = every creature within this distance
const PERSONAL_SPACE = 2.5; //  anyone closer than this gets pushed away from
// How the two urges are weighed against each other. Separation pushes are
// ~1/distance in size (small numbers), so they need a big multiplier to
// out-shout cohesion at close range — which is exactly the behavior we
// want: cohesion rules from afar, separation rules up close.
const COHESION_WEIGHT = 1.0;
const SEPARATION_WEIGHT = 12.0;
// 0..1: how far each hop turns toward the herd's pull. 1 would snap
// instantly (robotic); 0.65 turns most of the way — gentle but decisive.
const HERD_TURN = 0.65;

// ---------------------------------------------------------------------------
// Predator tuning
// ---------------------------------------------------------------------------
// Starting predators are re-rolled each refresh too: 4 or 5.
const PREDATOR_COUNT = 4 + Math.floor(Math.random() * 2);
const PREDATOR_MAX = 6; // reproduction stops at this population
// Predators burn energy a bit slower than creatures (0.4 idle / 1.5 moving).
const PREDATOR_IDLE_DRAIN = 0.25;
const PREDATOR_MOVE_DRAIN = 1.0;
// Hunters barely pause between hops — always stalking.
const PREDATOR_REST_MIN = 0.4;
const PREDATOR_REST_MAX = 1.0;
// makePredator's bent legs are shorter than the friendly creature's straight
// ones: its feet end ~1.26 units below the group origin (vs 1.45), so it
// needs its own planting offset.
const PREDATOR_FOOT_OFFSET = 1.26;
// Predators hop noticeably — but not hopelessly — faster than creatures'
// HOP_FORWARD_SPEED of 3.5. About 20%: enough to close on a straight-line
// chase, not enough to make every hunt a foregone sprint.
const PREDATOR_HOP_FORWARD_SPEED = 4.3;
// The kill: a mid-pounce predator that comes this close to a living
// creature eats it — the prey dies on the spot, the predator refuels.
const CATCH_DISTANCE = 1.3;
const PREY_ENERGY = 40; // energy a predator gains per creature eaten
// Appetite thresholds. Above HUNT_BELOW a predator is sated — it only
// wanders, and won't take prey even if it stumbles through a herd. Below
// it, it hunts. Below SCAVENGE_BELOW it's desperate enough to also eat
// ground food, whenever that's a closer meal than the nearest creature.
const PREDATOR_HUNT_BELOW = 60;
const PREDATOR_SCAVENGE_BELOW = 30;

// BirthSlider: one labeled <input type="range"> row for the birth-tuning
// panel below, with a live numeric readout next to the label. The readout
// is kept in sync via `labelRef` (plain DOM textContent) rather than React
// state — see the panel's comment in WorldPage for why: the animate loop
// reads the slider's value every frame through a ref too, and routing
// either one through React state would re-render the component on every
// tick of a drag for no benefit.
function BirthSlider({ label, min, max, step, defaultValue, labelRef, onChange }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <span>
        {label}: <span ref={labelRef}>{defaultValue}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        defaultValue={defaultValue}
        onChange={onChange}
        style={{ width: 170 }}
      />
    </label>
  );
}

export default function WorldPage() {
  // Stable handle to the <div> below, so we can attach the WebGL <canvas>.
  const mountRef = useRef(null);
  // Handle to the dashboard overlay — the render loop writes the population
  // counts into it directly (see the Dashboard section in animate).
  const statsRef = useRef(null);

  // Birth-tuning sliders: refs, not state, because the animate effect
  // below runs once (mount only) and reads these every frame — a ref's
  // `.current` is always fresh, where a value captured from React state
  // in that one-time closure would go stale the moment a slider moved.
  // Each slider's onChange writes its ref directly and updates its own
  // numeric readout via the matching *LabelRef (plain DOM, no re-render).
  const creatureBirthEnergyRef = useRef(CREATURE_BIRTH_ENERGY_DEFAULT);
  const creatureBirthCooldownRef = useRef(CREATURE_BIRTH_COOLDOWN_DEFAULT);
  const predatorBirthEnergyRef = useRef(PREDATOR_BIRTH_ENERGY_DEFAULT);
  const predatorBirthCooldownRef = useRef(PREDATOR_BIRTH_COOLDOWN_DEFAULT);
  const creatureBirthEnergyLabelRef = useRef(null);
  const creatureBirthCooldownLabelRef = useRef(null);
  const predatorBirthEnergyLabelRef = useRef(null);
  const predatorBirthCooldownLabelRef = useRef(null);

  // Runs once, browser-only (Next.js also evaluates this file on the server,
  // where there is no window/document — effects keep the WebGL code safe).
  useEffect(() => {
    let renderer = null;
    let animationFrameId = null;
    let onWindowResize = null;
    // Handles to the control listeners, so cleanup can remove them all.
    let onCanvasClick = null;
    let onPointerLockChange = null;
    let onMouseMove = null;
    let onKeyDown = null;
    let onKeyUp = null;

    const script = document.createElement("script");
    script.src = THREE_CDN_URL;

    script.onload = () => {
      if (!mountRef.current) return; // guard against dev-mode double mount

      const THREE = window.THREE;

      // =====================================================================
      // Scene, sky, and fog
      // =====================================================================
      // One color is shared by the background AND the fog. That's the trick
      // that makes distant hills appear to dissolve into the sky: as fog
      // fades geometry toward the fog color, it becomes indistinguishable
      // from the backdrop behind it.
      const SKY_COLOR = 0x9ecfe8; // soft sky blue

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(SKY_COLOR);
      // Fog(color, near, far): objects are untouched up to `near` units from
      // the camera, then fade linearly until fully swallowed at `far`.
      scene.fog = new THREE.Fog(SKY_COLOR, 30, 110);

      // =====================================================================
      // Camera
      // =====================================================================
      const camera = new THREE.PerspectiveCamera(
        70,
        window.innerWidth / window.innerHeight,
        0.1,
        500 // far plane comfortably beyond the fog's far distance
      );
      // The camera is third-person now: every frame the animate loop places
      // it behind and above the player and aims it at them with lookAt(), so
      // there's no manual rotation setup — just a rough starting spot.
      camera.position.set(0, 9, 33);

      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setPixelRatio(window.devicePixelRatio);
      mountRef.current.appendChild(renderer.domElement);

      // =====================================================================
      // Terrain — a big subdivided plane with displaced vertices
      // =====================================================================
      // 240x240 world units, divided into a 64x64 grid of quads (each quad =
      // 2 triangles). Fewer segments = bigger, chunkier triangles.
      const terrainGeometry = new THREE.PlaneGeometry(
        TERRAIN_SIZE,
        TERRAIN_SIZE,
        TERRAIN_SEGMENTS,
        TERRAIN_SEGMENTS
      );

      // PlaneGeometry is born standing upright (facing +z). Rotating the
      // GEOMETRY -90° around x lays it flat like a floor, and means the
      // vertex coordinates below use y as "up" — much easier to reason about.
      terrainGeometry.rotateX(-Math.PI / 2);

      // Push every vertex up or down. Two ingredients:
      //   - hills:  overlapping sine/cosine waves at different frequencies
      //             and phases. Smooth, rolling, and deterministic — this is
      //             what gives the terrain its large-scale shape.
      //   - jitter: a small Math.random() offset per vertex. This is what
      //             crinkles the surface so each triangle catches the light
      //             at its own angle. (Unlike the creatures' sphere, a plane
      //             has no duplicated seam vertices, so pure randomness is
      //             safe here — there's nothing to tear apart.)
      // Every vertex's final height is ALSO recorded in this array, in the
      // same row-major order the plane's vertices are laid out
      // (index = row * (TERRAIN_SEGMENTS + 1) + column). groundHeightAt()
      // below uses it to answer "how high is the ground here?" instantly.
      const positions = terrainGeometry.attributes.position;
      const vertexHeights = new Float32Array(positions.count);
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i);
        const z = positions.getZ(i);

        const hills =
          Math.sin(x * 0.06) * Math.cos(z * 0.05) * 2.2 + // medium bumps
          Math.sin(x * 0.02 + 1.7) * Math.sin(z * 0.03) * 3.2; // broad swells

        const jitter = (Math.random() - 0.5) * 0.7;

        let y = hills + jitter;

        // ---- Carve the river ----
        // The river's centerline meanders across the whole map, following
        // a gentle sine of z. Within RIVER_WIDTH of the centerline the
        // terrain is pressed down toward a channel floor below the water
        // level — hardest at the center (t=1), feathering to nothing at
        // the banks (t=0). Squaring t keeps the banks soft. Math.min
        // guarantees carving only ever LOWERS ground, so a valley the
        // river crosses stays a valley.
        const riverCenterX = Math.sin(z * 0.025) * 30;
        const distToRiver = Math.abs(x - riverCenterX);
        if (distToRiver < RIVER_WIDTH) {
          const t = 1 - distToRiver / RIVER_WIDTH;
          const channelFloor = WATER_LEVEL - 1.6;
          y = Math.min(y, y * (1 - t * t) + channelFloor * (t * t));
        }

        vertexHeights[i] = y;
        positions.setY(i, y);
      }

      // The plane's normals still say "perfectly flat" — recompute them so
      // lighting matches the new hilly surface.
      terrainGeometry.computeVertexNormals();

      // =====================================================================
      // Biome coloring — paint each vertex by its altitude
      // =====================================================================
      // Instead of one material color for the whole terrain, we give every
      // VERTEX its own color (a "color" buffer attribute: r,g,b per vertex).
      // The GPU blends vertex colors across each triangle, so triangles that
      // straddle a biome boundary fade smoothly between the two.
      const LOW_COLOR = new THREE.Color(0x6b7d5e); //  gray-green valley grass
      const HIGH_COLOR = new THREE.Color(0x8a7663); // rocky gray-brown peaks

      const terrainColors = new Float32Array(positions.count * 3);
      const vertexColor = new THREE.Color(); // scratch color, reused per vertex
      for (let i = 0; i < positions.count; i++) {
        // Map this vertex's height to a 0..1 blend factor:
        //   y <= 1.0  ->  t = 0   (pure valley green)
        //   y >= 4.5  ->  t = 1   (pure rocky brown — only the tallest crests)
        //   in between -> a proportional mix.
        // The hills peak around 5.4, so full-rock stays rare and special.
        const t = Math.min(1, Math.max(0, (vertexHeights[i] - 1.0) / 3.5));

        // lerp = linear interpolation: start at LOW and slide toward HIGH
        // by t. (t=0.5 would be an even 50/50 blend of the two colors.)
        vertexColor.copy(LOW_COLOR).lerp(HIGH_COLOR, t);

        terrainColors[i * 3 + 0] = vertexColor.r;
        terrainColors[i * 3 + 1] = vertexColor.g;
        terrainColors[i * 3 + 2] = vertexColor.b;
      }
      terrainGeometry.setAttribute(
        "color",
        new THREE.BufferAttribute(terrainColors, 3)
      );

      const terrain = new THREE.Mesh(
        terrainGeometry,
        new THREE.MeshStandardMaterial({
          // vertexColors tells the material to read the color attribute we
          // just built. The material's own color stays default white, which
          // multiplies to "no tint" — the vertex colors show through as-is.
          vertexColors: true,
          flatShading: true, // one lighting value per triangle: the low-poly look
        })
      );
      scene.add(terrain);

      // =====================================================================
      // groundHeightAt(x, z) — the height of the terrain SURFACE at any point
      // =====================================================================
      // The jitter above is random, so no formula can reproduce the final
      // surface — it has to be looked up. The renderer draws each grid
      // square as TWO triangles, and a triangle is perfectly flat, so the
      // surface height anywhere inside one is a linear blend of its three
      // corner heights. We find the square, find which of its two triangles
      // the point is in, and blend — the answer matches the drawn surface
      // exactly, which is what keeps feet ON the ground.
      //
      // This costs a few array reads no matter how big the terrain is. That
      // matters because the camera AND every airborne creature ask for the
      // ground height every single frame — raycasting against the mesh would
      // give the same answer but scans thousands of triangles per query.
      const CELL = TERRAIN_SIZE / TERRAIN_SEGMENTS; // width of one grid square
      const HALF = TERRAIN_SIZE / 2;
      const ROW = TERRAIN_SEGMENTS + 1; // vertices per row (one more than squares!)

      function groundHeightAt(x, z) {
        // World coordinates -> fractional grid coordinates (0..SEGMENTS).
        const fx = (x + HALF) / CELL;
        const fz = (z + HALF) / CELL;
        // Which square are we above (clamped so edges don't read off-grid)...
        const ix = Math.max(0, Math.min(TERRAIN_SEGMENTS - 1, Math.floor(fx)));
        const iz = Math.max(0, Math.min(TERRAIN_SEGMENTS - 1, Math.floor(fz)));
        // ...and how far across it, 0..1 on each axis?
        const tx = fx - ix;
        const tz = fz - iz;

        // The heights of the square's four corner vertices.
        const h00 = vertexHeights[iz * ROW + ix]; //           near-left
        const h10 = vertexHeights[iz * ROW + ix + 1]; //       near-right
        const h01 = vertexHeights[(iz + 1) * ROW + ix]; //     far-left
        const h11 = vertexHeights[(iz + 1) * ROW + ix + 1]; // far-right

        // PlaneGeometry splits each square along the diagonal where
        // tx + tz = 1. Pick the triangle the point is actually in, then
        // blend: start at one corner and add the height change along each
        // edge, scaled by how far across the triangle we are.
        if (tx + tz <= 1) {
          return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
        }
        return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
      }

      // =====================================================================
      // Water — one plane makes every lake and the river
      // =====================================================================
      // A translucent blue sheet at WATER_LEVEL across the whole map. The
      // terrain does the shaping: wherever it dips below the sheet you see
      // water (lakes in the deep valleys, the river in its carved channel),
      // and wherever land rises above, the sheet is hidden inside the hill.
      const water = new THREE.Mesh(
        new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE),
        new THREE.MeshStandardMaterial({
          color: 0x3d7fc4,
          transparent: true,
          opacity: 0.75, // see a hint of the lakebed through the surface
        })
      );
      water.rotation.x = -Math.PI / 2; // lie flat, facing up
      water.position.y = WATER_LEVEL;
      scene.add(water);

      // Drink targets: a coarse list of clearly-submerged terrain vertices
      // (every 5th one, comfortably below the surface). Thirsty animals
      // scan this list to aim their hops — a few dozen points is plenty,
      // since the actual DRINK happens at whatever shoreline they reach.
      const waterSpots = [];
      for (let i = 0; i < positions.count; i += 5) {
        if (vertexHeights[i] < WATER_LEVEL - 0.2) {
          waterSpots.push({ x: positions.getX(i), z: positions.getZ(i) });
        }
      }

      // The compass heading from a point toward the nearest water. Same
      // squared-distance scan used everywhere else.
      function headingToNearestWater(fromX, fromZ) {
        let best = null;
        let bestDistSq = Infinity;
        for (const spot of waterSpots) {
          const dx = spot.x - fromX;
          const dz = spot.z - fromZ;
          const distSq = dx * dx + dz * dz;
          if (distSq < bestDistSq) {
            bestDistSq = distSq;
            best = spot;
          }
        }
        if (!best) return null;
        return Math.atan2(best.x - fromX, best.z - fromZ);
      }

      // =====================================================================
      // Lights
      // =====================================================================
      // The sun: a bright directional light, warm-tinted like late afternoon.
      const sun = new THREE.DirectionalLight(0xfff2d0, 1.1);
      sun.position.set(60, 80, 20);
      scene.add(sun);

      // Soft ambient fill, tinted slightly blue like light bounced from the
      // sky, so the shadowed sides of hills stay airy instead of black.
      scene.add(new THREE.AmbientLight(0xbfd4e5, 0.5));

      // =====================================================================
      // Food — small white spheres that appear on the terrain over time
      // =====================================================================
      // All food shares ONE geometry and ONE material — 50 meshes reusing
      // the same data is far cheaper than 50 copies of it.
      const foods = []; // the food meshes currently sitting on the ground
      // Player-tossed pellets that are still hovering/falling/bouncing.
      // They only graduate into `foods` (and become edible) once they've
      // settled — creatures don't chase food that's still in the air.
      const fallingFoods = [];
      // Food grows as little low-poly MUSHROOMS: a shared low-segment stem
      // and cap geometry, with the CAP's color marking the variety. Each
      // mushroom is a Group whose origin is the BASE of the stem, so
      // planting one is just position.y = ground height — the same trick
      // the trees use.
      const stemGeometry = new THREE.CylinderGeometry(0.07, 0.1, 0.26, 5);
      const capGeometry = new THREE.ConeGeometry(0.26, 0.2, 6);
      const stemMaterial = new THREE.MeshStandardMaterial({
        color: 0xd8cdb6, // pale mushroom-flesh beige, shared by all stems
        flatShading: true,
      });
      // One cap material per variety, shared by every mushroom of its kind.
      // (The +45 variety used to be green; it's a golden yellow now — reads
      // more like a prized chanterelle.)
      const capMaterialWhite = new THREE.MeshStandardMaterial({
        color: 0xf2f2f2,
        flatShading: true,
      });
      const capMaterialRed = new THREE.MeshStandardMaterial({
        color: 0xd94f4f,
        flatShading: true,
      });
      const capMaterialYellow = new THREE.MeshStandardMaterial({
        color: 0xe8c34a,
        flatShading: true,
      });

      // Each mushroom carries its energy value in userData — Three.js's
      // designated pouch for app data — so the eating code reads the worth
      // off whatever it just ate.
      function makeFoodMushroom(capMaterial, energy) {
        const mushroom = new THREE.Group(); // origin at the stem's base
        const stem = new THREE.Mesh(stemGeometry, stemMaterial);
        stem.position.y = 0.13; // half the stem height: base sits at y=0
        const cap = new THREE.Mesh(capGeometry, capMaterial);
        cap.position.y = 0.32; // perched on the stem top
        mushroom.add(stem, cap);
        // Random facing so the 6-sided caps don't all align.
        mushroom.rotation.y = Math.random() * Math.PI * 2;
        mushroom.userData.energy = energy;
        return mushroom;
      }

      let foodTimer = 0; // accumulates frame time; spawns when it fills up

      // Weighted variety roll on a single 0..1 number:
      //   0.0 - 0.6  white  (the staple, 60%)
      //   0.6 - 0.8  red    (20%)
      //   0.8 - 1.0  yellow (20%)
      // Shared by the wild patches (one roll per clump) and the tree-base
      // mushrooms (one roll each).
      function rollMushroomVariety() {
        const roll = Math.random();
        if (roll >= 0.8) {
          return { capMaterial: capMaterialYellow, energy: FOOD_ENERGY_YELLOW };
        }
        if (roll >= 0.6) {
          return { capMaterial: capMaterialRed, energy: FOOD_ENERGY_RED };
        }
        return { capMaterial: capMaterialWhite, energy: FOOD_ENERGY };
      }

      // The NATURAL spawner is the only source of red and yellow mushrooms
      // — the player's E key always conjures plain white (see tossFood).
      // Mushrooms sprout the way real ones do: in a PATCH — one spot, one
      // species, several mushrooms scattered around it.
      function spawnFoodClump() {
        const clumpX = (Math.random() - 0.5) * 200;
        const clumpZ = (Math.random() - 0.5) * 200;

        // One variety roll per clump: the whole patch is the same species.
        const { capMaterial, energy } = rollMushroomVariety();

        // 2 to 4 mushrooms, each a few steps from the clump's center.
        const count = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < count; i++) {
          if (foods.length >= FOOD_MAX) return; // don't flood the world
          const x = clumpX + (Math.random() - 0.5) * 5;
          const z = clumpZ + (Math.random() - 0.5) * 5;
          const mushroom = makeFoodMushroom(capMaterial, energy);
          mushroom.position.set(x, groundHeightAt(x, z), z);
          scene.add(mushroom);
          foods.push(mushroom);
        }
      }

      // A few starter patches, so the first hungry creatures have targets
      // before the spawn clock has produced anything.
      for (let i = 0; i < 4; i++) spawnFoodClump();

      // =====================================================================
      // Status bars — hunger (red) stacked over thirst (blue)
      // =====================================================================
      // Two tiny meters in one floating group, used identically by
      // creatures and predators. Each row is a dark backing plate plus a
      // colored fill. MeshBasicMaterial ignores all lighting, so the bars
      // stay uniformly bright and readable from any angle — UI, not object.
      //
      // The fill geometry is shifted so its origin sits at its LEFT edge:
      // scaling x then shrinks the bar toward the left like a real meter,
      // instead of deflating from both ends toward the middle.
      function makeStatusBars() {
        const bar = new THREE.Group();

        const backGeometry = new THREE.PlaneGeometry(0.95, 0.14);
        const fillGeometry = new THREE.PlaneGeometry(0.88, 0.09);
        fillGeometry.translate(0.44, 0, 0); // move origin to the left edge

        const rows = [
          { y: 0.09, color: 0xe04545 }, //  top row: hunger/energy — RED
          { y: -0.09, color: 0x3f8fe6 }, // bottom row: thirst — BLUE
        ];
        const fills = [];
        for (const row of rows) {
          const back = new THREE.Mesh(
            backGeometry,
            new THREE.MeshBasicMaterial({ color: 0x1c1c1c })
          );
          back.position.y = row.y;
          const fill = new THREE.Mesh(
            fillGeometry,
            new THREE.MeshBasicMaterial({ color: row.color })
          );
          // Left edge anchored to the backing's left edge; 0.01 in front
          // so the two planes never z-fight.
          fill.position.set(-0.44, row.y, 0.01);
          bar.add(back, fill);
          fills.push(fill);
        }

        return { bar, energyFill: fills[0], thirstFill: fills[1] };
      }

      // =====================================================================
      // Death helpers — shared by creatures and predators
      // =====================================================================
      // startDying(animal): flip an animal into its fade-out. Collects each
      // unique material it uses (a Set, because several parts share one dark
      // material) and switches them to transparent so opacity can fade them.
      function startDying(animal) {
        animal.dying = true;
        animal.fadeTimer = DEATH_FADE_TIME;
        animal.group.visible = true; // stop any flashing; fade from fully shown
        animal.bar.visible = true;
        const materials = new Set();
        animal.group.traverse((obj) => obj.material && materials.add(obj.material));
        animal.bar.traverse((obj) => obj.material && materials.add(obj.material));
        animal.fadeMaterials = [...materials];
        for (const material of animal.fadeMaterials) {
          material.transparent = true;
        }
      }

      // updateDying(animal, dt): advance the fade one frame. fadeTimer walks
      // DEATH_FADE_TIME -> 0, so the fraction maps opacity smoothly from 1
      // (fully there) to 0 (gone). Returns true once the animal should be
      // removed from its array — the caller owns the splice.
      function updateDying(animal, dt) {
        animal.fadeTimer -= dt;
        const opacity = Math.max(animal.fadeTimer / DEATH_FADE_TIME, 0);
        for (const material of animal.fadeMaterials) {
          material.opacity = opacity;
        }
        if (animal.fadeTimer <= 0) {
          scene.remove(animal.group);
          scene.remove(animal.bar);
          return true;
        }
        return false;
      }

      // =====================================================================
      // Population — scatter friendly creatures across the hills
      // =====================================================================
      // Each creature is paired with its physics state:
      //   velocity  — how far it moves per second, as a 3D vector. Zero
      //               while resting; a hop launch sets it, gravity bends it.
      //   airborne  — mid-hop (true) or standing on the ground (false)?
      //   restTimer — seconds left to stand still before the next hop.
      //   heading   — compass direction (radians) it faces and hops toward.
      const creatures = [];

      // Running totals of every birth, for the dashboard. Independent of
      // the arrays' current length, which also falls with deaths.
      let creatureBirths = 0;
      let predatorBirths = 0;

      // spawnCreature(x, z, opts): build one friendly creature at a spot.
      // Shared by the initial herd population below, by the eat-and-
      // duplicate chance, AND by birth in the animate loop — a newborn is
      // simply a spawn beside its parent with a smaller `growth` and less
      // `energy` than usual. `opts` is optional so every existing call
      // (which wants a normal full-grown adult) is unaffected.
      function spawnCreature(x, z, opts = {}) {
        const group = makeCreature(0x44aa88, 1);
        const heading = Math.random() * Math.PI * 2;

        // `growth` is 1 for a normal adult, or BABY_GROWTH_START for a
        // newborn — it scales the whole group AND the foot-planting
        // offset together, so a half-size baby's feet still land exactly
        // on the ground instead of floating above it or sinking in.
        const growth = opts.growth ?? 1;
        group.scale.setScalar(growth);
        group.position.set(x, groundHeightAt(x, z) + FOOT_OFFSET * growth, z);
        group.rotation.y = heading; // random facing — no eerie formations
        scene.add(group);

        // Every creature gets its own status bars. The bars are added to
        // the SCENE, not to the creature group — the group spins to face
        // each hop's heading, and the bars must not.
        const { bar, energyFill, thirstFill } = makeStatusBars();
        bar.position.set(x, group.position.y + 1.5 * growth, z);
        scene.add(bar);

        creatures.push({
          group,
          bar,
          energyFill,
          thirstFill,
          heading,
          velocity: new THREE.Vector3(0, 0, 0),
          airborne: false,
          // Random first rest so a group never moves in unison.
          restTimer: Math.random() * REST_TIME_MAX,
          // Varied starting meters, so needs arrive at staggered times
          // instead of everyone starving (or parching) at once — unless
          // opts specifies a starting energy (a newborn's BABY_ENERGY).
          energy: opts.energy ?? 60 + Math.random() * 40,
          thirst: 60 + Math.random() * 40,
          dying: false, //       true once a meter hits 0 — fading out
          fadeTimer: 0, //       seconds of fade remaining while dying
          fadeMaterials: null, // every material to fade, filled at death
          growth, //             1 = full adult size; below 1 = still-growing baby
          birthCooldown: 0, //   seconds left before this creature can give birth again
        });
      }

      // ---- Pick well-separated herd centers ----
      // Centers land in the middle of the terrain, at least 40 units apart
      // (so the herds read as distinct groups on the landscape) and clear
      // of the player's spawn point. Rejection sampling: roll a spot, keep
      // it only if it satisfies the rules. The attempt cap guards against
      // an unlucky streak looping forever — if it trips, the fallback
      // below fills in unconstrained spots rather than hanging the page.
      const herdCenters = [];
      let attempts = 0;
      while (herdCenters.length < HERD_COUNT && attempts++ < 500) {
        const hx = (Math.random() - 0.5) * 160;
        const hz = (Math.random() - 0.5) * 160;
        if (Math.hypot(hx - 0, hz - 26) < 20) continue; // player spawn clear
        if (herdCenters.some((h) => Math.hypot(h.x - hx, h.z - hz) < 40)) {
          continue; // too close to another herd
        }
        if (groundHeightAt(hx, hz) < WATER_LEVEL + 0.3) continue; // not in a lake
        herdCenters.push({ x: hx, z: hz });
      }
      while (herdCenters.length < HERD_COUNT) {
        herdCenters.push({
          x: (Math.random() - 0.5) * 160,
          z: (Math.random() - 0.5) * 160,
        });
      }

      for (let i = 0; i < CREATURE_COUNT; i++) {
        // Deal creatures into herds in blocks: with 40 creatures and 4
        // herds, i/10 rounds down to herd 0,0,...,1,1,... and so on.
        const center = herdCenters[Math.floor(i / (CREATURE_COUNT / HERD_COUNT))];

        // Scatter each member around its herd center: a random compass
        // angle and a random distance out from the middle.
        const angle = Math.random() * Math.PI * 2;
        const radius = 1.5 + Math.random() * HERD_SPAWN_RADIUS;
        spawnCreature(
          center.x + Math.sin(angle) * radius,
          center.z + Math.cos(angle) * radius
        );
      }

      // =====================================================================
      // Predators — hunters stalking the herds
      // =====================================================================
      // Predators carry the same physics/energy state shape as creatures,
      // so the death helpers and hop math work identically on both.
      const predators = [];

      // spawnPredator(x, z, opts): build one hunter at a spot. Shared by
      // the initial spawns below, the eat-and-duplicate chance, AND by
      // birth in the animate loop — same `opts.growth`/`opts.energy`
      // pattern as spawnCreature, for a smaller, hungrier newborn.
      function spawnPredator(x, z, opts = {}) {
        const group = makePredator(0x8b1e3f, 1); // same dark red as the gallery
        const heading = Math.random() * Math.PI * 2;

        // See spawnCreature's matching comment: `growth` scales the group
        // and its foot-planting offset together so newborns stand flush
        // with the terrain at any size.
        const growth = opts.growth ?? 1;
        group.scale.setScalar(growth);
        group.position.set(
          x,
          groundHeightAt(x, z) + PREDATOR_FOOT_OFFSET * growth,
          z
        );
        group.rotation.y = heading;
        scene.add(group);

        // Identical status bars to the creatures': red hunger, blue thirst.
        const { bar, energyFill, thirstFill } = makeStatusBars();
        bar.position.set(x, group.position.y + 1.2 * growth, z);
        scene.add(bar);

        predators.push({
          group,
          bar,
          energyFill,
          thirstFill,
          heading,
          velocity: new THREE.Vector3(0, 0, 0),
          airborne: false,
          restTimer: Math.random() * PREDATOR_REST_MAX,
          energy: opts.energy ?? 80 + Math.random() * 20,
          thirst: 60 + Math.random() * 40,
          dying: false,
          fadeTimer: 0,
          fadeMaterials: null,
          fleeHops: 0, //      > 0 while scared: hops left to spend running away
          growth, //           1 = full adult size; below 1 = still-growing baby
          birthCooldown: 0, // seconds left before this predator can give birth again
        });
      }

      for (let i = 0; i < PREDATOR_COUNT; i++) {
        let x, z;
        do {
          x = (Math.random() - 0.5) * 160;
          z = (Math.random() - 0.5) * 160;
          // Don't spawn a hunter right on top of the player.
        } while (Math.hypot(x - 0, z - 26) < 20);
        spawnPredator(x, z);
      }

      // =====================================================================
      // The player — a stick figure you drive in third person
      // =====================================================================
      // Thin dark cylinders for legs, torso, and arms, plus a small faceted
      // sphere head. Two structural choices worth noting:
      //   - The group's origin is at the FEET (y=0), so gluing the figure
      //     to the terrain is simply position.y = ground height.
      //   - Each arm is a sub-GROUP pivoted at the shoulder, with the
      //     cylinder hanging below the pivot. Rotating the group swings the
      //     whole arm around the shoulder like a joint — that's what the
      //     attack animation drives.
      function makeStickFigure() {
        const figure = new THREE.Group();
        const material = new THREE.MeshStandardMaterial({
          color: 0x2b2b2b,
          flatShading: true,
        });

        // Every limb is the same thin 5-sided cylinder, just cut to length.
        const limbGeometry = (length) =>
          new THREE.CylinderGeometry(0.05, 0.05, length, 5);

        // Legs: pivot groups AT the hips (y=0.8), cylinders hanging below —
        // the same hinge trick the arms use, so the whole leg can swing
        // forward/back during the walk cycle instead of staying rigid.
        let leftLeg = null;
        let rightLeg = null;
        for (const side of [-1, 1]) {
          const hip = new THREE.Group();
          hip.position.set(side * 0.12, 0.8, 0);
          const leg = new THREE.Mesh(limbGeometry(0.8), material);
          leg.position.y = -0.4; // hang the leg below the hip pivot
          hip.add(leg);
          figure.add(hip);
          if (side === -1) leftLeg = hip;
          else rightLeg = hip;
        }

        // Torso: hips (0.8) to shoulders (1.5).
        const torso = new THREE.Mesh(limbGeometry(0.7), material);
        torso.position.y = 1.15;
        figure.add(torso);

        // Arms: pivot groups AT the shoulders, cylinders hanging below.
        let leftArm = null;
        let rightArm = null;
        for (const side of [-1, 1]) {
          const shoulder = new THREE.Group();
          shoulder.position.set(side * 0.24, 1.5, 0);
          const arm = new THREE.Mesh(limbGeometry(0.65), material);
          arm.position.y = -0.325; // hang the arm below the pivot point
          shoulder.add(arm);
          figure.add(shoulder);
          if (side === -1) leftArm = shoulder;
          else rightArm = shoulder; // the attack arm
        }

        // Head: a small faceted sphere above the shoulders.
        const head = new THREE.Mesh(
          new THREE.SphereGeometry(0.22, 6, 4),
          material
        );
        head.position.y = 1.78;
        figure.add(head);

        return { figure, leftArm, rightArm, leftLeg, rightLeg };
      }

      const {
        figure: player,
        leftArm,
        rightArm,
        leftLeg,
        rightLeg,
      } = makeStickFigure();
      // Start where the first-person camera used to stand, facing the
      // middle of the world (heading π = facing -z, same convention as the
      // creatures: 0 faces +z).
      player.position.set(0, groundHeightAt(0, 26), 26);
      player.rotation.y = Math.PI;
      scene.add(player);

      let swingTimer = 0; // seconds left in the current attack arm-swing

      // Walk cycle: a phase that advances only while the player is actually
      // moving, plus a 0..1 "blend" that eases the swing in/out so starting
      // or stopping doesn't snap the limbs to a mid-stride pose.
      let walkCyclePhase = 0;
      let walkBlend = 0;

      // Jump state: the player's vertical speed, and whether the feet have
      // left the ground. While grounded, vertical speed stays 0 and the
      // figure is glued to the terrain; Space flips it airborne.
      let playerVerticalVelocity = 0;
      let playerAirborne = false;

      // =====================================================================
      // Sparkles — the little green "it worked" burst above a fed creature
      // =====================================================================
      const sparkles = [];
      const sparkleGeometry = new THREE.OctahedronGeometry(0.09); // gem shape

      function spawnSparkle(x, y, z) {
        const group = new THREE.Group();
        // One material PER burst (not shared like food) because the update
        // below fades its opacity — a shared material would fade every
        // active burst in lockstep.
        const material = new THREE.MeshBasicMaterial({
          color: 0x55ff77,
          transparent: true,
        });
        // Three little gems, scattered slightly so it reads as a burst.
        for (let i = 0; i < 3; i++) {
          const bit = new THREE.Mesh(sparkleGeometry, material);
          bit.position.set(
            (Math.random() - 0.5) * 0.6,
            Math.random() * 0.3,
            (Math.random() - 0.5) * 0.6
          );
          group.add(bit);
        }
        group.position.set(x, y, z);
        scene.add(group);
        sparkles.push({ group, material, timer: SPARKLE_TIME });
      }

      // =====================================================================
      // Abilities — E tosses food, F attacks
      // =====================================================================
      // The attack needs a search: the nearest non-dying animal in a list
      // within ARM_REACH of the player, or null if nobody's close enough.
      // Seeding the "best distance so far" AT the reach limit means
      // anything farther is never considered.
      function nearestInReach(list) {
        let nearest = null;
        let nearestDistSq = ARM_REACH * ARM_REACH;
        for (const animal of list) {
          if (animal.dying) continue;
          const dx = animal.group.position.x - player.position.x;
          const dz = animal.group.position.z - player.position.z;
          const distSq = dx * dx + dz * dz;
          if (distSq < nearestDistSq) {
            nearestDistSq = distSq;
            nearest = animal;
          }
        }
        return nearest;
      }

      // E — Toss food: conjure a pellet hovering at arm's length in front
      // of the player, at chest height. It hangs for a beat (hoverTimer),
      // then gravity takes over — the falling-food update in the animate
      // loop handles the drop, the bounces, and settling into `foods`.
      // Player-tossed pellets deliberately ignore FOOD_MAX: that cap
      // paces the AUTOMATIC spawner; a deliberate keypress always works.
      function tossFood() {
        // Always the plain white staple — the rarer red/yellow varieties
        // exist only in the wild, from the natural spawner.
        const food = makeFoodMushroom(capMaterialWhite, FOOD_ENERGY);
        // "In front" = along the facing direction — the same sin/cos-of-yaw
        // math that drives walking forward.
        food.position.set(
          player.position.x + Math.sin(viewYaw) * 1.6,
          player.position.y + 1.4, // hover at chest height
          player.position.z + Math.cos(viewYaw) * 1.6
        );
        scene.add(food);
        fallingFoods.push({
          mesh: food,
          hoverTimer: FOOD_HOVER_TIME,
          // A gentle forward drift, so the drop carries away from you and
          // the bounces wander rather than landing at your feet.
          velocity: new THREE.Vector3(
            Math.sin(viewYaw) * FOOD_TOSS_SPEED,
            0,
            Math.cos(viewYaw) * FOOD_TOSS_SPEED
          ),
        });
      }

      // F — Attack: hurt the nearest predator and send it running.
      function tryAttack() {
        swingTimer = SWING_TIME; // swing the arm even on a whiff
        const predator = nearestInReach(predators);
        if (!predator) return;
        // The normal energy checks in the predator loop handle death, so a
        // strike that empties the bar triggers the usual fade.
        predator.energy -= ATTACK_DAMAGE;
        predator.fleeHops = FLEE_HOPS;
        // Face it away RIGHT NOW rather than waiting for its next hop:
        // atan2 of (predator - player) points from the player THROUGH the
        // predator — the exact direction of "directly away from me".
        predator.heading = Math.atan2(
          predator.group.position.x - player.position.x,
          predator.group.position.z - player.position.z
        );
        predator.group.rotation.y = predator.heading;
      }

      // =====================================================================
      // Scenery — low-poly trees and rocks planted across the terrain
      // =====================================================================
      // Materials are shared by ALL trees/rocks (one material each) — the
      // GPU treats every user of a shared material the same way, and there's
      // no reason for 30 trees to carry 30 identical copies.
      const trunkMaterial = new THREE.MeshStandardMaterial({
        color: 0x6e4a2f, // bark brown
        flatShading: true,
      });
      const canopyMaterial = new THREE.MeshStandardMaterial({
        color: 0x4a7c3f, // leafy green
        flatShading: true,
      });
      const rockMaterial = new THREE.MeshStandardMaterial({
        color: 0x8d8d8d, // plain stone gray
        flatShading: true,
      });

      // A tree = brown cylinder trunk + green cone on top. The group's
      // origin is deliberately at the BASE of the trunk (not its center),
      // which makes planting trivial: set the origin to the ground height
      // and the whole tree stands on the surface, whatever the slope.
      function makeTree(size) {
        const tree = new THREE.Group();

        const trunkHeight = 2.2 * size;
        const trunk = new THREE.Mesh(
          // Slightly wider at the bottom (0.26 vs 0.18) so it looks rooted;
          // 5 radial segments keeps it chunky and low-poly.
          new THREE.CylinderGeometry(0.18 * size, 0.26 * size, trunkHeight, 5),
          trunkMaterial
        );
        // Cylinders are centered on their origin, so raising the trunk by
        // half its height puts its bottom exactly at y=0 (the group origin).
        trunk.position.y = trunkHeight / 2;
        tree.add(trunk);

        const canopyHeight = 2.6 * size;
        const canopy = new THREE.Mesh(
          new THREE.ConeGeometry(1.1 * size, canopyHeight, 6), // 6 sides
          canopyMaterial
        );
        // Sit the cone on the trunk top, sunk 0.3 so no gap shows between
        // the trunk and the canopy's hollow underside.
        canopy.position.y = trunkHeight + canopyHeight / 2 - 0.3 * size;
        tree.add(canopy);

        return tree;
      }

      // A rock = a low-segment sphere squashed flat. Squashing is done with
      // mesh SCALE (not geometry) since every rock squashes differently —
      // random x/z stretch means no two rocks read as the same shape.
      function makeRock(size) {
        const rock = new THREE.Mesh(
          new THREE.SphereGeometry(size, 6, 4), // 6x4 segments: very faceted
          rockMaterial
        );
        rock.scale.set(
          1 + Math.random() * 0.5, //  random x stretch
          0.45 + Math.random() * 0.2, // squashed to about half height
          1 + Math.random() * 0.5 //   random z stretch
        );
        return rock;
      }

      // ---- Plant the trees ----
      // Trees are STATEFUL now: each entry tracks its current size (they
      // grow toward TREE_MAX_SIZE in the animate loop) and the mushrooms
      // living at its base once it's big enough to host them.
      const trees = [];
      for (let i = 0; i < TREE_COUNT; i++) {
        let x, z;
        do {
          x = (Math.random() - 0.5) * 200;
          z = (Math.random() - 0.5) * 200;
          // Same re-roll as the creatures: don't plant a tree on the player.
        } while (Math.hypot(x - 0, z - 26) < 6);

        // Every tree is built at size 1 and then SCALED to its current
        // size — growing later is just moving that scale, no rebuilding.
        const group = makeTree(1);
        const startSize = 0.5 + Math.random() * 0.7; // saplings to mid-size
        group.scale.setScalar(startSize);

        // Planting: the group origin is the trunk base, so ground height IS
        // the right y — minus a 0.1 sink so on sloped triangles the whole
        // trunk rim stays in contact instead of the downhill edge floating.
        group.position.set(x, groundHeightAt(x, z) - 0.1, z);
        group.rotation.y = Math.random() * Math.PI * 2; // hide the repetition
        scene.add(group);

        trees.push({
          group,
          size: startSize,
          mushrooms: [], // the food mushrooms currently at this tree's base
          // Stagger the first sprouts so host trees don't all fruit at once.
          mushroomTimer: Math.random() * TREE_MUSHROOM_REGROW,
        });
      }

      // ---- Scatter the rocks ----
      for (let i = 0; i < ROCK_COUNT; i++) {
        let x, z;
        do {
          x = (Math.random() - 0.5) * 200;
          z = (Math.random() - 0.5) * 200;
        } while (Math.hypot(x - 0, z - 26) < 6);

        const size = 0.5 + Math.random() * 0.8;
        const rock = makeRock(size);

        // A rock's origin is its CENTER, so placing that center slightly
        // above the ground (a quarter of its size) buries the bottom third
        // in the terrain — rocks look geologically embedded, not dropped.
        rock.position.set(x, groundHeightAt(x, z) + size * 0.25, z);
        rock.rotation.y = Math.random() * Math.PI * 2;
        scene.add(rock);
      }

      // =====================================================================
      // First-person controls
      // =====================================================================

      // ---- Pointer lock: click the world to capture the mouse ----
      // While locked, the browser hides the cursor and reports raw mouse
      // movement deltas (e.movementX/Y) even at the screen edge — exactly
      // what a first-person camera needs. Press Esc to release (built into
      // the browser; pages are not allowed to trap your cursor forever).
      let pointerLocked = false;

      onCanvasClick = () => {
        renderer.domElement.requestPointerLock();
      };
      renderer.domElement.addEventListener("click", onCanvasClick);

      onPointerLockChange = () => {
        pointerLocked = document.pointerLockElement === renderer.domElement;
      };
      document.addEventListener("pointerlockchange", onPointerLockChange);

      // ---- Mouse steering (third person) ----
      // The mouse no longer aims the camera directly. It drives two angles:
      //   viewYaw   — which way the CHARACTER faces; the camera orbits
      //               around to sit behind that facing.
      //   viewPitch — how high the camera rides on its orbit, clamped
      //               between nearly level and nearly overhead.
      let viewYaw = Math.PI; // start facing -z, toward the middle of the world
      let viewPitch = 0.35; // comfortable over-the-shoulder height

      onMouseMove = (event) => {
        if (!pointerLocked) return;
        viewYaw -= event.movementX * MOUSE_SENSITIVITY;
        viewPitch += event.movementY * MOUSE_SENSITIVITY;
        viewPitch = Math.max(0.05, Math.min(1.1, viewPitch));
      };
      document.addEventListener("mousemove", onMouseMove);

      // ---- WASD state ----
      // keydown/keyup only fire on the transition, so we record which keys
      // are currently held and let the animation loop apply movement every
      // frame. e.code names the PHYSICAL key, so this works on any layout.
      const keys = { forward: false, back: false, left: false, right: false };
      const KEY_MAP = {
        KeyW: "forward",
        KeyS: "back",
        KeyA: "left",
        KeyD: "right",
      };
      onKeyDown = (event) => {
        if (KEY_MAP[event.code]) keys[KEY_MAP[event.code]] = true;
        // Abilities fire on the key PRESS, once — !event.repeat filters out
        // the auto-repeat events a held key streams after a moment.
        if (pointerLocked && !event.repeat) {
          if (event.code === "KeyE") tossFood();
          if (event.code === "KeyF") tryAttack();
          // Space — jump, but only from the ground (no double-jumps: being
          // airborne simply ignores the press).
          if (event.code === "Space") {
            event.preventDefault(); // Space means "scroll down" to a browser
            if (!playerAirborne) {
              playerVerticalVelocity = PLAYER_JUMP_SPEED;
              playerAirborne = true;
            }
          }
        }
      };
      onKeyUp = (event) => {
        if (KEY_MAP[event.code]) keys[KEY_MAP[event.code]] = false;
      };
      document.addEventListener("keydown", onKeyDown);
      document.addEventListener("keyup", onKeyUp);

      // ---------------- Handle browser window resizing ----------------
      onWindowResize = () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
      };
      window.addEventListener("resize", onWindowResize);

      // ---------------- Animation loop ----------------
      let previousTime = performance.now();

      const animate = () => {
        // Delta time in seconds since the last frame. Scaling movement by
        // this makes walking speed identical on 30Hz and 144Hz screens.
        // Capped at 0.1s so a background tab doesn't teleport you on return.
        const now = performance.now();
        const dt = Math.min((now - previousTime) / 1000, 0.1);
        previousTime = now;

        // ---- Player movement (third person) ----
        // Note this block runs mid-air too, on purpose: unlike the
        // creatures (whose horizontal velocity is locked in at launch),
        // the player keeps full WASD control during a jump and can steer
        // or even reverse the arc while airborne.
        // Tracked outside the block (and defaulted to false) so the walk
        // cycle below can read it even when the pointer isn't locked.
        let isMoving = false;
        if (pointerLocked) {
          // The character always faces the mouse yaw, and W walks the way
          // it faces. sin/cos turn the yaw angle into a world direction —
          // the same heading convention the creatures use (0 faces +z).
          player.rotation.y = viewYaw;
          const forwardX = Math.sin(viewYaw);
          const forwardZ = Math.cos(viewYaw);
          // "Right" is the facing turned 90°: swap components, negate one.
          const rightX = -forwardZ;
          const rightZ = forwardX;

          // Combine whichever keys are held into one direction...
          let stepX = 0;
          let stepZ = 0;
          if (keys.forward) {
            stepX += forwardX;
            stepZ += forwardZ;
          }
          if (keys.back) {
            stepX -= forwardX;
            stepZ -= forwardZ;
          }
          if (keys.right) {
            stepX += rightX;
            stepZ += rightZ;
          }
          if (keys.left) {
            stepX -= rightX;
            stepZ -= rightZ;
          }

          const stepLength = Math.hypot(stepX, stepZ);
          isMoving = stepLength > 0;
          if (stepLength > 0) {
            // ...normalize so diagonals aren't √2 faster, then scale by
            // speed and frame time.
            const scale = (PLAYER_WALK_SPEED * dt) / stepLength;
            player.position.x += stepX * scale;
            player.position.z += stepZ * scale;

            // Same world-edge clamp the animals obey (terrain spans ±120).
            player.position.x = Math.max(-110, Math.min(110, player.position.x));
            player.position.z = Math.max(-110, Math.min(110, player.position.z));
          }
        }

        // ---- Player vertical motion: standing or jumping ----
        const playerGround = groundHeightAt(
          player.position.x,
          player.position.z
        );
        if (playerAirborne) {
          // Mid-jump: the exact Euler integration the creatures' hops use
          // (gravity bends velocity, velocity moves position), with the
          // same launch speed and GRAVITY — so the arc peaks at exactly
          // one creature-hop height (~0.85 units).
          playerVerticalVelocity -= GRAVITY * dt;
          player.position.y += playerVerticalVelocity * dt;

          // Land only while FALLING — steering into an uphill slope can
          // put the ground above us while we're still rising, and that
          // shouldn't glue us down early.
          if (
            playerVerticalVelocity <= 0 &&
            player.position.y <= playerGround
          ) {
            player.position.y = playerGround;
            playerVerticalVelocity = 0;
            playerAirborne = false;
          }
        } else {
          // Grounded: glue the character to the terrain every frame (even
          // standing still). The figure's origin is its feet, so no offset
          // is needed — hills carry you up and down as you walk.
          player.position.y = playerGround;
        }

        // ---- Walk cycle: swing arms and legs while moving ----
        // The phase advances every frame regardless of motion; what turns
        // the swing on and off is `walkBlend`, which eases toward 1 while
        // isMoving and back to 0 while still — a smooth fade instead of a
        // snap to (or from) a mid-stride pose whenever WASD is pressed or
        // released.
        walkCyclePhase += dt * WALK_CYCLE_SPEED;
        const walkTarget = isMoving ? 1 : 0;
        walkBlend += (walkTarget - walkBlend) * Math.min(1, WALK_BLEND_RATE * dt);

        const walkSwing = Math.sin(walkCyclePhase) * WALK_SWING_AMPLITUDE * walkBlend;
        // Opposite legs swing opposite directions, and each arm swings
        // with the OPPOSITE-side leg — the natural contralateral gait
        // (left leg forward pairs with right arm forward).
        leftLeg.rotation.x = walkSwing;
        rightLeg.rotation.x = -walkSwing;
        leftArm.rotation.x = -walkSwing;
        // The right arm is shared with the attack animation below, which
        // takes priority — only drive it here when no attack is underway.
        if (swingTimer <= 0) rightArm.rotation.x = walkSwing;

        // ---- Attack arm swing ----
        // swingTimer runs SWING_TIME -> 0. Mapping its progress through
        // sin(progress * π) raises the arm and brings it back in one smooth
        // out-and-return motion. NEGATIVE x-rotation swings the arm forward
        // (toward the character's +z facing) — positive would swing back.
        if (swingTimer > 0) {
          swingTimer = Math.max(0, swingTimer - dt);
          const progress = 1 - swingTimer / SWING_TIME; // 0 -> 1 over the swing
          rightArm.rotation.x = -Math.sin(progress * Math.PI) * 2.2;
        }

        // ---- Tossed food: hover, drop, bounce, settle ----
        for (let i = fallingFoods.length - 1; i >= 0; i--) {
          const f = fallingFoods[i];

          // The hover: suspended where it was conjured until the timer
          // runs out — only then does gravity get switched on.
          f.hoverTimer -= dt;
          if (f.hoverTimer > 0) continue;

          // Once falling: the same Euler integration as everything else.
          f.velocity.y -= GRAVITY * dt;
          f.mesh.position.x += f.velocity.x * dt;
          f.mesh.position.y += f.velocity.y * dt;
          f.mesh.position.z += f.velocity.z * dt;

          // The mushroom's origin is the base of its stem, so "on the
          // ground" is simply the ground height itself.
          const foodGround = groundHeightAt(
            f.mesh.position.x,
            f.mesh.position.z
          );

          if (f.velocity.y < 0 && f.mesh.position.y <= foodGround) {
            f.mesh.position.y = foodGround; // touch down this frame

            if (-f.velocity.y > FOOD_SETTLE_SPEED) {
              // BOUNCE. Flip the vertical velocity and keep only a
              // fraction of it (restitution — the rest is "lost to the
              // thud"), so each bounce is shorter than the last. Friction
              // bleeds the horizontal roll the same way. The small random
              // kick stands in for the slope deflection a full physics
              // engine would compute from the surface normal — at pellet
              // scale, a little scatter reads exactly like real bouncing.
              f.velocity.y = -f.velocity.y * FOOD_BOUNCE;
              f.velocity.x =
                f.velocity.x * FOOD_FRICTION + (Math.random() - 0.5) * 0.6;
              f.velocity.z =
                f.velocity.z * FOOD_FRICTION + (Math.random() - 0.5) * 0.6;
            } else {
              // Too slow to bounce again: settle here and graduate into
              // the regular foods list, where creatures can find it.
              foods.push(f.mesh);
              fallingFoods.splice(i, 1);
            }
          }
        }

        // ---- Sparkle bursts: drift upward, fade out, vanish ----
        for (let i = sparkles.length - 1; i >= 0; i--) {
          const s = sparkles[i];
          s.timer -= dt;
          s.group.position.y += 1.2 * dt; // float upward
          s.material.opacity = Math.max(s.timer / SPARKLE_TIME, 0);
          if (s.timer <= 0) {
            scene.remove(s.group);
            sparkles.splice(i, 1);
          }
        }

        // ---- Food spawning ----
        // An accumulator clock: pile up frame times and spawn every time
        // the pile crosses the interval. Subtracting the interval (instead
        // of resetting to zero) keeps the leftover fraction, so the average
        // spawn rate stays exact no matter how uneven the frames are.
        foodTimer += dt;
        while (foodTimer >= FOOD_SPAWN_INTERVAL) {
          foodTimer -= FOOD_SPAWN_INTERVAL;
          spawnFoodClump(); // each tick sprouts a whole patch, not one
        }

        // ---- Trees: grow toward the cap; big ones fruit mushrooms ----
        for (const tree of trees) {
          // Growth: creep the size up and re-apply it as the group's
          // scale. Origin-at-the-trunk-base means the tree rises out of
          // the ground rather than inflating through it.
          if (tree.size < TREE_MAX_SIZE) {
            tree.size = Math.min(
              TREE_MAX_SIZE,
              tree.size + TREE_GROW_RATE * dt
            );
            tree.group.scale.setScalar(tree.size);
          }

          // Fruiting: only trees past the hosting size.
          if (tree.size >= TREE_MUSHROOM_SIZE) {
            // Eaten mushrooms were scene.remove()d, which clears their
            // .parent — that's how the tree notices its base has been
            // grazed and makes room to regrow.
            if (tree.mushrooms.length > 0) {
              tree.mushrooms = tree.mushrooms.filter((m) => m.parent);
            }

            tree.mushroomTimer -= dt;
            if (tree.mushroomTimer <= 0) {
              // Re-arm regardless of whether a sprout happens, so a full
              // base just quietly waits a cycle rather than spamming rolls.
              tree.mushroomTimer =
                TREE_MUSHROOM_REGROW * (0.75 + Math.random() * 0.5);

              if (
                tree.mushrooms.length < TREE_MUSHROOM_MAX &&
                foods.length < FOOD_MAX
              ) {
                // Sprout one mushroom nestled by the trunk: a random
                // compass angle, just outside the trunk's radius.
                const angle = Math.random() * Math.PI * 2;
                const distance = tree.size * (0.35 + Math.random() * 0.35);
                const mx = tree.group.position.x + Math.sin(angle) * distance;
                const mz = tree.group.position.z + Math.cos(angle) * distance;

                // Tree-base mushrooms roll their variety individually —
                // one lucky tree can host white, red, AND yellow at once.
                const { capMaterial, energy } = rollMushroomVariety();
                const mushroom = makeFoodMushroom(capMaterial, energy);
                mushroom.position.set(mx, groundHeightAt(mx, mz), mz);
                scene.add(mushroom);
                foods.push(mushroom); // edible like any other food
                tree.mushrooms.push(mushroom); // and tracked by its host
              }
            }
          }
        }

        // ---- Creature update: energy, hops, eating, death ----
        // Movement is still "Euler integration", the simplest physics step:
        //
        //   acceleration changes velocity:   v = v + a * dt
        //   velocity changes position:       p = p + v * dt
        //
        // Gravity subtracts from velocity.y each frame — shrinking the climb
        // on the way up, speeding the fall past the peak — while horizontal
        // velocity never changes mid-hop. That combination is what traces a
        // parabolic arc.
        //
        // The loop runs BACKWARD by index so a creature that finishes dying
        // can be spliced out mid-loop without skipping its neighbor.
        for (let i = creatures.length - 1; i >= 0; i--) {
          const c = creatures[i];
          const body = c.group;

          // ---- Dying: fade toward invisible, then leave the world ----
          if (c.dying) {
            if (updateDying(c, dt)) creatures.splice(i, 1);
            continue; // the dying don't hop, drain, or eat
          }

          // ---- Meter drain: hunger and thirst ----
          // A constant trickle just for being alive, plus a surcharge while
          // airborne: moving costs more than resting. (Drain rates are in
          // units-per-SECOND, so multiplying by dt gives this frame's cut.)
          // Thirst uses its own, slightly faster rates.
          c.energy -=
            (ENERGY_IDLE_DRAIN + (c.airborne ? ENERGY_MOVE_DRAIN : 0)) * dt;
          c.thirst -=
            (THIRST_IDLE_DRAIN + (c.airborne ? THIRST_MOVE_DRAIN : 0)) * dt;

          // ---- Death begins: either meter empty is fatal ----
          if (c.energy <= 0 || c.thirst <= 0) {
            startDying(c);
            continue;
          }

          const hungry = c.energy < HUNGRY_THRESHOLD;
          const thirsty = c.thirst < THIRSTY_THRESHOLD;

          // ---- Critical warning: flash on and off ----
          // Integer-dividing the clock into 125ms slots and checking
          // odd/even gives a steady 4-blinks-per-second strobe.
          if (c.energy < CRITICAL_THRESHOLD || c.thirst < CRITICAL_THRESHOLD) {
            const blinkOn = Math.floor(now / 125) % 2 === 0;
            body.visible = blinkOn;
            c.bar.visible = blinkOn;
          } else {
            body.visible = true; // recovered (or never critical): fully shown
            c.bar.visible = true;
          }

          // ---- Birth: an ambient population mechanic, independent of
          // eating ----
          // Checked every frame (not just between hops) so it triggers
          // promptly once every condition lines up. The cooldown always
          // ticks down, whether or not the rest of the condition is met
          // right now, so it's simply "ready" the instant it hits zero.
          c.birthCooldown = Math.max(0, c.birthCooldown - dt);
          if (
            creatures.length < CREATURE_MAX &&
            c.energy > creatureBirthEnergyRef.current &&
            c.birthCooldown <= 0
          ) {
            // Needs company: at least 2 OTHER living creatures within the
            // protection radius — a lone straggler doesn't give birth.
            // Cheap checks (energy, cooldown, population cap) already ran
            // above, so this O(n) neighbor scan only happens for animals
            // that could actually qualify.
            let companions = 0;
            for (const other of creatures) {
              if (other === c || other.dying) continue;
              const dx = other.group.position.x - body.position.x;
              const dz = other.group.position.z - body.position.z;
              if (dx * dx + dz * dz <= CREATURE_BIRTH_PROTECTION_RADIUS ** 2) {
                companions++;
                if (companions >= 2) break; // enough to qualify already
              }
            }

            // Needs safety too: no predator within the safe radius. Only
            // bother checking once company is confirmed.
            let predatorNearby = false;
            if (companions >= 2) {
              for (const predator of predators) {
                if (predator.dying) continue;
                const dx = predator.group.position.x - body.position.x;
                const dz = predator.group.position.z - body.position.z;
                if (
                  dx * dx + dz * dz <=
                  CREATURE_BIRTH_PREDATOR_SAFE_RADIUS ** 2
                ) {
                  predatorNearby = true;
                  break;
                }
              }
            }

            if (companions >= 2 && !predatorNearby) {
              c.energy = BIRTH_PARENT_ENERGY_AFTER;
              c.birthCooldown = creatureBirthCooldownRef.current;
              creatureBirths++;
              // The newborn lands right beside its parent, small and
              // hungry — spawnCreature's opts.growth/opts.energy handle
              // the smaller size and lower starting meter.
              spawnCreature(
                body.position.x + (Math.random() - 0.5) * 2,
                body.position.z + (Math.random() - 0.5) * 2,
                { energy: BABY_ENERGY, growth: BABY_GROWTH_START }
              );
              spawnSparkle(
                body.position.x,
                body.position.y + 1.6,
                body.position.z
              );
            }
          }

          if (!c.airborne) {
            // ---- Standing: count down the rest, then launch a hop ----
            c.restTimer -= dt;
            if (c.restTimer <= 0) {
              // When hunger AND thirst both call, the LOWER meter is the
              // more urgent need and wins the hop.
              const wantsWaterMost =
                thirsty && (!hungry || c.thirst <= c.energy);

              if (wantsWaterMost && waterSpots.length > 0) {
                // ---- Thirsty: aim the hop at the nearest water ----
                c.heading = headingToNearestWater(
                  body.position.x,
                  body.position.z
                );
              } else if (hungry && foods.length > 0) {
                // ---- Hungry: aim the hop at the nearest food ----
                // Compare SQUARED distances — the nearest food by squared
                // distance is also nearest by real distance, and skipping
                // sqrt makes the scan over every food nearly free.
                let nearest = null;
                let nearestDistSq = Infinity;
                for (const food of foods) {
                  const dx = food.position.x - body.position.x;
                  const dz = food.position.z - body.position.z;
                  const distSq = dx * dx + dz * dz;
                  if (distSq < nearestDistSq) {
                    nearestDistSq = distSq;
                    nearest = food;
                  }
                }
                // atan2(dx, dz) converts "which way is the food" into our
                // heading convention (0 = facing +z, matching rotation.y).
                c.heading = Math.atan2(
                  nearest.position.x - body.position.x,
                  nearest.position.z - body.position.z
                );
              } else {
                // ---- Content: herd with the neighbors ----
                // Two classic flocking urges, summed over every other
                // living creature within HERD_RADIUS:
                //   cohesion   — a gentle pull toward the neighbors'
                //                average position; this is what forms and
                //                holds the clumps.
                //   separation — a hard push away from anyone inside
                //                PERSONAL_SPACE, so a clump never collapses
                //                into a pile of overlapping bodies.
                let sumX = 0;
                let sumZ = 0;
                let neighborCount = 0;
                let pushX = 0;
                let pushZ = 0;
                for (const other of creatures) {
                  if (other === c || other.dying) continue;
                  const dx = other.group.position.x - body.position.x;
                  const dz = other.group.position.z - body.position.z;
                  const distSq = dx * dx + dz * dz;
                  if (distSq > HERD_RADIUS * HERD_RADIUS) continue; // stranger

                  sumX += other.group.position.x;
                  sumZ += other.group.position.z;
                  neighborCount++;

                  if (
                    distSq < PERSONAL_SPACE * PERSONAL_SPACE &&
                    distSq > 1e-4 // don't divide by zero if perfectly stacked
                  ) {
                    // Push straight away from this neighbor. Dividing the
                    // offset by distance² does two jobs at once: flips it
                    // to point away (with the minus sign) at unit-ish
                    // scale, AND weights it by closeness — a neighbor at
                    // half the distance pushes four times harder.
                    pushX -= dx / distSq;
                    pushZ -= dz / distSq;
                  }
                }

                if (neighborCount > 0) {
                  // The cohesion pull: from me toward the average position.
                  const towardX = sumX / neighborCount - body.position.x;
                  const towardZ = sumZ / neighborCount - body.position.z;

                  // Blend both urges into one desired direction.
                  const dirX =
                    towardX * COHESION_WEIGHT + pushX * SEPARATION_WEIGHT;
                  const dirZ =
                    towardZ * COHESION_WEIGHT + pushZ * SEPARATION_WEIGHT;

                  // GENTLE steering: turn partway toward the desired
                  // heading instead of snapping to it. The atan2(sin, cos)
                  // trick wraps the angle difference into -π..π, so a
                  // creature facing 350° that wants 10° turns 20° right —
                  // never 340° the long way around.
                  const desired = Math.atan2(dirX, dirZ);
                  const diff = Math.atan2(
                    Math.sin(desired - c.heading),
                    Math.cos(desired - c.heading)
                  );
                  c.heading += diff * HERD_TURN;

                  // A pinch of wander on top keeps herds ambling and
                  // organic rather than marching in lockstep.
                  c.heading += (Math.random() - 0.5) * 0.5;
                } else {
                  // Nobody in sight: wander freely (large random turns),
                  // which sooner or later blunders into a herd to join.
                  c.heading += (Math.random() - 0.5) * 1.6;
                }
              }
              // Too close to the world's edge? Aim back at the center.
              if (
                Math.abs(body.position.x) > 100 ||
                Math.abs(body.position.z) > 100
              ) {
                c.heading = Math.atan2(-body.position.x, -body.position.z);
              }
              body.rotation.y = c.heading; // face where we're about to hop

              // THE LAUNCH — the whole hop is decided in this one line.
              // Up gets HOP_UP_SPEED; forward gets HOP_FORWARD_SPEED, split
              // into world x/z components by the heading angle (sin/cos is
              // the same math that makes rotation.y face that way). After
              // this, gravity does all the steering.
              c.velocity.set(
                Math.sin(c.heading) * HOP_FORWARD_SPEED,
                HOP_UP_SPEED,
                Math.cos(c.heading) * HOP_FORWARD_SPEED
              );
              c.airborne = true;
            }
          } else {
            // ---- Mid-hop: integrate velocity and position ----
            c.velocity.y -= GRAVITY * dt; // gravity bends velocity downward
            body.position.x += c.velocity.x * dt;
            body.position.y += c.velocity.y * dt;
            body.position.z += c.velocity.z * dt;

            // ---- Eating: did this hop carry us onto a food? ----
            // Runs before the landing check so the touchdown frame itself
            // still counts as touching. Backward loop again: eating splices
            // the foods array.
            for (let f = foods.length - 1; f >= 0; f--) {
              const dx = foods[f].position.x - body.position.x;
              const dz = foods[f].position.z - body.position.z;
              if (dx * dx + dz * dz < EAT_DISTANCE * EAT_DISTANCE) {
                // A green sparkle marks the meal — the "it worked" cue,
                // especially satisfying when it's food you tossed.
                spawnSparkle(
                  foods[f].position.x,
                  foods[f].position.y + 1.0,
                  foods[f].position.z
                );
                scene.remove(foods[f]);
                // Each pellet carries its own worth (white 30, red 15,
                // green 45) — read it before the splice discards the mesh.
                c.energy = Math.min(
                  100,
                  c.energy + foods[f].userData.energy
                );
                foods.splice(f, 1);

                // ---- Baby growth: eating grows a baby toward full size ----
                // A no-op once growth reaches 1 (a normal adult, or a baby
                // that has already finished growing up).
                if (c.growth < 1) {
                  c.growth = Math.min(1, c.growth + BABY_GROWTH_PER_MEAL);
                  body.scale.setScalar(c.growth);
                }

                // A meal is also when reproduction can happen: 10% per
                // food eaten — DOUBLED while the herd is struggling
                // (below CREATURE_BOOST_BELOW), and 0% at the cap. The
                // newborn lands beside its parent, so herds grow as herds.
                const duplicateChance =
                  creatures.length < CREATURE_BOOST_BELOW
                    ? CREATURE_EAT_DUPLICATE_CHANCE * 2
                    : CREATURE_EAT_DUPLICATE_CHANCE;
                if (
                  creatures.length < CREATURE_MAX &&
                  Math.random() < duplicateChance
                ) {
                  spawnCreature(
                    body.position.x + (Math.random() - 0.5) * 3,
                    body.position.z + (Math.random() - 0.5) * 3
                  );
                }
                break; // one food per bite
              }
            }

            // ---- Drinking: reaching the shallows refills thirst ----
            // "In the water" is simply "the ground under me is below the
            // water plane" — the first ankle-deep step at the shoreline
            // counts, so drinkers wade in barely at all before turning
            // back. One touch is a good long drink: straight to full.
            if (
              c.thirst < 100 &&
              groundHeightAt(body.position.x, body.position.z) <
                WATER_LEVEL + 0.15
            ) {
              c.thirst = 100;
            }

            // Landing check. Only land while FALLING (velocity.y <= 0):
            // hopping uphill, the ground ahead can be above us while we're
            // still rising, and that shouldn't count as touching down.
            // The foot offset scales with growth so a still-growing baby's
            // (shorter) legs still plant exactly on the surface.
            const groundY =
              groundHeightAt(body.position.x, body.position.z) +
              FOOT_OFFSET * c.growth;
            if (c.velocity.y <= 0 && body.position.y <= groundY) {
              body.position.y = groundY; // snap the feet onto the surface
              c.velocity.set(0, 0, 0); // the ground absorbs all momentum
              c.airborne = false;
              // Needy creatures barely pause between hops — visible urgency
              // (and their only hope of out-hopping the drain).
              c.restTimer =
                hungry || thirsty
                  ? 0.2 + Math.random() * 0.4
                  : REST_TIME_MIN +
                    Math.random() * (REST_TIME_MAX - REST_TIME_MIN);
            }
          }

          // ---- Energy bar: follow the creature, face the camera ----
          // The bar hovers above the body and copies the camera's rotation
          // every frame ("billboarding") so it's always read head-on. The
          // hover height scales with growth too, so a baby's bar doesn't
          // float unnaturally high above its smaller body.
          c.bar.position.set(
            body.position.x,
            body.position.y + 1.5 * c.growth,
            body.position.z
          );
          c.bar.quaternion.copy(camera.quaternion);
          // Each fill's origin is its left edge, so scale.x IS the meter.
          // (Tiny floor because a scale of exactly 0 breaks matrix math.)
          c.energyFill.scale.x = Math.max(c.energy / 100, 0.001);
          c.thirstFill.scale.x = Math.max(c.thirst / 100, 0.001);
        }

        // ---- Predator update: same physics, different instincts ----
        // Predators reuse the creatures' whole lifecycle — drain, critical
        // flash, death fade, parabolic hops — with two differences: the
        // drain is slower, and instead of herding or seeking food, every
        // hop is aimed at the nearest living creature.
        for (let i = predators.length - 1; i >= 0; i--) {
          const p = predators[i];
          const body = p.group;

          if (p.dying) {
            if (updateDying(p, dt)) predators.splice(i, 1);
            continue;
          }

          p.energy -=
            (PREDATOR_IDLE_DRAIN + (p.airborne ? PREDATOR_MOVE_DRAIN : 0)) * dt;
          p.thirst -=
            (PREDATOR_THIRST_IDLE_DRAIN +
              (p.airborne ? PREDATOR_THIRST_MOVE_DRAIN : 0)) *
            dt;

          // Either meter empty is fatal, same as the creatures.
          if (p.energy <= 0 || p.thirst <= 0) {
            startDying(p);
            continue;
          }

          // Critical flash — same 4-per-second strobe as the creatures.
          if (p.energy < CRITICAL_THRESHOLD || p.thirst < CRITICAL_THRESHOLD) {
            const blinkOn = Math.floor(now / 125) % 2 === 0;
            body.visible = blinkOn;
            p.bar.visible = blinkOn;
          } else {
            body.visible = true;
            p.bar.visible = true;
          }

          // ---- Birth: same mechanic as the creatures, minus the company/
          // safety checks ----
          // Predators are solitary hunters (no herd to require company
          // from, and no predator of their own to watch out for), so
          // clearing the energy threshold and cooldown is enough on its
          // own. See the creatures' Birth section above for the full
          // rationale.
          p.birthCooldown = Math.max(0, p.birthCooldown - dt);
          if (
            predators.length < PREDATOR_MAX &&
            p.energy > predatorBirthEnergyRef.current &&
            p.birthCooldown <= 0
          ) {
            p.energy = BIRTH_PARENT_ENERGY_AFTER;
            p.birthCooldown = predatorBirthCooldownRef.current;
            predatorBirths++;
            spawnPredator(
              body.position.x + (Math.random() - 0.5) * 2,
              body.position.z + (Math.random() - 0.5) * 2,
              { energy: BABY_ENERGY, growth: BABY_GROWTH_START }
            );
            spawnSparkle(
              body.position.x,
              body.position.y + 1.4,
              body.position.z
            );
          }

          if (!p.airborne) {
            p.restTimer -= dt;
            if (p.restTimer <= 0) {
              if (p.fleeHops > 0) {
                // ---- Scared: flee the player, ignore all prey ----
                // Recomputed every hop (not frozen at the moment of the
                // hit), so if the player chases, the predator keeps
                // running directly away from wherever they are NOW.
                p.fleeHops--; // one panic hop spent
                p.heading = Math.atan2(
                  body.position.x - player.position.x,
                  body.position.z - player.position.z
                );
              } else if (
                p.thirst < THIRSTY_THRESHOLD &&
                (p.energy >= PREDATOR_HUNT_BELOW || p.thirst <= p.energy) &&
                waterSpots.length > 0
              ) {
                // ---- Thirsty: water outranks the hunt when it's the
                // lower meter (or when there's no appetite anyway) ----
                p.heading = headingToNearestWater(
                  body.position.x,
                  body.position.z
                );
              } else if (p.energy >= PREDATOR_HUNT_BELOW) {
                // ---- Sated: energy is comfortable, so just amble ----
                // Same wander as a contented creature: large random turns.
                p.heading += (Math.random() - 0.5) * 1.6;
              } else {
                // ---- Hungry: pick a meal target for this hop ----
                // Scan for the nearest living creature (squared distances,
                // as everywhere), remembering the target's position rather
                // than the animal, since a desperate predator may swap the
                // target for a food pellet below.
                let targetX = null;
                let targetZ = null;
                let targetDistSq = Infinity;
                for (const prey of creatures) {
                  if (prey.dying) continue; // no chasing ghosts
                  const dx = prey.group.position.x - body.position.x;
                  const dz = prey.group.position.z - body.position.z;
                  const distSq = dx * dx + dz * dz;
                  if (distSq < targetDistSq) {
                    targetDistSq = distSq;
                    targetX = prey.group.position.x;
                    targetZ = prey.group.position.z;
                  }
                }

                // Desperate (below the scavenge threshold): ground food is
                // on the menu too. It competes on the same terms —
                // whichever meal is closest wins the hop.
                if (p.energy < PREDATOR_SCAVENGE_BELOW) {
                  for (const food of foods) {
                    const dx = food.position.x - body.position.x;
                    const dz = food.position.z - body.position.z;
                    const distSq = dx * dx + dz * dz;
                    if (distSq < targetDistSq) {
                      targetDistSq = distSq;
                      targetX = food.position.x;
                      targetZ = food.position.z;
                    }
                  }
                }

                if (targetX !== null) {
                  p.heading = Math.atan2(
                    targetX - body.position.x,
                    targetZ - body.position.z
                  );
                } else {
                  // Nothing edible left in the world: prowl at random.
                  p.heading += (Math.random() - 0.5) * 1.6;
                }
              }
              // Same edge rule as everyone else: turn back toward center.
              if (
                Math.abs(body.position.x) > 100 ||
                Math.abs(body.position.z) > 100
              ) {
                p.heading = Math.atan2(-body.position.x, -body.position.z);
              }
              body.rotation.y = p.heading;

              // Predators launch with their own, faster forward speed —
              // the ~20% edge that lets a chase actually close.
              p.velocity.set(
                Math.sin(p.heading) * PREDATOR_HOP_FORWARD_SPEED,
                HOP_UP_SPEED,
                Math.cos(p.heading) * PREDATOR_HOP_FORWARD_SPEED
              );
              p.airborne = true;
            }
          } else {
            // Mid-hop: identical Euler integration to the creatures.
            p.velocity.y -= GRAVITY * dt;
            body.position.x += p.velocity.x * dt;
            body.position.y += p.velocity.y * dt;
            body.position.z += p.velocity.z * dt;

            // ---- The catch: did this pounce land on prey? ----
            // Mirrors how creatures eat food mid-hop. A living creature
            // inside CATCH_DISTANCE is eaten: it dies on the spot (the
            // usual fade — its own loop handles the rest) and the
            // predator refuels. Gated on hunger: a SATED predator ambling
            // through a herd is harmless.
            if (p.energy < PREDATOR_HUNT_BELOW) {
              for (const prey of creatures) {
                if (prey.dying) continue;
                const dx = prey.group.position.x - body.position.x;
                const dz = prey.group.position.z - body.position.z;
                if (dx * dx + dz * dz < CATCH_DISTANCE * CATCH_DISTANCE) {
                  startDying(prey);
                  p.energy = Math.min(100, p.energy + PREY_ENERGY);

                  // ---- Baby growth: same rule as the creatures ----
                  if (p.growth < 1) {
                    p.growth = Math.min(1, p.growth + BABY_GROWTH_PER_MEAL);
                    body.scale.setScalar(p.growth);
                  }

                  // A successful hunt can afford a copy: 30% per creature
                  // eaten — doubled while the pack is nearly gone (below
                  // PREDATOR_BOOST_BELOW), 0% at the cap.
                  const duplicateChance =
                    predators.length < PREDATOR_BOOST_BELOW
                      ? PREDATOR_EAT_DUPLICATE_CHANCE * 2
                      : PREDATOR_EAT_DUPLICATE_CHANCE;
                  if (
                    predators.length < PREDATOR_MAX &&
                    Math.random() < duplicateChance
                  ) {
                    spawnPredator(
                      body.position.x + (Math.random() - 0.5) * 4,
                      body.position.z + (Math.random() - 0.5) * 4
                    );
                  }
                  break; // one prey per pounce
                }
              }
            }

            // ---- Desperate scavenging: eat food off the ground ----
            // Only below the scavenge threshold. Same touch test as the
            // creatures' eating, and the pellet's own worth (white 30,
            // red 15, green 45) is what the predator gains. No duplication
            // roll here — only eating a CREATURE can grow the pack.
            if (p.energy < PREDATOR_SCAVENGE_BELOW) {
              for (let f = foods.length - 1; f >= 0; f--) {
                const dx = foods[f].position.x - body.position.x;
                const dz = foods[f].position.z - body.position.z;
                if (dx * dx + dz * dz < EAT_DISTANCE * EAT_DISTANCE) {
                  // The same green "meal" sparkle creatures get.
                  spawnSparkle(
                    foods[f].position.x,
                    foods[f].position.y + 1.0,
                    foods[f].position.z
                  );
                  scene.remove(foods[f]);
                  p.energy = Math.min(
                    100,
                    p.energy + foods[f].userData.energy
                  );
                  foods.splice(f, 1);

                  // ---- Baby growth: same rule as the creatures ----
                  if (p.growth < 1) {
                    p.growth = Math.min(1, p.growth + BABY_GROWTH_PER_MEAL);
                    body.scale.setScalar(p.growth);
                  }
                  break; // one pellet per hop
                }
              }
            }

            // ---- Drinking: same shoreline rule as the creatures ----
            if (
              p.thirst < 100 &&
              groundHeightAt(body.position.x, body.position.z) <
                WATER_LEVEL + 0.15
            ) {
              p.thirst = 100;
            }

            // Scaled by growth, same reasoning as the creatures' groundY.
            const groundY =
              groundHeightAt(body.position.x, body.position.z) +
              PREDATOR_FOOT_OFFSET * p.growth;
            if (p.velocity.y <= 0 && body.position.y <= groundY) {
              body.position.y = groundY;
              p.velocity.set(0, 0, 0);
              p.airborne = false;
              p.restTimer =
                PREDATOR_REST_MIN +
                Math.random() * (PREDATOR_REST_MAX - PREDATOR_REST_MIN);
            }
          }

          // Bars: follow and billboard, exactly like the creatures'.
          p.bar.position.set(
            body.position.x,
            body.position.y + 1.2 * p.growth,
            body.position.z
          );
          p.bar.quaternion.copy(camera.quaternion);
          p.energyFill.scale.x = Math.max(p.energy / 100, 0.001);
          p.thirstFill.scale.x = Math.max(p.thirst / 100, 0.001);
        }

        // ---- Population floors ----
        // The hard MIN rails: if deaths dragged a species below its
        // minimum this frame, newcomers wander in from the wilds — spawned
        // at random spots (NOT beside survivors, so a lone remnant herd
        // doesn't get artificially reinforced in place). Runs after both
        // update loops so it sees the frame's final counts.
        while (creatures.length < CREATURE_MIN) {
          spawnCreature(
            (Math.random() - 0.5) * 180,
            (Math.random() - 0.5) * 180
          );
        }
        while (predators.length < PREDATOR_MIN) {
          // Newcomer hunters keep the usual courtesy of not materializing
          // right on top of the player.
          let px, pz;
          do {
            px = (Math.random() - 0.5) * 160;
            pz = (Math.random() - 0.5) * 160;
          } while (
            Math.hypot(px - player.position.x, pz - player.position.z) < 20
          );
          spawnPredator(px, pz);
        }

        // ---- Dashboard ----
        // Written straight into the DOM each frame. Going through React
        // state instead would re-render the component 60 times a second
        // for three numbers — textContent is the right tool here. Births
        // are running totals (creatureBirths/predatorBirths), separate
        // from the arrays' current length, which deaths also shrink.
        if (statsRef.current) {
          statsRef.current.textContent =
            `creatures ${creatures.length} (${creatureBirths} born) · ` +
            `predators ${predators.length} (${predatorBirths} born) · ` +
            `food ${foods.length}`;
        }

        // ---- Third-person follow camera ----
        // The camera sits on an orbit around the player: viewPitch splits
        // CAMERA_DISTANCE into "how far back" (cos) and "how far up" (sin),
        // and viewYaw decides which compass direction "back" is —
        // subtracting the facing direction puts the camera behind the
        // character's shoulders.
        const cameraBack = Math.cos(viewPitch) * CAMERA_DISTANCE;
        const cameraUp = 1.5 + Math.sin(viewPitch) * CAMERA_DISTANCE;
        camera.position.x = player.position.x - Math.sin(viewYaw) * cameraBack;
        camera.position.z = player.position.z - Math.cos(viewYaw) * cameraBack;
        camera.position.y = player.position.y + cameraUp;

        // Don't let a hill behind the player swallow the camera: if the
        // orbit point is underground, lift it just above the surface.
        const cameraGround = groundHeightAt(
          camera.position.x,
          camera.position.z
        );
        camera.position.y = Math.max(camera.position.y, cameraGround + 0.6);

        // Aim at the character's chest (not the feet) so the framing feels
        // natural and the horizon sits high in the shot.
        camera.lookAt(
          player.position.x,
          player.position.y + 1.4,
          player.position.z
        );

        renderer.render(scene, camera);
        animationFrameId = requestAnimationFrame(animate);
      };
      animate();
    };

    document.body.appendChild(script);

    // Cleanup on unmount: stop animating, remove every listener, tear down
    // the canvas so we don't leak WebGL contexts.
    return () => {
      if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
      if (onWindowResize) window.removeEventListener("resize", onWindowResize);
      if (onPointerLockChange)
        document.removeEventListener("pointerlockchange", onPointerLockChange);
      if (onMouseMove) document.removeEventListener("mousemove", onMouseMove);
      if (onKeyDown) document.removeEventListener("keydown", onKeyDown);
      if (onKeyUp) document.removeEventListener("keyup", onKeyUp);
      if (renderer) {
        if (onCanvasClick)
          renderer.domElement.removeEventListener("click", onCanvasClick);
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

      {/* Crosshair: two thin white bars crossed at the exact screen center.
          position:fixed pins it to the viewport; pointerEvents:none lets
          clicks pass through it to the canvas (for pointer lock). */}
      <div
        style={{
          position: "fixed",
          top: "50%",
          left: "50%",
          width: 14,
          height: 14,
          transform: "translate(-50%, -50%)",
          pointerEvents: "none",
        }}
      >
        {/* vertical bar */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: 0,
            width: 2,
            height: "100%",
            background: "rgba(255, 255, 255, 0.9)",
            transform: "translateX(-50%)",
          }}
        />
        {/* horizontal bar */}
        <div
          style={{
            position: "absolute",
            top: "50%",
            left: 0,
            width: "100%",
            height: 2,
            background: "rgba(255, 255, 255, 0.9)",
            transform: "translateY(-50%)",
          }}
        />
      </div>

      {/* Menu button: back to the landing page at "/". Unlike the other
          overlays this one IS clickable (no pointerEvents: none) — if the
          mouse is captured by the world, press Esc first to free the
          cursor, then click. Next's <Link> swaps pages client-side. */}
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

      {/* Dashboard: live population counts, just below the Menu button.
          The render loop fills it in via statsRef (textContent), so it
          updates every frame without any React re-renders. */}
      <div
        ref={statsRef}
        style={{
          position: "fixed",
          top: 56,
          left: 16,
          pointerEvents: "none",
          color: "rgba(255, 255, 255, 0.9)",
          background: "rgba(0, 0, 0, 0.35)",
          padding: "6px 14px",
          borderRadius: 8,
          fontFamily: "system-ui, sans-serif",
          fontSize: 13,
        }}
      />

      {/* Birth settings: sliders for the energy threshold and cooldown
          each species needs before it can give birth (see the Birth
          section in animate). Like the Menu button, this panel IS
          clickable (no pointerEvents: none) — free the pointer with Esc
          first if the mouse is currently locked into looking around. */}
      <div
        style={{
          position: "fixed",
          top: 16,
          right: 16,
          display: "flex",
          flexDirection: "column",
          gap: 10,
          color: "rgba(255, 255, 255, 0.9)",
          background: "rgba(0, 0, 0, 0.45)",
          padding: "10px 14px",
          borderRadius: 8,
          fontFamily: "system-ui, sans-serif",
          fontSize: 12,
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 600 }}>Birth settings</div>
        <BirthSlider
          label="Creature birth energy"
          min={50}
          max={100}
          step={1}
          defaultValue={CREATURE_BIRTH_ENERGY_DEFAULT}
          labelRef={creatureBirthEnergyLabelRef}
          onChange={(event) => {
            const value = Number(event.target.value);
            creatureBirthEnergyRef.current = value;
            creatureBirthEnergyLabelRef.current.textContent = value;
          }}
        />
        <BirthSlider
          label="Creature birth cooldown (s)"
          min={5}
          max={90}
          step={1}
          defaultValue={CREATURE_BIRTH_COOLDOWN_DEFAULT}
          labelRef={creatureBirthCooldownLabelRef}
          onChange={(event) => {
            const value = Number(event.target.value);
            creatureBirthCooldownRef.current = value;
            creatureBirthCooldownLabelRef.current.textContent = value;
          }}
        />
        <BirthSlider
          label="Predator birth energy"
          min={50}
          max={100}
          step={1}
          defaultValue={PREDATOR_BIRTH_ENERGY_DEFAULT}
          labelRef={predatorBirthEnergyLabelRef}
          onChange={(event) => {
            const value = Number(event.target.value);
            predatorBirthEnergyRef.current = value;
            predatorBirthEnergyLabelRef.current.textContent = value;
          }}
        />
        <BirthSlider
          label="Predator birth cooldown (s)"
          min={5}
          max={120}
          step={1}
          defaultValue={PREDATOR_BIRTH_COOLDOWN_DEFAULT}
          labelRef={predatorBirthCooldownLabelRef}
          onChange={(event) => {
            const value = Number(event.target.value);
            predatorBirthCooldownRef.current = value;
            predatorBirthCooldownLabelRef.current.textContent = value;
          }}
        />
      </div>

      {/* Controls hint, tucked into the bottom-left corner. */}
      <div
        style={{
          position: "fixed",
          bottom: 16,
          left: 16,
          pointerEvents: "none",
          color: "rgba(255, 255, 255, 0.85)",
          background: "rgba(0, 0, 0, 0.35)",
          padding: "6px 14px",
          borderRadius: 8,
          fontFamily: "system-ui, sans-serif",
          fontSize: 13,
        }}
      >
        click to play · WASD walk · Space jump · E toss food ·
        F scare a predator · Esc frees the mouse
      </div>
    </>
  );
}
