// pages/index.js
//
// The opening page (http://localhost:3000/) is now a tiny menu that links
// to the two halves of the project:
//   /creatures — the turntable gallery where the species are designed
//   /world     — the low-poly terrain the creatures will inhabit
//
// No Three.js here — just plain React. Next.js's <Link> component swaps
// pages client-side without a full browser reload.

import Link from "next/link";

// Shared style for the two big navigation cards.
const cardStyle = {
  display: "block",
  padding: "1.5rem 2.5rem",
  borderRadius: "12px",
  textDecoration: "none",
  fontSize: "1.3rem",
  fontFamily: "system-ui, sans-serif",
  color: "#fff",
  textAlign: "center",
};

export default function Home() {
  return (
    <main
      style={{
        // Full-screen dark backdrop with everything centered.
        width: "100vw",
        height: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "1.5rem",
        background: "#111122",
        color: "#fff",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <h1 style={{ fontSize: "2.2rem", marginBottom: "0.5rem" }}>
        polysimulator
      </h1>

      <div style={{ display: "flex", gap: "1.5rem" }}>
        {/* Teal card — matches the friendly creature's color */}
        <Link href="/creatures" style={{ ...cardStyle, background: "#2e7d63" }}>
          🐣 Creatures
          <div style={{ fontSize: "0.85rem", opacity: 0.8, marginTop: 4 }}>
            inspect the species
          </div>
        </Link>

        {/* Green card — matches the terrain's color */}
        <Link href="/world" style={{ ...cardStyle, background: "#5a6b4d" }}>
          ⛰️ World
          <div style={{ fontSize: "0.85rem", opacity: 0.8, marginTop: 4 }}>
            explore the terrain
          </div>
        </Link>
      </div>
    </main>
  );
}
