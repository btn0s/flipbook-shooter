import { Gunfire } from "../src/source-fire.js";
import { EventEmitter } from "node:events";
import { floorAt, stepHeight, walkFloor, blocksBody, mapObstacles, ceilingAt } from "../src/walk-surfaces.js";
import { randomUUID } from "node:crypto";
import {
  activePhase,
  defuseMs,
  withinObjective,
  otherTeam,
  pickupRadius,
  plantMs,
  teams,
  useRadius,
  weaponSets,
  winsToMatch,
} from "../src/arena.js";
import { PerformerFoley } from "../src/foley.js";
import { getMap } from "../src/maps.js";
import { weapons } from "../src/weapons.js";

const actions = new Set([
  "idle",
  "ads",
  "raise",
  "lower",
  "fire",
  "adsFire",
  "draw",
  "holster",
  "stowed",
  "sprint",
  "reload",
  "slash",
  "quickSlash",
  "throw",
]);
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

function rayBox(origin, direction, bounds, limit) {
  let near = 0,
    far = limit;
  for (let i = 0; i < 3; i++) {
    const d = direction[i],
      o = origin[i],
      lo = bounds[i],
      hi = bounds[i + 3];
    if (Math.abs(d) < 0.00001) {
      if (o < lo || o > hi) return Infinity;
    } else {
      const a = (lo - o) / d,
        b = (hi - o) / d;
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
      if (near > far) return Infinity;
    }
  }
  return near;
}

export class Match extends EventEmitter {
  constructor(mapId) {
    super();
    this.map = getMap(mapId);
    this.floors = this.map.floors ?? [];
    this.brushHealth = {};
    this.woodScars = {};
    this.refreshCover();
    this.players = new Map();
    this.phase = "waiting";
    this.round = 0;
    this.score = { usa: 0, opposition: 0 };
    this.attacking = "opposition";
    this.until = 0;
    this.bomb = {};
    this.events = [];
    this.projectiles = [];
    this.lastTick = 0;
  }

  refreshCover() {
    this.covers = this.map.covers.filter(c =>
      !c.panel || this.brushHealth[c.panel] !== 0);
    this.coverBoxes = this.covers.map(({x,z,w,h,d,base=0}) =>
      [x-w/2, base, z-d/2, x+w/2, base+h, z+d/2]);
    this.obstacles = mapObstacles(this.covers);
    this.overheads = this.obstacles.filter(b => b.base > 0);
    this.panels = this.covers.filter(c => c.panel);
  }

  // Map logic can send the Break input by target name, even to an undamaged brush.
  breakBrush(id, activator = null, direction = [0, 0, 0]) {
    const brush = this.panels.find(c => c.panel === id);
    if (!brush) return;
    this.brushHealth[id] = 0;
    delete this.woodScars[id];
    this.refreshCover();
    const event = {
      kind: "OnBreak", panel: id, activator, round: this.round, direction,
      position: [brush.x, brush.base + brush.h / 2, brush.z],
    };
    this.events.push(event);
    this.emit("OnBreak", event);
  }

  damageBrush(brush, damage, position, direction, activator) {
    const id = brush.panel;
    const health = this.brushHealth[id] ?? brush.health;
    if (health <= 0 || damage <= 0) return;
    if (damage >= health) {
      this.breakBrush(id, activator, direction);
      return;
    }
    this.brushHealth[id] = health - damage;
    if (brush.material === "wood") (this.woodScars[id] ??= []).push(position);
    this.events.push({kind: "brushHit", panel: id, position, direction, round: this.round});
  }

