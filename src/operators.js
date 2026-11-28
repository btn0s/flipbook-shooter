import * as T from "three/webgpu";
import { cameraViewMatrix, uniform, uv, vec4 } from "three/tsl";
import art from "./operator-clips.json" with { type: "json" };

import { OperatorGait } from "./operator-gait.js";

const tau = Math.PI * 2;
const teamIds = ["usa", "opposition"];
const shadowGeometry = new T.CircleGeometry(1, 16);
const shadowMaterial = new T.MeshBasicMaterial({
  color: 0x302c24,
  opacity: 0.26,
  transparent: true,
  depthWrite: false,
});
async function spriteTexture(path) {
  const sheet = await new T.TextureLoader().loadAsync(path);
  sheet.colorSpace = T.SRGBColorSpace;
  sheet.generateMipmaps = false;
  sheet.minFilter = sheet.magFilter = T.LinearFilter;
  return sheet;
}

let library;
export function loadOperators() {
  library ??= Promise.all(teamIds.map(async team => {
    const path = "/operators/" + team;
    const [body, legs, run, animation] = await Promise.all([
      spriteTexture(path + ".webp"), spriteTexture(path + "-gaits.webp"), spriteTexture(path + "-run.webp"),
      fetch(path + "-gaits.json").then(r => {
        if (!r.ok) throw Error("Could not load " + team + " motion");
        return r.json();
      }),
    ]);
    return [team, {body, legs, run, animation}];
  })).then(Object.fromEntries);
  return library;
}

function choosePose(p, gait, kick, age) {
  const pistol = p.weapon === "pistol" || p.weapon === "makarov";
  if (!p.alive) return "ready";
  if (p.action === "throw") return "throw";
  if (p.useAt !== null) return "crouch";
  if (p.weapon === "knife") return "knife";
  if (p.action === "reload") {
    if (pistol) return age < 0.18 || age > 1.85 ? "pistol" : "pistolReload";
    return age < 0.15 || age > 2.32
      ? "ready"
      : age < 0.67 || age > 1.75
        ? "reload"
        : "mag";
  }
  if (p.aim) return pistol ? "pistolAds" : "rifleAds";
  if (pistol) return "pistol";
  if (p.crouch && !gait) return "crouch";
  if (p.pitch > 0.34) return "up";
  if (p.pitch < -0.34) return "low";
  if (kick > 0) return "level";
  return "ready";
}

export class Operator {
  constructor(scene, sheets, p, now = performance.now()) {
    this.root = new T.Group();
    scene.add(this.root);
    const {body, legs, run, animation} = sheets[p.team];
    this.animation = animation;
    this.map = body.clone();
    this.map.needsUpdate = true;
    this.map.repeat.set(1 / art.directions, 1 / art.poses.length);
    const material = new T.MeshLambertNodeMaterial({
      map: this.map,
      alphaTest: 0.45,
      side: T.FrontSide,
    });
    material.normalNode = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    this.legMap = legs.clone();
    this.legMap.needsUpdate = true;
    const legMaterial = material.clone();
    legMaterial.map = this.legMap;
    this.legs = new T.Mesh(new T.PlaneGeometry(1, 1), legMaterial);
    this.legs.visible = false;
    this.legs.receiveShadow = true;
    this.root.add(this.legs);
    this.runMap = run.clone();
    this.runMap.repeat.set(1 / art.directions, 1 / 12);
    this.runMap.needsUpdate = true;
    this.runMaterial = material.clone();
    this.runMaterial.map = this.runMap;
    this.bodyMaterial = material;
    this.flat = new T.PlaneGeometry(art.width, art.height);
    this.flat.translate(0, art.height / 2 - art.floor, 0);
    this.waist = uniform(0);
    material.maskNode = uv().y.greaterThanEqual(this.waist);
    const geometry = new T.PlaneGeometry(art.width, art.height, 14, 18);
    geometry.translate(0, art.height / 2 - art.floor, 0);
    const position = geometry.getAttribute("position");
    position.setUsage(T.DynamicDrawUsage);
    this.standing = geometry;
    this.bind = position.array.slice();
    this.sprite = new T.Mesh(geometry, material);
    this.sprite.receiveShadow = true;
    this.root.add(this.sprite);
    this.shadow = new T.Mesh(shadowGeometry, shadowMaterial);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.scale.set(0.36, 0.23, 1);
    scene.add(this.shadow);
    this.flash = new T.Mesh(
      new T.OctahedronGeometry(0.073),
      new T.MeshBasicMaterial({ color: 0xffd77d, toneMapped: false }),
    );
    this.flash.visible = false;
    scene.add(this.flash);
    this.target = new T.Vector3();
    this.replayGait = new OperatorGait();
    this.pivotTime = 0;
    this.pivotSide = 1;
    this.kick = 0;
    this.yaw = p.yaw;
    this.pitch = p.pitch;
    this.receive(p, now);
    this.root.position.copy(this.target);
  }

