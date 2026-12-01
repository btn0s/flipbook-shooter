import * as T from "three/webgpu";
import { activePhase } from "./arena.js";
import { PerformerFoley } from "./foley.js";
import { Soundscape } from "./soundscape.js";
import { Multiplayer } from "./multiplayer.js";
import { loadOperators } from "./operators.js";
import { addSites } from "./sites.js";
import { MatchView, updateMatchHud } from "./match-view.js";
import { HudRadar } from "./hud-radar.js";
import { getMap, mapList } from "./maps.js";
import { resizeWorld } from "./world-image.js";
import { buildMap } from "./map-scene.js";
import { buildRange } from "./range.js";
import { GamepadInput } from "./gamepad.js";
import { PlateRack } from "./plate-rack.js";
import { Player } from "./player.js";
import { GrenadeThrow, RangeGrenades } from "./grenades.js";
import { ShotEffects } from "./shot-effects.js";
import { setRetroTeam } from "./retro.js";
import { setSightLens, WeaponFilm } from "./film.js";

import { ViewmodelMotion } from "./viewmodel-motion.js";
import { teamWeapons, weapons } from "./weapons.js";
import { KnifeGraph } from "./knife-graph.js";
import { WeaponGraph } from "./weapon-graph.js";

const el = (id) => document.getElementById(id);
const button = el("start");
const bindings = el("bindings");
el("controls").onclick = () => bindings.showModal();

const online = !new URLSearchParams(location.search).has("practice");
const arena = getMap(new URLSearchParams(location.search).get("map"));
const picker = el("map-picker");
el("map-heading").textContent = online ? arena.name : "Open Range";
el("map-control").hidden = !online;
for (const {name, id} of mapList) picker.add(new Option(name, id, false, arena.id === id));
picker.onchange = () => {
  const url = new URL(location.href);
  url.searchParams.set("map", picker.value);
  location.assign(url);
};
el("mode-link").textContent = online ? "Practice range" : "Search and Destroy";
el("mode-link").href = online ? "?practice" : location.pathname;
el("mode-title").textContent = online ? "Search and Destroy" : "Practice range";
const solo = online && new URLSearchParams(location.search).get("room") === "solo-four";
const soloLink = new URL(location.pathname, location.href);
soloLink.searchParams.set("map", arena.id);
if (solo) {
  el("mode-title").textContent = "Search and Destroy · 1 vs 4 bots";
  el("solo-link").textContent = "Multiplayer lobby";
} else {
  soloLink.searchParams.set("room", "solo-four");
}
el("solo-link").href = soloLink.href;
el("invite").hidden = !online || solo;
el("invite").onclick = async () => {
  try { await navigator.clipboard.writeText(location.href); el("invite").textContent = "Link copied"; }
  catch { el("note").textContent = location.href; }
};

