import * as T from "three/webgpu";
import { breakMaterials } from "./breakables.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const up = new T.Vector3(0, 1, 0);
const faceOut = new T.Vector3(0, 0, 1);
const random = T.MathUtils.randFloat;

// Each pool owns a bounded set of render objects and advances on the game clock.
class EffectPool {
  constructor(scene, capacity, create) {
    this.cursor = 0;
    this.slots = Array.from({ length: capacity }, () => {
      const object = create();
      object.visible = false;
      scene.add(object);
      return { object, age: 0, life: 0, velocity: new T.Vector3() };
    });
  }

  spawn(position, life) {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.slots.length;
    slot.age = 0;
    slot.life = life;
    slot.object.position.copy(position);
    slot.object.visible = true;
    return slot;
  }

  advance(dt, animate) {
    for (const slot of this.slots) {
      if (!slot.object.visible) continue;
      slot.age += dt;
      if (slot.age >= slot.life) slot.object.visible = false;
      else animate(slot, slot.age / slot.life, dt);
    }
  }
}

function billboard(map, additive = false) {
  const mat = new T.SpriteMaterial({
    map,
    transparent: true,
    depthWrite: false,
    blending: additive ? T.AdditiveBlending : T.NormalBlending,
    toneMapped: false,
  });
  return new T.Sprite(mat);
}

export class ShotEffects {
  static async load(scene) {
    const loader = new T.TextureLoader();
    const [flash, smoke, dust, chip, brass, casing] = await Promise.all([
      ...["flash", "smoke", "dust", "chip", "brass"].map((name) =>
        loader.loadAsync("/fx/" + name + ".webp"),
      ),
      new GLTFLoader().loadAsync("/fx/casing.glb"),
    ]);
    for (const map of [flash, smoke, dust, chip, brass])
      map.colorSpace = T.SRGBColorSpace;
    brass.flipY = false;
    return new ShotEffects(
      scene,
      { flash, smoke, dust, chip, brass },
      casing.scene.children[0].geometry,
    );
  }

  constructor(scene, maps, casingGeometry) {
    this.flash = new EffectPool(scene, 2, () => billboard(maps.flash, true));
    this.bursts = new EffectPool(scene, 3, () => billboard(maps.flash, true));
    this.smoke = new EffectPool(scene, 12, () => billboard(maps.smoke));
    this.dust = new EffectPool(scene, 16, () => billboard(maps.dust));
    const casingMat = new T.MeshStandardMaterial({
      color: 0xffd38b,
      map: maps.brass,
      metalness: 0.38,
      roughness: 0.36,
    });
    casingGeometry.center();
    this.shells = new EffectPool(scene, 24, () => {
      const mesh = new T.Mesh(casingGeometry, casingMat);
      mesh.scale.setScalar(0.23);
      mesh.receiveShadow = true;
      return mesh;
    });
    this.scene = scene;
    const streak = new T.CylinderGeometry(0.6, 1, 1, 6);
    function lightMesh() {
      return new T.Mesh(
        streak,
        new T.MeshBasicMaterial({
          color: 0xffce83,
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
          toneMapped: false,
        }),
      );
    }
    this.traces = new EffectPool(scene, 4, lightMesh);
    this.sparks = new EffectPool(scene, 48, lightMesh);
    const decal = new T.PlaneGeometry(1, 1);
    this.marks = new EffectPool(
      scene,
      36,
      () =>
        new T.Mesh(
          decal,
          new T.MeshBasicMaterial({
            map: maps.chip,
            transparent: true,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
          }),
        ),
    );
    this.matrix = new T.Matrix4();
    this.normalMatrix = new T.Matrix3();
  }

