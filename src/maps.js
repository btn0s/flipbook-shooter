// Meter-space layout shared by the renderer and the match simulation. A raised
// block stops shots while leaving the passage beneath it open for movement.
import { fracturePane } from "./breakables.js";
import { covers, sites, spawns } from "./arena.js";

const block = (kind, x, z, w, h, d, base = 0) => ({
  kind,
  x,
  z,
  w,
  h,
  d,
  base,
});
const site = (id, name, x, z, signX, signZ, angle) => ({
  id,
  name,
  x,
  z,
  signX,
  signZ,
  angle,
});
function map(id, name, halfX, halfZ, starts, sites, blocks, edge, edgeHeight) {
  return {
    id,
    name,
    sites,
    spawns: {
      defend: { x: starts[0], z: -halfZ + 3, yaw: Math.PI },
      attack: { x: starts[1], z: halfZ - 3, yaw: 0 },
    },
    bounds: [-halfX + 0.31, halfX - 0.31, -halfZ + 0.31, halfZ - 0.31],
    floors: blocks.filter(b => b.walkable),
    covers: [
      ...blocks,
      ...sites.filter(s => !s.wallMark).map((s) => block("signpost", s.signX, s.signZ, 0.14, 2.3, 0.14)),
      block(edge, 0, -halfZ - 0.4, halfX * 2 + 1.6, edgeHeight, 0.8),
      block(edge, 0, halfZ + 0.4, halfX * 2 + 1.6, edgeHeight, 0.8),
      block(edge, -halfX - 0.4, 0, 0.8, edgeHeight, halfZ * 2),
      block(edge, halfX + 0.4, 0, 0.8, edgeHeight, halfZ * 2),
    ],
  };
}
// Architectural footprints use wall-face coordinates so adjacent thresholds meet.
function plot(kind, west, north, east, south, height, base = 0) {
  return block(kind, (west + east) / 2, (north + south) / 2,
    east - west, height, south - north, base);
}

// Lay out the streets by their clear floor area. The complement becomes solid
// architecture so the outside of a bend cannot turn into a perimeter shortcut.
function streetWalls(rooms, halfX, halfZ) {
  const xs = [...new Set([-halfX, halfX, ...rooms.flatMap(r => [r[0], r[2]])])].sort((a,b) => a-b);
  const zs = [...new Set([-halfZ, halfZ, ...rooms.flatMap(r => [r[1], r[3]])])].sort((a,b) => a-b);
  const footprints = [];
  let previous = new Map();
  for (let row = 1; row < zs.length; row++) {
    const north = zs[row - 1], south = zs[row], z = (north + south) / 2;
    const current = new Map();
    let west = null;
    for (let col = 1; col <= xs.length; col++) {
      const x = (xs[col - 1] + xs[col]) / 2;
      const solid = col < xs.length && !rooms.some(([l,n,r,s]) => x > l && x < r && z > n && z < s);
      if (solid && west === null) west = xs[col - 1];
      if (solid || west === null) continue;
      const east = xs[col - 1], key = west + "," + east;
      const rect = previous.get(key) ?? [west, north, east, north];
      if (!previous.has(key)) footprints.push(rect);
      rect[3] = south;
      current.set(key, rect);
      west = null;
    }
    previous = current;
  }
  return footprints.map(([w,n,e,s]) => plot("house", w,n,e,s, 5.8));
}

