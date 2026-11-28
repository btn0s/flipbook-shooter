// Offline build. Node 22.20+ and FFmpeg; pass the Lumina SFX checkout as argv[2].
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL, fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const studio = path.resolve(process.argv[2]);
const lib = file => import(pathToFileURL(path.join(studio, file)));
const { renderSound, activeRms } = await lib("engine/render.ts");
const { renderRecording } = await lib("engine/recording.ts");
const revision = execFileSync("git", ["-C", studio, "rev-parse", "HEAD"], {encoding:"utf8"}).trim();
const output = fileURLToPath(new URL("../public/sound/", import.meta.url));
const stage = fs.mkdtempSync(path.join(os.tmpdir(), "field-sound-bake-"));
const rate = 32000, chunks = [], clips = {}, sources = {}, recordings = new Map();
let frames = 0;

async function load(key, id) {
  const { default: recipe } = await lib("recipes/" + id + ".ts");
  sources[key] = id;
  for (const credit of [recipe.recording, ...(recipe.additionalRecordings ?? [])]) {
    if (credit) recordings.set(credit.url, credit);
  }
  return recipe;
}

function add(key, samples) {
  let peak = 0;
  const pcm = Buffer.alloc(samples.length * 2);
  for (const [i, value] of samples.entries()) {
    if (!Number.isFinite(value) || Math.abs(value) > 1) throw Error(key + " invalid PCM");
    peak = Math.max(peak, Math.abs(value));
    pcm.writeInt16LE(Math.round(value * 32767), i * 2);
  }
  if (peak < .001) throw Error(key + " is silent");
  (clips[key] ??= []).push([frames / rate, samples.length / rate]);
  chunks.push(pcm);
  frames += samples.length;
}

// Crops isolate the contact at a reload marker. A short taper keeps its edges quiet.
function excerpt(pcm, [start, end]) {
  const cut = pcm.slice(Math.round(start * rate), Math.round(end * rate));
  for (let i = 0; i < Math.min(320, cut.length); i++) {
    cut[cut.length - 1 - i] *= i / 320;
    if (i < 16) cut[i] *= i / 16;
  }
  return cut;
}

async function cue(key, id, params = {}, count = 3, region) {
  const recipe = await load(key, id);
  if (key.startsWith("loop-") && !recipe.loopable) throw Error(id + " cannot loop");
  for (let take = 0; take < count; take++) {
    const pcm = renderSound(recipe, {seed:971 + 7919 * take, params}, rate);
    add(key, region ? excerpt(pcm, region) : pcm);
  }
}

// Keep the weight of the same boot across surfaces. The upper frequencies
// come from a short recording of the floor being struck or brushed.
async function bakeBoots() {
  async function recording(name) {
    const {default: clip} = await lib("recipes/_recordings/" + name + ".ts");
    recordings.set(clip.credit.url, clip.credit);
    return clip;
  }
  const heel = await recording("natural-planks");
  const grit = await recording("natural-gravel-drag");
  for (const [surface, file, cutoff, level] of [
    ["stone","natural-concrete",2800,-25], ["wood","natural-planks",3350,-25],
    ["gravel","natural-gravel",5100,-26], ["dirt","dry-sand-footstep",2300,-27],
    ["metal","natural-metal",4800,-24], ["rug","natural-concrete",1000,-29],
  ]) {
    const floor = await recording(file);
    const dryShuffle = surface === "stone" || surface === "gravel" ? grit : floor;
    for (const [action, seconds, speed, gainDb] of [
      ["walk",.195,.96,0], ["run",.155,1.08,2], ["pivot",.135,.88,-6], ["land",.285,.91,3],
    ]) {
      const key = surface + "-" + action;
      const shuffle = action === "pivot";
      const texture = shuffle ? dryShuffle : floor;
      sources[key] = {render:"dry boot contact", recordings:[...new Set([heel.credit.url, texture.credit.url])]};
      const recipe = {
        id:key, params:{}, loopable:false, durationSec:seconds, targetRmsDbfs:level + gainDb,
        render(ctx, {seed}) {
          const out = new Float32Array(ctx.frames);
          // Balance each recorded take before layering, so one loud toe scrape
          // cannot overpower a quiet heel when the take changes.
          function layer(clip, take, gain, hz, offset, length, start = 0) {
            const count = Math.min(ctx.frames - offset, Math.round(length * rate));
            const data = renderRecording({...ctx, frames:count}, clip, {
              seed:take, speed, cutoffHz:hz, startSec:start,
            });
            const scale = gain / Math.max(.001, activeRms(data, rate));
            for (let i = 0; i < count; i++) {
              const envelope = Math.min(1, i / (rate * .002), (count - 1 - i) / (rate * .045));
              out[offset + i] += data[i] * scale * envelope;
            }
          }
          layer(heel,seed,shuffle ? .24 : .85,360,0,seconds * .78);
          layer(texture,seed,shuffle ? .7 : .60,shuffle ? cutoff * .68 : cutoff,
            Math.round(rate * .009), action === "land" ? .155 : seconds - .012,
            shuffle && texture === grit ? .065 : 0);
          if (action === "land") {
            const second = Math.round(rate * (.034 + (seed % 4) * .004));
            layer(heel,seed + 1,.65,440,second,.18);
            layer(floor,seed + 1,.25,cutoff * .72,second,.16);
          }
          return out;
        },
      };
      // Even / odd slots are the alternating foot pools used by PerformerFoley.
      const takes = Math.min(10, Math.max(heel.takes.length, texture.takes.length));
      for (let n = 0; n < takes - takes % 2; n++) add(key, renderSound(recipe, {seed:n}, rate));
    }
  }
}