  impact(hit, incoming, plate) {
    const surface = plate ? "metal" : (hit.object.userData.surface ?? "stone");
    this.matrix.copy(hit.object.matrixWorld);
    if (hit.instanceId !== undefined) {
      const instance = new T.Matrix4();
      hit.object.getMatrixAt(hit.instanceId, instance);
      this.matrix.multiply(instance);
    }
    const normal = hit.face.normal
      .clone()
      .applyNormalMatrix(this.normalMatrix.getNormalMatrix(this.matrix));
    if (normal.dot(incoming) > 0) normal.negate();
    this.surfaceImpact(hit.point,normal,surface,plate);
  }

  surfaceImpact(point,normal,surface,plate=false) {
    const at = point.clone().addScaledVector(normal, 0.012);
    if (!plate) {
      const { object } = this.marks.spawn(at, 18);
      object.quaternion.setFromUnitVectors(faceOut, normal);
      object.rotateZ(random(0, 2 * Math.PI));
      object.scale.setScalar(random(0.105, 0.16));
      object.material.opacity = 0.96;
      object.material.color.set(surface === "wood" ? 0xc5a784 : 0xdfd8c9);
    }
    const metal = surface === "metal";
    for (let i = 0; i < (metal ? 1 : 3); i++) {
      const slot = this.dust.spawn(at, random(0.28, 0.53));
      slot.size = random(0.23, 0.47) * (metal ? 0.48 : 1);
      slot.opacity = metal ? 0.28 : 0.67;
      slot.object.material.color.set(
        metal ? 0xa9a49c : surface === "wood" ? 0xb69b74 : 0xc8bba7,
      );
      slot.object.material.rotation = random(0, 2 * Math.PI);
      slot.object.material.opacity = slot.opacity;
      slot.object.scale.setScalar(slot.size);
      slot.velocity.copy(normal).multiplyScalar(random(0.5, 1.55));
      slot.velocity.x += random(-0.5, 0.5);
      slot.velocity.z += random(-0.5, 0.5);
      slot.velocity.y += random(0.25, 0.85);
    }
    if (metal) {
      for (let i = 0; i < 9; i++) {
        const slot = this.sparks.spawn(at, random(0.13, 0.31));
        slot.velocity
          .set(random(-2.8, 2.8), random(-0.55, 2.5), random(-2, 2))
          .addScaledVector(normal, 2);
        slot.object.quaternion.setFromUnitVectors(
          up,
          slot.velocity.clone().normalize(),
        );
        slot.object.scale.set(0.012, random(0.06, 0.17), 0.012);
        slot.object.material.opacity = 1;
      }
    }
  }

  fire(camera, film, sockets, ray, hit, plate) {
    const muzzle = film.socket(sockets.muzzle, 0.74);
    const ejection = film.socket(sockets.ejection, 0.49);
    const flash = this.flash.spawn(muzzle, 0.065);
    flash.film = film;
    flash.object.material.rotation = random(-Math.PI, Math.PI);
    flash.object.material.opacity = 1;
    flash.size = random(0.25, 0.32);
    flash.object.scale.setScalar(flash.size);
    film.setFlash(1);

    const smoke = this.smoke.spawn(muzzle, 0.64);
    smoke.size = 0.085;
    smoke.opacity = 0.48;
    smoke.object.material.color.set(0xbac1c4);
    smoke.object.material.rotation = random(-Math.PI, Math.PI);
    smoke.object.material.opacity = smoke.opacity;
    smoke.object.scale.setScalar(smoke.size);
    smoke.velocity
      .set(random(-0.12, 0.1), random(0.27, 0.38), -0.36)
      .applyQuaternion(camera.quaternion);

    const shell = this.shells.spawn(ejection, 3.4);
    shell.object.quaternion.copy(camera.quaternion);
    shell.velocity
      .set(random(0.93, 1.35), random(0.62, 0.96), random(-0.2, 0.16))
      .applyQuaternion(camera.quaternion);
    shell.spin = random(9, 18);
    shell.rest = false;

    const end = hit ? hit.point : ray.at(55, new T.Vector3());
    this.tracer(muzzle, end);
    if (hit && !hit.avatar && !hit.object.userData.panel) this.impact(hit, ray.direction, plate);
  }

