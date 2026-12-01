import { activePhase, otherTeam, withinObjective } from "../src/arena.js";
import { blocksBody, walkFloor } from "../src/walk-surfaces.js";

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const nodeKey = (x, z, y) => x + "," + z + "," + Math.round(y * 10);

// Search a one-metre grid. Keep elevation in the key where routes cross.
function route(room, player, goal) {
  const [left, right, north, south] = room.map.bounds;
  const start = {x: Math.round(player.x), z: Math.round(player.z), y: player.ground};
  const queue = [start], visited = new Set([nodeKey(start.x,start.z,start.y)]);
  let best = start, nearest = Infinity;
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i];
    const d = distance(p,goal) + Math.abs(p.y - (goal.y ?? 0));
    if (d < nearest) { best = p; nearest = d; }
    if (d < 0.75) break;
    for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const x = p.x+dx, z = p.z+dz;
      if (x < left || x > right || z < north || z > south) continue;
      if (visited.has(nodeKey(x,z,p.y))) continue;
      const y = walkFloor(room.floors,p.x,p.z,p.y,x,z,
        (xx,zz,h) => blocksBody(room.obstacles,xx,zz,h,1.82,.32));
      if (y === undefined) continue;
      const key = nodeKey(x,z,y);
      if (visited.has(key)) continue;
      visited.add(key);
      queue.push({x,z,y,parent:p});
    }
  }
  const path = [];
  for (let p = best; p; p = p.parent) path.push(p);
  return path;
}

export class BotSquad {
  constructor(room, human, now) {
    this.human = human;
    this.members = Array.from({length:4}, () => ({
      player:room.join(otherTeam(human.team),now), sequence:0,
    }));
    this.last = now;
  }

  update(room, now) {
    const dt = Math.min(.1, (now-this.last)/1000);
    this.last = now;
    if (!activePhase(room.phase)) return;
    this.members.forEach((brain, i) => {
      const p = brain.player;
      if (!p.alive) return;
      const attack = p.team === room.attacking;
      const carrier = room.bomb.carrier === p.id;
      const site = room.map.sites[(room.round + (attack ? 0 : i)) % room.map.sites.length];
      let goal = site;
      if (room.phase === "planted") goal = room.bomb;
      else if (attack && !room.bomb.carrier) goal = room.bomb;
      const objective = room.phase === "planted" ? !attack : carrier;
      if (!objective && (goal !== room.bomb || room.phase === "planted")) {
        goal = {...goal, x:goal.x + (i%2 ? 2 : -2), z:goal.z + (i<2 ? 2 : -2)};
      }
      const use = objective && withinObjective(p,goal,1.65);
      const key = [room.round,goal.x,goal.z].join("/");
      if (brain.key !== key || brain.cover !== room.covers) {
        brain.path = route(room,p,goal);
        brain.key = key;
        brain.cover = room.covers;
        brain.spotted = null;
      }
      while (brain.path.length && distance(p,brain.path.at(-1)) < .09) brain.path.pop();
      const waypoint = brain.path.at(-1);
      const target = this.human;
      const sees = target.alive && room.canSee(p,target);
      if (!sees) brain.spotted = null;
      else brain.spotted ??= now;
      const focus = sees ? target : waypoint;
      const desired = focus ? Math.atan2(p.x-focus.x,p.z-focus.z) : p.yaw;
      const angle = Math.atan2(Math.sin(desired-p.yaw),Math.cos(desired-p.yaw));
      const yaw = p.yaw + Math.max(-4*dt,Math.min(4*dt,angle));
      const pitch = sees ? Math.atan2(target.y-.22-p.y,distance(p,target)) : 0;
      const step = waypoint && !use && (!sees || objective) ? Math.min(1,dt*(sees?2:5)/Math.max(.01,distance(p,waypoint))) : 0;
      const fire = sees && !use && Math.abs(angle)<.065 && now-brain.spotted>600+i*140 &&
        (now-brain.spotted)%950 < 560 && now-p.lastShot >= 175;
      const reload = !p.ammo[p.weapon];
      const pose = {x:p.x + (step ? (waypoint.x-p.x)*step : 0),
        z:p.z + (step ? (waypoint.z-p.z)*step : 0), y:p.ground+1.68,
        yaw,pitch,use,weapon:p.weapon,aim:sees && !use,grounded:true,
        action:reload?"reload":fire?"adsFire":sees?"ads":step?"sprint":"idle"};
      if (fire && !reload) room.attack(p,{...pose,range:100,sequence:++brain.sequence},now);
      else room.pose(p,pose,now);
    });
  }
}
