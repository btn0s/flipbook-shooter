import { sourceGuns } from "./source-fire.js";
import m4 from "./assets/m4-clips.json" with { type: "json" };
import pistol from "./assets/1911-clips.json" with { type: "json" };

import akm from "./assets/akm-clips.json" with { type: "json" };

import makarov from "./assets/makarov-clips.json" with { type: "json" };

import knife from "./assets/knife-clips.json" with { type: "json" };

export { weaponSets as teamWeapons } from "./arena.js";

export const weapons = {
  knife: {
    name: "Knife", kind: "melee", reach: 2, swayScale: 0.75, animation: knife,
    atlas: new URL("./assets/knife-atlas.webp", import.meta.url).href,
  },
  makarov: {
    name: "Makarov",
    firing: { triggerMode: "semi", roundsPerMinute: 60000 / sourceGuns.p228.cycleMs },
    ballistics: sourceGuns.p228,
    magazine: { capacity: 8, reloadMs: 2090 },
    animation: makarov,
    atlas: new URL("./assets/makarov-atlas.webp", import.meta.url).href,
    kickback: .1,
    swayScale: 0.75,
    hip: { muzzle: [471, 349], ejection: [493, 385] },
    ads: { muzzle: [480, 265], ejection: [493, 293] },
  },
  akm: {
    name: "AKM",
    firing: { triggerMode: "auto", roundsPerMinute: 60000 / sourceGuns.ak47.cycleMs },
    ballistics: sourceGuns.ak47,
    magazine: { capacity: 30, reloadMs: 2660 },
    animation: akm,
    atlas: new URL("./assets/akm-atlas.webp", import.meta.url).href,
    kickback: .08,
    swayScale: 1,
    hip: { muzzle: [561, 278], ejection: [654, 384] },
    ads: { muzzle: [480, 270], ejection: [527, 345] },
  },
  m4: {
    name: "M4",
    firing: { triggerMode: "auto", roundsPerMinute: 60000 / sourceGuns.m4a1.cycleMs },
    ballistics: sourceGuns.m4a1,
    magazine: { capacity: 30, reloadMs: 2465 },
    animation: m4,
    atlas: new URL("./assets/m4-atlas.webp", import.meta.url).href,
    kickback: .075,
    swayScale: 1,
    hip: { muzzle: [546, 313], ejection: [665, 421] },
    ads: { muzzle: [480, 270], ejection: [510, 399] },
  },
  pistol: {
    name: "1911",
    firing: { triggerMode: "semi", roundsPerMinute: 60000 / sourceGuns.usp.cycleMs },
    ballistics: sourceGuns.usp,
    magazine: { capacity: 8, reloadMs: 2100 },
    animation: pistol,
    atlas: new URL("./assets/1911-atlas.webp", import.meta.url).href,
    kickback: .12,
    swayScale: 0.75,
    hip: { muzzle: [474, 358], ejection: [491, 400] },
    ads: { muzzle: [478, 272], ejection: [491, 307] },
  },
};