  blastPanels(g) {
    const exposed = [];
    for (const panel of this.panels) {
      const x = clamp(g.x, panel.x-panel.w/2, panel.x+panel.w/2);
      const y = clamp(g.y, panel.base, panel.base+panel.h);
      const z = clamp(g.z, panel.z-panel.d/2, panel.z+panel.d/2);
      const d = Math.hypot(x-g.x,y-g.y,z-g.z);
      if (d >= 4.5) continue;
      const dir = d ? [(x-g.x)/d,(y-g.y)/d,(z-g.z)/d] : [0,0,0];
      if (this.coverBoxes.some((box,i) => this.covers[i].panel !== panel.panel &&
        rayBox([g.x,g.y,g.z],dir,box,d) < d)) continue;
      exposed.push([panel, Math.ceil(145 * (1 - d / 4.5)), [x,y,z], dir]);
    }
    for (const [panel, damage, position, dir] of exposed)
      this.damageBrush(panel, damage, position, dir, g.owner ?? null);
  }

  spawn(p, now) {
    const spawn = this.map.spawns[p.team === this.attacking ? "attack" : "defend"];
    const peers = [...this.players.values()].filter((q) => q.team === p.team);
    const lane = peers.indexOf(p);
    Object.assign(p, {
      x: spawn.x + [0, -2, 2, -4, 4, -6, 6, -8][lane % 8],
      y: 1.68,
      ground: 0,
      z: spawn.z + Math.floor(lane / 8),
      yaw: spawn.yaw,
      pitch: 0,
      weapon: weaponSets[p.team][0],
      action: "idle",
      actionAt: now,
      crouch: false,
      aim: false,
      hp: 100,
      alive: true,
      use: false,
      useAt: null,
      lastPose: now,
      budget: 0.6,
      lastShot: -Infinity,
      gunClock: -Infinity,
      gunOffset: 0,
      gunfire: new Gunfire(parseInt(p.id.slice(0, 2), 16) + this.round),
      grenades: 1,
      reload: null,
    });
    p.foley = new PerformerFoley(this.map.id, p, now);
    p.ammo = Object.fromEntries(
      weaponSets[p.team]
        .filter((w) => weapons[w].magazine)
        .map((w) => [w, weapons[w].magazine.capacity]),
    );
  }

  join(team, now) {
    if (!teams.includes(team) || this.players.size >= 16) return null;
    const p = { id: randomUUID(), team };
    this.players.set(p.id, p);
    this.spawn(p, now);
    if (this.phase !== "waiting" && this.phase !== "ready") {
      p.alive = false;
      p.hp = 0;
    }
    this.tick(now);
    return p;
  }

  leave(p, now) {
    this.drop(p);
    this.players.delete(p.id);
    this.tick(now);
  }

  drop(p) {
    if (this.bomb.carrier === p.id) this.bomb = { x: p.x, y: p.ground, z: p.z };
    p.useAt = null;
  }

  start(now) {
    this.round++;
    this.brushHealth = {};
    this.woodScars = {};
    this.refreshCover();
    this.attacking = this.round % 2 ? "opposition" : "usa";
    this.phase = "ready";
    this.until = now + 3000;
    this.reason = "";
    this.projectiles.length = 0;
    for (const p of this.players.values()) this.spawn(p, now);
    this.bomb = {
      carrier: [...this.players.values()].find((p) => p.team === this.attacking)
        .id,
    };
  }

  finish(team, reason, now) {
    this.score[team]++;
    this.phase = "result";
    this.winner = team;
    this.reason = reason;
    this.until = now + (this.score[team] >= winsToMatch ? 8500 : 4500);
    for (const p of this.players.values()) {
      p.useAt = null;
      p.use = false;
    }
    this.projectiles.length = 0;
  }