  fragments(piece,event) {
    const {c,cells} = piece;
    const glass = c.material === "glass";
    this.chips ??= new Map();
    let pool = this.chips.get(c.material);
    if (!pool) {
      const geo = glass ? new T.TetrahedronGeometry(1) : new T.BoxGeometry(1,1,1);
      if (!glass) {
        const verts=geo.attributes.position;
        for (let i=0;i<verts.count;i++) {
          // Split the board across the grain, leaving one long torn edge.
          const x=verts.getX(i), y=verts.getY(i), z=verts.getZ(i);
          verts.setX(i,x+(x>0 ? .32*y+.18*z : -.12*y));
        }
        geo.computeVertexNormals();
      }
      const mesh = new T.InstancedMesh(geo,new T.MeshStandardMaterial({
        color:breakMaterials[c.material].debris,roughness:glass ? .2 : .92,
        metalness:glass ? .22 : 0,
      }),32);
      mesh.count=0; mesh.frustumCulled=false;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.scene.add(mesh);
      pool={mesh,cursor:0,slots:Array.from({length:32},()=>({
        object:new T.Object3D(),velocity:new T.Vector3(),life:0,
      }))};
      this.chips.set(c.material,pool);
    }
    const removed = cells?.filter(s=>s.bit & event.removed);
    const big = event.broken || glass;
    const count = glass ? Math.min(18,3+(removed?.length ?? 1)*3) : big ? 11 : 4;
    const incoming = new T.Vector3(...(event.direction ?? [0,0,0]));
    for(let i=0;i<count;i++) {
      const chip=pool.slots[pool.cursor];
      pool.cursor=(pool.cursor+1)%pool.slots.length;
      const p=chip.object.position;
      p.set(...event.position);
      if (removed?.length) {
        const cell=removed[i%removed.length], uv=cell.polygon;
        const u=(uv[0][0]+uv[1][0]+uv[2][0])/3;
        p.y=(uv[0][1]+uv[1][1]+uv[2][1])/3;
        if(cell.axis===0)p.x=u;else p.z=u;
      } else if (event.broken) {
        p.set(c.x+random(-.4,.4)*c.w,c.base+c.h*(i+.5)/count,c.z+random(-.4,.4)*c.d);
      }
      chip.life=big ? random(2.2,3.7) : random(.55,.95);
      chip.rest=false;
      const size=big ? random(.18,.36) : random(.05,.11);
      chip.object.scale.set(size*(glass ? 1 : 2.8),size*(glass ? .92 : .5),size*.14);
      chip.object.rotation.set(random(-.4,.4),c.w>c.d ? 0 : Math.PI/2,random(-.65,.65));
      chip.velocity.copy(incoming).multiplyScalar(random(.7,2.8));
      chip.velocity.x+=random(-1.3,1.3); chip.velocity.y+=random(.5,2.5);chip.velocity.z+=random(-1.3,1.3);
      chip.spin=random(-9,9);
    }
  }

  tracer(muzzle, end) {
    const trace = this.traces.spawn(muzzle, 0.09);
    trace.start = muzzle;
    trace.delta = end.clone().sub(muzzle);
    trace.object.quaternion.setFromUnitVectors(
      up,
      trace.delta.clone().normalize(),
    );
    this.placeTracer(trace, 0);
  }

  burst(position) {
    const flash = this.bursts.spawn(position, 0.22);
    flash.object.material.color.set(0xffba65);
    flash.object.material.opacity = 1;
    flash.object.scale.setScalar(2.6);
    for (let i = 0; i < 8; i++) {
      const puff = this.dust.spawn(position, random(0.65, 1.15));
      puff.size = random(1, 2.1);
      puff.opacity = 0.7;
      puff.object.material.color.set(0xb7a38f);
      puff.object.material.rotation = random(0, 2 * Math.PI);
      puff.object.scale.setScalar(puff.size);
      puff.object.material.opacity = puff.opacity;
      puff.velocity.set(random(-2.6, 2.6), random(0.8, 3.2), random(-2.6, 2.6));
    }
  }

