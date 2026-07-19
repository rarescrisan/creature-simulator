// lib/creatures.js
//
// The creature factory functions, shared by every page that builds
// creatures — the /creatures gallery and the /world terrain both import
// from here. Keeping one copy means a design tweak (longer legs, new
// spikes) shows up everywhere at once.
//
// Three species, three silhouettes:
//   makeCreature — round and upright     (friendly ball on stick legs)
//   makePredator — long and low          (crouched hunter)
//   makeGrazer   — tall and long-necked  (gentle stilt-walker)
//
// NOTE on THREE: Three.js is loaded from a CDN <script> tag by each page,
// which attaches it to `window.THREE`. These functions grab it from there
// at CALL time, so the only rule is: don't call a factory until the CDN
// script's onload has fired. (Both pages already build their scenes inside
// that onload callback, so this works out naturally.)

// ===========================================================================
// makeCreature(color, size)
//
// Returns a THREE.Group containing the whole creature, so you can
// position/rotate/scale it as one object. `color` is the body color
// (hex like 0xff8866), `size` is roughly the body's radius — every
// other part is proportional to it, so creatures of any size keep the
// same cute proportions.
// ===========================================================================
export function makeCreature(color, size) {
  const THREE = window.THREE;

  // Group = an invisible container. All parts are added to it, and
  // their positions are relative to the group's center (body center).
  const creature = new THREE.Group();

  // A dark material shared by the legs, eyes, and smile.
  // flatShading makes each triangle a single flat facet instead of
  // smoothly blending normals — that's the "low-poly geometric" look.
  const darkMaterial = new THREE.MeshStandardMaterial({
    color: 0x2b2b2b,
    flatShading: true,
  });

  // ---------------- BODY: a slightly lumpy sphere ----------------
  // Few segments (7 around, 5 vertical) = big visible triangles.
  const bodyGeometry = new THREE.SphereGeometry(size, 7, 5);

  // Make it lumpy: nudge every vertex in/out a little. The nudge is a
  // deterministic function of the vertex's position (sine waves) —
  // NOT Math.random() — so vertices that the sphere geometry
  // duplicates along its seam get the exact same nudge and the
  // surface never cracks open.
  const positions = bodyGeometry.attributes.position;
  const vertex = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    vertex.fromBufferAttribute(positions, i);
    const lump =
      Math.sin(vertex.x * 5.1) +
      Math.sin(vertex.y * 4.3) +
      Math.sin(vertex.z * 6.7);
    const scale = 1 + lump * 0.04; // ±12% max, subtle lumpiness
    positions.setXYZ(i, vertex.x * scale, vertex.y * scale, vertex.z * scale);
  }
  // Normals still describe the perfect sphere; recompute them so
  // lighting matches the lumpy surface.
  bodyGeometry.computeVertexNormals();

  const body = new THREE.Mesh(
    bodyGeometry,
    new THREE.MeshStandardMaterial({ color, flatShading: true })
  );
  creature.add(body);

  // ---------------- LEGS: four thin dark sticks ----------------
  // One cylinder geometry reused by all four legs. 5 radial segments
  // keeps them chunky/low-poly rather than perfectly round.
  const legGeometry = new THREE.CylinderGeometry(
    size * 0.05, // radius at top
    size * 0.05, // radius at bottom
    size * 0.9, //  leg length
    5
  );
  // Legs sit at the four "corners" under the body, tops tucked up
  // inside the sphere so no gap shows.
  for (const dx of [-1, 1]) {
    for (const dz of [-1, 1]) {
      const leg = new THREE.Mesh(legGeometry, darkMaterial);
      leg.position.set(
        dx * size * 0.45, // left/right
        -size * 1.0, //     hang below the body center
        dz * size * 0.45 //  front/back
      );
      creature.add(leg);
    }
  }

  // ---------------- EYES: two small dark spheres ----------------
  // Very low segment counts (6, 4) so even the eyes look faceted.
  const eyeGeometry = new THREE.SphereGeometry(size * 0.09, 6, 4);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeometry, darkMaterial);
    // Placed on the front (+z) of the body, half-embedded in it.
    eye.position.set(side * size * 0.3, size * 0.25, size * 0.88);
    creature.add(eye);
  }

  // ---------------- SMILE: a partial torus (donut arc) ----------------
  // TorusGeometry's last argument is the arc angle: 0.8π radians is
  // about 80% of a half-circle. The arc is drawn starting at the
  // "3 o'clock" position going counterclockwise, so we rotate it
  // around z until the curve is centered at the bottom — a smile.
  const smileArc = Math.PI * 0.8;
  const smileGeometry = new THREE.TorusGeometry(
    size * 0.22, // radius of the smile curve
    size * 0.035, // thickness of the line
    5, //           segments around the tube (low-poly)
    10, //          segments along the arc
    smileArc
  );
  const smile = new THREE.Mesh(smileGeometry, darkMaterial);
  smile.rotation.z = -Math.PI / 2 - smileArc / 2; // center arc at bottom
  // Slightly below the eyes, poking just out of the body's surface.
  smile.position.set(0, -size * 0.1, size * 0.93);
  creature.add(smile);

  return creature;
}

