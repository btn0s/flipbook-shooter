import * as T from "three/webgpu";
import {
  activePhase,
  defuseMs,
  withinObjective,
  plantMs,
  useRadius,
  winsToMatch,
} from "./arena.js";
import { Operator } from "./operators.js";

const teamName = (t) => (t === "usa" ? "USA" : "Terrorists");
export class MatchView {
  constructor(scene, library) {
    this.scene = scene;
    this.library = library;
    this.operators = new Map();
    this.grenades = new Map();
    this.grenadeGeo = new T.IcosahedronGeometry(0.095, 1);
    this.grenadeMat = new T.MeshStandardMaterial({
      color: 0x5c6050,
      roughness: 0.9,
    });
    this.device = new T.Group();
    const shell = new T.Mesh(
      new T.BoxGeometry(0.42, 0.22, 0.32),
      new T.MeshStandardMaterial({ color: 0x474d40 }),
    );
    const panel = new T.Mesh(
      new T.BoxGeometry(0.15, 0.012, 0.09),
      new T.MeshBasicMaterial({ color: 0xefb75d }),
    );
    shell.position.y = 0.12;
    panel.position.y = 0.236;
    this.device.add(shell, panel);
    scene.add(this.device);
    this.device.visible = false;
  }
  clear() {
    for (const o of this.operators.values()) o.dispose();
    this.operators.clear();
    for (const g of this.grenades.values()) g.removeFromParent();
    this.grenades.clear();
    this.device.visible = false;
  }
  receive(s, me) {
    const ids = new Set();
    for (const p of s.players) {
      if (p.id === me.id) continue;
      ids.add(p.id);
      let op = this.operators.get(p.id);
      if (!op) {
        op = new Operator(this.scene, this.library, p, s.now);
        this.operators.set(p.id, op);
      } else op.receive(p, s.now);
    }
    for (const [id, o] of this.operators)
      if (!ids.has(id)) {
        o.dispose();
        this.operators.delete(id);
      }
    for (const e of s.events) {
      const operator = this.operators.get(e.id);
      if (!operator) continue;
      if (e.kind === "shot") operator.kick = 1;
      if (e.kind === "sound" && e.voice === "pivot") operator.pivotFoot(e.x, e.z);
    }
    this.device.visible = Number.isFinite(s.bomb.x) && activePhase(s.phase);
    if (this.device.visible) this.device.position.set(s.bomb.x, s.bomb.y ?? 0, s.bomb.z);
    const flying = new Set();
    for (const g of s.grenades) {
      flying.add(g.id);
      let mesh = this.grenades.get(g.id);
      if (!mesh) {
        mesh = new T.Mesh(this.grenadeGeo, this.grenadeMat);
        this.scene.add(mesh);
        this.grenades.set(g.id, mesh);
      }
      mesh.position.set(g.x, g.y, g.z);
    }
    for (const [id, g] of this.grenades)
      if (!flying.has(id)) {
        g.removeFromParent();
        this.grenades.delete(id);
      }
  }
  firstHit(ray, scenery) {
    let nearest = scenery,
      limit = scenery?.distance ?? 100;
    for (const op of this.operators.values()) {
      if (!op.data.alive) continue;
      const pos = op.root.position,
        height = op.data.crouch ? 1.26 : 1.87;
      const box = new T.Box3(
        new T.Vector3(pos.x - 0.32, pos.y, pos.z - 0.32),
        new T.Vector3(pos.x + 0.32, pos.y + height, pos.z + 0.32),
      );
      const point = ray.intersectBox(box, new T.Vector3());
      if (!point) continue;
      const distance = point.distanceTo(ray.origin);
      if (distance < limit) {
        nearest = { distance, point, avatar: true };
        limit = distance;
      }
    }
    return nearest;
  }
  update(dt, now, camera) {
    for (const o of this.operators.values()) o.update(dt, now, camera);
  }
}

export function updateMatchHud(s, me, now, pad, sites) {
  const text = (id, value) => {
    const el = document.getElementById(id);
    if (el.textContent !== value) el.textContent = value;
  };
  const attack = me.team === s.attacking,
    live = activePhase(s.phase);
  text("score", `USA ${s.score.usa}  —  ${s.score.opposition} OPP`);
  const seconds = Math.max(0, Math.ceil((s.until - now) / 1000));
  text(
    "clock",
    s.until
      ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
      : "",
  );
  text(
    "round",
    s.phase === "waiting"
      ? "Warmup"
      : `Round ${s.round} · ${attack ? "Attack" : "Defend"}`,
  );
  document.getElementById("round-timer").hidden = !s.until;
  document.getElementById("round-timer").classList.toggle("urgent", live && seconds <= 10);
  document.getElementById("vitals").classList.toggle("urgent", me.hp <= 25);
  text("health", me.alive ? String(me.hp) : "0");
  let prompt = "";
  if (s.phase === "waiting") prompt = "Waiting for the other team";
  else if (s.phase === "ready")
    prompt = attack ? "Plant at A or B" : "Defend A and B";
  else if (s.phase === "result")
    prompt = `${teamName(s.winner)} ${s.score[s.winner] >= winsToMatch ? "win the match" : "win the round"} · ${s.reason}`;
  else if (!me.alive) prompt = "Eliminated · next round";
  else if (s.phase === "planted") prompt = `Bomb planted at ${s.bomb.site}`;
  else if (s.bomb.carrier === me.id)
    prompt = "Carrying the bomb";
  else if (attack)
    prompt = s.bomb.carrier ? "" : "Recover the bomb";
  else prompt = "";
  const b = Number.isFinite(s.bomb.x) ? s.bomb : null;
  const near = sites.find((site) => withinObjective(me, site, useRadius));
  const canPlant = s.phase === "live" && me.id === s.bomb.carrier && near;
  const canDefuse =
    s.phase === "planted" && !attack && b && withinObjective(me, b, useRadius);
  if (me.alive && (canPlant || canDefuse))
    prompt =
      me.useAt !== null
        ? canPlant
          ? "Planting…"
          : "Defusing…"
        : `Hold ${pad ? "LB / L1" : "E"} to ${canPlant ? "plant at " + near.id : "defuse"}`;
  const bar = document.getElementById("interaction");
  bar.hidden = !me.alive || !(canPlant || canDefuse) || me.useAt === null;
  if (!bar.hidden)
    bar.value = Math.min(1, (now - me.useAt) / (canPlant ? plantMs : defuseMs));
  text("objective", prompt);
}
