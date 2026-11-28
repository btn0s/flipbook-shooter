import { DataTexture, NearestFilter, SRGBColorSpace, Vector2 } from "three/webgpu";
import { materialReference, mix, sRGBTransferOETF, smoothstep, texture, uniform, uv, vec2, vec4 } from "three/tsl";
import palette from "./retro-palettes.json" with { type: "json" };

// Classify photo colors once. Both teams use the same classifications, so a
// palette edit changes color without moving a pixel or changing any exposure.
const steps = 48;
const teams = Object.keys(palette.teams);
const block = 2;
const teamRow = uniform(0);
let colorTable;

function rgb(hex) {
  return [0, 2, 4].map(start => parseInt(hex.slice(start, start + 2), 16));
}

function features([r, g, b]) {
  return [0.24 * r + 0.65 * g + 0.11 * b, r - g, g - b];
}

function makeTable() {
  const swatches = ["steel", "cloth", "wood", "skin"].flatMap(material =>
    palette[material].map((color, i) => ({
      key: features(rgb(color)),
      inks: teams.map(team => rgb((palette.teams[team][material] ?? palette[material])[i])),
    }))
  );
  const side = steps * steps;
  const data = new Uint8Array(side * steps * teams.length * 4);
  for (let b = 0; b < steps; b++) {
    for (let g = 0; g < steps; g++) {
      for (let r = 0; r < steps; r++) {
        const [luma, rg, gb] = features([r, g, b].map(v => v * 255 / (steps - 1)));
        let nearest, best = Infinity;
        for (const swatch of swatches) {
          const [l, u, v] = swatch.key;
          const distance = 1.8 * (luma - l) ** 2 + 1.35 * (rg - u) ** 2 + (gb - v) ** 2;
          if (distance < best) { best = distance; nearest = swatch; }
        }
        for (let t = 0; t < teams.length; t++) {
          const offset = 4 * ((g + t * steps) * side + b * steps + r);
          data.set(nearest.inks[t], offset);
          data[offset + 3] = 255;
        }
      }
    }
  }
  const table = new DataTexture(data, side, steps * teams.length);
  table.colorSpace = SRGBColorSpace;
  table.minFilter = table.magFilter = NearestFilter;
  table.needsUpdate = true;
  return table;
}

export function setRetroTeam(team) {
  teamRow.value = steps * Math.max(0, teams.indexOf(team));
}

export function createRetroFilm(atlas) {
  colorTable ??= makeTable();
  const origin = uniform(new Vector2()), size = uniform(new Vector2(1, 1));
  const photo = texture(atlas);
  // Snap in the registered film canvas. Cropped cells have different offsets
  // even when a sight or fingertip occupies the same on-screen position.
  const pixel = uv().mul(size).add(origin);
  const center = pixel.div(block).floor().mul(block).add(block / 2).sub(origin);
  const cellUV = center.clamp(0.5, size.sub(0.5)).div(size);
  const sample = texture(atlas, cellUV).setUpdateMatrix(true);
  // Edge blocks can include transparent padding. Use the local exposure color
  // there and keep the original high-resolution matte everywhere.
  const color = mix(photo.rgb, sample.rgb, smoothstep(0.55, 0.96, sample.a));
  const bins = sRGBTransferOETF(color).saturate().mul(steps - 1).round();
  const address = vec2(bins.b.mul(steps).add(bins.r), teamRow.add(bins.g)).add(0.5);
  const ink = texture(colorTable, address.div(vec2(steps * steps, steps * teams.length)));
  return {
    color: vec4(ink.rgb.mul(materialReference("color", "color")), photo.a),
    setFrame(left, bottom, width, height) {
      origin.value.set(left, bottom);
      size.value.set(width, height);
    },
  };
}