// ===========================================================================
// makePredator(color, size)
//
// The second species. Same idea as makeCreature — returns a
// THREE.Group, takes a body color and a size that everything else is
// proportional to — but with a deliberately different body plan so the
// two silhouettes are distinguishable at a glance:
//
//   friendly creature          predator
//   ------------------         ------------------------------
//   round upright ball    vs   long, low body leaning forward
//   straight stick legs   vs   bent legs crouched to pounce
//   round dot eyes        vs   narrow slanted eyes
//   smooth back           vs   row of spikes down the spine
//   no tail               vs   short pointed tail
// ===========================================================================
export function makePredator(color, size) {
  const THREE = window.THREE;

  const predator = new THREE.Group();

  // Same shared dark material trick as makeCreature (legs + spikes).
  const darkMaterial = new THREE.MeshStandardMaterial({
    color: 0x2b2b2b,
    flatShading: true,
  });
  // Body color is reused for the tail so it reads as part of the body.
  const bodyMaterial = new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
  });

  // ---------------- TORSO GROUP: everything that leans ----------------
  // The body, eyes, spikes, and tail live in this sub-group. Tilting
  // the group pitches the whole upper body nose-down into an
  // aggressive forward lean, while the legs (added to `predator`
  // directly) stay planted upright.
  const torso = new THREE.Group();
  torso.rotation.x = 0.16; // radians; positive x-rotation dips the +z nose
  predator.add(torso);

  // ---------------- BODY: a stretched, lumpy sphere ----------------
  // Start from the same low-segment sphere as the friendly creature...
  const bodyGeometry = new THREE.SphereGeometry(size, 7, 5);

  // ...lump it the same seam-safe way (deterministic sine waves of the
  // vertex position, so duplicated seam vertices move identically)...
  const positions = bodyGeometry.attributes.position;
  const vertex = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    vertex.fromBufferAttribute(positions, i);
    const lump =
      Math.sin(vertex.x * 6.3) +
      Math.sin(vertex.y * 5.7) +
      Math.sin(vertex.z * 4.9);
    const scale = 1 + lump * 0.04;
    positions.setXYZ(i, vertex.x * scale, vertex.y * scale, vertex.z * scale);
  }

  // ...then squash and stretch it. Scaling the GEOMETRY (not the mesh)
  // bakes the shape in: narrower (x), squatter (y), and twice as long
  // front-to-back (z). z is the predator's forward axis.
  bodyGeometry.scale(0.8, 0.7, 1.6);
  bodyGeometry.computeVertexNormals(); // re-light the deformed shape

  const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
  torso.add(body);

  // ---------------- SPIKES: a row of cones down the spine ----------------
  // 4-sided cones = little pyramids, matching the low-poly look.
  const spikeGeometry = new THREE.ConeGeometry(
    size * 0.09, // base radius
    size * 0.24, // height
    4 //           four sides: a pyramid
  );
  for (let i = 0; i < 5; i++) {
    // Walk from just behind the head (z = +0.7) toward the tail.
    const z = size * (0.7 - i * 0.45);
    // Height of the stretched body's top surface at this z — the body
    // is an ellipsoid, so its profile is an ellipse: y = ry*sqrt(1-(z/rz)^2).
    const spineY =
      size * 0.7 * Math.sqrt(Math.max(0, 1 - (z / (size * 1.6)) ** 2));
    const spike = new THREE.Mesh(spikeGeometry, darkMaterial);
    // +0.06 lifts the cone so its base is embedded just under the
    // surface — no floating gap, no fully swallowed spike.
    spike.position.set(0, spineY + size * 0.06, z);
    spike.rotation.x = -0.2; // rake the spikes slightly backward
    torso.add(spike);
  }

  // ---------------- EYES: narrow angled slits ----------------
  // Thin boxes instead of the friendly creature's round dots. Rotating
  // each slit down toward the nose gives the classic "angry" slant.
  // Pale yellow stands out against the dark body like a night predator.
  const eyeGeometry = new THREE.BoxGeometry(
    size * 0.18, // wide...
    size * 0.05, // ...but very short: a slit
    size * 0.12 //  deep enough to poke out of the curved face
  );
  const eyeMaterial = new THREE.MeshStandardMaterial({
    color: 0xffc93c,
    flatShading: true,
  });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeometry, eyeMaterial);
    eye.position.set(side * size * 0.24, size * 0.16, size * 1.42);
    // Opposite z-rotations per side: inner ends dip toward the nose.
    eye.rotation.z = side * 0.45;
    torso.add(eye);
  }

  // ---------------- TAIL: a short pointed cone ----------------
  // Cones point along +y by default; rotating ~-90° around x aims the
  // tip backward (-z), and the extra +0.3 kicks the tip up jauntily.
  const tailGeometry = new THREE.ConeGeometry(size * 0.13, size * 0.5, 5);
  const tail = new THREE.Mesh(tailGeometry, bodyMaterial);
  tail.position.set(0, size * 0.1, -size * 1.7); // overlaps the body's rear
  tail.rotation.x = -Math.PI / 2 + 0.3;
  torso.add(tail);

  // ---------------- LEGS: four bent, crouched legs ----------------
  // Each leg is TWO cylinder segments meeting at a knee: the upper
  // segment angles backward, the lower angles forward again, forming a
  // shallow zigzag — the "loaded spring" pose of an animal about to
  // pounce. Segments taper slightly (narrower at the bottom).
  const legSegmentGeometry = new THREE.CylinderGeometry(
    size * 0.05, // top radius
    size * 0.04, // bottom radius (taper)
    size * 0.6, // segment length
    5
  );
  for (const dx of [-1, 1]) {
    for (const dz of [-1, 1]) {
      const leg = new THREE.Group();

      const upper = new THREE.Mesh(legSegmentGeometry, darkMaterial);
      upper.position.set(0, -size * 0.24, size * 0.05);
      upper.rotation.x = 0.5; // knee swings backward

      const lower = new THREE.Mesh(legSegmentGeometry, darkMaterial);
      lower.position.set(0, -size * 0.72, size * 0.05);
      lower.rotation.x = -0.5; // foot swings forward again

      // The segments are sized to overlap slightly at the knee, which
      // hides the joint without needing an extra knee sphere.
      leg.add(upper, lower);

      // Hips sit wider apart front-to-back (±0.75) than side-to-side
      // (±0.42) because the body is long and narrow.
      leg.position.set(dx * size * 0.42, -size * 0.28, dz * size * 0.75);
      predator.add(leg);
    }
  }

  return predator;
}

