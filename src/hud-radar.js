// Cache a plan for each occupied storey. The only moving map symbols are local
// allies and the viewer. Site labels stay upright when the plan rotates.
function floorPlan(map, height) {
  const [west, east, north, south] = map.bounds;
  const scale = 5;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((east - west) * scale);
  canvas.height = Math.ceil((south - north) * scale);
  const pen = canvas.getContext("2d");
  pen.scale(scale, scale);
  pen.translate(-west, -north);
  pen.fillStyle = height ? "#2c4536" : "#628568";
  pen.fillRect(west, north, east - west, south - north);
  for (const c of map.covers) {
    const base = c.base || 0;
    if (height && c.walkable) pen.fillStyle = "#8da67d";
    else if (base <= height + 1 && base + c.h > height + .6 && !c.panel)
      pen.fillStyle = c.h > 2.4 ? "#263d30" : "#486448";
    else continue;
    pen.fillRect(c.x - c.w / 2, c.z - c.d / 2, c.w, c.d);
  }
  return canvas;
}

export class HudRadar {
  constructor(canvas, map) {
    this.canvas = canvas;
    this.pen = canvas.getContext("2d");
    this.map = map;
    this.ground = floorPlan(map, 0);
    this.upper = map.floors?.length ? floorPlan(map, 4) : null;
    this.last = -Infinity;
  }

  draw(now, pose, yaw, ground, match, viewer) {
    if (now - this.last < 1000 / 30) return;
    this.last = now;
    const pen = this.pen;
    const size = this.canvas.width;
    const radius = size / 2 - 2;
    const scale = radius / 29;
    const [west, east, north, south] = this.map.bounds;
    pen.clearRect(0, 0, size, size);
    pen.save();
    pen.translate(size / 2, size / 2);
    pen.beginPath();
    pen.arc(0, 0, radius, 0, Math.PI * 2);
    pen.clip();
    pen.fillStyle = "#14271fd9";
    pen.fillRect(-radius, -radius, size, size);
    pen.save();
    pen.rotate(yaw);
    pen.scale(scale, scale);
    pen.translate(-pose.x, -pose.z);
    pen.globalAlpha = .88;
    pen.drawImage(ground > 3 && this.upper ? this.upper : this.ground, west, north, east - west, south - north);
    pen.restore();
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const project = (point) => {
      const dx = (point.x - pose.x) * scale, dz = (point.z - pose.z) * scale;
      return [cos * dx - sin * dz, sin * dx + cos * dz];
    };
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.font = "bold 26px Arial";
    pen.lineWidth = 4;
    pen.lineJoin = "round";
    for (const site of this.map.sites) {
      const [x, y] = project(site);
      const factor = Math.min(1, (radius - 17) / (Math.hypot(x, y) || 1));
      pen.strokeStyle = "#263320";
      pen.fillStyle = match.phase === "planted" && match.bomb.site === site.id ? "#ff9469" : "#ffda7d";
      pen.strokeText(site.id, x * factor, y * factor);
      pen.fillText(site.id, x * factor, y * factor);
    }
    for (const ally of match.players) {
      if (!ally.alive || ally.team !== viewer.team || ally.id === viewer.id) continue;
      const [x, y] = project(ally);
      pen.fillStyle = "#d4ffb7";
      pen.fillRect(x - 4, y - 4, 8, 8);
    }
    pen.beginPath();
    pen.moveTo(0, -12);
    pen.lineTo(8, 8);
    pen.lineTo(0, 5);
    pen.lineTo(-8, 8);
    pen.closePath();
    pen.fillStyle = "#f6ffe1";
    pen.fill();
    pen.beginPath();
    pen.arc(0, 0, radius - 1, 0, Math.PI * 2);
    pen.strokeStyle = "#bdd1a888";
    pen.lineWidth = 2.5;
    pen.stroke();
    pen.restore();
  }
}