  pose(p, m, now) {
    if (!p.alive || ![m.x, m.y, m.z, m.yaw, m.pitch].every(Number.isFinite))
      return;
    p.yaw = m.yaw % (2 * Math.PI);
    p.pitch = clamp(m.pitch, -1.42, 1.42);
    if (!activePhase(this.phase) && this.phase !== "waiting") return;
    const dt = clamp((now - p.lastPose) / 1000, 0, 0.5);
    p.budget = Math.min(2, p.budget + dt * 7.4);
    const [left, right, near, far] = this.map.bounds;
    const x = clamp(m.x, left, right), z = clamp(m.z, near, far);
    const delta = Math.hypot(x - p.x, z - p.z);
    const t = delta ? Math.min(1, p.budget / delta) : 1;
    const nx = p.x + (x - p.x) * t,
      nz = p.z + (z - p.z) * t;
    const feet = Math.max(p.ground,p.y-(p.crouch ? 1.08 : 1.68));
    const bodyHeight = (m.crouch ? 1.08 : 1.68)+.14;
    const nextGround = walkFloor(this.floors,p.x,p.z,feet,nx,nz,
      (x,z,y) => blocksBody(this.obstacles,x,z,y,bodyHeight,.25));
    if (nextGround !== undefined) {
      p.x = nx;
      p.z = nz;
      p.budget -= delta*t;
      p.ground = nextGround;
    }
    // A drop starts at the previous feet height. Never grant an upward floor
    // switch based on the eye position reported by the client.
    const ceiling = ceilingAt(this.overheads,p.x,p.z,Math.max(feet,p.ground),.25);
    p.y = clamp(m.y,p.ground+1.02,Math.min(ceiling-.14,Math.max(p.ground+2.8,feet+bodyHeight-.14)));
    p.crouch = !!m.crouch;
    p.aim = !!m.aim;
    if (weaponSets[p.team].includes(m.weapon) && actions.has(m.action)) {
      if (p.weapon !== m.weapon || p.action !== m.action) {
        this.completeReload(p, now);
        p.reload = null;
        p.actionAt = now;
        if (m.action === "reload" && weapons[m.weapon].magazine)
          p.reload = {
            w: m.weapon,
            end: now + weapons[m.weapon].magazine.reloadMs - 60,
          };
      }
      p.weapon = m.weapon;
      p.action = m.action;
    }
    const grounded = m.grounded !== false && p.y <= p.ground + 1.71;
    p.gunfire.ground(grounded, now);
    p.foley.update({
      ...p, grounded,
      reloadFrame: m.reloadFrame,
    }, now, event => this.events.push(event));
    p.use = !!m.use;
    p.lastPose = now;
    if (
      !p.use ||
      (p.useAt !== null && Math.hypot(p.x - p.useX, p.z - p.useZ) > 0.35)
    )
      p.useAt = null;
  }

  completeReload(p, now) {
    if (p.reload && now >= p.reload.end) {
      p.ammo[p.reload.w] = weapons[p.reload.w].magazine.capacity;
      p.reload = null;
    }
  }

  hurt(p, damage, now, shooter) {
    p.hp = Math.max(0, p.hp - damage);
    if (!p.hp) {
      p.alive = false;
      p.action = "down";
      p.actionAt = now;
      this.drop(p);
    }
    this.events.push({ kind: "hit", id: shooter, target: p.id });
  }

  canSee(observer, target) {
    const origin = [observer.x, observer.y, observer.z];
    const delta = [target.x-observer.x, target.y-.22-observer.y, target.z-observer.z];
    const length = Math.hypot(...delta);
    if (!length) return true;
    const dir = delta.map(v => v/length);
    return !this.coverBoxes.some(box => rayBox(origin,dir,box,length) < length);
  }