  receive(p, now = performance.now()) {
    // Older match recordings contain positions but predate replicated exposures.
    if (p.gait === undefined && this.data) {
      this.replayGait.advance(p, p.x - this.data.x, p.z - this.data.z, (now - this.received) / 1000);
    }
    // Eye height slides continuously during a crouch. Only the jump lifts the feet.
    const ground = p.ground ?? 0;
    const floor = Math.max(
      ground,
      p.y - (p.crouch ? Math.max(1.08, Math.min(1.68, p.y - ground)) : 1.68),
    );
    this.target.set(p.x, floor, p.z);
    this.data = p;
    this.received = now;
  }

  pivotFoot(x, z) {
    const p = this.data;
    this.pivotSide = Math.sign((x-p.x)*Math.cos(p.yaw)-(z-p.z)*Math.sin(p.yaw)) || 1;
    this.pivotTime = .24;
  }

  update(dt, now, camera) {
    const p = this.data,
      root = this.root;
    const blend = 1 - Math.exp(-18 * dt);
    root.position.lerp(this.target, blend);
    const delta = p.yaw - this.yaw;
    this.yaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * blend;
    this.pitch = T.MathUtils.lerp(this.pitch, p.pitch, blend);
    const view = Math.atan2(
      camera.position.x - root.position.x,
      camera.position.z - root.position.z,
    );
    // Keep photographs parallel to the image plane at the edges of a wide FOV.
    // The actor-to-eye bearing still selects the correct directional exposure.
    const basis = camera.matrixWorld.elements;
    root.rotation.y = Math.hypot(basis[8], basis[10]) > .01 ? Math.atan2(basis[8], basis[10]) : view;
    const bearing = this.yaw + Math.PI - view;
    const sector = tau / art.directions;
    const lastAngle = bearing - (this.facing ?? 0) * sector;
    if (this.facing === undefined || Math.abs(Math.atan2(Math.sin(lastAngle), Math.cos(lastAngle))) > sector * .57)
      this.facing = T.MathUtils.euclideanModulo(Math.round(bearing / sector), art.directions);
    const facing = this.facing;
    const clip = p.gait === undefined ? this.replayGait.clip : p.gait;
    const moving = p.alive && p.useAt == null && clip != null;
    const frame = p.gaitFrame ?? this.replayGait.frame;
    const age = Math.max(0, (now - p.actionAt) / 1000);
    this.kick = Math.max(0, this.kick - dt * 7);
    const pose = choosePose(p, moving ? clip : null, this.kick, age);
    const fullRun = moving && (clip === "sprint" || clip === "jog") && !p.aim &&
      (p.action === "idle" || p.action === "sprint");
    this.sprite.geometry = moving ? this.flat : this.standing;
    this.sprite.material = fullRun ? this.runMaterial : this.bodyMaterial;
    this.legs.visible = moving && !fullRun;
    let gaitX = 0, gaitY = 0;
    if (fullRun) {
      const kit = p.weapon === "knife" ? 2 : ["pistol","makarov"].includes(p.weapon) ? 1 : 0;
      const row = kit * 4 + Math.floor(frame / 2);
      this.runMap.offset.set(facing / art.directions, 1 - (row + 1) / 12);
    } else if (moving) {
      const {frames, starts, hips} = this.animation;
      const cell = frames[starts[clip] + frame * art.directions + facing];
      const [ax, ay, w, h, left, top] = cell;
      const sheet = this.legMap.image;
      this.legMap.repeat.set(w / sheet.width, h / sheet.height);
      this.legMap.offset.set(ax / sheet.width, 1 - (ay + h) / sheet.height);
      this.legs.scale.set(w / 100, h / 100, 1);
      this.legs.position.set((left + w / 2 - 108) / 100, (208 - top - h / 2) / 100, -0.003);
      const theta = facing * tau / art.directions, cs = Math.cos(theta), sn = Math.sin(theta);
      const [x, y, z] = hips[clip][frame];
      gaitX = x * cs + z * sn;
      gaitY = y - 0.90;
    }
    this.waist.value = moving ? 1 - 128 / 216 : 0;
    const fall = p.alive ? 0 : Math.min(1, age / 0.48);
    this.sprite.rotation.z = fall * 1.42;
    this.sprite.position.set(fall * 0.4, 0, 0);
    this.sprite.visible = p.alive || age < 1.4;
    this.shadow.visible = this.sprite.visible;
    const row = art.poses.indexOf(pose);
    this.map.offset.set(
      facing / art.directions,
      1 - (row + 1) / art.poses.length,
    );

    const side = Math.sin(bearing);
    const slash = ["slash", "quickSlash"].includes(p.action)
      ? Math.sin(tau * Math.min(1, age / 0.53))
      : 0;
    const tossing =
      p.action === "throw" ? Math.sin(Math.PI * Math.min(1, age / 0.85)) : 0;
    const lower =
      p.action === "draw"
        ? Math.max(0, 1 - age / 0.25)
        : p.action === "holster"
          ? Math.min(1, age / 0.25)
          : 0;
    const readyAngle = pose === "up" ? 0.6 : pose === "low" ? -0.6 : 0;
    const lean =
      (this.pitch - readyAngle) * 0.74 -
      lower * 0.36 +
      this.kick * 0.15 +
      slash * 0.64 -
      tossing * 0.28;
    this.pivotTime = Math.max(0, this.pivotTime - dt);
    const pivot = p.alive ? Math.sin(Math.PI * this.pivotTime / .24) * this.pivotSide : 0;
    if (moving) {
      // Every run exposure is a complete registered pose on a rigid quad.
      // Other actions carry a rigid torso above their directional foot contacts.
      if (!fullRun) {
        const tilt = T.MathUtils.clamp(side * lean, -.34, .34);
        this.sprite.rotation.z = tilt;
        this.sprite.position.set(gaitX + .9 * Math.sin(tilt), gaitY + .9 * (1 - Math.cos(tilt)), 0);
      }
    } else {
      const position = this.standing.getAttribute("position");
      for (let i = 0; i < position.count; i++) {
        const x = this.bind[i*3], y = this.bind[i*3+1];
        const upper = p.alive ? T.MathUtils.smoothstep(y, .76, 1.36) : 0;
        const legs = p.alive ? 1 - T.MathUtils.smoothstep(y, .16, .98) : 0;
        const tilt = side * lean * upper, cs = Math.cos(tilt), sn = Math.sin(tilt);
        const swing = legs * Math.tanh(x * 19) * pivot * .75;
        const px = x * cs - (y - 1.04) * sn + side * swing * .075;
        let py = 1.04 + x * sn + (y - 1.04) * cs + Math.max(0, swing) * .077 - upper * this.kick * .025;
        if (p.crouch && pose !== "crouch" && p.alive) py -= .42 * T.MathUtils.smoothstep(y, 0, 1.25);
        position.setXY(i, px, py);
      }
      position.needsUpdate = true;
    }
    this.shadow.position.set(root.position.x, (p.ground ?? 0) + 0.026, root.position.z);
    this.shadow.scale.x = p.alive ? 0.36 : 0.62;
    const flash = this.flash,
      dir = new T.Vector3(
        -Math.sin(p.yaw) * Math.cos(p.pitch),
        Math.sin(p.pitch),
        -Math.cos(p.yaw) * Math.cos(p.pitch),
      );
    flash.visible = this.kick > 0.62 && p.alive && p.weapon !== "knife";
    if (flash.visible) {
      flash.position
        .set(p.x, p.y - 0.17, p.z)
        .addScaledVector(
          dir,
          p.weapon === "pistol" || p.weapon === "makarov" ? 0.55 : 0.82,
        );
      flash.scale.set(0.65, 0.65, 1.8);
      flash.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), dir);
    }
  }

  dispose() {
    this.root.removeFromParent();
    this.shadow.removeFromParent();
    this.flash.removeFromParent();
    this.map.dispose();
    this.legMap.dispose();
    this.legs.geometry.dispose();
    this.legs.material.dispose();
    this.standing.dispose();
    this.flat.dispose();
    this.bodyMaterial.dispose();
    this.runMaterial.dispose();
    this.runMap.dispose();
    this.flash.geometry.dispose();
    this.flash.material.dispose();
  }
}