  placeTracer(slot, t) {
    const head = Math.min(1, 0.6 + t * 2.4);
    const tail = Math.min(head, 0.035 + t * 0.965);
    slot.object.position
      .copy(slot.start)
      .addScaledVector(slot.delta, (head + tail) * 0.5);
    slot.object.scale.set(0.008, (head - tail) * slot.delta.length(), 0.008);
    slot.object.material.opacity = 0.85 * (1 - t);
  }

  advance(dt, film) {
    this.bursts.advance(dt, (slot, t) => {
      slot.object.scale.setScalar(2.6 + 2 * t);
      slot.object.material.opacity = (1 - t) ** 2;
    });
    let flash = 0;
    this.flash.advance(dt, (slot, t) => {
      if (slot.film === film) flash = Math.max(flash, (1 - t) ** 2);
      slot.object.material.opacity = 1 - t * t;
      slot.object.scale.setScalar(slot.size * (1 - 0.45 * t));
    });
    film.setFlash(flash);
    const drift = (slot, t, step) => {
      slot.object.position.addScaledVector(slot.velocity, step);
      slot.object.scale.setScalar(slot.size * (1 + 2 * t));
      slot.object.material.opacity = slot.opacity * (1 - t) ** 1.4;
      slot.object.material.rotation += step * 0.48;
    };
    this.smoke.advance(dt, drift);
    this.dust.advance(dt, drift);
    this.traces.advance(dt, (slot, t) => this.placeTracer(slot, t));
    this.sparks.advance(dt, (slot, t, step) => {
      slot.velocity.y -= step * 6;
      slot.object.position.addScaledVector(slot.velocity, step);
      slot.object.material.opacity = 1 - t;
    });
    if (this.chips) for(const {mesh,slots} of this.chips.values()) {
      let count=0;
      for(const chip of slots) {
        if(chip.life<=0)continue;
        chip.life-=dt;
        if(!chip.rest) {
          chip.velocity.y-=12*dt;
          chip.object.position.addScaledVector(chip.velocity,dt);
          chip.object.rotateZ(chip.spin*dt);
          if(chip.object.position.y<.025) {
            chip.object.position.y=.025;
            chip.velocity.y*=-.29;chip.velocity.x*=.58;chip.velocity.z*=.58;
            if(chip.velocity.y<.65) {
              chip.rest=true;
              chip.object.rotation.set(Math.PI/2,0,chip.object.rotation.y+chip.object.rotation.z);
            }
          }
        }
        if(chip.life<.25)chip.object.scale.multiplyScalar(Math.max(0,1-8*dt));
        chip.object.updateMatrix();mesh.setMatrixAt(count++,chip.object.matrix);
      }
      mesh.count=count;
      if(count)mesh.instanceMatrix.needsUpdate=true;
    }
    this.shells.advance(dt, (slot, t, step) => {
      if (slot.rest) return;
      slot.velocity.y -= 8.2 * step;
      slot.object.position.addScaledVector(slot.velocity, step);
      slot.object.rotateX(step * slot.spin * 0.55);
      slot.object.rotateZ(step * slot.spin);
      if (slot.object.position.y <= 0.015 && slot.velocity.y < 0) {
        slot.object.position.y = 0.015;
        slot.velocity.multiplyScalar(0.44);
        slot.velocity.y *= -0.68;
        slot.spin *= 0.48;
        if (slot.velocity.y < 0.55) {
          slot.rest = true;
          slot.object.rotation.set(0, slot.object.rotation.y, 0);
        }
      }
    });
    this.marks.advance(dt, (slot, t) => {
      slot.object.material.opacity = Math.min((1 - t) * 8, 0.96);
    });
  }
}
