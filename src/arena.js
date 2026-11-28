// Coordinates are in quarry world space. Bounds cover the playable arena.
export const teams = ["usa", "opposition"];
export const otherTeam = (team) => (team === "usa" ? "opposition" : "usa");
export const spawns = {
  defend: { x: 0, z: -18, yaw: Math.PI },
  attack: { x: 0, z: 8, yaw: 0 },
};
export const sites = [
  { id: "A", x: -6, z: -6 },
  { id: "B", x: 6, z: -13 },
];
export const useRadius = 2.1;
export const pickupRadius = 1.4;
export const plantMs = 3000,
  defuseMs = 5000;
export const winsToMatch = 4;
export const covers = [
  { x: -4.15, z: -6, w: 1.4, h: 1.45, d: 2.6 },
  { x: 4.15, z: -13, w: 1.4, h: 1.45, d: 2.6 },
  { x: -1.6, z: -1, w: 3.6, h: 1.85, d: 0.9 },
  { x: 2.2, z: -8.5, w: 3.2, h: 1.65, d: 1 },
];
export const distance2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const withinObjective = (p, target, radius) =>
  distance2D(p, target) <= radius && Math.abs((p.ground ?? 0) - (target.y ?? 0)) < 0.55;
export const activePhase = (phase) => phase === "live" || phase === "planted";
export const weaponSets = {
  usa: ["m4", "pistol", "knife"],
  opposition: ["akm", "makarov", "knife"],
};