const spiceHalfX = 40, spiceHalfZ = 44;
// Each group is one destination and its thresholds, in west/north/east/south
// order. Solid building footprints fill the land between these streets.
const spiceStreets = [
  // Three different departures from the square: a west gate, a recessed
  // central arcade and an east passage that turns into the loading yard.
  [-12,35,13,44], [-23,38,-12,43], [-24,29,-18,39],
  [-5,27,0,35], [8,25,13,35], [8,24,26,29],

  // The carriage court opens north into a smaller stair forecourt.
  // Its entry and exit sit on perpendicular faces of the court.
  [-36,19,-18,32], [-21,18,-15,23], [-21,9,-15,21],
  [-29,8,-17,13], [-35,0,-24,13],

  // A terrace, the lower east stair landing and the north drop alley.
  [-34,-11,-17,0], [-17,-10,-7,-4], [-37,-19,-27,-10],
  [-34,-23,-17,-17],

  // B approach: the south gate opens into a loading yard. A side door
  // at the far end leads into a transverse lobby along the hall frontage.
  [22,18,38,38], [17,18,25,23], [15,10,21,23],
  [15,8,28,14], [23,5,28,10],
  [18,-8,34,6], [20,-13,24,-8], [20,-18,34,-12],

  // From the entry to the carriage court, a covered cut-through lets
  // attackers change to mid before the A stairs. The loading yard commits to B.
  [-20,34,-14,38], [-17,25,-13,37], [-16,25,-8,29],

  // Mid has a single arrival court and a square with three distinct exits.
  // West goes to A's low landing, east enters B, north joins the return.
  [-10,19,5,28], [-8,13,-3,20], [-8,11,6,16], [1,7,6,12],
  [-6,-3,8,7], [-12,-6,-8,2], [-12,-1,-4,3],
  [8,3,15,7], [11,-7,16,7], [14,-7,19,-3],
  [-5,-13,0,-3],

  // The defender courtyard opens onto the rear street. Its west elbow
  // reaches the foot of A's east stair; the east elbow opens onto B's
  // receiving room. The recessed middle entrance is the third choice.
  [-9,-41,10,-26], [-22,-34,-9,-29], [-25,-34,-17,-19],
  [-21,-23,-10,-18], [-14,-19,-9,-9],
  [5,-26,10,-18], [5,-24,29,-20], [26,-24,32,-16],
  [-12,-21,-3,-16], [-7,-18,-3,-12], [-7,-15,3,-11], [2,-17,6,-12], [4,-20,10,-16],
];

const terraceY = 2;
const floor = (west, north, east, south, h) => ({
  ...plot("terrace", west, north, east, south, h), walkable: true,
});
// A single storey wraps around mid. The crosswalk is a slab with a usable
// underside; existing buildings beneath the gallery keep their ground floor.
const galleryHeight = 4;
const galleryBase = 3.68;
const galleryPlan = [
  [-22,17,-4,22], // carriage landing
  [-9,0,-4,17],   // mid stair and branch
  [-4,11,11,15],  // crosswalk above the arcade approach
  [7,15,11,21],   // turn toward the loading yard
  [11,17,26,21],
];

function galleryBuildings() {
  const walls = streetWalls(spiceStreets, spiceHalfX, spiceHalfZ);
  // Split only building footprints touched by an upstairs room.
  for (const [west,north,east,south] of galleryPlan) {
    for (let i = walls.length - 1; i >= 0; i--) {
      const wall = walls[i];
      if (wall.kind === "gallery-base") continue;
      const l = wall.x-wall.w/2, r = wall.x+wall.w/2;
      const n = wall.z-wall.d/2, s = wall.z+wall.d/2;
      const x0 = Math.max(l,west), x1 = Math.min(r,east);
      const z0 = Math.max(n,north), z1 = Math.min(s,south);
      if (x0 >= x1 || z0 >= z1) continue;
      const remainder = [[l,n,r,z0],[l,z1,r,s],[l,z0,x0,z1],[x1,z0,r,z1]]
        .filter(([a,b,c,d]) => a<c && b<d)
        .map(rect => plot("house",...rect,wall.h));
      walls.splice(i,1,...remainder,plot("gallery-base",x0,z0,x1,z1,galleryBase));
    }
  }
  return walls;
}

