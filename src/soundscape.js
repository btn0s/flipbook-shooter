import { shardRay } from "./breakables.js";
// Gains apply to the dry Lumina masters. Distances are
// world meters. Each class has its own near field and audible extent.
const profiles = {
  walk: [0.60, 1.6, 21],
  run: [0.72, 2.2, 33],
  land: [0.51, 2.1, 30],
  pivot: [0.45, 1.3, 15],
  handling: [0.64, 1.5, 21],
  swing: [0.34, 1.6, 18],
  report: [0.77, 5, 105],
  blast: [0.93, 7, 135],
  objective: [0.39, 2.3, 38],
  feedback: [0.62, 1, 15],
  ambience: [0.57, 5.4, 62],
};
const beds = {
  "spice-court": [],
  switchyard: [
    ["diesel", -19, 3, -10, 0.8],
    ["platform", 23, 6, 12, 0.58],
  ],
  quarry: [
    ["grass", -14, 4, -12, 0.85],
    ["insects", 12, 5, 7, 0.57],
  ],
};

function behindCover(a, b, blocks) {
  for (const c of blocks) {
    const base = c.base || 0;
    const low = [c.x - c.w / 2, base, c.z - c.d / 2],
      high = [c.x + c.w / 2, base + c.h, c.z + c.d / 2];
    let enter = 0.025,
      exit = 0.975;
    for (let i = 0; i < 3; i++) {
      const delta = b[i] - a[i];
      if (Math.abs(delta) < 0.0001) {
        if (a[i] < low[i] || a[i] > high[i]) {
          exit = -1;
          break;
        }
      } else {
        const t = (low[i] - a[i]) / delta,
          u = (high[i] - a[i]) / delta;
        enter = Math.max(enter, Math.min(t, u));
        exit = Math.min(exit, Math.max(t, u));
      }
    }
    if (enter < exit && (!c.bit || shardRay(c,a,b.map((v,i)=>v-a[i]),enter,exit) !== Infinity)) return true;
  }
  return false;
}

export class Soundscape {
  static async load(context, map, blocks) {
    const [clips, bank] = await Promise.all([
      fetch("/sound/clips.json").then((r) => r.json()),
      fetch("/sound/bank.flac")
        .then((r) => r.arrayBuffer())
        .then((b) => context.decodeAudioData(b)),
    ]);
    return new Soundscape(context, map, blocks, bank, clips);
  }
  constructor(context, map, blocks, bank, clips) {
    this.ctx = context;
    this.map = map;
    this.blocks = blocks;
    this.bank = bank;
    this.clips = clips;
    this.live = new Set();
    this.enabled = false;
    this.bedStarted = false;
    this.ear = [0, 1.68, 0];
    this.master = context.createGain();
    this.master.gain.value = 0;
    this.limiter = context.createDynamicsCompressor();
    this.limiter.threshold.value = -9;
    this.limiter.ratio.value = 5;
    this.master.connect(this.limiter).connect(context.destination);
  }
  enable(on) {
    if (this.enabled === on) return;
    this.enabled = on;
    this.master.gain.setTargetAtTime(
      on ? 0.86 : 0,
      this.ctx.currentTime,
      0.014,
    );
    if (on) {
      void this.ctx.resume().catch(() => {});
      return;
    }
    for (const v of this.live)
      if (!v.stopping) {
        v.stopping = true;
        v.source.stop(this.ctx.currentTime + 0.045);
      }
    this.bedStarted = false;
  }
  listen(camera, clockMs) {
    if (!this.enabled || this.ctx.state !== "running") return;
    const { x, y, z } = camera.position;
    this.ear = [x, y, z];
    const m = camera.matrixWorld.elements,
      listener = this.ctx.listener;
    if (listener.positionX) {
      listener.positionX.value = x;
      listener.positionY.value = y;
      listener.positionZ.value = z;
      listener.forwardX.value = -m[8];
      listener.forwardY.value = -m[9];
      listener.forwardZ.value = -m[10];
      listener.upX.value = m[4];
      listener.upY.value = m[5];
      listener.upZ.value = m[6];
    } else {
      listener.setPosition(x, y, z);
      listener.setOrientation(-m[8], -m[9], -m[10], m[4], m[5], m[6]);
    }
    if (!this.bedStarted && clockMs > 0) {
      this.bedStarted = true;
      for (const [name, x, y, z, level] of beds[this.map] ?? [])
        this.play(
          { sample: "loop-" + name, voice: "ambience", x, y, z, level },
          false,
          clockMs / 1000,
        );
    }
    if (this.ctx.currentTime >= (this.nextMix || 0)) {
      for (const v of this.live) if (v.pos && !v.stopping) this.mix(v);
      this.nextMix = this.ctx.currentTime + 0.1;
    }
  }
  mix(v, onset = false) {
    const [x, y, z] = v.pos;
    const dist = Math.hypot(x - this.ear[0], y - this.ear[1], z - this.ear[2]);
    const blocked = dist > 1.8 && behindCover(this.ear, v.pos, this.blocks);
    const edge = Math.min(1, Math.max(0, (v.range - dist) / (0.25 * v.range)));
    const now = this.ctx.currentTime;
    const level = v.level * edge * (blocked ? 0.5 : 1);
    const cutoff = Math.min(
      v.ceiling,
      blocked ? 1550 : Math.max(3600, 17800 - dist * 110),
    );
    if (onset) {
      v.gain.gain.value = level;
      v.filter.frequency.value = cutoff;
    } else {
      v.gain.gain.setTargetAtTime(level, now, 0.027);
      v.filter.frequency.setTargetAtTime(cutoff, now, 0.035);
    }
  }