  attack(p, m, now) {
    if (
      (!activePhase(this.phase) && this.phase !== "waiting") ||
      !p.alive ||
      p.use ||
      !Number.isFinite(m.range)
    )
      return;
    this.pose(p, m, now);
    const w = weapons[p.weapon],
      melee = p.weapon === "knife";
    if (
      !["fire", "adsFire", "slash", "quickSlash"].includes(p.action) ||
      melee !== ["slash", "quickSlash"].includes(p.action)
    )
      return;
    const interval = melee ? 420 : 60000 / w.firing.roundsPerMinute;
    // Anchor the gun's simulation clock once per burst. Re-estimating it from
    // every packet turns network jitter into missing rounds at full auto.
    let commandAt = now;
    const timed = !melee && Number.isFinite(m.shotClock);
    if (timed) {
      if (m.shotClock <= p.gunClock) return;
      if (!Number.isFinite(p.gunClock) || now - p.lastShot > 500) {
        const age = Number.isFinite(m.frameAge) ? clamp(m.frameAge, 0, 200) : 0;
        p.gunOffset = now - age - m.shotClock;
      }
      commandAt = clamp(m.shotClock + p.gunOffset, now - 220, now + 100);
    }
    const due = p.lastShot + interval;
    if (commandAt < due - 15 || (!melee && !p.ammo[p.weapon])) return;
    if (timed) p.gunClock = m.shotClock;
    p.lastShot = Math.max(commandAt, due);
    const origin = [p.x, p.y, p.z];
    let dir;
    if (melee) {
      const c = Math.cos(p.pitch);
      dir = [-Math.sin(p.yaw) * c, Math.sin(p.pitch), -Math.cos(p.yaw) * c];
    } else {
      p.ammo[p.weapon]--;
      dir = p.gunfire.shoot(w.ballistics, p.lastShot,
        {speed: p.foley.gait.speed, crouch: p.crouch}, p.yaw, p.pitch);
    }
    let reach = clamp(m.range, 0, melee ? 2 : 100);
    let cover, contactBox;
    const groundDistance = dir[1]<0 ? -origin[1]/dir[1] : Infinity;
    const groundHit = this.map.graybox && groundDistance <= reach;
    if (groundHit) reach = groundDistance;
    for (let i = 0; i < this.coverBoxes.length; i++) {
      const hit = rayBox(origin, dir, this.coverBoxes[i], reach);
      if (hit <= reach) {
        reach = hit;
        cover = this.covers[i];
        contactBox = this.coverBoxes[i];
      }
    }
    let victim;
    for (const q of this.players.values()) {
      if (!q.alive || q === p) continue;
      const bottom = Math.max(0, q.y - (q.crouch ? 1.08 : 1.68));
      const hit = rayBox(
        origin,
        dir,
        [q.x - 0.32, bottom, q.z - 0.32, q.x + 0.32, q.y + 0.19, q.z + 0.32],
        reach,
      );
      if (hit < reach) {
        reach = hit;
        victim = q;
      }
    }
    let impact;
    if (this.map.graybox && !victim && !cover?.panel && (cover || groundHit)) {
      const position = origin.map((v,i)=>v+dir[i]*reach);
      const normal = [0,1,0];
      if (contactBox) {
        let nearest=Infinity;
        for (let axis=0;axis<3;axis++) {
          const side=dir[axis]>0 ? -1 : 1;
          const delta=Math.abs(position[axis]-contactBox[axis+(side>0 ? 3 : 0)]);
          if (delta>=nearest)continue;
          nearest=delta;normal.fill(0);normal[axis]=side;
        }
      }
      impact={position,normal,surface:cover?.surface ?? "stone"};
    }
    this.events.push({
      kind: melee ? "slash" : "shot", impact,
      sequence: Number.isInteger(m.sequence) ? m.sequence & 65535 : 0,
      weapon: p.weapon,
      id: p.id,
      start: origin.map((v, i) => v + dir[i] * 0.65 - (i === 1 ? 0.12 : 0)),
      end: origin.map((v, i) => v + dir[i] * reach),
    });
    const damage = melee ? 100 : w.firing.triggerMode === "auto" ? 35 : 42;
    if (!victim && cover?.panel)
      this.damageBrush(cover, damage, origin.map((v,i) => v + dir[i]*reach), dir, p.id);
    if (this.phase === "waiting") return;
    if (victim && victim.team !== p.team)
      this.hurt(
        victim,
        damage,
        now,
        p.id,
      );
    this.tick(now);
  }