function galleryStair(west,north,south,climbEast) {
  return Array.from({length:20},(_,i) => ({
    ...floor(west+i*.5,north,west+(i+1)*.5,south,(climbEast ? i+1 : 20-i)*.2),
    kind:"gallery-stair",
  }));
}
const galleryWall = (w,n,e,s,h=2.85) => ({
  ...plot("gallery-wall",w,n,e,s,h,galleryHeight), surface:h < 1.5 ? "metal" : "stone",
});
const gallery = [
  ...galleryPlan.map(rect => ({
    ...plot("gallery",...rect,galleryHeight-galleryBase,galleryBase),walkable:true,
  })),
  ...galleryStair(-32,19,22,true),
  ...galleryStair(-4,0,3,false),
  ...galleryStair(26,18,21,false),
  // Carriage court overlook, with a short low parapet between tall returns.
  galleryWall(-22,17,-21.7,19), galleryWall(-22,17,-9,17.3),
  galleryWall(-22,21.7,-17,22,1.1), galleryWall(-17,21.7,-4,22),
  galleryWall(-4.4,14.3,-4,22), galleryWall(-9,0,-8.7,17),
  galleryWall(-9,0,-4,.3), galleryWall(-4.3,3,-4,11),
  galleryWall(-6.4,4.8,-4,5.25), // mid stairwell return
  // The two corners close the diagonal between the outer stairs. A low bay
  // above the arcade looks into its approach rather than down the whole street.
  galleryWall(-4,11,11,11.3), galleryWall(-4,14.7,-2,15),
  galleryWall(-2,14.7,2,15,1.1), galleryWall(2,14.7,7,15),
  galleryWall(7,15,7.3,21), galleryWall(10.7,11,11,17),
  galleryWall(11,17,26,17.3), galleryWall(25.7,17,26,18),
  galleryWall(7,20.7,20,21), galleryWall(20,20.7,26,21,1.1),
];
const spice = map(
  "spice-court", "Spice Court", spiceHalfX, spiceHalfZ, [1, -1],
  [
    { ...site("A", "Upper court", -25, -5, -33.93, -5.2, Math.PI / 2), y: terraceY, wallMark: true },
    { ...site("B", "Cross hall", 25, -1, 26.6, -7.94, 0), wallMark: true },
  ],
  [
    ...galleryBuildings(),
    ...gallery,
    // Half-width infill leaves a permanent walk-through at every threshold.
    { ...plot("panel",-12.09,38,-11.91,40.5,2.45), panel:"west-gate", material:"wood" },
    { ...plot("panel",-24.09,8,-23.91,10.4,2.45), panel:"stair-shutter", material:"wood" },
    ...fracturePane({ ...plot("panel",25.6,6,28,6.09,3.6), panel:"hall-glass", material:"glass" }),
    floor(-34,-11,-17,0,terraceY),
    ...Array.from({length:10}, (_, i) => floor(-31, i*.52, -25.6, (i+1)*.52, (10-i)*.2)),
    ...Array.from({length:10}, (_, i) => floor(-17+i*.51,-8.75,-17+(i+1)*.51,-5.25,(10-i)*.2)),
    plot("parapet",-34,-.5,-31,0,3.1),
    plot("parapet",-25.6,-.5,-17,0,3.1),
    plot("parapet",-31,-11,-25.8,-10.45,3.16),
    plot("house",-21.1,-4.8,-17,-1.2,5.6),
    // The partial roof makes the hall readable from the loading yard.
    // The lobby crosses the street axis before its wide door into B.
    plot("hall-roof",18,-8,34,-2,.3,4.8),
    plot("hall-roof",28,-2,34,6,.3,4.8),
    plot("hall-roof",23,5,28,8,.45,3.6),
    // The low arcade ceiling frames the first reveal of the open mid square.
    plot("arcade", 1,7,6,11,.65,3.3),
    plot("arcade", -17,28,-13,34,.5,3.3),
  ], "town-edge", 5.8,
);
spice.spawns.defend.z = -31;
spice.graybox = true;

const yard = map(
  "switchyard",
  "Switchyard",
  25,
  26,
  [-3, 3],
  [
    site("A", "Pump House", -17.2, -7.6, -18.4, -10.4, 0),
    site("B", "Track Three", 16.6, -5.5, 19.2, -6.8, 0),
  ],
  [
    block("coach", -10, 8, 3.65, 4.4, 16),
    block("coach", -10, -14.5, 3.65, 4.4, 13),
    block("coach", 11.2, -0.6, 3.65, 4.4, 14),
    block("shop", -0.8, 13.7, 7.4, 5.7, 5),
    block("cabin", 1, -8.8, 5.5, 5.4, 5),
    block("cabin", -19, -14.3, 6.2, 5.5, 7),
    block("oil", -19.7, 4, 4.1, 1.28, 3),
    block("oil", 18.8, -8.8, 3.6, 1.3, 3.8),
    block("shop", 21.9, 12, 6, 5.1, 8),
    block("oil", 0.9, 1.5, 3.4, 1.25, 2.2),
    block("cabin", 10.2, -16.7, 5.2, 4.8, 4.3),
  ],
  "yard-edge",
  3.15,
);

const quarry = {
  id: "quarry",
  name: "Slate Quarry",
  spawns,
  sites,
  covers,
  bounds: [-14.2, 14.2, -23.6, 14.6],
};
export const mapList = [spice, yard, quarry];
export function getMap(id) {
  return mapList.find((map) => map.id === id) ?? spice;
}