  // Keep near transients intelligible during sustained fire in a full room.
  // Distant, decaying one-shots give up their HRTF voices first.
  admit(priority) {
    if (this.live.size < 48) return true;
    let quietest,
      minimum = Infinity;
    for (const v of this.live) {
      if (v.source.loop || v.stopping) continue;
      const score = v.priority / (1 + 9 * (this.ctx.currentTime - v.started));
      if (score < minimum) {
        quietest = v;
        minimum = score;
      }
    }
    if (!quietest || priority < minimum) return false;
    quietest.stopping = true;
    quietest.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.004);
    quietest.source.stop(this.ctx.currentTime + 0.016);
    return true;
  }

  play(e, local = false, loopTime = null) {
    if (!this.enabled || this.ctx.state !== "running") return;
    const clips = this.clips[e.sample],
      profile = profiles[e.voice];
    if (!clips || !profile) return;
    const [volume, ref, range] = profile;
    const pos = local ? null : [e.x, e.y, e.z];
    const distance = pos
      ? Math.hypot(e.x - this.ear[0], e.y - this.ear[1], e.z - this.ear[2])
      : 0;
    if (loopTime === null && distance >= range) return;
    const priority =
      volume * (e.level ?? 1) * Math.min(1, ref / Math.max(0.01, distance));
    if (loopTime === null && !this.admit(priority)) return;
    const sequence = e.sequence || 0;
    const [offset, duration] = clips[(e.take ?? sequence) % clips.length];
    const ctx = this.ctx,
      source = ctx.createBufferSource(),
      gain = ctx.createGain(),
      filter = ctx.createBiquadFilter();
    const ceiling = e.sample.startsWith("rug-")
      ? 2400
      : e.voice === "pivot"
        ? 6200
        : 18000;
    const v = {
      source,
      priority,
      started: ctx.currentTime,
      gain,
      filter,
      pos,
      range,
      level: volume * (e.level ?? 1),
      ceiling,
    };
    source.buffer = this.bank;
    filter.type = "lowpass";
    filter.Q.value = 0.58;
    filter.frequency.value = ceiling;
    gain.gain.value = pos ? 0 : v.level;
    source.playbackRate.value =
      e.rate || (sequence ? 1 + (((sequence * 7) % 11) - 5) * 0.008 : 1);
    source.connect(filter).connect(gain);
    if (pos) {
      const pan = ctx.createPanner();
      pan.panningModel = "HRTF";
      pan.distanceModel = "inverse";
      pan.refDistance = ref;
      pan.rolloffFactor = 0.92;
      pan.maxDistance = range;
      pan.setPosition(...pos);
      gain.connect(pan).connect(this.master);
      v.pan = pan;
      this.mix(v, true);
    } else gain.connect(this.master);
    this.live.add(v);
    source.onended = () => {
      this.live.delete(v);
      for (const node of [source, filter, gain, v.pan]) node?.disconnect();
    };
    if (loopTime !== null) {
      source.loop = true;
      source.loopStart = offset;
      source.loopEnd = offset + duration;
      source.start(0, offset + (loopTime % duration));
    } else source.start(0, offset, duration);
  }
}