// ===========================================================================
// makeGrazer(color, size)
//
// The third species: a tall, gentle stilt-walker. Same contract as the
// others — returns a THREE.Group whose origin is the BODY CENTER, takes a
// body color and a size everything scales from. Its feet end 1.8 * size
// below the origin (the longest legs of any species), so world code should
// plant it with that offset.
//
// The silhouette is built on HEIGHT where the predator's is built on
// length: long thin legs, a small oval body held high, and a neck angled
// up-and-forward to a little head with a muzzle and perky ears.
// ===========================================================================
export function makeGrazer(color, size) {
  const THREE = window.THREE;

  const grazer = new THREE.Group();

  // The usual pair: one dark material for legs/eyes, one body-colored
  // material shared by the body, neck, and head so they read as one animal.
  const darkMaterial = new THREE.MeshStandardMaterial({
    color: 0x2b2b2b,
    flatShading: true,
  });
  const bodyMaterial = new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
  });

  // ---------------- BODY: a small, high-riding oval ----------------
  // Same seam-safe lumping as the other species (sine waves of position,
  // never Math.random, so duplicated seam vertices move identically)...
  const bodyGeometry = new THREE.SphereGeometry(size * 0.8, 7, 5);
  const positions = bodyGeometry.attributes.position;
  const vertex = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    vertex.fromBufferAttribute(positions, i);
    const lump =
      Math.sin(vertex.x * 5.7) +
      Math.sin(vertex.y * 6.1) +
      Math.sin(vertex.z * 5.3);
    const scale = 1 + lump * 0.04;
    positions.setXYZ(i, vertex.x * scale, vertex.y * scale, vertex.z * scale);
  }
  // ...then stretched gently front-to-back. Smaller than the friendly
  // creature's ball — the grazer's presence comes from height, not bulk.
  bodyGeometry.scale(1.0, 0.85, 1.3);
  bodyGeometry.computeVertexNormals();

  const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
  grazer.add(body);

  // ---------------- LEGS: four long stilts ----------------
  // Nearly twice the friendly creature's leg length, and thinner — the
  // defining feature. A slight taper keeps them from reading as pipes.
  const legGeometry = new THREE.CylinderGeometry(
    size * 0.05, // top radius
    size * 0.04, // bottom radius (taper)
    size * 1.6, // stilt length
    5
  );
  for (const dx of [-1, 1]) {
    for (const dz of [-1, 1]) {
      const leg = new THREE.Mesh(legGeometry, darkMaterial);
      // Tops tucked into the body; feet end at y = -1.8 * size.
      leg.position.set(dx * size * 0.38, -size * 1.0, dz * size * 0.5);
      grazer.add(leg);
    }
  }

  // ---------------- NECK: a column angled up and forward ----------------
  // Rotating +0.35 radians around x tips the cylinder's top toward +z
  // (the grazer's front), so the neck rises out of the shoulders at a
  // giraffe-like slant instead of standing straight up.
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(size * 0.09, size * 0.12, size * 1.1, 5),
    bodyMaterial
  );
  neck.position.set(0, size * 0.85, size * 0.75);
  neck.rotation.x = 0.35;
  grazer.add(neck);

  // ---------------- HEAD: small sphere at the top of the neck ----------------
  // Positioned where the tilted neck's top ends up (its center plus half
  // its length along the tilted direction).
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(size * 0.28, 6, 5),
    bodyMaterial
  );
  head.position.set(0, size * 1.45, size * 1.0);
  grazer.add(head);

  // Muzzle: a stubby cone pointing forward off the face. Cones point +y
  // by default; +90° around x aims the tip at +z.
  const muzzle = new THREE.Mesh(
    new THREE.ConeGeometry(size * 0.11, size * 0.28, 5),
    bodyMaterial
  );
  muzzle.position.set(0, size * 1.4, size * 1.28);
  muzzle.rotation.x = Math.PI / 2;
  grazer.add(muzzle);

  // ---------------- EYES: two round dots on the head ----------------
  const eyeGeometry = new THREE.SphereGeometry(size * 0.06, 6, 4);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeometry, darkMaterial);
    eye.position.set(side * size * 0.15, size * 1.53, size * 1.2);
    grazer.add(eye);
  }

  // ---------------- EARS: two tiny cones, tilted outward ----------------
  // The friendly creature has a smile, the predator has spikes — the
  // grazer's signature detail is a pair of alert little ears.
  const earGeometry = new THREE.ConeGeometry(size * 0.06, size * 0.18, 4);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeometry, darkMaterial);
    ear.position.set(side * size * 0.16, size * 1.7, size * 0.95);
    ear.rotation.z = -side * 0.5; // splay away from the head's centerline
    grazer.add(ear);
  }

  return grazer;
}
