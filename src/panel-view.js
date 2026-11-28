import * as T from "three/webgpu";
import { breakMaterials } from "./breakables.js";

// The same three swatches are reused by every shutter, including late joins.
function woodFinish(damage) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#e1c5a3";
  ctx.fillRect(0,0,128,128);
  for (let y=0; y<128; y+=24) {
    ctx.fillStyle="#705f50"; ctx.fillRect(0,y,128,2);
    ctx.fillStyle="#f1dbc0"; ctx.fillRect(0,y+2,128,1);
    ctx.fillStyle="#7b7063";
    for (const x of [6,121]) ctx.fillRect(x,y+9,2,2);
  }
  for (let i=0; i<damage*4; i++) {
    const x=12+(i*37)%81, y=8+(i*31)%109;
    ctx.fillStyle="#62503e"; ctx.beginPath(); ctx.moveTo(x-10,y);
    ctx.lineTo(x+2,y-2); ctx.lineTo(x+26,y-1); ctx.lineTo(x+4,y+1);
    ctx.lineTo(x-5,y+4); ctx.closePath(); ctx.fill();
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({map:texture,color:breakMaterials.wood.color,roughness:.94});
}

export function panelView(scene, map, walls) {
  const panels = map.covers.filter(c => c.panel);
  if (!panels.length) return;
  const wood = Array.from({length:breakMaterials.wood.hits},(_,i) => woodFinish(i));
  const glass = new T.MeshStandardMaterial({
    color:breakMaterials.glass.color,transparent:true,opacity:.48,roughness:.23,depthWrite:false,
  });
  const unit = new T.BoxGeometry(1,1,1);
  const pieces = new Map();
  for (const c of panels) {
    const mesh = new T.Mesh(unit,c.material === "glass" ? glass : wood[0]);
    mesh.position.set(c.x,c.base+c.h/2,c.z);
    mesh.scale.set(c.w,c.h,c.d);
    mesh.castShadow = c.material !== "glass";
    mesh.receiveShadow = true;
    mesh.userData.panel = c.panel;
    mesh.userData.surface = c.material;
    scene.add(mesh);
    walls.push(mesh);
    pieces.set(c.panel,{c,mesh,hits:0});
  }
  return {
    pieces,
    apply(hits) {
      let solidityChanged = false;
      for (const [id,piece] of pieces) {
        const damage = hits[id] ?? 0;
        if (damage === piece.hits) continue;
        piece.hits = damage;
        const {mesh,c} = piece;
        const intact = damage < breakMaterials[c.material].hits;
        solidityChanged ||= mesh.visible !== intact;
        mesh.visible = intact;
        // Three's raycaster still intersects invisible meshes on its active layer.
        mesh.layers.set(intact ? 0 : 1);
        if (intact && c.material === "wood") mesh.material = wood[damage];
      }
      return solidityChanged;
    },
    solid(c) { return !c.panel || pieces.get(c.panel).mesh.visible; },
  };
}
