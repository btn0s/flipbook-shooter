import { shardCeiling, shardTouchesBody } from "./breakables.js";
export const stepHeight = 0.24;

// Solid stair treads obstruct from below. Suspended slabs can support someone
// above them while a different player stands on the street at the same X/Z.
export function floorAt(surfaces, x, z, feet = 0) {
  let floor = 0;
  for (const s of surfaces) {
    if (Math.abs(x-s.x) > s.w/2 || Math.abs(z-s.z) > s.d/2) continue;
    const top = (s.base || 0) + s.h;
    if (!s.base || top <= feet + stepHeight + 1e-6) floor = Math.max(floor, top);
  }
  return floor;
}

// Resolve each tread crossed between network poses, including the transition
// onto an upper landing. A suspended slab's underside and raised parapets are
// checked by the caller at the same height as the moving body.
export function walkFloor(surfaces, fromX, fromZ, feet, x, z, blocked) {
  const count = Math.max(1, Math.ceil(Math.hypot(x-fromX,z-fromZ)/.24));
  let floor = 0;
  for (let i=1; i<=count; i++) {
    const t = i/count, px = fromX+(x-fromX)*t, pz = fromZ+(z-fromZ)*t;
    floor = floorAt(surfaces,px,pz,feet);
    if (floor > feet + stepHeight + 1e-6) return undefined;
    feet = Math.max(floor,feet);
    if (blocked?.(px,pz,feet)) return undefined;
  }
  return floor;
}

export function canClimb(surfaces, fromX, fromZ, feet, x, z) {
  return walkFloor(surfaces,fromX,fromZ,feet,x,z) !== undefined;
}

export function ceilingAt(overheads,x,z,feet,radius) {
  let ceiling = Infinity;
  for (const c of overheads) {
    if(Math.abs(x-c.x) >= c.halfX+radius || Math.abs(z-c.z) >= c.halfZ+radius) continue;
    const underside=c.shard ? shardCeiling(c.shard,x,z,radius) : c.base;
    if(underside>feet)ceiling=Math.min(ceiling,underside);
  }
  return ceiling;
}

// Ground walls retain their original closed footprints. Only the solid bases
// cut down under the upstairs rooms can be crossed at deck height.
export function mapObstacles(covers) {
  return covers.filter(c => !c.walkable || c.base).map(c => ({
    x:c.x, z:c.z, halfX:c.w/2, halfZ:c.d/2, base:c.base || (c.kind === "gallery-base" || c.bit ? 0 : undefined),
    top:(c.base ?? 0)+c.h, slab:!!c.walkable, panel:c.panel, bit:c.bit, shard:c.bit ? c : undefined,
  }));
}

export function blocksBody(obstacles,x,z,feet,height,radius) {
  return obstacles.some(b =>
    Math.abs(x-b.x) < b.halfX+radius && Math.abs(z-b.z) < b.halfZ+radius &&
    (!b.shard || shardTouchesBody(b.shard,x,z,feet,height,radius)) &&
    (b.base === undefined || (feet+height > b.base+.001 &&
      feet+(b.slab ? stepHeight : 0) < b.top-.001)));
}