  throw(p, now) {
    if (!p.alive || !activePhase(this.phase) || !p.grenades || p.use) return;
    p.grenades--;
    const c = Math.cos(p.pitch);
    this.projectiles.push({
      id: randomUUID(),
      owner: p.id,
      team: p.team,
      x: p.x,
      y: p.y,
      z: p.z,
      vx: -Math.sin(p.yaw) * c * 13,
      vy: Math.sin(p.pitch) * 13 + 3.2,
      vz: -Math.cos(p.yaw) * c * 13,
      end: now + 1650,
    });
  }

  advanceGrenades(dt, now) {
    for (const g of [...this.projectiles]) {
      g.vy -= 14 * dt;
      const dx = g.vx * dt,
        dy = g.vy * dt,
        dz = g.vz * dt,
        len = Math.hypot(dx, dy, dz);
      const origin = [g.x,g.y,g.z];
      const direction = len ? [dx/len,dy/len,dz/len] : [0,0,0];
      let contact = Infinity, hitBox;
      for (const box of this.coverBoxes) {
        const t = len ? rayBox(origin,direction,box,len) : Infinity;
        if (t < contact) { contact = t; hitBox = box; }
      }
      const travel = hitBox ? Math.max(0,contact-.002) : len;
      g.x += direction[0]*travel;
      g.y += direction[1]*travel;
      g.z += direction[2]*travel;
      if (hitBox) {
        const impactY = origin[1]+direction[1]*contact;
        if ((dy>0 && Math.abs(impactY-hitBox[1])<.002) ||
            (dy<0 && Math.abs(impactY-hitBox[4])<.002)) g.vy *= -.28;
        else { g.vx *= -.28; g.vz *= -.28; }
      }
      const ground = floorAt(this.floors,g.x,g.z,origin[1]-.1-stepHeight) + .1;
      g.y = Math.max(ground,g.y);
      if (g.y === ground && g.vy < 0) {
        g.vy *= -0.28;
        g.vx *= 0.7;
        g.vz *= 0.7;
      }
      if (now < g.end) continue;
      this.projectiles.splice(this.projectiles.indexOf(g), 1);
      this.events.push({ kind: "burst", x: g.x, y: g.y, z: g.z });
      for (const p of this.players.values()) {
        if (!p.alive || p.team === g.team) continue;
        const d = Math.hypot(p.x - g.x, p.y - 0.6 - g.y, p.z - g.z);
        if (
          d < 4.5 &&
          !this.coverBoxes.some(
            box =>
              rayBox(
                [g.x, g.y, g.z],
                [(p.x - g.x) / d, (p.y - 0.6 - g.y) / d, (p.z - g.z) / d],
                box,
                d,
              ) < d,
          )
        )
          this.hurt(p, Math.ceil(145 * (1 - d / 4.5)), now, g.owner);
      }
      this.blastPanels(g);
    }
  }

  objectiveSound(sample, x, z, level = 1) {
    this.events.push({kind:"sound", sample, voice:"objective", x, y:floorAt(this.floors, x, z) + 0.24, z, level});
  }