async function boot() {
  const renderer = new T.WebGPURenderer({ antialias: true });
  renderer.shadowMap.enabled = true;
  await renderer.init();
  el("world").append(renderer.domElement);
  const blockout = online && arena.graybox === true;
  const scene = new T.Scene(),
    range = online && arena.id !== "quarry" ? await buildMap(scene, arena, blockout) : await buildRange(scene, online);
  if (online && arena.id === "quarry") addSites(scene, range, range.patina);
  const camera = new T.PerspectiveCamera(72, 1, 0.05, 100);
  scene.add(camera);
  const player = new Player(camera, range.obstacles, range.footprints, online ? arena.floors : []);
  if (online) {
    const spawn = arena.spawns.attack;
    camera.position.set(spawn.x, 1.68, spawn.z);
    player.yaw = spawn.yaw;
    player.applyView();
  }
  const motion = new ViewmodelMotion(player);
  const ray = new T.Raycaster(),
    center = new T.Vector2();
  const audio = new AudioContext();
  const audioMap = online ? arena : getMap("quarry");
  const acousticCover = audioMap.id === "quarry" ? [
    ...range.obstacles.filter(b=>Number.isFinite(b.top)).map(b=>({x:b.x,z:b.z,w:2*b.halfX,h:b.top,d:2*b.halfZ})),
    ...range.footprints.map(b=>({x:(b.minX+b.maxX)/2,z:(b.minZ+b.maxZ)/2,w:b.maxX-b.minX,h:b.top,d:b.maxZ-b.minZ})),
  ] : arena.covers;
  const practiceFoley = new PerformerFoley(audioMap.id, {...camera.position,yaw:player.yaw}, performance.now());
  const [slots, soundscape, operators] = await Promise.all([
    Promise.all(Object.entries(weapons).map(async ([id, weapon]) => ({
      id,
      film: await WeaponFilm.load(camera, weapon),
      graph: weapon.kind === "melee" ? new KnifeGraph(weapon, swish, knifeContact) : new WeaponGraph(weapon, fire),
    }))),
    Soundscape.load(audio,audioMap.id,acousticCover),
    online ? loadOperators() : null,
  ]);

  const shootable = [...range.targets, ...range.walls];
  const rack = new PlateRack(range.targets);
  const [effects, throwing] = await Promise.all([ShotEffects.load(scene), GrenadeThrow.load(camera)]);
  const films = [...slots.map(slot => slot.film), throwing.film];
  const styleSelect = el("viewmodel-style");
  let retro = false;
  function applyStyle() {
    retro = styleSelect.value === "gritty-pixels";
    for (const film of films) film.setRetro(retro);
    resize();
    try { localStorage.setItem("field-tape.viewmodel-style", styleSelect.value); } catch {}
  }
  try {
    const saved = localStorage.getItem("field-tape.viewmodel-style");
    if ([...styleSelect.options].some(option => option.value === saved)) styleSelect.value = saved;
  } catch {}
  styleSelect.addEventListener("change", applyStyle);
  styleSelect.disabled = false;
  const grenades = new RangeGrenades(scene, shootable, position => {
    effects.burst(position);
    soundscape.play({sample:"blast",voice:"blast",...position});
    for (const plate of range.targets) {
      if (plate.position.distanceTo(position) < 4.5 && rack.knockDown(plate)) hitTime = 0.14;
    }
  });
  const byId = new Map(slots.map(slot => [slot.id, slot]));
  const teamPicker = el("team-picker");
  const knife = byId.get("knife");
  let quickPending = false;
  let lastGun;
  let team = null;
  let loadout = [];
  let selected = byId.get("m4");
  let { graph, film } = selected;
  film.plate.visible = true;
  let waitForFireRelease = false;
  function chooseTeam(id) {
    if (active || team === id) return;
    team = id;
    setRetroTeam(id);
    throwing.reset();
    quickPending = false;
    teamPicker.querySelector(`input[value="${id}"]`).checked = true;
    film.plate.visible = false;
    film.setFlash(0);
    loadout = teamWeapons[id].map(key => byId.get(key));
    selected = lastGun = loadout[0];
    ({ film, graph } = selected);
    graph.releaseInput();
    graph.stowRequested = false;
    graph.enter("idle");
    button.disabled = false;
    el("note").textContent = "";
    showWeapon();
    hud();
  }
  teamPicker.addEventListener("change", e => chooseTeam(e.target.value));
  function equip(slot) {
    if (quickPending || graph.state === "quickSlash" || throwing.phase !== "ready" || !slot || slot === selected) return;
    selected = slot;
    if (slot !== knife) lastGun = slot;
    graph.releaseInput();
    graph.stowRequested = graph !== slot.graph;
    waitForFireRelease = mouseFire || pad.held("fire");
  }
  function quickKnife() {
    if (quickPending || throwing.phase !== "ready" || graph.switching) return;
    if (selected === knife) {
      if (graph.state === "idle") graph.enter("slash");
      return;
    }
    quickPending = true;
    graph.releaseInput();
    graph.stowRequested = true;
  }
  // All slots share paused game time, so a holstered weapon also cools down.
  let weaponTimeMs = 0;
  function advanceWeapon(dtMs) {
    const startMs = weaponTimeMs;
    weaponTimeMs += dtMs;
    let remaining = graph.advance(dtMs, startMs);
    if (graph.state !== "stowed") return;
    film.plate.visible = false;
    film.setFlash(0);
    if (quickPending) {
      quickPending = false;
      ({ graph, film } = knife);
      graph.stowRequested = false;
      graph.releaseInput();
      graph.enter("quickSlash");
      remaining = graph.advance(remaining);
      if (graph.state !== "stowed") return;
    }
    if (throwing.phase !== "ready") {
      remaining = throwing.advance(remaining, () => online ? net.send("grenade") : grenades.launch(camera));
      if (throwing.phase === "throwing") return;
    }
    ({ graph, film } = selected);
    graph.stowRequested = false;
    graph.releaseInput();
    graph.enter("draw");
    graph.advance(remaining, weaponTimeMs - remaining);
  }
  const pad = new GamepadInput();
  let mouseFire = false, mouseAim = false;
  let gamepadsAvailable = typeof navigator.getGamepads === "function";
  const mouseCaptured = () => document.pointerLockElement === renderer.domElement;
  let active = false, hitTime = 0;
  const peers = online ? new MatchView(scene, operators) : null;
  let self = null, lastRound = -1, lastPublish = -Infinity;
  const radar = online ? new HudRadar(el("radar"), arena) : null;
  function clearMatchHud() {
    for (const id of ["overview", "round-timer", "interaction", "vitals", "loadout"]) el(id).hidden = true;
  }
  const net = online ? new Multiplayer(arena.id, receive, message => {
    self = null; lastRound = -1; peers.clear(); release();
    el("objective").textContent = message;
    clearMatchHud();
  }) : null;
  el("match-hud").hidden = !online;
  function canPlay() {
    return !online || (self?.alive && (activePhase(net.state.phase) || net.state.phase === "waiting"));
  }
  function readPose() {
    const {x,y,z} = camera.position;
    return {x,y,z,yaw:player.yaw,pitch:player.pitch,
      weapon: byWeapon.get(graph.weapon), action:throwing.phase==="throwing"?"throw":graph.state,
      grounded:player.height===0,reloadFrame:graph.state==="reload"?graph.index:undefined,
      aim:!!graph.sighted,crouch:player.eye<1.4,use:active && (player.keys.has("KeyE") || pad.held("use"))};
  }
  const byWeapon = new Map(slots.map(slot=>[slot.graph.weapon,slot.id]));
  function spawnAt(p) {
    shotMuzzles.clear();
    release(); player.reset(parseInt(p.id.slice(0, 2), 16) + net.state.round); camera.position.set(p.x,p.y,p.z);player.yaw=p.yaw;player.pitch=p.pitch;player.applyView();
    film.plate.visible=false;film.setFlash(0);throwing.reset();quickPending=false;weaponTimeMs=0;
    for(const slot of loadout)slot.graph.reset?.();
    selected=lastGun=loadout[0];({film,graph}=selected);graph.stowRequested=false;graph.enter("idle");
  }
  function receive(s,p) {
    if (!p) return;
    if (range.panels?.apply(s.brushHealth ?? {}, s.woodScars)) {
      player.setObstacles(range.obstacles.filter(c => range.panels.solid(c)));
      soundscape.blocks = acousticCover.filter(c => range.panels.solid(c));
    }
    if (s.round!==lastRound || (!self?.alive && p.alive)) {
      peers.clear();
      if (p.alive) spawnAt(p);
      lastRound=s.round;
    } else if (self?.alive && !p.alive) release();
    else if (p.alive && (Math.hypot(camera.position.x-p.x,camera.position.z-p.z)>2.4 ||
      Math.abs(camera.position.y-p.y)>2.4)) {
      camera.position.set(p.x,p.y,p.z);
      player.eye = Math.min(player.eye,p.y-p.ground);
      player.height = Math.max(0,p.y-player.eye-p.ground);
      player.verticalSpeed = 0;
    }
    el("overview").hidden = false;
    el("vitals").hidden = false;
    el("loadout").hidden=!p.alive;
    self=p; peers.receive(s,p);updateMatchHud(s,p,net.now,pad.index!==null,arena.sites);
    el("room-note").textContent=s.phase==="waiting"?"Waiting for an opponent":`Round ${s.round} in progress`;
    for(const e of s.events) {
      if(e.kind==="hit" && e.id===p.id) {hitTime=.14;soundscape.play({sample:"hit",voice:"feedback"},true);}
      if ((e.kind === "OnBreak" || e.kind === "brushHit") && e.round === s.round) {
        const piece = range.panels?.pieces.get(e.panel);
        if (piece) {
          const [x,y,z] = e.position;
          effects.fragments(piece,e);
          if (e.kind === "OnBreak") soundscape.play({sample:piece.c.material+"-break",
            voice:"handling", x, y, z, level:1.15, sequence:e.round});
        }
      }
      if (e.impact) {
        const {position,normal,surface} = e.impact;
        effects.surfaceImpact(new T.Vector3(...position),new T.Vector3(...normal),surface);
      }
      if(e.kind==="sound") soundscape.play(e,e.id===p.id);
      if(e.kind==="burst") {
        effects.burst(new T.Vector3(e.x,e.y,e.z));
        soundscape.play({...e,sample:e.sample ?? "blast",voice:"blast"});
      }
      if((e.kind==="shot" || e.kind==="slash") && e.id!==p.id && e.start) {
        const [x,y,z]=e.start;
        const shot=e.kind==="shot";
        soundscape.play({x,y,z,sequence:e.sequence,sample:shot?e.weapon+"-shot":"knife-swing",voice:shot?"report":"swing"});
      }
      if (e.kind === "shot" && e.start && e.end) {
        const start = e.id === p.id ? shotMuzzles.get(e.sequence) : null;
        if (start) shotMuzzles.delete(e.sequence);
        effects.tracer(start ?? new T.Vector3(...e.start), new T.Vector3(...e.end));
      }
    }
  }
  function grenadeInput() {
    if(!online || (self?.grenades && activePhase(net.state.phase)))throwing.request(graph);
  }
  function hud() {
    el("weapon").textContent = graph.weapon.name;
    el("ammo").textContent = graph.ammo ?? "";
    el("magazine").hidden = graph.ammo == null;
    el("magazine").classList.toggle("urgent", graph.ammo === 0);
    const state = graph.state;
    let label = state === "reload" ? "Reloading" : "";
    if (graph.ammo === 0 && (state === "idle" || state === "ads")) {
      label = pad.index !== null ? "X / □ · RELOAD" : "R · RELOAD";
    }
    el("weaponstate").textContent = label;
  }
  let attackTake = 0;
  const shotMuzzles = new Map();
  function sound(plate) {
    soundscape.play({sample:byWeapon.get(graph.weapon)+"-shot",voice:"report",sequence:attackTake},true);
    if (plate) platePing();
  }
  function platePing() {
    soundscape.play({sample:"plate",voice:"feedback",sequence:attackTake},true);
  }
  const meleeRay = new T.Raycaster(undefined, undefined, 0, weapons.knife.reach);
  function swish() {
    attackTake = (attackTake + 1) & 65535;
    soundscape.play({sample:"knife-swing",voice:"swing",sequence:attackTake},true);
  }
  function knifeContact() {
    camera.updateMatrixWorld();
    meleeRay.setFromCamera(center, camera);
    const hit = meleeRay.intersectObjects(shootable, false)[0];
    if (online) net.send("attack",{...readPose(),sequence:attackTake,range:arena.graybox ? 2 : hit?.distance ?? 2});
    if (rack.knockDown(hit?.object)) {
      hitTime = 0.14;
      platePing();
    }
  }
  function showWeapon() {
    const aiming = throwing.phase === "ready" && (!online || self?.alive);
    setSightLens(camera, aiming ? graph.aimAmount ?? 0 : 0);
    if (online && self && !self.alive) {film.plate.visible=false;throwing.film.plate.visible=false;return;}
    if (throwing.phase === "throwing") throwing.show(motion);
    else {
      film.show(graph.frame, motion, graph.motionWeight * graph.weapon.swayScale, graph === knife.graph ? 0 : player.kickback);
      if (graph === knife.graph) film.coverViewport();
    }
  }
  function stance() {
    return {speed: player.velocity.length(), crouch: player.eye < 1.4};
  }
  function fire() {
    attackTake = (attackTake + 1) & 65535;
    const weapon = graph.weapon;
    const direction = player.gunfire.shoot(weapon.ballistics, graph.timeMs, stance(), player.yaw, player.pitch);
    camera.updateMatrixWorld();
    ray.setFromCamera(center, camera);
    ray.ray.direction.fromArray(direction);
    const hit = ray.intersectObjects(shootable, false)[0];
    if (online) net.send("attack", {...readPose(), sequence: attackTake,
      shotClock: graph.timeMs, frameAge: weaponTimeMs - graph.timeMs,
      range: arena.graybox ? 100 : hit?.distance ?? 100});
    player.kickback = Math.min(.16, player.kickback + weapon.kickback);
    player.updatePunch(graph.timeMs);
    showWeapon();
    const sockets = graph.sighted ? weapon.ads : weapon.hip;
    const muzzle = effects.fire(camera, film, sockets);
    if (online) {
      shotMuzzles.set(attackTake, muzzle);
      if (shotMuzzles.size > 32) shotMuzzles.delete(shotMuzzles.keys().next().value);
    } else {
      effects.tracer(muzzle, hit?.point ?? ray.ray.at(55, new T.Vector3()));
    }
    // Dressed scenes have additional client-side scenery. The blockout's
    // impact point and normal come back from the same trace that dealt damage.
    if (hit && (!online || !arena.graybox) && !hit.object.userData.panel &&
        (!online || !peers.firstHit(ray.ray, hit)?.avatar))
      effects.impact(hit, ray.ray.direction, rack.plates.has(hit.object));
    const confirmed = rack.knockDown(hit?.object);
    if (confirmed) hitTime = 0.14;
    sound(confirmed);
  }
  function release() {
    pad.release();
    waitForFireRelease = false;
    mouseFire = mouseAim = false;
    graph.releaseInput();
    player.keys.clear();
  }
  button.onclick = async () => {
    try {
      void audio.resume().catch(() => {});
      await renderer.domElement.requestPointerLock();
    } catch {
      el("note").textContent =
        "Open the range in its own browser tab and try again to capture the mouse.";
    }
  };
  document.addEventListener("pointerlockerror", () => {
    el("note").textContent =
      "Mouse capture was blocked. Open this page in a desktop browser tab and try again.";
  });
  document.addEventListener("pointerlockchange", () => {
    if (mouseCaptured()) begin();
    else pause();
  });
  function begin() {
    if (!team) return;
    release();
    bindings.close();
    el("note").textContent = "";
    active = true;
    soundscape.enable(true);
    if(online){net.join(team);el("leave-match").hidden=false;teamPicker.disabled=true;}
    el("panel").hidden = true;
    el("hud").hidden = false;
    void audio.resume().catch(() => {});
  }
  function pause() {
    if (!active) return;
    active = false;
    soundscape.enable(false);
    release();
    if (online && self?.alive) net.send("pose",{...readPose(),use:false});
    if (mouseCaptured()) document.exitPointerLock();
    el("panel").hidden = false;
    el("hud").hidden = true;
    button.textContent = "Resume";
    button.focus({ preventScroll: true });
  }
  el("leave-match").onclick=()=>{
    clearMatchHud();
    net.leave();peers.clear();self=null;lastRound=-1;teamPicker.disabled=false;
    el("room-note").textContent="";el("leave-match").hidden=true;button.textContent="Join match";
    el("objective").textContent="";el("score").textContent="";el("clock").textContent="";
  };
  addEventListener("blur", pause);
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  addEventListener("contextmenu", (e) => e.preventDefault());
  addEventListener("mousemove", (e) => {
    if (active && mouseCaptured()) player.look(e.movementX, e.movementY, graph.sighted);
  });
  addEventListener("mousedown", (e) => {
    if (!active || !mouseCaptured() || !canPlay()) return;
    if (e.button === 2) mouseAim = true;
    if (e.button === 0) {
      mouseFire = true;
      if (!waitForFireRelease) graph.trigger(true);
    }
  });
  addEventListener("mouseup", (e) => {
    if (e.button === 2) mouseAim = false;
    if (e.button === 0) {
      mouseFire = false;
      if (!pad.held("fire")) waitForFireRelease = false;
      graph.trigger(pad.held("fire") && active && !waitForFireRelease);
    }
  });
  addEventListener("keydown", (e) => {
    if (!active) return;
    e.preventDefault();
    if (!canPlay() && e.code !== "Escape") return;
    player.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === "Escape") pause();
    if (e.code === "Space") player.jump();
    if (e.code === "Digit1") equip(loadout[0]);
    if (e.code === "Digit2") equip(loadout[1]);
    if (e.code === "Digit3") equip(knife);
    if (e.code === "KeyF") quickKnife();
    if (e.code === "KeyG") grenadeInput();
    if (e.code === "KeyR" && throwing.phase === "ready") graph.reload?.();
    if (e.code === "KeyV") {
      styleSelect.selectedIndex = (styleSelect.selectedIndex + 1) % styleSelect.options.length;
      applyStyle();
    }
  });
  addEventListener("keyup", (e) => player.keys.delete(e.code));
  function resize() {
    resizeWorld(renderer, innerWidth, innerHeight, devicePixelRatio, blockout);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener("resize", resize);
  applyStyle();
  hud();
  let last = performance.now();
  showWeapon();
  await renderer.compileAsync(scene, camera);
  renderer.setAnimationLoop((now) => {
    const realDt = Math.max(0, (now - last) / 1000);
    const dt = Math.min(0.05, realDt);
    last = now;
    if (gamepadsAvailable) {
      let pads = [];
      try {
        pads = navigator.getGamepads();
      } catch {
        // Embedded pages can disable the Gamepad API via Permissions Policy.
        gamepadsAvailable = false;
      }
      const previous = pad.index;
      const disconnected = pad.poll(pads);
      if (previous !== pad.index) {
        for (const label of document.querySelectorAll("dt[data-pad]")) {
          label.textContent = pad.index === null ? label.dataset.key : label.dataset.pad;
        }
      }
      if (!active && !bindings.open && document.hasFocus() && !document.hidden) {
        if (!teamPicker.disabled && pad.justPressed("left")) chooseTeam("usa");
        if (!teamPicker.disabled && pad.justPressed("right")) chooseTeam("opposition");
      }
      if (disconnected && !mouseCaptured()) pause();
      else if (pad.justPressed("menu") && document.hasFocus() && !document.hidden) {
        if (active) pause();
        else if (team) begin();
        else el("note").textContent = "Choose a team with D-pad left or right.";
      }
    }
    if (online && net.state && self) {
      peers.update(dt,net.now,camera);
      if (!self.alive) {
        const ally=net.state.players.find(q=>q.team===self.team && q.alive);
        if(ally){camera.position.set(ally.x+Math.sin(ally.yaw)*1.8,ally.y+.6,ally.z+Math.cos(ally.yaw)*1.8);camera.rotation.set(ally.pitch-.12,ally.yaw,0,"YXZ");}
      }
    }
    if (active && canPlay()) {
      hitTime = Math.max(0, hitTime - dt);
      rack.advance(dt);
      grenades.advance(dt);
      if (pad.justPressed("swap")) equip(selected === knife ? lastGun : selected === loadout[0] ? loadout[1] : loadout[0]);
      if (pad.justPressed("knife")) equip(knife);
      if (pad.justPressed("quickKnife")) quickKnife();
      if (pad.justPressed("jump")) player.jump();
      if (pad.justPressed("grenade")) grenadeInput();
      if (pad.justPressed("reload") && throwing.phase === "ready") graph.reload?.();
      graph.aimHeld = mouseAim || pad.held("aim");
      const firing = mouseFire || pad.held("fire");
      if (graph.switching && firing) waitForFireRelease = true;
      if (!firing) waitForFireRelease = false;
      graph.trigger(firing && !waitForFireRelease && !(online && (player.keys.has("KeyE") || pad.held("use"))));
      const turnRate = graph.sighted ? 1.65 : 3.2;
      player.turn(pad.lookX * turnRate * dt, pad.lookY * turnRate * dt);
      player.kickback *= Math.exp(-17 * realDt);
      graph.sprinting = player.step(dt, graph.sighted, pad, graph.canSprint);
      motion.advance(player, graph.sprinting, dt);

      const weaponStep = Math.min(realDt * 1000, 200);
      player.gunfire.ground(player.height === 0, weaponTimeMs);
      advanceWeapon(weaponStep);
      player.updatePunch(weaponTimeMs);
      if (!online) {
        practiceFoley.update(readPose(), now, e=>soundscape.play(e,true));
      }
      if(online && now-lastPublish>=50){net.send("pose",readPose());lastPublish=now;}
      hud();
      el("reticle").hidden = graph.sighted && hitTime === 0;
      const gun = graph.weapon.ballistics;
      const cone = gun ? gun.spread + player.gunfire.inaccuracy(gun, weaponTimeMs, stance()) : 0;
      const gap = Math.max(3, Math.round(cone * innerHeight * camera.projectionMatrix.elements[5] / 2));
      el("reticle").style.setProperty("--gap", gap + "px");
      el("reticle").classList.toggle("hit", hitTime > 0);
    }
    if (active && self && net?.state) {
      const viewer = self.alive ? self : net.state.players.find(p => p.team === self.team && p.alive);
      el("radar").hidden = !viewer;
      if (viewer) radar.draw(now, self.alive ? camera.position : viewer,
        self.alive ? camera.rotation.y : viewer.yaw, viewer.ground, net.state, viewer);
    }
    if(active || online) effects.advance(dt,film);
    if (online && !canPlay()) el("reticle").hidden=true;
    showWeapon();
    camera.updateMatrixWorld();
    soundscape.listen(camera,online?net.now:now);
    renderer.render(scene, camera);
  });
  button.textContent = online ? "Join match" : "Enter range";
  teamPicker.disabled = false;
  button.disabled = !team;
}
boot().catch((error) => {
  console.error(error);
  el("note").textContent = "Could not open the range. " + error.message;
  button.textContent = "Try again";
  button.disabled = false;
  button.onclick = () => location.reload();
});
