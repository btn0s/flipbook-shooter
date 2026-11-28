import * as T from "three/webgpu";
import { breakMaterials } from "./breakables.js";

function shutter(panel) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const geometry = new T.BoxGeometry(panel.w,panel.h,panel.d);
  const {position,uv} = geometry.attributes;
  const acrossX = panel.w >= panel.d, width = Math.max(panel.w,panel.d);
  for (let i=0;i<uv.count;i++) {
    const u = acrossX ? position.getX(i) : position.getZ(i);
    uv.setXY(i,.5+u/width,.5+position.getY(i)/panel.h);
  }
  const mesh = new T.Mesh(geometry,new T.MeshStandardMaterial({
    map:texture,color:breakMaterials.wood.color,roughness:.94,
  }));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.set(panel.x,panel.base+panel.h/2,panel.z);
  function paint(marks) {
    ctx.fillStyle="#e1c5a3"; ctx.fillRect(0,0,256,256);
    for (let y=0;y<256;y+=48) {
      ctx.fillStyle="#705f50"; ctx.fillRect(0,y,256,3);
      ctx.fillStyle="#f1dbc0"; ctx.fillRect(0,y+3,256,2);
      ctx.fillStyle="#7b7063"; for(const x of [12,241])ctx.fillRect(x,y+18,4,4);
    }
    for(const [i,[x,y,z]] of marks.entries()) {
      const u=(.5+(acrossX ? x-panel.x : z-panel.z)/width)*256;
      const v=(1-(y-panel.base)/panel.h)*256;
      ctx.save();ctx.translate(u,v);ctx.rotate(i%2 ? -.08 : .06);
      for(const [color,size] of [["#f6d29a",1.24],["#50382a",1],["#291e18",.48]]) {
        ctx.save();ctx.scale(size,size);ctx.fillStyle=color;ctx.beginPath();
        for(const [j,[a,b]] of [[-31,2],[-6,-2],[-12,-5],[5,-3],[21,-5],[8,0],[29,1],[4,3],[-7,6],[-3,2]].entries())
          if(j)ctx.lineTo(a,b);else ctx.moveTo(a,b);
        ctx.closePath();ctx.fill();ctx.restore();
      }
      ctx.restore();
    }
    texture.needsUpdate=true;
  }
  paint([]);
  return {mesh,paint};
}

function glassPane(c) {
  const mesh = new T.Mesh(new T.BoxGeometry(c.w, c.h, c.d),
    new T.MeshStandardMaterial({
      color: breakMaterials.glass.color, transparent: true, opacity: .46, roughness: .23, depthWrite: false,
    }));
  mesh.position.set(c.x, c.base + c.h / 2, c.z);
  return {mesh};
}

export function panelView(scene, map, walls) {
  const panels = map.covers.filter(c => c.panel);
  if (!panels.length) return;
  const pieces = new Map();
  for (const c of panels) {
    const view = c.material === "glass" ? glassPane(c) : shutter(c);
    view.mesh.userData.panel = c.panel;
    view.mesh.userData.surface = c.material;
    scene.add(view.mesh);
    walls.push(view.mesh);
    pieces.set(c.panel, {...view, c, scars: "[]"});
  }
  return {
    pieces,
    apply(health, scars = {}) {
      let changed = false;
      for (const [id, p] of pieces) {
        const intact = health[id] !== 0;
        if (p.mesh.visible !== intact) {
          p.mesh.visible = intact;
          p.mesh.layers.set(intact ? 0 : 1);
          changed = true;
        }
        if (!p.paint) continue;
        const marks = scars[id] ?? [];
        if (!marks.length && p.scars === "[]") continue;
        const key = JSON.stringify(marks);
        if (key !== p.scars) { p.paint(marks); p.scars = key; }
      }
      return changed;
    },
    solid(c) {
      return !c.panel || pieces.get(c.panel).mesh.visible;
    },
  };
}