  tick(now) {
    const list = [...this.players.values()],
      both = teams.every((t) => list.some((p) => p.team === t));
    const dt = Math.min(0.1, Math.max(0, (now - this.lastTick) / 1000));
    this.lastTick = now;
    if (this.phase === "result" && now >= this.until) {
      if (this.score[this.winner] >= winsToMatch || !both) {
        this.score = { usa: 0, opposition: 0 };
        this.round = 0;
      }
      this.phase = "waiting";
      this.until = 0;
      this.bomb = {};
      if (!both) for (const p of list) this.spawn(p, now);
    }
    if (this.phase === "waiting") {
      if (both) this.start(now);
      return;
    }
    if (this.phase === "ready") {
      if (!both) {
        this.phase = "waiting";
        this.until = 0;
        this.round--;
        this.bomb = {};
        return;
      }
      if (now >= this.until) {
        this.phase = "live";
        this.until = now + 95000;
      }
    }
    if (!activePhase(this.phase)) return;
    this.advanceGrenades(dt, now);
    const defense = otherTeam(this.attacking);
    if (!list.some((p) => p.alive && p.team === defense))
      return this.finish(this.attacking, "Defenders eliminated", now);
    if (
      this.phase === "live" &&
      !list.some((p) => p.alive && p.team === this.attacking)
    )
      return this.finish(defense, "Attackers eliminated", now);
    if (this.phase === "planted" && now >= this.nextBeep && now < this.until) {
      this.objectiveSound("beep", this.bomb.x, this.bomb.z);
      this.nextBeep = now + Math.min(1050, 180 + (this.until-now)*.029);
    }
    if (now >= this.until) {
      if (this.phase === "planted") {
        const blast = {kind:"burst", sample:"device-blast", x:this.bomb.x,y:(this.bomb.y ?? 0) + .3,z:this.bomb.z};
        this.events.push(blast);
        this.blastPanels(blast);
      }
      return this.finish(
        this.phase === "planted" ? this.attacking : defense,
        this.phase === "planted" ? "Bomb detonated" : "Time expired",
        now,
      );
    }
    for (const p of list) {
      this.completeReload(p, now);
      if (!p.alive) continue;
      const attack = p.team === this.attacking;
      if (
        this.phase === "live" &&
        attack &&
        !this.bomb.carrier &&
        withinObjective(p, this.bomb, pickupRadius)
      )
        this.bomb = { carrier: p.id };
      const site = this.map.sites.find((s) => withinObjective(p, s, useRadius));
      const planting =
        this.phase === "live" && this.bomb.carrier === p.id && site;
      const defusing =
        this.phase === "planted" &&
        !attack &&
        withinObjective(p, this.bomb, useRadius);
      if (!p.use || now - p.lastPose > 550 || (!planting && !defusing)) {
        p.useAt = null;
        continue;
      }
      if (p.useAt === null) {
        if (planting) this.objectiveSound("plant", p.x, p.z, .72);
        else this.objectiveSound("defuse", this.bomb.x, this.bomb.z, .72);
        p.useAt = now;
        p.useX = p.x;
        p.useZ = p.z;
      }
      if (now - p.useAt < (planting ? plantMs : defuseMs)) continue;
      p.useAt = null;
      if (defusing) {
        this.objectiveSound("disarmed", this.bomb.x, this.bomb.z);
        return this.finish(defense, "Bomb defused", now);
      }
      this.phase = "planted";
      this.nextBeep = now;
      this.until = now + 35000;
      this.bomb = { x: p.x, y: p.ground, z: p.z, site: site.id };
    }
  }

  snapshot(now) {
    const players = [...this.players.values()].map(
      ({
        id,
        team,
        x,
        y,
        z,
        yaw,
        pitch,
        weapon,
        action,
        actionAt,
        aim,
        crouch,
        ground,
        foley,
        alive,
        hp,
        useAt,
        grenades,
      }) => ({
        id,
        team,
        x,
        y,
        z,
        yaw,
        pitch,
        weapon,
        action,
        actionAt,
        aim,
        crouch,
        ground,
        gait: foley.gait.clip,
        gaitFrame: foley.gait.frame,
        alive,
        hp,
        useAt,
        grenades,
      }),
    );
    return {
      map: this.map.id,
      brushHealth: { ...this.brushHealth },
      woodScars: Object.fromEntries(Object.entries(this.woodScars).map(([id,marks])=>[id,[...marks]])),
      phase: this.phase,
      round: this.round,
      attacking: this.attacking,
      until: this.until,
      score: this.score,
      winner: this.winner,
      reason: this.reason,
      bomb: this.bomb,
      players,
      now,
      grenades: this.projectiles.map(({ id, x, y, z }) => ({ id, x, y, z })),
      events: this.events.splice(0),
    };
  }
}
