// Hit counts are arcade tuning shared by the match and the blockout renderer.
export const breakMaterials = {
  glass: { hits: 1, color: 0x9fc6cb, debris: 0xbfe5e8 },
  wood: { hits: 3, color: 0xb69169, debris: 0xbd9163 },
};

// Shared fracture geometry in the plane's horizontal/vertical coordinates.
// Twenty-four triangles fit in one replicated integer. The outer rim stays straight.
export function fracturePane(pane) {
  const axis = pane.w >= pane.d ? 0 : 2;
  const width = axis === 0 ? pane.w : pane.d;
  const left = (axis === 0 ? pane.x : pane.z)-width/2;
  const points = [];
  let seed = 4829;
  const jitter = () => ((seed = Math.imul(seed,1664525)+1013904223 >>> 0)/4294967296-.5)*.6;
  for (let y=0;y<=4;y++) {
    const row = [];
    for (let x=0;x<=3;x++) row.push([
      left+(x+(x>0 && x<3 ? jitter() : 0))*width/3,
      pane.base+(y+(y>0 && y<4 ? jitter() : 0))*pane.h/4,
    ]);
    points.push(row);
  }
  const shards = [];
  function shard(a,b,c) {
    const polygon=[a,b,c];
    const us=polygon.map(p=>p[0]), ys=polygon.map(p=>p[1]);
    const lo=Math.min(...us),hi=Math.max(...us),base=Math.min(...ys),top=Math.max(...ys);
    const edges=polygon.map(([u,v],i)=>{
      const [U,V]=polygon[(i+1)%3], nx=V-v, ny=u-U;
      return [nx,ny,nx*u+ny*v];
    });
    shards.push({...pane, pane, axis, polygon, edges, bit:1<<shards.length, base,h:top-base,
      ...(axis===0 ? {x:(lo+hi)/2,w:hi-lo} : {z:(lo+hi)/2,d:hi-lo})});
  }
  for(let y=0;y<4;y++) for(let x=0;x<3;x++) {
    const [a,b]=points[y].slice(x,x+2), [d,c]=points[y+1].slice(x,x+2);
    if((x+y)%2) {shard(a,b,d); shard(b,c,d);}
    else {shard(a,b,c); shard(a,c,d);}
  }
  for (const s of shards) {
    s.neighbors=0;
    s.onRim=false;
    for(let i=0;i<3;i++) {
      const a=s.polygon[i],b=s.polygon[(i+1)%3];
      const other=shards.find(n=>n!==s && n.polygon.includes(a) && n.polygon.includes(b));
      if(other)s.neighbors|=other.bit;else s.onRim=true;
    }
  }
  return shards;
}

// Clip the ray against the three side faces after the bounding-box test.
export function shardRay(c,origin,dir,near,far) {
  for(const [nx,ny,k] of c.edges) {
    const gap=k-nx*origin[c.axis]-ny*origin[1], speed=nx*dir[c.axis]+ny*dir[1];
    if(Math.abs(speed)<1e-9) {if(gap < -1e-8)return Infinity; continue;}
    if(speed<0) near=Math.max(near,gap/speed); else far=Math.min(far,gap/speed);
    if(near>far+1e-8)return Infinity;
  }
  return near;
}

export function shardTouchesBody(c,x,z,feet,height,radius) {
  const u=c.axis===0 ? x : z;
  return c.edges.every(([nx,ny,k]) =>
    nx*u+ny*(feet+height/2)-Math.abs(nx)*radius-Math.abs(ny)*height/2 <= k);
}

export function unsupportedGlass(cells,removed) {
  let intact=0,supported=0;
  for(const c of cells) if(!(removed & c.bit)) {
    intact|=c.bit;
    if(c.onRim)supported|=c.bit;
  }
  let before;
  do {
    before=supported;
    for(const c of cells) if((intact & c.bit) && (supported & c.neighbors))supported|=c.bit;
  } while(supported!==before);
  return intact & ~supported;
}

export function shardCeiling(c,x,z,radius) {
  const u=c.axis===0 ? x : z;
  let low=Infinity;
  for(let i=0;i<3;i++) {
    const [a,y]=c.polygon[i], [b,Y]=c.polygon[(i+1)%3];
    if(Math.abs(a-u)<=radius)low=Math.min(low,y);
    if(a===b)continue;
    for(const edge of [u-radius,u+radius]) {
      const t=(edge-a)/(b-a);
      if(t>=0 && t<=1)low=Math.min(low,y+t*(Y-y));
    }
  }
  return low;
}
