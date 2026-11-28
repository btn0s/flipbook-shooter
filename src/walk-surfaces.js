// Stair treads and landings are the same boxes used for rendering and shot collision.
export function floorAt(surfaces, x, z) {
  let floor = 0;
  for (const s of surfaces) {
    if (Math.abs(x - s.x) <= s.w / 2 && Math.abs(z - s.z) <= s.d / 2)
      floor = Math.max(floor, s.h);
  }
  return floor;
}

export const stepHeight = 0.24;

// A replicated movement can span several treads between snapshots.
export function canClimb(surfaces, fromX, fromZ, feet, x, z) {
  if (!surfaces.length) return true;
  const count = Math.max(1, Math.ceil(Math.hypot(x - fromX, z - fromZ) / 0.24));
  for (let i = 1; i <= count; i++) {
    const t = i / count;
    const floor = floorAt(surfaces, fromX + (x - fromX) * t, fromZ + (z - fromZ) * t);
    if (floor > feet + stepHeight) return false;
    feet = Math.max(feet, floor);
  }
  return true;
}
