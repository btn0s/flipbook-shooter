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

function glassPane(cells) {
  const pane=cells[0].pane, acrossX=cells[0].axis===0;
  const mesh=new T.Mesh(new T.BufferGeometry(),new T.MeshStandardMaterial({
    color:breakMaterials.glass.color,transparent:true,opacity:.46,roughness:.23,depthWrite:false,
  }));
  const cracks=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({
    color:0xd7efef,transparent:true,opacity:.67,depthWrite:false,
  }));
  cracks.renderOrder=2; mesh.add(cracks);
  const depth=(acrossX ? pane.d : pane.w)/2;
  const vertex=([u,y],offset)=>acrossX ? [u,y,pane.z+offset] : [pane.x-offset,y,u];
  // Neighbours share endpoint objects in the authored fracture mesh.
  const neighbors=cells.map(c=>c.polygon.map((a,i)=>{
    const b=c.polygon[(i+1)%3];
    return cells.find(n=>n!==c && n.polygon.includes(a) && n.polygon.includes(b));
  }));
  function rebuild(mask) {
    const faces=[], lines=[];
    for (const [i,c] of cells.entries()) {
      if(mask & c.bit)continue;
      const front=c.polygon.map(p=>vertex(p,depth)), back=c.polygon.map(p=>vertex(p,-depth));
      faces.push(...front.flat(),...back.slice().reverse().flat());
      for(let j=0;j<3;j++){
        const k=(j+1)%3,n=neighbors[i][j];
        if(!n || (mask & n.bit)) faces.push(...front[j],...back[j],...front[k],...front[k],...back[j],...back[k]);
        if(n && (mask & n.bit)) {
          const a=c.polygon[j], b=c.polygon[k], tip=c.polygon[(k+1)%3];
          const mix=(p,q,t)=>p.map((v,i)=>v+(q[i]-v)*t);
          const root=mix(a,b,.36), bend=mix(root,tip,.28);
          const end=mix(mix(a,b,.57),tip,.77);
          for(const side of [-1,1]) {
            const segment=(p,q)=>lines.push(...vertex(p,side*(depth+.002)),...vertex(q,side*(depth+.002)));
            segment(a,b);segment(root,bend);segment(bend,end);
            segment(bend,mix(mix(a,b,.15),tip,.52));
          }
        }
      }
    }
    for(const [obj,values] of [[mesh,faces],[cracks,lines]]) {
      obj.geometry.dispose();
      obj.geometry=new T.BufferGeometry();
      obj.geometry.setAttribute("position",new T.Float32BufferAttribute(values,3));
      if(obj===mesh && values.length)obj.geometry.computeVertexNormals();
      obj.visible=values.length>0;
    }
    mesh.layers.set(mesh.visible ? 0 : 1);
  }
  rebuild(0);
  return {mesh,rebuild,cells};
}

export function panelView(scene,map,walls) {
  const panels=map.covers.filter(c=>c.panel);
  if(!panels.length)return;
  const pieces=new Map();
  for(const cell of panels) {
    if(pieces.has(cell.panel))continue;
    const c=cell.pane ?? cell;
    const view=cell.bit ? glassPane(panels.filter(s=>s.panel===c.panel)) : shutter(c);
    view.mesh.userData.panel=c.panel;
    view.mesh.userData.surface=c.material;
    scene.add(view.mesh);walls.push(view.mesh);
    pieces.set(c.panel,{...view,c,mask:0,scars:"[]"});
  }
  return {
    pieces,
    apply(hits,masks={},scars={}) {
      let changed=false;
      for(const [id,p] of pieces) {
        if(p.rebuild) {
          const mask=masks[id] ?? (hits[id] ? 0xffffff : 0);
          if(mask!==p.mask){p.rebuild(mask);p.mask=mask;changed=true;}
          continue;
        }
        const intact=(hits[id] ?? 0)<breakMaterials.wood.hits;
        changed ||= p.mesh.visible!==intact;
        p.mesh.visible=intact;p.mesh.layers.set(intact ? 0 : 1);
        const marks=scars[id] ?? [];
        if(!marks.length && p.scars==="[]")continue;
        const key=JSON.stringify(marks);
        if(key!==p.scars){p.paint(marks);p.scars=key;}
      }
      return changed;
    },
    solid(c) {
      if(!c.panel)return true;
      const p=pieces.get(c.panel);
      return c.bit ? !(p.mask & c.bit) : p.mesh.visible;
    },
  };
}
