import { MathUtils } from "three/webgpu";

// Rotate each disc around its lower edge. A moving disc stays in the hit test.
export class PlateRack {
  constructor(targets) {
    this.plates = new Map(
      targets.map((mesh) => [
        mesh,
        {
          height: mesh.position.y,
          depth: mesh.position.z,
          radius: mesh.geometry.parameters.radiusTop,
          angle: 0,
          down: false,
        },
      ]),
    );
    this.returnIn = 0;
  }

  knockDown(mesh) {
    const plate = this.plates.get(mesh);
    if (!plate || plate.down) return false;
    plate.down = true;
    if ([...this.plates.values()].every((p) => p.down)) this.returnIn = 0.55;
    return true;
  }

  advance(dt) {
    if (this.returnIn > 0) {
      this.returnIn = Math.max(0, this.returnIn - dt);
      if (this.returnIn === 0) {
        for (const plate of this.plates.values()) plate.down = false;
      }
    }
    for (const [mesh, plate] of this.plates) {
      const target = plate.down ? Math.PI / 2 : 0;
      if (plate.angle === target) continue;
      plate.angle = MathUtils.damp(
        plate.angle,
        target,
        plate.down ? 21 : 14,
        dt,
      );
      if (Math.abs(plate.angle - target) < 0.002) plate.angle = target;
      mesh.rotation.x = Math.PI / 2 - plate.angle;
      mesh.position.y =
        plate.height - plate.radius * (1 - Math.cos(plate.angle));
      mesh.position.z = plate.depth - plate.radius * Math.sin(plate.angle);
      mesh.updateMatrixWorld();
    }
  }
}