try {
  await bakeBoots();
  for (const [key,id,params] of [
    ["shutter","wind-pumping-a-loose-shutter-loop",{intensity:.33}],
    ["sparrows","sparrows-in-a-garden-hedge-loop",{intensity:.43}],
    ["diesel","diesel-truck-idle-loop",{distance:.15}],
    ["platform","draft-across-an-empty-station-platform-sustained-current-loop",{}],
    ["grass","dry-grass-wind-loop",{breeze:.59}],
    ["insects","crickets-beneath-a-half-open-window-loop",{intensity:.35}],
  ]) await cue("loop-"+key,id,params,1);

  await cue("m4-shot","assault-rifle",{bite:.78},5);
  await cue("akm-shot","patrol-autocarbine-close-dry-report",{force:.76},5);
  await cue("pistol-shot","long-slide-target-pistol-close-dry-report",{force:.60},4);
  await cue("makarov-shot","compact-arcade-pistol-dry-snap",{},4);
  await cue("blast","grenade-explosion",{},3);
  await cue("device-blast","quarry-spoil-bank-single-concussive-blast",{force:.78},1);
  await cue("plant","editing-keypad-three-taps",{},1);
  await cue("defuse","field-satchel-buckle-release",{},1,[0,.25]);
  await cue("disarmed","field-satchel-buckle-seat",{},1,[0,.23]);
  await cue("knife-swing","knife-pass-by-the-sleeve",{force:.72});
  await cue("hit","hitmarker-cloth-and-sharp-tick",{intensity:.78});
  await cue("plate","blacksmith-anvil-strike",{pace:.62},3,[0,.30]);
  await cue("beep","appliance-timer-warning-single-beep",{},1,[0,.16]);

  for (const [key,id,region] of [
    ["gear","light-scout-armor-plate-rustle",[0,.35]],
    ["rifle-draw","harness-strap-pulled-through-ring",[0,.36]],
    ["rifle-holster","padded-sling-strap-and-swivel-creak",[0,.30]],
    ["sidearm-draw","field-satchel-buckle-release",[0,.22]],
    ["sidearm-holster","field-satchel-buckle-seat",[0,.24]],
    ["knife-draw","magnetic-sheath-heavy-blade-draw",[0,.27]],
    ["knife-holster","leather-strap-flex",[0,.25]],
  ]) await cue(key,id,{},2,region);

  for (const [weapon,insert,close,region,firmness] of [
    ["m4","carbine-prop-reload-quick-soft-polymer-seat","reload-mag-rack",[.305,.58],.61],
    ["akm","carbine-prop-reload-heavy-alloy-slot","pump-action-slide",[0,.32],.88],
    ["pistol","prop-sidearm-reload-heavy-magazine-catch","prop-sidearm-reload-short-slider-and-seat",[0,.30],.56],
    ["makarov","modular-prop-insert-and-retention-click","prop-sidearm-reload-short-slider-and-seat",[.18,.54],.36],
  ]) {
    await cue(weapon+"-out","magazine-release-drop",{firmness},3,[0,.24]);
    await cue(weapon+"-in",insert,{},3,[0,.31]);
    await cue(weapon+"-close",close,{},3,region);
  }

  await cue("wood-break","hardwood-panel-hit-by-arcade-projectile",{intensity:.8},2);
  await cue("glass-break","window-glass-shatter",{},2);

  execFileSync("ffmpeg", ["-v","error","-f","s16le","-ar",String(rate),"-ac","1","-i","pipe:0",
    "-compression_level","8", path.join(stage,"bank.flac")], {input:Buffer.concat(chunks)});
  fs.writeFileSync(path.join(stage,"clips.json"), JSON.stringify(clips)+"\n");
  fs.writeFileSync(path.join(stage,"sources.json"), JSON.stringify({
    studio:"https://github.com/LuminaBench/lumina-sfx",revision,recipes:sources,recordings:[...recordings.values()],
  },null,2)+"\n");
  fs.mkdirSync(output,{recursive:true});
  for (const file of ["bank.flac","sources.json","clips.json"]) fs.copyFileSync(path.join(stage,file),path.join(output,file));
  console.log(Object.keys(clips).length+" cues, "+Object.values(clips).flat().length+" takes, "+(frames/rate).toFixed(1)+"s");
} finally {
  fs.rmSync(stage,{recursive:true,force:true});
}
